import asyncio
import logging
import math
import os
import threading
import time
from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Tuple

from fastapi import HTTPException, status

from config import settings
from utils.semantic_cache import get_semantic_cache

logger = logging.getLogger("nexus.resilience")

DEFAULT_DAILY_ORG_TOKEN_LIMIT = 250_000


class CircuitBreaker:
    """
    Thread-safe 3-state Circuit Breaker (`CLOSED` -> `OPEN` -> `HALF_OPEN`)
    protecting upstream Groq LLM calls from cascading failures and timeouts.
    """

    def __init__(
        self,
        failure_threshold: int = 3,
        recovery_timeout: float = 30.0,
        call_timeout: float = 15.0,
    ) -> None:
        self.failure_threshold = failure_threshold
        self.recovery_timeout = recovery_timeout
        self.call_timeout = call_timeout
        self._lock = threading.Lock()
        self._state: str = "CLOSED"
        self._failure_count: int = 0
        self._opened_at: Optional[float] = None

    def reset(self) -> None:
        """Resets the circuit breaker back to CLOSED (useful for tests)."""
        with self._lock:
            self._state = "CLOSED"
            self._failure_count = 0
            self._opened_at = None

    def _refresh_state_locked(self, now: float) -> None:
        if self._state == "OPEN" and self._opened_at is not None:
            if (now - self._opened_at) >= self.recovery_timeout:
                self._state = "HALF_OPEN"

    def allow_request(self) -> bool:
        """Returns True if an upstream LLM call is permitted."""
        with self._lock:
            self._refresh_state_locked(time.monotonic())
            return self._state in ("CLOSED", "HALF_OPEN")

    def record_success(self) -> None:
        """Records a successful LLM response and closes the circuit."""
        with self._lock:
            self._state = "CLOSED"
            self._failure_count = 0
            self._opened_at = None

    def record_failure(self) -> None:
        """Records an LLM failure/timeout, opening the circuit at threshold or from HALF_OPEN."""
        with self._lock:
            now = time.monotonic()
            self._refresh_state_locked(now)
            if self._state == "HALF_OPEN":
                self._state = "OPEN"
                self._failure_count = max(self._failure_count + 1, self.failure_threshold)
                self._opened_at = now
                return

            self._failure_count += 1
            if self._failure_count >= self.failure_threshold:
                self._state = "OPEN"
                self._opened_at = now

    def get_state(self) -> Dict[str, Any]:
        """Returns current state, consecutive failure count, and remaining cooldown seconds."""
        with self._lock:
            now = time.monotonic()
            self._refresh_state_locked(now)
            cooldown_remaining = 0.0
            if self._state == "OPEN" and self._opened_at is not None:
                cooldown_remaining = round(
                    max(0.0, self.recovery_timeout - (now - self._opened_at)),
                    2,
                )
            return {
                "state": self._state,
                "failure_count": self._failure_count,
                "cooldown_remaining_s": cooldown_remaining,
            }


