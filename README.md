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

**A production-grade, tenant-isolated Agentic RAG control plane combining Hybrid RRF retrieval, Corrective RAG self-correction, 3-state circuit breaking, FinOps TTFT/USD telemetry, and two-way Voice I/O inside a ~300 MB ONNX footprint.**

<p>
  <a href="https://nexus-rag-control-plane.vercel.app"><img src="https://img.shields.io/badge/Live%20Control%20Plane-Vercel%20Edge-000000?style=for-the-badge&logo=vercel&logoColor=white" alt="Live Control Plane" /></a>
  <a href="https://nexus-rag-backend-p9i0.onrender.com/docs"><img src="https://img.shields.io/badge/FastAPI%20Swagger%20Docs-Render%20Cloud-46E3B7?style=for-the-badge&logo=fastapi&logoColor=white" alt="FastAPI Swagger Docs" /></a>
  <a href="#verification-suites"><img src="https://img.shields.io/badge/Pytest%20Suite-103%20Passing-22C55E?style=for-the-badge&logo=pytest&logoColor=white" alt="103 Passing Tests" /></a>
  <a href="#evaluation"><img src="https://img.shields.io/badge/Context%20Recall%404-%E2%89%A5%2090%25-635BFF?style=for-the-badge&logo=target&logoColor=white" alt="Context Recall@4 >= 90%" /></a>
  <a href="#evaluation"><img src="https://img.shields.io/badge/Cross--Tenant%20Leakage-0.0%25-0EA5E9?style=for-the-badge&logo=shield&logoColor=white" alt="0.0% Cross-Tenant Leakage" /></a>
</p>

<p>
  <a href="https://nexus-rag-control-plane.vercel.app">Live Demo</a> &middot;
  <a href="#architecture">Architecture</a> &middot;
  <a href="#visual-tour">Visual Tour</a> &middot;
  <a href="#evaluation">Evaluation</a> &middot;
  <a href="#quickstart">Quickstart</a>
</p>

![Nexus RAG Control Plane](docs/control-plane-dark.png)

</div>

> [!NOTE]
> **Render Free-Tier Cold Start**: The public demo backend runs on Render's 512 MB free tier and sleeps after 15 minutes of inactivity. The first request after spin-down takes ~40–50 seconds while the container boots ONNX Runtime and warms ChromaDB + per-tenant BM25 indices; subsequent requests run in `<850 ms` (or `<15 ms` on Redis semantic cache hits).

---

## Naive RAG vs. Nexus RAG Control Plane

| Dimension | Naive RAG Prototype | Nexus RAG Control Plane |
| :--- | :--- | :--- |
| **Multi-Tenancy** | Single shared index; cross-customer data leakage risk | **4-layer `org_id` isolation**: ChromaDB `where` filters, per-org `data/bm25/{org_id}.pkl`, composite SQLite keys + `upload_{org_id}_*` tables, and `semcache:{org_id}:*` |
| **Hybrid Retrieval** | Dense-only top-$k$ vector similarity | **ChromaDB + per-org BM25Okapi** fused via **RRF (`k=60`)**, neural **FlashRank** cross-encoder reranking, and deterministic **SQLite** structured order lookups |
| **Hallucination Defense** | Single-shot prompt generation on noisy chunks | **CRAG relevance grading** with bounded query reformulation plus **top-2 grounded `EXTRACTIVE_FALLBACK`** when upstream LLMs degrade |
| **Resilience** | Unhandled `500` errors on LLM timeouts or traffic spikes | **3-state Circuit Breaker (`CLOSED` / `OPEN` / `HALF_OPEN`)** + **Degradation Ladder (`FULL` -> `SHED_RERANK` -> `EXTRACTIVE_FALLBACK`)** |
| **FinOps & Observability** | Blind token spend and opaque latency | **Live `ttft_ms`**, per-query **USD cost** (`$0.59/1M` prompt, `$0.79/1M` completion), **Redis daily token quotas (`HTTP 429`)**, and **Langfuse** tracing |
| **Async Write-Path** | Synchronous upload endpoints blocking the event loop | **Non-blocking `HTTP 202` ingestion worker** (`asyncio.create_task`) with tenant-scoped `GET /api/ingest/status/{job_id}` polling |
| **AI Quality Gate** | Ad-hoc manual prompt checking | **18-case multi-tenant Golden-Set Harness (`eval/run_eval.py`)** measuring offline `Recall@4` and `--live` **LLM-as-a-Judge Faithfulness** |

---

<a id="architecture"></a>

## System Architecture

