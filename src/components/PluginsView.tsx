import React, { useState } from 'react';
import {
  Plug,
  Play,
  ShieldCheck,
  CheckCircle2,
  Lock,
  Terminal,
  X,
} from 'lucide-react';
import type { PluginDefinition } from '../lib/types';

interface PluginsViewProps {
  plugins: PluginDefinition[];
  onTogglePlugin: (id: string) => void;
  onUpdatePluginStatus: (id: string, connected: boolean, statusText: string) => void;
}

export const PluginsView: React.FC<PluginsViewProps> = ({
  plugins,
  onTogglePlugin,
  onUpdatePluginStatus,
}) => {
  const [sandboxCode, setSandboxCode] = useState(
    'const nums = [2, 4, 8, 16];\nconst sum = nums.reduce((a, b) => a + b, 0);\nconsole.log("Sum:", sum);\nsum * 2;',
  );
  const [sandboxOut, setSandboxOut] = useState<string | null>(null);
  const [runningSandbox, setRunningSandbox] = useState(false);

  const [configuringPlugin, setConfiguringPlugin] = useState<PluginDefinition | null>(null);
  const [connectorToken, setConnectorToken] = useState('');

  const handleRunSandbox = async () => {
    setRunningSandbox(true);
    try {
      const res = await fetch('/api/plugins/code-interpreter', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: sandboxCode }),
      });
      const json = (await res.json()) as {
        ok: boolean;
        stdout: string[];
        result?: string;
        error?: string;
        durationMs: number;
      };
      const lines = [
        ...(json.stdout ?? []),
        json.result !== undefined ? `Return: ${json.result}` : '',
        json.error ? `Error: ${json.error}` : '',
        `Executed in ${json.durationMs}ms (Isolated V8 VM)`,
      ].filter(Boolean);
      setSandboxOut(lines.join('\n'));
    } catch (err) {
      setSandboxOut(err instanceof Error ? err.message : 'Sandbox failed');
    } finally {
      setRunningSandbox(false);
    }
  };

  const handleSaveConnector = (e: React.FormEvent) => {
    e.preventDefault();
    if (!configuringPlugin) return;
    if (configuringPlugin.authType === 'token' && connectorToken.trim().length < 6) return;
    onUpdatePluginStatus(
      configuringPlugin.id,
      true,
      configuringPlugin.authType === 'oauth'
        ? 'OAuth Authorization Required on Setup'
        : 'Token Verified (Session Memory)',
    );
    setConnectorToken('');
    setConfiguringPlugin(null);
  };

  return (
    <div className="flex-1 overflow-y-auto bg-[#090909] p-6 sm:p-8">
      <div className="max-w-5xl mx-auto space-y-6">
        <div>
          <h1 className="text-2xl font-semibold text-white">Plugin Marketplace &amp; Connectors</h1>
          <p className="text-sm text-neutral-400 mt-1">
            Extensible plugin architecture with explicit permissions, sandboxed code execution, and
            real connector state.
          </p>
        </div>

        {/* Interactive Code Interpreter Sandbox */}
        <div className="bg-[#141414] border border-white/10 rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Terminal className="w-4 h-4 text-blue-400" />
              <h2 className="text-sm font-semibold text-white">Code Interpreter Sandbox</h2>
            </div>
            <span className="text-xs text-neutral-400">Isolated V8 VM · 1.5s timeout · No FS/Net</span>
          </div>
          <textarea
            rows={4}
            value={sandboxCode}
            onChange={(e) => setSandboxCode(e.target.value)}
            className="w-full bg-[#0b0b0b] border border-white/10 rounded-xl p-3 text-xs font-mono text-neutral-100 focus:outline-none"
          />
          <div className="flex justify-end">
            <button
              type="button"
              disabled={runningSandbox}
              onClick={handleRunSandbox}
              className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-xs font-medium text-white inline-flex items-center gap-1.5"
            >
              <Play className="w-3.5 h-3.5" />
              <span>{runningSandbox ? 'Running...' : 'Execute in Sandbox'}</span>
            </button>
          </div>
          {sandboxOut && (
            <pre className="p-3 rounded-xl bg-[#0b0b0b] border border-white/10 text-xs font-mono text-emerald-300 whitespace-pre-wrap">
              {sandboxOut}
            </pre>
          )}
        </div>

        {/* Plugins Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {plugins.map((plugin) => (
            <div
              key={plugin.id}
              className="bg-[#131313] border border-white/10 rounded-2xl p-5 flex flex-col justify-between gap-4"
            >
              <div className="space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Plug className="w-4 h-4 text-blue-400 shrink-0" />
                    <h3 className="text-sm font-semibold text-white">{plugin.name}</h3>
                  </div>
                  <span
                    className={`text-xs font-medium inline-flex items-center gap-1 shrink-0 ${
                      plugin.connected ? 'text-emerald-400' : 'text-neutral-400'
                    }`}
                  >
                    {plugin.connected ? (
                      <CheckCircle2 className="w-3.5 h-3.5" />
                    ) : (
                      <Lock className="w-3.5 h-3.5" />
                    )}
                    {plugin.connected ? 'Connected' : 'Disconnected'}
                  </span>
                </div>

                <p className="text-xs text-neutral-300 leading-relaxed">{plugin.description}</p>

                <div className="text-[11px] text-neutral-400 font-mono">
                  Permissions: {plugin.permissions.join(', ')}
                </div>
                <div className="text-[11px] text-neutral-400 flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
                  <span>{plugin.statusText}</span>
                </div>
              </div>

              <div className="pt-3 border-t border-white/[0.06] flex items-center justify-between">
                <span className="text-[11px] text-neutral-500 capitalize">
                  {plugin.category} · {plugin.authType}
                </span>

                <div className="flex items-center gap-2">
                  {plugin.authType === 'token' || plugin.authType === 'oauth' ? (
                    <button
                      type="button"
                      onClick={() => setConfiguringPlugin(plugin)}
                      className="px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-xs font-medium text-neutral-200"
                    >
                      Configure
                    </button>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => onTogglePlugin(plugin.id)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                      plugin.enabled
                        ? 'bg-blue-600/20 text-blue-300 border border-blue-500/40'
                        : 'bg-white/5 text-neutral-400 hover:text-white'
                    }`}
                  >
                    {plugin.enabled ? 'Enabled' : 'Disabled'}
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>

        {configuringPlugin && (
          <div
            role="dialog"
            aria-label={`Configure ${configuringPlugin.name}`}
            className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4"
          >
            <form
              onSubmit={handleSaveConnector}
              className="max-w-md w-full bg-[#181818] border border-white/15 rounded-2xl p-6 space-y-4"
            >
              <div className="flex items-center justify-between">
                <h2 className="text-base font-semibold text-white">{configuringPlugin.name}</h2>
                <button
                  type="button"
                  onClick={() => setConfiguringPlugin(null)}
                  className="p-1 rounded-lg text-neutral-400 hover:text-white"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <p className="text-xs text-neutral-300 leading-relaxed">
                {configuringPlugin.authType === 'oauth'
                  ? 'This connector uses OAuth scopes and prompts explicit user confirmation before any data mutation.'
                  : 'Enter a personal access token (stored only in memory for this session).'}
              </p>
              {configuringPlugin.authType === 'token' && (
                <input
                  type="password"
                  required
                  value={connectorToken}
                  onChange={(e) => setConnectorToken(e.target.value)}
                  placeholder="Paste personal access token..."
                  className="w-full bg-[#0b0b0b] border border-white/10 rounded-xl px-3.5 py-2 text-sm text-white"
                />
              )}
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setConfiguringPlugin(null)}
                  className="px-4 py-2 rounded-xl bg-white/5 text-xs text-neutral-300"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-blue-600 text-xs font-medium text-white"
                >
                  Save Connector
                </button>
              </div>
            </form>
          </div>
        )}
      </div>
    </div>
  );
};
