import crypto from 'node:crypto';
import type { CloudProviderId, ProviderCredentialStatus } from '../types';

interface StoredVaultEntry {
  encryptedHex: string;
  ivHex: string;
  authTagHex: string;
  maskedKey: string;
  sessionOnly: boolean;
  updatedAt: number;
  lastTestedAt?: number;
  connectionOk?: boolean;
  lastError?: string;
  discoveredCount?: number;
}

const RUNTIME_KEY = crypto
  .createHash('sha256')
  .update(process.env.ASTRA_KEY_SECRET || crypto.randomBytes(32))
  .digest();

const keyStore = new Map<string, StoredVaultEntry>();

export function maskApiKey(rawKey: string): string {
  const trimmed = rawKey.trim();
  if (trimmed.length <= 8) return '••••••••';
  return `${trimmed.slice(0, 4)}••••${trimmed.slice(-4)}`;
}

function encryptSecret(plaintext: string): {
  encryptedHex: string;
  ivHex: string;
  authTagHex: string;
} {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', RUNTIME_KEY, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return {
    encryptedHex: encrypted.toString('hex'),
    ivHex: iv.toString('hex'),
    authTagHex: authTag.toString('hex'),
  };
}

function decryptSecret(entry: StoredVaultEntry): string {
  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    RUNTIME_KEY,
    Buffer.from(entry.ivHex, 'hex'),
  );
  decipher.setAuthTag(Buffer.from(entry.authTagHex, 'hex'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(entry.encryptedHex, 'hex')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}

function slotKey(sessionId: string, provider: CloudProviderId): string {
  return `${sessionId}:${provider}`;
}

export function setEncryptedProviderKey(
  sessionId: string,
  provider: CloudProviderId,
  apiKey: string,
  sessionOnly: boolean,
): ProviderCredentialStatus {
  const enc = encryptSecret(apiKey.trim());
  const existing = keyStore.get(slotKey(sessionId, provider));
  keyStore.set(slotKey(sessionId, provider), {
    ...enc,
    maskedKey: maskApiKey(apiKey),
    sessionOnly,
    updatedAt: Date.now(),
    lastTestedAt: existing?.lastTestedAt,
    connectionOk: existing?.connectionOk,
    lastError: undefined,
    discoveredCount: existing?.discoveredCount,
  });

  return getProviderCredentialStatus(sessionId, provider);
}

export function removeProviderKey(sessionId: string, provider: CloudProviderId): void {
  keyStore.delete(slotKey(sessionId, provider));
}

export function updateProviderTestResult(
  sessionId: string,
  provider: CloudProviderId,
  result: { ok: boolean; error?: string; discoveredCount?: number },
): void {
  const entry = keyStore.get(slotKey(sessionId, provider));
  if (entry) {
    entry.lastTestedAt = Date.now();
    entry.connectionOk = result.ok;
    entry.lastError = result.error;
    entry.discoveredCount = result.discoveredCount;
  }
}

export function resolveServerApiKey(
  sessionId: string,
  provider: CloudProviderId,
): string | undefined {
  const entry = keyStore.get(slotKey(sessionId, provider));
  if (entry) {
    try {
      return decryptSecret(entry);
    } catch {
      return undefined;
    }
  }

  switch (provider) {
    case 'gemini':
      return process.env.GEMINI_API_KEY || undefined;
    case 'openai':
      return process.env.OPENAI_API_KEY || undefined;
    case 'anthropic':
      return process.env.ANTHROPIC_API_KEY || undefined;
    case 'xai':
      return process.env.XAI_API_KEY || undefined;
    case 'deepseek':
      return process.env.DEEPSEEK_API_KEY || undefined;
    default:
      return undefined;
  }
}

export function getProviderCredentialStatus(
  sessionId: string,
  provider: CloudProviderId,
): ProviderCredentialStatus {
  const entry = keyStore.get(slotKey(sessionId, provider));
  if (entry) {
    return {
      provider,
      configured: true,
      source: entry.sessionOnly ? 'session_key' : 'encrypted_vault',
      maskedKey: entry.maskedKey,
      sessionOnly: entry.sessionOnly,
      lastTestedAt: entry.lastTestedAt,
      connectionOk: entry.connectionOk,
      lastError: entry.lastError,
      discoveredCount: entry.discoveredCount,
    };
  }

  const envKey = resolveServerApiKey(sessionId, provider);
  if (envKey) {
    return {
      provider,
      configured: true,
      source: 'server_env',
      maskedKey: provider === 'gemini' ? 'Managed by Secrets' : maskApiKey(envKey),
      sessionOnly: false,
    };
  }

  return {
    provider,
    configured: false,
    source: 'none',
    sessionOnly: false,
  };
}
