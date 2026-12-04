import asyncio
import io
import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List
from unittest.mock import AsyncMock, MagicMock, patch

import httpx
from httpx import ASGITransport, AsyncClient
import pytest
from langchain_core.documents import Document
from langchain_core.messages import AIMessage

from config import settings
from main import (
    AgentState,
    app as graph_app,
    generate_node,
    grade_documents_node,
    retrieve_node,
    route_after_grade,
)
from schemas.grading import GradeResult
from schemas.routing import RouteDecision
from server import server
from utils.auth import create_access_token, init_auth_db, rate_limiter, seed_demo_users
from utils.hybrid_retriever import HybridRetriever
from utils.resilience import (
    CircuitBreaker,
    GracefulDegradationController,
    TenantTokenQuotaTracker,
    extract_token_usage,
    get_circuit_breaker,
    get_degradation_controller,
    get_quota_tracker,
)


class _InMemoryQuotaRedis:
    """Minimal async Redis stub for TenantTokenQuotaTracker quota:{org_id}:{YYYY-MM-DD} tests."""

    def __init__(self):
        self.store: Dict[str, int] = {}
        self.expiries: Dict[str, int] = {}

    async def ping(self):
        return True

    async def get(self, key: str):
        val = self.store.get(key)
        return str(val) if val is not None else None

    async def incrby(self, key: str, delta: int) -> int:
        self.store[key] = self.store.get(key, 0) + int(delta)
        return self.store[key]

    async def expire(self, key: str, ttl: int):
        self.expiries[key] = ttl
        return True


def _parse_sse_events(lines: List[str]) -> List[Dict[str, Any]]:
    events = []
    current_event = None
    current_data = None
    for line in lines:
        line = line.strip()
        if not line:
            if current_event or current_data is not None:
                events.append({"event": current_event, "data": current_data})
                current_event = None
                current_data = None
            continue
        if line.startswith("event:"):
            current_event = line.replace("event:", "", 1).strip()
        elif line.startswith("data:"):
            raw = line.replace("data:", "", 1).strip()
            try:
                current_data = json.loads(raw)
            except Exception:
                current_data = raw
    if current_event or current_data is not None:
        events.append({"event": current_event, "data": current_data})
    return events


