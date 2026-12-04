---
Title: Nexus RAG v2.0 API
emoji: 🛡️
colorFrom: blue
colorTo: indigo
sdk: docker
app_port: 7860
---

<div align="center">

# NEXUS RAG — Enterprise Multi-Tenant Agentic Control Plane

**Nexus RAG is a multi-tenant AI customer support engine that isolates every organization's documents, order records, and semantic cache behind strict `org_id` boundaries. It solves cross-tenant data leaks, exact-ID search failures, and LLM hallucinations by pairing hybrid vector-plus-keyword retrieval with Corrective RAG self-reflection, 3-state circuit breaking, live TTFT/USD FinOps telemetry, and two-way Voice I/O inside a ~300 MB ONNX container.**

<p>
  <a href="https://nexus-rag-control-plane.vercel.app"><img src="https://img.shields.io/badge/Live%20Control%20Plane-Vercel%20Edge-000000?style=for-the-badge&logo=vercel&logoColor=white" alt="Live Control Plane" /></a>
  <a href="https://nexus-rag-backend-p9i0.onrender.com/docs"><img src="https://img.shields.io/badge/FastAPI%20Swagger%20Docs-Render%20Cloud-46E3B7?style=for-the-badge&logo=fastapi&logoColor=white" alt="FastAPI Swagger Docs" /></a>
  <a href="#verification-suites"><img src="https://img.shields.io/badge/Pytest%20Suite-103%20Passing-22C55E?style=for-the-badge&logo=pytest&logoColor=white" alt="103 Passing Tests" /></a>
  <a href="#evaluation"><img src="https://img.shields.io/badge/Context%20Recall%404-%E2%89%A5%2090%25-635BFF?style=for-the-badge&logo=target&logoColor=white" alt="Context Recall@4 >= 90%" /></a>
  <a href="#evaluation"><img src="https://img.shields.io/badge/Cross--Tenant%20Leakage-0.0%25-0EA5E9?style=for-the-badge&logo=shield&logoColor=white" alt="0.0% Cross-Tenant Leakage" /></a>
</p>

<p>
  <a href="#the-problem">The Problem</a> &middot;
  <a href="#architecture">Architecture</a> &middot;
  <a href="#theoretical-foundations">Theoretical Foundations</a> &middot;
  <a href="#visual-tour">Visual Tour</a> &middot;
  <a href="#evaluation">Evaluation</a> &middot;
  <a href="#quickstart">Quickstart</a>
</p>

![Nexus RAG Control Plane](docs/screenshots/control-plane-dark.png)

</div>

> [!NOTE]
> **Render Free-Tier Cold Start**: The hosted demo backend runs on Render's 512 MB free tier and sleeps after 15 minutes of inactivity. The first request after spin-down takes ~40–50 seconds while the container boots ONNX Runtime and warms ChromaDB + per-tenant BM25 indices; subsequent requests execute in `<850 ms` (or `<15 ms` on Redis semantic cache hits).

---

<a id="the-problem"></a>

## Why Nexus RAG Exists

Most "tutorial RAG" demos break the moment they leave a developer's laptop. When deployed for real businesses serving multiple customers or internal departments, linear vector-search chains suffer from five structural failure modes:

1. **Cross-Tenant Data Leaks:** Dumping every organization's documents into a single shared vector index risks exposing Company A's private return policies or order records to Company B whenever semantic similarity overlaps.
2. **Semantic Blindness on Exact Identifiers:** Dense vector embeddings capture broad conceptual meaning ("refund policy") but frequently fail on exact order numbers (`#7721`), SKUs, and policy codes that carry zero semantic neighborhood.
3. **Confident Hallucinations on Weak Context:** Standard linear RAG chains force an LLM to synthesize an answer even when retrieved chunks are off-topic—producing fluent, high-confidence fabrications.
4. **Unbounded Latency & Token Burn:** Sending every repetitive customer question through embedding, reranking, and 70B/120B LLM generation wastes budget and leaves operators blind to Time-to-First-Token (`ttft_ms`) and per-query USD cost.
5. **Fragile Upstream Dependencies:** When an external LLM provider returns `HTTP 429` rate limits or times out under load, naive RAG pipelines crash the user session with an unhandled `HTTP 500`.

