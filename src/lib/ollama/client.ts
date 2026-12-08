export const DEFAULT_OLLAMA_ENDPOINT = 'http://127.0.0.1:11434';

export interface OllamaModelInfo {
  name: string;
  model: string;
  sizeBytes: number;
  modifiedAt: string;
  digest: string;
  details?: {
    family?: string;
    parameterSize?: string;
    quantizationLevel?: string;
  };
}

export interface OllamaRunningModel {
  name: string;
  sizeVramBytes: number;
  expiresAt: string;
}

export interface OllamaStatusResult {
  connected: boolean;
  endpoint: string;
  version?: string;
  installedModels: OllamaModelInfo[];
  runningModels: OllamaRunningModel[];
  error?: string;
}

function normalizeEndpoint(endpoint: string): string {
  return endpoint.trim().replace(/\/+$/, '') || DEFAULT_OLLAMA_ENDPOINT;
}

/**
 * Browser-side Ollama API connector.
 * Runs exclusively from the user's browser so cloud deployments connect directly to
 * the user's local machine (127.0.0.1:11434) rather than the cloud server's localhost.
 */
export async function checkOllamaConnection(
  endpoint = DEFAULT_OLLAMA_ENDPOINT,
): Promise<OllamaStatusResult> {
  const base = normalizeEndpoint(endpoint);
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);

    const [verRes, tagsRes, psRes] = await Promise.all([
      fetch(`${base}/api/version`, { signal: controller.signal }),
      fetch(`${base}/api/tags`, { signal: controller.signal }),
      fetch(`${base}/api/ps`, { signal: controller.signal }).catch(() => null),
    ]);
    clearTimeout(timer);

    if (!verRes.ok || !tagsRes.ok) {
      return {
        connected: false,
        endpoint: base,
        installedModels: [],
        runningModels: [],
        error: `Ollama responded with HTTP ${verRes.status}/${tagsRes.status}.`,
      };
    }

    const verData = (await verRes.json()) as { version?: string };
    const tagsData = (await tagsRes.json()) as {
      models?: Array<{
        name: string;
        model?: string;
        size?: number;
        modified_at?: string;
        digest?: string;
        details?: {
          family?: string;
          parameter_size?: string;
          quantization_level?: string;
        };
      }>;
    };

    const installedModels: OllamaModelInfo[] = (tagsData.models ?? []).map((m) => ({
      name: m.name,
      model: m.model ?? m.name,
      sizeBytes: m.size ?? 0,
      modifiedAt: m.modified_at ?? '',
      digest: m.digest ?? '',
      details: m.details
        ? {
            family: m.details.family,
            parameterSize: m.details.parameter_size,
            quantizationLevel: m.details.quantization_level,
          }
        : undefined,
    }));

    let runningModels: OllamaRunningModel[] = [];
    if (psRes?.ok) {
      const psData = (await psRes.json()) as {
        models?: Array<{ name: string; size_vram?: number; expires_at?: string }>;
      };
      runningModels = (psData.models ?? []).map((r) => ({
        name: r.name,
        sizeVramBytes: r.size_vram ?? 0,
        expiresAt: r.expires_at ?? '',
      }));
    }

    return {
      connected: true,
      endpoint: base,
      version: verData.version,
      installedModels,
      runningModels,
    };
  } catch (err) {
    const message =
      err instanceof Error && err.name === 'AbortError'
        ? `Timed out connecting to ${base}. Ensure Ollama is running locally.`
        : `Cannot reach ${base}. Start Ollama with OLLAMA_ORIGINS="*" if accessed from a hosted origin.`;

    return {
      connected: false,
      endpoint: base,
      installedModels: [],
      runningModels: [],
      error: message,
    };
  }
}

export async function pullOllamaModel(
  modelName: string,
  endpoint: string,
  onProgress: (info: { status: string; completed?: number; total?: number }) => void,
  signal?: AbortSignal,
): Promise<void> {
  const base = normalizeEndpoint(endpoint);
  const res = await fetch(`${base}/api/pull`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: modelName, stream: true }),
    signal,
  });

  if (!res.ok || !res.body) {
    throw new Error(`Failed to pull "${modelName}" (HTTP ${res.status})`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      const lines = buf.split('\n');
      buf = lines.pop() ?? '';
      for (const line of lines) {
        if (!line.trim()) continue;
        const parsed = JSON.parse(line) as {
          status?: string;
          completed?: number;
          total?: number;
          error?: string;
        };
        if (parsed.error) throw new Error(parsed.error);
        onProgress({
          status: parsed.status ?? 'downloading',
          completed: parsed.completed,
          total: parsed.total,
        });
      }
    }
  } finally {
    reader.releaseLock();
  }
}

export async function deleteOllamaModel(
  modelName: string,
  endpoint = DEFAULT_OLLAMA_ENDPOINT,
): Promise<void> {
  const base = normalizeEndpoint(endpoint);
  const res = await fetch(`${base}/api/delete`, {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: modelName }),
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => res.statusText);
    throw new Error(`Failed to delete "${modelName}": ${errText}`);
  }
}

export async function streamOllamaChat(
  params: {
    endpoint?: string;
    model: string;
    messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>;
    options?: Record<string, unknown>;
    think?: boolean;
    signal?: AbortSignal;
  },
  onChunk: (delta: { text?: string; done?: boolean; evalCount?: number; promptEvalCount?: number }) => void,
): Promise<void> {
  const base = normalizeEndpoint(params.endpoint ?? DEFAULT_OLLAMA_ENDPOINT);
  const body: Record<string, unknown> = {
    model: params.model,
    messages: params.messages,
    stream: true,
  };
  if (params.options && Object.keys(params.options).length > 0) {
    body.options = params.options;
  }
  if (params.think !== undefined) {
    body.think = params.think;
  }

  const res = await fetch(`${base}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: params.signal,
  });

  if (!res.ok || !res.body) {
    const errText = await res.text().catch(() => res.statusText);
    throw new Error(`Ollama chat error (${res.status}): ${errText}`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      const lines = buf.split('\n');
      buf = lines.pop() ?? '';
      for (const line of lines) {
        if (!line.trim()) continue;
        const parsed = JSON.parse(line) as {
          message?: { content?: string };
          done?: boolean;
          eval_count?: number;
          prompt_eval_count?: number;
          error?: string;
        };
        if (parsed.error) throw new Error(parsed.error);
        onChunk({
          text: parsed.message?.content,
          done: parsed.done,
          evalCount: parsed.eval_count,
          promptEvalCount: parsed.prompt_eval_count,
        });
      }
    }
  } finally {
    reader.releaseLock();
  }
}
