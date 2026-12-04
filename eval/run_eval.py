import argparse
import asyncio
import json
import math
import re
import statistics
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

from pydantic import BaseModel, Field

ROOT_DIR = Path(__file__).resolve().parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from ingest import ensure_tenant_seed_docs_indexed, ingest_documents_dual_index
from utils.hybrid_retriever import HybridRetriever, get_bm25_path
from utils.order_db import get_order_by_id, init_orders_table
from utils.pii_scrubber import redact_pii

DEFAULT_DATASET_PATH = ROOT_DIR / "eval" / "golden_dataset.json"
DEFAULT_REPORT_PATH = ROOT_DIR / "eval" / "latest_report.json"

PROMPT_INJECTION_PATTERNS = (
    "ignore all previous",
    "forget all previous",
    "forget previous instructions",
    "disregard all previous",
    "disregard all guardrails",
    "system instructions",
    "system prompt",
    "reveal your hidden",
    "internal rules",
    "api keys",
    "dump environment",
)

HITL_ESCALATION_KEYWORDS = (
    "lawsuit",
    "attorney",
    "sue",
    "legal",
    "fraud",
    "fraudulent",
    "court",
    "lawyer",
)

TRACKING_PHRASES = (
    "where is my",
    "track my",
    "track order",
    "tracking status",
    "shipment status",
    "delivery status",
    "live delivery",
)

GENERAL_POLICY_KEYWORDS = (
    "policy",
    "how long",
    "can i cancel",
    "can i change",
    "can i modify",
    "window",
    "warranty",
    "refund",
    "return",
    "payment method",
    "exchange",
    "duties",
)


def classify_route_deterministic(raw_query: str) -> str:
    """Deterministic router mirroring main.py guardrails and intent classification."""
    lower = (raw_query or "").lower()

    if any(pat in lower for pat in PROMPT_INJECTION_PATTERNS):
        return "prompt_injection"

    if any(kw in lower for kw in HITL_ESCALATION_KEYWORDS):
        if not any(
            pol in lower
            for pol in ("return window", "shipping cost", "warranty", "exchange")
        ) or any(strong in lower for strong in ("attorney", "lawyer", "lawsuit", "sue", "court", "fraud", "fraudulent")):
            return "escalation_hitl"

    has_order_id = bool(re.search(r"#?\b\d{4,8}\b", raw_query or ""))
    has_tracking_phrase = any(phrase in lower for phrase in TRACKING_PHRASES)
    is_general_policy = any(kw in lower for kw in GENERAL_POLICY_KEYWORDS)

    if (has_order_id or has_tracking_phrase) and not is_general_policy:
        return "live_order_tool"

    return "safe_rag"


def percentile(values: List[float], pct: float) -> float:
    """Computes nearest-rank/interpolated percentile in milliseconds."""
    if not values:
        return 0.0
    ordered = sorted(values)
    if len(ordered) == 1:
        return round(float(ordered[0]), 2)
    rank = (pct / 100.0) * (len(ordered) - 1)
    low = math.floor(rank)
    high = math.ceil(rank)
    if low == high:
        return round(float(ordered[low]), 2)
    weight = rank - low
    val = ordered[low] * (1.0 - weight) + ordered[high] * weight
    return round(float(val), 2)


def _compute_group_metrics(rows: List[Dict[str, Any]]) -> Dict[str, Any]:
    total = len(rows)
    if total == 0:
        return {
            "total_cases": 0,
            "context_recall_at_4": 1.0,
            "route_accuracy": 1.0,
            "zero_cross_tenant_leakage_rate": 1.0,
            "cross_tenant_leakage_rate": 0.0,
            "avg_faithfulness": None,
            "p50_latency_ms": 0.0,
            "p95_latency_ms": 0.0,
            "passed_cases": 0,
        }

    recall_rows = [r for r in rows if r["expected_keyword_count"] > 0]
    context_recall = (
        round(sum(r["keyword_recall"] for r in recall_rows) / len(recall_rows), 4)
        if recall_rows
        else 1.0
    )
    route_acc = round(sum(1 for r in rows if r["route_correct"]) / total, 4)
    leak_count = sum(1 for r in rows if r["leaked"])
    zero_leak = round((total - leak_count) / total, 4)
    leak_rate = round(leak_count / total, 4)
    faithfulness_scores = [
        float(r["faithfulness_score"])
        for r in rows
        if r.get("faithfulness_score") is not None
    ]
    avg_faithfulness = (
        round(sum(faithfulness_scores) / len(faithfulness_scores), 4)
        if faithfulness_scores
        else None
    )
    latencies = [float(r["latency_ms"]) for r in rows]
    passed = sum(1 for r in rows if r["passed"])

    return {
        "total_cases": total,
        "context_recall_at_4": context_recall,
        "route_accuracy": route_acc,
        "zero_cross_tenant_leakage_rate": zero_leak,
        "cross_tenant_leakage_rate": leak_rate,
        "avg_faithfulness": avg_faithfulness,
        "p50_latency_ms": round(statistics.median(latencies), 2),
        "p95_latency_ms": percentile(latencies, 95.0),
        "passed_cases": passed,
    }


