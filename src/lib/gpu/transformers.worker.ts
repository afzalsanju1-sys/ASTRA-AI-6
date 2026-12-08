import {
  env,
  InterruptableStoppingCriteria,
  pipeline,
  TextStreamer,
} from '@huggingface/transformers';

env.allowLocalModels = false;
env.useBrowserCache = true;

type WorkerMsg =
  | {
      type: 'load';
      requestId: string;
      modelId: string;
      device: 'webgpu' | 'wasm';
      dtype: 'q4' | 'q8' | 'fp16';
    }
  | {
      type: 'generate';
      requestId: string;
      modelId: string;
      device: 'webgpu' | 'wasm';
      dtype: 'q4' | 'q8' | 'fp16';
      messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>;
      maxNewTokens: number;
      temperature: number;
      topP: number;
    }
  | { type: 'interrupt' }
  | { type: 'dispose' };

type TextGenPipeline = Awaited<ReturnType<typeof pipeline<'text-generation'>>>;

let activeModelKey: string | null = null;
let activePipeline: TextGenPipeline | null = null;
let stoppingCriteria = new InterruptableStoppingCriteria();

async function ensurePipeline(
  requestId: string,
  modelId: string,
  device: 'webgpu' | 'wasm',
  dtype: 'q4' | 'q8' | 'fp16',
): Promise<TextGenPipeline> {
  const targetKey = `${modelId}::${device}::${dtype}`;
  if (activePipeline && activeModelKey === targetKey) {
    return activePipeline;
  }

  if (activePipeline) {
    try {
      await activePipeline.dispose();
    } catch {
      // Ignore disposal race
    }
    activePipeline = null;
    activeModelKey = null;
  }

  const pipe = await pipeline('text-generation', modelId, {
    device,
    dtype,
    progress_callback: (info: { status?: string; progress?: number; file?: string }) => {
      const fileLabel = info.file ? ` (${info.file.split('/').pop()})` : '';
      const isComplete = info.status === 'ready' || info.status === 'done';
      const pct =
        typeof info.progress === 'number'
          ? Math.round(info.progress)
          : isComplete
          ? 100
          : 0;
      const statusText =
        info.status === 'ready'
          ? 'Model ready — decoding first token...'
          : `${info.status || 'loading'}${fileLabel}`;
      self.postMessage({
        type: 'progress',
        requestId,
        progress: pct,
        text: statusText,
      });
    },
  });

  activePipeline = pipe;
  activeModelKey = targetKey;
  return pipe;
}

self.onmessage = async (ev: MessageEvent<WorkerMsg>) => {
  const msg = ev.data;

  if (msg.type === 'interrupt') {
    stoppingCriteria.interrupt();
    return;
  }

  if (msg.type === 'dispose') {
    stoppingCriteria.interrupt();
    if (activePipeline) {
      try {
        await activePipeline.dispose();
      } catch {
        // ignore
      }
      activePipeline = null;
      activeModelKey = null;
    }
    self.postMessage({ type: 'disposed' });
    return;
  }

  if (msg.type === 'load') {
    try {
      await ensurePipeline(msg.requestId, msg.modelId, msg.device, msg.dtype);
      self.postMessage({ type: 'loaded', requestId: msg.requestId, modelId: msg.modelId });
    } catch (err) {
      self.postMessage({
        type: 'error',
        requestId: msg.requestId,
        error: err instanceof Error ? err.message : String(err),
      });
    }
    return;
  }

  if (msg.type === 'generate') {
    stoppingCriteria = new InterruptableStoppingCriteria();
    try {
      const pipe = await ensurePipeline(msg.requestId, msg.modelId, msg.device, msg.dtype);

      const streamer = new TextStreamer(pipe.tokenizer, {
        skip_prompt: true,
        skip_special_tokens: true,
        callback_function: (text: string) => {
          if (text) {
            self.postMessage({
              type: 'delta',
              requestId: msg.requestId,
              text,
            });
          }
        },
      });

      await pipe(msg.messages as never, {
        max_new_tokens: msg.maxNewTokens,
        temperature: msg.temperature,
        top_p: msg.topP,
        do_sample: msg.temperature > 0.1,
        use_cache: true,
        streamer,
        stopping_criteria: [stoppingCriteria] as never,
      });

      self.postMessage({
        type: 'done',
        requestId: msg.requestId,
        interrupted: stoppingCriteria.interrupted,
      });
    } catch (err) {
      self.postMessage({
        type: 'error',
        requestId: msg.requestId,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }
};
