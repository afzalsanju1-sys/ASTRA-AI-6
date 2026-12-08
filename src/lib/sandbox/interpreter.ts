import vm from 'node:vm';

export interface SandboxExecutionResult {
  ok: boolean;
  stdout: string[];
  result?: string;
  error?: string;
  durationMs: number;
}

/**
 * Safe Code Interpreter plugin sandbox using an isolated V8 VM context.
 * Blocks access to process, require, fs, network, and enforces a strict 1500ms timeout.
 */
export function runSandboxedJavaScript(code: string): SandboxExecutionResult {
  const started = Date.now();
  if (!code || code.length > 20_000) {
    return {
      ok: false,
      stdout: [],
      error: 'Code payload must be between 1 and 20,000 characters.',
      durationMs: Date.now() - started,
    };
  }

  const stdout: string[] = [];
  const safeConsole = {
    log: (...args: unknown[]) => {
      if (stdout.length < 100) {
        stdout.push(args.map((a) => formatValue(a)).join(' '));
      }
    },
    warn: (...args: unknown[]) => {
      if (stdout.length < 100) {
        stdout.push(`[warn] ${args.map((a) => formatValue(a)).join(' ')}`);
      }
    },
    error: (...args: unknown[]) => {
      if (stdout.length < 100) {
        stdout.push(`[error] ${args.map((a) => formatValue(a)).join(' ')}`);
      }
    },
  };

  const context = vm.createContext(
    {
      console: safeConsole,
      Math,
      JSON,
      Date,
      Array,
      Object,
      Number,
      String,
      Boolean,
      Map,
      Set,
      Intl,
    },
    {
      codeGeneration: { strings: false, wasm: false },
    },
  );

  try {
    const script = new vm.Script(code);
    const val = script.runInContext(context, { timeout: 1500 });
    return {
      ok: true,
      stdout,
      result: val !== undefined ? formatValue(val) : undefined,
      durationMs: Date.now() - started,
    };
  } catch (err) {
    return {
      ok: false,
      stdout,
      error: err instanceof Error ? err.message : String(err),
      durationMs: Date.now() - started,
    };
  }
}

function formatValue(v: unknown): string {
  if (typeof v === 'string') return v;
  try {
    return JSON.stringify(v);
  } catch {
    return String(v);
  }
}