### Naive RAG Prototype vs. Nexus RAG Control Plane

| Failure Mode / Dimension | Naive RAG Prototype | Nexus RAG Control Plane |
| :--- | :--- | :--- |
| **Multi-Tenancy** | Single shared index; UI-only filtering | **4-layer `org_id` isolation**: ChromaDB `where={"org_id": org_id}`, per-org `data/bm25/{org_id}.pkl`, composite SQLite keys + `upload_{org_id}_*` tables, and `semcache:{org_id}:*` |
| **Hybrid Retrieval** | Dense-only top-$k$ cosine search | **ChromaDB + per-org BM25Okapi** fused via **RRF (`k=60`)**, **FlashRank** cross-encoder reranking, and deterministic **SQLite** order lookups |
| **Hallucination Defense** | Single-shot generation regardless of chunk quality | **CRAG relevance grading** with bounded query reformulation (`max_retries=1`) plus **top-2 grounded `EXTRACTIVE_FALLBACK`** when upstream LLMs fail |
| **Resilience** | Unhandled `500` errors on upstream outages or spikes | **3-state Circuit Breaker (`CLOSED` / `OPEN` / `HALF_OPEN`)** + **Degradation Ladder (`FULL` -> `SHED_RERANK` -> `EXTRACTIVE_FALLBACK`)** |
| **FinOps & Observability** | No cost tracking, no cache, no latency breakdown | **Live `ttft_ms`**, per-query **USD spend** (`$0.59/1M` prompt, `$0.79/1M` completion), **Redis daily token quotas (`HTTP 429`)**, and **Langfuse** traces |
| **Async Write-Path** | Synchronous uploads blocking FastAPI workers | **Non-blocking `HTTP 202` ingestion worker** (`asyncio.create_task`) with tenant-scoped `GET /api/ingest/status/{job_id}` polling |
| **AI Quality Gate** | Manual spot-checking in a notebook | **18-case Golden-Set Harness (`eval/run_eval.py`)** measuring offline `Recall@4` / zero leakage and `--live` **LLM-as-a-Judge Faithfulness** |

---

<a id="architecture"></a>

## System Architecture