@pytest.fixture(autouse=True)
def reset_resilience_singletons(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    """Isolates SQLite DB, Redis URL, and resilience singletons per test."""
    db_file = tmp_path / "sys_design_test.db"
    monkeypatch.setattr(settings, "SQLITE_DB_PATH", str(db_file))
    monkeypatch.setenv("SQLITE_DB_PATH", str(db_file))
    monkeypatch.setenv("REDIS_URL", "")
    monkeypatch.setattr(settings, "REDIS_URL", "")
    monkeypatch.delenv("DAILY_ORG_TOKEN_LIMIT", raising=False)

    rate_limiter.reset()
    get_circuit_breaker().reset()
    get_degradation_controller().reset()
    get_quota_tracker().reset()

    init_auth_db(str(db_file))
    seed_demo_users(str(db_file), include_tenants=True)
    yield
    get_circuit_breaker().reset()
    get_degradation_controller().reset()
    get_quota_tracker().reset()
    rate_limiter.reset()


def _client() -> httpx.AsyncClient:
    return httpx.AsyncClient(
        transport=httpx.ASGITransport(app=server),
        base_url="https://testserver",
    )


# =====================================================================
# 1. CircuitBreaker Lifecycle & Extractive Fallback Tests
# =====================================================================


def test_circuit_breaker_state_transitions():
    """Verifies CLOSED -> OPEN (3 failures) -> HALF_OPEN (after cooldown) -> CLOSED (on success)."""
    fake_now = [100.0]

    with patch("utils.resilience.time.monotonic", side_effect=lambda: fake_now[0]):
        cb = CircuitBreaker(failure_threshold=3, recovery_timeout=30.0, call_timeout=15.0)
        assert cb.get_state()["state"] == "CLOSED"
        assert cb.allow_request() is True

        # 1st & 2nd failures stay CLOSED
        cb.record_failure()
        cb.record_failure()
        s2 = cb.get_state()
        assert s2["state"] == "CLOSED"
        assert s2["failure_count"] == 2
        assert cb.allow_request() is True

        # 3rd consecutive failure opens circuit
        cb.record_failure()
        s3 = cb.get_state()
        assert s3["state"] == "OPEN"
        assert s3["failure_count"] == 3
        assert s3["cooldown_remaining_s"] == pytest.approx(30.0, abs=0.1)
        assert cb.allow_request() is False

        # Advance 15s -> still OPEN
        fake_now[0] += 15.0
        s_mid = cb.get_state()
        assert s_mid["state"] == "OPEN"
        assert s_mid["cooldown_remaining_s"] == pytest.approx(15.0, abs=0.1)
        assert cb.allow_request() is False

        # Advance past 30s -> HALF_OPEN
        fake_now[0] += 16.0
        s_half = cb.get_state()
        assert s_half["state"] == "HALF_OPEN"
        assert s_half["cooldown_remaining_s"] == 0.0
        assert cb.allow_request() is True

        # Failure in HALF_OPEN immediately re-opens circuit
        cb.record_failure()
        assert cb.get_state()["state"] == "OPEN"

        # Advance past another cooldown and recover with record_success() -> CLOSED
        fake_now[0] += 31.0
        assert cb.get_state()["state"] == "HALF_OPEN"
        cb.record_success()
        s_closed = cb.get_state()
        assert s_closed["state"] == "CLOSED"
        assert s_closed["failure_count"] == 0
        assert s_closed["cooldown_remaining_s"] == 0.0


@pytest.mark.asyncio
async def test_extractive_fallback_bypasses_groq_when_circuit_open():
    """
    When CircuitBreaker trips OPEN after 3 consecutive failures, grade_documents_node
    and generate_node bypass Groq completely and return grounded extractive snippets
    with degraded_mode=True instead of raising HTTP 500.
    """
    cb = get_circuit_breaker()
    failing_llm = MagicMock()
    failing_llm.ainvoke = AsyncMock(side_effect=ConnectionError("Groq 503 Service Unavailable"))

    sample_chunks = [
        {
            "content": "Amazon Support provides a 30-day electronics return window.",
            "metadata": {"source": "amazon_return_policy.md", "org_id": "org_amazon"},
            "score": 0.96,
        },
        {
            "content": "Refunds are credited within 3 to 5 business days.",
            "metadata": {"source": "amazon_return_policy.md", "org_id": "org_amazon"},
            "score": 0.91,
        },
        {
            "content": "Third snippet should be omitted in top-2 extractive fallback.",
            "metadata": {"source": "amazon_return_policy.md", "org_id": "org_amazon"},
            "score": 0.50,
        },
    ]

    base_state: AgentState = {
        "org_id": "org_amazon",
        "user_query": "What is the electronics return window?",
        "query": "What is the electronics return window?",
        "masked_query": "What is the electronics return window?",
        "intent": "safe_rag",
        "route_decision": None,
        "context": [c["content"] for c in sample_chunks],
        "retrieved_chunks": sample_chunks,
        "response": "",
        "needs_escalation": False,
        "human_feedback": None,
        "order_data": None,
        "grade_result": None,
        "retry_count": 0,
        "rewritten_query": None,
    }

    with patch("main.generator_llm", failing_llm), patch("main.grader_llm", failing_llm):
        # 3 consecutive failures trip the circuit breaker
        for _ in range(3):
            res = await generate_node(base_state)
            assert res["degraded_mode"] is True
            assert "30-day electronics return window" in res["response"]

        assert cb.get_state()["state"] == "OPEN"
        calls_before_open = failing_llm.ainvoke.call_count

        # Subsequent grade + generate calls must NOT invoke Groq at all
        grade_res = await grade_documents_node(base_state)
        assert grade_res["degraded_mode"] is True
        assert grade_res["degradation_tier"] == "EXTRACTIVE_FALLBACK"
        assert grade_res["grade_result"].is_relevant is True

        gen_res = await generate_node(base_state)
        assert gen_res["degraded_mode"] is True
        assert gen_res["degradation_tier"] == "EXTRACTIVE_FALLBACK"
        assert "30-day electronics return window" in gen_res["response"]
        assert "3 to 5 business days" in gen_res["response"]
        assert "Third snippet should be omitted" not in gen_res["response"]
        assert failing_llm.ainvoke.call_count == calls_before_open


# =====================================================================
# 2. GracefulDegradationController Load Shedding Tests
# =====================================================================


@pytest.mark.asyncio
async def test_graceful_degradation_sheds_rerank_and_crag_under_concurrency():
    """
    When inflight_requests >= 6, GracefulDegradationController enters SHED_RERANK:
    - retrieve_node skips FlashRank cross-encoder reranking and caps to top_k=2
    - route_after_grade enforces max_retries=0 (no rewrite loop)
    """
    ctrl = get_degradation_controller()
    assert ctrl.get_tier() == "FULL"
    assert ctrl.get_policy()["max_retries"] == 1
    assert ctrl.get_policy()["top_k"] == 4

    # Simulate 6 concurrent inflight requests
    for _ in range(6):
        ctrl.acquire()

    try:
        assert ctrl.inflight_requests == 6
        assert ctrl.get_tier() == "SHED_RERANK"
        policy = ctrl.get_policy()
        assert policy["skip_rerank"] is True
        assert policy["top_k"] == 2
        assert policy["max_retries"] == 0
        assert policy["degraded_mode"] is True

        # Verify HybridRetriever skips rerank and returns top-2 fused chunks
        retriever = HybridRetriever(dense_top_k=5, sparse_top_k=5, final_top_k=4, org_id="org_nexus")
        docs = [
            Document(page_content=f"Doc {i}", metadata={"chunk_id": f"c{i}", "org_id": "org_nexus"})
            for i in range(4)
        ]

        with patch.object(retriever, "dense_search", return_value=docs), \
             patch.object(retriever, "sparse_search", return_value=docs), \
             patch.object(retriever, "rerank") as mock_rerank, \
             patch("main.get_hybrid_retriever", return_value=retriever):
            state: AgentState = {
                "org_id": "org_nexus",
                "user_query": "return policy",
                "query": "return policy",
                "masked_query": "return policy",
                "intent": "safe_rag",
                "route_decision": None,
                "context": [],
                "retrieved_chunks": [],
                "response": "",
                "needs_escalation": False,
                "human_feedback": None,
                "order_data": None,
                "grade_result": GradeResult(is_relevant=False, score=0.2, reasoning="Weak match"),
                "retry_count": 0,
                "rewritten_query": None,
            }
            ret_out = await retrieve_node(state)
            mock_rerank.assert_not_called()
            assert len(ret_out["retrieved_chunks"]) == 2
            assert ret_out["degradation_tier"] == "SHED_RERANK"

            # CRAG max_retries=0 -> skips rewrite_query
            assert route_after_grade(state) == "human_review_node"
    finally:
        for _ in range(6):
            ctrl.release()

    assert ctrl.inflight_requests == 0
    assert ctrl.get_tier() == "FULL"


# =====================================================================
# 3. TenantTokenQuotaTracker FinOps Isolation & HTTP 429 Tests
# =====================================================================


@pytest.mark.asyncio
async def test_token_quota_tracker_isolates_orgs_and_uses_redis_key(monkeypatch: pytest.MonkeyPatch):
    """
    Verifies TenantTokenQuotaTracker isolates budgets between org_amazon and org_flipkart,
    writes to Redis key `quota:{org_id}:{YYYY-MM-DD}`, and raises HTTP 429 on exhaustion.
    """
    fake_redis = _InMemoryQuotaRedis()
    monkeypatch.setenv("REDIS_URL", "redis://localhost:6379/0")
    monkeypatch.setenv("DAILY_ORG_TOKEN_LIMIT", "1000")

    tracker = TenantTokenQuotaTracker()
    mock_cache = MagicMock()
    mock_cache.get_client = AsyncMock(return_value=fake_redis)

    today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    with patch("utils.resilience.get_semantic_cache", return_value=mock_cache):
        await tracker.record_usage("org_amazon", prompt_tokens=600, completion_tokens=400)
        await tracker.record_usage("org_flipkart", prompt_tokens=150, completion_tokens=50)

        assert fake_redis.store[f"quota:org_amazon:{today}"] == 1000
        assert fake_redis.store[f"quota:org_flipkart:{today}"] == 200

        amz_summary = await tracker.get_quota_summary("org_amazon")
        fkt_summary = await tracker.get_quota_summary("org_flipkart")
        assert amz_summary == {
            "org_id": "org_amazon",
            "tokens_used": 1000,
            "daily_limit": 1000,
            "remaining": 0,
            "utilization_pct": 100.0,
            "estimated_cost_usd": 0.00067,
            "avg_cost_per_query_usd": 0.00067,
        }
        assert fkt_summary == {
            "org_id": "org_flipkart",
            "tokens_used": 200,
            "daily_limit": 1000,
            "remaining": 800,
            "utilization_pct": 20.0,
            "estimated_cost_usd": 0.000128,
            "avg_cost_per_query_usd": 0.000128,
        }

        # Amazon is blocked with 429 + Retry-After, Flipkart remains allowed
        with pytest.raises(Exception) as exc_info:
            await tracker.check_quota("org_amazon")
        assert getattr(exc_info.value, "status_code", None) == 429
        assert "Retry-After" in getattr(exc_info.value, "headers", {})

        allowed = await tracker.check_quota("org_flipkart")
        assert allowed["remaining"] == 800


@pytest.mark.asyncio
async def test_endpoints_enforce_quota_record_tokens_and_expose_telemetry(monkeypatch: pytest.MonkeyPatch):
    """
    End-to-end verification across /api/ask, /api/chat/stream, /api/telemetry, and /api/system/telemetry:
    - Records prompt + completion tokens from LLM AIMessage metadata into TenantTokenQuotaTracker
    - Emits degraded_mode & tokens_used in SSE `done` event
    - Exposes circuit_breaker, degradation_tier, and tenant_quota in telemetry endpoints
    - Blocks over-quota org with HTTP 429 while leaving other orgs unaffected.
    """
    monkeypatch.setenv("DAILY_ORG_TOKEN_LIMIT", "500")

    mock_route = RouteDecision(
        classification="safe_rag",
        confidence=0.99,
        reasoning="Policy question.",
        detected_pii=[],
    )
    mock_router = AsyncMock()
    mock_router.ainvoke = AsyncMock(return_value=mock_route)
    mock_router.return_value = mock_route

    mock_chunks = [
        {
            "content": "Amazon Support offers a 30-day electronics return window.",
            "metadata": {"source": "amazon_return_policy.md", "org_id": "org_amazon"},
            "score": 0.97,
        }
    ]
    mock_retriever = AsyncMock()
    mock_retriever.aretrieve = AsyncMock(return_value=mock_chunks)

    mock_grade = GradeResult(is_relevant=True, score=0.95, reasoning="Matches return policy.")
    mock_grader = AsyncMock()
    mock_grader.ainvoke = AsyncMock(return_value=mock_grade)
    mock_grader.return_value = mock_grade

    ai_msg = AIMessage(
        content="Amazon Support provides a 30-day electronics return window.",
        usage_metadata={"input_tokens": 300, "output_tokens": 200, "total_tokens": 500},
    )
    mock_generator = MagicMock()
    mock_generator.ainvoke = AsyncMock(return_value=ai_msg)
    mock_generator.return_value = ai_msg

    assert extract_token_usage(ai_msg) == (300, 200)

    mock_cache = AsyncMock()
    mock_cache.lookup = AsyncMock(return_value=None)
    mock_cache.set = AsyncMock(return_value=True)

    with patch("main.router_llm", mock_router), \
         patch("main.get_hybrid_retriever", return_value=mock_retriever), \
         patch("main.grader_llm", mock_grader), \
         patch("main.generator_llm", mock_generator), \
         patch("server.get_semantic_cache", return_value=mock_cache):
        async with _client() as client:
            # 1. Stream request as Amazon consumes 500 tokens and emits them in SSE `done`
            async with client.stream(
                "POST",
                "/api/chat/stream",
                json={"query": "What is the electronics return window?", "thread_id": "finops-amz-1"},
                headers={"X-Org-Slug": "amazon"},
            ) as resp:
                assert resp.status_code == 200
                lines = [line async for line in resp.aiter_lines()]
                events = _parse_sse_events(lines)
                done_ev = next(e for e in events if e["event"] == "done")
                assert done_ev["data"]["degraded_mode"] is False
                assert done_ev["data"]["tokens_used"] == 500

            # 2. Telemetry endpoints expose circuit_breaker, degradation_tier, and tenant_quota
            for tel_url in ("/api/telemetry", "/api/system/telemetry"):
                tel_resp = await client.get(tel_url, headers={"X-Org-Slug": "amazon"})
                assert tel_resp.status_code == 200
                tel_data = tel_resp.json()
                assert tel_data["circuit_breaker"]["state"] == "CLOSED"
                assert tel_data["degradation_tier"] == "FULL"
                assert tel_data["tenant_quota"]["org_id"] == "org_amazon"
                assert tel_data["tenant_quota"]["tokens_used"] == 500
                assert tel_data["tenant_quota"]["daily_limit"] == 500
                assert tel_data["tenant_quota"]["utilization_pct"] == 100.0

            # 3. Amazon is now over quota -> /api/ask & /api/chat/stream return HTTP 429
            blocked_ask = await client.post(
                "/api/ask",
                json={"query": "Another Amazon question", "thread_id": "finops-amz-2"},
                headers={"X-Org-Slug": "amazon"},
            )
            assert blocked_ask.status_code == 429
            assert "Retry-After" in blocked_ask.headers

            blocked_stream = await client.post(
                "/api/chat/stream",
                json={"query": "Another Amazon question", "thread_id": "finops-amz-3"},
                headers={"X-Org-Slug": "amazon"},
            )
            assert blocked_stream.status_code == 429
            assert "Retry-After" in blocked_stream.headers

            # 4. Flipkart has its own independent quota and succeeds (HTTP 200)
            fkt_resp = await client.post(
                "/api/ask",
                json={"query": "What is the replacement guarantee?", "thread_id": "finops-fkt-1"},
                headers={"X-Org-Slug": "flipkart"},
            )
            assert fkt_resp.status_code == 200
            assert fkt_resp.json()["tokens_used"] == 500
            assert fkt_resp.json()["degraded_mode"] is False


@pytest.mark.asyncio
async def test_async_ingest_returns_202_transitions_completed_and_enforces_tenant_isolation():
    """
    Verifies Async Write-Path Ingestion:
    - POST /api/ingest/upload returns HTTP 202 with status='queued' and job_id.
    - GET /api/ingest/status/{job_id} transitions to status='completed', progress=100.
    - Unauthenticated caller receives HTTP 401; unknown job returns HTTP 404.
    - Cross-tenant inspection (Flipkart user polling Amazon job) returns HTTP 403.
    - Worker failure marks job status='failed' with error recorded.
    """
    amz_sup_token = create_access_token(
        {
            "id": "amz-sup-async",
            "email": "sup@amazon.demo",
            "role": "supervisor",
            "name": "Amazon Supervisor",
            "org_id": "org_amazon",
            "org_slug": "amazon",
        }
    )
    fkt_user_token = create_access_token(
        {
            "id": "fkt-user-async",
            "email": "user@flipkart.demo",
            "role": "user",
            "name": "Flipkart User",
            "org_id": "org_flipkart",
            "org_slug": "flipkart",
        }
    )

    amz_headers = {"Authorization": f"Bearer {amz_sup_token}"}
    fkt_headers = {"Authorization": f"Bearer {fkt_user_token}"}

    mock_upload_result = {
        "status": "success",
        "filename": "amz_async_guide.txt",
        "file_type": ".txt",
        "chunks_indexed": 2,
        "tables_created": [],
        "suggested_prompts": [
            "What is covered in the Amazon async guide?",
            "How do Amazon Prime pickups work?",
        ],
        "message": "Indexed successfully",
    }

    uploaded_ok = Path("data/uploads/org_amazon/amz_async_guide.txt")
    uploaded_fail = Path("data/uploads/org_amazon/amz_broken.txt")

    transport = ASGITransport(app=server)
    try:
        async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as client:
            with patch("server.process_uploaded_file", return_value=mock_upload_result):
                resp = await client.post(
                    "/api/ingest/upload",
                    files={"file": ("amz_async_guide.txt", io.BytesIO(b"Amazon guide text"), "text/plain")},
                    headers=amz_headers,
                )
                assert resp.status_code == 202
                accepted = resp.json()
                assert accepted["status"] == "queued"
                assert accepted["filename"] == "amz_async_guide.txt"
                assert accepted["org_id"] == "org_amazon"
                job_id = accepted["job_id"]
                assert job_id.startswith("ing_")

                # 1. Unauthenticated -> 401
                unauth = await client.get(f"/api/ingest/status/{job_id}")
                assert unauth.status_code == 401

                # 2. Cross-tenant -> 403
                cross = await client.get(f"/api/ingest/status/{job_id}", headers=fkt_headers)
                assert cross.status_code == 403

                # 3. Unknown job_id -> 404
                missing = await client.get("/api/ingest/status/ing_does_not_exist", headers=amz_headers)
                assert missing.status_code == 404

                # 4. Same-tenant poll -> completed
                status_data = None
                for _ in range(40):
                    r_status = await client.get(f"/api/ingest/status/{job_id}", headers=amz_headers)
                    assert r_status.status_code == 200
                    status_data = r_status.json()
                    if status_data["status"] in ("completed", "failed"):
                        break
                    await asyncio.sleep(0.05)

                assert status_data is not None
                assert status_data["status"] == "completed"
                assert status_data["progress"] == 100
                assert status_data["chunks_indexed"] == 2
                assert len(status_data["sample_questions"]) == 2

            # 5. Worker exception marks status='failed'
            with patch("server.process_uploaded_file", side_effect=RuntimeError("corrupt file payload")):
                fail_resp = await client.post(
                    "/api/ingest/upload",
                    files={"file": ("amz_broken.txt", io.BytesIO(b"broken"), "text/plain")},
                    headers=amz_headers,
                )
                assert fail_resp.status_code == 202
                fail_job_id = fail_resp.json()["job_id"]

                fail_status = None
                for _ in range(40):
                    r_fail = await client.get(f"/api/ingest/status/{fail_job_id}", headers=amz_headers)
                    assert r_fail.status_code == 200
                    fail_status = r_fail.json()
                    if fail_status["status"] in ("completed", "failed"):
                        break
                    await asyncio.sleep(0.05)

                assert fail_status is not None
                assert fail_status["status"] == "failed"
                assert fail_status["progress"] == 100
                assert "corrupt file payload" in (fail_status["error"] or "")
    finally:
        for p in (uploaded_ok, uploaded_fail):
            if p.exists():
                p.unlink()


@pytest.mark.asyncio
async def test_eval_offline_runner_and_eval_summary_endpoint(tmp_path: Path):
    """
    Verifies Golden-Set Evaluation Harness (--offline) and GET /api/eval/summary:
    - Evaluates all 18 cases across org_nexus, org_amazon, and org_flipkart.
    - Achieves >= 90% Context Recall@4 and 100% Zero Cross-Tenant Leakage Rate.
    - Exposes report JSON via GET /api/eval/summary.
    """
    from eval.run_eval import run_evaluation

    report_path = tmp_path / "latest_report.json"
    dataset_path = Path("eval/golden_dataset.json")
    assert dataset_path.exists()

    report = await run_evaluation(
        mode="offline",
        dataset_path=dataset_path,
        report_path=report_path,
    )

    assert report_path.exists()
    assert report["mode"] == "offline"
    assert report["total_cases"] == 18
    assert set(report["per_tenant"].keys()) == {"org_nexus", "org_amazon", "org_flipkart"}

    overall = report["overall"]
    assert overall["context_recall_at_4"] >= 0.90
    assert overall["route_accuracy"] >= 0.90
    assert overall["zero_cross_tenant_leakage_rate"] == 1.0
    assert overall["p50_latency_ms"] >= 0.0
    assert overall["p95_latency_ms"] >= overall["p50_latency_ms"]

    for org_id, metrics in report["per_tenant"].items():
        assert metrics["total_cases"] == 6, f"Expected 6 cases for {org_id}"
        assert metrics["zero_cross_tenant_leakage_rate"] == 1.0

    transport = ASGITransport(app=server)
    async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as client:
        with patch("server.EVAL_REPORT_PATH", report_path):
            resp = await client.get("/api/eval/summary")
            assert resp.status_code == 200
            body = resp.json()
            assert body["total_cases"] == 18
            assert body["overall"]["context_recall_at_4"] >= 0.90
            assert body["overall"]["zero_cross_tenant_leakage_rate"] == 1.0


@pytest.mark.asyncio
async def test_voice_transcribe_endpoint_validation_tenant_isolation_and_groq_mock(
    monkeypatch: pytest.MonkeyPatch,
):
    """
    Verifies POST /api/voice/transcribe:
    - Validates allowed audio extensions (.webm, .wav, .mp3, .m4a, .ogg) -> HTTP 400 otherwise.
    - Rejects empty audio (HTTP 400) and files > 10 MB (HTTP 413).
    - Returns HTTP 503 cleanly when GROQ_API_KEY is missing or upstream Groq Whisper fails.
    - Forwards multipart audio to Groq Whisper-large-v3-turbo with org_id tenant isolation.
    """
    transport = ASGITransport(app=server)
    async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as client:
        # 1. Unsupported extension -> HTTP 400
        bad_ext = await client.post(
            "/api/voice/transcribe",
            files={"file": ("payload.txt", io.BytesIO(b"not audio"), "text/plain")},
            headers={"X-Org-Slug": "amazon"},
        )
        assert bad_ext.status_code == 400
        assert "Unsupported audio format" in bad_ext.json()["detail"]

        # 2. Empty audio -> HTTP 400
        empty_resp = await client.post(
            "/api/voice/transcribe",
            files={"file": ("empty.webm", io.BytesIO(b""), "audio/webm")},
            headers={"X-Org-Slug": "amazon"},
        )
        assert empty_resp.status_code == 400

        # 3. Exceeds 10 MB -> HTTP 413
        oversized = await client.post(
            "/api/voice/transcribe",
            files={
                "file": (
                    "huge.wav",
                    io.BytesIO(b"0" * (10 * 1024 * 1024 + 1)),
                    "audio/wav",
                )
            },
            headers={"X-Org-Slug": "amazon"},
        )
        assert oversized.status_code == 413

        # 4. Missing GROQ_API_KEY -> HTTP 503
        monkeypatch.setenv("GROQ_API_KEY", "")
        monkeypatch.setattr(settings, "GROQ_API_KEY", "")
        no_key_resp = await client.post(
            "/api/voice/transcribe",
            files={"file": ("query.webm", io.BytesIO(b"RIFFaudio"), "audio/webm")},
            headers={"X-Org-Slug": "amazon"},
        )
        assert no_key_resp.status_code == 503

        # 5. Upstream Groq Whisper success + tenant context (org_amazon)
        monkeypatch.setenv("GROQ_API_KEY", "gsk_test_voice_key")
        monkeypatch.setattr(settings, "GROQ_API_KEY", "gsk_test_voice_key")

        mock_groq_response = MagicMock()
        mock_groq_response.status_code = 200
        mock_groq_response.json.return_value = {"text": "Check the live status of order 7721"}

        mock_http_client = MagicMock()
        mock_http_client.post = AsyncMock(return_value=mock_groq_response)
        mock_client_cm = MagicMock()
        mock_client_cm.__aenter__ = AsyncMock(return_value=mock_http_client)
        mock_client_cm.__aexit__ = AsyncMock(return_value=False)

        with patch("server.httpx.AsyncClient", return_value=mock_client_cm):
            ok_resp = await client.post(
                "/api/voice/transcribe",
                files={"file": ("voice_query.webm", io.BytesIO(b"WEBM_BYTES"), "audio/webm")},
                headers={"X-Org-Slug": "amazon"},
            )
            assert ok_resp.status_code == 200
            body = ok_resp.json()
            assert body == {
                "text": "Check the live status of order 7721",
                "provider": "groq-whisper",
                "org_id": "org_amazon",
            }
            mock_http_client.post.assert_awaited_once()
            call_args, call_kwargs = mock_http_client.post.call_args
            assert call_args[0] == "https://api.groq.com/openai/v1/audio/transcriptions"
            assert call_kwargs["data"] == {"model": "whisper-large-v3-turbo"}
            assert call_kwargs["headers"]["Authorization"] == "Bearer gsk_test_voice_key"

        # 6. Upstream Groq error -> HTTP 503
        mock_err_response = MagicMock()
        mock_err_response.status_code = 502
        mock_http_client.post = AsyncMock(return_value=mock_err_response)

        with patch("server.httpx.AsyncClient", return_value=mock_client_cm):
            err_resp = await client.post(
                "/api/voice/transcribe",
                files={"file": ("voice_query.mp3", io.BytesIO(b"MP3_BYTES"), "audio/mpeg")},
                headers={"X-Org-Slug": "flipkart"},
            )
            assert err_resp.status_code == 503
