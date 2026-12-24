import React, { useState } from 'react';
import {
  SquarePen,
  Search,
  Image as ImageIcon,
  FolderKanban,
  BookOpen,
  Cpu,
  Globe,
  Plug,
  Settings,
  KeyRound,
  Server,
  Sparkles,
  PanelLeftClose,
  Pin,
  Trash2,
  MessageSquare,
  X,
  BarChart3,
  Languages,
  FileSpreadsheet,
  Compass,
  Sparkles as MatchSparkles,
  LogIn,
  LogOut,
  CloudCheck,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import type { AccessMode, Conversation } from '../lib/types';
import type { AppRoute } from '../lib/storage/store';
import { ASTRA_DEVELOPER_PROFILE } from '../lib/platformMeta';

interface SidebarProps {
  currentRoute: AppRoute;
  conversations: Conversation[];
  activeConversationId: string;
  collapsed: boolean;
  mobileOpen: boolean;
  accessMode: AccessMode;
  guestDisplayName: string;
  firebaseUser: User | null;
  onSignInGoogle: () => void;
  onSignOut: () => void;
  onNavigate: (route: AppRoute) => void;
  onNewChat: (options?: { webSearch?: boolean }) => void;
  onSelectConversation: (id: string) => void;
  onTogglePin: (id: string) => void;
  onDeleteConversation: (id: string) => void;
  onToggleCollapse: () => void;
  onCloseMobile: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  currentRoute,
  conversations,
  activeConversationId,
  collapsed,
  mobileOpen,
  accessMode,
  guestDisplayName,
  firebaseUser,
  onSignInGoogle,
  onSignOut,
  onNavigate,
  onNewChat,
  onSelectConversation,
  onTogglePin,
  onDeleteConversation,
  onToggleCollapse,
  onCloseMobile,
}) => {
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);

  const pinnedChats = conversations.filter((c) => c.pinned);
  const recentChats = conversations.filter((c) => !c.pinned);

  const filteredSearchChats = searchQuery.trim()
    ? conversations.filter(
        (c) =>
          c.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
          c.messages.some((m) => m.content.toLowerCase().includes(searchQuery.toLowerCase())),
      )
    : conversations;

  const navItems: Array<{
    id: string;
    label: string;
    icon: React.ReactNode;
    active: boolean;
    onClick: () => void;
  }> = [
    {
      id: 'new-chat',
      label: 'Obrolan baru',
      icon: <SquarePen className="w-4 h-4 shrink-0" />,
      active: currentRoute === '/' && conversations.find((c) => c.id === activeConversationId)?.messages.length === 0,
      onClick: () => {
        onNewChat();
        onCloseMobile();
      },
    },
    {
      id: 'search-chats',
      label: 'Cari obrolan',
      icon: <Search className="w-4 h-4 shrink-0" />,
      active: searchOpen,
      onClick: () => setSearchOpen(true),
    },
    {
      id: 'images',
      label: 'Gambar',
      icon: <ImageIcon className="w-4 h-4 shrink-0" />,
      active: currentRoute === '/images',
      onClick: () => {
        onNavigate('/images');
        onCloseMobile();
      },
    },
    {
      id: 'projects',
      label: 'Proyek',
      icon: <FolderKanban className="w-4 h-4 shrink-0" />,
      active: currentRoute === '/projects',
      onClick: () => {
        onNavigate('/projects');
        onCloseMobile();
      },
    },
    {
      id: 'library',
      label: 'Pustaka',
      icon: <BookOpen className="w-4 h-4 shrink-0" />,
      active: currentRoute === '/library',
      onClick: () => {
        onNavigate('/library');
        onCloseMobile();
      },
    },
    {
      id: 'models',
      label: 'Model AI',
      icon: <Sparkles className="w-4 h-4 shrink-0" />,
      active: currentRoute === '/models',
      onClick: () => {
        onNavigate('/models');
        onCloseMobile();
      },
    },
    {
      id: 'web-search',
      label: 'Cari di web',
      icon: <Globe className="w-4 h-4 shrink-0" />,
      active: false,
      onClick: () => {
        onNewChat({ webSearch: true });
        onCloseMobile();
      },
    },
    {
      id: 'plugins',
      label: 'Plugin',
      icon: <Plug className="w-4 h-4 shrink-0" />,
      active: currentRoute === '/plugins',
      onClick: () => {
        onNavigate('/plugins');
        onCloseMobile();
      },
    },
    {
      id: 'settings',
      label: 'Pengaturan',
      icon: <Settings className="w-4 h-4 shrink-0" />,
      active: currentRoute.startsWith('/settings'),
      onClick: () => {
        onNavigate('/settings');
        onCloseMobile();
      },
    },
    {
      id: 'ollama',
      label: 'Ollama AI Lokal',
      icon: <Server className="w-4 h-4 shrink-0" />,
      active: currentRoute === '/ollama',
      onClick: () => {
        onNavigate('/ollama');
        onCloseMobile();
      },
    },
    {
      id: 'gpu-lab',
      label: 'WebGPU AI Lab',
      icon: <Cpu className="w-4 h-4 shrink-0" />,
      active: currentRoute === '/gpu-lab',
      onClick: () => {
        onNavigate('/gpu-lab');
        onCloseMobile();
      },
    },
    {
      id: 'live-translate',
      label: 'Live Translate',
      icon: <Languages className="w-4 h-4 shrink-0" />,
      active: currentRoute === '/translate',
      onClick: () => {
        onNavigate('/translate');
        onCloseMobile();
      },
    },
    {
      id: 'analyze-docs',
      label: 'Analyze Docs',
      icon: <FileSpreadsheet className="w-4 h-4 shrink-0" />,
      active: currentRoute === '/docs',
      onClick: () => {
        onNavigate('/docs');
        onCloseMobile();
      },
    },
    {
      id: 'deep-research',
      label: 'Deep Research',
      icon: <Compass className="w-4 h-4 shrink-0" />,
      active: currentRoute === '/research',
      onClick: () => {
        onNavigate('/research');
        onCloseMobile();
      },
    },
    {
      id: 'smart-search',
      label: 'Smart Search',
      icon: <MatchSparkles className="w-4 h-4 shrink-0" />,
      active: currentRoute === '/search',
      onClick: () => {
        onNavigate('/search');
        onCloseMobile();
      },
    },
  ];

  const accessModeLabel =
    accessMode === 'free_local'
      ? 'Free Local'
      : accessMode === 'free_cloud'
      ? 'Free Cloud'
      : 'Personal API Keys';

  const sidebarContent = (
    <aside
      aria-label="ASTRA AI 6 Sidebar Navigation"
      className="h-full w-[318px] max-w-[86vw] bg-[#080808] border-r border-white/[0.06] flex flex-col select-none"
    >
      {/* Top Brand Header matching reference */}
      <div className="h-14 px-3.5 flex items-center justify-between shrink-0">
        <button
          type="button"
          onClick={() => {
            onNavigate('/');
            onCloseMobile();
          }}
          className="flex items-center gap-2.5 text-left group whitespace-nowrap shrink-0"
        >
          <span className="w-7 h-7 rounded-lg bg-white text-[#090909] flex items-center justify-center font-display font-bold text-xs tracking-tight shrink-0">
            A6
          </span>
          <span className="font-display font-semibold text-[15px] tracking-tight text-white">
            ASTRA AI 6
          </span>
        </button>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setSearchOpen(true)}
            aria-label="Search Chats"
            className="p-2 rounded-lg text-neutral-400 hover:text-white hover:bg-white/[0.07] transition-colors"
          >
            <Search className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => {
              if (mobileOpen) onCloseMobile();
              else onToggleCollapse();
            }}
            aria-label="Toggle Sidebar"
            className="p-2 rounded-lg text-neutral-400 hover:text-white hover:bg-white/[0.07] transition-colors"
          >
            <PanelLeftClose className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Scrollable Navigation + Chat History */}
      <div className="flex-1 overflow-y-auto px-2 pb-2 space-y-4">
        <nav className="space-y-0.5" aria-label="Primary Features">
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={item.onClick}
              className={`w-full flex items-center gap-3 px-3 py-1.5 rounded-xl text-[13px] font-medium transition-colors whitespace-nowrap ${
                item.active
                  ? 'bg-[#242424] text-white'
                  : 'text-neutral-300 hover:bg-white/[0.06] hover:text-white'
              }`}
            >
              <span className="text-neutral-400">{item.icon}</span>
              <span className="truncate">{item.label}</span>
            </button>
          ))}
        </nav>
        {pinnedChats.length > 0 && (
          <div>
            <div className="px-3 mb-1.5 text-[11px] font-medium text-neutral-500">
              Disematkan
            </div>
            <div className="space-y-0.5">
              {pinnedChats.map((chat) => (
                <ConversationRow
                  key={chat.id}
                  chat={chat}
                  active={currentRoute === '/' && chat.id === activeConversationId}
                  onSelect={() => {
                    onSelectConversation(chat.id);
                    onNavigate('/');
                    onCloseMobile();
                  }}
                  onTogglePin={() => onTogglePin(chat.id)}
                  onDelete={() => onDeleteConversation(chat.id)}
                />
              ))}
            </div>
          </div>
        )}

        <div>
          <div className="px-3 mb-1.5 text-[11px] font-medium text-neutral-500">
            Terbaru
          </div>
          {recentChats.length === 0 ? (
            <div className="px-3 py-2 text-xs text-neutral-500">
              Belum ada percakapan terbaru.
            </div>
          ) : (
            <div className="space-y-0.5">
              {recentChats.map((chat) => (
                <ConversationRow
                  key={chat.id}
                  chat={chat}
                  active={currentRoute === '/' && chat.id === activeConversationId}
                  onSelect={() => {
                    onSelectConversation(chat.id);
                    onNavigate('/');
                    onCloseMobile();
                  }}
                  onTogglePin={() => onTogglePin(chat.id)}
                  onDelete={() => onDeleteConversation(chat.id)}
                />
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Account & Mode Footer */}
      <div className="relative p-2.5 border-t border-white/[0.06] space-y-2 shrink-0">
        {profileMenuOpen && (
          <div role="menu" aria-label="Account menu" className="absolute bottom-full left-1 right-1 mb-2 rounded-2xl border border-white/10 bg-[#252525] shadow-2xl p-3 z-40">
            <div className="flex items-center gap-2.5 px-2 py-2 mb-2 border-b border-white/10">
              <div className="w-8 h-8 rounded-full bg-gradient-to-br from-blue-500 to-indigo-600 text-white text-xs font-semibold flex items-center justify-center">
                {(firebaseUser?.displayName || guestDisplayName).slice(0, 2).toUpperCase()}
              </div>
              <div className="min-w-0">
                <div className="text-sm font-medium text-white truncate">{firebaseUser?.displayName || guestDisplayName}</div>
                <div className="text-[11px] text-neutral-400">{firebaseUser ? 'Signed in' : 'Guest workspace'}</div>
              </div>
            </div>
            {[
              { label: 'Personalization', icon: <Settings className="w-4 h-4" />, route: '/settings' as const },
              { label: 'Profile', icon: <CloudCheck className="w-4 h-4" />, route: '/settings' as const },
              { label: 'Pengaturan', icon: <Settings className="w-4 h-4" />, route: '/settings' as const },
              { label: 'AI Providers & Keys', icon: <KeyRound className="w-4 h-4" />, route: '/settings/providers' as const },
              { label: 'Usage', icon: <BarChart3 className="w-4 h-4" />, route: '/settings/usage' as const },
            ].map((item) => (
              <button
                key={item.label}
                type="button"
                role="menuitem"
                onClick={() => {
                  onNavigate(item.route);
                  setProfileMenuOpen(false);
                  onCloseMobile();
                }}
                className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm text-neutral-200 hover:bg-white/10 transition-colors text-left"
              >
                <span className="text-neutral-400">{item.icon}</span>
                {item.label}
              </button>
            ))}
            <div className="border-t border-white/10 mt-2 pt-2">
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setProfileMenuOpen(false);
                  if (firebaseUser) onSignOut();
                  else onSignInGoogle();
                }}
                className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm text-neutral-200 hover:bg-white/10 transition-colors text-left"
              >
                {firebaseUser ? <LogOut className="w-4 h-4 text-neutral-400" /> : <LogIn className="w-4 h-4 text-neutral-400" />}
                {firebaseUser ? 'Sign out' : 'Sign in with Google'}
              </button>
            </div>
          </div>
        )}
        <div className="flex items-center justify-between px-2 py-1.5 rounded-xl hover:bg-white/[0.05] transition-colors">
          <button
            type="button"
            onClick={() => setProfileMenuOpen((value) => !value)}
            aria-expanded={profileMenuOpen}
            aria-haspopup="menu"
            className="flex items-center gap-2.5 min-w-0 text-left flex-1"
          >
            {firebaseUser?.photoURL ? (
              <img
                src={firebaseUser.photoURL}
                alt={firebaseUser.displayName || 'Account'}
                className="w-8 h-8 rounded-full object-cover shrink-0 border border-white/15"
              />
            ) : (
              <div className="w-8 h-8 rounded-full bg-gradient-to-br from-blue-500 to-indigo-600 text-white text-xs font-semibold flex items-center justify-center shrink-0">
                {(firebaseUser?.displayName || guestDisplayName).slice(0, 2).toUpperCase()}
              </div>
            )}
            <div className="min-w-0">
              <div className="text-[13px] font-medium text-white truncate">
                {firebaseUser?.displayName || guestDisplayName}
              </div>
              <div className="text-[11px] text-neutral-400 truncate flex items-center gap-1">
                {firebaseUser ? (
                  <>
                    <CloudCheck className="w-3 h-3 text-emerald-400 shrink-0" />
                    <span className="truncate">{accessModeLabel} · Cloud Sync</span>
                  </>
                ) : (
                  <span>{accessModeLabel} · Guest Sync</span>
                )}
              </div>
            </div>
          </button>
          <button
            type="button"
            onClick={() => {
              onNavigate('/settings/usage');
              onCloseMobile();
            }}
            aria-label="View Usage and Cost"
            className="p-1.5 rounded-lg text-neutral-400 hover:text-white hover:bg-white/10 transition-colors"
          >
            <BarChart3 className="w-4 h-4" />
          </button>
        </div>

        <button
          type="button"
          onClick={() => {
            onNavigate('/settings/providers');
            onCloseMobile();
          }}
          className="w-full py-1.5 px-3 rounded-full border border-white/15 bg-white/[0.03] hover:bg-white/[0.08] text-xs font-medium text-neutral-200 transition-colors whitespace-nowrap"
        >
          Kelola Provider AI & API Keys
        </button>

        <button
          type="button"
          onClick={() => {
            onNavigate('/settings');
            onCloseMobile();
          }}
          aria-label="Developer and Studio Profile"
          className="w-full px-2 py-1 rounded-lg text-[11px] text-neutral-400 hover:text-neutral-200 hover:bg-white/[0.04] transition-colors flex items-center justify-between gap-2"
        >
          <span className="truncate">
            Dev: <span className="text-neutral-200 font-medium">{ASTRA_DEVELOPER_PROFILE.name}</span>
          </span>
          <span className="truncate text-neutral-500">{ASTRA_DEVELOPER_PROFILE.company}</span>
        </button>
      </div>
    </aside>
  );

  return (
    <>
      {/* Desktop Sidebar */}
      {!collapsed && <div className="hidden lg:block h-full shrink-0">{sidebarContent}</div>}

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/70 backdrop-blur-xs"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <div className="relative z-10 h-full">{sidebarContent}</div>
        </div>
      )}

      {/* Search Chats Modal */}
      {searchOpen && (
        <div
          role="dialog"
          aria-label="Search Conversations"
          className="fixed inset-0 z-50 bg-black/75 flex items-start justify-center pt-20 p-4"
        >
          <div className="w-full max-w-lg bg-[#181818] border border-white/10 rounded-2xl shadow-2xl overflow-hidden">
            <div className="flex items-center gap-3 px-4 py-3 border-b border-white/10">
              <Search className="w-4 h-4 text-neutral-400 shrink-0" />
              <input
                type="text"
                autoFocus
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search chat titles or message history..."
                className="flex-1 bg-transparent text-sm text-white placeholder-neutral-500 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => {
                  setSearchOpen(false);
                  setSearchQuery('');
                }}
                aria-label="Close Search"
                className="p-1.5 rounded-lg text-neutral-400 hover:text-white hover:bg-white/10"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="max-h-80 overflow-y-auto p-2 space-y-1">
              {filteredSearchChats.length === 0 ? (
                <div className="py-8 text-center text-xs text-neutral-500">
                  No matching conversations found.
                </div>
              ) : (
                filteredSearchChats.map((chat) => (
                  <button
                    key={chat.id}
                    type="button"
                    onClick={() => {
                      onSelectConversation(chat.id);
                      onNavigate('/');
                      setSearchOpen(false);
                      setSearchQuery('');
                      onCloseMobile();
                    }}
                    className="w-full flex items-center justify-between px-3 py-2.5 rounded-xl hover:bg-white/5 text-left transition-colors"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <MessageSquare className="w-4 h-4 text-neutral-400 shrink-0" />
                      <div className="min-w-0">
                        <div className="text-sm text-neutral-100 truncate">{chat.title}</div>
                        <div className="text-xs text-neutral-500 truncate">
                          {chat.messages.length} messages · {chat.modelId}
                        </div>
                      </div>
                    </div>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
};

const ConversationRow: React.FC<{
  chat: Conversation;
  active: boolean;
  onSelect: () => void;
  onTogglePin: () => void;
  onDelete: () => void;
}> = ({ chat, active, onSelect, onTogglePin, onDelete }) => (
  <div
    className={`group flex items-center justify-between rounded-xl px-2.5 py-1.5 transition-colors ${
      active ? 'bg-[#242424] text-white' : 'text-neutral-300 hover:bg-white/[0.06]'
    }`}
  >
    <button
      type="button"
      onClick={onSelect}
      className="flex items-center gap-2.5 min-w-0 flex-1 text-left py-0.5"
    >
      <MessageSquare className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
      <span className="text-[13px] truncate">{chat.title}</span>
    </button>
    <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity shrink-0">
      <button
        type="button"
        onClick={onTogglePin}
        aria-label={chat.pinned ? `Unpin ${chat.title}` : `Pin ${chat.title}`}
        className={`p-1 rounded-md hover:bg-white/10 ${
          chat.pinned ? 'text-blue-400' : 'text-neutral-400 hover:text-white'
        }`}
      >
        <Pin className="w-3 h-3" />
      </button>
      <button
        type="button"
        onClick={onDelete}
        aria-label={`Delete ${chat.title}`}
        className="p-1 rounded-md text-neutral-400 hover:text-red-400 hover:bg-white/10"
      >
        <Trash2 className="w-3 h-3" />
      </button>
    </div>
  </div>
);