```mermaid
flowchart TD
    subgraph Client["React 19 Control Plane & Two-Way Voice I/O"]
        UI["React 19 + Vite UI + SSE Retrieval Inspector"]
        VoiceUI["Two-Way Voice I/O: Web Speech API + TTS Readout"]
    end

    UI -->|"SSE Stream & REST (JWT + X-Org-Slug)"| Gateway
    VoiceUI -->|"Audio <= 10MB (.webm/.wav/.mp3)"| VoiceAPI

    subgraph API["FastAPI Multi-Tenant Gateway & FinOps"]
        Gateway["Tenant Context Resolver: JWT > X-Org-Slug > org_nexus"]
        FinOps["Token FinOps & TTFT Tracker: quota:{org_id}:{date}, ttft_ms, USD"]
        VoiceAPI["POST /api/voice/transcribe: Groq Whisper whisper-large-v3-turbo"]
        IngestWorker["Async HTTP 202 Ingestion Worker: GET /api/ingest/status/{job_id}"]
    end

    Gateway --> FinOps
    Gateway --> IngestWorker
    FinOps --> Guardrail

    subgraph Orchestrator["4-Branch LangGraph Stateful Orchestrator"]
        Guardrail["Guardrail & Router: PII Scrubber + Groq Intent Router"]
        Cache{"Redis Semantic Cache: semcache:{org_id}:*"}

        Guardrail -->|"Branch 1: prompt_injection"| Refusal["Safe Refusal Node"]
        Guardrail -->|"Branch 2: escalation_hitl"| HITL["HITL Escalation Pause (Same-Org Supervisor RBAC)"]
        Guardrail -->|"Branch 3: live_order_tool"| OrderDB["SQLite B-Tree Lookup: orders & upload_{org_id}_*"]
        Guardrail -->|"Branch 4: safe_rag"| Cache

        Cache -->|"HIT (< 15ms, $0.00)"| StreamOut["SSE Stream & done (ttft_ms, tokens_used, query_cost_usd)"]
        Cache -->|"MISS"| Hybrid["Hybrid Search: ChromaDB (org_id) + per-org BM25 RRF k=60"]
        Hybrid --> DegLadder{"Graceful Degradation Ladder"}
        DegLadder -->|"FULL"| FlashRank["FlashRank Cross-Encoder (Top-4)"]
        DegLadder -->|"SHED_RERANK (inflight >= 6)"| ShedTop2["Skip Rerank (Top-2, max_retries=0)"]
        FlashRank --> CRAG{"CRAG Self-Correction Loop"}
        ShedTop2 --> CRAG
        CRAG -->|"Irrelevant (Max 1 Retry)"| Rewrite["Query Reformulation"]
        Rewrite --> Hybrid
        CRAG -->|"Relevant"| CB{"3-State Circuit Breaker (CLOSED / OPEN / HALF_OPEN)"}
        CB -->|"CLOSED / HALF_OPEN"| Synth["Grounded Synthesizer (Groq Llama 3.3)"]
        CB -->|"OPEN (3 Failures)"| Fallback["EXTRACTIVE_FALLBACK: Top-2 Grounded Snippets"]
    end

    subgraph Storage["4-Layer org_id Storage & Observability"]
        StorageLayer["ChromaDB Metadata Filter | data/bm25/{org_id}.pkl | Partitioned SQLite | Redis"]
        Langfuse["Langfuse Cloud Distributed Tracing"]
    end

    IngestWorker --> StorageLayer
    Hybrid <--> StorageLayer
    OrderDB <--> StorageLayer
    Synth --> StreamOut
    Fallback --> StreamOut
    Refusal --> StreamOut
    OrderDB --> StreamOut
    HITL --> StreamOut
    StreamOut --> Langfuse
```

---

<a id="theoretical-foundations"></a>

## Theoretical Foundations & Production Trade-Offs

### 1. Hybrid Retrieval & Reciprocal Rank Fusion (`RRF, k=60`)

Dense bi-encoder embeddings (`all-MiniLM-L6-v2`) map queries and documents into a continuous 384-dimensional vector space, excelling at **semantic recall** (e.g., matching *"can I send back a broken laptop?"* to *"damaged electronics return policy"*). However, dense vectors struggle with **exact lexical precision** on rare identifiers (`#7721`, `SKU-904`, `Ekart`). Conversely, **BM25Okapi** computes exact TF-IDF term-frequency saturation and inverse document frequency, excelling on exact tokens while missing synonyms.

Rather than calibrating brittle linear weights between incompatible cosine similarities and unbounded BM25 scores, Nexus RAG fuses both candidate lists (`top-15` dense + `top-15` sparse) using **Reciprocal Rank Fusion (RRF)**:

$$RRF(d) = \sum_{r \in \{\text{dense}, \text{bm25}\}} \frac{1}{60 + \text{rank}_r(d)}$$

**Why $k = 60$?** The smoothing constant $k=60$ dampens the dominance of an outlier rank-1 match from a single retriever while strongly rewarding **multi-retriever consensus**—documents ranked well by *both* ChromaDB and BM25 naturally float to the top without score normalization hacks.

### 2. Two-Stage Retrieval: Bi-Encoder + Cross-Encoder Reranking (`FlashRank`)

