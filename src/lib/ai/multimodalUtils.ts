import type { Conversation, LibraryAsset, ProjectFolder } from '../types';

export interface LanguageOption {
  code: string;
  name: string;
}

export const LIVE_TRANSLATION_LANGUAGES: LanguageOption[] = [
  { code: 'en', name: 'English' },
  { code: 'id', name: 'Indonesian (Bahasa Indonesia)' },
  { code: 'es', name: 'Spanish (Español)' },
  { code: 'ja', name: 'Japanese (日本語)' },
  { code: 'ko', name: 'Korean (한국어)' },
  { code: 'zh', name: 'Chinese Mandarin (中文)' },
  { code: 'ar', name: 'Arabic (العربية)' },
  { code: 'fr', name: 'French (Français)' },
  { code: 'de', name: 'German (Deutsch)' },
  { code: 'pt', name: 'Portuguese (Português)' },
  { code: 'ru', name: 'Russian (Русский)' },
  { code: 'hi', name: 'Hindi (हिन्दी)' },
  { code: 'it', name: 'Italian (Italiano)' },
  { code: 'nl', name: 'Dutch (Nederlands)' },
  { code: 'tr', name: 'Turkish (Türkçe)' },
  { code: 'vi', name: 'Vietnamese (Tiếng Việt)' },
  { code: 'th', name: 'Thai (ไทย)' },
  { code: 'pl', name: 'Polish (Polski)' },
  { code: 'uk', name: 'Ukrainian (Українська)' },
  { code: 'ms', name: 'Malay (Bahasa Melayu)' },
  { code: 'tl', name: 'Filipino / Tagalog' },
  { code: 'bn', name: 'Bengali (বাংলা)' },
  { code: 'ur', name: 'Urdu (اردو)' },
  { code: 'fa', name: 'Persian (فارسی)' },
  { code: 'sw', name: 'Swahili (Kiswahili)' },
  { code: 'ta', name: 'Tamil (தமிழ்)' },
  { code: 'te', name: 'Telugu (తెలుగు)' },
  { code: 'mr', name: 'Marathi (मराठी)' },
  { code: 'gu', name: 'Gujarati (ગુજરાતી)' },
  { code: 'kn', name: 'Kannada (ಕನ್ನಡ)' },
  { code: 'ml', name: 'Malayalam (മലയാളം)' },
  { code: 'pa', name: 'Punjabi (ਪੰਜਾਬੀ)' },
  { code: 'my', name: 'Burmese (မြန်မာ)' },
  { code: 'km', name: 'Khmer (ខ្មែរ)' },
  { code: 'lo', name: 'Lao (ລາວ)' },
  { code: 'ne', name: 'Nepali (नेपाली)' },
  { code: 'si', name: 'Sinhala (සිංහල)' },
  { code: 'cs', name: 'Czech (Čeština)' },
  { code: 'sk', name: 'Slovak (Slovenčina)' },
  { code: 'hu', name: 'Hungarian (Magyar)' },
  { code: 'ro', name: 'Romanian (Română)' },
  { code: 'bg', name: 'Bulgarian (Български)' },
  { code: 'sr', name: 'Serbian (Српски)' },
  { code: 'hr', name: 'Croatian (Hrvatski)' },
  { code: 'sl', name: 'Slovenian (Slovenščina)' },
  { code: 'el', name: 'Greek (Ελληνικά)' },
  { code: 'he', name: 'Hebrew (עברית)' },
  { code: 'sv', name: 'Swedish (Svenska)' },
  { code: 'no', name: 'Norwegian (Norsk)' },
  { code: 'da', name: 'Danish (Dansk)' },
  { code: 'fi', name: 'Finnish (Suomi)' },
  { code: 'is', name: 'Icelandic (Íslenska)' },
  { code: 'et', name: 'Estonian (Eesti)' },
  { code: 'lv', name: 'Latvian (Latviešu)' },
  { code: 'lt', name: 'Lithuanian (Lietuvių)' },
  { code: 'ca', name: 'Catalan (Català)' },
  { code: 'eu', name: 'Basque (Euskara)' },
  { code: 'gl', name: 'Galician (Galego)' },
  { code: 'cy', name: 'Welsh (Cymraeg)' },
  { code: 'ga', name: 'Irish (Gaeilge)' },
  { code: 'af', name: 'Afrikaans' },
  { code: 'am', name: 'Amharic (አማርኛ)' },
  { code: 'ha', name: 'Hausa' },
  { code: 'yo', name: 'Yoruba' },
  { code: 'zu', name: 'Zulu' },
  { code: 'az', name: 'Azerbaijani (Azərbaycan)' },
  { code: 'ka', name: 'Georgian (ქართული)' },
  { code: 'hy', name: 'Armenian (Հայերեն)' },
  { code: 'kk', name: 'Kazakh (Қазақ)' },
  { code: 'uz', name: 'Uzbek (Oʻzbek)' },
  { code: 'mn', name: 'Mongolian (Монгол)' },
  { code: 'sq', name: 'Albanian (Shqip)' },
  { code: 'bs', name: 'Bosnian (Bosanski)' },
  { code: 'mk', name: 'Macedonian (Македонски)' },
  { code: 'mt', name: 'Maltese (Malti)' },
];

