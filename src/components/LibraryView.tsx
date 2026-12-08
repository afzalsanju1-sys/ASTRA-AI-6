import React, { useRef, useState } from 'react';
import {
  BookOpen,
  FileText,
  Image as ImageIcon,
  Music,
  Video,
  Trash2,
  Search,
  Sparkles,
  Upload,
  Loader2,
  X,
  AlertCircle,
} from 'lucide-react';
import type { Conversation, LibraryAsset } from '../lib/types';

interface LibraryViewProps {
  sessionId: string;
  assets: LibraryAsset[];
  conversations: Conversation[];
  onDeleteAsset: (id: string) => void;
}

interface SemanticMatchResult {
  item: {
    id: string;
    title: string;
    kind?: string;
    text?: string;
  };
  score: number;
  similarityPercent: number;
}

export const LibraryView: React.FC<LibraryViewProps> = ({
  sessionId,
  assets,
  conversations,
  onDeleteAsset,
}) => {
  const [filter, setFilter] = useState<'all' | LibraryAsset['kind']>('all');
  const [query, setQuery] = useState('');

  // Smart Search & Match (gemini-embedding-2)
  const [smartQuery, setSmartQuery] = useState('');
  const [queryMedia, setQueryMedia] = useState<{
    name: string;
    mimeType: string;
    base64: string;
  } | null>(null);
  const [smartLoading, setSmartLoading] = useState(false);
  const [smartError, setSmartError] = useState<string | null>(null);
  const [smartMatches, setSmartMatches] = useState<SemanticMatchResult[] | null>(null);
  const mediaInputRef = useRef<HTMLInputElement>(null);

  const filtered = assets.filter((a) => {
    if (filter !== 'all' && a.kind !== filter) return false;
    if (query.trim() && !a.name.toLowerCase().includes(query.toLowerCase())) return false;
    return true;
  });

  const handleMediaPick = (files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const base64 = dataUrl.split(',')[1] || '';
      if (base64) {
        setQueryMedia({
          name: file.name,
          mimeType: file.type || 'image/png',
          base64,
        });
      }
    };
    reader.readAsDataURL(file);
  };

  const handleRunSmartSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!smartQuery.trim() && !queryMedia) return;

    const candidates: Array<{
      id: string;
      title: string;
      kind?: string;
      text?: string;
      mediaBase64?: string;
      mediaMimeType?: string;
    }> = [
      ...assets.map((a) => ({
        id: a.id,
        title: a.name,
        kind: a.kind,
        text: a.textSnippet || `${a.kind} (${a.mimeType})`,
        mediaBase64:
          (a.kind === 'image' || a.kind === 'audio') && a.previewUrl?.includes(',')
            ? a.previewUrl.split(',')[1]
            : undefined,
        mediaMimeType: a.mimeType,
      })),
      ...conversations.slice(0, 12).map((c) => ({
        id: c.id,
        title: c.title,
        kind: 'conversation',
        text: c.messages
          .slice(-3)
          .map((m) => m.content)
          .join(' ')
          .slice(0, 1000),
      })),
    ];

    if (candidates.length === 0) {
      setSmartError('Add files to your Library or start conversations first to search and match.');
      return;
    }

    setSmartLoading(true);
    setSmartError(null);
    try {
      const res = await fetch('/api/embeddings/search', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-astra-session': sessionId,
        },
        body: JSON.stringify({
          queryText: smartQuery.trim() || undefined,
          queryMediaBase64: queryMedia?.base64,
          queryMediaMimeType: queryMedia?.mimeType,
          candidates,
          topK: 10,
        }),
      });
      const json = (await res.json()) as {
        matches?: SemanticMatchResult[];
        error?: string;
      };
      if (!res.ok) {
        setSmartError(json.error || 'Semantic search failed.');
        return;
      }
      setSmartMatches(json.matches ?? []);
    } catch (err) {
      setSmartError(err instanceof Error ? err.message : 'Smart Search request failed.');
    } finally {
      setSmartLoading(false);
    }
  };

  return (
    <div className="flex-1 overflow-y-auto bg-[#090909] p-6 sm:p-8">
      <div className="max-w-5xl mx-auto space-y-6">
        <div>
          <h1 className="text-2xl font-semibold text-white">Library &amp; Smart Search</h1>
          <p className="text-sm text-neutral-400 mt-1">
            Uploaded documents, media assets, and multimodal semantic matching powered by{' '}
            <span className="font-mono text-neutral-300">gemini-embedding-2</span>.
          </p>
        </div>

        {/* Smart Search & Match Panel */}
        <form
          onSubmit={handleRunSmartSearch}
          className="bg-[#131313] border border-white/10 rounded-2xl p-5 space-y-4"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-semibold text-white">
              <Sparkles className="w-4 h-4 text-blue-400" />
              <span>Smart Search &amp; Multimodal Match</span>
            </div>
            {smartMatches && (
              <button
                type="button"
                onClick={() => setSmartMatches(null)}
                className="text-xs text-neutral-400 hover:text-white"
              >
                Clear Matches
              </button>
            )}
          </div>

          <div className="flex flex-col sm:flex-row gap-2.5">
            <input
              type="text"
              value={smartQuery}
              onChange={(e) => setSmartQuery(e.target.value)}
              placeholder="Describe a concept, document topic, visual scene, or sound to match..."
              aria-label="Semantic Search Query"
              className="flex-1 bg-[#0b0b0b] border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white placeholder-neutral-500"
            />
            <button
              type="button"
              onClick={() => mediaInputRef.current?.click()}
              className="px-3.5 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-medium text-neutral-200 inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>{queryMedia ? 'Change Media' : 'Match Image/Audio'}</span>
            </button>
            <input
              ref={mediaInputRef}
              type="file"
              accept="image/*,audio/*"
              className="hidden"
              onChange={(e) => handleMediaPick(e.target.files)}
            />
            <button
              type="submit"
              disabled={smartLoading || (!smartQuery.trim() && !queryMedia)}
              className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-xs font-medium text-white inline-flex items-center justify-center gap-2 whitespace-nowrap"
            >
              {smartLoading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Search className="w-3.5 h-3.5" />
              )}
              <span>{smartLoading ? 'Matching...' : 'Run Smart Match'}</span>
            </button>
          </div>

          {queryMedia && (
            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-blue-600/15 border border-blue-500/30 text-xs text-blue-200">
              <span>Query sample: {queryMedia.name}</span>
              <button
                type="button"
                onClick={() => setQueryMedia(null)}
                aria-label="Remove query media"
                className="text-blue-300 hover:text-white"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {smartError && (
            <div className="rounded-xl bg-red-500/10 border border-red-500/30 p-3 text-xs text-red-300 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{smartError}</span>
            </div>
          )}

          {smartMatches && (
            <div className="space-y-2 pt-1">
              <div className="text-xs font-medium text-neutral-400">
                Top Cosine Similarity Matches ({smartMatches.length})
              </div>
              {smartMatches.length === 0 ? (
                <div className="text-xs text-neutral-500">No matches found.</div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {smartMatches.map((m) => (
                    <div
                      key={m.item.id}
                      className="rounded-xl bg-[#0b0b0b] border border-white/10 p-3 flex items-start justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-white truncate">
                          {m.item.title}
                        </div>
                        <div className="text-[11px] text-neutral-400 mt-0.5 line-clamp-2">
                          {m.item.kind ? `[${m.item.kind}] ` : ''}
                          {m.item.text || 'Semantic match'}
                        </div>
                      </div>
                      <span className="px-2 py-0.5 rounded-md bg-blue-600/20 text-blue-300 text-[11px] font-mono tabular-nums shrink-0">
                        {m.similarityPercent}%
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </form>

        {/* Keyword & Category Filter */}
        <div className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-neutral-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter library items by filename..."
              className="w-full bg-[#141414] border border-white/10 rounded-xl pl-10 pr-4 py-2 text-sm text-white"
            />
          </div>
          <div className="flex flex-wrap items-center gap-1 bg-[#141414] border border-white/10 rounded-xl p-1">
            {(['all', 'image', 'document', 'code', 'audio', 'video'] as const).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => setFilter(k)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium capitalize ${
                  filter === k ? 'bg-white text-[#090909]' : 'text-neutral-400 hover:text-white'
                }`}
              >
                {k}
              </button>
            ))}
          </div>
        </div>

        {filtered.length === 0 ? (
          <div className="rounded-2xl border border-white/10 bg-[#131313] p-12 text-center space-y-2">
            <BookOpen className="w-8 h-8 text-neutral-500 mx-auto" />
            <div className="text-sm font-medium text-neutral-300">Your Library is Empty</div>
            <p className="text-xs text-neutral-500">
              Attach files in Chat, Analyze Docs, or generate visuals/audio in Media Studio to see
              them here.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {filtered.map((item) => (
              <div
                key={item.id}
                className="bg-[#131313] border border-white/10 rounded-2xl p-4 space-y-3 flex flex-col justify-between"
              >
                <div className="space-y-2">
                  {item.kind === 'image' && item.previewUrl ? (
                    <img
                      src={item.previewUrl}
                      alt={item.name}
                      className="w-full h-36 object-cover rounded-xl bg-black"
                    />
                  ) : item.kind === 'audio' && item.previewUrl ? (
                    <audio controls src={item.previewUrl} className="w-full" />
                  ) : item.kind === 'video' && item.previewUrl ? (
                    <video controls src={item.previewUrl} className="w-full h-36 rounded-xl" />
                  ) : (
                    <div className="h-24 rounded-xl bg-[#0b0b0b] border border-white/5 p-3 text-[11px] font-mono text-neutral-400 overflow-hidden">
                      {item.textSnippet || item.mimeType}
                    </div>
                  )}

                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-white truncate flex items-center gap-1.5">
                        {item.kind === 'image' ? (
                          <ImageIcon className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                        ) : item.kind === 'audio' ? (
                          <Music className="w-3.5 h-3.5 text-purple-400 shrink-0" />
                        ) : item.kind === 'video' ? (
                          <Video className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                        ) : (
                          <FileText className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
                        )}
                        <span className="truncate">{item.name}</span>
                      </div>
                      <div className="text-[11px] text-neutral-400 font-mono tabular-nums mt-0.5">
                        {item.source} · {Math.max(1, Math.round(item.size / 1024))} KB
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onDeleteAsset(item.id)}
                      aria-label={`Remove ${item.name}`}
                      className="p-1.5 rounded-lg text-neutral-400 hover:text-red-400 hover:bg-white/5 shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