```mermaid
flowchart TD
    subgraph Client["React Control Plane & Voice I/O"]
        UI["React 18 + Vite UI + Retrieval Inspector"]
        VoiceUI["Two-Way Voice I/O: Web Speech API + TTS"]
    end

    UI -->|"SSE Stream / REST (JWT or X-Org-Slug)"| Gateway
    VoiceUI -->|"Audio <= 10MB (.webm/.wav/.mp3)"| VoiceAPI

    subgraph API["FastAPI Multi-Tenant Gateway & FinOps"]
        Gateway["Tenant Context Resolver: JWT > X-Org-Slug > org_nexus"]
        FinOps["Token FinOps Tracker: quota:{org_id}:{date}, TTFT ms, USD"]
        VoiceAPI["POST /api/voice/transcribe: Groq Whisper whisper-large-v3-turbo"]
        IngestAPI["POST /api/ingest/upload -> HTTP 202 Async Worker"]
    end

    Gateway --> FinOps
    FinOps --> Guardrail

    subgraph Orchestrator["4-Branch LangGraph Orchestrator"]
        Guardrail["PII Scrubber + Groq Intent Router"]
        Cache{"Redis Semantic Cache: semcache:{org_id}:*"}

        Guardrail -->|"Branch 1: prompt_injection"| Refusal["Safe Refusal Node"]
        Guardrail -->|"Branch 2: escalation_hitl"| HITL["HITL Supervisor Pause (Same-Org RBAC)"]
        Guardrail -->|"Branch 3: live_order_tool"| OrderDB["Partitioned SQLite: orders & upload_{org_id}_*"]
        Guardrail -->|"Branch 4: safe_rag"| Cache

        Cache -->|"HIT (< 15ms, $0.00)"| StreamOut["SSE Stream + done (ttft_ms, query_cost_usd)"]
        Cache -->|"MISS"| Hybrid["ChromaDB + per-org BM25 RRF k=60"]
        Hybrid --> FlashRank["FlashRank Reranker (or SHED_RERANK Top-2)"]
        FlashRank --> CRAG{"CRAG Relevance Grader"}
        CRAG -->|"Irrelevant (Max 1 Retry)"| Rewrite["Query Reformulation"]
        Rewrite --> Hybrid
        CRAG -->|"Relevant"| CB{"3-State Circuit Breaker"}
        CB -->|"CLOSED / HALF_OPEN"| GroqLLM["Groq Llama 3.3 Generator"]
        CB -->|"OPEN (3 Failures)"| Fallback["EXTRACTIVE_FALLBACK: Top-2 Grounded Snippets"]
    end

    GroqLLM --> StreamOut
    Fallback --> StreamOut
    Refusal --> StreamOut
    OrderDB --> StreamOut
    HITL --> StreamOut
    StreamOut --> Langfuse["Langfuse Cloud Observability"]
```

---

## Core Engineering Pillars

- **~300 MB ONNX Runtime Optimization**: Replaces multi-gigabyte PyTorch/CUDA stacks with quantized `fastembed` (`all-MiniLM-L6-v2`, 384 dims) on ONNX Runtime C++ and decouples offline Ragas packages into `requirements-eval.txt`—cutting resident RAM by ~73% (`~1.2 GB` -> `~300 MB`) and container size by ~77% (`~3.8 GB` -> `~850 MB`).
- **4-Layer Multi-Tenant Isolation**: Enforces strict `org_id` boundaries across ChromaDB metadata filters, per-org BM25 pickles (`data/bm25/{org_id}.pkl`), partitioned SQLite tables (`orders`, `users`, `upload_{org_id}_*`), and namespaced Redis keys (`semcache:{org_id}:*`, `quota:{org_id}:{YYYY-MM-DD}`). Cross-tenant HITL overrides return `HTTP 403`.
- **Self-Healing Resilience & FinOps**: Combines a 3-state Circuit Breaker (`CLOSED` -> `OPEN` -> `HALF_OPEN`) with a concurrent load-shedding ladder (`FULL` -> `SHED_RERANK` at `>= 6` inflight requests -> `EXTRACTIVE_FALLBACK`), live Time-To-First-Token (`ttft_ms`) telemetry, and per-tenant USD spend tracking (`$0.59/1M` prompt, `$0.79/1M` completion).
- **Non-Blocking Async Ingestion & Two-Way Voice**: Processes `.pdf`, `.xlsx`, `.xls`, `.csv`, `.md`, and `.txt` uploads via an `HTTP 202` background worker (`GET /api/ingest/status/{job_id}`), and pairs browser Web Speech STT/TTS with an async `POST /api/voice/transcribe` Groq Whisper (`whisper-large-v3-turbo`) fallback.

---

<a id="visual-tour"></a>

## Visual Tour

| Dark Control Plane & Live Inspector | StateGraph Topology Visualizer |
| :---: | :---: |
| [![Dark Control Plane](docs/control-plane-dark.png)](docs/control-plane-dark.png) | [![StateGraph Inspector](docs/stategraph-inspector.png)](docs/stategraph-inspector.png) |
| **Adaptive Dark Control Plane** — Live SSE stage strip, FlashRank top-4 scores, TTFT/USD FinOps rail, and Voice I/O controls. | **4-Branch LangGraph Visualizer** — Interactive `@xyflow/react` topology showing Guardrails, Order Tool, CRAG loop, and HITL pause. |

| Multi-Tenant Workspace Isolation | Light Enterprise Control Plane |
| :---: | :---: |
| [![Multi-Tenant Workspace](docs/multi-tenant-workspace.png)](docs/multi-tenant-workspace.png) | [![Light Control Plane](docs/control-plane-light.png)](docs/control-plane-light.png) |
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
├── frontend/                  # React 18 + Vite + Tailwind + Framer Motion + @xyflow/react UI
└── docs/                      # Control plane & StateGraph showcase screenshots
```

---

<div align="center">
  Built and architected by <a href="https://github.com/RajdeepAnandkumarSingh"><strong>Rajdeep Anandkumar Singh</strong></a>
</div>