export const SUPPORTED_DOC_MIME_MAP: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  '.txt': 'text/plain',
  '.md': 'text/markdown',
  '.csv': 'text/csv',
  '.json': 'application/json',
};

export function detectDocumentMimeType(filename: string, providedMime?: string): string {
  const lower = filename.trim().toLowerCase();
  for (const [ext, mime] of Object.entries(SUPPORTED_DOC_MIME_MAP)) {
    if (lower.endsWith(ext)) {
      return mime;
    }
  }
  if (providedMime && providedMime !== 'application/octet-stream') {
    return providedMime;
  }
  return 'application/octet-stream';
}

export function isBinaryOfficeOrPdf(mimeType: string, filename: string): boolean {
  const effective = detectDocumentMimeType(filename, mimeType);
  return (
    effective === 'application/pdf' ||
    effective === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
    effective === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' ||
    effective === 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
  );
}

export function cosineSimilarity(a: number[], b: number[]): number {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length === 0 || a.length !== b.length) {
    return 0;
  }
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    const va = a[i];
    const vb = b[i];
    if (!Number.isFinite(va) || !Number.isFinite(vb)) return 0;
    dot += va * vb;
    normA += va * va;
    normB += vb * vb;
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

export function rankSemanticMatches<T extends { id: string }>(
  queryVector: number[],
  candidates: Array<{ item: T; vector: number[] }>,
  topK = 20,
): Array<{ item: T; score: number }> {
  return candidates
    .map((c) => ({
      item: c.item,
      score: cosineSimilarity(queryVector, c.vector),
    }))
    .sort((x, y) => y.score - x.score)
    .slice(0, topK);
}

export interface AggregatedInteractionOutput {
  fullText: string;
  thoughts: string[];
  toolSteps: Array<{ id: string; type: string; summary: string }>;
  images: Array<{ mimeType: string; dataUrl: string }>;
  citedUrls: string[];
}