Running a cross-attention transformer over an entire corpus is computationally prohibitive ($O(N)$ forward passes per query). Nexus RAG separates retrieval into two mathematically complementary stages:

1. **Stage 1 — Bi-Encoder Candidate Generation ($O(1)$ / Sub-Millisecond):** Document vectors are precomputed once at ingestion time via quantized ONNX `all-MiniLM-L6-v2` and indexed in ChromaDB alongside per-org BM25 pickles.
2. **Stage 2 — Cross-Encoder Reranking (`ms-marco-MiniLM-L-12-v2`):** FlashRank concatenates `[CLS] query [SEP] chunk [SEP]` for the fused candidates and performs **full token-level self-attention** across query and document terms simultaneously, outputting calibrated relevance logits for the top 4 chunks.

### 3. Cyclic CRAG `StateGraph` Orchestration

A linear RAG pipeline cannot recover when retrieval returns weak context. Nexus RAG models orchestration as a **cyclic LangGraph `StateGraph`** with 4 deterministic branches and a bounded self-correction loop:

- **Guardrail & PII Scrubber (`guardrail_and_router`):** Regex-scrubs emails, phone numbers, and card numbers before external LLM calls, then routes into `prompt_injection` (`safe_refusal`), `escalation_hitl` (`human_review_node`), `live_order_tool` (direct SQLite B-tree lookup for `#7721`), or `safe_rag`.
- **CRAG Self-Correction Loop:** `grade_documents_node` uses structured Pydantic output (`GradeResult`) to verify chunk relevance *before* generation. If irrelevant and `retry_count < policy["max_retries"]` (`1` under `FULL` load), `rewrite_query` reformulates the query and loops back to `retrieve` (up to 2 total retrieval passes) before escalating to `human_review_node` (`HITL`) if evidence remains insufficient.
- **Human-in-the-Loop (`HITL`) Checkpoints:** High-liability triggers (legal threats, fraud disputes, or exhausted CRAG retries) pause execution cleanly via LangGraph checkpoints and require a same-org `Supervisor` JWT on `POST /api/chat/resume` (`HTTP 403` on cross-tenant attempts).

### 4. 4-Layer `org_id` Storage Isolation

UI-level filtering is never enough to prevent cross-tenant leakage. Nexus RAG resolves `org_id` at the FastAPI dependency boundary (enforcing strict precedence: authenticated `JWT org_id` > `X-Org-Slug` header > `org_nexus`) and enforces isolation independently at all four storage layers:

1. **ChromaDB Metadata Predicates:** Every retrieval query injects `where={"org_id": org_id}`.
2. **Physically Isolated BM25 Pickles:** Sparse keyword corpora are stored and loaded per tenant at `data/bm25/{org_id}.pkl`.
3. **Partitioned SQLite Schema:** `orders` and `users` enforce composite keys scoped by `org_id`, and uploaded CSV/XLSX sheets are materialized into org-prefixed tables (`upload_{org_id}_{table_name}`).
4. **Namespaced Redis Keys:** Semantic cache entries (`semcache:{org_id}:{hash}`) and HITL escalation records are strictly tenant-scoped; uploading a file invalidates only that organization's cache keys.

### 5. 3-State Circuit Breaker, Degradation Ladder & FinOps

- **3-State Circuit Breaker (`CLOSED` -> `OPEN` -> `HALF_OPEN`):** Trips `OPEN` after 3 consecutive upstream Groq failures (30-second cooldown) and tests recovery via `HALF_OPEN`. While `OPEN`, `grade_documents_node` and `generate_node` bypass Groq entirely and return top-2 grounded excerpts (`EXTRACTIVE_FALLBACK`, `degraded_mode=True`).
- **Graceful Degradation Ladder:** `GracefulDegradationController` monitors concurrent inflight requests. At `>= 6` concurrent requests (`SHED_RERANK`), it skips FlashRank reranking, caps `top_k=2`, and sets `max_retries=0` to protect tail latency.
- **Semantic Cache & FinOps:** Queries hitting `semcache:{org_id}:*` at cosine similarity `>= 0.92` bypass retrieval and LLM inference (`<15 ms`, `$0.00` token spend). Every request records `ttft_ms`, daily quota usage (`quota:{org_id}:{YYYY-MM-DD}`, enforcing `HTTP 429` + `Retry-After`), and estimated USD cost using Groq Llama 3.3 70B rates (`$0.59 / 1M` prompt, `$0.79 / 1M` completion).

