import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Menu, PanelLeftOpen, KeyRound, ShieldCheck, Cpu, Languages, Compass, Home, Sparkles, Image as ImageIcon, Grid2X2 } from 'lucide-react';
import { ErrorBoundary } from './components/ErrorBoundary';
import { FirebaseProvider, useFirebase } from './contexts/FirebaseContext';
import { Sidebar } from './components/Sidebar';
import { ModelSelector } from './components/ModelSelector';
import { ChatView } from './components/ChatView';
import { ModelsExplorerView } from './components/ModelsExplorerView';
import { WebGPULabView } from './components/WebGPULabView';
import { OllamaLocalView } from './components/OllamaLocalView';
import { ImagesStudioView } from './components/ImagesStudioView';
import { ProjectsView } from './components/ProjectsView';
import { LibraryView } from './components/LibraryView';
import { PluginsView } from './components/PluginsView';
import { SettingsViews } from './components/SettingsViews';
import { VoiceLiveModal } from './components/VoiceLiveModal';
import { LiveTranslateView } from './components/LiveTranslateView';
import { DocumentAnalysisView } from './components/DocumentAnalysisView';
import { DeepResearchView } from './components/DeepResearchView';
import { SmartSearchView } from './components/SmartSearchView';
import { AppsHubView } from './components/AppsHubView';
import { CouncilView } from './components/CouncilView';
import { INITIAL_MODEL_CATALOG } from './lib/providers/catalog';
import { getWebGPUChatModels } from './lib/gpu/presets';
import {
  StoreAccess,
  getOrCreateRuntimeSession,
  getOrCreateSessionId,
  normalizeRoute,
  type AppRoute,
  type RuntimeSessionInfo,
  type UserPreferences,
} from './lib/storage/store';
import type {
  Conversation,
  LibraryAsset,
  ModelDefinition,
  PluginDefinition,
  ProjectFolder,
  ProviderCredentialStatus,
  ProviderId,
  SmartRouterGoal,
  UsageRecord,
} from './lib/types';

function createConversation(
  provider: ProviderId,
  modelId: string,
  prefs: UserPreferences,
  projectId?: string,
): Conversation {
  const now = Date.now();
  return {
    id: `conv_${now}_${Math.random().toString(36).slice(2, 7)}`,
    title: 'New Conversation',
    projectId,
    pinned: false,
    createdAt: now,
    updatedAt: now,
    provider,
    modelId,
    thinkingConfig: { ...prefs.defaultThinking },
    messages: [],
  };
}

