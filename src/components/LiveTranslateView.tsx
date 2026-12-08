import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Languages, Mic, MicOff, PhoneOff, Radio, Trash2, Volume2 } from 'lucide-react';
import { LIVE_TRANSLATION_LANGUAGES } from '../lib/ai/multimodalUtils';

function pcmFloat32ToBase64(float32: Float32Array): string {
  const int16 = new Int16Array(float32.length);
  for (let i = 0; i < float32.length; i++) {
    const s = Math.max(-1, Math.min(1, float32[i]));
    int16[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  const bytes = new Uint8Array(int16.buffer);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToFloat32(base64: string): Float32Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const int16 = new Int16Array(bytes.buffer);
  const float32 = new Float32Array(int16.length);
  for (let i = 0; i < int16.length; i++) {
    float32[i] = int16[i] / 32768;
  }
  return float32;
}

interface TranslationTurn {
  id: string;
  direction: 'input' | 'translated';
  text: string;
  timestamp: number;
}

export const LiveTranslateView: React.FC = () => {
  const [targetLang, setTargetLang] = useState('es');
  const [langFilter, setLangFilter] = useState('');
  const [status, setStatus] = useState<'idle' | 'connecting' | 'live' | 'error'>('idle');
  const [muted, setMuted] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [turns, setTurns] = useState<TranslationTurn[]>([]);

  const mutedRef = useRef(false);
  mutedRef.current = muted;

  const wsRef = useRef<WebSocket | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const inputCtxRef = useRef<AudioContext | null>(null);
  const outputCtxRef = useRef<AudioContext | null>(null);
  const nextStartTimeRef = useRef<number>(0);

  const filteredLanguages = useMemo(() => {
    const q = langFilter.trim().toLowerCase();
    if (!q) return LIVE_TRANSLATION_LANGUAGES;
    return LIVE_TRANSLATION_LANGUAGES.filter(
      (l) => l.name.toLowerCase().includes(q) || l.code.toLowerCase().includes(q),
    );
  }, [langFilter]);

  const activeLanguageName =
    LIVE_TRANSLATION_LANGUAGES.find((l) => l.code === targetLang)?.name ?? targetLang;

  const cleanup = () => {
    try {
      wsRef.current?.close();
    } catch {
      // ignore
    }
    wsRef.current = null;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    inputCtxRef.current?.close().catch(() => undefined);
    inputCtxRef.current = null;
    outputCtxRef.current?.close().catch(() => undefined);
    outputCtxRef.current = null;
    nextStartTimeRef.current = 0;
  };

  useEffect(() => {
    return () => cleanup();
  }, []);

  const startTranslation = async () => {
    cleanup();
    setStatus('connecting');
    setErrorMsg('');

    try {
      const media = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = media;

      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(
        `${protocol}//${window.location.host}/api/live-translate?targetLang=${encodeURIComponent(targetLang)}`,
      );
      wsRef.current = ws;

      const inputCtx = new AudioContext({ sampleRate: 16000 });
      const outputCtx = new AudioContext({ sampleRate: 24000 });
      inputCtxRef.current = inputCtx;
      outputCtxRef.current = outputCtx;

      ws.onopen = () => {
        const source = inputCtx.createMediaStreamSource(media);
        const processor = inputCtx.createScriptProcessor(4096, 1, 1);
        source.connect(processor);
        processor.connect(inputCtx.destination);
        processor.onaudioprocess = (ev) => {
          if (mutedRef.current || ws.readyState !== WebSocket.OPEN) return;
          const b64 = pcmFloat32ToBase64(ev.inputBuffer.getChannelData(0));
          ws.send(JSON.stringify({ audio: b64 }));
        };
      };

      ws.onmessage = (event) => {
        const msg = JSON.parse(event.data) as {
          connected?: boolean;
          audio?: string;
          inputTranscript?: string;
          outputTranscript?: string;
          interrupted?: boolean;
          error?: string;
        };

        if (msg.connected) setStatus('live');
        if (msg.error) {
          setStatus('error');
          setErrorMsg(msg.error);
        }
        if (msg.inputTranscript) {
          setTurns((prev) => [
            ...prev.slice(-40),
            {
              id: `in_${Date.now()}_${Math.random()}`,
              direction: 'input',
              text: msg.inputTranscript!,
              timestamp: Date.now(),
            },
          ]);
        }
        if (msg.outputTranscript) {
          setTurns((prev) => [
            ...prev.slice(-40),
            {
              id: `out_${Date.now()}_${Math.random()}`,
              direction: 'translated',
              text: msg.outputTranscript!,
              timestamp: Date.now(),
            },
          ]);
        }
        if (msg.interrupted) {
          nextStartTimeRef.current = outputCtx.currentTime;
        }
        if (msg.audio) {
          const floatData = base64ToFloat32(msg.audio);
          const buffer = outputCtx.createBuffer(1, floatData.length, 24000);
          buffer.copyToChannel(new Float32Array(floatData), 0);
          const src = outputCtx.createBufferSource();
          src.buffer = buffer;
          src.connect(outputCtx.destination);
          const startAt = Math.max(outputCtx.currentTime, nextStartTimeRef.current);
          src.start(startAt);
          nextStartTimeRef.current = startAt + buffer.duration;
        }
      };

      ws.onerror = () => {
        setStatus('error');
        setErrorMsg('Live translation WebSocket connection failed.');
      };

      ws.onclose = () => {
        setStatus((prev) => (prev === 'live' || prev === 'connecting' ? 'idle' : prev));
      };
    } catch (err) {
      cleanup();
      setStatus('error');
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Microphone permission is required for real-time speech translation.',
      );
    }
  };

  const stopTranslation = () => {
    cleanup();
    setStatus('idle');
    setMuted(false);
  };

  const inputTurns = turns.filter((t) => t.direction === 'input');
  const outputTurns = turns.filter((t) => t.direction === 'translated');

  return (
    <div className="flex-1 overflow-y-auto bg-[#090909] p-6 sm:p-8">
      <div className="max-w-5xl mx-auto space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold text-white flex items-center gap-2.5">
              <Languages className="w-6 h-6 text-blue-400" />
              <span>Live Speech Translation</span>
            </h1>
            <p className="text-sm text-neutral-400 mt-1">
              Real-time speech-to-speech interpretation across {LIVE_TRANSLATION_LANGUAGES.length}+ languages powered by Gemini 3.5 Live Translate.
            </p>
          </div>
          <div className="text-xs font-mono text-neutral-400 bg-[#141414] border border-white/10 rounded-xl px-3 py-1.5 self-start sm:self-auto">
            16kHz PCM In → 24kHz Speech Out
          </div>
        </div>

        {/* Language & Session Control Card */}
        <div className="bg-[#131313] border border-white/10 rounded-2xl p-5 space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label htmlFor="lang-filter" className="block text-xs text-neutral-400 mb-1.5">
                Filter 75+ Languages
              </label>
              <input
                id="lang-filter"
                type="text"
                value={langFilter}
                onChange={(e) => setLangFilter(e.target.value)}
                placeholder="Type language name or code (e.g. Indonesian, Japanese, fr)..."
                className="w-full bg-[#0b0b0b] border border-white/10 rounded-xl px-3.5 py-2 text-sm text-white placeholder-neutral-500"
              />
            </div>

            <div>
              <label htmlFor="target-lang" className="block text-xs text-neutral-400 mb-1.5">
                Target Output Language
              </label>
              <select
                id="target-lang"
                value={targetLang}
                disabled={status === 'live' || status === 'connecting'}
                onChange={(e) => setTargetLang(e.target.value)}
                className="w-full bg-[#0b0b0b] border border-white/10 rounded-xl px-3.5 py-2 text-sm text-white disabled:opacity-60"
              >
                {filteredLanguages.map((lang) => (
                  <option key={lang.code} value={lang.code}>
                    {lang.name} ({lang.code})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-white/[0.06]">
            <div className="flex items-center gap-2.5 text-xs">
              <Radio
                className={`w-4 h-4 ${
                  status === 'live'
                    ? 'text-emerald-400 animate-pulse'
                    : status === 'connecting'
                    ? 'text-blue-400 animate-spin'
                    : status === 'error'
                    ? 'text-red-400'
                    : 'text-neutral-500'
                }`}
              />
              <span className="text-neutral-200 font-medium">
                {status === 'idle' && `Ready · Target: ${activeLanguageName}`}
                {status === 'connecting' && `Opening live interpreter channel (${activeLanguageName})...`}
                {status === 'live' &&
                  (muted
                    ? `Connected (${activeLanguageName}) · Microphone Muted`
                    : `Live Translating → ${activeLanguageName}`)}
                {status === 'error' && 'Session Interrupted'}
              </span>
            </div>

            <div className="flex items-center gap-2">
              {status === 'live' && (
                <button
                  type="button"
                  onClick={() => setMuted((m) => !m)}
                  className={`px-4 py-2 rounded-xl text-xs font-medium inline-flex items-center gap-2 transition-colors ${
                    muted
                      ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                      : 'bg-white/10 text-white hover:bg-white/15'
                  }`}
                >
                  {muted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                  <span>{muted ? 'Unmute Mic' : 'Mute Mic'}</span>
                </button>
              )}

              {turns.length > 0 && (
                <button
                  type="button"
                  onClick={() => setTurns([])}
                  className="px-3 py-2 rounded-xl bg-white/5 hover:bg-white/10 text-xs text-neutral-300 inline-flex items-center gap-1.5"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Clear Log</span>
                </button>
              )}

              {status === 'live' || status === 'connecting' ? (
                <button
                  type="button"
                  onClick={stopTranslation}
                  className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-500 text-xs font-medium text-white inline-flex items-center gap-2"
                >
                  <PhoneOff className="w-4 h-4" />
                  <span>Stop Translation</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={startTranslation}
                  className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-xs font-medium text-white inline-flex items-center gap-2"
                >
                  <Mic className="w-4 h-4" />
                  <span>Start Live Translation</span>
                </button>
              )}
            </div>
          </div>

          {errorMsg && (
            <div className="rounded-xl bg-red-500/10 border border-red-500/30 px-4 py-3 text-xs text-red-300">
              {errorMsg}
            </div>
          )}
        </div>

        {/* Dual Transcript Feed */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="bg-[#131313] border border-white/10 rounded-2xl p-5 flex flex-col min-h-[280px]">
            <div className="flex items-center justify-between pb-3 border-b border-white/[0.06]">
              <span className="text-xs font-semibold uppercase tracking-wider text-neutral-400">
                Spoken Input (Auto-Detected)
              </span>
              <Mic className="w-4 h-4 text-neutral-500" />
            </div>
            <div className="flex-1 overflow-y-auto pt-3 space-y-2.5 text-sm">
              {inputTurns.length === 0 ? (
                <p className="text-xs text-neutral-500 py-8 text-center">
                  Start Live Translation and speak naturally. Your speech transcript appears here in real time.
                </p>
              ) : (
                inputTurns.map((t) => (
                  <div
                    key={t.id}
                    className="rounded-xl bg-[#0c0c0c] border border-white/[0.06] px-3.5 py-2.5 text-neutral-200"
                  >
                    {t.text}
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="bg-[#131313] border border-white/10 rounded-2xl p-5 flex flex-col min-h-[280px]">
            <div className="flex items-center justify-between pb-3 border-b border-white/[0.06]">
              <span className="text-xs font-semibold uppercase tracking-wider text-blue-300">
                Translated Output ({activeLanguageName})
              </span>
              <Volume2 className="w-4 h-4 text-blue-400" />
            </div>
            <div className="flex-1 overflow-y-auto pt-3 space-y-2.5 text-sm">
              {outputTurns.length === 0 ? (
                <p className="text-xs text-neutral-500 py-8 text-center">
                  Translated audio plays automatically at 24kHz PCM while live captions stream here.
                </p>
              ) : (
                outputTurns.map((t) => (
                  <div
                    key={t.id}
                    className="rounded-xl bg-blue-950/25 border border-blue-500/20 px-3.5 py-2.5 text-neutral-100"
                  >
                    {t.text}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
