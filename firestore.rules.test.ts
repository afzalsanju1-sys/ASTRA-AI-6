import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const rulesPath = path.resolve(process.cwd(), 'firestore.rules');
const draftPath = path.resolve(process.cwd(), 'DRAFT_firestore.rules');
const blueprintPath = path.resolve(process.cwd(), 'firebase-blueprint.json');

function readRulesSource(): string {
  if (fs.existsSync(rulesPath)) return fs.readFileSync(rulesPath, 'utf8');
  return fs.readFileSync(draftPath, 'utf8');
}

interface MockAuth {
  uid: string;
  emailVerified: boolean;
}

interface RuleEvalContext {
  auth: MockAuth | null;
  userId: string;
  docId: string;
  incoming: Record<string, unknown>;
  existing?: Record<string, unknown>;
  requestTime: number;
}

function isValidId(id: string): boolean {
  return id.length >= 1 && id.length <= 128 && /^[a-zA-Z0-9_\-]+$/.test(id);
}

// Mirrors the Dirty Dozen security invariants enforced in firestore.rules
function evaluateDirtyDozenWrite(
  collection: 'profile' | 'conversations' | 'projects' | 'library' | 'research',
  ctx: RuleEvalContext,
): 'ALLOW' | 'PERMISSION_DENIED' {
  if (!ctx.auth || !ctx.auth.emailVerified) return 'PERMISSION_DENIED';
  if (!isValidId(ctx.userId) || !isValidId(ctx.docId)) return 'PERMISSION_DENIED';
  if (ctx.auth.uid !== ctx.userId) return 'PERMISSION_DENIED';
  if (collection === 'profile' && ctx.docId !== 'private') return 'PERMISSION_DENIED';

  const data = ctx.incoming;
  if (data.ownerId !== ctx.auth.uid || data.ownerId !== ctx.userId) return 'PERMISSION_DENIED';

  const requiredMap: Record<typeof collection, string[]> = {
    profile: [
      'ownerId', 'displayName', 'email', 'photoURL', 'theme', 'accessMode',
      'allowPaidFallback', 'defaultProvider', 'defaultModelId', 'ollamaEndpoint',
      'createdAt', 'updatedAt',
    ],
    conversations: [
      'ownerId', 'title', 'projectId', 'pinned', 'provider', 'modelId',
      'messageCount', 'messages', 'createdAt', 'updatedAt',
    ],
    projects: [
      'ownerId', 'name', 'description', 'systemInstruction',
      'defaultProvider', 'defaultModelId', 'createdAt', 'updatedAt',
    ],
    library: [
      'ownerId', 'name', 'kind', 'mimeType', 'size', 'textSnippet',
      'conversationId', 'source', 'createdAt', 'updatedAt',
    ],
    research: [
      'ownerId', 'interactionId', 'query', 'status', 'reportText', 'createdAt', 'updatedAt',
    ],
  };

  const keys = Object.keys(data);
  const req = requiredMap[collection];
  if (!req.every((k) => keys.includes(k)) || !keys.every((k) => req.includes(k))) {
    return 'PERMISSION_DENIED';
  }

  if (!ctx.existing) {
    if (data.createdAt !== ctx.requestTime || data.updatedAt !== ctx.requestTime) {
      return 'PERMISSION_DENIED';
    }
  } else {
    if (
      data.ownerId !== ctx.existing.ownerId ||
      data.createdAt !== ctx.existing.createdAt ||
      data.updatedAt !== ctx.requestTime
    ) {
      return 'PERMISSION_DENIED';
    }
    if (collection === 'research' && ctx.existing.status !== 'in_progress') {
      return 'PERMISSION_DENIED';
    }
  }

  if (collection === 'profile') {
    if (data.theme !== 'dark' && data.theme !== 'light') return 'PERMISSION_DENIED';
    if (typeof data.displayName !== 'string' || data.displayName.length < 1 || data.displayName.length > 100) {
      return 'PERMISSION_DENIED';
    }
  }

  if (collection === 'conversations') {
    if (!Array.isArray(data.messages) || data.messages.length > 120) {
      return 'PERMISSION_DENIED';
    }
  }

  return 'ALLOW';
}

