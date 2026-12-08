import React, { useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  FileSpreadsheet,
  FileText,
  UploadCloud,
  Sparkles,
  Copy,
  Check,
  Table2,
  MessageSquareText,
  Download,
} from 'lucide-react';
import { detectDocumentMimeType, isBinaryOfficeOrPdf } from '../lib/ai/multimodalUtils';
import type { LibraryAsset } from '../lib/types';

interface DocumentAnalysisViewProps {
  sessionId: string;
  onAddAsset: (asset: LibraryAsset) => void;
}

interface StructuredDocExtract {
  documentTitle?: string;
  documentType?: string;
  executiveSummary?: string;
  keyMetrics?: Array<{ label: string; value: string }>;
  tables?: Array<{ title: string; headers: string[]; rows: string[][] }>;
  actionItems?: string[];
}

export const DocumentAnalysisView: React.FC<DocumentAnalysisViewProps> = ({
  sessionId,
  onAddAsset,
}) => {
  const [selectedFile, setSelectedFile] = useState<{
    name: string;
    mimeType: string;
    size: number;
    base64?: string;
    textContent?: string;
  } | null>(null);
  const [mode, setMode] = useState<'summary' | 'extract' | 'qa'>('summary');
  const [question, setQuestion] = useState('');
  const [extractFocus, setExtractFocus] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [answerMarkdown, setAnswerMarkdown] = useState('');
  const [structuredResult, setStructuredResult] = useState<StructuredDocExtract | null>(null);
  const [copied, setCopied] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleFilePick = async (files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;

    const mimeType = detectDocumentMimeType(file.name, file.type);
    const isBinary = isBinaryOfficeOrPdf(mimeType, file.name);

    setError('');
    setAnswerMarkdown('');
    setStructuredResult(null);

    let base64: string | undefined;
    let textContent: string | undefined;

    if (!isBinary && file.size < 600_000) {
      textContent = await file.text();
    } else {
      const dataUrl = await new Promise<string>((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.readAsDataURL(file);
      });
      base64 = dataUrl.split(',')[1];
    }

    setSelectedFile({
      name: file.name,
      mimeType,
      size: file.size,
      base64,
      textContent,
    });

    onAddAsset({
      id: `doc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: file.name,
      kind: 'document',
      mimeType,
      size: file.size,
      createdAt: Date.now(),
      textSnippet: textContent?.slice(0, 260) ?? `${file.name} (${mimeType})`,
      source: 'upload',
    });
  };

  const handleAnalyze = async () => {
    if (!selectedFile) {
      setError('Upload a .pdf, .docx, .xlsx, or .pptx file first.');
      return;
    }
    if (mode === 'qa' && !question.trim()) {
      setError('Enter a question about the document.');
      return;
    }

    setLoading(true);
    setError('');
    try {
      const res = await fetch('/api/docs/analyze', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-astra-session': sessionId,
        },
        body: JSON.stringify({
          fileName: selectedFile.name,
          mimeType: selectedFile.mimeType,
          fileBase64: selectedFile.base64,
          textContent: selectedFile.textContent,
          mode,
          question: mode === 'qa' ? question : undefined,
          extractFocus: mode === 'extract' ? extractFocus : undefined,
        }),
      });

      const json = (await res.json()) as {
        mode?: string;
        answer?: string;
        structured?: StructuredDocExtract;
        rawText?: string;
        error?: string;
      };

      if (!res.ok) {
        setError(json.error || `Document analysis failed (${res.status})`);
        return;
      }

      if (json.mode === 'extract') {
        setStructuredResult(json.structured ?? null);
        setAnswerMarkdown(json.rawText ?? '');
      } else {
        setStructuredResult(null);
        setAnswerMarkdown(json.answer ?? '');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Network error analyzing document.');
    } finally {
      setLoading(false);
    }
  };

  const copyResult = async () => {
    const content = structuredResult
      ? JSON.stringify(structuredResult, null, 2)
      : answerMarkdown;
    if (!content) return;
    await navigator.clipboard.writeText(content);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const downloadJson = () => {
    if (!structuredResult) return;
    const blob = new Blob([JSON.stringify(structuredResult, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(selectedFile?.name || 'document').replace(/\.[^.]+$/, '')}-extract.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="flex-1 overflow-y-auto bg-[#090909] p-6 sm:p-8">
      <div className="max-w-5xl mx-auto space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold text-white flex items-center gap-2.5">
              <FileSpreadsheet className="w-6 h-6 text-blue-400" />
              <span>Analyze Docs &amp; Files</span>
            </h1>
            <p className="text-sm text-neutral-400 mt-1">
              Upload PDF, Word (.docx), Excel (.xlsx), or PowerPoint (.pptx) files to summarize, extract structured JSON/tables, or run grounded Q&amp;A with Gemini 4 Hydrogen.
            </p>
          </div>
          <div className="text-xs font-mono text-neutral-400 bg-[#141414] border border-white/10 rounded-xl px-3 py-1.5 self-start sm:self-auto">
            gemini-4-hydrogen
          </div>
        </div>

        {/* Upload Zone */}
        <div className="bg-[#131313] border border-white/10 rounded-2xl p-5 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border border-dashed border-white/15 rounded-2xl p-5 bg-[#0d0d0d]">
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="w-11 h-11 rounded-xl bg-blue-600/15 border border-blue-500/30 flex items-center justify-center shrink-0">
                <UploadCloud className="w-5 h-5 text-blue-400" />
              </div>
              <div className="min-w-0">
                {selectedFile ? (
                  <>
                    <div className="text-sm font-medium text-white truncate">
                      {selectedFile.name}
                    </div>
                    <div className="text-xs text-neutral-400 font-mono truncate">
                      {selectedFile.mimeType} · {Math.max(1, Math.round(selectedFile.size / 1024))} KB
                    </div>
                  </>
                ) : (
                  <>
                    <div className="text-sm font-medium text-neutral-200">
                      Select a document to inspect
                    </div>
                    <div className="text-xs text-neutral-500">
                      Supports .pdf, .docx, .xlsx, .pptx, .csv, .md, .txt, and .json
                    </div>
                  </>
                )}
              </div>
            </div>

            <div>
              <input
                ref={fileInputRef}
                type="file"
                accept=".pdf,.docx,.xlsx,.pptx,.txt,.md,.csv,.json"
                onChange={(e) => handleFilePick(e.target.files)}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-medium text-white whitespace-nowrap"
              >
                {selectedFile ? 'Replace File' : 'Choose Document'}
              </button>
            </div>
          </div>

          {/* Mode Tabs */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <button
              type="button"
              onClick={() => setMode('summary')}
              className={`p-3 rounded-xl border text-left transition-colors flex items-center gap-2.5 ${
                mode === 'summary'
                  ? 'bg-blue-600/15 border-blue-500/50 text-white'
                  : 'bg-[#0e0e0e] border-white/10 text-neutral-300 hover:border-white/20'
              }`}
            >
              <FileText className="w-4 h-4 text-blue-400 shrink-0" />
              <div>
                <div className="text-xs font-semibold">Summarize Key Points</div>
                <div className="text-[11px] text-neutral-400">Executive overview &amp; takeaways</div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => setMode('extract')}
              className={`p-3 rounded-xl border text-left transition-colors flex items-center gap-2.5 ${
                mode === 'extract'
                  ? 'bg-blue-600/15 border-blue-500/50 text-white'
                  : 'bg-[#0e0e0e] border-white/10 text-neutral-300 hover:border-white/20'
              }`}
            >
              <Table2 className="w-4 h-4 text-emerald-400 shrink-0" />
              <div>
                <div className="text-xs font-semibold">Extract JSON &amp; Tables</div>
                <div className="text-[11px] text-neutral-400">Metrics, structured schema &amp; rows</div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => setMode('qa')}
              className={`p-3 rounded-xl border text-left transition-colors flex items-center gap-2.5 ${
                mode === 'qa'
                  ? 'bg-blue-600/15 border-blue-500/50 text-white'
                  : 'bg-[#0e0e0e] border-white/10 text-neutral-300 hover:border-white/20'
              }`}
            >
              <MessageSquareText className="w-4 h-4 text-purple-400 shrink-0" />
              <div>
                <div className="text-xs font-semibold">Grounded File Q&amp;A</div>
                <div className="text-[11px] text-neutral-400">Ask specific questions about content</div>
              </div>
            </button>
          </div>

          {mode === 'qa' && (
            <div>
              <label htmlFor="doc-qa-input" className="block text-xs text-neutral-400 mb-1.5">
                Question for Document
              </label>
              <input
                id="doc-qa-input"
                type="text"
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder="e.g. What are the Q4 revenue figures and main contract risks?"
                className="w-full bg-[#0b0b0b] border border-white/10 rounded-xl px-3.5 py-2.5 text-sm text-white placeholder-neutral-500"
              />
            </div>
          )}

          {mode === 'extract' && (
            <div>
              <label htmlFor="doc-extract-focus" className="block text-xs text-neutral-400 mb-1.5">
                Extraction Focus (Optional)
              </label>
              <input
                id="doc-extract-focus"
                type="text"
                value={extractFocus}
                onChange={(e) => setExtractFocus(e.target.value)}
                placeholder="e.g. Financial breakdown by quarter, invoice line items, or slide KPIs"
                className="w-full bg-[#0b0b0b] border border-white/10 rounded-xl px-3.5 py-2.5 text-sm text-white placeholder-neutral-500"
              />
            </div>
          )}

          <div className="flex items-center justify-end gap-3">
            <button
              type="button"
              disabled={loading || !selectedFile}
              onClick={handleAnalyze}
              className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-xs font-medium text-white inline-flex items-center gap-2"
            >
              <Sparkles className={`w-4 h-4 ${loading ? 'animate-pulse' : ''}`} />
              <span>{loading ? 'Analyzing Document...' : 'Analyze with Gemini 4 Hydrogen'}</span>
            </button>
          </div>

          {error && (
            <div className="rounded-xl bg-red-500/10 border border-red-500/30 px-4 py-3 text-xs text-red-300">
              {error}
            </div>
          )}
        </div>

        {/* Structured Extract Output */}
        {structuredResult && (
          <div className="bg-[#131313] border border-white/10 rounded-2xl p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-semibold text-white">
                  {structuredResult.documentTitle || selectedFile?.name}
                </h2>
                {structuredResult.documentType && (
                  <div className="text-xs text-blue-300 mt-0.5">{structuredResult.documentType}</div>
                )}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={copyResult}
                  className="px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-xs text-neutral-300 inline-flex items-center gap-1.5"
                >
                  {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copied ? 'Copied' : 'Copy JSON'}</span>
                </button>
                <button
                  type="button"
                  onClick={downloadJson}
                  className="px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-xs text-neutral-300 inline-flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Export JSON</span>
                </button>
              </div>
            </div>

            {structuredResult.executiveSummary && (
              <p className="text-sm text-neutral-200 leading-relaxed">
                {structuredResult.executiveSummary}
              </p>
            )}

            {Array.isArray(structuredResult.keyMetrics) && structuredResult.keyMetrics.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {structuredResult.keyMetrics.map((m, i) => (
                  <div key={i} className="bg-[#0c0c0c] border border-white/10 rounded-xl p-3.5">
                    <div className="text-[11px] text-neutral-400">{m.label}</div>
                    <div className="text-sm font-semibold text-white mt-1">{m.value}</div>
                  </div>
                ))}
              </div>
            )}

            {Array.isArray(structuredResult.tables) &&
              structuredResult.tables.map((tbl, idx) => (
                <div key={idx} className="space-y-2">
                  <div className="text-xs font-semibold text-neutral-300">{tbl.title}</div>
                  <div className="overflow-x-auto rounded-xl border border-white/10 bg-[#0b0b0b]">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-white/10 text-neutral-400">
                        <tr>
                          {(tbl.headers ?? []).map((h, hi) => (
                            <th key={hi} className="py-2.5 px-3 font-medium">
                              {h}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/[0.06] text-neutral-200">
                        {(tbl.rows ?? []).map((row, ri) => (
                          <tr key={ri}>
                            {row.map((cell, ci) => (
                              <td key={ci} className="py-2 px-3">
                                {cell}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ))}

            {Array.isArray(structuredResult.actionItems) && structuredResult.actionItems.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-xs font-semibold text-neutral-300">Action Items</div>
                <ul className="list-disc pl-5 space-y-1 text-xs text-neutral-300">
                  {structuredResult.actionItems.map((item, i) => (
                    <li key={i}>{item}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}

        {/* Markdown Output */}
        {!structuredResult && answerMarkdown && (
          <div className="bg-[#131313] border border-white/10 rounded-2xl p-6 space-y-3">
            <div className="flex items-center justify-between border-b border-white/[0.06] pb-3">
              <div className="text-xs font-semibold uppercase tracking-wider text-neutral-400">
                Analysis Result ({selectedFile?.name})
              </div>
              <button
                type="button"
                onClick={copyResult}
                className="px-3 py-1 rounded-lg bg-white/5 hover:bg-white/10 text-xs text-neutral-300 inline-flex items-center gap-1.5"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copied ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
            <div className="prose prose-invert prose-sm max-w-none text-neutral-100 leading-relaxed">
              <ReactMarkdown remarkPlugins={[remarkGfm]}>{answerMarkdown}</ReactMarkdown>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
