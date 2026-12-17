<img width="2048" height="2048" alt="upsampled_img_16780756133472855672" src="https://github.com/user-attachments/assets/0038079e-d4df-4951-8748-f909c3571130" />
<img width="1842" height="931" alt="image" src="https://github.com/user-attachments/assets/267dcbe9-d375-4ffc-bab0-a87ef6c3bd5c" />
<img width="1847" height="943" alt="image" src="https://github.com/user-attachments/assets/aadf3241-1a49-494d-ac49-64325cc67614" />
<img width="1827" height="929" alt="image" src="https://github.com/user-attachments/assets/240388d3-b881-482a-ac2c-a275af92da88" />
# ASTRA AI CLOUD

**Tagline:** *One Interface. Every Intelligence.*

ASTRA AI CLOUD is a multi-provider AI workspace built with React 19, TypeScript, Tailwind CSS v4, and an Express + WebSocket backend proxy. It unifies cloud AI providers, browser-local WebGPU inference, and user-side Ollama models inside a single keyboard-accessible interface.

## Core Architecture

- **Multi-Provider Adapter Pattern (`src/lib/providers/`)**
  - `ProviderAdapter` & `BaseProviderAdapter` (`adapter.ts`) standardize streaming chunks, error sanitization, and token/cost accounting across all cloud vendors.
  - `ProviderAdapterFactory` (`factory.ts`) routes requests to `GeminiAdapter`, `OpenAIAdapter`, `AnthropicAdapter`, `XAIAdapter`, and `DeepSeekAdapter` with automatic exponential backoff retries on transient rate limits.
  - Authentic catalog (`catalog.ts`) keeps unlaunched models (`GPT-6` series, `Claude Opus 5/6`, `Grok 4.7`, `DeepSeek V4.1/V4 Pro/V5`) marked `coming_soon` and disabled until verified via live `/models` API discovery.
- **Advanced Thinking Engine (`src/lib/providers/thinking.ts`)**
  - Maps `auto`, `standard`, `deep`, `advanced`, and `maximum` reasoning options strictly to official provider parameters (`ThinkingLevel` for Gemini, `reasoning_effort` for OpenAI o-series, `thinking.budget_tokens` for Anthropic) without inventing unsupported options.
- **ASTRA Smart Router (`src/lib/providers/router.ts`)**
  - Selects optimal models by task (`fastest`, `cost_efficient`, `coding`, `reasoning`, `vision`) with consent-gated paid fallback (`allowPaidFallback`).
- **Local AI Execution**
  - **WebGPU AI Lab (`src/lib/gpu/presets.ts`)**: 45 curated open-source presets across 8 categories (General Chat, Reasoning, Coding, Math, Writing, Multilingual, Lightweight, Vision) with WebGPU/WASM capability detection and explicit download size warnings.
  - **Ollama Local AI (`src/lib/ollama/client.ts`)**: Connects directly from the user's browser to `http://127.0.0.1:11434` (never via the cloud server) for model pulling, deleting, and local streaming.
- **Security & Privacy (`src/lib/crypto/vault.ts`, `src/lib/sandbox/interpreter.ts`)**
  - All paid cloud API calls run server-side through `/api/*` routes.
  - Optional personal API keys are encrypted at rest with AES-256-GCM or held strictly in volatile memory (`sessionOnly`).
  - Code Interpreter runs inside an isolated Node `vm` context with a 1,500ms timeout and zero filesystem/network access.

## Folder Structure

```text
├── server.ts                      # Express + WebSocket server & Vite middleware
├── database/
│   └── schema.sql                 # Reference PostgreSQL + RLS schema
├── src/
│   ├── App.tsx                    # Root shell, routing & state orchestration
│   ├── components/                # Modular workspace views & modals
│   └── lib/
│       ├── crypto/vault.ts        # AES-256-GCM credential vault
│       ├── gpu/presets.ts         # 45 WebGPU/WASM presets & hardware probe
│       ├── ollama/client.ts       # Browser-direct Ollama client
│       ├── providers/             # ProviderAdapter, Factory, Router, Catalog, Thinking
│       ├── sandbox/interpreter.ts # Isolated JS/TS VM sandbox
│       └── storage/store.ts       # Local workspace persistence
```

## Development Setup

1. Install dependencies:
   ```bash
   npm install
   ```
2. Copy `.env.example` to `.env` and add `GEMINI_API_KEY` (required for Gemini models and media studio):
   ```bash
   cp .env.example .env
   ```
3. Start the full-stack server on port `3000`:
   ```bash
   npm run dev
   ```
4. Run unit tests:
   ```bash
   npm test
   ```

## Deployment (Vercel / Node)

- Build the frontend bundle:
  ```bash
  npm run build
  ```
- Start the production server:
  ```bash
  npm start
  ```
- Configure `GEMINI_API_KEY` and `ASTRA_KEY_SECRET` (32+ char random secret) in your cloud environment variables before deploying. Never expose provider secrets with a `VITE_` prefix.


## ASTRA AI CLOUD implementation notes

- The mobile interface uses a black canvas, charcoal rounded cards, compact bottom navigation, and a dedicated Apps hub inspired by the supplied references.
- AI Council runs parallel requests only against models discovered from the connected provider APIs, then asks one selected model to synthesize the successful responses. Missing provider responses are shown as errors, not fabricated.
- Configure OpenAI, Gemini, DeepSeek, and Anthropic credentials in **Settings → API Providers**. Use **Test connection** to retrieve the provider's actual model list; unavailable or unverified models remain disabled.
- This repository currently uses Firebase Authentication and Firestore synchronization. Supabase is not connected to this project yet, so this release does not claim Supabase-backed persistence or Row Level Security.
- Set `ASTRA_KEY_SECRET` to a stable secret of at least 32 characters. The current BYOK vault is process-memory scoped; durable multi-instance credential storage should use a managed secret store before broad production use.
- Vercel routes the Express API through `api/[...path].ts`; local development continues to use `npm run dev`.