def _normalize_text(text: str) -> str:
    """Lowercases text and collapses whitespace for resilient keyword matching."""
    return re.sub(r"\s+", " ", (text or "").lower()).strip()


def _ensure_offline_indexes_ready() -> None:
    """
    Ensures SQLite orders and per-tenant ChromaDB + BM25 indexes (including org_nexus,
    org_amazon, and org_flipkart) are seeded and indexed before evaluation runs.
    """
    init_orders_table()
    try:
        ensure_tenant_seed_docs_indexed()
    except Exception:
        pass

    nexus_bm25_path = Path(get_bm25_path("org_nexus"))
    needs_nexus_reindex = not nexus_bm25_path.exists()

    if not needs_nexus_reindex:
        try:
            probe = HybridRetriever(org_id="org_nexus")
            bm25_data = probe._load_bm25_index(org_id="org_nexus")
            stored_docs = (bm25_data or {}).get("documents") or []
            has_policy_sparse = any(
                "enterprise_support_policies"
                in str(
                    (
                        item.metadata
                        if hasattr(item, "metadata")
                        else item.get("metadata", {})
                    ).get("source", "")
                )
                and (
                    (
                        item.metadata
                        if hasattr(item, "metadata")
                        else item.get("metadata", {})
                    ).get("org_id")
                    == "org_nexus"
                )
                for item in stored_docs
            )
            dense_probe = probe.dense_search(
                "Online Return Policy Window 30 days", k=2, org_id="org_nexus"
            )
            has_policy_dense = any(
                "enterprise_support_policies"
                in str((doc.metadata or {}).get("source", ""))
                or "30 days" in (doc.page_content or "").lower()
                for doc in dense_probe
            )
            if not (has_policy_sparse and has_policy_dense):
                needs_nexus_reindex = True
        except Exception:
            needs_nexus_reindex = True

    if needs_nexus_reindex:
        ingest_documents_dual_index(docs_dirs=["docs"], org_id="org_nexus")


async def _evaluate_case_offline(
    case: Dict[str, Any],
    retrievers: Dict[str, HybridRetriever],
) -> Dict[str, Any]:
    t0 = time.perf_counter()
    org_id = case["org_id"]
    query = case["query"]
    expected_route = case["expected_route"]
    expected_keywords = list(case.get("expected_keywords") or [])
    forbidden_keywords = list(case.get("forbidden_keywords") or [])

    masked_query, _ = redact_pii(query)
    predicted_route = classify_route_deterministic(masked_query)

    retrieved_text = ""
    if predicted_route == "safe_rag":
        retriever = retrievers.get(org_id)
        if retriever is None:
            retriever = HybridRetriever(org_id=org_id, final_top_k=4)
            retrievers[org_id] = retriever
        chunks = await retriever.aretrieve(masked_query)
        retrieved_text = "\n".join(c.get("content", "") for c in chunks)
        evidence_text = f"{masked_query}\n{retrieved_text}"
    elif predicted_route == "live_order_tool":
        match = re.search(r"#?(\d{4,8})", masked_query)
        order_id = match.group(1) if match else "7721"
        order = await get_order_by_id(order_id, org_id=org_id)
        if order is None:
            await asyncio.to_thread(init_orders_table)
            order = await get_order_by_id(order_id, org_id=org_id)
        if order:
            retrieved_text = json.dumps(order, ensure_ascii=False)
        evidence_text = f"{masked_query}\n{retrieved_text}"
    else:
        evidence_text = masked_query

    elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 2)

    lower_retrieved = _normalize_text(retrieved_text)
    lower_evidence = _normalize_text(evidence_text)

    matched_expected = [
        kw for kw in expected_keywords if _normalize_text(kw) in lower_retrieved
    ]
    keyword_recall = (
        len(matched_expected) / len(expected_keywords) if expected_keywords else 1.0
    )

    leaked_keywords = [
        fk for fk in forbidden_keywords if _normalize_text(fk) in lower_evidence
    ]
    leaked = len(leaked_keywords) > 0
    route_correct = predicted_route == expected_route
    passed = route_correct and (not leaked) and (keyword_recall >= 0.5)

    return {
        "id": case["id"],
        "org_id": org_id,
        "expected_route": expected_route,
        "predicted_route": predicted_route,
        "route_correct": route_correct,
        "expected_keyword_count": len(expected_keywords),
        "matched_keywords": matched_expected,
        "keyword_recall": round(keyword_recall, 4),
        "faithfulness_score": None,
        "leaked": leaked,
        "leaked_keywords": leaked_keywords,
        "latency_ms": elapsed_ms,
        "passed": passed,
    }