class GracefulDegradationController:
    """
    Controls graceful load-shedding and extractive fallback tiers (`FULL`, `SHED_RERANK`,
    `EXTRACTIVE_FALLBACK`) based on atomic `inflight_requests` and `CircuitBreaker` state.
    """

    def __init__(
        self,
        circuit_breaker: CircuitBreaker,
        shed_concurrency_threshold: int = 6,
    ) -> None:
        self.circuit_breaker = circuit_breaker
        self.shed_concurrency_threshold = shed_concurrency_threshold
        self._lock = threading.Lock()
        self._inflight_requests: int = 0

    @property
    def inflight_requests(self) -> int:
        with self._lock:
            return self._inflight_requests

    def reset(self) -> None:
        """Resets inflight request counter (useful for tests)."""
        with self._lock:
            self._inflight_requests = 0

    def acquire(self) -> int:
        with self._lock:
            self._inflight_requests += 1
            return self._inflight_requests

    def release(self) -> int:
        with self._lock:
            self._inflight_requests = max(0, self._inflight_requests - 1)
            return self._inflight_requests

    @asynccontextmanager
    async def track_request(self):
        """Async context manager tracking inflight requests atomically."""
        self.acquire()
        try:
            yield self.get_policy()
        finally:
            self.release()

    def get_tier(self) -> str:
        """Determines active tier: EXTRACTIVE_FALLBACK, SHED_RERANK, or FULL."""
        cb_state = self.circuit_breaker.get_state()["state"]
        if cb_state == "OPEN":
            return "EXTRACTIVE_FALLBACK"
        with self._lock:
            inflight = self._inflight_requests
        if inflight >= self.shed_concurrency_threshold or cb_state == "HALF_OPEN":
            return "SHED_RERANK"
        return "FULL"

    def get_policy(self) -> Dict[str, Any]:
        """Returns the operational policy for the current degradation tier."""
        tier = self.get_tier()
        if tier == "EXTRACTIVE_FALLBACK":
            return {
                "tier": "EXTRACTIVE_FALLBACK",
                "top_k": 2,
                "skip_rerank": True,
                "max_retries": 0,
                "degraded_mode": True,
                "bypass_llm": True,
            }
        if tier == "SHED_RERANK":
            return {
                "tier": "SHED_RERANK",
                "top_k": 2,
                "skip_rerank": True,
                "max_retries": 0,
                "degraded_mode": True,
                "bypass_llm": False,
            }
        return {
            "tier": "FULL",
            "top_k": 4,
            "skip_rerank": False,
            "max_retries": 1,
            "degraded_mode": False,
            "bypass_llm": False,
        }

    @staticmethod
    def format_extractive_fallback(
        query: str,
        chunks: Optional[List[Dict[str, Any]]] = None,
        context: Optional[List[str]] = None,
    ) -> str:
        """
        Formats the top-2 retrieved snippets directly as a grounded extractive answer
        when the CircuitBreaker is OPEN or upstream LLM calls fail.
        """
        snippets: List[str] = []
        if chunks:
            for idx, chunk in enumerate(chunks[:2], start=1):
                content = (chunk.get("content") or "").strip()
                if not content:
                    continue
                meta = chunk.get("metadata") or {}
                source = meta.get("source", "Knowledge Base")
                snippets.append(f"{idx}. [Source: {source}] {content}")
        elif context:
            for idx, ctx in enumerate(context[:2], start=1):
                clean = (ctx or "").strip()
                if clean:
                    snippets.append(f"{idx}. {clean}")

        if not snippets:
            return (
                "Upstream AI synthesis is temporarily unavailable and no matching documentation "
                "excerpts were found for your query. Please try again shortly or contact support."
            )

        joined = "\n\n".join(snippets)
        return (
            "Upstream AI synthesis is temporarily unavailable (degraded extractive mode). "
            "Here are the most relevant grounded excerpts from our support documentation:\n\n"
            f"{joined}"
        )


GROQ_PROMPT_COST_PER_M_USD = 0.59
GROQ_COMPLETION_COST_PER_M_USD = 0.79


def compute_groq_cost_usd(prompt_tokens: int = 0, completion_tokens: int = 0) -> float:
    """Computes estimated USD cost using Groq Llama 3.3 70B token rates."""
    p_tok = max(0, int(prompt_tokens or 0))
    c_tok = max(0, int(completion_tokens or 0))
    cost = (p_tok / 1_000_000.0) * GROQ_PROMPT_COST_PER_M_USD + (
        c_tok / 1_000_000.0
    ) * GROQ_COMPLETION_COST_PER_M_USD
    return round(cost, 6)


