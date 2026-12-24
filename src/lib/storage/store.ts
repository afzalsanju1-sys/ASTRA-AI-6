import type {
  AccessMode,
  Conversation,
  LibraryAsset,
  PluginDefinition,
  ProjectFolder,
  ProviderId,
  SmartRouterGoal,
  ThinkingConfig,
  UsageRecord,
} from '../types';

export type AppRoute =
  | '/'
  | '/models'
  | '/gpu-lab'
  | '/ollama'
  | '/projects'
  | '/library'
  | '/plugins'
  | '/images'
  | '/translate'
  | '/docs'
  | '/research'
  | '/search'
  | '/settings'
  | '/settings/providers'
  | '/settings/usage';

export const VALID_ROUTES: AppRoute[] = [
  '/',
  '/models',
  '/gpu-lab',
  '/ollama',
  '/projects',
  '/library',
  '/plugins',
  '/images',
  '/translate',
  '/docs',
  '/research',
  '/search',
  '/settings',
  '/settings/providers',
  '/settings/usage',
];

export function normalizeRoute(pathname: string): AppRoute {
  const clean = pathname.replace(/\/+$/, '') || '/';
  return VALID_ROUTES.includes(clean as AppRoute) ? (clean as AppRoute) : '/';
}

const STORAGE_KEYS = {
  SESSION_ID: 'astra_session_id_v1',
  RUNTIME_SESSION: 'astra_runtime_session_v1',
  CONVERSATIONS: 'astra_conversations_v1',
  PROJECTS: 'astra_projects_v1',
  LIBRARY: 'astra_library_v1',
  USAGE: 'astra_usage_v1',
  PLUGINS: 'astra_plugins_v1',
  PREFS: 'astra_prefs_v1',
};

export interface UserPreferences {
  theme: 'dark' | 'light';
  accessMode: AccessMode;
  allowPaidFallback: boolean;
  smartRouterEnabled: boolean;
  smartRouterGoal: SmartRouterGoal;
  defaultProvider: ProviderId;
  defaultModelId: string;
  defaultThinking: ThinkingConfig;
  ollamaEndpoint: string;
  guestDisplayName: string;
  gpuPerformanceMode: 'fast' | 'balanced' | 'deep_thinking';
  gpuAutoFailover: boolean;
  monthlyTokenBudget: number | null;
}

export const DEFAULT_PREFERENCES: UserPreferences = {
  theme: 'dark',
  accessMode: 'free_cloud',
  allowPaidFallback: false,
  smartRouterEnabled: false,
  smartRouterGoal: 'auto',
  defaultProvider: 'gemini',
  defaultModelId: 'gemini-4-hydrogen',
  defaultThinking: {
    level: 'deep',
    reasoningProfile: 'medium',
    reasoningEffort: 'medium',
    responseLength: 'balanced',
    streaming: true,
  },
  ollamaEndpoint: 'http://127.0.0.1:11434',
  guestDisplayName: 'Guest Workspace',
  gpuPerformanceMode: 'balanced',
  gpuAutoFailover: true,
  monthlyTokenBudget: null,
};