### 6. Built for Reality: ONNX `~300 MB` RAM & AI Quality Gates

- **ONNX `~300 MB` RAM Optimization:** Standard `sentence-transformers` pulls multi-gigabyte PyTorch and CUDA binaries (~1.2 GB RSS), causing immediate `OOMKilled` (`Exit Code 137`) crashes on 512 MB cloud tiers. Compiling `fastembed` (`all-MiniLM-L6-v2`) on C++ ONNX Runtime and isolating offline Ragas dependencies into `requirements-eval.txt` keeps resident memory around `~300 MB` with exact 384-dim vector parity.
- **Software Tests vs. Golden-Set AI Evaluation:** The **103-test `pytest` suite** verifies deterministic software contracts (multi-tenant isolation, Argon2id/JWT auth, sliding-window `429` limits, circuit breaker transitions, `HTTP 202` async ingestion, and Whisper audio validation). Separately, **`eval/run_eval.py`** acts as the quantitative AI Quality Gate across 18 multi-tenant cases—measuring offline `Context Recall@4`, route accuracy, and `0.0%` cross-tenant leakage, plus `--live` structured **LLM-as-a-Judge Faithfulness** (`FaithfulnessJudgment`).
- **Horizontal Scale Path:** Embedded ChromaDB + SQLite is intentionally chosen for zero-ops single-node isolation and deterministic local verification. Because retrieval and persistence are encapsulated behind `HybridRetriever`, `order_db.py`, and `SemanticCache`, scaling to 50+ concurrent enterprise tenants cleanly migrates vector + full-text search to **PostgreSQL (`pgvector` + `tsvector` with Row-Level Security)** and offloads `HTTP 202` ingestion tasks to **Redis Streams** workers.

---

<a id="visual-tour"></a>

## Visual Tour

| Dark Control Plane & Live Inspector | StateGraph Topology Visualizer |
| :---: | :---: |
| [![Dark Control Plane](docs/screenshots/control-plane-dark.png)](docs/screenshots/control-plane-dark.png) | [![StateGraph Inspector](docs/screenshots/stategraph-inspector.png)](docs/screenshots/stategraph-inspector.png) |
| **Adaptive Dark Control Plane** — Live SSE stage strip, FlashRank top-4 scores, TTFT/USD FinOps rail, and Voice I/O controls. | **4-Branch LangGraph Visualizer** — Interactive `@xyflow/react` topology showing Guardrails, Order Tool, CRAG loop, and HITL pause. |

| Multi-Tenant Workspace Isolation | Light Enterprise Control Plane |
| :---: | :---: |
| [![Multi-Tenant Workspace](docs/screenshots/multi-tenant-workspace.png)](docs/screenshots/multi-tenant-workspace.png) | [![Light Control Plane](docs/screenshots/control-plane-light.png)](docs/screenshots/control-plane-light.png) |
| **Multi-Tenant Workspace Switcher** — Isolated `Nexus`, `Amazon`, `Flipkart`, and self-registered org contexts with scoped presets. | **Light Enterprise View** — Stripe & Tata Neu-inspired glassmorphic surfaces, async upload modal, and 1-Click RBAC login. |

---

## Technical Reference

<details>
<summary><strong>REST &amp; SSE API Reference Table</strong></summary>

