import React, { useEffect, useRef, useState } from 'react';
import { Mic, MicOff, PhoneOff, Radio, X } from 'lucide-react';

interface VoiceLiveModalProps {
  open: boolean;
  onClose: () => void;
}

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

export const VoiceLiveModal: React.FC<VoiceLiveModalProps> = ({ open, onClose }) => {
  const [status, setStatus] = useState<'idle' | 'connecting' | 'live' | 'error'>('idle');
  const [muted, setMuted] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [transcripts, setTranscripts] = useState<Array<{ who: 'You' | 'ASTRA'; text: string }>>([]);

  const mutedRef = useRef(false);
  mutedRef.current = muted;

  const wsRef = useRef<WebSocket | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const inputCtxRef = useRef<AudioContext | null>(null);
  const outputCtxRef = useRef<AudioContext | null>(null);
  const nextStartTimeRef = useRef<number>(0);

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
    if (!open) {
      cleanup();
      setStatus('idle');
      return;
    }

    let cancelled = false;

    const startSession = async () => {
      setStatus('connecting');
      setErrorMsg('');
      setTranscripts([]);

      try {
        const media = await navigator.mediaDevices.getUserMedia({ audio: true });
        if (cancelled) {
          media.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = media;

        const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const ws = new WebSocket(`${protocol}//${window.location.host}/api/live`);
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
            setTranscripts((prev) => [...prev.slice(-14), { who: 'You', text: msg.inputTranscript! }]);
          }
          if (msg.outputTranscript) {
            setTranscripts((prev) => [
              ...prev.slice(-14),
              { who: 'ASTRA', text: msg.outputTranscript! },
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
          if (!cancelled) {
            setStatus('error');
            setErrorMsg('Live voice WebSocket connection failed.');
          }
        };
      } catch (err) {
        setStatus('error');
        setErrorMsg(
          err instanceof Error
            ? err.message
            : 'Microphone permission is required for real-time voice conversation.',
        );
      }
    };

    startSession();
    return () => {
      cancelled = true;
      cleanup();
    };
  }, [open]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-label="ASTRA Real-Time Voice Conversation"
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
    >
      <div className="w-full max-w-md bg-[#161616] border border-white/10 rounded-3xl p-6 space-y-6 shadow-2xl">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <Radio className="w-5 h-5 text-blue-400" />
            <div>
              <h2 className="text-base font-semibold text-white">ASTRA Voice Live</h2>
              <p className="text-xs text-neutral-400">Powered by Gemini 3.8 Live Audio</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Voice Live"
            className="p-2 rounded-full hover:bg-white/10 text-neutral-400 hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex flex-col items-center py-6 space-y-4">
          <div
            className={`w-24 h-24 rounded-full flex items-center justify-center border transition-transform duration-300 ${
              status === 'live'
                ? 'bg-blue-600/20 border-blue-500/60 scale-105'
                : status === 'error'
                ? 'bg-red-500/15 border-red-500/40'
                : 'bg-white/5 border-white/15'
            }`}
          >
            <Mic className={`w-9 h-9 ${status === 'live' ? 'text-blue-400' : 'text-neutral-300'}`} />
          </div>
          <div className="text-sm font-medium text-neutral-200">
            {status === 'connecting' && 'Connecting to Gemini Live session...'}
            {status === 'live' && (muted ? 'Microphone Muted' : 'Listening — Speak naturally')}
            {status === 'error' && 'Session Unavailable'}
          </div>
          {errorMsg && (
            <p className="text-xs text-red-400 text-center max-w-xs leading-relaxed">{errorMsg}</p>
          )}
        </div>

        {transcripts.length > 0 && (
          <div className="max-h-36 overflow-y-auto rounded-xl bg-[#0d0d0d] border border-white/10 p-3 space-y-1.5 text-xs">
            {transcripts.map((t, i) => (
              <div key={i} className="text-neutral-300">
                <span className="font-semibold text-white">{t.who}: </span>
                <span>{t.text}</span>
              </div>
            ))}
          </div>
        )}

        <div className="flex items-center justify-center gap-4">
          <button
            type="button"
            onClick={() => setMuted((m) => !m)}
            aria-label={muted ? 'Unmute Microphone' : 'Mute Microphone'}
            className={`px-4 py-2.5 rounded-full text-xs font-medium inline-flex items-center gap-2 transition-colors ${
              muted
                ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                : 'bg-white/10 text-white hover:bg-white/15'
            }`}
          >
            {muted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
            <span>{muted ? 'Unmute' : 'Mute'}</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2.5 rounded-full bg-red-600 hover:bg-red-500 text-white text-xs font-medium inline-flex items-center gap-2 transition-colors"
          >
            <PhoneOff className="w-4 h-4" />
            <span>End Voice</span>
          </button>
        </div>
      </div>
    </div>
  );
};