export const DEFAULT_PLUGINS: PluginDefinition[] = [
  {
    id: 'web-search',
    name: 'Web Search Grounding',
    category: 'built-in',
    description: 'Real-time Google Search grounding with verifiable source citations.',
    authType: 'none',
    permissions: ['search.web', 'read.citations'],
    connected: true,
    enabled: true,
    requiresConfirmationForMutations: false,
    statusText: 'Active via Gemini Search Grounding',
  },
  {
    id: 'maps-search',
    name: 'Google Maps Places',
    category: 'built-in',
    description: 'Location-aware place search, reviews, and geographic grounding.',
    authType: 'none',
    permissions: ['maps.query', 'location.optional'],
    connected: true,
    enabled: true,
    requiresConfirmationForMutations: false,
    statusText: 'Active via Gemini Maps Grounding',
  },
  {
    id: 'file-search',
    name: 'File & Context Search',
    category: 'built-in',
    description: 'Search and inject documents, PDFs, and code files from your Library.',
    authType: 'none',
    permissions: ['library.read'],
    connected: true,
    enabled: true,
    requiresConfirmationForMutations: false,
    statusText: 'Ready (Local & Session Index)',
  },
  {
    id: 'code-interpreter',
    name: 'Code Interpreter Sandbox',
    category: 'developer',
    description: 'Executes JavaScript/TypeScript snippets inside an isolated V8 VM with strict 1.5s timeout.',
    authType: 'sandbox',
    permissions: ['vm.execute.isolated'],
    connected: true,
    enabled: true,
    requiresConfirmationForMutations: false,
    statusText: 'Isolated Sandbox Ready',
  },
  {
    id: 'google-workspace',
    name: 'Google Workspace (Drive, Gmail, Calendar, Docs, Sheets, Slides)',
    category: 'workspace',
    description: 'Connect your Google account to browse Drive files, read Sheets/Docs/Slides, view Calendar, and manage Gmail with explicit mutation confirmation.',
    authType: 'oauth',
    permissions: [
      'drive.readonly',
      'spreadsheets.readonly',
      'gmail.readonly',
      'calendar.events',
      'documents.readonly',
      'presentations.readonly',
    ],
    connected: false,
    enabled: false,
    requiresConfirmationForMutations: true,
    statusText: 'Requires Workspace OAuth Authorization',
  },
  {
    id: 'github',
    name: 'GitHub Connector',
    category: 'developer',
    description: 'Inspect repositories, issues, and pull requests via GitHub REST API.',
    authType: 'token',
    permissions: ['repo.read', 'issues.read'],
    connected: false,
    enabled: false,
    requiresConfirmationForMutations: true,
    statusText: 'Not Connected (Token Required)',
  },
  {
    id: 'vercel',
    name: 'Vercel Deployments',
    category: 'developer',
    description: 'Monitor deployment builds, preview URLs, and edge logs.',
    authType: 'token',
    permissions: ['deployments.read', 'projects.read'],
    connected: false,
    enabled: false,
    requiresConfirmationForMutations: true,
    statusText: 'Not Connected (Token Required)',
  },
  {
    id: 'figma',
    name: 'Figma Design Context',
    category: 'creative',
    description: 'Read Figma frames, design tokens, and component specs.',
    authType: 'token',
    permissions: ['files.read'],
    connected: false,
    enabled: false,
    requiresConfirmationForMutations: false,
    statusText: 'Not Connected (Token Required)',
  },
  {
    id: 'canva',
    name: 'Canva Connect',
    category: 'creative',
    description: 'Export designs and sync visual assets from Canva.',
    authType: 'oauth',
    permissions: ['design:content:read'],
    connected: false,
    enabled: false,
    requiresConfirmationForMutations: true,
    statusText: 'Requires Canva OAuth App',
  },
  {
    id: 'adobe-express',
    name: 'Adobe Express Embed',
    category: 'creative',
    description: 'Open and refine generated images inside Adobe Express.',
    authType: 'oauth',
    permissions: ['express.editor'],
    connected: false,
    enabled: false,
    requiresConfirmationForMutations: true,
    statusText: 'Requires Adobe Client ID',
  },
];

export const SEED_PROJECTS: ProjectFolder[] = [
  {
    id: 'proj-architecture',
    name: 'System Architecture',
    description: 'Multi-provider backend patterns, API design, and TypeScript reviews.',
    systemInstruction:
      'You are a Principal Systems Architect. Provide precise TypeScript types, clear trade-offs, and production-ready code.',
    defaultProvider: 'gemini',
    defaultModelId: 'gemini-4-hydrogen',
    createdAt: Date.now() - 86400_000 * 3,
    updatedAt: Date.now() - 3600_000,
  },
  {
    id: 'proj-research',
    name: 'Web Research & Briefs',
    description: 'Real-time factual synthesis grounded with Google Search.',
    systemInstruction:
      'Cite verifiable sources, separate confirmed facts from assumptions, and structure findings clearly.',
    defaultProvider: 'gemini',
    defaultModelId: 'gemini-4-hydrogen',
    createdAt: Date.now() - 86400_000 * 2,
    updatedAt: Date.now() - 7200_000,
  },
];