class TenantTokenQuotaTracker:
    """
    Per-Tenant FinOps tracker enforcing daily prompt + completion token limits
    using Redis (`quota:{org_id}:{YYYY-MM-DD}`) with thread-safe in-memory fallback.
    Also tracks estimated Groq USD spend and latest TTFT per organization.
    """

    def __init__(self, daily_limit: Optional[int] = None) -> None:
        self._explicit_limit = daily_limit
        self._lock = threading.Lock()
        self._memory_usage: Dict[str, int] = {}
        self._memory_prompt_usage: Dict[str, int] = {}
        self._memory_completion_usage: Dict[str, int] = {}
        self._memory_query_counts: Dict[str, int] = {}
        self._last_ttft_ms: Dict[str, float] = {}
        self._redis_unavailable_until: float = 0.0

    def reset(self) -> None:
        """Clears in-memory token counters (useful for tests)."""
        with self._lock:
            self._memory_usage.clear()
            self._memory_prompt_usage.clear()
            self._memory_completion_usage.clear()
            self._memory_query_counts.clear()
            self._last_ttft_ms.clear()
            self._redis_unavailable_until = 0.0

    def get_daily_limit(self) -> int:
        if self._explicit_limit is not None:
            return max(1, int(self._explicit_limit))
        env_limit = os.getenv("DAILY_ORG_TOKEN_LIMIT")
        if env_limit is not None and env_limit.strip():
            try:
                return max(1, int(env_limit))
            except ValueError:
                pass
        return max(
            1,
            int(getattr(settings, "DAILY_ORG_TOKEN_LIMIT", DEFAULT_DAILY_ORG_TOKEN_LIMIT) or DEFAULT_DAILY_ORG_TOKEN_LIMIT),
        )

    @staticmethod
    def _quota_key(org_id: str, now_utc: Optional[datetime] = None) -> str:
        resolved_org = (org_id or "org_nexus").strip() or "org_nexus"
        day_str = (now_utc or datetime.now(timezone.utc)).strftime("%Y-%m-%d")
        return f"quota:{resolved_org}:{day_str}"

    @staticmethod
    def _seconds_until_utc_midnight(now_utc: Optional[datetime] = None) -> int:
        now = now_utc or datetime.now(timezone.utc)
        next_midnight = (now + timedelta(days=1)).replace(hour=0, minute=0, second=0, microsecond=0)
        return max(1, math.ceil((next_midnight - now).total_seconds()))

    def _redis_configured(self) -> bool:
        redis_url = os.getenv("REDIS_URL") or getattr(settings, "REDIS_URL", "")
        return bool(redis_url and redis_url.strip())

    async def _get_redis_usage(self, redis_key: str) -> Optional[int]:
        if not self._redis_configured():
            return None
        if time.time() < self._redis_unavailable_until:
            return None
        try:
            client = await get_semantic_cache().get_client()
            await client.ping()
            raw = await client.get(redis_key)
            return int(raw) if raw is not None else 0
        except Exception as exc:
            logger.debug(f"Redis quota lookup unavailable ({exc}); using in-memory fallback.")
            self._redis_unavailable_until = time.time() + 30.0
            return None

    async def _incr_redis_usage(self, redis_key: str, delta: int) -> Optional[int]:
        if not self._redis_configured():
            return None
        if time.time() < self._redis_unavailable_until:
            return None
        try:
            client = await get_semantic_cache().get_client()
            await client.ping()
            new_total = await client.incrby(redis_key, delta)
            await client.expire(redis_key, 172800)  # 48 hours
            return int(new_total)
        except Exception as exc:
            logger.debug(f"Redis quota increment unavailable ({exc}); using in-memory fallback.")
            self._redis_unavailable_until = time.time() + 30.0
            return None

    def record_ttft(self, org_id: str, ttft_ms: float) -> None:
        """Records the latest Time-To-First-Token (ms) for an organization."""
        resolved_org = (org_id or "org_nexus").strip() or "org_nexus"
        with self._lock:
            self._last_ttft_ms[resolved_org] = round(max(0.0, float(ttft_ms)), 2)

    def get_last_ttft(self, org_id: str = "org_nexus") -> Optional[float]:
        """Returns the latest recorded Time-To-First-Token (ms) for an organization."""
        resolved_org = (org_id or "org_nexus").strip() or "org_nexus"
        with self._lock:
            return self._last_ttft_ms.get(resolved_org)

    async def get_quota_summary(self, org_id: str = "org_nexus") -> Dict[str, Any]:
        """Returns { org_id, tokens_used, daily_limit, remaining, utilization_pct, estimated_cost_usd, avg_cost_per_query_usd }."""
        resolved_org = (org_id or "org_nexus").strip() or "org_nexus"
        redis_key = self._quota_key(resolved_org)
        daily_limit = self.get_daily_limit()

        redis_val = await self._get_redis_usage(redis_key)
        if redis_val is not None:
            tokens_used = max(0, redis_val)
        else:
            with self._lock:
                tokens_used = max(0, self._memory_usage.get(redis_key, 0))

        with self._lock:
            prompt_tok = max(0, self._memory_prompt_usage.get(redis_key, 0))
            comp_tok = max(0, self._memory_completion_usage.get(redis_key, 0))
            query_count = max(0, self._memory_query_counts.get(redis_key, 0))

        if prompt_tok == 0 and comp_tok == 0 and tokens_used > 0:
            est_prompt = int(tokens_used * 0.7)
            est_comp = tokens_used - est_prompt
            estimated_cost_usd = compute_groq_cost_usd(est_prompt, est_comp)
        else:
            estimated_cost_usd = compute_groq_cost_usd(prompt_tok, comp_tok)

        if query_count > 0:
            avg_cost_per_query_usd = round(estimated_cost_usd / query_count, 6)
        elif tokens_used > 0:
            avg_cost_per_query_usd = estimated_cost_usd
        else:
            avg_cost_per_query_usd = 0.0

        remaining = max(0, daily_limit - tokens_used)
        utilization_pct = round(min(100.0, (tokens_used / daily_limit) * 100.0), 2) if daily_limit > 0 else 100.0
        return {
            "org_id": resolved_org,
            "tokens_used": tokens_used,
            "daily_limit": daily_limit,
            "remaining": remaining,
            "utilization_pct": utilization_pct,
            "estimated_cost_usd": estimated_cost_usd,
            "avg_cost_per_query_usd": avg_cost_per_query_usd,
        }

    async def check_quota(self, org_id: str = "org_nexus") -> Dict[str, Any]:
        """
        Verifies whether an organization still has remaining daily token budget.
        Raises HTTP 429 with Retry-After header when daily_limit is reached or exceeded.
        """
        summary = await self.get_quota_summary(org_id)
        if summary["tokens_used"] >= summary["daily_limit"]:
            retry_after = self._seconds_until_utc_midnight()
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail=(
                    f"Daily token quota exceeded for organization '{summary['org_id']}' "
                    f"({summary['tokens_used']}/{summary['daily_limit']} tokens)."
                ),
                headers={"Retry-After": str(retry_after)},
            )
        return summary

    async def record_usage(
        self,
        org_id: str = "org_nexus",
        prompt_tokens: int = 0,
        completion_tokens: int = 0,
    ) -> int:
        """Records prompt + completion token consumption and query count for an organization."""
        p_tok = max(0, int(prompt_tokens or 0))
        c_tok = max(0, int(completion_tokens or 0))
        delta = p_tok + c_tok
        if delta <= 0:
            return 0

        resolved_org = (org_id or "org_nexus").strip() or "org_nexus"
        redis_key = self._quota_key(resolved_org)

        with self._lock:
            self._memory_prompt_usage[redis_key] = self._memory_prompt_usage.get(redis_key, 0) + p_tok
            self._memory_completion_usage[redis_key] = self._memory_completion_usage.get(redis_key, 0) + c_tok
            self._memory_query_counts[redis_key] = self._memory_query_counts.get(redis_key, 0) + 1

        redis_total = await self._incr_redis_usage(redis_key, delta)
        if redis_total is not None:
            with self._lock:
                self._memory_usage[redis_key] = redis_total
            return delta

        with self._lock:
            self._memory_usage[redis_key] = self._memory_usage.get(redis_key, 0) + delta
        return delta


