import React, { useState } from 'react';
import { Image as ImageIcon, Music, Video, Sparkles, Upload, Download, Cpu } from 'lucide-react';
import type { LibraryAsset } from '../lib/types';
import {
  generateWebGPUImage,
  generateWebGPULyricsAndAudio,
  generateWebGPUVideo,
} from '../lib/gpu/multimodalSynth';

interface ImagesStudioViewProps {
  sessionId: string;
  onAddAsset: (asset: LibraryAsset) => void;
}

export const ImagesStudioView: React.FC<ImagesStudioViewProps> = ({
  sessionId,
  onAddAsset,
}) => {
  const [engine, setEngine] = useState<'webgpu_free' | 'cloud_gemini'>('webgpu_free');
  const [tab, setTab] = useState<'image' | 'music' | 'video'>('image');
  const [prompt, setPrompt] = useState('');
  const [imageModel, setImageModel] = useState('gemini-nano-banana-2.1');
  const [aspectRatio, setAspectRatio] = useState('16:9');
  const [imageSize, setImageSize] = useState('1K');
  const [musicModel, setMusicModel] = useState('lyria-3-clip-preview');
  const [videoRatio, setVideoRatio] = useState<'16:9' | '9:16'>('16:9');

  const [sourceDataUrl, setSourceDataUrl] = useState<string | undefined>();
  const [sourceBase64, setSourceBase64] = useState<string | undefined>();
  const [sourceMime, setSourceMime] = useState<string | undefined>();
  const [sourceName, setSourceName] = useState<string | undefined>();

  const [loading, setLoading] = useState(false);
  const [progressNote, setProgressNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [resultUrl, setResultUrl] = useState<string | null>(null);
  const [resultText, setResultText] = useState<string | null>(null);

  const handleUploadSource = (file: File | undefined) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      setSourceDataUrl(dataUrl);
      setSourceBase64(dataUrl.split(',')[1]);
      setSourceMime(file.type || 'image/png');
      setSourceName(file.name);
    };
    reader.readAsDataURL(file);
  };

  const handleGenerate = async () => {
    if (!prompt.trim()) return;
    setLoading(true);
    setError(null);
    setProgressNote(null);
    setResultUrl(null);
    setResultText(null);

    try {
      if (engine === 'webgpu_free') {
        if (tab === 'image') {
          const res = await generateWebGPUImage({
            prompt,
            aspectRatio,
            sourceImageDataUrl: sourceDataUrl,
            onProgress: (p) => setProgressNote(`${p.progress}% · ${p.status}`),
          });
          setResultUrl(res.imageDataUrl);
          setResultText(`${res.summary} (${res.latencyMs}ms)`);
          onAddAsset({
            id: `wgpu_img_${Date.now()}`,
            name: `${prompt.slice(0, 32)}.png`,
            kind: 'image',
            mimeType: 'image/png',
            size: res.imageDataUrl.length,
            createdAt: Date.now(),
            previewUrl: res.imageDataUrl,
            source: 'generated',
          });
        } else if (tab === 'music') {
          const res = await generateWebGPULyricsAndAudio({
            prompt,
            modelId: 'SmolLM2-360M-Instruct-q4f16_1-MLC',
            onProgress: (p) => setProgressNote(`${p.progress}% · ${p.status}`),
          });
          setResultUrl(res.audioDataUrl);
          setResultText(res.lyrics);
          onAddAsset({
            id: `wgpu_mus_${Date.now()}`,
            name: `${res.title.slice(0, 32)}.wav`,
            kind: 'audio',
            mimeType: 'audio/wav',
            size: res.audioDataUrl.length,
            createdAt: Date.now(),
            previewUrl: res.audioDataUrl,
            textSnippet: res.lyrics.slice(0, 220),
            source: 'generated',
          });
        } else {
          const res = await generateWebGPUVideo({
            prompt,
            aspectRatio: videoRatio,
            sourceImageDataUrl: sourceDataUrl,
            onProgress: (p) => setProgressNote(`${p.progress}% · ${p.status}`),
          });
          setResultUrl(res.videoDataUrl);
          setResultText(`${res.summary} (${res.latencyMs}ms)`);
          onAddAsset({
            id: `wgpu_vid_${Date.now()}`,
            name: `${prompt.slice(0, 32)}.webm`,
            kind: 'video',
            mimeType: res.mimeType,
            size: res.videoDataUrl.length,
            createdAt: Date.now(),
            previewUrl: res.videoDataUrl,
            source: 'generated',
          });
        }
        return;
      }

      // Cloud Gemini Media API
      if (tab === 'image') {
        const res = await fetch('/api/media/image', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-astra-session': sessionId },
          body: JSON.stringify({
            prompt,
            model: imageModel,
            aspectRatio,
            imageSize,
            sourceImageBase64: sourceBase64,
            sourceMimeType: sourceMime,
          }),
        });
        const json = (await res.json()) as { imageUrl?: string; text?: string; error?: string };
        if (!res.ok || !json.imageUrl) {
          setError(json.error || 'Image generation failed.');
          return;
        }
        setResultUrl(json.imageUrl);
        setResultText(json.text || null);
        onAddAsset({
          id: `img_${Date.now()}`,
          name: `${prompt.slice(0, 32)}.png`,
          kind: 'image',
          mimeType: 'image/png',
          size: json.imageUrl.length,
          createdAt: Date.now(),
          previewUrl: json.imageUrl,
          source: 'generated',
        });
      } else if (tab === 'music') {
        const res = await fetch('/api/media/music', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-astra-session': sessionId },
          body: JSON.stringify({ prompt, model: musicModel }),
        });
        const json = (await res.json()) as { audioDataUrl?: string; lyrics?: string; error?: string };
        if (!res.ok || !json.audioDataUrl) {
          setError(json.error || 'Music generation failed.');
          return;
        }
        setResultUrl(json.audioDataUrl);
        setResultText(json.lyrics || null);
        onAddAsset({
          id: `mus_${Date.now()}`,
          name: `${prompt.slice(0, 32)}.mp3`,
          kind: 'audio',
          mimeType: 'audio/mpeg',
          size: json.audioDataUrl.length,
          createdAt: Date.now(),
          previewUrl: json.audioDataUrl,
          source: 'generated',
        });
      } else {
        const res = await fetch('/api/media/video', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-astra-session': sessionId },
          body: JSON.stringify({
            prompt,
            aspectRatio: videoRatio,
            sourceImageBase64: sourceBase64,
            sourceMimeType: sourceMime,
          }),
        });
        const json = (await res.json()) as { videoDataUrl?: string; error?: string };
        if (!res.ok || !json.videoDataUrl) {
          setError(json.error || 'Video generation failed.');
          return;
        }
        setResultUrl(json.videoDataUrl);
        onAddAsset({
          id: `vid_${Date.now()}`,
          name: `${prompt.slice(0, 32)}.mp4`,
          kind: 'video',
          mimeType: 'video/mp4',
          size: json.videoDataUrl.length,
          createdAt: Date.now(),
          previewUrl: json.videoDataUrl,
          source: 'generated',
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Request failed.');
    } finally {
      setLoading(false);
      setProgressNote(null);
    }
  };

  return (
    <div className="flex-1 overflow-y-auto bg-[#090909] p-6 sm:p-8">
      <div className="max-w-4xl mx-auto space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold text-white">ASTRA Media Studio</h1>
            <p className="text-sm text-neutral-400 mt-1">
              Generate Images, Video, and Lyrics &amp; Audio locally for free with WebGPU Free or via
              Cloud Gemini API.
            </p>
          </div>

          {/* Engine Selector */}
          <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-[#151515] border border-white/10 self-start">
            <button
              type="button"
              onClick={() => setEngine('webgpu_free')}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 ${
                engine === 'webgpu_free'
                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                  : 'text-neutral-300 hover:text-white'
              }`}
            >
              <Cpu className="w-3.5 h-3.5" />
              <span>WebGPU Free</span>
            </button>
            <button
              type="button"
              onClick={() => setEngine('cloud_gemini')}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 ${
                engine === 'cloud_gemini'
                  ? 'bg-blue-600/20 text-blue-300 border border-blue-500/30'
                  : 'text-neutral-300 hover:text-white'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Cloud Gemini</span>
            </button>
          </div>
        </div>

        {/* Modality Tabs */}
        <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-[#151515] border border-white/10">
          <button
            type="button"
            onClick={() => setTab('image')}
            className={`px-4 py-2 rounded-lg text-xs font-medium inline-flex items-center gap-2 ${
              tab === 'image' ? 'bg-white text-[#090909]' : 'text-neutral-300 hover:text-white'
            }`}
          >
            <ImageIcon className="w-3.5 h-3.5" />
            <span>Images</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('music')}
            className={`px-4 py-2 rounded-lg text-xs font-medium inline-flex items-center gap-2 ${
              tab === 'music' ? 'bg-white text-[#090909]' : 'text-neutral-300 hover:text-white'
            }`}
          >
            <Music className="w-3.5 h-3.5" />
            <span>{engine === 'webgpu_free' ? 'Lirik & Audio' : 'Music (Lyria)'}</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('video')}
            className={`px-4 py-2 rounded-lg text-xs font-medium inline-flex items-center gap-2 ${
              tab === 'video' ? 'bg-white text-[#090909]' : 'text-neutral-300 hover:text-white'
            }`}
          >
            <Video className="w-3.5 h-3.5" />
            <span>{engine === 'webgpu_free' ? 'Video (WebGPU)' : 'Video (Omni Flash)'}</span>
          </button>
        </div>

        <div className="bg-[#141414] border border-white/10 rounded-2xl p-5 space-y-4">
          <textarea
            rows={3}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder={
              tab === 'image'
                ? 'Describe the image to generate or edit (e.g. cyberpunk neon city at night)...'
                : tab === 'music'
                ? 'Describe song topic, mood, or genre (e.g. lagu lo-fi hujan di malam hari)...'
                : 'Describe the video scene or how your uploaded image should animate...'
            }
            className="w-full bg-[#0b0b0b] border border-white/10 rounded-xl p-3.5 text-sm text-white placeholder-neutral-500 focus:outline-none"
          />

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {tab === 'image' && (
              <>
                {engine === 'cloud_gemini' ? (
                  <div>
                    <label className="block text-xs text-neutral-400 mb-1">Model</label>
                    <select
                      value={imageModel}
                      onChange={(e) => setImageModel(e.target.value)}
                      className="w-full bg-[#0b0b0b] border border-white/10 rounded-xl px-3 py-2 text-xs text-white"
                    >
                      <option value="gemini-nano-banana-2.1">Nano Banana 2.1</option>
                      <option value="gemini-3-pro-image">Gemini 3 Pro Image</option>
                      <option value="gemini-3.1-flash-lite-image">Flash Lite Image</option>
                    </select>
                  </div>
                ) : (
                  <div className="bg-[#0b0b0b] border border-white/10 rounded-xl px-3 py-2 text-xs text-emerald-300 flex items-center gap-2">
                    <Cpu className="w-3.5 h-3.5 shrink-0" />
                    <span>WebGPU Shader + Canvas2D</span>
                  </div>
                )}
                <div>
                  <label className="block text-xs text-neutral-400 mb-1">Aspect Ratio</label>
                  <select
                    value={aspectRatio}
                    onChange={(e) => setAspectRatio(e.target.value)}
                    className="w-full bg-[#0b0b0b] border border-white/10 rounded-xl px-3 py-2 text-xs text-white"
                  >
                    {['1:1', '16:9', '9:16', '4:3', '3:4', '21:9'].map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                </div>
                {engine === 'cloud_gemini' && (
                  <div>
                    <label className="block text-xs text-neutral-400 mb-1">Resolution</label>
                    <select
                      value={imageSize}
                      onChange={(e) => setImageSize(e.target.value)}
                      className="w-full bg-[#0b0b0b] border border-white/10 rounded-xl px-3 py-2 text-xs text-white"
                    >
                      <option value="1K">1K</option>
                      <option value="2K">2K</option>
                      <option value="4K">4K</option>
                    </select>
                  </div>
                )}
              </>
            )}

            {tab === 'music' && engine === 'cloud_gemini' && (
              <div>
                <label className="block text-xs text-neutral-400 mb-1">Lyria Model</label>
                <select
                  value={musicModel}
                  onChange={(e) => setMusicModel(e.target.value)}
                  className="w-full bg-[#0b0b0b] border border-white/10 rounded-xl px-3 py-2 text-xs text-white"
                >
                  <option value="lyria-3-clip-preview">Lyria 3 Clip (30s)</option>
                  <option value="lyria-3-pro-preview">Lyria 3 Pro (Full Track)</option>
                </select>
              </div>
            )}

            {tab === 'video' && (
              <div>
                <label className="block text-xs text-neutral-400 mb-1">Aspect Ratio</label>
                <select
                  value={videoRatio}
                  onChange={(e) => setVideoRatio(e.target.value as '16:9' | '9:16')}
                  className="w-full bg-[#0b0b0b] border border-white/10 rounded-xl px-3 py-2 text-xs text-white"
                >
                  <option value="16:9">16:9 Landscape</option>
                  <option value="9:16">9:16 Portrait</option>
                </select>
              </div>
            )}
          </div>

          {(tab === 'image' || tab === 'video') && (
            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <label className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white/5 hover:bg-white/10 text-xs text-neutral-200 cursor-pointer">
                <Upload className="w-3.5 h-3.5" />
                <span>
                  {sourceName ? `Reference: ${sourceName}` : 'Optional: Upload Reference Photo'}
                </span>
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => handleUploadSource(e.target.files?.[0])}
                />
              </label>

              <button
                type="button"
                disabled={loading || !prompt.trim()}
                onClick={handleGenerate}
                className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-45 text-xs font-medium text-white inline-flex items-center gap-2"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>{loading ? 'Generating...' : `Generate ${tab}`}</span>
              </button>
            </div>
          )}

          {tab === 'music' && (
            <div className="flex justify-end">
              <button
                type="button"
                disabled={loading || !prompt.trim()}
                onClick={handleGenerate}
                className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-45 text-xs font-medium text-white inline-flex items-center gap-2"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>
                  {loading
                    ? 'Composing...'
                    : engine === 'webgpu_free'
                    ? 'Generate Lirik & Audio'
                    : 'Compose Music'}
                </span>
              </button>
            </div>
          )}

          {progressNote && <div className="text-xs text-cyan-300 font-mono">{progressNote}</div>}

          {error && (
            <div className="rounded-xl bg-red-500/10 border border-red-500/30 px-4 py-3 text-xs text-red-300">
              {error}
            </div>
          )}
        </div>

        {resultUrl && (
          <div className="bg-[#141414] border border-white/10 rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium text-white">Generated Output</span>
              <a
                href={resultUrl}
                download={`astra-${tab}-${Date.now()}`}
                className="inline-flex items-center gap-1.5 text-xs text-blue-400 hover:text-blue-300"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download</span>
              </a>
            </div>
            {tab === 'image' && (
              <img
                src={resultUrl}
                alt={prompt}
                className="max-h-[520px] rounded-xl mx-auto object-contain"
              />
            )}
            {tab === 'music' && <audio controls src={resultUrl} className="w-full" />}
            {tab === 'video' && (
              <video controls playsInline src={resultUrl} className="w-full max-h-[520px] rounded-xl" />
            )}
            {resultText && (
              <pre className="p-3.5 rounded-xl bg-[#0c0c0c] border border-white/[0.07] text-xs text-neutral-200 whitespace-pre-wrap leading-relaxed font-sans">
                {resultText}
              </pre>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