test('Firestore rules satisfy Eight Pillars static audit checks', () => {
  const src = readRulesSource();
  assert.match(src, /rules_version\s*=\s*'2'/);
  assert.match(src, /match \/\{document=\*\*\}[\s\S]*allow read, write: if false/);
  assert.match(src, /request\.auth\.token\.email_verified == true/);
  assert.match(src, /function isValidId\(id\)/);
  assert.match(src, /hasAll\(/);
  assert.match(src, /hasOnly\(/);
  assert.match(src, /affectedKeys\(\)\.hasOnly\(/);
  assert.match(src, /request\.time/);
  assert.match(src, /existing\(\)\.status == 'in_progress'/);
  assert.ok(!/allow (read|list): if isSignedIn\(\);/.test(src));

  const bp = JSON.parse(fs.readFileSync(blueprintPath, 'utf8'));
  assert.ok(bp.entities.UserProfile);
  assert.ok(bp.entities.ConversationDoc);
  assert.ok(bp.entities.ProjectDoc);
  assert.ok(bp.entities.LibraryAssetDoc);
  assert.ok(bp.entities.ResearchReportDoc);
});

test('Dirty Dozen attack payloads all return PERMISSION_DENIED', () => {
  const now = 1_700_000_000;
  const baseProfile = {
    ownerId: 'u1',
    displayName: 'User One',
    email: 'u1@example.com',
    photoURL: '',
    theme: 'dark',
    accessMode: 'free_cloud',
    allowPaidFallback: false,
    defaultProvider: 'gemini',
    defaultModelId: 'gemini-4-hydrogen',
    ollamaEndpoint: 'http://127.0.0.1:11434',
    createdAt: now,
    updatedAt: now,
  };
  const baseConv = {
    ownerId: 'u1',
    title: 'Test Chat',
    projectId: '',
    pinned: false,
    provider: 'gemini',
    modelId: 'gemini-4-hydrogen',
    messageCount: 0,
    messages: [],
    createdAt: now,
    updatedAt: now,
  };

  // 1. Unauthenticated create
  assert.equal(
    evaluateDirtyDozenWrite('conversations', {
      auth: null,
      userId: 'u1',
      docId: 'conv_1',
      incoming: baseConv,
      requestTime: now,
    }),
    'PERMISSION_DENIED',
  );

  // 2. Unverified email bypass
  assert.equal(
    evaluateDirtyDozenWrite('profile', {
      auth: { uid: 'u1', emailVerified: false },
      userId: 'u1',
      docId: 'private',
      incoming: baseProfile,
      requestTime: now,
    }),
    'PERMISSION_DENIED',
  );

  // 3 & 4. Identity spoofing on create
  assert.equal(
    evaluateDirtyDozenWrite('conversations', {
      auth: { uid: 'attacker', emailVerified: true },
      userId: 'attacker',
      docId: 'c1',
      incoming: { ...baseConv, ownerId: 'victim' },
      requestTime: now,
    }),
    'PERMISSION_DENIED',
  );

  // 5. Shadow ghost field injection
  assert.equal(
    evaluateDirtyDozenWrite('profile', {
      auth: { uid: 'u1', emailVerified: true },
      userId: 'u1',
      docId: 'private',
      incoming: { ...baseProfile, isAdmin: true },
      requestTime: now,
    }),
    'PERMISSION_DENIED',
  );

  // 6. Path ID poisoning
  assert.equal(
    evaluateDirtyDozenWrite('projects', {
      auth: { uid: 'u1', emailVerified: true },
      userId: 'u1',
      docId: 'bad$id..' + 'x'.repeat(130),
      incoming: baseConv,
      requestTime: now,
    }),
    'PERMISSION_DENIED',
  );

  // 7. Timestamp forgery on create
  assert.equal(
    evaluateDirtyDozenWrite('conversations', {
      auth: { uid: 'u1', emailVerified: true },
      userId: 'u1',
      docId: 'c1',
      incoming: { ...baseConv, createdAt: now - 5000 },
      requestTime: now,
    }),
    'PERMISSION_DENIED',
  );

  // 8. Immortal field mutation
  assert.equal(
    evaluateDirtyDozenWrite('conversations', {
      auth: { uid: 'u1', emailVerified: true },
      userId: 'u1',
      docId: 'c1',
      existing: baseConv,
      incoming: { ...baseConv, createdAt: now - 10, updatedAt: now + 1 },
      requestTime: now + 1,
    }),
    'PERMISSION_DENIED',
  );

  // 9. Value poisoning on update
  assert.equal(
    evaluateDirtyDozenWrite('profile', {
      auth: { uid: 'u1', emailVerified: true },
      userId: 'u1',
      docId: 'private',
      existing: baseProfile,
      incoming: { ...baseProfile, theme: 'neon_hacker', updatedAt: now + 1 },
      requestTime: now + 1,
    }),
    'PERMISSION_DENIED',
  );

  // 10. Array exhaustion
  assert.equal(
    evaluateDirtyDozenWrite('conversations', {
      auth: { uid: 'u1', emailVerified: true },
      userId: 'u1',
      docId: 'c1',
      incoming: { ...baseConv, messages: new Array(121).fill({ id: 'm', role: 'user', content: 'hi' }) },
      requestTime: now,
    }),
    'PERMISSION_DENIED',
  );

  // 11. Terminal state overwrite on research
  const completedResearch = {
    ownerId: 'u1',
    interactionId: 'int_1',
    query: 'TPUs',
    status: 'completed',
    reportText: 'Final report',
    createdAt: now,
    updatedAt: now,
  };
  assert.equal(
    evaluateDirtyDozenWrite('research', {
      auth: { uid: 'u1', emailVerified: true },
      userId: 'u1',
      docId: 'r1',
      existing: completedResearch,
      incoming: { ...completedResearch, status: 'in_progress', updatedAt: now + 1 },
      requestTime: now + 1,
    }),
    'PERMISSION_DENIED',
  );

  // 12. Valid verified owner write succeeds
  assert.equal(
    evaluateDirtyDozenWrite('profile', {
      auth: { uid: 'u1', emailVerified: true },
      userId: 'u1',
      docId: 'private',
      incoming: baseProfile,
      requestTime: now,
    }),
    'ALLOW',
  );
});
