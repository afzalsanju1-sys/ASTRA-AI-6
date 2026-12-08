import React, { useEffect, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  Compass,
  Play,
  Square,
  ExternalLink,
  Brain,
  CheckCircle2,
  AlertCircle,
  Download,
  Wrench,
} from 'lucide-react';
import type { SavedResearchReport } from '../contexts/FirebaseContext';

interface DeepResearchViewProps {
  sessionId: string;
  savedReports: SavedResearchReport[];
  onSaveReport: (report: SavedResearchReport) => void;
}

interface ResearchPollState {
  interactionId: string;
  status: 'in_progress' | 'completed' | 'failed';
  error?: string;
  fullText: string;
  thoughts: string[];
  toolSteps: Array<{ id: string; type: string; summary: string }>;
  images: Array<{ mimeType: string; dataUrl: string }>;
  citedUrls: string[];
}

export const DeepResearchView: React.FC<DeepResearchViewProps> = ({
  sessionId,
  savedReports,
  onSaveReport,
}) => {
  const [query, setQuery] = useState('');
  const [collaborativePlanning, setCollaborativePlanning] = useState(false);
  const [visualization, setVisualization] = useState(true);
  const [toolMode, setToolMode] = useState<
    'default' | 'google_search' | 'url_context' | 'code_execution'
  >('default');

  const [isRunning, setIsRunning] = useState(false);
  const [awaitingPlanApproval, setAwaitingPlanApproval] = useState(false);
  const [planFeedback, setPlanFeedback] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [pollState, setPollState] = useState<ResearchPollState | null>(null);

  const pollTimerRef = useRef<number | null>(null);
  const activeQueryRef = useRef<string>('');
  const awaitingApprovalRef = useRef<boolean>(false);

  const stopPolling = () => {
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
    setIsRunning(false);
  };

  useEffect(() => {
    return () => stopPolling();
  }, []);

  const beginPoll = (interactionId: string, originalQuery: string, isPlanPhase: boolean) => {
    stopPolling();
    setIsRunning(true);
    awaitingApprovalRef.current = isPlanPhase;

    const checkStatus = async () => {
      try {
        const res = await fetch(`/api/research/${encodeURIComponent(interactionId)}`, {
          headers: { 'x-astra-session': sessionId },
        });
        const json = (await res.json()) as Partial<ResearchPollState> & { error?: string };

        if (!res.ok) {
          stopPolling();
          setErrorMsg(json.error || `Research polling failed (${res.status}).`);
          return;
        }

        const nextState: ResearchPollState = {
          interactionId: json.interactionId || interactionId,
          status: (json.status || 'in_progress') as ResearchPollState['status'],
          error: json.error,
          fullText: json.fullText || '',
          thoughts: json.thoughts || [],
          toolSteps: json.toolSteps || [],
          images: json.images || [],
          citedUrls: json.citedUrls || [],
        };
        setPollState(nextState);

        if (nextState.status === 'completed') {
          stopPolling();
          if (awaitingApprovalRef.current) {
            setAwaitingPlanApproval(true);
          } else {
            setAwaitingPlanApproval(false);
            onSaveReport({
              id: nextState.interactionId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128),
              interactionId: nextState.interactionId,
              query: originalQuery,
              status: 'completed',
              reportText: nextState.fullText,
            });
          }
        } else if (nextState.status === 'failed') {
          stopPolling();
          setErrorMsg(nextState.error || 'Deep Research interaction failed.');
        }
      } catch (err) {
        stopPolling();
        setErrorMsg(err instanceof Error ? err.message : 'Polling network error.');
      }
    };

    void checkStatus();
    pollTimerRef.current = window.setInterval(() => {
      void checkStatus();
    }, 3500);
  };

  const startResearch = async (opts?: {
    promptOverride?: string;
    previousInteractionId?: string;
    planPhase?: boolean;
  }) => {
    const promptToRun = (opts?.promptOverride ?? query).trim();
    if (!promptToRun) {
      setErrorMsg('Enter a topic or question to research.');
      return;
    }

    const planMode = opts?.planPhase ?? collaborativePlanning;
    if (!opts?.previousInteractionId) {
      activeQueryRef.current = promptToRun;
      setPollState(null);
    }

    setErrorMsg('');
    setAwaitingPlanApproval(false);
    setIsRunning(true);

    try {
      const res = await fetch('/api/research/start', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-astra-session': sessionId,
        },
        body: JSON.stringify({
          query: promptToRun,
          previousInteractionId: opts?.previousInteractionId,
          collaborativePlanning: planMode,
          visualization,
          toolMode,
        }),
      });
      const json = (await res.json()) as {
        interactionId?: string;
        status?: string;
        error?: string;
      };

      if (!res.ok || !json.interactionId) {
        setIsRunning(false);
        setErrorMsg(json.error || `Could not start Deep Research (${res.status}).`);
        return;
      }

      setPollState((prev) => ({
        interactionId: json.interactionId!,
        status: 'in_progress',
        fullText: prev?.fullText ?? '',
        thoughts: prev?.thoughts ?? [],
        toolSteps: prev?.toolSteps ?? [],
        images: prev?.images ?? [],
        citedUrls: prev?.citedUrls ?? [],
      }));

      beginPoll(json.interactionId, activeQueryRef.current, planMode);
    } catch (err) {
      setIsRunning(false);
      setErrorMsg(err instanceof Error ? err.message : 'Network error starting Deep Research.');
    }
  };

  const exportMarkdown = () => {
    if (!pollState?.fullText) return;
    const blob = new Blob([pollState.fullText], { type: 'text/markdown' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `astra-deep-research-${Date.now()}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="flex-1 overflow-y-auto bg-[#090909] p-6 sm:p-8">
      <div className="max-w-5xl mx-auto space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold text-white flex items-center gap-2.5">
              <Compass className="w-6 h-6 text-blue-400" />
              <span>Autonomous Deep Research</span>
            </h1>
            <p className="text-sm text-neutral-400 mt-1">
              Multi-step autonomous web research, synthesis, and cited technical reporting powered by Gemini Deep Research.
            </p>
          </div>
          <div className="text-xs font-mono text-neutral-400 bg-[#141414] border border-white/10 rounded-xl px-3 py-1.5 self-start sm:self-auto">
            deep-research-preview-04-2026
          </div>
        </div>

        {/* Research Launcher */}
        <div className="bg-[#131313] border border-white/10 rounded-2xl p-5 space-y-4">
          <div>
            <label htmlFor="research-query" className="block text-xs text-neutral-400 mb-1.5">
              Research Objective &amp; Output Structure
            </label>
            <textarea
              id="research-query"
              rows={3}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="e.g. Compare frontier open-weight LLM inference architectures in 2026, including throughput benchmarks, memory bandwidth bottlenecks, and verifiable primary citations."
              className="w-full bg-[#0b0b0b] border border-white/10 rounded-xl p-3.5 text-sm text-white placeholder-neutral-500 resize-y"
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-center">
            <label className="flex items-center gap-2.5 text-xs text-neutral-300 bg-[#0d0d0d] border border-white/10 rounded-xl px-3.5 py-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={collaborativePlanning}
                onChange={(e) => setCollaborativePlanning(e.target.checked)}
                className="accent-blue-600"
              />
              <span>Collaborative Planning (Review plan first)</span>
            </label>

            <label className="flex items-center gap-2.5 text-xs text-neutral-300 bg-[#0d0d0d] border border-white/10 rounded-xl px-3.5 py-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={visualization}
                onChange={(e) => setVisualization(e.target.checked)}
                className="accent-blue-600"
              />
              <span>Generate Charts &amp; Visuals</span>
            </label>

            <div>
              <select
                aria-label="Research Tool Scope"
                value={toolMode}
                onChange={(e) => setToolMode(e.target.value as typeof toolMode)}
                className="w-full bg-[#0d0d0d] border border-white/10 rounded-xl px-3.5 py-2.5 text-xs text-white"
              >
                <option value="default">Tools: Auto (Search + URLs + Code)</option>
                <option value="google_search">Google Search Only</option>
                <option value="url_context">URL Context Only</option>
                <option value="code_execution">Code Execution Only</option>
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="text-xs text-neutral-500">
              Runs asynchronously with live step telemetry &amp; source extraction.
            </div>
            <div className="flex items-center gap-2">
              {isRunning ? (
                <button
                  type="button"
                  onClick={stopPolling}
                  className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-500 text-xs font-medium text-white inline-flex items-center gap-2"
                >
                  <Square className="w-3.5 h-3.5 fill-current" />
                  <span>Stop Polling</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void startResearch()}
                  className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-xs font-medium text-white inline-flex items-center gap-2"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  <span>Run Deep Research</span>
                </button>
              )}
            </div>
          </div>

          {errorMsg && (
            <div className="rounded-xl bg-red-500/10 border border-red-500/30 px-4 py-3 text-xs text-red-300 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}
        </div>

        {/* Live Progress / Thoughts / Tool Calls */}
        {pollState && (
          <div className="space-y-5">
            <div className="bg-[#131313] border border-white/10 rounded-2xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 text-sm font-medium text-white">
                  {pollState.status === 'in_progress' ? (
                    <Brain className="w-4 h-4 text-blue-400 animate-pulse" />
                  ) : pollState.status === 'completed' ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                  ) : (
                    <AlertCircle className="w-4 h-4 text-red-400" />
                  )}
                  <span>
                    {pollState.status === 'in_progress'
                      ? 'Deep Research Agent is investigating...'
                      : pollState.status === 'completed'
                      ? awaitingPlanApproval
                        ? 'Research Plan Ready for Review'
                        : 'Research Report Completed'
                      : 'Research Failed'}
                  </span>
                </div>
                <span className="text-[11px] font-mono text-neutral-500">
                  ID: {pollState.interactionId}
                </span>
              </div>

              {pollState.thoughts.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400">
                    Thinking Summaries
                  </div>
                  <div className="space-y-1.5 max-h-40 overflow-y-auto">
                    {pollState.thoughts.map((th, idx) => (
                      <div
                        key={idx}
                        className="text-xs text-neutral-300 bg-[#0c0c0c] border border-white/[0.06] rounded-xl px-3 py-2"
                      >
                        {th}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {pollState.toolSteps.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400">
                    Agent Actions ({pollState.toolSteps.length})
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-36 overflow-y-auto">
                    {pollState.toolSteps.map((step) => (
                      <div
                        key={step.id}
                        className="text-xs text-neutral-300 bg-[#0c0c0c] border border-white/[0.06] rounded-xl px-3 py-2 flex items-center gap-2"
                      >
                        <Wrench className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                        <span className="truncate">{step.summary}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {awaitingPlanApproval && pollState.status === 'completed' && (
                <div className="pt-3 border-t border-white/10 space-y-3">
                  <div className="text-xs font-medium text-blue-300">
                    Approve this research plan to launch full execution, or submit revisions:
                  </div>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      value={planFeedback}
                      onChange={(e) => setPlanFeedback(e.target.value)}
                      placeholder="Optional feedback to refine plan..."
                      className="flex-1 bg-[#0b0b0b] border border-white/10 rounded-xl px-3.5 py-2 text-xs text-white"
                    />
                    {planFeedback.trim() && (
                      <button
                        type="button"
                        onClick={() => {
                          const fb = planFeedback.trim();
                          setPlanFeedback('');
                          void startResearch({
                            promptOverride: fb,
                            previousInteractionId: pollState.interactionId,
                            planPhase: true,
                          });
                        }}
                        className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-medium text-white"
                      >
                        Refine Plan
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        void startResearch({
                          promptOverride: 'Plan looks great. Execute full research now.',
                          previousInteractionId: pollState.interactionId,
                          planPhase: false,
                        })
                      }
                      className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-medium text-white"
                    >
                      Approve &amp; Execute
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Generated Visualizations */}
            {pollState.images.length > 0 && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {pollState.images.map((img, i) => (
                  <div
                    key={i}
                    className="bg-[#131313] border border-white/10 rounded-2xl p-3"
                  >
                    <img
                      src={img.dataUrl}
                      alt={`Research visualization ${i + 1}`}
                      className="w-full rounded-xl object-contain bg-black"
                    />
                  </div>
                ))}
              </div>
            )}

            {/* Full Aggregated Report */}
            {pollState.fullText && (
              <div className="bg-[#131313] border border-white/10 rounded-2xl p-6 space-y-4">
                <div className="flex items-center justify-between border-b border-white/[0.06] pb-3">
                  <div className="text-xs font-semibold uppercase tracking-wider text-neutral-400">
                    Synthesized Research Report
                  </div>
                  <button
                    type="button"
                    onClick={exportMarkdown}
                    className="px-3 py-1 rounded-lg bg-white/5 hover:bg-white/10 text-xs text-neutral-300 inline-flex items-center gap-1.5"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Export Markdown</span>
                  </button>
                </div>

                <div className="prose prose-invert prose-sm max-w-none text-neutral-100 leading-relaxed">
                  <ReactMarkdown remarkPlugins={[remarkGfm]}>{pollState.fullText}</ReactMarkdown>
                </div>

                {pollState.citedUrls.length > 0 && (
                  <div className="pt-4 border-t border-white/10 space-y-2">
                    <div className="text-xs font-semibold text-neutral-300">
                      Cited Sources ({pollState.citedUrls.length})
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {pollState.citedUrls.map((url, idx) => (
                        <a
                          key={idx}
                          href={url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#0d0d0d] border border-white/10 text-xs text-blue-300 hover:border-blue-500/40"
                        >
                          <span className="truncate max-w-[260px]">{url}</span>
                          <ExternalLink className="w-3 h-3 shrink-0" />
                        </a>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Saved Cloud Reports History (when signed in with Firestore) */}
        {savedReports.length > 0 && (
          <div className="bg-[#131313] border border-white/10 rounded-2xl p-5 space-y-3">
            <h2 className="text-sm font-semibold text-white">
              Saved Cloud Research History ({savedReports.length})
            </h2>
            <div className="space-y-2">
              {savedReports.map((rep) => (
                <button
                  key={rep.id}
                  type="button"
                  onClick={() => {
                    stopPolling();
                    setAwaitingPlanApproval(false);
                    setPollState({
                      interactionId: rep.interactionId,
                      status: rep.status,
                      fullText: rep.reportText,
                      thoughts: [],
                      toolSteps: [],
                      images: [],
                      citedUrls: [],
                    });
                  }}
                  className="w-full text-left p-3.5 rounded-xl bg-[#0c0c0c] border border-white/10 hover:border-white/25 transition-colors"
                >
                  <div className="text-xs font-medium text-white truncate">{rep.query}</div>
                  <div className="text-[11px] text-neutral-500 mt-1 font-mono">
                    {rep.status} · {rep.reportText.length.toLocaleString()} chars
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