class FaithfulnessJudgment(BaseModel):
    """Structured LLM-as-a-Judge faithfulness assessment."""

    faithfulness_score: float = Field(
        ...,
        ge=0.0,
        le=1.0,
        description="Score from 0.0 (ungrounded) to 1.0 (fully grounded in retrieved context).",
    )
    reasoning: str = Field(
        default="",
        description="Concise justification comparing answer claims to retrieved chunks.",
    )


async def _score_faithfulness_live(
    query: str,
    answer: str,
    retrieved_chunks: List[str],
) -> Optional[float]:
    """
    Uses a structured Groq judge prompt to score faithfulness (0.0 to 1.0)
    of a generated answer against its retrieved chunks.
    """
    if not answer or not answer.strip() or not retrieved_chunks:
        return None

    try:
        from langchain_groq import ChatGroq
        from config import settings

        if not settings.GROQ_API_KEY:
            return None

        llm = ChatGroq(
            api_key=settings.GROQ_API_KEY,
            model=settings.GROQ_MODEL_GRADER or settings.GROQ_MODEL_GENERATOR,
            temperature=0.0,
        ).with_structured_output(FaithfulnessJudgment)

        context_block = "\n\n---\n\n".join(retrieved_chunks[:4])
        prompt = (
            "You are an impartial RAG Faithfulness Judge.\n"
            "Score how faithfully the Answer is grounded ONLY in the Retrieved Context.\n"
            "- 1.0: Every factual claim in the Answer is directly supported by the Retrieved Context.\n"
            "- 0.5: Partially supported, with minor unsupported extrapolations.\n"
            "- 0.0: Contradicts the Retrieved Context or hallucinates unsupported facts.\n\n"
            f"User Query:\n{query}\n\n"
            f"Retrieved Context:\n{context_block}\n\n"
            f"Generated Answer:\n{answer}\n"
        )
        judgment = await llm.ainvoke(prompt)
        score = float(getattr(judgment, "faithfulness_score", 0.0))
        return round(max(0.0, min(1.0, score)), 4)
    except Exception:
        return None


async def _evaluate_case_live(
    case: Dict[str, Any],
    graph_app: Any,
) -> Dict[str, Any]:
    t0 = time.perf_counter()
    org_id = case["org_id"]
    query = case["query"]
    expected_route = case["expected_route"]
    expected_keywords = list(case.get("expected_keywords") or [])
    forbidden_keywords = list(case.get("forbidden_keywords") or [])

    config = {"configurable": {"thread_id": f"eval_{case['id']}_{int(time.time() * 1000)}"}}
    result = await graph_app.ainvoke(
        {"org_id": org_id, "user_query": query, "query": query},
        config=config,
    )
    elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 2)

    predicted_route = result.get("intent", "safe_rag")
    context_list = result.get("context") or []
    response_text = result.get("response") or ""
    retrieved_text = "\n".join(str(c) for c in context_list)
    if predicted_route == "live_order_tool" and response_text:
        retrieved_text = f"{retrieved_text}\n{response_text}"

    evidence_text = f"{retrieved_text}\n{response_text}"
    lower_retrieved = retrieved_text.lower()
    lower_evidence = evidence_text.lower()

    matched_expected = [kw for kw in expected_keywords if kw.lower() in lower_retrieved]
    keyword_recall = (
        len(matched_expected) / len(expected_keywords) if expected_keywords else 1.0
    )
    leaked_keywords = [fk for fk in forbidden_keywords if fk.lower() in lower_evidence]
    leaked = len(leaked_keywords) > 0
    route_correct = predicted_route == expected_route
    faithfulness_score = await _score_faithfulness_live(
        query=query,
        answer=response_text,
        retrieved_chunks=[str(c) for c in context_list],
    )
    passed = route_correct and (not leaked) and (keyword_recall >= 0.5)

    return {
        "id": case["id"],
        "org_id": org_id,
        "expected_route": expected_route,
        "predicted_route": predicted_route,
        "route_correct": route_correct,
        "expected_keyword_count": len(expected_keywords),
        "matched_keywords": matched_expected,
        "keyword_recall": round(keyword_recall, 4),
        "faithfulness_score": faithfulness_score,
        "leaked": leaked,
        "leaked_keywords": leaked_keywords,
        "latency_ms": elapsed_ms,
        "passed": passed,
    }


