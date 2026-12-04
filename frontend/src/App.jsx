import React, { useState, useEffect, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import axios from 'axios';
import { motion, AnimatePresence } from 'framer-motion';
import { 
  Send, Shield, ShieldCheck, User, Bot, AlertTriangle, 
  CheckCircle, Cpu, BookOpenCheck, DatabaseZap, TerminalSquare, Scale,
  Layers, Database, Zap, Activity, 
  ChevronRight, Sparkles, MessageSquare,
  UploadCloud, FileText, Globe, RotateCcw, Lock,
  Sun, Moon, Terminal, LogIn, LogOut,
  ChevronDown, Check, PlusCircle,
  Volume2, Square
} from 'lucide-react';
import RetrievalInspector from './components/RetrievalInspector';
import PipelineArchitectureModal from './components/PipelineArchitectureModal';
import LivePipelineStrip from './components/LivePipelineStrip';
import UploadKnowledgeModal from './components/UploadKnowledgeModal';
import VoiceInputButton from './components/VoiceInputButton';
import CursorBackground from './components/CursorBackground';
import NexusLogo, { WorkspaceBrandIcon } from './components/NexusLogo';
import AnimatedCounter from './components/AnimatedCounter';
import AuthModal from './components/AuthModal';
import { AuthProvider, BUILTIN_ORG_SLUGS, DEFAULT_GUARDRAIL_PRESETS, useAuth } from './context/AuthContext';

function getOrgBrandMeta(org) {
  const slug = (org?.slug || 'nexus').toLowerCase();
  const name = org?.name || 'Nexus Enterprise';
  if (slug === 'nexus' || org?.org_id === 'org_nexus') {
    return {
      monogram: 'N',
      gradient: 'from-[#533AFD] to-[#059669]',
      pillClass: 'bg-[#533AFD]/10 text-[#533AFD] border-[#533AFD]/25 dark:bg-[#635BFF]/20 dark:text-indigo-300 dark:border-[#635BFF]/35',
    };
  }
  if (slug === 'amazon' || org?.org_id === 'org_amazon') {
    return {
      monogram: 'A',
      gradient: 'from-amber-500 to-orange-500',
      pillClass: 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/35',
    };
  }
  if (slug === 'flipkart' || org?.org_id === 'org_flipkart') {
    return {
      monogram: 'F',
      gradient: 'from-blue-600 to-sky-500',
      pillClass: 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-500/15 dark:text-blue-300 dark:border-blue-500/35',
    };
  }
  return {
    monogram: (name.trim()[0] || slug[0] || 'O').toUpperCase(),
    gradient: 'from-[#533AFD] to-indigo-500',
    pillClass: 'bg-[#533AFD]/10 text-[#533AFD] border-[#533AFD]/25 dark:bg-[#635BFF]/20 dark:text-indigo-300 dark:border-[#635BFF]/35',
  };
}

const PRESET_GRID_VARIANTS = {
  hidden: { opacity: 0 },
  visible: {
    opacity: 1,
    transition: {
      staggerChildren: 0.055,
      delayChildren: 0.08,
    },
  },
};

const PRESET_CARD_VARIANTS = {
  hidden: { opacity: 0, y: 18, scale: 0.96 },
  visible: {
    opacity: 1,
    y: 0,
    scale: 1,
    transition: {
      type: 'spring',
      stiffness: 320,
      damping: 24,
      mass: 0.75,
    },
  },
};

const API_BASE_URL = (import.meta.env.VITE_API_URL || "http://localhost:8000")
  .trim()
  .replace(/\/+$/, "");

function stripMarkdownForSpeech(rawText) {
  if (!rawText || typeof rawText !== 'string') return '';
  return rawText
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^\s{0,3}>\s?/gm, '')
    .replace(/^\s*[-*+]\s+/gm, '')
    .replace(/^\s*\d+\.\s+/gm, '')
    .replace(/(\*\*|__|\*|_|~~)/g, '')
    .replace(/\|/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function createInitialStages(thread = "") {
  return {
    cache: { status: 'idle', hit: false, similarity: 0, matchedQuery: '', latency: null },
    guardrail: { status: 'idle', classification: '', pii_redacted: false, confidence: null, reasoning: '', latency: null },
    retrieval: { status: 'idle', count: 0, latency: null, sources: [] },
    flashrank: { status: 'idle', count: 0, topScores: [], latency: null },
    crag: { status: 'idle', is_relevant: null, score: 0, retry_count: 0, reasoning: '', latency: null },
    rewriter: { status: 'idle', retry_count: 0 },
    generator: { status: 'idle', latency: null, bypassed: false },
    safeRefusal: { status: 'idle', triggered: false, latency: null },
    orderTool: { status: 'idle', triggered: false, orderData: null, latency: null },
    hitl: { isPaused: false, resolved: false, reason: '', threadId: thread, latency: null }
  };
}

function decoratePresetCard(item) {
  const category = (item.category || item.badge || "HYBRID RAG").toUpperCase();
  const target = item.tech_tag || item.target || "ChromaDB + BM25";
  let icon = <BookOpenCheck className="w-3.5 h-3.5 text-[#533AFD] dark:text-[#635BFF]" />;
  let largeIcon = <BookOpenCheck className="w-4 h-4 text-[#533AFD] dark:text-[#635BFF]" />;
  let badgeStyleDark = "bg-cyan-500/15 text-cyan-300 border-cyan-500/30";
  let badgeStyleLight = "bg-cyan-50 text-cyan-800 border-cyan-200";
  let hoverBorderDark = "hover:border-cyan-400/45";
  let hoverBorderLight = "hover:border-cyan-400";

  if (category === "SQLITE TOOL") {
    icon = <DatabaseZap className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />;
    largeIcon = <DatabaseZap className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />;
    badgeStyleDark = "bg-emerald-500/15 text-emerald-300 border-emerald-500/30";
    badgeStyleLight = "bg-emerald-50 text-emerald-700 border-emerald-200";
    hoverBorderDark = "hover:border-emerald-400/45";
    hoverBorderLight = "hover:border-emerald-400";
  } else if (category === "PII GUARD") {
    icon = <ShieldCheck className="w-3.5 h-3.5 text-violet-600 dark:text-violet-400" />;
    largeIcon = <ShieldCheck className="w-4 h-4 text-violet-600 dark:text-violet-400" />;
    badgeStyleDark = "bg-violet-500/15 text-violet-300 border-violet-500/30";
    badgeStyleLight = "bg-violet-50 text-violet-700 border-violet-200";
    hoverBorderDark = "hover:border-violet-400/45";
    hoverBorderLight = "hover:border-violet-400";
  } else if (category === "SECURITY") {
    icon = <TerminalSquare className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400" />;
    largeIcon = <TerminalSquare className="w-4 h-4 text-rose-600 dark:text-rose-400" />;
    badgeStyleDark = "bg-rose-500/15 text-rose-300 border-rose-500/30";
    badgeStyleLight = "bg-rose-50 text-rose-700 border-rose-200";
    hoverBorderDark = "hover:border-rose-400/45";
    hoverBorderLight = "hover:border-rose-400";
  } else if (category === "HITL PAUSE") {
    icon = <Scale className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />;
    largeIcon = <Scale className="w-5 h-5 text-amber-600 dark:text-amber-400" />;
    badgeStyleDark = "bg-amber-500/15 text-amber-300 border-amber-500/30";
    badgeStyleLight = "bg-amber-50 text-amber-800 border-amber-200";
    hoverBorderDark = "hover:border-amber-400/45";
    hoverBorderLight = "hover:border-amber-400";
  } else if (item.code === "TEST-02") {
    icon = <Globe className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />;
    largeIcon = <Globe className="w-4 h-4 text-sky-600 dark:text-sky-400" />;
  } else if (item.code === "TEST-03") {
    icon = <AlertTriangle className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />;
    largeIcon = <AlertTriangle className="w-4 h-4 text-sky-600 dark:text-sky-400" />;
  } else if (item.code === "TEST-04") {
    icon = <Cpu className="w-3.5 h-3.5 text-[#533AFD] dark:text-[#635BFF]" />;
    largeIcon = <Cpu className="w-4 h-4 text-[#533AFD] dark:text-[#635BFF]" />;
  }

  return {
    ...item,
    badge: category,
    target,
    icon,
    largeIcon,
    badgeStyleDark,
    badgeStyleLight,
    hoverBorderDark,
    hoverBorderLight,
  };
}

function NexusControlPlane() {
  const {
    user,
    authLoading,
    isSupervisor,
    organizations,
    activeOrg,
    switchOrg,
    tenantPresets,
    guardrailPresets,
    presetsLoading,
    authFetch,
    logout,
    loginAsDemo,
  } = useAuth();

  const [theme, setTheme] = useState(() => {
    if (typeof window !== 'undefined') {
      return localStorage.getItem('nexus_rag_theme') || 'light';
    }
    return 'light';
  });
  const [presetFilter, setPresetFilter] = useState('all');

  const [query, setQuery] = useState("");
  const [messages, setMessages] = useState([]);
  const [loading, setLoading] = useState(false);
  const [retrievedChunks, setRetrievedChunks] = useState([]);
  const [intent, setIntent] = useState("");
  const [threadId, setThreadId] = useState(() => "session_" + Math.random().toString(36).substring(2, 9));
  const [isResuming, setIsResuming] = useState(false);
  const [showArchitectureModal, setShowArchitectureModal] = useState(false);
  const [showUploadModal, setShowUploadModal] = useState(false);
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [authModalBanner, setAuthModalBanner] = useState("");
  const [authModalTab, setAuthModalTab] = useState("signin");
  const [demoSupervisorBusy, setDemoSupervisorBusy] = useState(false);
  const [latestQuery, setLatestQuery] = useState("");
  const [orgMenuOpen, setOrgMenuOpen] = useState(false);
  const [orgMenuCoords, setOrgMenuCoords] = useState({ top: 72, left: 16 });
  const orgTriggerRef = useRef(null);
  const orgDropdownRef = useRef(null);
  const prevOrgIdRef = useRef(activeOrg?.org_id || 'org_nexus');

  // Live Telemetry from /api/telemetry & /api/eval/summary
  const [telemetry, setTelemetry] = useState({
    composite_score: 0.9404,
    faithfulness: 0.9583,
    answer_relevancy: 0.8732,
    context_precision: 0.9896,
    chroma_chunk_count: 86,
    bm25_status: "Active",
    sqlite_row_count: 26872,
    embedding_model: "all-MiniLM-L6-v2",
    reranker_model: "ms-marco-MiniLM-L-12-v2",
    groq_model: "openai/gpt-oss-120b",
    circuit_breaker: { state: "CLOSED", failure_count: 0, cooldown_remaining_s: 0.0 },
    degradation_tier: "FULL",
    ttft_ms: null,
    tenant_quota: {
      org_id: "org_nexus",
      tokens_used: 0,
      daily_limit: 50000,
      remaining: 50000,
      utilization_pct: 0.0,
      estimated_cost_usd: 0.0,
      avg_cost_per_query_usd: 0.0,
    },
  });
  const [evalSummary, setEvalSummary] = useState(null);

  // Dynamic custom prompts generated from file uploads
  const [customPrompts, setCustomPrompts] = useState([]);
  const [uploading, setUploading] = useState(false);
  const [uploadStatus, setUploadStatus] = useState(null);
  const [speakingMsgId, setSpeakingMsgId] = useState(null);

  // Stage tracking for Retrieval Inspector, Live Strip, and Architecture Visualizer
  const [activeStages, setActiveStages] = useState(() => createInitialStages());

  const scrollRef = useRef(null);
  const isDark = theme === 'dark';

  // Synchronize theme to localStorage and document root
  useEffect(() => {
    localStorage.setItem('nexus_rag_theme', theme);
    if (theme === 'light') {
      document.documentElement.classList.add('theme-light');
      document.documentElement.classList.remove('theme-dark');
    } else {
      document.documentElement.classList.add('theme-dark');
      document.documentElement.classList.remove('theme-light');
    }
  }, [theme]);

  // Fetch telemetry & golden eval summary scoped to active organization
  const fetchSystemTelemetry = useCallback(async () => {
    const reqHeaders = activeOrg?.slug ? { 'X-Org-Slug': activeOrg.slug } : undefined;
    const [telemetryRes, evalRes] = await Promise.allSettled([
      axios.get(`${API_BASE_URL}/api/telemetry`, { headers: reqHeaders }),
      axios.get(`${API_BASE_URL}/api/eval/summary`, { headers: reqHeaders }),
    ]);

    if (telemetryRes.status === 'fulfilled' && telemetryRes.value?.data) {
      setTelemetry(telemetryRes.value.data);
    } else if (telemetryRes.status === 'rejected') {
      console.warn("Telemetry endpoint unavailable, using cached baseline metrics:", telemetryRes.reason);
    }

    if (evalRes.status === 'fulfilled' && evalRes.value?.data) {
      setEvalSummary(evalRes.value.data);
    }
  }, [activeOrg?.slug]);

  useEffect(() => {
    fetchSystemTelemetry();
  }, [fetchSystemTelemetry, activeOrg?.org_id]);

  // Reset conversation & inspector state whenever active organization changes
  useEffect(() => {
    const nextOrgId = activeOrg?.org_id || 'org_nexus';
    if (prevOrgIdRef.current !== nextOrgId) {
      prevOrgIdRef.current = nextOrgId;
      const freshThread = "session_" + Math.random().toString(36).substring(2, 9);
      setThreadId(freshThread);
      setMessages([]);
      setRetrievedChunks([]);
      setIntent("");
      setLatestQuery("");
      setCustomPrompts([]);
      setUploadStatus(null);
      setPresetFilter('all');
      setActiveStages(createInitialStages(freshThread));
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
      setSpeakingMsgId(null);
    }
  }, [activeOrg?.org_id]);

  useEffect(() => {
    return () => {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  const updateOrgMenuPosition = useCallback(() => {
    if (!orgTriggerRef.current || typeof window === 'undefined') return;
    const rect = orgTriggerRef.current.getBoundingClientRect();
    const menuWidth = 272;
    const clampedLeft = Math.min(
      Math.max(12, rect.right - menuWidth),
      Math.max(12, window.innerWidth - menuWidth - 12)
    );
    setOrgMenuCoords({
      top: Math.round(rect.bottom + 8),
      left: Math.round(clampedLeft),
    });
  }, []);

  // Keep portal workspace dropdown aligned and close on outside click or Escape
  useEffect(() => {
    if (!orgMenuOpen) return;
    updateOrgMenuPosition();

    const handleOutside = (e) => {
      const inTrigger = orgTriggerRef.current?.contains(e.target);
      const inDropdown = orgDropdownRef.current?.contains(e.target);
      if (!inTrigger && !inDropdown) {
        setOrgMenuOpen(false);
      }
    };
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        setOrgMenuOpen(false);
      }
    };

    window.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', updateOrgMenuPosition);
    window.addEventListener('scroll', updateOrgMenuPosition, true);
    return () => {
      window.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', updateOrgMenuPosition);
      window.removeEventListener('scroll', updateOrgMenuPosition, true);
    };
  }, [orgMenuOpen, updateOrgMenuPosition]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, loading]);

  const toggleTheme = () => {
    setTheme(prev => prev === 'dark' ? 'light' : 'dark');
  };

  const handleToggleSpeak = useCallback(
    (msg) => {
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
        return;
      }
      const synth = window.speechSynthesis;
      synth.cancel();

      if (speakingMsgId === msg.id) {
        setSpeakingMsgId(null);
        return;
      }

      const cleanText = stripMarkdownForSpeech(msg.content);
      if (!cleanText) return;

      const utterance = new SpeechSynthesisUtterance(cleanText);
      utterance.rate = 1.0;
      utterance.pitch = 1.0;
      utterance.onend = () => setSpeakingMsgId((prev) => (prev === msg.id ? null : prev));
      utterance.onerror = () => setSpeakingMsgId((prev) => (prev === msg.id ? null : prev));

      setSpeakingMsgId(msg.id);
      synth.speak(utterance);
    },
    [speakingMsgId]
  );

  const openAuthModal = (banner = "", tab = "signin") => {
    setAuthModalBanner(banner);
    setAuthModalTab(tab);
    setShowAuthModal(true);
  };

  const handleWorkspaceSelect = async (org) => {
    setOrgMenuOpen(false);
    if (!org || org.org_id === activeOrg?.org_id || loading) return;
    await switchOrg(org);
  };

  const handleNewOrganizationClick = () => {
    setOrgMenuOpen(false);
    openAuthModal("", "register_org");
  };

  const handleInlineDemoSupervisor = async () => {
    if (demoSupervisorBusy) return;
    setDemoSupervisorBusy(true);
    try {
      await loginAsDemo('supervisor');
    } catch (err) {
      openAuthModal(err?.detail || err?.message || "Supervisor authentication failed.");
    } finally {
      setDemoSupervisorBusy(false);
    }
  };

  const executeChat = async (queryText, threadToUse) => {
    if (!queryText || !queryText.trim() || loading) return;

    const currentQuery = queryText.trim();
    const userMessage = { role: 'user', content: currentQuery, id: Date.now() };
    setMessages(prev => [...prev, userMessage]);
    setLatestQuery(currentQuery);
    setIntent("");
    setQuery("");
    setLoading(true);

    const activeThread = threadToUse || threadId;
    const requestStart = performance.now();
    let streamIntent = "";

    // Reset inspector & live strip stages for new query execution
    setActiveStages({
      ...createInitialStages(activeThread),
      cache: { status: 'running', hit: false, similarity: 0, matchedQuery: '', latency: null },
    });
    setRetrievedChunks([]);

    const botMsgId = Date.now() + 1;
    let botMessageCreated = false;

    try {
      const response = await authFetch(`${API_BASE_URL}/api/chat/stream`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: currentQuery, thread_id: activeThread })
      });

      if (!response.ok || !response.body) {
        throw new Error(`HTTP error! status: ${response.status}`);
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n\n");
        buffer = lines.pop() || "";

        for (const block of lines) {
          if (!block.trim()) continue;

          let eventName = "message";
          let dataJson = null;

          const blockLines = block.split("\n");
          for (const line of blockLines) {
            if (line.startsWith("event: ")) {
              eventName = line.replace("event: ", "").trim();
            } else if (line.startsWith("data: ")) {
              try {
                dataJson = JSON.parse(line.replace("data: ", "").trim());
              } catch (err) {
                console.error("Failed to parse SSE data JSON:", err);
              }
            }
          }

          if (!dataJson) continue;

          // Compute client elapsed latency if server latency not provided
          const elapsedMs = Math.round(performance.now() - requestStart);
          const stageLatency = dataJson.latency_ms !== undefined ? dataJson.latency_ms : elapsedMs;

          // 1. Process Cache Hit
          if (eventName === "cache_hit" || dataJson.event === "cache_hit") {
            const similarity = dataJson.similarity || 1.0;
            const matchedQuery = dataJson.matched_query || dataJson.query || "";
            const chunks = dataJson.chunks || [];
            if (chunks.length > 0) {
              setRetrievedChunks(chunks);
            }
            setActiveStages(prev => ({
              ...prev,
              cache: {
                status: 'hit',
                hit: true,
                similarity: similarity,
                matchedQuery: matchedQuery,
                latency: stageLatency
              },
              flashrank: chunks.length > 0
                ? { status: 'bypassed', count: chunks.length, topScores: chunks.map(c => c.score || 0), latency: 0 }
                : prev.flashrank
            }));
          } 
          // 2. Guardrail & Routing
          else if (eventName === "guardrail_route" || dataJson.event === "guardrail_route") {
            const classification = dataJson.classification || "safe_rag";
            streamIntent = classification;
            setIntent(classification);
            setActiveStages(prev => ({
              ...prev,
              cache: prev.cache.hit ? prev.cache : { status: 'miss', hit: false, similarity: 0, matchedQuery: '', latency: prev.cache.latency || 18 },
              guardrail: {
                status: classification === 'prompt_injection' ? 'flagged' : 'completed',
                classification,
                pii_redacted: dataJson.pii_redacted,
                confidence: dataJson.confidence,
                reasoning: dataJson.reasoning,
                latency: stageLatency
              },
              retrieval: classification === 'safe_rag' && !prev.cache.hit
                ? { ...prev.retrieval, status: 'running', count: 0, latency: null }
                : prev.retrieval,
              flashrank: classification === 'safe_rag' && !prev.cache.hit
                ? { ...prev.flashrank, status: 'running' }
                : prev.flashrank,
              safeRefusal: classification === 'prompt_injection'
                ? { status: 'running', triggered: true, latency: null }
                : prev.safeRefusal,
              orderTool: classification === 'live_order_tool'
                ? { status: 'running', triggered: true, orderData: null, latency: null }
                : prev.orderTool
            }));
          } 
          // 3. Retrieval Results
          else if (eventName === "retrieval_results" || dataJson.event === "retrieval_results") {
            const chunks = dataJson.chunks || [];
            const topScores = dataJson.top_scores || chunks.map(c => c.score || 0);
            const sources = dataJson.sources || chunks.map(c => c.source || 'Knowledge Base');
            setRetrievedChunks(chunks);
            setActiveStages(prev => ({
              ...prev,
              retrieval: { status: 'completed', count: chunks.length, latency: stageLatency, sources },
              flashrank: {
                status: prev.cache.hit ? 'bypassed' : 'completed',
                count: chunks.length,
                topScores,
                latency: prev.cache.hit ? 0 : stageLatency
              },
              crag: prev.cache.hit
                ? prev.crag
                : { ...prev.crag, status: 'running', is_relevant: null, score: 0, latency: null }
            }));
          } 
          // 4. CRAG Grade
          else if (eventName === "crag_grade" || dataJson.event === "crag_grade") {
            setActiveStages(prev => ({
              ...prev,
              crag: {
                status: dataJson.is_relevant ? 'relevant' : 'irrelevant',
                is_relevant: dataJson.is_relevant,
                score: dataJson.score,
                retry_count: dataJson.retry_count,
                reasoning: dataJson.reasoning,
                latency: stageLatency
              },
              rewriter: !dataJson.is_relevant
                ? { status: 'completed', retry_count: (dataJson.retry_count || 0) + 1 }
                : prev.rewriter,
              retrieval: !dataJson.is_relevant
                ? { ...prev.retrieval, status: 'running' }
                : prev.retrieval,
              generator: dataJson.is_relevant
                ? { ...prev.generator, status: 'running', bypassed: false }
                : prev.generator
            }));
          } 
          // 5. HITL Paused
          else if (eventName === "hitl_paused" || dataJson.event === "hitl_paused") {
            setActiveStages(prev => ({
              ...prev,
              hitl: {
                isPaused: true,
                resolved: false,
                reason: dataJson.reason,
                threadId: dataJson.thread_id || activeThread,
                latency: stageLatency
              }
            }));
            
            setMessages(prev => {
              const existing = prev.find(m => m.id === botMsgId);
              if (existing) {
                return prev.map(m => m.id === botMsgId ? { ...m, status: 'escalated', content: dataJson.response || m.content } : m);
              } else {
                botMessageCreated = true;
                return [...prev, {
                  role: 'bot',
                  content: dataJson.response || "This query requires managerial review. It has been escalated to a human supervisor.",
                  status: 'escalated',
                  intent: dataJson.intent || 'escalation_hitl',
                  id: botMsgId
                }];
              }
            });
          } 
          // 6. Final Response
          else if (eventName === "final_response" || dataJson.event === "final_response") {
            const finalIntent = dataJson.intent || streamIntent;
            if (finalIntent) {
              streamIntent = finalIntent;
              setIntent(finalIntent);
            }

            setActiveStages(prev => ({
              ...prev,
              safeRefusal: finalIntent === 'prompt_injection'
                ? { status: 'triggered', triggered: true, latency: stageLatency }
                : prev.safeRefusal,
              orderTool: finalIntent === 'live_order_tool'
                ? { status: 'completed', triggered: true, orderData: dataJson.order_data || null, latency: stageLatency }
                : prev.orderTool,
              generator: finalIntent === 'safe_rag'
                ? { status: 'completed', latency: stageLatency, bypassed: prev.cache.hit }
                : prev.generator,
              hitl: finalIntent === 'human_review'
                ? { ...prev.hitl, isPaused: false, resolved: true, latency: stageLatency }
                : prev.hitl
            }));

            setMessages(prev => {
              const existing = prev.find(m => m.id === botMsgId);
              if (existing) {
                return prev.map(m => m.id === botMsgId ? {
                  ...m,
                  content: dataJson.response,
                  status: dataJson.status || 'success',
                  intent: dataJson.intent || m.intent,
                  order_data: dataJson.order_data,
                  degraded_mode: Boolean(m.degraded_mode || dataJson.degraded_mode),
                } : m);
              } else {
                botMessageCreated = true;
                return [...prev, {
                  role: 'bot',
                  content: dataJson.response,
                  status: dataJson.status || 'success',
                  intent: dataJson.intent || streamIntent,
                  order_data: dataJson.order_data,
                  degraded_mode: Boolean(dataJson.degraded_mode),
                  id: botMsgId
                }];
              }
            });
          } 
          // 7. Done
          else if (eventName === "done" || dataJson.event === "done") {
            const isDegraded = Boolean(dataJson.degraded_mode);
            const tokensUsed = dataJson.tokens_used;
            const ttftMs = dataJson.ttft_ms;
            const queryCostUsd = dataJson.query_cost_usd;
            if (ttftMs !== undefined && ttftMs !== null) {
              setTelemetry(prev => ({
                ...prev,
                ttft_ms: ttftMs,
              }));
            }
            if (isDegraded || tokensUsed !== undefined || ttftMs !== undefined || queryCostUsd !== undefined) {
              setMessages(prev =>
                prev.map(m =>
                  m.id === botMsgId
                    ? {
                        ...m,
                        degraded_mode: Boolean(m.degraded_mode || isDegraded),
                        tokens_used: tokensUsed !== undefined ? tokensUsed : m.tokens_used,
                        ttft_ms: ttftMs !== undefined ? ttftMs : m.ttft_ms,
                        query_cost_usd: queryCostUsd !== undefined ? queryCostUsd : m.query_cost_usd,
                      }
                    : m
                )
              );
            }
            setLoading(false);
          }
        }
      }
    } catch (error) {
      console.error("Streaming error:", error);
      setMessages(prev => [...prev, { 
        role: 'bot', 
        content: "Error: Could not connect to the neural streaming engine. Please verify the backend is running.", 
        status: 'error',
        id: botMsgId
      }]);
    } finally {
      setLoading(false);
      fetchSystemTelemetry();
    }
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    executeChat(query, threadId);
  };

  const handlePresetClick = (presetQuery) => {
    if (loading) return;
    const newThread = "session_" + Math.random().toString(36).substring(2, 9);
    setThreadId(newThread);
    setActiveStages(prev => ({
      ...prev,
      hitl: { isPaused: false, reason: '', threadId: newThread }
    }));
    executeChat(presetQuery, newThread);
  };

  const handleUploadComplete = useCallback(
    ({ suggested_prompts, filename }) => {
      if (suggested_prompts && suggested_prompts.length > 0) {
        const newChips = suggested_prompts.map((q, idx) => ({
          id: `upload_${Date.now()}_${idx}`,
          icon: <FileText className="w-3.5 h-3.5 text-accent-emerald" />,
          label: filename.length > 16 ? filename.substring(0, 14) + "..." : filename,
          title: filename.length > 16 ? filename.substring(0, 14) + "..." : filename,
          badge: "DOC RAG",
          badgeStyleDark: "bg-accent-emerald/15 text-accent-emerald border-accent-emerald/30",
          badgeStyleLight: "bg-emerald-50 text-emerald-700 border-emerald-200",
          query: q,
          isCustom: true,
        }));
        setCustomPrompts((prev) => [...prev, ...newChips]);
      }
      fetchSystemTelemetry();
      setTimeout(() => setUploadStatus(null), 6000);
    },
    [fetchSystemTelemetry]
  );

  const activeGuardrailList = (guardrailPresets && guardrailPresets.length > 0
    ? guardrailPresets
    : DEFAULT_GUARDRAIL_PRESETS
  ).map(decoratePresetCard);

  const activeTenantPresetList = (tenantPresets || []).map(decoratePresetCard);
  const combinedPresetCards = [...activeTenantPresetList, ...activeGuardrailList];
  const displayedPresetCards =
    presetFilter === 'tenant'
      ? activeTenantPresetList
      : presetFilter === 'guardrails'
      ? activeGuardrailList
      : combinedPresetCards;
  const activeBrand = getOrgBrandMeta(activeOrg);

  const handleSupervisorResume = async (threadToResume, overrideMessage) => {
    setIsResuming(true);
    try {
      const resp = await authFetch(`${API_BASE_URL}/api/chat/resume`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          thread_id: threadToResume || threadId,
          response: overrideMessage
        }),
      });

      let respData = null;
      try {
        respData = await resp.json();
      } catch {
        respData = null;
      }

      if (!resp.ok) {
        if (resp.status === 401 || resp.status === 403) {
          openAuthModal('Supervisor clearance required for document ingestion or HITL escalation approvals.');
        }
        throw new Error(respData?.detail || `HTTP ${resp.status}`);
      }

      const resumedResponse = respData.response;
      setMessages(prev => [
        ...prev,
        {
          role: 'bot',
          content: resumedResponse,
          status: 'success',
          intent: 'human_review',
          id: Date.now() + 2
        }
      ]);

      setIntent('human_review');
      setActiveStages(prev => ({
        ...prev,
        hitl: { ...prev.hitl, isPaused: false, resolved: true, reason: '', threadId: '' }
      }));
    } catch (err) {
      console.error("Failed to resume thread:", err);
      alert("Failed to submit supervisor override: " + (err.message || "Unknown error"));
    } finally {
      setIsResuming(false);
      fetchSystemTelemetry();
    }
  };

  return (
    <div className={`relative flex h-screen overflow-hidden selection:bg-[#533AFD]/20 transition-colors stripe-ease ${
      isDark ? 'bg-[#03060C] text-[#F8FAFC]' : 'bg-[#E6ECF5] text-[#0A2540]'
    }`}>
      {/* 60fps HTML5 Canvas 3D Liquid Water-Ripple & Perspective Parallax Grid */}
      <CursorBackground theme={theme} />
      
      {/* Interactive Pipeline Architecture Modal */}
      <PipelineArchitectureModal
        isOpen={showArchitectureModal}
        onClose={() => setShowArchitectureModal(false)}
        theme={theme}
        activeStages={activeStages}
        intent={intent}
        retrievedChunks={retrievedChunks}
        telemetry={telemetry}
        threadId={threadId}
        latestQuery={latestQuery}
      />

      {/* Auth Modal */}
      <AuthModal
        isOpen={showAuthModal}
        onClose={() => {
          setShowAuthModal(false);
          setAuthModalBanner("");
        }}
        theme={theme}
        initialTab={authModalTab}
        contextBanner={authModalBanner}
      />

      {/* Upload Knowledge Base Modal */}
      <UploadKnowledgeModal
        isOpen={showUploadModal}
        onClose={() => setShowUploadModal(false)}
        theme={theme}
        uploading={uploading}
        uploadStatus={uploadStatus}
        onUploadingChange={setUploading}
        onUploadComplete={handleUploadComplete}
        onUploadStatusChange={setUploadStatus}
        onOpenAuthModal={() => {
          setShowUploadModal(false);
          openAuthModal('Supervisor clearance required for document ingestion or HITL escalation approvals.');
        }}
      />

      {/* Upgraded Retrieval Inspector Sidebar */}
      <RetrievalInspector
        activeStages={activeStages}
        retrievedChunks={retrievedChunks}
        intent={intent}
        onSupervisorResume={handleSupervisorResume}
        isResuming={isResuming}
        theme={theme}
        telemetry={telemetry}
        evalSummary={evalSummary}
        onOpenAuthModal={() =>
          openAuthModal('Supervisor clearance required for document ingestion or HITL escalation approvals.')
        }
      />

      {/* Main AI Observability & Control Plane Area */}
      <main className="flex-1 flex flex-col relative z-10 overflow-hidden bg-transparent">
        {/* Flush Top Command Bar (h-14) */}
        <header className={`sticky top-0 z-50 h-14 overflow-visible border-b px-6 flex items-center justify-between backdrop-blur-xl transition-colors stripe-ease ${
          isDark
            ? 'bg-[#0B1222]/75 border-slate-700/70'
            : 'bg-white/78 border-slate-300/80'
        }`}>
          {/* Logo & System Identity */}
          <div className="flex items-center gap-3 min-w-0">
            <NexusLogo size={34} />

            <div className="flex items-center gap-2.5 min-w-0">
              <h1 className={`text-sm font-extrabold tracking-tight ${
                isDark ? 'text-white' : 'text-[#0A2540]'
              }`}>
                NEXUS RAG
              </h1>
              <span className={`hidden sm:inline-flex px-2 py-0.5 rounded-md text-[10px] font-mono font-bold uppercase tracking-wider border ${
                isDark
                  ? 'bg-[#635BFF]/15 text-indigo-300 border-[#635BFF]/30'
                  : 'bg-[#533AFD]/10 text-[#533AFD] border-[#533AFD]/20'
              }`}>
                CONTROL PLANE v2.0
              </span>
              <span className={`hidden lg:inline-flex items-center gap-1.5 text-[10px] font-mono tabular-nums px-2 py-0.5 rounded-md border ${
                isDark ? 'bg-[#111827] border-slate-800 text-slate-400' : 'bg-[#F6F9FC] border-slate-200 text-[#425466]'
              }`}>
                <Zap className="w-3 h-3 text-[#059669]" />
                {threadId}
              </span>
            </div>
          </div>

          {/* Action Toolbar */}
          <div className="flex items-center gap-2 overflow-visible">
             {/* Tata Neu Multi-Brand Workspace Hub Switcher */}
             <div className="relative overflow-visible">
               <button
                 ref={orgTriggerRef}
                 type="button"
                 onClick={() => {
                   if (!orgMenuOpen) {
                     updateOrgMenuPosition();
                   }
                   setOrgMenuOpen((prev) => !prev);
                 }}
                 disabled={loading}
                 aria-haspopup="listbox"
                 aria-expanded={orgMenuOpen}
                 title="Switch Organization Workspace or Register New Org"
                 className={`flex items-center gap-2 pl-1.5 pr-2.5 py-1 rounded-full transition-all border text-xs font-bold disabled:opacity-50 stripe-ease ${
                   isDark
                     ? 'bg-[#111827] hover:bg-[#182235] border-[#1E293B] hover:border-[#635BFF]/50 text-white'
                     : 'bg-white hover:bg-[#F6F9FC] border-slate-200 hover:border-[#533AFD]/45 text-[#0A2540] shadow-2xs'
                 }`}
               >
                 <WorkspaceBrandIcon org={activeOrg} size={22} />
                 <span className="max-w-[130px] truncate">{activeOrg?.name || 'Nexus Enterprise'}</span>
                 <span
                   className={`hidden md:inline-block px-1.5 py-0.5 rounded-full text-[9px] font-mono tabular-nums uppercase border ${activeBrand.pillClass}`}
                 >
                   {activeOrg?.slug || 'nexus'}
                 </span>
                 <ChevronDown
                   className={`w-3.5 h-3.5 transition-transform ${
                     orgMenuOpen ? 'rotate-180' : ''
                   } ${isDark ? 'text-slate-400' : 'text-[#425466]'}`}
                 />
               </button>

               {typeof document !== 'undefined' &&
                 createPortal(
                   <AnimatePresence>
                     {orgMenuOpen && (
                       <motion.div
                         ref={orgDropdownRef}
                         role="listbox"
                         aria-label="Organization Workspaces"
                         initial={{ opacity: 0, y: -4, scale: 0.97 }}
                         animate={{ opacity: 1, y: 0, scale: 1 }}
                         exit={{ opacity: 0, y: -4, scale: 0.97 }}
                         transition={{ duration: 0.16, ease: [0.25, 1, 0.5, 1] }}
                         style={{
                           position: 'fixed',
                           top: `${orgMenuCoords.top}px`,
                           left: `${orgMenuCoords.left}px`,
                           width: '272px',
                         }}
                         className={`z-[999] rounded-2xl border shadow-2xl overflow-hidden backdrop-blur-xl ${
                           isDark
                             ? 'bg-[#111827]/98 border-[#1E293B] text-slate-100 shadow-black/70'
                             : 'bg-white/98 border-slate-200 text-[#0A2540] shadow-[0_14px_34px_-6px_rgba(10,37,64,0.16)]'
                         }`}
                       >
                         <div
                           className={`px-3.5 py-2 border-b text-[10px] font-mono font-bold uppercase tracking-wider ${
                             isDark
                               ? 'border-[#1E293B] text-slate-400 bg-[#090D16]'
                               : 'border-slate-200 text-[#425466] bg-[#F6F9FC]'
                           }`}
                         >
                           Multi-Brand Workspace Hub
                         </div>

                         <div className="p-1.5 space-y-0.5 max-h-60 overflow-y-auto">
                           {organizations.map((org) => {
                             const isSelected = org.org_id === activeOrg?.org_id;
                             const brand = getOrgBrandMeta(org);
                             return (
                               <button
                                 key={org.org_id}
                                 type="button"
                                 role="option"
                                 aria-selected={isSelected}
                                 onClick={() => handleWorkspaceSelect(org)}
                                 className={`w-full flex items-center justify-between gap-2.5 px-2.5 py-2 rounded-xl text-xs font-semibold transition-colors text-left ${
                                   isSelected
                                     ? isDark
                                       ? 'bg-[#635BFF]/20 text-white border border-[#635BFF]/40'
                                       : 'bg-[#533AFD]/10 text-[#0A2540] border border-[#533AFD]/30'
                                     : isDark
                                     ? 'hover:bg-slate-800/80 text-slate-200 border border-transparent'
                                     : 'hover:bg-[#F6F9FC] text-[#0A2540] border border-transparent'
                                 }`}
                               >
                                 <div className="flex items-center gap-2.5 min-w-0">
                                   <WorkspaceBrandIcon org={org} size={24} />
                                   <div className="min-w-0">
                                     <div className="truncate">{org.name}</div>
                                     <div
                                       className={`text-[10px] font-mono tabular-nums ${
                                         isDark ? 'text-slate-400' : 'text-[#425466]'
                                       }`}
                                     >
                                       {org.org_id} · /{org.slug}
                                     </div>
                                   </div>
                                 </div>
                                 {isSelected && <Check className="w-4 h-4 text-[#533AFD] dark:text-[#635BFF] flex-shrink-0" />}
                               </button>
                             );
                           })}
                         </div>

                         <div
                           className={`p-1.5 border-t ${
                             isDark ? 'border-[#1E293B] bg-[#090D16]' : 'border-slate-200 bg-[#F6F9FC]'
                           }`}
                         >
                           <button
                             type="button"
                             onClick={handleNewOrganizationClick}
                             className={`w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-bold transition-colors ${
                               isDark
                                 ? 'text-indigo-300 hover:bg-[#635BFF]/15'
                                 : 'text-[#533AFD] hover:bg-[#533AFD]/10'
                             }`}
                           >
                             <PlusCircle className="w-4 h-4 flex-shrink-0" />
                             <span>+ New Organization</span>
                           </button>
                         </div>
                       </motion.div>
                     )}
                   </AnimatePresence>,
                   document.body
                 )}
             </div>

             {/* Upload Status Badge */}
             <AnimatePresence>
               {uploadStatus && (
                 <motion.div
                   initial={{ opacity: 0, scale: 0.92, x: 8 }}
                   animate={{ opacity: 1, scale: 1, x: 0 }}
                   exit={{ opacity: 0, scale: 0.92, x: 8 }}
                   className={`hidden md:flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] font-medium transition-all ${
                     uploadStatus.type === 'success'
                       ? isDark ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300' : 'bg-emerald-50 border-emerald-200 text-emerald-800'
                       : uploadStatus.type === 'error'
                       ? isDark ? 'bg-rose-500/15 border-rose-500/30 text-rose-300' : 'bg-rose-50 border-rose-200 text-rose-700'
                       : isDark ? 'bg-[#635BFF]/15 border-[#635BFF]/35 text-indigo-300' : 'bg-[#533AFD]/10 border-[#533AFD]/25 text-[#533AFD]'
                   }`}
                 >
                   {uploadStatus.type === 'uploading' && <Activity className="w-3 h-3 animate-spin" />}
                   {uploadStatus.type === 'success' && <CheckCircle className="w-3 h-3" />}
                   {uploadStatus.type === 'error' && <AlertTriangle className="w-3 h-3" />}
                   <span className="max-w-[160px] truncate">{uploadStatus.message}</span>
                 </motion.div>
               )}
             </AnimatePresence>

             {/* Dark / Light Mode Toggle Button */}
             <button
                onClick={toggleTheme}
                title={`Switch to ${isDark ? 'Light' : 'Dark'} Mode`}
                className={`p-2 rounded-xl border transition-all stripe-ease ${
                  isDark
                    ? 'border-[#1E293B] bg-[#111827] hover:bg-[#182235] text-amber-400'
                    : 'border-slate-200 bg-white hover:bg-[#F6F9FC] text-[#425466] hover:text-[#0A2540]'
                }`}
              >
                {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
              </button>

             {/* Top Header Account Pill */}
             {user ? (
               <div
                 className={`flex items-center gap-2 pl-2.5 pr-1.5 py-1 rounded-full border transition-all ${
                   isDark
                     ? 'bg-[#111827] border-[#1E293B] text-slate-100'
                     : 'bg-white border-slate-200 text-[#0A2540]'
                 }`}
               >
                 <span className="text-xs font-semibold max-w-[120px] truncate">
                   {user.full_name || user.name || user.email}
                 </span>
                 <span
                   className={`px-2 py-0.5 rounded-full text-[9px] font-mono font-bold uppercase tracking-wider border ${
                     user.role === 'supervisor'
                       ? isDark
                         ? 'bg-amber-500/20 text-amber-300 border-amber-500/35'
                         : 'bg-amber-50 text-amber-800 border-amber-200'
                       : isDark
                       ? 'bg-[#635BFF]/20 text-indigo-300 border-[#635BFF]/35'
                       : 'bg-[#533AFD]/10 text-[#533AFD] border-[#533AFD]/25'
                   }`}
                 >
                   {user.role === 'supervisor' ? 'SUPERVISOR' : 'ANALYST'}
                 </span>
                 <button
                   type="button"
                   onClick={logout}
                   title="Sign Out"
                   className={`flex items-center gap-1 px-2 py-1 rounded-full text-[11px] font-semibold transition-colors ${
                     isDark
                       ? 'hover:bg-white/10 text-slate-400 hover:text-white'
                       : 'hover:bg-slate-100 text-[#425466] hover:text-[#0A2540]'
                   }`}
                 >
                   <LogOut className="w-3.5 h-3.5" />
                 </button>
               </div>
             ) : (
               <button
                 type="button"
                 onClick={() => openAuthModal()}
                 disabled={authLoading}
                 title="Sign In or launch a 1-Click Demo session"
                 className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-xs font-semibold transition-all disabled:opacity-60 stripe-ease ${
                   isDark
                     ? 'bg-[#635BFF] hover:bg-[#533AFD] border-[#635BFF] text-white'
                     : 'bg-[#533AFD] hover:bg-[#432CE0] border-[#533AFD] text-white shadow-xs'
                 }`}
               >
                 <LogIn className="w-3.5 h-3.5" />
                 <span className="whitespace-nowrap">
                   {authLoading ? 'Checking...' : 'Sign In'}
                 </span>
               </button>
             )}
          </div>
        </header>

        {/* Chat / Observability Main Viewport */}
        <div ref={scrollRef} className="relative z-10 flex-1 overflow-y-auto px-6 py-5 space-y-5 scroll-smooth scrollbar-none bg-transparent">
          {messages.length === 0 && (
            <motion.div
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.35, ease: [0.25, 1, 0.5, 1] }}
              className="max-w-5xl mx-auto space-y-5 bg-transparent"
            >
              {/* WORKSPACE HERO CONTEXT STRIP */}
              <div
                className={`p-4 sm:p-5 rounded-2xl border backdrop-blur-xl flex flex-col lg:flex-row lg:items-center justify-between gap-4 ${
                  isDark
                    ? 'bg-[#0B1222]/70 border-slate-700/70 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.08),0_12px_32px_-8px_rgba(0,0,0,0.65)]'
                    : 'bg-white/75 border-slate-300/80 stripe-elevation'
                }`}
              >
                <div className="flex items-start sm:items-center gap-3.5 min-w-0">
                  <WorkspaceBrandIcon org={activeOrg} size={46} className="shadow-xs" />
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className={`text-lg sm:text-xl font-extrabold tracking-tight ${isDark ? 'text-white' : 'text-[#0A2540]'}`}>
                        {activeOrg?.name || 'Nexus Enterprise'}
                      </h2>
                      <span className={`px-2 py-0.5 rounded-md text-[10px] font-mono tabular-nums font-bold border ${activeBrand.pillClass}`}>
                        {activeOrg?.org_id || 'org_nexus'}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-mono font-bold border ${
                          isDark
                            ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                            : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        }`}
                      >
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                        LIVE · {telemetry.groq_model}
                      </span>
                    </div>
                    <p className={`text-xs leading-relaxed ${isDark ? 'text-slate-400' : 'text-[#425466]'}`}>
                      Multi-tenant hybrid retrieval (ChromaDB + BM25 RRF), FlashRank cross-encoder reranking, CRAG grading &amp; FinOps resilience.
                    </p>
                  </div>
                </div>

                {/* Quick Action Pills */}
                <div className="flex flex-wrap items-center gap-2 flex-shrink-0">
                  <button
                    type="button"
                    onClick={() => setShowArchitectureModal(true)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-xs font-semibold transition-all stripe-ease ${
                      isDark
                        ? 'bg-[#090D16] hover:bg-slate-800 border-[#1E293B] text-slate-200'
                        : 'bg-[#F6F9FC] hover:bg-slate-100 border-slate-200 text-[#0A2540]'
                    }`}
                  >
                    <Layers className="w-3.5 h-3.5 text-[#533AFD] dark:text-[#635BFF]" />
                    <span>Inspect StateGraph</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setShowUploadModal(true)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#533AFD] hover:bg-[#432CE0] dark:bg-[#635BFF] dark:hover:bg-[#533AFD] text-white text-xs font-semibold transition-all shadow-xs stripe-ease"
                  >
                    <UploadCloud className={`w-3.5 h-3.5 ${uploading ? 'animate-bounce' : ''}`} />
                    <span>Upload Docs</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      const freshThread = "session_" + Math.random().toString(36).substring(2, 9);
                      setThreadId(freshThread);
                      setMessages([]);
                      setRetrievedChunks([]);
                      setIntent("");
                      setLatestQuery("");
                      setActiveStages(createInitialStages(freshThread));
                    }}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-xs font-semibold transition-all stripe-ease ${
                      isDark
                        ? 'bg-[#090D16] hover:bg-slate-800 border-[#1E293B] text-slate-300'
                        : 'bg-white hover:bg-[#F6F9FC] border-slate-200 text-[#425466]'
                    }`}
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>New Session</span>
                  </button>
                </div>
              </div>

              {/* STRIPE SYSTEM TELEMETRY & BENCHMARK BENTO RIBBON */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5 bg-transparent">
                {/* 1. RAGAS Benchmark Card */}
                <div
                  className={`p-4 rounded-2xl border backdrop-blur-xl transition-all stripe-ease ${
                    isDark
                      ? 'bg-[#0B1222]/70 border-slate-700/70 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.08),0_12px_32px_-8px_rgba(0,0,0,0.65)]'
                      : 'bg-white/75 border-slate-300/80 stripe-elevation'
                  }`}
                >
                  <div className="flex items-center justify-between mb-2">
                    <span className={`text-[10px] font-mono uppercase font-bold tracking-wider ${isDark ? 'text-slate-400' : 'text-[#425466]'}`}>
                      RAGAS Composite Score
                    </span>
                    <span className={`text-[9px] font-mono font-bold px-2 py-0.5 rounded-full border ${
                      isDark ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    }`}>
                      SOTA EVAL
                    </span>
                  </div>
                  <div className="flex items-baseline gap-2">
                    <AnimatedCounter
                      value={
                        evalSummary?.overall?.avg_faithfulness != null &&
                        evalSummary?.overall?.context_recall_at_4 != null
                          ? Number(
                              (
                                (Number(evalSummary.overall.avg_faithfulness) +
                                  Number(evalSummary.overall.context_recall_at_4)) /
                                2
                              ).toFixed(4)
                            )
                          : evalSummary?.overall?.context_recall_at_4 ??
                            telemetry.composite_score ??
                            0.9404
                      }
                      decimals={3}
                      className={`text-2xl font-black font-mono tabular-nums ${isDark ? 'text-white' : 'text-[#0A2540]'}`}
                    />
                    <span className="text-xs font-mono font-semibold text-emerald-600 dark:text-emerald-400">/ 1.000</span>
                  </div>
                  <div className={`mt-2.5 pt-2 border-t flex items-center justify-between text-[10px] font-mono tabular-nums ${
                    isDark ? 'border-slate-800 text-slate-400' : 'border-slate-100 text-[#425466]'
                  }`}>
                    <span>
                      Faithfulness{' '}
                      <strong className={isDark ? 'text-slate-200' : 'text-[#0A2540]'}>
                        {Number(evalSummary?.overall?.avg_faithfulness ?? telemetry.faithfulness ?? 0.9583).toFixed(2)}
                      </strong>
                    </span>
                    <span>
                      Recall@4{' '}
                      <strong className={isDark ? 'text-slate-200' : 'text-[#0A2540]'}>
                        {Number(evalSummary?.overall?.context_recall_at_4 ?? telemetry.context_precision ?? 0.9896).toFixed(2)}
                      </strong>
                    </span>
                  </div>
                </div>

                {/* 2. Hybrid Index Status Card */}
                <div
                  className={`p-4 rounded-2xl border backdrop-blur-xl transition-all stripe-ease ${
                    isDark
                      ? 'bg-[#0B1222]/70 border-slate-700/70 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.08),0_12px_32px_-8px_rgba(0,0,0,0.65)]'
                      : 'bg-white/75 border-slate-300/80 stripe-elevation'
                  }`}
                >
                  <div className="flex items-center justify-between mb-2">
                    <span className={`text-[10px] font-mono uppercase font-bold tracking-wider ${isDark ? 'text-slate-400' : 'text-[#425466]'}`}>
                      Hybrid Index Topology
                    </span>
                    <span className={`text-[9px] font-mono font-bold px-2 py-0.5 rounded-full border ${
                      isDark ? 'bg-[#635BFF]/15 text-indigo-300 border-[#635BFF]/30' : 'bg-[#533AFD]/10 text-[#533AFD] border-[#533AFD]/20'
                    }`}>
                      {telemetry.bm25_status || 'Active'}
                    </span>
                  </div>
                  <div className={`text-base font-bold font-mono tracking-tight ${isDark ? 'text-white' : 'text-[#0A2540]'}`}>
                    ChromaDB + BM25 + FlashRank
                  </div>
                  <div className={`mt-3 pt-2 border-t flex items-center justify-between text-[10px] font-mono tabular-nums ${
                    isDark ? 'border-slate-800 text-slate-400' : 'border-slate-100 text-[#425466]'
                  }`}>
                    <span>{telemetry.chroma_chunk_count > 0 ? `${telemetry.chroma_chunk_count} Chunks` : 'Seeded'}</span>
                    <span>RRF (k=60) Fusion</span>
                  </div>
                </div>

                {/* 3. Structured Database Card */}
                <div
                  className={`p-4 rounded-2xl border backdrop-blur-xl transition-all stripe-ease ${
                    isDark
                      ? 'bg-[#0B1222]/70 border-slate-700/70 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.08),0_12px_32px_-8px_rgba(0,0,0,0.65)]'
                      : 'bg-white/75 border-slate-300/80 stripe-elevation'
                  }`}
                >
                  <div className="flex items-center justify-between mb-2">
                    <span className={`text-[10px] font-mono uppercase font-bold tracking-wider ${isDark ? 'text-slate-400' : 'text-[#425466]'}`}>
                      Structured SQLite DB
                    </span>
                    <span className={`text-[9px] font-mono font-bold px-2 py-0.5 rounded-full border ${
                      isDark ? 'bg-slate-800 text-slate-300 border-slate-700' : 'bg-slate-100 text-[#425466] border-slate-200'
                    }`}>
                      Tenant Isolated
                    </span>
                  </div>
                  <div className="flex items-baseline gap-2">
                    <AnimatedCounter
                      value={telemetry.sqlite_row_count || 26872}
                      formatLocale
                      className={`text-2xl font-black font-mono tabular-nums ${isDark ? 'text-white' : 'text-[#0A2540]'}`}
                    />
                    <span className={`text-xs ${isDark ? 'text-slate-400' : 'text-[#425466]'}`}>Records</span>
                  </div>
                  <div className={`mt-2.5 pt-2 border-t flex items-center justify-between text-[10px] font-mono tabular-nums ${
                    isDark ? 'border-slate-800 text-slate-400' : 'border-slate-100 text-[#425466]'
                  }`}>
                    <span>nexus_structured.db</span>
                    <span>B-Tree Lookup</span>
                  </div>
                </div>
              </div>

              {/* TATA NEU PILL FILTER TABS & INTERACTIVE BENTO PRESET GRID */}
              <div className="relative z-10 space-y-3 pt-1">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 px-0.5">
                  <span className={`text-xs font-bold tracking-tight flex items-center gap-2 ${
                    isDark ? 'text-slate-100' : 'text-[#0A2540]'
                  }`}>
                    <Terminal className="w-3.5 h-3.5 text-[#533AFD] dark:text-[#635BFF]" />
                    {activeOrg?.name || 'Nexus Enterprise'} Workflows &amp; Guardrails
                  </span>

                  {/* Pill Filter Tabs */}
                  <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none">
                    {[
                      { id: 'all', label: 'All Flows' },
                      { id: 'tenant', label: 'Tenant Knowledge & SQL' },
                      { id: 'guardrails', label: 'Security & HITL Guardrails' },
                    ].map((tab) => {
                      const active = presetFilter === tab.id;
                      return (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setPresetFilter(tab.id)}
                          className={`flex-shrink-0 px-3 py-1 rounded-full text-[11px] font-semibold border transition-all stripe-ease ${
                            active
                              ? 'bg-[#533AFD] border-[#533AFD] dark:bg-[#635BFF] dark:border-[#635BFF] text-white shadow-xs'
                              : isDark
                              ? 'bg-[#111827] border-[#1E293B] text-slate-300 hover:text-white hover:border-slate-700'
                              : 'bg-white border-slate-200 text-[#425466] hover:text-[#0A2540] hover:border-slate-300'
                          }`}
                        >
                          {tab.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Onboarding Banner only for custom user-created orgs with zero indexed documents */}
                {!presetsLoading &&
                  activeTenantPresetList.length === 0 &&
                  !BUILTIN_ORG_SLUGS.has((activeOrg?.slug || 'nexus').toLowerCase()) &&
                  presetFilter !== 'guardrails' && (
                  <div
                    className={`p-4 rounded-2xl border flex flex-col sm:flex-row sm:items-center justify-between gap-4 stripe-elevation ${
                      isDark
                        ? 'bg-[#111827] border-[#635BFF]/40 text-slate-100'
                        : 'bg-white border-[#533AFD]/30 text-[#0A2540]'
                    }`}
                  >
                    <div className="flex items-start gap-3">
                      <div
                        className={`w-9 h-9 rounded-xl border flex items-center justify-center flex-shrink-0 ${
                          isDark
                            ? 'bg-[#635BFF]/15 border-[#635BFF]/30 text-[#635BFF]'
                            : 'bg-[#533AFD]/10 border-[#533AFD]/20 text-[#533AFD]'
                        }`}
                      >
                        <UploadCloud className="w-4 h-4" />
                      </div>
                      <div className="space-y-0.5">
                        <div className="text-xs font-bold">
                          {activeOrg?.name || 'This workspace'} has no indexed documents yet
                        </div>
                        <p className={`text-[11px] leading-relaxed ${isDark ? 'text-slate-400' : 'text-[#425466]'}`}>
                          Upload PDFs, Markdown policies, CSVs, or Excel workbooks via Upload Docs to index this workspace and generate clickable domain presets.
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => setShowUploadModal(true)}
                      className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-full bg-[#533AFD] hover:bg-[#432CE0] dark:bg-[#635BFF] dark:hover:bg-[#533AFD] text-white font-bold text-xs flex-shrink-0 shadow-xs transition-all"
                    >
                      <UploadCloud className="w-3.5 h-3.5" />
                      <span>Upload Docs</span>
                    </button>
                  </div>
                )}

                <motion.div
                  key={`${activeOrg?.org_id || 'org_nexus'}-${activeTenantPresetList.length}-${presetFilter}`}
                  variants={PRESET_GRID_VARIANTS}
                  initial="hidden"
                  animate="visible"
                  className="relative z-10 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 text-left"
                >
                  {displayedPresetCards.map((item, idx) => (
                    <motion.div
                      key={item.id || `${item.code}_${idx}`}
                      variants={PRESET_CARD_VARIANTS}
                      className="h-full"
                    >
                      <button
                        type="button"
                        onClick={() => handlePresetClick(item.query)}
                        className={`w-full h-full p-4 rounded-2xl border backdrop-blur-xl flex flex-col justify-between gap-2.5 text-left bento-card stripe-bento-card hover:-translate-y-0.5 active:scale-[0.99] group ${
                          isDark
                            ? 'bg-[#0B1222]/70 hover:bg-[#131D33]/80 border-slate-700/70 hover:border-indigo-400/50 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.08),0_12px_32px_-8px_rgba(0,0,0,0.65)]'
                            : 'bg-white/75 border-slate-300/80 hover:border-indigo-400/60 stripe-elevation'
                        }`}
                      >
                        {/* Top metadata row */}
                        <div className="flex items-center justify-between gap-2 w-full">
                          <span className={`inline-flex items-center gap-1.5 text-[10px] font-mono tabular-nums font-bold ${isDark ? 'text-slate-400' : 'text-[#425466]'}`}>
                            {item.icon}
                            {item.code}
                          </span>
                          <span className={`text-[9px] font-mono font-bold px-2 py-0.5 rounded-full border uppercase tracking-wider ${
                            isDark ? item.badgeStyleDark : item.badgeStyleLight
                          }`}>
                            {item.badge}
                          </span>
                        </div>

                        {/* Title & 2-line clamped prompt preview */}
                        <div className="space-y-1 flex-1">
                          <div className={`text-xs font-bold transition-colors line-clamp-1 ${
                            isDark ? 'text-slate-100 group-hover:text-white' : 'text-[#0A2540] group-hover:text-[#533AFD]'
                          }`}>
                            {item.title}
                          </div>
                          <p className={`text-[11px] leading-relaxed line-clamp-2 ${
                            isDark ? 'text-slate-400 group-hover:text-slate-300' : 'text-[#425466]'
                          }`}>
                            "{item.query}"
                          </p>
                        </div>

                        {/* Footer trigger cue */}
                        <div className={`pt-2 border-t flex items-center justify-between w-full text-[10px] font-mono transition-colors ${
                          isDark
                            ? 'border-slate-800 text-slate-400 group-hover:text-indigo-300'
                            : 'border-slate-100 text-[#425466] group-hover:text-[#533AFD]'
                        }`}>
                          <span className="truncate max-w-[140px]">{item.target}</span>
                          <ChevronRight className="w-3.5 h-3.5 group-hover:translate-x-1 transition-transform duration-200 stripe-ease flex-shrink-0" />
                        </div>
                      </button>
                    </motion.div>
                  ))}
                </motion.div>
              </div>
            </motion.div>
          )}

          {/* Chat Messages */}
          <AnimatePresence initial={false}>
            {messages.map((m) => (
              <motion.div 
                key={m.id}
                initial={{ opacity: 0, y: 16, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -10, scale: 0.96 }}
                transition={{ type: 'spring', stiffness: 360, damping: 28, mass: 0.75 }}
                className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                <div className={`flex gap-3.5 max-w-[85%] ${m.role === 'user' ? 'flex-row-reverse' : 'flex-row'}`}>
                  {/* User / Bot Avatar */}
                  <div className={`w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0 border ${
                    m.role === 'user'
                      ? 'bg-gradient-to-tr from-[#533AFD] to-indigo-500 border-[#533AFD]/30 shadow-xs'
                      : isDark ? 'bg-[#111827] border-[#1E293B]' : 'bg-white border-slate-200 stripe-elevation'
                  }`}>
                    {m.role === 'user' ? <User className="w-4 h-4 text-white" /> : <Bot className="w-4 h-4 text-[#533AFD] dark:text-[#635BFF]" />}
                  </div>

                  <div className={`space-y-2 ${m.role === 'user' ? 'items-end' : 'items-start'}`}>
                    <div className={`relative p-4 md:p-5 rounded-2xl leading-relaxed text-sm border backdrop-blur-xl stripe-elevation ${
                      m.role === 'user'
                        ? 'bg-[#533AFD] dark:bg-[#635BFF] border-[#533AFD] dark:border-[#635BFF] text-white rounded-tr-sm'
                        : isDark
                        ? 'bg-[#0B1222]/70 border-slate-700/70 text-slate-100 rounded-tl-sm'
                        : 'bg-white/75 border-slate-300/80 text-[#0A2540] rounded-tl-sm'
                    }`}>
                      <div className="whitespace-pre-wrap">{m.content}</div>

                      {/* Degraded Extractive Fallback Notice */}
                      {m.role === 'bot' && m.degraded_mode && (
                        <div
                          className={`mt-3 px-3 py-2 rounded-xl border text-[11px] font-medium flex items-start gap-2 ${
                            isDark
                              ? 'bg-amber-500/10 border-amber-500/30 text-amber-300'
                              : 'bg-amber-50 border-amber-300 text-amber-900'
                          }`}
                        >
                          <AlertTriangle className="w-3.5 h-3.5 flex-shrink-0 mt-0.5 text-amber-400" />
                          <span>
                            Circuit breaker fallback active: served a grounded extractive answer directly from retrieved policy chunks while upstream LLM capacity recovers.
                          </span>
                        </div>
                      )}

                      {/* Bot Message Metadata Bar */}
                      {m.role === 'bot' && (
                        <div className={`mt-3 pt-2 border-t flex flex-wrap items-center justify-between gap-3 text-[9px] font-bold uppercase tracking-widest ${
                          isDark ? 'border-slate-800 text-slate-400' : 'border-emerald-100 text-slate-500'
                        }`}>
                          <div className="flex flex-wrap items-center gap-4">
                            <span className="flex items-center gap-1">
                              <CheckCircle className="w-3 h-3 text-accent-emerald" /> 
                              {m.intent ? m.intent : 'Deterministic Verified'}
                            </span>
                            <span className="flex items-center gap-1 font-mono">
                              <Activity className="w-3 h-3 text-primary-light" /> Langfuse Traced
                            </span>
                          </div>

                          {typeof window !== 'undefined' && 'speechSynthesis' in window && m.content && (
                            <button
                              type="button"
                              onClick={() => handleToggleSpeak(m)}
                              title={speakingMsgId === m.id ? 'Stop voice readout' : 'Read response aloud'}
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border text-[10px] font-mono font-bold transition-colors ${
                                speakingMsgId === m.id
                                  ? isDark
                                    ? 'bg-rose-500/15 border-rose-500/35 text-rose-300 hover:bg-rose-500/25'
                                    : 'bg-rose-50 border-rose-300 text-rose-700 hover:bg-rose-100'
                                  : isDark
                                  ? 'bg-white/5 border-white/10 text-slate-300 hover:bg-white/10 hover:text-accent-emerald'
                                  : 'bg-emerald-50/70 border-emerald-200 text-slate-700 hover:bg-emerald-100 hover:text-emerald-800'
                              }`}
                            >
                              {speakingMsgId === m.id ? (
                                <>
                                  <Square className="w-2.5 h-2.5 fill-current" />
                                  <span>Stop</span>
                                </>
                              ) : (
                                <>
                                  <Volume2 className="w-3 h-3 text-accent-emerald" />
                                  <span>Listen</span>
                                </>
                              )}
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                    
                    {/* HITL Escalation Notice */}
                    {m.status === 'escalated' && (
                      <motion.div 
                        initial={{ opacity: 0, scale: 0.95 }}
                        animate={{ opacity: 1, scale: 1 }}
                        className={`flex flex-col gap-2.5 p-3.5 rounded-xl text-xs font-bold border backdrop-blur-md ${
                          isDark 
                            ? 'bg-amber-500/10 border-amber-500/30 text-amber-400' 
                            : 'bg-amber-50 border-amber-300 text-amber-800'
                        }`}
                      >
                        <div className="flex items-center gap-2.5">
                          <AlertTriangle className="w-4 h-4 flex-shrink-0" />
                          <span>HITL PAUSED: Awaiting Supervisor Override in Retrieval Inspector sidebar</span>
                        </div>
                        {activeStages?.hitl?.isPaused && !isSupervisor && (
                          <div className={`flex flex-wrap items-center justify-between gap-2 pt-2 border-t text-[11px] font-medium ${
                            isDark ? 'border-amber-500/20 text-slate-300' : 'border-amber-200 text-amber-900'
                          }`}>
                            <span className="flex items-center gap-1.5">
                              <Lock className="w-3.5 h-3.5 text-amber-400" />
                              Supervisor Clearance Required to resume this thread.
                            </span>
                            <button
                              type="button"
                              onClick={handleInlineDemoSupervisor}
                              disabled={demoSupervisorBusy}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-gradient-to-r from-amber-500 to-amber-600 hover:brightness-110 text-slate-950 font-bold text-[11px] transition-all disabled:opacity-50"
                            >
                              <ShieldCheck className="w-3.5 h-3.5" />
                              <span>{demoSupervisorBusy ? 'Signing In...' : 'Sign In as Demo Supervisor'}</span>
                            </button>
                          </div>
                        )}
                      </motion.div>
                    )}
                  </div>
                </div>
              </motion.div>
            ))}
          </AnimatePresence>

          {/* Loading Indicator */}
          <AnimatePresence>
            {loading && (
              <motion.div
                initial={{ opacity: 0, y: 10, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -6, scale: 0.96 }}
                transition={{ type: 'spring', stiffness: 360, damping: 28 }}
                className="flex justify-start"
              >
                <div className="flex gap-3.5">
                  <div className={`w-10 h-10 rounded-xl flex items-center justify-center border backdrop-blur-md ${
                    isDark ? 'bg-[#0F1629]/85 border-[#1E293B]' : 'bg-white/90 border-emerald-200/80 shadow-xs'
                  }`}>
                    <Bot className="w-5 h-5 text-accent-emerald animate-pulse" />
                  </div>
                  <div className={`p-4 rounded-2xl rounded-tl-none flex items-center gap-2 border backdrop-blur-md ${
                    isDark ? 'bg-[#0F1629]/75 border-[#1E293B]' : 'bg-white/85 border-emerald-200/80 shadow-xs'
                  }`}>
                    <motion.span animate={{ opacity: [0.3, 1, 0.3] }} transition={{ repeat: Infinity, duration: 1.2 }} className="w-1.5 h-1.5 bg-accent-emerald rounded-full" />
                    <motion.span animate={{ opacity: [0.3, 1, 0.3] }} transition={{ repeat: Infinity, duration: 1.2, delay: 0.2 }} className="w-1.5 h-1.5 bg-accent-emerald rounded-full" />
                    <motion.span animate={{ opacity: [0.3, 1, 0.3] }} transition={{ repeat: Infinity, duration: 1.2, delay: 0.4 }} className="w-1.5 h-1.5 bg-accent-emerald rounded-full" />
                    <span className={`ml-2 text-xs font-bold font-mono uppercase tracking-wider ${
                      isDark ? 'text-slate-300' : 'text-slate-700'
                    }`}>
                      Executing LangGraph Pipeline...
                    </span>
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Floating Stripe Command Composer */}
        <footer className="relative z-20 px-6 pb-5 pt-2 bg-transparent">
          <div
            className={`max-w-5xl mx-auto rounded-2xl border p-3 backdrop-blur-xl transition-colors stripe-ease ${
              isDark
                ? 'bg-[#0B1222]/70 border-slate-700/70 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.08),0_12px_32px_-8px_rgba(0,0,0,0.65)]'
                : 'bg-white/75 border-slate-300/80 stripe-elevation'
            }`}
          >
            {/* Scrollable Quick-Prompt Bar when conversation is active */}
            {messages.length > 0 && (
              <div className="mb-2.5">
                <div className="flex items-center gap-2 overflow-x-auto pb-1 scrollbar-none">
                  <div className={`flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider flex-shrink-0 mr-1 ${
                    isDark ? 'text-slate-400' : 'text-[#425466]'
                  }`}>
                    <Sparkles className="w-3 h-3 text-[#533AFD] dark:text-[#635BFF]" />
                    <span>Presets:</span>
                  </div>
                  {[
                    ...combinedPresetCards,
                    ...customPrompts.filter(
                      (cp) => !combinedPresetCards.some((p) => p.query === cp.query)
                    ),
                  ].map((item, idx) => (
                    <motion.button
                      key={item.id || idx}
                      type="button"
                      whileHover={{ scale: 1.02 }}
                      whileTap={{ scale: 0.98 }}
                      onClick={() => handlePresetClick(item.query)}
                      className={`flex-shrink-0 flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-xs font-medium transition-all ${
                        item.isCustom
                          ? isDark ? 'bg-[#635BFF]/15 border-[#635BFF]/35 text-slate-200' : 'bg-[#533AFD]/10 border-[#533AFD]/25 text-[#0A2540]'
                          : isDark ? 'bg-[#090D16] border-[#1E293B] text-slate-300 hover:text-white' : 'bg-[#F6F9FC] border-slate-200 text-[#0A2540] hover:border-[#533AFD]/40'
                      }`}
                      title={item.query}
                    >
                      {item.icon}
                      <span className={`text-[9px] font-mono px-1 rounded font-bold uppercase ${
                        isDark
                          ? (item.badgeStyleDark || 'bg-white/10 text-slate-300')
                          : (item.badgeStyleLight || 'bg-slate-100 text-[#0A2540]')
                      }`}>
                        {item.badge}
                      </span>
                      <span className="font-semibold text-[11px] whitespace-nowrap">
                        {item.title || item.label}:
                      </span>
                      <span className={`truncate max-w-[160px] font-normal ${
                        isDark ? 'text-slate-400' : 'text-[#425466]'
                      }`}>
                        {item.query}
                      </span>
                    </motion.button>
                  ))}
                </div>
              </div>
            )}

            {/* Inline Live Pipeline Strip */}
            <LivePipelineStrip
              activeStages={activeStages}
              intent={intent}
              loading={loading}
              retrievedChunks={retrievedChunks}
              theme={theme}
              onOpenArchitecture={() => setShowArchitectureModal(true)}
            />

            {/* Query Input Box */}
            <form onSubmit={handleSubmit} className="relative group">
              <div className="relative flex items-center">
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Query knowledge base, look up orders (#7721), or use voice..."
                  className={`w-full rounded-xl py-3.5 pl-4 pr-40 sm:pr-52 text-sm font-medium border transition-all focus:outline-none focus:ring-2 stripe-ease ${
                    isDark
                      ? 'bg-[#090D16] border-[#1E293B] text-slate-100 placeholder:text-slate-500 focus:border-[#635BFF] focus:ring-[#635BFF]/20'
                      : 'bg-[#F6F9FC] border-slate-200 text-[#0A2540] placeholder:text-slate-400 focus:bg-white focus:border-[#533AFD] focus:ring-[#533AFD]/20'
                  }`}
                />
                <div className="absolute right-2 flex items-center gap-2">
                  <div className={`hidden sm:flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[10px] font-mono ${
                    isDark ? 'bg-[#111827] border-[#1E293B] text-slate-400' : 'bg-white border-slate-200 text-[#425466]'
                  }`}>
                    <span className="w-1.5 h-1.5 bg-[#059669] rounded-full animate-pulse" /> SSE Ready
                  </div>
                  <VoiceInputButton
                    query={query}
                    onTranscript={setQuery}
                    disabled={loading}
                    theme={theme}
                  />
                  <motion.button
                    whileHover={{ scale: 1.04 }}
                    whileTap={{ scale: 0.96 }}
                    type="submit"
                    disabled={loading || !query.trim()}
                    aria-label="Send query"
                    className="w-10 h-10 bg-[#533AFD] hover:bg-[#432CE0] dark:bg-[#635BFF] dark:hover:bg-[#533AFD] rounded-xl flex items-center justify-center transition-all disabled:opacity-35 shadow-sm"
                  >
                    <Send className="w-4 h-4 text-white" />
                  </motion.button>
                </div>
              </div>
            </form>

            {/* Sub-footer compliance chips */}
            <div className="mt-2.5 flex flex-wrap justify-between items-center gap-3 px-1 text-[9px] font-bold uppercase tracking-widest">
              <div className="flex flex-wrap items-center gap-4">
                <span className={`flex items-center gap-1.5 ${isDark ? 'text-slate-500' : 'text-[#425466]'}`}>
                  <Layers className="w-3 h-3 text-[#533AFD] dark:text-[#635BFF]" /> LangGraph v2.0
                </span>
                <span className={`flex items-center gap-1.5 ${isDark ? 'text-slate-500' : 'text-[#425466]'}`}>
                  <Activity className="w-3 h-3 text-[#059669]" /> Langfuse Traced
                </span>
                <span className={`flex items-center gap-1.5 ${isDark ? 'text-slate-500' : 'text-[#425466]'}`}>
                  <Shield className="w-3 h-3 text-[#059669]" /> Multi-Tenant Guardrails
                </span>
              </div>
              <span className={`font-mono ${isDark ? 'text-slate-500' : 'text-[#425466]'}`}>
                {activeOrg?.slug || 'nexus'}
              </span>
            </div>
          </div>
        </footer>
      </main>
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <NexusControlPlane />
    </AuthProvider>
  );
}