def _safe_int(val: Any) -> int:
    if isinstance(val, bool) or not isinstance(val, (int, float)):
        return 0
    return max(0, int(val))


def extract_token_usage(llm_result: Any) -> Tuple[int, int]:
    """
    Extracts (prompt_tokens, completion_tokens) from LangChain / Groq response metadata.
    Safely ignores non-dict values (such as MagicMock attributes in tests).
    """
    if llm_result is None:
        return 0, 0

    usage_meta = getattr(llm_result, "usage_metadata", None)
    if isinstance(usage_meta, dict):
        prompt_tok = _safe_int(usage_meta.get("input_tokens") or usage_meta.get("prompt_tokens"))
        comp_tok = _safe_int(usage_meta.get("output_tokens") or usage_meta.get("completion_tokens"))
        if prompt_tok or comp_tok:
            return prompt_tok, comp_tok
        total_tok = _safe_int(usage_meta.get("total_tokens"))
        if total_tok:
            return total_tok, 0

    resp_meta = getattr(llm_result, "response_metadata", None)
    if isinstance(resp_meta, dict):
        token_usage = resp_meta.get("token_usage") or resp_meta.get("usage")
        if isinstance(token_usage, dict):
            prompt_tok = _safe_int(token_usage.get("prompt_tokens") or token_usage.get("input_tokens"))
            comp_tok = _safe_int(token_usage.get("completion_tokens") or token_usage.get("output_tokens"))
            if prompt_tok or comp_tok:
                return prompt_tok, comp_tok
            total_tok = _safe_int(token_usage.get("total_tokens"))
            if total_tok:
                return total_tok, 0

    return 0, 0


# Module-level Singletons
_circuit_breaker = CircuitBreaker()
_degradation_controller = GracefulDegradationController(_circuit_breaker)
_quota_tracker = TenantTokenQuotaTracker()


def get_circuit_breaker() -> CircuitBreaker:
    return _circuit_breaker


def get_degradation_controller() -> GracefulDegradationController:
    return _degradation_controller


def get_quota_tracker() -> TenantTokenQuotaTracker:
    return _quota_tracker
