import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Activity,
  Shield,
  ShieldCheck,
  Database,
  Cpu,
  CheckCircle,
  AlertTriangle,
  UserCheck,
  Send,
  Layers,
  RefreshCw,
  FileText,
  Zap,
  ChevronDown,
  ChevronUp,
  Server,
  Clock,
  Lock,
  LogIn,
  Gauge,
} from 'lucide-react';
import AnimatedCounter from './AnimatedCounter';
import { useAuth } from '../context/AuthContext';

function PipelineNodeCard({ isRunning, containerClassName, innerClassName, isDark, children }) {
  return (
    <div
      className={`relative rounded-xl p-[1px] overflow-hidden transition-all duration-300 stripe-ease ${
        isRunning
          ? isDark
            ? 'shadow-[0_0_18px_rgba(99,91,255,0.28)]'
            : 'shadow-[0_0_14px_rgba(83,58,253,0.18)]'
          : ''
      } ${containerClassName}`}
    >
      {isRunning && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-[-120%] animate-border-beam"
          style={{
            background: isDark
              ? 'conic-gradient(from 0deg, transparent 0deg 255deg, #635BFF 295deg, #059669 335deg, #06b6d4 360deg)'
              : 'conic-gradient(from 0deg, transparent 0deg 250deg, #533AFD 295deg, #059669 335deg, #0284c7 360deg)',
          }}
        />
      )}
      <div
        className={`relative z-10 rounded-[11px] p-2.5 transition-colors duration-200 stripe-ease ${innerClassName}`}
      >
        {children}
      </div>
    </div>
  );
}

function LivePulseRing() {
  return (
    <span className="relative flex h-2 w-2 flex-shrink-0" title="Executing live node">
      <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-500 opacity-75" />
      <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500 shadow-[0_0_8px_rgba(5,150,105,0.8)]" />
    </span>
  );
}

