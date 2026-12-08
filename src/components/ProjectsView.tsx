import React, { useState } from 'react';
import { FolderPlus, FolderKanban, MessageSquarePlus, Trash2 } from 'lucide-react';
import type { Conversation, ModelDefinition, ProjectFolder, ProviderId } from '../lib/types';

interface ProjectsViewProps {
  projects: ProjectFolder[];
  conversations: Conversation[];
  catalog: ModelDefinition[];
  onCreateProject: (proj: ProjectFolder) => void;
  onDeleteProject: (id: string) => void;
  onStartProjectChat: (proj: ProjectFolder) => void;
}

export const ProjectsView: React.FC<ProjectsViewProps> = ({
  projects,
  conversations,
  catalog,
  onCreateProject,
  onDeleteProject,
  onStartProjectChat,
}) => {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [systemInstruction, setSystemInstruction] = useState('');
  const [modelKey, setModelKey] = useState('gemini::gemini-4-hydrogen');

  const activeModels = catalog.filter((m) => m.status === 'active');

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    const [provider, modelId] = modelKey.split('::');
    onCreateProject({
      id: `proj_${Date.now()}`,
      name: name.trim(),
      description: description.trim() || 'Custom AI workspace folder',
      systemInstruction:
        systemInstruction.trim() || 'Be clear, accurate, and concise.',
      defaultProvider: (provider as ProviderId) || 'gemini',
      defaultModelId: modelId || 'gemini-4-hydrogen',
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });
    setName('');
    setDescription('');
    setSystemInstruction('');
  };

  return (
    <div className="flex-1 overflow-y-auto bg-[#090909] p-6 sm:p-8">
      <div className="max-w-5xl mx-auto space-y-6">
        <div>
          <h1 className="text-2xl font-semibold text-white">AI Projects</h1>
          <p className="text-sm text-neutral-400 mt-1">
            Organize conversations with dedicated system instructions and default model bindings.
          </p>
        </div>

        <form
          onSubmit={handleCreate}
          className="bg-[#141414] border border-white/10 rounded-2xl p-5 space-y-3"
        >
          <div className="text-sm font-semibold text-white flex items-center gap-2">
            <FolderPlus className="w-4 h-4 text-blue-400" />
            <span>Create Project Folder</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Project name (e.g. TypeScript Refactor)"
              className="bg-[#0b0b0b] border border-white/10 rounded-xl px-3.5 py-2 text-sm text-white placeholder-neutral-500"
            />
            <select
              aria-label="Default project model"
              value={modelKey}
              onChange={(e) => setModelKey(e.target.value)}
              className="bg-[#0b0b0b] border border-white/10 rounded-xl px-3.5 py-2 text-sm text-white"
            >
              {activeModels.map((m) => (
                <option key={`${m.provider}::${m.apiModelId}`} value={`${m.provider}::${m.apiModelId}`}>
                  {m.provider.toUpperCase()} · {m.name}
                </option>
              ))}
            </select>
          </div>
          <input
            type="text"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Short description..."
            className="w-full bg-[#0b0b0b] border border-white/10 rounded-xl px-3.5 py-2 text-sm text-white placeholder-neutral-500"
          />
          <textarea
            rows={2}
            value={systemInstruction}
            onChange={(e) => setSystemInstruction(e.target.value)}
            placeholder="Custom system instructions applied to all chats in this project..."
            className="w-full bg-[#0b0b0b] border border-white/10 rounded-xl px-3.5 py-2 text-sm text-white placeholder-neutral-500"
          />
          <div className="flex justify-end">
            <button
              type="submit"
              className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-xs font-medium text-white"
            >
              Create Project
            </button>
          </div>
        </form>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {projects.map((proj) => {
            const linkedCount = conversations.filter((c) => c.projectId === proj.id).length;
            return (
              <div
                key={proj.id}
                className="bg-[#131313] border border-white/10 rounded-2xl p-5 flex flex-col justify-between gap-4"
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <FolderKanban className="w-4 h-4 text-blue-400 shrink-0" />
                      <h2 className="text-base font-semibold text-white">{proj.name}</h2>
                    </div>
                    <button
                      type="button"
                      onClick={() => onDeleteProject(proj.id)}
                      aria-label={`Delete project ${proj.name}`}
                      className="p-1.5 rounded-lg text-neutral-400 hover:text-red-400 hover:bg-white/5"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <p className="text-xs text-neutral-300">{proj.description}</p>
                  <div className="text-[11px] text-neutral-400 font-mono">
                    Default: {proj.defaultModelId} · {linkedCount} chat(s)
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onStartProjectChat(proj)}
                  className="w-full py-2 px-3 rounded-xl bg-white/5 hover:bg-white/10 text-xs font-medium text-white inline-flex items-center justify-center gap-2"
                >
                  <MessageSquarePlus className="w-3.5 h-3.5" />
                  <span>New Chat in Project</span>
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
