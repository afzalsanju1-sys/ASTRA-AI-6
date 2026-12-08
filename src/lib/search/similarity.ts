export interface RankedMatch<T> {
  item: T;
  score: number;
  similarityPercent: number;
}

export function cosineSimilarity(a: readonly number[], b: readonly number[]): number {
  if (a.length === 0 || b.length === 0 || a.length !== b.length) {
    return 0;
  }
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    const va = a[i];
    const vb = b[i];
    dot += va * vb;
    normA += va * va;
    normB += vb * vb;
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  if (denom === 0 || !Number.isFinite(denom)) {
    return 0;
  }
  const raw = dot / denom;
  return Math.max(-1, Math.min(1, raw));
}

export function rankMatchesByEmbedding<T>(
  queryEmbedding: readonly number[],
  candidates: ReadonlyArray<{ item: T; embedding: readonly number[] }>,
  topK = 12,
): RankedMatch<T>[] {
  const scored = candidates.map((entry) => {
    const score = cosineSimilarity(queryEmbedding, entry.embedding);
    return {
      item: entry.item,
      score,
      similarityPercent: Math.max(0, Math.min(100, Math.round(((score + 1) / 2) * 100))),
    };
  });
  scored.sort((x, y) => y.score - x.score);
  return scored.slice(0, Math.max(1, topK));
}

export const SUPPORTED_DOCUMENT_MIMES: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  '.txt': 'text/plain',
  '.md': 'text/markdown',
  '.csv': 'text/csv',
  '.json': 'application/json',
};

export function resolveDocumentMimeType(filename: string, providedMime?: string): string | null {
  const lower = filename.trim().toLowerCase();
  const dotIdx = lower.lastIndexOf('.');
  const ext = dotIdx >= 0 ? lower.slice(dotIdx) : '';
  if (ext && SUPPORTED_DOCUMENT_MIMES[ext]) {
    return SUPPORTED_DOCUMENT_MIMES[ext];
  }
  if (providedMime) {
    const cleanMime = providedMime.split(';')[0].trim().toLowerCase();
    if (Object.values(SUPPORTED_DOCUMENT_MIMES).includes(cleanMime)) {
      return cleanMime;
    }
  }
  return null;
}

export interface LiveTranslateLanguage {
  code: string;
  name: string;
  nativeName: string;
}

export const LIVE_TRANSLATE_LANGUAGES: LiveTranslateLanguage[] = [
  { code: 'id', name: 'Indonesian', nativeName: 'Bahasa Indonesia' },
  { code: 'en', name: 'English', nativeName: 'English' },
  { code: 'ja', name: 'Japanese', nativeName: '日本語' },
  { code: 'ko', name: 'Korean', nativeName: '한국어' },
  { code: 'zh', name: 'Chinese (Mandarin)', nativeName: '中文' },
  { code: 'es', name: 'Spanish', nativeName: 'Español' },
  { code: 'fr', name: 'French', nativeName: 'Français' },
  { code: 'de', name: 'German', nativeName: 'Deutsch' },
  { code: 'ar', name: 'Arabic', nativeName: 'العربية' },
  { code: 'pt', name: 'Portuguese', nativeName: 'Português' },
  { code: 'hi', name: 'Hindi', nativeName: 'हिन्दी' },
  { code: 'ru', name: 'Russian', nativeName: 'Русский' },
  { code: 'it', name: 'Italian', nativeName: 'Italiano' },
  { code: 'nl', name: 'Dutch', nativeName: 'Nederlands' },
  { code: 'th', name: 'Thai', nativeName: 'ไทย' },
  { code: 'vi', name: 'Vietnamese', nativeName: 'Tiếng Việt' },
  { code: 'ms', name: 'Malay', nativeName: 'Bahasa Melayu' },
  { code: 'tr', name: 'Turkish', nativeName: 'Türkçe' },
];

export function normalizeTargetLanguageCode(code?: string): string {
  const clean = (code ?? '').trim().toLowerCase();
  const match = LIVE_TRANSLATE_LANGUAGES.find((l) => l.code === clean);
  return match ? match.code : 'id';
}

export interface ParsedResearchStep {
  id: string;
  type: 'thought' | 'search' | 'url' | 'output' | 'other';
  text: string;
}

export interface ParsedDeepResearchState {
  id: string;
  status: 'in_progress' | 'completed' | 'failed';
  thoughts: string[];
  searches: Array<{ type: 'search' | 'url'; detail: string }>;
  steps: ParsedResearchStep[];
  reportText: string;
  error?: string;
}

interface RawInteractionStep {
  id?: string;
  type?: string;
  content?: { text?: string };
  text?: string;
  arguments?: { queries?: string[]; urls?: string[] };
}

interface RawInteractionLike {
  id?: string;
  status?: string;
  output_text?: string;
  error?: { message?: string } | string;
  steps?: RawInteractionStep[];
  outputs?: Array<{ type?: string; text?: string }>;
}

export function extractDeepResearchSteps(raw: unknown): ParsedDeepResearchState {
  const data = (raw && typeof raw === 'object' ? raw : {}) as RawInteractionLike;
  const statusRaw = String(data.status ?? 'in_progress').toLowerCase();
  const status: ParsedDeepResearchState['status'] =
    statusRaw === 'completed'
      ? 'completed'
      : statusRaw === 'failed' || statusRaw === 'cancelled' || statusRaw === 'incomplete'
      ? 'failed'
      : 'in_progress';

  const thoughts: string[] = [];
  const searches: Array<{ type: 'search' | 'url'; detail: string }> = [];
  const steps: ParsedResearchStep[] = [];
  const outputSegments: string[] = [];

  if (Array.isArray(data.steps)) {
    data.steps.forEach((step, idx) => {
      const stepId = step.id || `step_${idx}`;
      const stepType = String(step.type ?? '').toLowerCase();

      if (stepType === 'thought') {
        const text = (step.content?.text ?? step.text ?? '').trim();
        if (text) {
          thoughts.push(text);
          steps.push({ id: stepId, type: 'thought', text });
        }
      } else if (stepType === 'google_search_call') {
        const queries = Array.isArray(step.arguments?.queries) ? step.arguments.queries : [];
        const detail = queries.join(' · ') || 'Google Web Search';
        searches.push({ type: 'search', detail });
        steps.push({ id: stepId, type: 'search', text: detail });
      } else if (stepType === 'url_context_call') {
        const urls = Array.isArray(step.arguments?.urls) ? step.arguments.urls : [];
        const detail = urls.join(', ') || 'Inspecting source URL';
        searches.push({ type: 'url', detail });
        steps.push({ id: stepId, type: 'url', text: detail });
      } else if (stepType === 'model_output') {
        const text = (step.content?.text ?? step.text ?? '').trim();
        if (text) {
          outputSegments.push(text);
          steps.push({ id: stepId, type: 'output', text });
        }
      }
    });
  }

  if (outputSegments.length === 0 && Array.isArray(data.outputs)) {
    for (const out of data.outputs) {
      if (out.text?.trim()) {
        outputSegments.push(out.text.trim());
      }
    }
  }

  const reportText =
    outputSegments.length > 0 ? outputSegments.join('\n\n') : (data.output_text ?? '').trim();

  const error =
    typeof data.error === 'string'
      ? data.error
      : data.error?.message
      ? data.error.message
      : undefined;

  return {
    id: data.id ?? '',
    status,
    thoughts,
    searches,
    steps,
    reportText,
    error,
  };
}