export default function RetrievalInspector({
  activeStages,
  retrievedChunks = [],
  intent = '',
  onSupervisorResume,
  isResuming = false,
  theme = 'light',
  telemetry = null,
  evalSummary = null,
  onOpenAuthModal,
}) {
  const { user, isSupervisor, loginAsDemo } = useAuth();
  const [overrideText, setOverrideText] = useState('');
  const [expandedChunkIdx, setExpandedChunkIdx] = useState(0);
  const [demoSigningIn, setDemoSigningIn] = useState(false);
  const [authError, setAuthError] = useState('');
  const [cooldownSeconds, setCooldownSeconds] = useState(0);
  const isDark = theme === 'dark';
  const isPaused = activeStages?.hitl?.isPaused;

  useEffect(() => {
    if (cooldownSeconds <= 0) return;
    const timer = setInterval(() => {
      setCooldownSeconds((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldownSeconds]);

  const handleDemoSupervisorLogin = async () => {
    if (demoSigningIn || cooldownSeconds > 0) return;
    setDemoSigningIn(true);
    setAuthError('');
    try {
      await loginAsDemo('supervisor');
    } catch (err) {
      if (err?.status === 429) {
        setCooldownSeconds(Number(err.retryAfter) > 0 ? Number(err.retryAfter) : 60);
      }
      setAuthError(err?.detail || err?.message || 'Unable to sign in as Demo Supervisor.');
    } finally {
      setDemoSigningIn(false);
    }
  };

  const handleResumeSubmit = (e) => {
    e.preventDefault();
    if (!isSupervisor || !overrideText.trim() || isResuming) return;
    if (onSupervisorResume) {
      onSupervisorResume(activeStages?.hitl?.threadId, overrideText);
      setOverrideText('');
    }
  };

  const toggleChunkExpand = (idx) => {
    setExpandedChunkIdx((prev) => (prev === idx ? -1 : idx));
  };

  const getScoreBadgeStyle = (score) => {
    if (score >= 0.8) {
      return isDark
        ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
        : 'bg-emerald-50 text-emerald-700 border-emerald-200';
    }
    if (score >= 0.5) {
      return isDark
        ? 'bg-[#635BFF]/15 text-indigo-300 border-[#635BFF]/30'
        : 'bg-[#533AFD]/10 text-[#533AFD] border-[#533AFD]/25';
    }
    return isDark
      ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
      : 'bg-amber-50 text-amber-800 border-amber-200';
  };

  const guardrailRunning = activeStages?.guardrail?.status === 'running';
  const cacheRunning = activeStages?.cache?.status === 'running';
  const retrievalRunning = activeStages?.retrieval?.status === 'running';
  const cragRunning = activeStages?.crag?.status === 'running';

  const cardSurface = isDark
    ? 'bg-[#0B1222]/70 backdrop-blur-xl border-slate-700/70 text-slate-100 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.08),0_12px_32px_-8px_rgba(0,0,0,0.65)]'
    : 'bg-white/75 backdrop-blur-xl border-slate-300/80 text-[#0A2540] stripe-elevation';

  const latencyPillClass = isDark
    ? 'bg-[#635BFF]/15 text-indigo-300 border-[#635BFF]/30 font-mono tabular-nums'
    : 'bg-slate-50 text-[#425466] border-slate-200 font-mono tabular-nums font-semibold';

  // Circuit Breaker & FinOps & Golden Eval values
  const cbRaw = String(telemetry?.circuit_breaker?.state || 'CLOSED').toUpperCase().replace('-', '_');
  const cbState = cbRaw === 'OPEN' ? 'OPEN' : cbRaw === 'HALF_OPEN' ? 'HALF_OPEN' : 'CLOSED';
  const cbBadgeClass =
    cbState === 'OPEN'
      ? isDark
        ? 'bg-rose-500/20 text-rose-300 border-rose-500/35'
        : 'bg-rose-50 text-rose-700 border-rose-200'
      : cbState === 'HALF_OPEN'
      ? isDark
        ? 'bg-amber-500/20 text-amber-300 border-amber-500/35'
        : 'bg-amber-50 text-amber-800 border-amber-200'
      : isDark
      ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
      : 'bg-emerald-50 text-emerald-700 border-emerald-200';

  const loadTier = telemetry?.degradation_tier || 'FULL';
  const quota = telemetry?.tenant_quota || {};
  const tokensUsed = Number(quota.tokens_used ?? 0);
  const dailyLimit = Math.max(1, Number(quota.daily_limit ?? 50000));
  const estimatedCostUsd = Number(quota.estimated_cost_usd ?? 0);
  const ttftMs = telemetry?.ttft_ms != null ? Math.round(Number(telemetry.ttft_ms)) : null;
  const utilizationPct = Math.min(
    100,
    Math.max(
      0,
      quota.utilization_pct !== undefined
        ? Number(quota.utilization_pct)
        : (tokensUsed / dailyLimit) * 100
    )
  );
  const quotaBarClass =
    utilizationPct >= 90
      ? 'bg-rose-500'
      : utilizationPct >= 70
      ? 'bg-amber-500'
      : 'bg-gradient-to-r from-[#533AFD] to-[#059669]';

  const overallEval = evalSummary?.overall || {};
  const recallPct = (Number(overallEval.context_recall_at_4 ?? 0.9444) * 100).toFixed(1);
  const p95Ms = Math.round(Number(overallEval.p95_latency_ms ?? 118));
  const faithfulnessPct =
    overallEval.avg_faithfulness != null
      ? (Number(overallEval.avg_faithfulness) * 100).toFixed(1)
      : null;

  return (
    <motion.aside
      initial={{ x: -24, opacity: 0 }}
      animate={{ x: 0, opacity: 1 }}
      transition={{ duration: 0.35, ease: [0.25, 1, 0.5, 1] }}
      className={`w-80 border-r flex flex-col z-20 h-full overflow-hidden transition-colors stripe-ease bg-transparent ${
        isDark
          ? 'border-slate-800/70 text-slate-100'
          : 'border-slate-300/80 text-[#0A2540]'
      }`}
    >
      {/* Inspector Header */}
      <div
        className={`px-4 py-3.5 border-b flex items-center justify-between backdrop-blur-md ${
          isDark
            ? 'border-slate-800/70 bg-[#0B1120]/75'
            : 'border-slate-300/80 bg-white/80'
        }`}
      >
        <div className="flex items-center gap-2.5">
          <div
            className={`w-8 h-8 rounded-xl flex items-center justify-center border ${
              isDark
                ? 'bg-[#635BFF]/15 border-[#635BFF]/30 text-[#635BFF]'
                : 'bg-[#533AFD]/10 border-[#533AFD]/20 text-[#533AFD]'
            }`}
          >
            <Activity className="w-4 h-4" />
          </div>
          <div>
            <h2
              className={`text-xs font-bold uppercase tracking-wider ${
                isDark ? 'text-slate-100' : 'text-[#0A2540]'
              }`}
            >
              Telemetry Rail
            </h2>
            <p className={`text-[10px] font-mono ${isDark ? 'text-slate-400' : 'text-[#425466]'}`}>
              LangGraph · FinOps · Evidence
            </p>
          </div>
        </div>
        <div
          className={`flex items-center gap-1.5 px-2 py-0.5 rounded-full border text-[9px] font-mono font-bold ${
            isDark
              ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
              : 'bg-emerald-50 border-emerald-200 text-emerald-700'
          }`}
        >
          <span className="relative flex h-1.5 w-1.5">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-500 opacity-75" />
            <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-emerald-500" />
          </span>
          LIVE
        </div>
      </div>

      {/* Scrollable 3-Card Rail */}
      <div className="flex-1 overflow-y-auto p-3.5 space-y-3.5 scrollbar-none">
        {/* CARD 1: LangGraph Execution Pipeline */}
        <section className={`p-3.5 rounded-2xl border space-y-2.5 ${cardSurface}`}>
          <div className="flex items-center justify-between pb-2 border-b border-slate-200/70 dark:border-slate-800">
            <span
              className={`flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider ${
                isDark ? 'text-slate-200' : 'text-[#0A2540]'
              }`}
            >
              <Layers className={`w-3.5 h-3.5 ${isDark ? 'text-[#635BFF]' : 'text-[#533AFD]'}`} />
              LangGraph Execution Pipeline
            </span>
            <span className={`font-mono tabular-nums text-[9px] ${isDark ? 'text-slate-400' : 'text-[#425466]'}`}>
              4 BRANCHES
            </span>
          </div>

          <div className="space-y-2">
            {/* 1. Guardrail & Routing */}
            <PipelineNodeCard
              isDark={isDark}
              isRunning={guardrailRunning}
              containerClassName={
                guardrailRunning
                  ? 'bg-[#533AFD]/25'
                  : activeStages?.guardrail?.status === 'flagged'
                  ? 'bg-rose-400/50'
                  : isDark
                  ? 'bg-slate-800'
                  : 'bg-slate-200/80'
              }
              innerClassName={
                isDark ? 'bg-[#0B1120]/95' : 'bg-[#F6F9FC]'
              }
            >
              <div className="flex items-center justify-between gap-1.5">
                <span className={`text-[11px] font-semibold flex items-center gap-1.5 ${isDark ? 'text-slate-100' : 'text-[#0A2540]'}`}>
                  {guardrailRunning ? <LivePulseRing /> : <Shield className="w-3.5 h-3.5 text-[#533AFD]" />}
                  Guardrail &amp; Router
                </span>
                <div className="flex items-center gap-1">
                  <span className={`text-[9px] px-1.5 py-0.5 rounded border flex items-center gap-0.5 ${latencyPillClass}`}>
                    <Clock className="w-2.5 h-2.5" />
                    <AnimatedCounter value={activeStages?.guardrail?.latency ?? 142} suffix="ms" />
                  </span>
                  <span
                    className={`text-[9px] px-1.5 py-0.5 rounded font-mono uppercase font-bold border ${
                      activeStages?.guardrail?.classification === 'prompt_injection'
                        ? isDark
                          ? 'bg-rose-500/20 text-rose-300 border-rose-500/30'
                          : 'bg-rose-50 text-rose-700 border-rose-200'
                        : activeStages?.guardrail?.classification === 'escalation_hitl'
                        ? isDark
                          ? 'bg-amber-500/20 text-amber-300 border-amber-500/30'
                          : 'bg-amber-50 text-amber-800 border-amber-200'
                        : isDark
                        ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                        : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    }`}
                  >
                    {activeStages?.guardrail?.classification || (guardrailRunning ? 'RUN' : 'IDLE')}
                  </span>
                </div>
              </div>
              {activeStages?.guardrail?.pii_redacted && (
                <div className="mt-1.5 flex items-center gap-1 text-[9px] font-mono px-2 py-0.5 rounded border bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30">
                  <AlertTriangle className="w-3 h-3 flex-shrink-0" /> PII Auto-Redacted
                </div>
              )}
            </PipelineNodeCard>

            {/* 2. Semantic Cache */}
            <PipelineNodeCard
              isDark={isDark}
              isRunning={cacheRunning}
              containerClassName={
                cacheRunning
                  ? 'bg-[#533AFD]/25'
                  : activeStages?.cache?.status === 'hit'
                  ? 'bg-emerald-500/45'
                  : isDark
                  ? 'bg-slate-800'
                  : 'bg-slate-200/80'
              }
              innerClassName={
                activeStages?.cache?.status === 'hit'
                  ? isDark
                    ? 'bg-emerald-950/35'
                    : 'bg-emerald-50/70'
                  : isDark
                  ? 'bg-[#0B1120]/95'
                  : 'bg-[#F6F9FC]'
              }
            >
              <div className="flex items-center justify-between gap-1.5">
                <span className={`text-[11px] font-semibold flex items-center gap-1.5 ${isDark ? 'text-slate-100' : 'text-[#0A2540]'}`}>
                  {cacheRunning ? <LivePulseRing /> : <Zap className="w-3.5 h-3.5 text-amber-500" />}
                  Semantic Cache
                </span>
                <div className="flex items-center gap-1">
                  <span className={`text-[9px] px-1.5 py-0.5 rounded border flex items-center gap-0.5 ${latencyPillClass}`}>
                    <Clock className="w-2.5 h-2.5" />
                    <AnimatedCounter value={activeStages?.cache?.latency ?? 18} suffix="ms" />
                  </span>
                  <span
                    className={`text-[9px] px-1.5 py-0.5 rounded font-mono uppercase font-bold border ${
                      activeStages?.cache?.status === 'hit'
                        ? isDark
                          ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30'
                          : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : isDark
                        ? 'bg-slate-800 text-slate-400 border-slate-700'
                        : 'bg-white text-[#425466] border-slate-200'
                    }`}
                  >
                    {activeStages?.cache?.status === 'hit'
                      ? `HIT ${Math.round((activeStages?.cache?.similarity || 0.94) * 100)}%`
                      : activeStages?.cache?.status === 'miss'
                      ? 'MISS'
                      : cacheRunning
                      ? 'LOOKUP'
                      : 'IDLE'}
                  </span>
                </div>
              </div>
            </PipelineNodeCard>

            {/* 3. Hybrid Retrieve */}
            <PipelineNodeCard
              isDark={isDark}
              isRunning={retrievalRunning}
              containerClassName={
                retrievalRunning
                  ? 'bg-[#533AFD]/25'
                  : isDark
                  ? 'bg-slate-800'
                  : 'bg-slate-200/80'
              }
              innerClassName={isDark ? 'bg-[#0B1120]/95' : 'bg-[#F6F9FC]'}
            >
              <div className="flex items-center justify-between gap-1.5">
                <span className={`text-[11px] font-semibold flex items-center gap-1.5 ${isDark ? 'text-slate-100' : 'text-[#0A2540]'}`}>
                  {retrievalRunning ? <LivePulseRing /> : <Database className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-400" />}
                  Hybrid Retrieve
                </span>
                <div className="flex items-center gap-1">
                  <span className={`text-[9px] px-1.5 py-0.5 rounded border flex items-center gap-0.5 ${latencyPillClass}`}>
                    <Clock className="w-2.5 h-2.5" />
                    <AnimatedCounter value={activeStages?.retrieval?.latency ?? 185} suffix="ms" />
                  </span>
                  <span
                    className={`text-[9px] font-mono tabular-nums px-1.5 py-0.5 rounded border ${
                      isDark
                        ? 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30'
                        : 'bg-cyan-50 text-cyan-800 border-cyan-200 font-semibold'
                    }`}
                  >
                    {retrievedChunks.length > 0 ? `${retrievedChunks.length} Chunks` : 'RRF'}
                  </span>
                </div>
              </div>
            </PipelineNodeCard>

            {/* 4. CRAG Grader */}
            <PipelineNodeCard
              isDark={isDark}
              isRunning={cragRunning}
              containerClassName={
                cragRunning
                  ? 'bg-[#533AFD]/25'
                  : isDark
                  ? 'bg-slate-800'
                  : 'bg-slate-200/80'
              }
              innerClassName={isDark ? 'bg-[#0B1120]/95' : 'bg-[#F6F9FC]'}
            >
              <div className="flex items-center justify-between gap-1.5">
                <span className={`text-[11px] font-semibold flex items-center gap-1.5 ${isDark ? 'text-slate-100' : 'text-[#0A2540]'}`}>
                  {cragRunning ? <LivePulseRing /> : <Cpu className="w-3.5 h-3.5 text-violet-600 dark:text-violet-400" />}
                  CRAG Grader
                </span>
                <div className="flex items-center gap-1">
                  <span className={`text-[9px] px-1.5 py-0.5 rounded border flex items-center gap-0.5 ${latencyPillClass}`}>
                    <Clock className="w-2.5 h-2.5" />
                    <AnimatedCounter value={activeStages?.crag?.latency ?? 210} suffix="ms" />
                  </span>
                  <span
                    className={`text-[9px] font-mono tabular-nums px-1.5 py-0.5 rounded border font-bold ${
                      activeStages?.crag?.is_relevant === true
                        ? isDark
                          ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30'
                          : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : activeStages?.crag?.is_relevant === false
                        ? isDark
                          ? 'bg-amber-500/20 text-amber-300 border-amber-500/30'
                          : 'bg-amber-50 text-amber-800 border-amber-200'
                        : isDark
                        ? 'bg-slate-800 text-slate-400 border-slate-700'
                        : 'bg-white text-[#425466] border-slate-200'
                    }`}
                  >
                    {activeStages?.crag?.is_relevant === true
                      ? `${Math.round((activeStages?.crag?.score || 1.0) * 100)}%`
                      : activeStages?.crag?.is_relevant === false
                      ? `Retry #${activeStages?.crag?.retry_count || 1}`
                      : cragRunning
                      ? 'GRADE'
                      : 'WAIT'}
                  </span>
                </div>
              </div>
            </PipelineNodeCard>
          </div>
        </section>

        {/* INLINE HUMAN AGENT OVERRIDE CARD (HITL) */}
        <AnimatePresence>
          {isPaused && (
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: -6 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: -4 }}
              transition={{ duration: 0.25, ease: [0.25, 1, 0.5, 1] }}
              className={`p-3.5 rounded-2xl border space-y-3 stripe-elevation ${
                isDark
                  ? 'bg-amber-500/10 border-amber-500/35'
                  : 'bg-amber-50/90 border-amber-300'
              }`}
            >
              <div className="flex items-center justify-between">
                <div className={`flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider ${isDark ? 'text-amber-300' : 'text-amber-900'}`}>
                  <UserCheck className="w-4 h-4 animate-pulse" />
                  <span>Human Override</span>
                </div>
                <span className={`text-[9px] font-mono px-2 py-0.5 rounded-full border font-bold ${isDark ? 'bg-amber-500/20 text-amber-300 border-amber-500/35' : 'bg-amber-200 text-amber-950 border-amber-300'}`}>
                  HITL PAUSED
                </span>
              </div>

              <p className={`text-[11px] leading-relaxed ${isDark ? 'text-slate-300' : 'text-amber-950/85'}`}>
                {activeStages?.hitl?.reason ||
                  'Pipeline interrupted before human_review_node. Supervisor input required to resume.'}
              </p>

              {isSupervisor ? (
                <form onSubmit={handleResumeSubmit} className="space-y-2">
                  <textarea
                    rows={3}
                    value={overrideText}
                    onChange={(e) => setOverrideText(e.target.value)}
                    placeholder="Enter supervisor override or instructions..."
                    className={`w-full border rounded-xl p-2.5 text-xs focus:outline-none focus:ring-2 resize-none font-medium ${
                      isDark
                        ? 'bg-[#090D16] border-amber-500/35 text-slate-100 placeholder:text-slate-500 focus:border-[#635BFF] focus:ring-[#635BFF]/20'
                        : 'bg-white border-amber-300 text-[#0A2540] placeholder:text-slate-400 focus:border-[#533AFD] focus:ring-[#533AFD]/20'
                    }`}
                  />
                  <button
                    type="submit"
                    disabled={isResuming || !overrideText.trim()}
                    className="w-full py-2 bg-[#533AFD] hover:bg-[#432CE0] text-white font-bold text-xs rounded-xl flex items-center justify-center gap-2 transition-all disabled:opacity-40 shadow-sm"
                  >
                    {isResuming ? (
                      <>
                        <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                        <span>Resuming Thread...</span>
                      </>
                    ) : (
                      <>
                        <Send className="w-3.5 h-3.5" />
                        <span>Dispatch Override</span>
                      </>
                    )}
                  </button>
                </form>
              ) : (
                <div className={`p-3 rounded-xl border space-y-2.5 ${isDark ? 'bg-[#090D16]/85 border-amber-500/25' : 'bg-white border-amber-200'}`}>
                  <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-amber-600 dark:text-amber-400">
                    <Lock className="w-3.5 h-3.5 flex-shrink-0" />
                    <span>Supervisor Clearance Required</span>
                  </div>
                  <p className={`text-[11px] leading-relaxed ${isDark ? 'text-slate-300' : 'text-[#425466]'}`}>
                    {user
                      ? `Signed in as ${user.full_name || user.email} (ANALYST). Supervisor role required to dispatch overrides.`
                      : 'Guest Mode active. Sign in as a Supervisor to approve and resume escalated conversations.'}
                  </p>
                  {cooldownSeconds > 0 && (
                    <div className="text-[10px] font-mono font-semibold text-rose-500">
                      Security cooldown — retry in {cooldownSeconds}s
                    </div>
                  )}
                  {authError && cooldownSeconds === 0 && (
                    <div className="text-[10px] font-medium text-rose-500">{authError}</div>
                  )}
                  <div className="space-y-1.5">
                    <button
                      type="button"
                      onClick={handleDemoSupervisorLogin}
                      disabled={demoSigningIn || cooldownSeconds > 0}
                      className="w-full py-2 bg-[#533AFD] hover:bg-[#432CE0] text-white font-bold text-xs rounded-xl flex items-center justify-center gap-1.5 transition-all disabled:opacity-45 shadow-sm"
                    >
                      {demoSigningIn ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <ShieldCheck className="w-3.5 h-3.5" />}
                      <span>Sign In as Demo Supervisor</span>
                    </button>
                    {onOpenAuthModal && (
                      <button
                        type="button"
                        onClick={onOpenAuthModal}
                        className={`w-full py-1.5 rounded-xl border text-[11px] font-semibold flex items-center justify-center gap-1.5 transition-all ${
                          isDark ? 'bg-white/5 hover:bg-white/10 border-white/10 text-slate-300' : 'bg-slate-50 hover:bg-slate-100 border-slate-200 text-[#0A2540]'
                        }`}
                      >
                        <LogIn className="w-3 h-3" />
                        <span>Sign In with Credentials</span>
                      </button>
                    )}
                  </div>
                </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>

        {/* CARD 2: Resilience & Token FinOps */}
        <section className={`p-3.5 rounded-2xl border space-y-3 ${cardSurface}`}>
          <div className="flex items-center justify-between pb-2 border-b border-slate-200/70 dark:border-slate-800">
            <span className={`flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider ${isDark ? 'text-slate-200' : 'text-[#0A2540]'}`}>
              <Gauge className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
              Resilience &amp; Token FinOps
            </span>
            <span className={`text-[9px] font-mono font-bold px-1.5 py-0.5 rounded border ${cbBadgeClass}`}>
              {cbState}
            </span>
          </div>

          <div className="space-y-2.5 text-[11px]">
            {/* Degradation Tier */}
            <div className="flex items-center justify-between">
              <span className={isDark ? 'text-slate-400' : 'text-[#425466]'}>Degradation Tier</span>
              <span
                className={`font-mono tabular-nums text-[10px] font-bold px-2 py-0.5 rounded-md border ${
                  loadTier === 'EXTRACTIVE_FALLBACK'
                    ? isDark
                      ? 'bg-rose-500/15 text-rose-300 border-rose-500/30'
                      : 'bg-rose-50 text-rose-700 border-rose-200'
                    : loadTier === 'SHED_RERANK'
                    ? isDark
                      ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                      : 'bg-amber-50 text-amber-800 border-amber-200'
                    : isDark
                    ? 'bg-[#635BFF]/15 text-indigo-300 border-[#635BFF]/30'
                    : 'bg-[#533AFD]/10 text-[#533AFD] border-[#533AFD]/20'
                }`}
              >
                {loadTier}
              </span>
            </div>

            {/* Tata Neu-Style Daily Tenant Token Quota */}
            <div className={`p-2.5 rounded-xl border space-y-1.5 ${isDark ? 'bg-[#0B1120]/90 border-slate-800' : 'bg-[#F6F9FC] border-slate-200/80'}`}>
              <div className="flex items-center justify-between">
                <span className={`text-[10px] font-semibold ${isDark ? 'text-slate-300' : 'text-[#0A2540]'}`}>
                  Daily Tenant Token Quota
                </span>
                <span className={`font-mono tabular-nums text-[10px] font-bold ${isDark ? 'text-slate-100' : 'text-[#0A2540]'}`}>
                  {utilizationPct.toFixed(1)}%
                </span>
              </div>
              <div className={`w-full h-2 rounded-full overflow-hidden ${isDark ? 'bg-slate-800' : 'bg-slate-200/80'}`}>
                <div
                  className={`h-full rounded-full transition-all duration-300 stripe-ease ${quotaBarClass}`}
                  style={{ width: `${Math.max(utilizationPct > 0 ? 4 : 0, utilizationPct)}%` }}
                />
              </div>
              <div className={`flex items-center justify-between font-mono tabular-nums text-[9px] ${isDark ? 'text-slate-400' : 'text-[#425466]'}`}>
                <span>{tokensUsed.toLocaleString()} used</span>
                <span>{dailyLimit.toLocaleString()} daily limit</span>
              </div>
              <div className={`pt-1.5 mt-1 border-t flex items-center justify-between font-mono tabular-nums text-[9px] ${isDark ? 'border-slate-800 text-slate-400' : 'border-slate-200/80 text-[#425466]'}`}>
                <span>
                  Est. Spend <strong className={isDark ? 'text-slate-200' : 'text-[#0A2540]'}>${estimatedCostUsd.toFixed(4)}</strong>
                </span>
                <span>
                  TTFT <strong className={isDark ? 'text-cyan-300' : 'text-[#533AFD]'}>{ttftMs !== null ? `${ttftMs}ms` : '—'}</strong>
                </span>
              </div>
            </div>

            {/* Golden Eval Benchmark */}
            <div className="flex items-center justify-between pt-0.5">
              <span className={isDark ? 'text-slate-400' : 'text-[#425466]'}>Golden Eval Benchmark</span>
              <span className="font-mono tabular-nums text-[10px] font-bold text-emerald-600 dark:text-emerald-400">
                {faithfulnessPct !== null ? `Faith ${faithfulnessPct}% · ` : ''}Recall@4 {recallPct}% · p95 {p95Ms}ms
              </span>
            </div>
          </div>
        </section>

        {/* CARD 3: Top-4 FlashRank Evidence */}
        <section className={`p-3.5 rounded-2xl border space-y-2.5 ${cardSurface}`}>
          <div className="flex items-center justify-between pb-2 border-b border-slate-200/70 dark:border-slate-800">
            <span className={`flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider ${isDark ? 'text-slate-200' : 'text-[#0A2540]'}`}>
              <Database className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
              Top-4 FlashRank Evidence
            </span>
            <span
              className={`text-[9px] px-2 py-0.5 rounded-full border font-mono tabular-nums font-bold ${
                isDark
                  ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                  : 'bg-emerald-50 text-emerald-700 border-emerald-200'
              }`}
            >
              {retrievedChunks.length} / 4
            </span>
          </div>

          {retrievedChunks.length > 0 ? (
            <div className="space-y-2">
              <AnimatePresence>
                {retrievedChunks.map((chunk, idx) => {
                  const score = chunk.score || 0;
                  const isExpanded = expandedChunkIdx === idx;
                  const scorePercent = Math.min(Math.max(Math.round(score * 100), 5), 100);

                  return (
                    <motion.div
                      key={idx}
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -4 }}
                      transition={{ delay: idx * 0.04, ease: [0.25, 1, 0.5, 1] }}
                      className={`p-2.5 rounded-xl border transition-all stripe-ease ${
                        isDark
                          ? 'bg-[#0B1120]/90 hover:bg-[#161F36] border-slate-800'
                          : 'bg-[#F6F9FC] hover:bg-white border-slate-200/80'
                      }`}
                    >
                      <div onClick={() => toggleChunkExpand(idx)} className="cursor-pointer select-none space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <FileText className="w-3.5 h-3.5 text-[#533AFD] dark:text-[#635BFF] flex-shrink-0" />
                            <span
                              className={`text-[10px] font-mono font-bold truncate max-w-[125px] ${
                                isDark ? 'text-slate-100' : 'text-[#0A2540]'
                              }`}
                              title={chunk.source || chunk.metadata?.source || `CHUNK_${idx + 1}`}
                            >
                              {chunk.source || chunk.metadata?.source || `CHUNK_${idx + 1}`}
                            </span>
                          </div>
                          <div className="flex items-center gap-1">
                            <span className={`text-[9px] font-mono tabular-nums font-bold px-1.5 py-0.5 rounded border ${getScoreBadgeStyle(score)}`}>
                              {score.toFixed(4)}
                            </span>
                            {isExpanded ? <ChevronUp className="w-3.5 h-3.5 text-slate-400" /> : <ChevronDown className="w-3.5 h-3.5 text-slate-400" />}
                          </div>
                        </div>

                        <div className="space-y-1">
                          <div className={`flex items-center justify-between text-[9px] font-mono tabular-nums ${isDark ? 'text-slate-400' : 'text-[#425466]'}`}>
                            <span>RRF + Cross-Encoder</span>
                            <span>{scorePercent}%</span>
                          </div>
                          <div className={`w-full h-1.5 rounded-full overflow-hidden ${isDark ? 'bg-slate-800' : 'bg-slate-200/90'}`}>
                            <div
                              className={`h-full rounded-full transition-all duration-300 ${
                                score >= 0.8
                                  ? 'bg-emerald-500'
                                  : score >= 0.5
                                  ? 'bg-[#533AFD] dark:bg-[#635BFF]'
                                  : 'bg-amber-500'
                              }`}
                              style={{ width: `${scorePercent}%` }}
                            />
                          </div>
                        </div>
                      </div>

                      <div className="mt-2 pt-2 border-t border-dashed border-slate-200 dark:border-slate-800">
                        <p className={`text-[11px] leading-relaxed ${isDark ? 'text-slate-300' : 'text-[#425466]'} ${isExpanded ? '' : 'line-clamp-2'}`}>
                          {chunk.content}
                        </p>
                        {isExpanded && chunk.metadata?.source && (
                          <div className="mt-2 flex flex-wrap gap-1 text-[9px] font-mono">
                            <span className={`px-1.5 py-0.5 rounded border ${isDark ? 'bg-slate-800 border-slate-700 text-slate-300' : 'bg-white border-slate-200 text-[#425466]'}`}>
                              src: {chunk.metadata.source}
                            </span>
                          </div>
                        )}
                      </div>
                    </motion.div>
                  );
                })}
              </AnimatePresence>
            </div>
          ) : (
            <div className={`p-3 rounded-xl border space-y-2 text-[10px] ${isDark ? 'bg-[#0B1120]/85 border-slate-800' : 'bg-[#F6F9FC] border-slate-200/80'}`}>
              <div className="flex items-center justify-between">
                <span className={`font-semibold flex items-center gap-1 ${isDark ? 'text-slate-300' : 'text-[#0A2540]'}`}>
                  <Server className="w-3 h-3 text-[#533AFD]" /> Engine Topology
                </span>
                <span className="font-mono text-emerald-600 dark:text-emerald-400 font-bold">READY</span>
              </div>
              <div className="flex items-center justify-between">
                <span className={isDark ? 'text-slate-400' : 'text-[#425466]'}>Embedding</span>
                <span className="font-mono font-semibold">{telemetry?.embedding_model || 'all-MiniLM-L6-v2'}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className={isDark ? 'text-slate-400' : 'text-[#425466]'}>Reranker</span>
                <span className="font-mono font-semibold">ms-marco-MiniLM-L-12</span>
              </div>
              <p className={`pt-1.5 border-t text-[10px] italic text-center ${isDark ? 'border-slate-800 text-slate-500' : 'border-slate-200 text-[#425466]'}`}>
                Run any query to inspect Top-4 evidence chunks.
              </p>
            </div>
          )}
        </section>
      </div>

      {/* Bottom Active Thread Intent Footer */}
      <div
        className={`px-3.5 py-3 border-t transition-colors ${
          isDark
            ? 'border-[#1E293B] bg-[#0B1120]/90'
            : 'border-slate-200/90 bg-white/95'
        }`}
      >
        <div className={`text-[9px] uppercase font-bold mb-1.5 tracking-widest ${isDark ? 'text-slate-400' : 'text-[#425466]'}`}>
          Active Thread Intent
        </div>
        <div
          className={`flex items-center gap-2 px-3 py-1.5 rounded-xl text-xs font-semibold border ${
            intent === 'escalation_hitl' || isPaused
              ? isDark
                ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                : 'bg-amber-50 text-amber-800 border-amber-200'
              : intent === 'prompt_injection'
              ? isDark
                ? 'bg-rose-500/15 text-rose-300 border-rose-500/30'
                : 'bg-rose-50 text-rose-700 border-rose-200'
              : intent
              ? isDark
                ? 'bg-[#635BFF]/15 text-indigo-300 border-[#635BFF]/30'
                : 'bg-[#533AFD]/10 text-[#533AFD] border-[#533AFD]/25'
              : isDark
              ? 'bg-[#090D16] text-slate-500 border-slate-800'
              : 'bg-[#F6F9FC] text-[#425466] border-slate-200'
          }`}
        >
          <span
            className={`w-2 h-2 rounded-full flex-shrink-0 ${
              intent === 'escalation_hitl' || isPaused
                ? 'bg-amber-400 animate-ping'
                : intent === 'prompt_injection'
                ? 'bg-rose-500'
                : intent
                ? 'bg-[#533AFD] dark:bg-[#635BFF]'
                : 'bg-slate-400'
            }`}
          />
          <span className="font-mono text-[11px] truncate">{intent || 'Listening for triggers...'}</span>
        </div>
      </div>
    </motion.aside>
  );
}