export function aggregateInteractionOutput(interaction: {
  output_text?: string;
  steps?: Array<{
    id?: string;
    type?: string;
    thought?: string;
    content?: Array<{
      type?: string;
      text?: string;
      data?: string;
      mime_type?: string;
      url?: string;
    }>;
  }>;
}): AggregatedInteractionOutput {
  const steps = Array.isArray(interaction?.steps) ? interaction.steps : [];
  const textParts: string[] = [];
  const thoughts: string[] = [];
  const toolSteps: Array<{ id: string; type: string; summary: string }> = [];
  const images: Array<{ mimeType: string; dataUrl: string }> = [];
  const urlSet = new Set<string>();

  for (let i = 0; i < steps.length; i++) {
    const step = steps[i];
    const stepId = step.id || `step_${i}`;
    const stepType = step.type || 'step';

    if (typeof step.thought === 'string' && step.thought.trim()) {
      thoughts.push(step.thought.trim());
    }

    if (stepType === 'model_output' && Array.isArray(step.content)) {
      for (const item of step.content) {
        if (item.type === 'text' && typeof item.text === 'string' && item.text.length > 0) {
          textParts.push(item.text);
          const matches = item.text.match(/https?:\/\/[^\s)>\]]+/g);
          if (matches) {
            for (const m of matches) {
              urlSet.add(m.replace(/[.,;:'"]+$/, ''));
            }
          }
        } else if (item.type === 'thought' && typeof item.text === 'string' && item.text.trim()) {
          thoughts.push(item.text.trim());
        } else if (item.type === 'image' && typeof item.data === 'string' && item.data.length > 0) {
          const mime = item.mime_type || 'image/png';
          images.push({
            mimeType: mime,
            dataUrl: `data:${mime};base64,${item.data}`,
          });
        }
      }
    } else if (stepType !== 'model_output') {
      const contentSummary = Array.isArray(step.content)
        ? step.content
            .map((c) => c.text || c.url || '')
            .filter(Boolean)
            .join(' ')
            .slice(0, 180)
        : '';
      toolSteps.push({
        id: stepId,
        type: stepType,
        summary: contentSummary || stepType.replace(/_/g, ' '),
      });
      if (Array.isArray(step.content)) {
        for (const item of step.content) {
          if (typeof item.url === 'string' && item.url.startsWith('http')) {
            urlSet.add(item.url);
          }
        }
      }
    }
  }

  const fullText =
    textParts.length > 0
      ? textParts.join('\n\n')
      : typeof interaction?.output_text === 'string'
      ? interaction.output_text
      : '';

  if (textParts.length === 0 && fullText) {
    const matches = fullText.match(/https?:\/\/[^\s)>\]]+/g);
    if (matches) {
      for (const m of matches) {
        urlSet.add(m.replace(/[.,;:'"]+$/, ''));
      }
    }
  }

  return {
    fullText,
    thoughts,
    toolSteps,
    images,
    citedUrls: Array.from(urlSet).slice(0, 40),
  };
}

export function sanitizeFirestoreId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  return cleaned || `doc_${Date.now()}`;
}

export function clampText(val: string | undefined, maxLength: number, fallback = ''): string {
  const str = typeof val === 'string' ? val : fallback;
  return str.slice(0, maxLength);
}

export function sanitizeConversationForFirestore(conv: Conversation, ownerId: string) {
  const safeOwnerId = sanitizeFirestoreId(ownerId);
  const safeTitle = (conv.title ?? '').trim() || 'New Conversation';
  const safeProvider = (conv.provider ?? '').trim() || 'gemini';
  const safeModelId = (conv.modelId ?? '').trim() || 'gemini-4-hydrogen';
  const safeProjectId = conv.projectId && conv.projectId.trim()
    ? sanitizeFirestoreId(conv.projectId.trim())
    : '';

  const trimmedMessages = (Array.isArray(conv.messages) ? conv.messages : [])
    .slice(-120)
    .map((m) => ({
      id: clampText(m.id, 128, `msg_${Date.now()}`),
      role: m.role || 'assistant',
      content: clampText(m.content, 6000, ''),
      createdAt: typeof m.createdAt === 'number' && Number.isFinite(m.createdAt) ? m.createdAt : Date.now(),
      provider: m.provider ? clampText(m.provider, 40) : '',
      modelId: m.modelId ? clampText(m.modelId, 120) : '',
    }));

  return {
    ownerId: safeOwnerId,
    title: clampText(safeTitle, 160, 'New Conversation'),
    projectId: clampText(safeProjectId, 128),
    pinned: Boolean(conv.pinned),
    provider: clampText(safeProvider, 40, 'gemini'),
    modelId: clampText(safeModelId, 120, 'gemini-4-hydrogen'),
    messageCount: Math.min(2000, Math.max(0, Array.isArray(conv.messages) ? conv.messages.length : 0)),
    messages: trimmedMessages,
  };
}

export function sanitizeProjectForFirestore(proj: ProjectFolder, ownerId: string) {
  const safeOwnerId = sanitizeFirestoreId(ownerId);
  return {
    ownerId: safeOwnerId,
    name: clampText((proj.name ?? '').trim() || 'Untitled Project', 120, 'Untitled Project'),
    description: clampText(proj.description, 500),
    systemInstruction: clampText(proj.systemInstruction, 4000),
    defaultProvider: clampText((proj.defaultProvider ?? '').trim() || 'gemini', 40, 'gemini'),
    defaultModelId: clampText((proj.defaultModelId ?? '').trim() || 'gemini-4-hydrogen', 120, 'gemini-4-hydrogen'),
  };
}

export function sanitizeLibraryAssetForFirestore(asset: LibraryAsset, ownerId: string) {
  const safeOwnerId = sanitizeFirestoreId(ownerId);
  const safeConvId = asset.conversationId && asset.conversationId.trim()
    ? sanitizeFirestoreId(asset.conversationId.trim())
    : '';
  return {
    ownerId: safeOwnerId,
    name: clampText((asset.name ?? '').trim() || 'Untitled Asset', 200, 'Untitled Asset'),
    kind: asset.kind || 'document',
    mimeType: clampText((asset.mimeType ?? '').trim() || 'application/octet-stream', 140, 'application/octet-stream'),
    size: Math.min(524288000, Math.max(0, Math.round(Number(asset.size) || 0))),
    textSnippet: clampText(asset.textSnippet || '', 1000),
    conversationId: clampText(safeConvId, 128),
    source: asset.source === 'generated' ? ('generated' as const) : ('upload' as const),
  };
}