| Method & Endpoint | Auth / RBAC | Description |
| :--- | :--- | :--- |
| `POST /api/auth/signup` | Public (Rate-limited) | Register user under an org (`org_slug`), returns `HS256` JWT + refresh token |
| `POST /api/auth/login` | Public (Rate-limited) | Authenticate with Argon2id + 15-min lockout after 5 failures |
| `POST /api/auth/refresh` | Refresh Token | Rotate 7-day refresh session and preserve `org_id` / `org_slug` claims |
| `POST /api/auth/logout` | Optional JWT | Revoke refresh session and clear `HttpOnly` cookie |
| `GET /api/auth/me` | Optional JWT | Return current authenticated user profile or `authenticated: false` |
| `GET /api/orgs` | Public | List available tenant workspaces (`nexus`, `amazon`, `flipkart`, custom) |
| `POST /api/orgs/register` | Public (3/hr limit) | Self-service tenant onboarding with initial Supervisor account |
| `GET /api/orgs/presets` | Tenant Context | Return grounded `TEST-01`–`TEST-05` tenant presets + `TEST-06`–`TEST-08` guardrails |
| `POST /api/ask` | Tenant + Quota | Synchronous RAG query endpoint with semantic cache & FinOps quota enforcement |
| `POST /api/chat/stream` | Tenant + Quota | SSE streaming pipeline emitting stage events, `ttft_ms`, `tokens_used`, and `query_cost_usd` |
| `POST /api/chat/resume` | Supervisor (Same-Org) | Resume HITL-paused LangGraph thread (`HTTP 403` on cross-tenant attempt) |
| `POST /api/ingest/upload` | Supervisor (Same-Org) | Enqueue `.pdf`/`.xlsx`/`.csv`/`.md`/`.txt` ingestion (`HTTP 202` + `job_id`) |
| `GET /api/ingest/status/{job_id}` | Authenticated (Same-Org) | Poll async ingestion job progress, chunks indexed, and generated prompts |
| `POST /api/voice/transcribe` | Tenant + Rate-limit | Transcribe `<=10 MB` audio via Groq `whisper-large-v3-turbo` (`HTTP 503` if unconfigured) |
| `GET /api/telemetry` | Tenant Context | Return RAGAS metrics, index counts, Circuit Breaker state, `ttft_ms`, and `tenant_quota` |
| `GET /api/eval/summary` | Public | Return latest `eval/latest_report.json` Golden-Set evaluation metrics |

</details>

<details>
<summary><strong>Environment Variables (<code>.env</code>) Reference</strong></summary>

| Variable | Default / Example | Purpose |
| :--- | :--- | :--- |
| `GROQ_API_KEY` | `gsk_...` | Groq API key for routing, grading, generation, LLM judge, and Whisper STT |
| `GROQ_MODEL_ROUTER` | `openai/gpt-oss-20b` | Fast intent router and CRAG relevance grader model |
| `GROQ_MODEL_GENERATOR` | `openai/gpt-oss-120b` | Primary answer synthesis model |
| `REDIS_URL` | `redis://localhost:6379/0` | Redis connection URL (`redis://redis:6379/0` inside Docker Compose) |
| `SEMANTIC_CACHE_TTL` | `86400` | Semantic cache TTL in seconds (24 hours) |
| `SEMANTIC_CACHE_THRESHOLD` | `0.92` | Minimum cosine similarity for semantic cache hit |
| `DAILY_ORG_TOKEN_LIMIT` | `50000` | Daily prompt + completion token budget per `org_id` |
| `JWT_SECRET_KEY` | `64-char-random-hex` | Secret key for `HS256` access token signing |
| `FRONTEND_URL` | `https://nexus-rag-control-plane.vercel.app` | Allowed CORS origin for the React Control Plane |
| `LANGFUSE_PUBLIC_KEY` | `pk-lf-...` | Optional Langfuse tracing public key |
| `LANGFUSE_SECRET_KEY` | `sk-lf-...` | Optional Langfuse tracing secret key |
| `LANGFUSE_BASE_URL` | `https://cloud.langfuse.com` | Langfuse host endpoint |
| `VITE_API_URL` | `http://localhost:8000` | Frontend API base URL in `frontend/.env` (`http://localhost:7860` for Compose) |