function AstraWorkspace() {
  const {
    user: firebaseUser,
    syncedConversations,
    syncedProjects,
    syncedLibrary,
    syncedResearch,
    signInWithGoogle,
    signOutUser,
    syncPreferences,
    syncConversation,
    deleteConversationDoc,
    syncProject,
    deleteProjectDoc,
    syncLibraryAsset,
    deleteLibraryAssetDoc,
    syncResearchReport,
  } = useFirebase();

  const [sessionId] = useState<string>(() => getOrCreateSessionId());
  const [runtimeSession] = useState<RuntimeSessionInfo>(() => getOrCreateRuntimeSession());
  const [route, setRoute] = useState<AppRoute>(() =>
    typeof window !== 'undefined' ? normalizeRoute(window.location.pathname) : '/',
  );

  const [prefs, setPrefs] = useState<UserPreferences>(() => StoreAccess.loadPreferences());
  const [conversations, setConversations] = useState<Conversation[]>(() =>
    StoreAccess.loadConversations(),
  );
  const [activeConversationId, setActiveConversationId] = useState<string>(() => {
    const loaded = StoreAccess.loadConversations();
    return loaded[0]?.id ?? '';
  });

  const [projects, setProjects] = useState<ProjectFolder[]>(() => StoreAccess.loadProjects());
  const [libraryAssets, setLibraryAssets] = useState<LibraryAsset[]>(() =>
    StoreAccess.loadLibrary(),
  );
  const [plugins, setPlugins] = useState<PluginDefinition[]>(() => StoreAccess.loadPlugins());
  const [usageRecords, setUsageRecords] = useState<UsageRecord[]>(() => StoreAccess.loadUsage());

  const [catalog, setCatalog] = useState<ModelDefinition[]>(INITIAL_MODEL_CATALOG);
  const [providerStatuses, setProviderStatuses] = useState<ProviderCredentialStatus[]>([]);
  const [ollamaModels, setOllamaModels] = useState<string[]>([]);

  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [voiceModalOpen, setVoiceModalOpen] = useState(false);
  const [pendingWebSearch, setPendingWebSearch] = useState(false);

  // Merge Firestore data cleanly when signed in
  useEffect(() => {
    if (firebaseUser && syncedConversations && syncedConversations.length > 0) {
      setConversations((prev) => {
        const merged = new Map<string, Conversation>();
        for (const c of prev) merged.set(c.id, c);
        for (const c of syncedConversations) merged.set(c.id, c);
        const sorted = Array.from(merged.values()).sort((a, b) => b.updatedAt - a.updatedAt);
        StoreAccess.saveConversations(sorted);
        return sorted;
      });
    }
  }, [firebaseUser, syncedConversations]);

  useEffect(() => {
    if (firebaseUser && syncedProjects && syncedProjects.length > 0) {
      setProjects((prev) => {
        const merged = new Map<string, ProjectFolder>();
        for (const p of prev) merged.set(p.id, p);
        for (const p of syncedProjects) merged.set(p.id, p);
        const list = Array.from(merged.values());
        StoreAccess.saveProjects(list);
        return list;
      });
    }
  }, [firebaseUser, syncedProjects]);

  useEffect(() => {
    if (firebaseUser && syncedLibrary && syncedLibrary.length > 0) {
      setLibraryAssets((prev) => {
        const merged = new Map<string, LibraryAsset>();
        for (const a of prev) merged.set(a.id, a);
        for (const a of syncedLibrary) {
          const existing = merged.get(a.id);
          merged.set(a.id, { ...a, previewUrl: existing?.previewUrl });
        }
        const list = Array.from(merged.values()).sort((a, b) => b.createdAt - a.createdAt);
        StoreAccess.saveLibrary(list);
        return list;
      });
    }
  }, [firebaseUser, syncedLibrary]);

  // Sync theme class on document root
  useEffect(() => {
    if (prefs.theme === 'dark') {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [prefs.theme]);

  // Listen for browser back/forward history changes
  useEffect(() => {
    const onPopState = () => {
      setRoute(normalizeRoute(window.location.pathname));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigate = useCallback((nextRoute: AppRoute) => {
    setRoute(nextRoute);
    if (typeof window !== 'undefined' && window.location.pathname !== nextRoute) {
      window.history.pushState(null, '', nextRoute);
    }
  }, []);

  const fetchCatalog = useCallback(async () => {
    try {
      const res = await fetch('/api/models');
      if (!res.ok) return;
      const json = (await res.json()) as { models?: ModelDefinition[] };
      if (Array.isArray(json.models) && json.models.length > 0) {
        setCatalog(json.models);
      }
    } catch {
      // Keep built-in authentic catalog on transient network error
    }
  }, []);

  const fetchProviderStatuses = useCallback(async () => {
    try {
      const res = await fetch('/api/providers/status', {
        headers: { 'x-astra-session': sessionId },
      });
      if (!res.ok) return;
      const json = (await res.json()) as { providers?: ProviderCredentialStatus[] };
      if (Array.isArray(json.providers)) {
        setProviderStatuses(json.providers);
      }
    } catch {
      // Ignore transient startup race
    }
  }, [sessionId]);

  useEffect(() => {
    fetchCatalog();
    fetchProviderStatuses();
  }, [fetchCatalog, fetchProviderStatuses]);

  // Merge free WebGPU chat models and live Ollama installed models into the unified catalog
  const mergedCatalog = useMemo<ModelDefinition[]>(() => {
    const webGpuModels = getWebGPUChatModels();
    const baseWithWebGpu = [...catalog, ...webGpuModels];
    if (ollamaModels.length === 0) return baseWithWebGpu;
    const existingIds = new Set(
      baseWithWebGpu.filter((m) => m.provider === 'ollama').map((m) => m.apiModelId),
    );
    const dynamicOllama: ModelDefinition[] = ollamaModels
      .filter((name) => !existingIds.has(name))
      .map((name) => ({
        id: `ollama-${name}`,
        apiModelId: name,
        name: `${name} (Ollama)`,
        provider: 'ollama',
        series: 'Ollama Local',
        status: 'active',
        description: `Installed locally on ${prefs.ollamaEndpoint}`,
        modalities: ['text'],
        capabilities: {
          streaming: true,
          thinking: name.includes('r1') || name.includes('qwq'),
          vision: name.includes('vision') || name.includes('llava'),
          tools: false,
          supportsTemperature: true,
          supportsMaxOutputTokens: true,
          contextWindow: 32768,
          maxOutputTokens: 8192,
        },
        pricing: {
          inputPerMillionUsd: 0,
          outputPerMillionUsd: 0,
          freeTierAvailable: true,
          freeTierNote: 'Local inference via Ollama',
        },
        discoveredFromApi: true,
      }));
    return [...baseWithWebGpu, ...dynamicOllama];
  }, [catalog, ollamaModels, prefs.ollamaEndpoint]);

  const activeConversation = useMemo(() => {
    const found = conversations.find((c) => c.id === activeConversationId);
    if (found) return found;
    if (conversations.length > 0) return conversations[0];
    return createConversation(prefs.defaultProvider, prefs.defaultModelId, prefs);
  }, [conversations, activeConversationId, prefs]);

  const convSyncTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const pendingConvSyncRef = useRef<Map<string, Conversation>>(new Map());
  const prefSyncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const convTimers = convSyncTimersRef.current;
    const pendingConvs = pendingConvSyncRef.current;
    return () => {
      convTimers.forEach((t) => clearTimeout(t));
      convTimers.clear();
      pendingConvs.forEach((conv) => {
        void syncConversation(conv).catch(() => undefined);
      });
      pendingConvs.clear();
      if (prefSyncTimerRef.current) {
        clearTimeout(prefSyncTimerRef.current);
        prefSyncTimerRef.current = null;
      }
    };
  }, [syncConversation]);

  const handleUpdatePrefs = (next: UserPreferences) => {
    setPrefs(next);
    StoreAccess.savePreferences(next);
    if (prefSyncTimerRef.current) clearTimeout(prefSyncTimerRef.current);
    prefSyncTimerRef.current = setTimeout(() => {
      prefSyncTimerRef.current = null;
      void syncPreferences(next).catch(() => undefined);
    }, 800);
  };

  const handleUpdateConversation = (updated: Conversation) => {
    setConversations((prev) => {
      const exists = prev.some((c) => c.id === updated.id);
      const nextList = exists
        ? prev.map((c) => (c.id === updated.id ? updated : c))
        : [updated, ...prev];
      const sorted = [...nextList].sort((a, b) => b.updatedAt - a.updatedAt);
      StoreAccess.saveConversations(sorted);
      return sorted;
    });
    setActiveConversationId(updated.id);
    if (updated.messages.length > 0) {
      pendingConvSyncRef.current.set(updated.id, updated);
      const existingTimer = convSyncTimersRef.current.get(updated.id);
      if (existingTimer) clearTimeout(existingTimer);
      const timer = setTimeout(() => {
        convSyncTimersRef.current.delete(updated.id);
        const latest = pendingConvSyncRef.current.get(updated.id);
        pendingConvSyncRef.current.delete(updated.id);
        if (latest) {
          void syncConversation(latest).catch(() => undefined);
        }
      }, 1200);
      convSyncTimersRef.current.set(updated.id, timer);
    }
  };

  const handleNewChat = (options?: {
    webSearch?: boolean;
    provider?: ProviderId;
    modelId?: string;
    projectId?: string;
  }) => {
    const provider = options?.provider ?? prefs.defaultProvider;
    const modelId = options?.modelId ?? prefs.defaultModelId;
    const fresh = createConversation(provider, modelId, prefs, options?.projectId);
    setConversations((prev) => {
      const next = [fresh, ...prev];
      StoreAccess.saveConversations(next);
      return next;
    });
    setActiveConversationId(fresh.id);
    setPendingWebSearch(Boolean(options?.webSearch));
    navigate('/');
  };

  const handleTogglePin = (id: string) => {
    setConversations((prev) => {
      const next = prev.map((c) => (c.id === id ? { ...c, pinned: !c.pinned } : c));
      StoreAccess.saveConversations(next);
      const updated = next.find((c) => c.id === id);
      if (updated) void syncConversation(updated).catch(() => undefined);
      return next;
    });
  };

  const handleDeleteConversation = (id: string) => {
    const pendingTimer = convSyncTimersRef.current.get(id);
    if (pendingTimer) {
      clearTimeout(pendingTimer);
      convSyncTimersRef.current.delete(id);
    }
    pendingConvSyncRef.current.delete(id);
    setConversations((prev) => {
      const remaining = prev.filter((c) => c.id !== id);
      if (remaining.length === 0) {
        const fresh = createConversation(prefs.defaultProvider, prefs.defaultModelId, prefs);
        StoreAccess.saveConversations([fresh]);
        setActiveConversationId(fresh.id);
        return [fresh];
      }
      StoreAccess.saveConversations(remaining);
      if (activeConversationId === id) {
        setActiveConversationId(remaining[0].id);
      }
      return remaining;
    });
    void deleteConversationDoc(id).catch(() => undefined);
  };

  const handleSelectModel = (provider: ProviderId, modelId: string) => {
    handleUpdatePrefs({
      ...prefs,
      defaultProvider: provider,
      defaultModelId: modelId,
    });
    if (activeConversation) {
      handleUpdateConversation({
        ...activeConversation,
        provider,
        modelId,
      });
    }
  };

  const handleToggleSmartRouter = (enabled: boolean, goal?: SmartRouterGoal) => {
    handleUpdatePrefs({
      ...prefs,
      smartRouterEnabled: enabled,
      smartRouterGoal: goal ?? prefs.smartRouterGoal,
    });
  };

  const handleAddLibraryAsset = (asset: LibraryAsset) => {
    setLibraryAssets((prev) => {
      const next = [asset, ...prev];
      StoreAccess.saveLibrary(next);
      return next;
    });
    void syncLibraryAsset(asset).catch(() => undefined);
  };

  const handleDeleteLibraryAsset = (id: string) => {
    setLibraryAssets((prev) => {
      const next = prev.filter((a) => a.id !== id);
      StoreAccess.saveLibrary(next);
      return next;
    });
    void deleteLibraryAssetDoc(id).catch(() => undefined);
  };

  const handleRecordUsage = (record: UsageRecord) => {
    const stamped: UsageRecord = {
      ...record,
      runtimeSessionId: record.runtimeSessionId ?? runtimeSession.id,
    };
    setUsageRecords((prev) => {
      const next = [stamped, ...prev].slice(0, 500);
      StoreAccess.saveUsage(next);
      return next;
    });
  };

  const handleClearUsage = () => {
    setUsageRecords([]);
    StoreAccess.saveUsage([]);
  };

  const handleCreateProject = (proj: ProjectFolder) => {
    setProjects((prev) => {
      const next = [proj, ...prev];
      StoreAccess.saveProjects(next);
      return next;
    });
    void syncProject(proj).catch(() => undefined);
  };

  const handleDeleteProject = (id: string) => {
    setProjects((prev) => {
      const next = prev.filter((p) => p.id !== id);
      StoreAccess.saveProjects(next);
      return next;
    });
    void deleteProjectDoc(id).catch(() => undefined);
  };

  const handleTogglePlugin = (id: string) => {
    setPlugins((prev) => {
      const next = prev.map((p) => (p.id === id ? { ...p, enabled: !p.enabled } : p));
      StoreAccess.savePlugins(next);
      return next;
    });
  };

  const handleUpdatePluginStatus = (id: string, connected: boolean, statusText: string) => {
    setPlugins((prev) => {
      const next = prev.map((p) =>
        p.id === id ? { ...p, connected, enabled: connected, statusText } : p,
      );
      StoreAccess.savePlugins(next);
      return next;
    });
  };

  return (
    <div className="h-screen w-screen overflow-hidden bg-[#090909] text-neutral-100 flex">
      <Sidebar
        currentRoute={route}
        conversations={conversations}
        activeConversationId={activeConversation.id}
        collapsed={sidebarCollapsed}
        mobileOpen={mobileSidebarOpen}
        accessMode={prefs.accessMode}
        guestDisplayName={prefs.guestDisplayName}
        firebaseUser={firebaseUser}
        onSignInGoogle={() => void signInWithGoogle()}
        onSignOut={() => void signOutUser()}
        onNavigate={navigate}
        onNewChat={(opts) => handleNewChat(opts)}
        onSelectConversation={(id) => {
          setActiveConversationId(id);
          navigate('/');
        }}
        onTogglePin={handleTogglePin}
        onDeleteConversation={handleDeleteConversation}
        onToggleCollapse={() => setSidebarCollapsed((v) => !v)}
        onCloseMobile={() => setMobileSidebarOpen(false)}
      />

      <div className="flex-1 min-w-0 flex flex-col h-full bg-[#090909]">
        {/* Minimal Top Header matching the reference layout */}
        <header className="h-14 px-3 sm:px-5 flex items-center justify-between border-b border-white/[0.06] shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => setMobileSidebarOpen(true)}
              aria-label="Open Navigation Menu"
              className="lg:hidden p-2 rounded-lg text-neutral-400 hover:text-white hover:bg-white/[0.07]"
            >
              <Menu className="w-5 h-5" />
            </button>

            {sidebarCollapsed && (
              <button
                type="button"
                onClick={() => setSidebarCollapsed(false)}
                aria-label="Expand Sidebar"
                className="hidden lg:inline-flex p-2 rounded-lg text-neutral-400 hover:text-white hover:bg-white/[0.07]"
              >
                <PanelLeftOpen className="w-4 h-4" />
              </button>
            )}

            <ModelSelector
              catalog={mergedCatalog}
              selectedProvider={activeConversation.provider}
              selectedModelId={activeConversation.modelId}
              smartRouterEnabled={prefs.smartRouterEnabled}
              smartRouterGoal={prefs.smartRouterGoal}
              providerStatuses={providerStatuses}
              ollamaModels={ollamaModels}
              onSelectModel={handleSelectModel}
              onToggleSmartRouter={handleToggleSmartRouter}
            />
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={() => navigate('/translate')}
              className="hidden md:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-medium text-neutral-300 hover:text-white hover:bg-white/[0.06] transition-colors whitespace-nowrap"
            >
              <Languages className="w-3.5 h-3.5 text-neutral-400" />
              <span>Translate</span>
            </button>

            <button
              type="button"
              onClick={() => navigate('/research')}
              className="hidden md:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-medium text-neutral-300 hover:text-white hover:bg-white/[0.06] transition-colors whitespace-nowrap"
            >
              <Compass className="w-3.5 h-3.5 text-neutral-400" />
              <span>Research</span>
            </button>

            <button
              type="button"
              onClick={() => navigate('/gpu-lab')}
              className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-medium text-neutral-300 hover:text-white hover:bg-white/[0.06] transition-colors whitespace-nowrap"
            >
              <Cpu className="w-3.5 h-3.5 text-neutral-400" />
              <span>WebGPU Lab</span>
            </button>

            <button
              type="button"
              onClick={() => navigate('/settings/providers')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-white/10 bg-[#151515] hover:bg-[#1e1e1e] text-xs font-medium text-neutral-200 transition-colors whitespace-nowrap"
            >
              {prefs.accessMode === 'free_cloud' ? (
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
              ) : (
                <KeyRound className="w-3.5 h-3.5 text-blue-400" />
              )}
              <span>
                {prefs.accessMode === 'free_local'
                  ? 'Free Local'
                  : prefs.accessMode === 'free_cloud'
                  ? 'Free Cloud'
                  : 'API Keys'}
              </span>
            </button>
          </div>
        </header>

        {/* Active Page View */}
        <main className="flex-1 min-h-0 flex flex-col overflow-hidden">
          {route === '/apps' && <AppsHubView onNavigate={navigate} />}

          {route === '/council' && (
            <CouncilView
              sessionId={sessionId}
              catalog={mergedCatalog}
              providerStatuses={providerStatuses}
              onNavigate={navigate}
            />
          )}

          {route === '/' && (
            <ChatView
              sessionId={sessionId}
              conversation={activeConversation}
              catalog={mergedCatalog}
              projects={projects}
              providerStatuses={providerStatuses}
              accessMode={prefs.accessMode}
              allowPaidFallback={prefs.allowPaidFallback}
              smartRouterEnabled={prefs.smartRouterEnabled}
              smartRouterGoal={prefs.smartRouterGoal}
              ollamaEndpoint={prefs.ollamaEndpoint}
              gpuPerformanceMode={prefs.gpuPerformanceMode}
              gpuAutoFailover={prefs.gpuAutoFailover}
              onChangeGpuPerformanceMode={(mode) =>
                handleUpdatePrefs({ ...prefs, gpuPerformanceMode: mode })
              }
              initialWebSearch={pendingWebSearch}
              onUpdateConversation={handleUpdateConversation}
              onAddLibraryAsset={handleAddLibraryAsset}
              onRecordUsage={handleRecordUsage}
              onOpenVoiceLive={() => setVoiceModalOpen(true)}
              onOpenImagesStudio={() => navigate('/images')}
            />
          )}

          {route === '/models' && (
            <ModelsExplorerView
              catalog={mergedCatalog}
              onUseModelInChat={(provider, modelId) => {
                handleSelectModel(provider, modelId);
                navigate('/');
              }}
              onRefreshModels={fetchCatalog}
            />
          )}

          {route === '/gpu-lab' && (
            <WebGPULabView
              performanceMode={prefs.gpuPerformanceMode}
              autoFailover={prefs.gpuAutoFailover}
              ollamaEndpoint={prefs.ollamaEndpoint}
              sessionId={sessionId}
              onChangePerformanceMode={(mode) =>
                handleUpdatePrefs({ ...prefs, gpuPerformanceMode: mode })
              }
              onChangeAutoFailover={(enabled) =>
                handleUpdatePrefs({ ...prefs, gpuAutoFailover: enabled })
              }
              onUseInChat={(provider, modelId) => {
                handleSelectModel(provider, modelId);
                navigate('/');
              }}
            />
          )}

          {route === '/ollama' && (
            <OllamaLocalView
              endpoint={prefs.ollamaEndpoint}
              onChangeEndpoint={(ep) => handleUpdatePrefs({ ...prefs, ollamaEndpoint: ep })}
              onSyncOllamaModels={setOllamaModels}
              onUseInChat={(provider, modelId) => {
                handleSelectModel(provider, modelId);
                navigate('/');
              }}
            />
          )}

          {route === '/images' && (
            <ImagesStudioView sessionId={sessionId} onAddAsset={handleAddLibraryAsset} />
          )}

          {route === '/translate' && <LiveTranslateView />}

          {route === '/docs' && (
            <DocumentAnalysisView sessionId={sessionId} onAddAsset={handleAddLibraryAsset} />
          )}

          {route === '/research' && (
            <DeepResearchView
              sessionId={sessionId}
              savedReports={syncedResearch}
              onSaveReport={(rep) => void syncResearchReport(rep).catch(() => undefined)}
            />
          )}

          {route === '/search' && (
            <SmartSearchView
              sessionId={sessionId}
              conversations={conversations}
              libraryAssets={libraryAssets}
              onSelectConversation={(id) => {
                setActiveConversationId(id);
                navigate('/');
              }}
            />
          )}

          {route === '/projects' && (
            <ProjectsView
              projects={projects}
              conversations={conversations}
              catalog={mergedCatalog}
              onCreateProject={handleCreateProject}
              onDeleteProject={handleDeleteProject}
              onStartProjectChat={(proj) =>
                handleNewChat({
                  provider: proj.defaultProvider,
                  modelId: proj.defaultModelId,
                  projectId: proj.id,
                })
              }
            />
          )}

          {route === '/library' && (
            <LibraryView
              sessionId={sessionId}
              assets={libraryAssets}
              conversations={conversations}
              onDeleteAsset={handleDeleteLibraryAsset}
            />
          )}

          {route === '/plugins' && (
            <PluginsView
              plugins={plugins}
              onTogglePlugin={handleTogglePlugin}
              onUpdatePluginStatus={handleUpdatePluginStatus}
            />
          )}

          {(route === '/settings' ||
            route === '/settings/providers' ||
            route === '/settings/usage') && (
            <SettingsViews
              route={route}
              sessionId={sessionId}
              runtimeSessionId={runtimeSession.id}
              sessionStartedAt={runtimeSession.startedAt}
              prefs={prefs}
              providerStatuses={providerStatuses}
              usageRecords={usageRecords}
              onUpdatePrefs={handleUpdatePrefs}
              onRefreshStatuses={async () => {
                await Promise.all([fetchProviderStatuses(), fetchCatalog()]);
              }}
              onNavigate={navigate}
              onClearUsage={handleClearUsage}
            />
          )}
        </main>

        <nav aria-label="Navigasi utama mobile" className="lg:hidden h-[68px] shrink-0 border-t border-white/[0.06] bg-[#090909] px-5 flex items-center justify-around pb-[env(safe-area-inset-bottom)]">
          {[
            { label: 'Beranda', route: '/' as AppRoute, icon: Home },
            { label: 'Model', route: '/models' as AppRoute, icon: Sparkles },
            { label: 'Gambar', route: '/images' as AppRoute, icon: ImageIcon },
            { label: 'Aplikasi', route: '/apps' as AppRoute, icon: Grid2X2 },
          ].map((item) => {
            const Icon = item.icon;
            const active = route === item.route || (item.route === '/apps' && route === '/council');
            return (
              <button
                key={item.route}
                type="button"
                aria-label={item.label}
                aria-current={active ? 'page' : undefined}
                onClick={() => navigate(item.route)}
                className={`flex h-11 min-w-14 flex-col items-center justify-center gap-1 rounded-full px-3 transition-colors ${active ? 'bg-[#242424] text-white' : 'text-neutral-500 hover:text-neutral-200'}`}
              >
                <Icon className="h-5 w-5" />
                <span className="text-[9px]">{item.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      <VoiceLiveModal open={voiceModalOpen} onClose={() => setVoiceModalOpen(false)} />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <FirebaseProvider>
        <AstraWorkspace />
      </FirebaseProvider>
    </ErrorBoundary>
  );
}
