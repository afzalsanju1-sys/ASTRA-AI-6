import React, { useMemo, useRef, useState } from 'react';
import {
  Sparkles,
  Search,
  Upload,
  X,
  MessageSquare,
  FileText,
  ArrowUpRight,
} from 'lucide-react';
import type { Conversation, LibraryAsset } from '../lib/types';

interface SmartSearchViewProps {
  sessionId: string;
  conversations: Conversation[];
  libraryAssets: LibraryAsset[];
  onSelectConversation: (convId: string) => void;
}

interface SearchCandidate {
  id: string;
  title: string;
  subtitle?: string;
  kind: 'conversation' | 'asset' | 'custom';
  conversationId?: string;
  textContent?: string;
  mediaBase64?: string;
  mediaMimeType?: string;
}

interface RankedSearchResult {
  id: string;
  title: string;
  subtitle?: string;
  kind?: string;
  textContent?: string;
  score: number;
}

export const SmartSearchView: React.FC<SmartSearchViewProps> = ({
  sessionId,
  conversations,
  libraryAssets,
  onSelectConversation,
}) => {
  const [queryText, setQueryText] = useState('');
  const [queryMedia, setQueryMedia] = useState<{
    name: string;
    mimeType: string;
    base64: string;
    previewUrl: string;
  } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [results, setResults] = useState<RankedSearchResult[]>([]);
  const [dimensions, setDimensions] = useState<number | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const workspaceCandidates = useMemo<SearchCandidate[]>(() => {
    const convItems: SearchCandidate[] = conversations
      .filter((c) => c.title || c.messages.length > 0)
      .slice(0, 15)
      .map((c) => ({
        id: `conv::${c.id}`,
        title: c.title,
        subtitle: `${c.messages.length} messages · ${c.modelId}`,
        kind: 'conversation',
        conversationId: c.id,
        textContent: c.messages
          .slice(-6)
          .map((m) => `${m.role}: ${m.content}`)
          .join('\n')
          .slice(0, 2000),
      }));

    const assetItems: SearchCandidate[] = libraryAssets.slice(0, 15).map((a) => {
      const hasInlineMedia =
        (a.kind === 'image' || a.kind === 'audio') &&
        Boolean(a.previewUrl?.includes(',')) &&
        (a.previewUrl?.length ?? 0) < 3_500_000;
      return {
        id: `asset::${a.id}`,
        title: a.name,
        subtitle: `${a.kind} · ${a.mimeType}`,
        kind: 'asset',
        conversationId: a.conversationId,
        textContent: a.textSnippet || `${a.name} (${a.mimeType})`,
        mediaBase64: hasInlineMedia ? a.previewUrl!.split(',')[1] : undefined,
        mediaMimeType: hasInlineMedia ? a.mimeType : undefined,
      };
    });

    return [...convItems, ...assetItems];
  }, [conversations, libraryAssets]);

  const handleMediaPick = async (files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    const dataUrl = await new Promise<string>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.readAsDataURL(file);
    });
    const base64 = dataUrl.split(',')[1];
    if (!base64) return;
    setQueryMedia({
      name: file.name,
      mimeType: file.type || 'image/png',
      base64,
      previewUrl: dataUrl,
    });
  };

  const runSearch = async () => {
    if (!queryText.trim() && !queryMedia) {
      setError('Enter a text query or attach an image/audio sample to match.');
      return;
    }
    if (workspaceCandidates.length === 0) {
      setError('No workspace conversations or library assets are available to search yet.');
      return;
    }

    setLoading(true);
    setError('');
    try {
      const res = await fetch('/api/embeddings/search', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-astra-session': sessionId,
        },
        body: JSON.stringify({
          queryText: queryText.trim() || undefined,
          queryMediaBase64: queryMedia?.base64,
          queryMediaMimeType: queryMedia?.mimeType,
          items: workspaceCandidates,
        }),
      });
      const json = (await res.json()) as {
        results?: RankedSearchResult[];
        dimensions?: number;
        error?: string;
      };
      if (!res.ok) {
        setError(json.error || `Semantic search failed (${res.status}).`);
        return;
      }
      setResults(json.results ?? []);
      setDimensions(json.dimensions ?? null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Network error during embedding search.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex-1 overflow-y-auto bg-[#090909] p-6 sm:p-8">
      <div className="max-w-5xl mx-auto space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold text-white flex items-center gap-2.5">
              <Sparkles className="w-6 h-6 text-blue-400" />
              <span>Smart Search &amp; Match</span>
            </h1>
            <p className="text-sm text-neutral-400 mt-1">
              Semantic &amp; multimodal similarity matching across your chats and Library media ranked by cosine similarity using Gemini Embedding 2.
            </p>
          </div>
          <div className="text-xs font-mono text-neutral-400 bg-[#141414] border border-white/10 rounded-xl px-3 py-1.5 self-start sm:self-auto">
            gemini-embedding-2
          </div>
        </div>

        {/* Multimodal Query Box */}
        <div className="bg-[#131313] border border-white/10 rounded-2xl p-5 space-y-4">
          <div className="flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-neutral-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={queryText}
                onChange={(e) => setQueryText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !loading) void runSearch();
                }}
                placeholder="Search by meaning, topic, architecture concept, or visual mood..."
                aria-label="Semantic search query"
                className="w-full bg-[#0b0b0b] border border-white/10 rounded-xl pl-10 pr-4 py-2.5 text-sm text-white placeholder-neutral-500"
              />
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept="image/*,audio/*"
              onChange={(e) => void handleMediaPick(e.target.files)}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="px-4 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-medium text-neutral-200 inline-flex items-center justify-center gap-2 whitespace-nowrap"
            >
              <Upload className="w-4 h-4" />
              <span>Match Image / Audio</span>
            </button>

            <button
              type="button"
              disabled={loading}
              onClick={() => void runSearch()}
              className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-xs font-medium text-white whitespace-nowrap"
            >
              {loading ? 'Embedding & Ranking...' : 'Search & Rank'}
            </button>
          </div>

          {queryMedia && (
            <div className="inline-flex items-center gap-2.5 px-3 py-1.5 rounded-xl bg-[#0c0c0c] border border-white/10 text-xs text-neutral-200">
              {queryMedia.mimeType.startsWith('image/') && (
                <img
                  src={queryMedia.previewUrl}
                  alt={queryMedia.name}
                  className="w-7 h-7 rounded object-cover"
                />
              )}
              <span className="truncate max-w-[200px]">{queryMedia.name}</span>
              <button
                type="button"
                aria-label="Remove query media"
                onClick={() => setQueryMedia(null)}
                className="text-neutral-400 hover:text-white"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          <div className="text-xs text-neutral-500">
            Indexed workspace pool: {workspaceCandidates.length} items ({conversations.length} conversations, {libraryAssets.length} library assets)
            {dimensions ? ` · Vector dimensions: ${dimensions}` : ''}
          </div>

          {error && (
            <div className="rounded-xl bg-red-500/10 border border-red-500/30 px-4 py-3 text-xs text-red-300">
              {error}
            </div>
          )}
        </div>

        {/* Ranked Matches */}
        {results.length > 0 && (
          <div className="space-y-3">
            {results.map((item, idx) => {
              const pct = Math.max(0, Math.min(100, Math.round(((item.score + 1) / 2) * 100)));
              const convMatchId = item.id.startsWith('conv::')
                ? item.id.replace('conv::', '')
                : undefined;

              return (
                <div
                  key={item.id}
                  className="bg-[#131313] border border-white/10 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                >
                  <div className="min-w-0 space-y-1 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-mono text-neutral-500">#{idx + 1}</span>
                      {item.kind === 'conversation' ? (
                        <MessageSquare className="w-4 h-4 text-blue-400 shrink-0" />
                      ) : (
                        <FileText className="w-4 h-4 text-emerald-400 shrink-0" />
                      )}
                      <span className="text-sm font-medium text-white truncate">{item.title}</span>
                    </div>
                    {item.subtitle && (
                      <div className="text-xs text-neutral-400">{item.subtitle}</div>
                    )}
                    {item.textContent && (
                      <p className="text-xs text-neutral-500 line-clamp-2">{item.textContent}</p>
                    )}
                  </div>

                  <div className="flex items-center gap-4 shrink-0">
                    <div className="w-32 space-y-1">
                      <div className="flex items-center justify-between text-[11px] font-mono">
                        <span className="text-neutral-400">Cosine</span>
                        <span className="text-blue-300">{item.score.toFixed(3)}</span>
                      </div>
                      <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
                        <div
                          className="h-full bg-blue-500 rounded-full"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>

                    {convMatchId && (
                      <button
                        type="button"
                        onClick={() => onSelectConversation(convMatchId)}
                        className="px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 text-xs text-neutral-200 inline-flex items-center gap-1"
                      >
                        <span>Open</span>
                        <ArrowUpRight className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