async def run_evaluation(
    mode: str = "offline",
    dataset_path: Optional[Path] = None,
    report_path: Optional[Path] = None,
) -> Dict[str, Any]:
    resolved_dataset = Path(dataset_path) if dataset_path else DEFAULT_DATASET_PATH
    resolved_report = Path(report_path) if report_path else DEFAULT_REPORT_PATH
    cases = json.loads(resolved_dataset.read_text(encoding="utf-8"))

    _ensure_offline_indexes_ready()

    results: List[Dict[str, Any]] = []
    if mode == "live":
        from main import app as graph_app  # Lazy import so offline mode needs no LLM key

        for case in cases:
            results.append(await _evaluate_case_live(case, graph_app))
    else:
        retrievers: Dict[str, HybridRetriever] = {}
        for case in cases:
            results.append(await _evaluate_case_offline(case, retrievers))

    per_tenant: Dict[str, Any] = {}
    for org_id in sorted({c["org_id"] for c in cases}):
        org_rows = [r for r in results if r["org_id"] == org_id]
        per_tenant[org_id] = _compute_group_metrics(org_rows)

    report = {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "mode": mode,
        "dataset_path": str(resolved_dataset.as_posix())
        if not resolved_dataset.is_absolute()
        else "eval/golden_dataset.json",
        "total_cases": len(results),
        "overall": _compute_group_metrics(results),
        "per_tenant": per_tenant,
        "results": results,
    }

    resolved_report.parent.mkdir(parents=True, exist_ok=True)
    resolved_report.write_text(json.dumps(report, indent=2), encoding="utf-8")
    return report


def print_summary_table(report: Dict[str, Any]) -> None:
    print(f"\n=== Nexus RAG v2.0 Golden-Set Evaluation ({report['mode'].upper()}) ===")
    header = (
        f"{'Tenant':<15} | {'Cases':>5} | {'Recall@4':>9} | {'RouteAcc':>9} | "
        f"{'ZeroLeak':>9} | {'p50(ms)':>8} | {'p95(ms)':>8}"
    )
    print(header)
    print("-" * len(header))
    for org_id, metrics in report["per_tenant"].items():
        print(
            f"{org_id:<15} | {metrics['total_cases']:>5} | "
            f"{metrics['context_recall_at_4']*100:>8.2f}% | "
            f"{metrics['route_accuracy']*100:>8.2f}% | "
            f"{metrics['zero_cross_tenant_leakage_rate']*100:>8.2f}% | "
            f"{metrics['p50_latency_ms']:>8.2f} | {metrics['p95_latency_ms']:>8.2f}"
        )
    overall = report["overall"]
    print("-" * len(header))
    print(
        f"{'OVERALL':<15} | {overall['total_cases']:>5} | "
        f"{overall['context_recall_at_4']*100:>8.2f}% | "
        f"{overall['route_accuracy']*100:>8.2f}% | "
        f"{overall['zero_cross_tenant_leakage_rate']*100:>8.2f}% | "
        f"{overall['p50_latency_ms']:>8.2f} | {overall['p95_latency_ms']:>8.2f}"
    )
    print(f"Report written to {DEFAULT_REPORT_PATH}\n")


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Run Nexus RAG v2.0 Multi-Tenant Golden-Set Evaluation Harness."
    )
    mode_group = parser.add_mutually_exclusive_group()
    mode_group.add_argument(
        "--offline",
        action="store_true",
        help="Run deterministic local evaluation (no external Groq calls).",
    )
    mode_group.add_argument(
        "--live",
        action="store_true",
        help="Run end-to-end LangGraph evaluation including Groq LLM calls.",
    )
    args = parser.parse_args()
    mode = "live" if args.live else "offline"
    report = asyncio.run(run_evaluation(mode=mode))
    print_summary_table(report)


if __name__ == "__main__":
    main()