export const SEED_CONVERSATIONS: Conversation[] = [
  {
    id: 'conv-welcome-1',
    title: 'Multi-Provider Architecture Overview',
    projectId: 'proj-architecture',
    pinned: true,
    createdAt: Date.now() - 7200_000,
    updatedAt: Date.now() - 7200_000,
    provider: 'gemini',
    modelId: 'gemini-4-hydrogen',
    thinkingConfig: { level: 'auto', responseLength: 'balanced', streaming: true },
    messages: [],
  },
];

export interface RuntimeSessionInfo {
  id: string;
  startedAt: number;
}

export function getOrCreateSessionId(): string {
  if (typeof window === 'undefined') return 'guest-session';
  let existing = window.localStorage.getItem(STORAGE_KEYS.SESSION_ID);
  if (!existing || !/^[a-zA-Z0-9_-]{8,64}$/.test(existing)) {
    existing = `astra_${Math.random().toString(36).slice(2, 12)}_${Date.now().toString(36)}`;
    window.localStorage.setItem(STORAGE_KEYS.SESSION_ID, existing);
  }
  return existing;
}

export function getOrCreateRuntimeSession(): RuntimeSessionInfo {
  if (typeof window === 'undefined') {
    return { id: 'rt_ssr', startedAt: Date.now() };
  }
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEYS.RUNTIME_SESSION);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<RuntimeSessionInfo>;
      if (
        typeof parsed.id === 'string' &&
        /^[a-zA-Z0-9_-]{6,64}$/.test(parsed.id) &&
        typeof parsed.startedAt === 'number' &&
        Number.isFinite(parsed.startedAt)
      ) {
        return { id: parsed.id, startedAt: parsed.startedAt };
      }
    }
  } catch {
    // Recreate runtime session if corrupted
  }
  const fresh: RuntimeSessionInfo = {
    id: `rt_${Math.random().toString(36).slice(2, 10)}_${Date.now().toString(36)}`,
    startedAt: Date.now(),
  };
  try {
    window.sessionStorage.setItem(STORAGE_KEYS.RUNTIME_SESSION, JSON.stringify(fresh));
  } catch {
    // Ignore storage quota issues
  }
  return fresh;
}

export function loadStoredJson<T>(key: string, fallback: T): T {
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function saveStoredJson<T>(key: string, value: T): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Handle quota exceeded gracefully
  }
}

export const StoreAccess = {
  loadConversations: () => loadStoredJson<Conversation[]>(STORAGE_KEYS.CONVERSATIONS, SEED_CONVERSATIONS),
  saveConversations: (val: Conversation[]) => saveStoredJson(STORAGE_KEYS.CONVERSATIONS, val),

  loadProjects: () => loadStoredJson<ProjectFolder[]>(STORAGE_KEYS.PROJECTS, SEED_PROJECTS),
  saveProjects: (val: ProjectFolder[]) => saveStoredJson(STORAGE_KEYS.PROJECTS, val),

  loadLibrary: () => loadStoredJson<LibraryAsset[]>(STORAGE_KEYS.LIBRARY, []),
  saveLibrary: (val: LibraryAsset[]) => saveStoredJson(STORAGE_KEYS.LIBRARY, val),

  loadUsage: () => loadStoredJson<UsageRecord[]>(STORAGE_KEYS.USAGE, []),
  saveUsage: (val: UsageRecord[]) => saveStoredJson(STORAGE_KEYS.USAGE, val),

  loadPlugins: () => loadStoredJson<PluginDefinition[]>(STORAGE_KEYS.PLUGINS, DEFAULT_PLUGINS),
  savePlugins: (val: PluginDefinition[]) => saveStoredJson(STORAGE_KEYS.PLUGINS, val),

  loadPreferences: (): UserPreferences => ({
    ...DEFAULT_PREFERENCES,
    ...loadStoredJson<Partial<UserPreferences>>(STORAGE_KEYS.PREFS, DEFAULT_PREFERENCES),
  }),
  savePreferences: (val: UserPreferences) => saveStoredJson(STORAGE_KEYS.PREFS, val),
};