</details>

---

<a id="quickstart"></a>

## Quickstart

### Option 1: Docker Compose (FastAPI + Redis)

```bash
cp .env.example .env
# Add your GROQ_API_KEY to .env
docker compose up --build -d
```

- **FastAPI API & Swagger Docs**: `http://localhost:7860/docs`
- **Redis Cache & FinOps Store**: `localhost:6379` (`REDIS_URL=redis://redis:6379/0`)

### Option 2: Local Development (`uvicorn` + `npm run dev`)

```bash
# 1. Configure environment
cp .env.example .env
cp frontend/.env.example frontend/.env

# 2. Install backend runtime & seed ChromaDB / per-org BM25 / SQLite
pip install -r requirements.txt
python ingest.py

# 3. Start FastAPI backend
uvicorn server:server --reload --port 8000
```

```bash
# 4. In a second terminal, launch the React Control Plane
cd frontend
npm install
npm run dev
```

- **React Control Plane**: `http://localhost:3000`
- **FastAPI Swagger Docs**: `http://localhost:8000/docs`

---

<a id="evaluation"></a>
<a id="verification-suites"></a>

## Verification & Evaluation Suites

```bash
# Run full 103-test pytest suite (multi-tenant isolation, circuit breaker, FinOps, SSE, Voice)
pytest -v

# Run 18-case Golden-Set offline evaluation (Recall@4, Route Accuracy, Zero Leakage)
python eval/run_eval.py --offline

# Run live Golden-Set evaluation with Groq LLM-as-a-Judge Faithfulness scoring
python eval/run_eval.py --live
```

---

## Repository Structure

```text
RAG_PROJECT/
├── server.py                  # FastAPI gateway, SSE stream, async 202 ingest, Whisper voice, telemetry
├── main.py                    # 4-branch LangGraph StateGraph (Guardrail, SQLite, CRAG, Circuit Breaker)
├── ingest.py                  # Multi-format ingestion, ChromaDB + per-org BM25 + SQLite seeding
├── config.py                  # pydantic-settings configuration
├── Dockerfile                 # Multi-stage ONNX (~300 MB RAM) production image (port 7860)
├── docker-compose.yml         # Multi-service orchestration (nexus-api + redis:7-alpine)
├── utils/
│   ├── auth.py                # Argon2id, HS256 JWT, refresh rotation, sliding-window 429, RBAC
│   ├── hybrid_retriever.py    # Tenant-filtered ChromaDB + per-org BM25Okapi + RRF k=60 + FlashRank
│   ├── order_db.py            # Partitioned SQLite order lookups & org-prefixed CSV/XLSX tables
│   ├── pii_scrubber.py        # Regex PII redaction before LLM routing
│   ├── resilience.py          # 3-state Circuit Breaker, Degradation Controller, FinOps TTFT/USD tracker
│   └── semantic_cache.py      # Tenant-namespaced Redis semantic cache (semcache:{org_id}:*)
├── eval/
│   ├── golden_dataset.json    # 18-case multi-tenant golden benchmark
│   ├── latest_report.json     # Latest evaluation report served at GET /api/eval/summary
│   └── run_eval.py            # Offline Recall@4 & --live LLM-as-a-Judge Faithfulness runner
├── tests/                     # 103 pytest unit & integration tests across 11 test modules
├── frontend/                  # React 19 + Vite + Tailwind + Framer Motion + @xyflow/react UI
└── docs/screenshots/          # Control plane & StateGraph showcase screenshots
```

---

<div align="center">
  Built and architected by <a href="https://github.com/RajdeepAnandkumarSingh"><strong>Rajdeep Anandkumar Singh</strong></a>
</div>
