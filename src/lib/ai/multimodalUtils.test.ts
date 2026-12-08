import test from 'node:test';
import assert from 'node:assert/strict';
import {
  LIVE_TRANSLATION_LANGUAGES,
  aggregateInteractionOutput,
  cosineSimilarity,
  detectDocumentMimeType,
  isBinaryOfficeOrPdf,
  rankSemanticMatches,
  sanitizeConversationForFirestore,
  sanitizeLibraryAssetForFirestore,
} from './multimodalUtils';

test('cosineSimilarity computes exact similarity scores and handles edge cases', () => {
  assert.equal(cosineSimilarity([1, 0, 0], [1, 0, 0]), 1);
  assert.equal(cosineSimilarity([1, 0], [0, 1]), 0);
  assert.equal(cosineSimilarity([1, 0], [-1, 0]), -1);
  assert.equal(cosineSimilarity([], []), 0);
  assert.equal(cosineSimilarity([1, 2], [1]), 0);
  assert.equal(cosineSimilarity([0, 0], [1, 2]), 0);

  const sim = cosineSimilarity([3, 4], [6, 8]);
  assert.ok(Math.abs(sim - 1) < 1e-9);
});

test('rankSemanticMatches orders candidates strictly by descending cosine similarity', () => {
  const ranked = rankSemanticMatches(
    [1, 0, 0],
    [
      { item: { id: 'orthogonal' }, vector: [0, 1, 0] },
      { item: { id: 'exact' }, vector: [0.99, 0.05, 0] },
      { item: { id: 'partial' }, vector: [0.6, 0.8, 0] },
      { item: { id: 'opposite' }, vector: [-1, 0, 0] },
    ],
    3,
  );
  assert.equal(ranked.length, 3);
  assert.equal(ranked[0].item.id, 'exact');
  assert.equal(ranked[1].item.id, 'partial');
  assert.equal(ranked[2].item.id, 'orthogonal');
});

test('detectDocumentMimeType maps .pdf, .docx, .xlsx, .pptx to standard IANA MIME types', () => {
  assert.equal(detectDocumentMimeType('report.PDF', 'application/octet-stream'), 'application/pdf');
  assert.equal(
    detectDocumentMimeType('proposal.docx', ''),
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  );
  assert.equal(
    detectDocumentMimeType('financials.xlsx', 'application/octet-stream'),
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  );
  assert.equal(
    detectDocumentMimeType('deck.pptx', ''),
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  );
  assert.equal(isBinaryOfficeOrPdf('', 'notes.docx'), true);
  assert.equal(isBinaryOfficeOrPdf('text/plain', 'readme.txt'), false);
});

test('aggregateInteractionOutput merges ALL model_output steps, thoughts, tools, and citations', () => {
  const agg = aggregateInteractionOutput({
    output_text: 'Only partial trailing text',
    steps: [
      {
        id: 's1',
        type: 'google_search',
        thought: 'Searching recent benchmarks.',
        content: [{ url: 'https://example.com/bench' }],
      },
      {
        id: 's2',
        type: 'model_output',
        content: [{ type: 'text', text: '## Section 1\nOverview https://docs.ai/tpu.' }],
      },
      {
        id: 's3',
        type: 'model_output',
        content: [{ type: 'text', text: '## Section 2\nKey conclusion.' }],
      },
    ],
  });

  assert.match(agg.fullText, /Section 1/);
  assert.match(agg.fullText, /Section 2/);
  assert.deepEqual(agg.thoughts, ['Searching recent benchmarks.']);
  assert.equal(agg.toolSteps.length, 1);
  assert.deepEqual(agg.citedUrls.sort(), ['https://docs.ai/tpu', 'https://example.com/bench']);
});

test('LIVE_TRANSLATION_LANGUAGES includes 70+ languages and Firestore sanitizers enforce bounds', () => {
  assert.ok(LIVE_TRANSLATION_LANGUAGES.length >= 70);

  const sanitizedConv = sanitizeConversationForFirestore(
    {
      id: 'c1',
      title: 'A'.repeat(300),
      pinned: true,
      createdAt: 1,
      updatedAt: 2,
      provider: 'gemini',
      modelId: 'gemini-4-hydrogen',
      thinkingConfig: { level: 'auto', responseLength: 'balanced', streaming: true },
      messages: Array.from({ length: 140 }, (_, i) => ({
        id: `m${i}`,
        role: 'user',
        content: 'X'.repeat(8000),
        createdAt: i,
      })),
    },
    'uid_123',
  );

  assert.equal(sanitizedConv.title.length, 160);
  assert.equal(sanitizedConv.messages.length, 120);
  assert.equal(sanitizedConv.messages[0].content.length, 6000);

  const sanitizedAsset = sanitizeLibraryAssetForFirestore(
    {
      id: 'a1',
      name: 'N'.repeat(400),
      kind: 'document',
      mimeType: 'application/pdf',
      size: 1024,
      createdAt: 1,
      previewUrl: 'data:image/png;base64,' + 'A'.repeat(200000),
      textSnippet: 'S'.repeat(2000),
      source: 'upload',
    },
    'uid_123',
  );
  assert.equal(sanitizedAsset.name.length, 200);
  assert.equal(sanitizedAsset.textSnippet.length, 1000);

  const blankConv = sanitizeConversationForFirestore(
    {
      id: 'conv_blank',
      title: '   ',
      pinned: false,
      createdAt: 1,
      updatedAt: 2,
      provider: '' as never,
      modelId: '',
      thinkingConfig: { level: 'auto', responseLength: 'balanced', streaming: true },
      messages: [],
    },
    'uid_123',
  );
  assert.equal(blankConv.title, 'New Conversation');
  assert.equal(blankConv.provider, 'gemini');
  assert.equal(blankConv.modelId, 'gemini-4-hydrogen');
  assert.equal(blankConv.projectId, '');
});
