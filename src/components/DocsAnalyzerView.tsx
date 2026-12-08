import React, { useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  FileSpreadsheet,
  FileText,
  Upload,
  Sparkles,
  Copy,
  Check,
  AlertCircle,
  Loader2,
} from 'lucide-react';
import type { LibraryAsset } from '../lib/types';
import { resolveDocumentMimeType } from '../lib/search/similarity';

interface DocsAnalyzerViewProps {
  sessionId: string;
  onAddAsset: (asset: LibraryAsset) => void;
}

export const DocsAnalyzerView: React.FC<DocsAnalyzerViewProps> = ({ sessionId, onAddAsset }) => {
  const [selectedFile, setSelectedFile] = useState<{
    name: string;
    mimeType: string;
    size: number;
    base64?: string;
    textContent?: string;
  } | null>(null);
  const [mode, setMode] = useState<'summary' | 'structured' | 'qa'>('summary');
  const [question, setQuestion] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resultText, setResultText] = useState('');
  const [structuredJson, setStructuredJson] = useState<unknown>(null);
  const [copied, setCopied] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const handleFileChange = async (files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    setError(null);

    const resolved = resolveDocumentMimeType(file.name, file.type);
    if (!resolved) {
      setError(
        `Unsupported file "${file.name}". Please upload .pdf, .docx, .xlsx, .pptx, .txt, .md, .csv, or .json.`,
      );
      return;
    }

    const isPlainText =
      resolved.startsWith('text/') || resolved === 'application/json';

    if (isPlainText && file.size < 400_000) {
      const textContent = await file.text();
      setSelectedFile({
        name: file.name,
        mimeType: resolved,
        size: file.size,
        textContent,
      });
    } else {
      const dataUrl = await new Promise<string>((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.readAsDataURL(file);
      });
      setSelectedFile({
        name: file.name,
        mimeType: resolved,
        size: file.size,
        base64: dataUrl.split(',')[1] || '',
      });
    }
  };

  const handleAnalyze = async () => {
    if (!selectedFile) return;
    if (mode === 'qa' && !question.trim()) {
      setError('Enter a question to ask about the uploaded document.');
      return;
    }

    setBusy(true);
    setError(null);
    setResultText('');
    setStructuredJson(null);

    try {
      const res = await fetch('/api/docs/analyze', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-astra-session': sessionId,
        },
        body: JSON.stringify({
          filename: selectedFile.name,
          mimeType: selectedFile.mimeType,
          fileBase64: selectedFile.base64,
          textContent: selectedFile.textContent,
          mode,
          question,
        }),
      });

      const json = (await res.json()) as {
        outputText?: string;
        structuredData?: unknown;
        error?: string;
      };
      if (!res.ok) {
        setError(json.error || 'Document analysis failed.');
        return;
      }

      const output = json.outputText || '';
      setResultText(output);
      setStructuredJson(json.structuredData ?? null);

      onAddAsset({
        id: `doc_${Date.now()}`,
        name: selectedFile.name,
        kind: 'document',
        mimeType: selectedFile.mimeType,
        size: selectedFile.size,
        createdAt: Date.now(),
        textSnippet: output.slice(0, 280),
        source: 'upload',
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Network error analyzing document.');
    } finally {
      setBusy(false);
    }
  };

  const handleCopy = async () => {
    const copyPayload = structuredJson
      ? JSON.stringify(structuredJson, null, 2)
      : resultText;
    if (!copyPayload) return;
    await navigator.clipboard.writeText(copyPayload);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="flex-1 overflow-y-auto bg-[#090909] p-6 sm:p-8">
      <div className="max-w-4xl mx-auto space-y-6">
        <div>
          <h1 className="text-2xl font-semibold text-white flex items-center gap-2.5">
            <FileSpreadsheet className="w-6 h-6 text-blue-400" />
            <span>Analyze Docs &amp; Files</span>
          </h1>
          <p className="text-sm text-neutral-400 mt-1">
            Upload PDF, DOCX, XLSX, PPTX, or structured text files to summarize, extract JSON
            records, or ask grounded questions with Gemini 4 Hydrogen.
          </p>
        </div>

        <div className="bg-[#131313] border border-white/10 rounded-2xl p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-2xl border border-dashed border-white/15 bg-[#0b0b0b] p-5">
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="w-11 h-11 rounded-xl bg-blue-600/15 border border-blue-500/30 flex items-center justify-center shrink-0">
                <FileText className="w-5 h-5 text-blue-400" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-medium text-white truncate">
                  {selectedFile ? selectedFile.name : 'Select a document or spreadsheet'}
                </div>
                <div className="text-xs text-neutral-400 mt-0.5">
                  {selectedFile
                    ? `${selectedFile.mimeType} · ${Math.max(1, Math.round(selectedFile.size / 1024))} KB`
                    : 'Supports .pdf, .docx, .xlsx, .pptx, .txt, .md, .csv, .json'}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-medium text-white inline-flex items-center gap-2 shrink-0"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>{selectedFile ? 'Change File' : 'Upload File'}</span>
            </button>
            <input
              ref={inputRef}
              type="file"
              accept=".pdf,.docx,.xlsx,.pptx,.txt,.md,.csv,.json"
              className="hidden"
              onChange={(e) => handleFileChange(e.target.files)}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            {(
              [
                { id: 'summary', label: 'Executive Summary', desc: 'Overview, takeaways & action items' },
                { id: 'structured', label: 'Structured JSON', desc: 'Entities, metrics & schema extraction' },
                { id: 'qa', label: 'Grounded Q&A', desc: 'Ask specific questions with citations' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setMode(opt.id)}
                className={`p-3.5 rounded-xl border text-left transition-colors ${
                  mode === opt.id
                    ? 'bg-blue-600/15 border-blue-500/50 text-white'
                    : 'bg-[#0b0b0b] border-white/10 text-neutral-300 hover:border-white/20'
                }`}
              >
                <div className="text-xs font-semibold">{opt.label}</div>
                <div className="text-[11px] text-neutral-400 mt-0.5">{opt.desc}</div>
              </button>
            ))}
          </div>

          {mode === 'qa' && (
            <div>
              <label
                htmlFor="doc-qa-question"
                className="block text-xs font-medium text-neutral-400 mb-1.5"
              >
                Document Question
              </label>
              <input
                id="doc-qa-question"
                type="text"
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder="Ask a specific question about clauses, figures, tables, or sections..."
                className="w-full bg-[#0b0b0b] border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white placeholder-neutral-500"
              />
            </div>
          )}

          <div className="flex items-center justify-end">
            <button
              type="button"
              disabled={!selectedFile || busy}
              onClick={handleAnalyze}
              className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-sm font-medium text-white inline-flex items-center gap-2 transition-colors"
            >
              {busy ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Sparkles className="w-4 h-4" />
              )}
              <span>{busy ? 'Analyzing with Gemini 4 Hydrogen...' : 'Analyze Document'}</span>
            </button>
          </div>

          {error && (
            <div className="rounded-xl bg-red-500/10 border border-red-500/30 p-3.5 text-xs text-red-300 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {(resultText || structuredJson !== null) && (
            <div className="rounded-2xl bg-[#0b0b0b] border border-white/10 p-5 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-blue-300">
                  Analysis Result · gemini-4-hydrogen
                </span>
                <button
                  type="button"
                  onClick={handleCopy}
                  className="inline-flex items-center gap-1.5 text-xs text-neutral-400 hover:text-white"
                >
                  {copied ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      <span>Copy</span>
                    </>
                  )}
                </button>
              </div>

              {structuredJson !== null ? (
                <pre className="text-xs font-mono text-emerald-300 overflow-x-auto whitespace-pre-wrap leading-relaxed">
                  {JSON.stringify(structuredJson, null, 2)}
                </pre>
              ) : (
                <div className="prose prose-invert prose-sm max-w-none text-neutral-200">
                  <ReactMarkdown remarkPlugins={[remarkGfm]}>{resultText}</ReactMarkdown>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
