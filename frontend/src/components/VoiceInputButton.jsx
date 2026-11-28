import React, { useCallback, useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Mic, MicOff, Square, Loader2, AlertCircle } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

const API_BASE_URL = (import.meta.env.VITE_API_URL || 'http://localhost:8000')
  .trim()
  .replace(/\/+$/, '');

const IDLE_BARS = [0.22, 0.22, 0.22, 0.22, 0.22];

function getSpeechRecognitionCtor() {
  if (typeof window === 'undefined') return null;
  return window.SpeechRecognition || window.webkitSpeechRecognition || null;
}

function chooseRecorderMimeType() {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return { mimeType: '', ext: 'webm' };
  }
  const candidates = [
    { mimeType: 'audio/webm;codecs=opus', ext: 'webm' },
    { mimeType: 'audio/webm', ext: 'webm' },
    { mimeType: 'audio/ogg;codecs=opus', ext: 'ogg' },
    { mimeType: 'audio/mp4', ext: 'm4a' },
  ];
  for (const item of candidates) {
    if (MediaRecorder.isTypeSupported(item.mimeType)) {
      return item;
    }
  }
  return { mimeType: '', ext: 'webm' };
}

export default function VoiceInputButton({
  query = '',
  onTranscript,
  disabled = false,
  theme = 'dark',
}) {
  const { activeOrg, accessToken, authFetch } = useAuth();
  const [isListening, setIsListening] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [barLevels, setBarLevels] = useState(IDLE_BARS);
  const [errorMsg, setErrorMsg] = useState('');

  const isDark = theme === 'dark';
  const recognitionRef = useRef(null);
  const mediaRecorderRef = useRef(null);
  const mediaStreamRef = useRef(null);
  const audioCtxRef = useRef(null);
  const rafRef = useRef(null);
  const chunksRef = useRef([]);
  const baseQueryRef = useRef('');
  const errorTimerRef = useRef(null);
  const isMountedRef = useRef(true);

  const showErrorNotice = useCallback((msg) => {
    setErrorMsg(msg);
    if (errorTimerRef.current) {
      clearTimeout(errorTimerRef.current);
    }
    errorTimerRef.current = setTimeout(() => {
      if (isMountedRef.current) {
        setErrorMsg('');
      }
    }, 5000);
  }, []);

  const stopAudioMeterAndStream = useCallback(() => {
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (audioCtxRef.current) {
      try {
        audioCtxRef.current.close();
      } catch {
        // Ignore close errors
      }
      audioCtxRef.current = null;
    }
    if (mediaStreamRef.current) {
      try {
        mediaStreamRef.current.getTracks().forEach((track) => track.stop());
      } catch {
        // Ignore track stop errors
      }
      mediaStreamRef.current = null;
    }
    setBarLevels(IDLE_BARS);
  }, []);

  const stopAllCapture = useCallback(() => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.onend = null;
        recognitionRef.current.stop();
      } catch {
        // Ignore stop errors
      }
      recognitionRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.stop();
      } catch {
        // Ignore stop errors
      }
    }
    stopAudioMeterAndStream();
    setIsListening(false);
  }, [stopAudioMeterAndStream]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (errorTimerRef.current) {
        clearTimeout(errorTimerRef.current);
      }
      stopAllCapture();
    };
  }, [stopAllCapture]);

  const startVisualizer = useCallback((stream) => {
    if (typeof window === 'undefined' || !stream) return;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;

    try {
      const ctx = new AudioCtx();
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 64;
      analyser.smoothingTimeConstant = 0.72;
      source.connect(analyser);

      audioCtxRef.current = ctx;
      const freqBins = new Uint8Array(analyser.frequencyBinCount);

      const tick = () => {
        if (!isMountedRef.current || !audioCtxRef.current) return;
        analyser.getByteFrequencyData(freqBins);

        const nextBars = [0, 1, 2, 3, 4].map((barIdx) => {
          const sliceStart = barIdx * 3;
          const slice = freqBins.slice(sliceStart, sliceStart + 3);
          const avg = slice.length
            ? slice.reduce((acc, v) => acc + v, 0) / slice.length
            : 0;
          return Math.min(1, Math.max(0.18, avg / 180));
        });
        setBarLevels(nextBars);
        rafRef.current = requestAnimationFrame(tick);
      };

      rafRef.current = requestAnimationFrame(tick);
    } catch {
      // Fallback gracefully if Web Audio API initialization fails
    }
  }, []);

  const appendSpokenText = useCallback(
    (spoken) => {
      const cleaned = (spoken || '').trim();
      if (!cleaned) return;
      const prefix = (baseQueryRef.current || '').trimEnd();
      const combined = prefix ? `${prefix} ${cleaned}` : cleaned;
      onTranscript?.(combined);
    },
    [onTranscript]
  );

  const uploadAudioToWhisper = useCallback(
    async (blob, ext = 'webm', mimeType = 'audio/webm') => {
      if (!blob || blob.size === 0) {
        showErrorNotice('No audio was captured. Please try speaking again.');
        return;
      }

      setIsTranscribing(true);
      try {
        const formData = new FormData();
        formData.append('file', blob, `voice_query.${ext}`);

        const headers = {};
        if (activeOrg?.slug) {
          headers['X-Org-Slug'] = activeOrg.slug;
        }
        if (accessToken) {
          headers['Authorization'] = `Bearer ${accessToken}`;
        }

        const resp = await authFetch(`${API_BASE_URL}/api/voice/transcribe`, {
          method: 'POST',
          headers,
          body: formData,
        });

        let data = null;
        try {
          data = await resp.json();
        } catch {
          data = null;
        }

        if (!resp.ok) {
          throw new Error(data?.detail || `Transcription failed (HTTP ${resp.status})`);
        }

        if (data?.text) {
          appendSpokenText(data.text);
        } else {
          showErrorNotice('No speech detected in audio recording.');
        }
      } catch (err) {
        showErrorNotice(err?.message || 'Unable to transcribe audio recording.');
      } finally {
        if (isMountedRef.current) {
          setIsTranscribing(false);
        }
      }
    },
    [accessToken, activeOrg?.slug, appendSpokenText, authFetch, showErrorNotice]
  );

  const handleToggleVoice = async () => {
    if (disabled || isTranscribing) return;

    // Stop active session
    if (isListening) {
      if (recognitionRef.current) {
        try {
          recognitionRef.current.stop();
        } catch {
          // Ignore
        }
        recognitionRef.current = null;
        stopAudioMeterAndStream();
        setIsListening(false);
        return;
      }
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        try {
          mediaRecorderRef.current.stop();
        } catch {
          stopAudioMeterAndStream();
        }
        setIsListening(false);
        return;
      }
      stopAllCapture();
      return;
    }

    setErrorMsg('');
    baseQueryRef.current = query;

    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      showErrorNotice('Microphone access is not supported in this browser environment.');
      return;
    }

    let stream = null;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;
      startVisualizer(stream);
    } catch (err) {
      const denied =
        err?.name === 'NotAllowedError' ||
        err?.name === 'PermissionDeniedError' ||
        err?.name === 'SecurityError';
      showErrorNotice(
        denied
          ? 'Microphone permission denied. Allow mic access in browser settings to use voice input.'
          : 'Could not access microphone device. Check audio hardware permissions.'
      );
      return;
    }

    const SpeechRecognitionCtor = getSpeechRecognitionCtor();

    // Primary Path: Real-time Browser Web SpeechRecognition + Live 5-Bar Audio Visualizer
    if (SpeechRecognitionCtor) {
      try {
        const recognition = new SpeechRecognitionCtor();
        recognition.continuous = true;
        recognition.interimResults = true;
        recognition.lang = 'en-US';

        let finalTranscript = '';

        recognition.onresult = (event) => {
          let interim = '';
          for (let i = event.resultIndex; i < event.results.length; i += 1) {
            const result = event.results[i];
            const piece = result?.[0]?.transcript || '';
            if (result.isFinal) {
              finalTranscript += piece;
            } else {
              interim += piece;
            }
          }
          const combinedSpeech = `${finalTranscript}${interim}`.trim();
          const prefix = (baseQueryRef.current || '').trimEnd();
          onTranscript?.(prefix ? `${prefix} ${combinedSpeech}` : combinedSpeech);
        };

        recognition.onerror = (event) => {
          const code = event?.error || 'unknown';
          if (code === 'not-allowed' || code === 'service-not-allowed') {
            showErrorNotice('Microphone speech permission was denied by the browser.');
          } else if (code !== 'aborted' && code !== 'no-speech') {
            showErrorNotice(`Speech recognition error (${code}).`);
          }
          stopAllCapture();
        };

        recognition.onend = () => {
          recognitionRef.current = null;
          stopAudioMeterAndStream();
          if (isMountedRef.current) {
            setIsListening(false);
          }
        };

        recognitionRef.current = recognition;
        recognition.start();
        setIsListening(true);
        return;
      } catch {
        recognitionRef.current = null;
        // Fall through cleanly to MediaRecorder + Groq Whisper backend
      }
    }

    // Fallback Path: Record audio via MediaRecorder & POST to /api/voice/transcribe
    if (typeof MediaRecorder === 'undefined') {
      stopAudioMeterAndStream();
      showErrorNotice('Voice recording is not supported in this browser.');
      return;
    }

    try {
      const { mimeType, ext } = chooseRecorderMimeType();
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      chunksRef.current = [];

      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          chunksRef.current.push(event.data);
        }
      };

      recorder.onstop = async () => {
        const recordedChunks = chunksRef.current;
        chunksRef.current = [];
        stopAudioMeterAndStream();
        mediaRecorderRef.current = null;
        const blobType = recorder.mimeType || mimeType || `audio/${ext}`;
        const audioBlob = new Blob(recordedChunks, { type: blobType });
        await uploadAudioToWhisper(audioBlob, ext, blobType);
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsListening(true);
    } catch {
      stopAudioMeterAndStream();
      showErrorNotice('Unable to start audio recorder fallback.');
    }
  };

  return (
    <div className="relative flex items-center gap-1.5">
      {/* Live 5-Bar Audio Level Visualizer when active */}
      <AnimatePresence>
        {isListening && (
          <motion.div
            initial={{ opacity: 0, scale: 0.9, x: 4 }}
            animate={{ opacity: 1, scale: 1, x: 0 }}
            exit={{ opacity: 0, scale: 0.9, x: 4 }}
            aria-label="Live microphone audio level"
            className={`flex items-center gap-0.5 px-2 py-1.5 rounded-lg border h-8 ${
              isDark
                ? 'bg-rose-500/15 border-rose-500/35'
                : 'bg-rose-50 border-rose-300'
            }`}
          >
            {barLevels.map((lvl, idx) => (
              <span
                key={idx}
                className="w-0.5 rounded-full bg-rose-500 transition-[height] duration-75"
                style={{ height: `${Math.round(lvl * 16)}px` }}
              />
            ))}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Microphone Trigger Button */}
      <motion.button
        whileHover={{ scale: 1.05 }}
        whileTap={{ scale: 0.95 }}
        type="button"
        onClick={handleToggleVoice}
        disabled={disabled || isTranscribing}
        title={
          isTranscribing
            ? 'Transcribing voice via Groq Whisper...'
            : isListening
            ? 'Stop Voice Input'
            : getSpeechRecognitionCtor()
            ? 'Start Voice Input (Web Speech + Visualizer)'
            : 'Record Voice Query (Groq Whisper)'
        }
        aria-label={isListening ? 'Stop Voice Input' : 'Start Voice Input'}
        className={`w-10 h-10 rounded-xl border flex items-center justify-center transition-all disabled:opacity-40 ${
          isListening
            ? 'bg-rose-500/20 border-rose-500/50 text-rose-400 shadow-sm shadow-rose-500/20'
            : isTranscribing
            ? isDark
              ? 'bg-amber-500/15 border-amber-500/35 text-amber-400'
              : 'bg-amber-50 border-amber-300 text-amber-700'
            : errorMsg
            ? isDark
              ? 'bg-rose-500/15 border-rose-500/40 text-rose-400'
              : 'bg-rose-50 border-rose-300 text-rose-700'
            : isDark
            ? 'bg-white/5 hover:bg-white/10 border-white/10 text-slate-300 hover:text-accent-emerald'
            : 'bg-emerald-50/70 hover:bg-emerald-100 border-emerald-200 text-slate-700 hover:text-emerald-700'
        }`}
      >
        {isTranscribing ? (
          <Loader2 className="w-4 h-4 animate-spin" />
        ) : isListening ? (
          <Square className="w-3.5 h-3.5 fill-current" />
        ) : errorMsg ? (
          <MicOff className="w-4 h-4" />
        ) : (
          <Mic className="w-4 h-4" />
        )}
      </motion.button>

      {/* Inline Mic Permission / Transcription Error Tooltip */}
      <AnimatePresence>
        {errorMsg && (
          <motion.div
            initial={{ opacity: 0, y: 6, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 4, scale: 0.96 }}
            role="alert"
            className={`absolute bottom-12 right-0 z-50 w-64 p-2.5 rounded-xl border shadow-xl text-[11px] font-medium flex items-start gap-2 backdrop-blur-md ${
              isDark
                ? 'bg-slate-900/95 border-rose-500/40 text-rose-200 shadow-black/60'
                : 'bg-white/95 border-rose-300 text-rose-800 shadow-slate-900/10'
            }`}
          >
            <AlertCircle className="w-3.5 h-3.5 text-rose-500 flex-shrink-0 mt-0.5" />
            <span className="leading-snug flex-1">{errorMsg}</span>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
