import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cosineSimilarity,
  extractDeepResearchSteps,
  normalizeTargetLanguageCode,
  rankMatchesByEmbedding,
  resolveDocumentMimeType,
} from './similarity';

test('cosineSimilarity computes exact normalized similarity', () => {
  assert.equal(cosineSimilarity([1, 0, 0], [1, 0, 0]), 1);
  assert.equal(cosineSimilarity([1, 0, 0], [0, 1, 0]), 0);
  assert.equal(cosineSimilarity([1, 0], [-1, 0]), -1);
  assert.equal(cosineSimilarity([], [1, 0]), 0);
});

test('rankMatchesByEmbedding sorts candidates descending and caps topK', () => {
  const ranked = rankMatchesByEmbedding(
    [1, 0],
    [
      { item: 'orthogonal', embedding: [0, 1] },
      { item: 'exact', embedding: [1, 0] },
      { item: 'close', embedding: [0.8, 0.2] },
    ],
    2,
  );
  assert.equal(ranked.length, 2);
  assert.equal(ranked[0].item, 'exact');
  assert.equal(ranked[0].similarityPercent, 100);
  assert.equal(ranked[1].item, 'close');
});

test('resolveDocumentMimeType resolves PDF, DOCX, XLSX, PPTX cleanly', () => {
  assert.equal(resolveDocumentMimeType('report.pdf'), 'application/pdf');
  assert.equal(
    resolveDocumentMimeType('contract.docx'),
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  );
  assert.equal(
    resolveDocumentMimeType('budget.xlsx'),
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  );
  assert.equal(
    resolveDocumentMimeType('deck.pptx'),
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  );
  assert.equal(resolveDocumentMimeType('malware.exe', 'application/octet-stream'), null);
});

test('normalizeTargetLanguageCode validates supported languages and falls back to id', () => {
  assert.equal(normalizeTargetLanguageCode('ja'), 'ja');
  assert.equal(normalizeTargetLanguageCode('EN'), 'en');
  assert.equal(normalizeTargetLanguageCode('invalid-lang'), 'id');
});

test('extractDeepResearchSteps aggregates all model_output steps and thinking/search traces', () => {
  const parsed = extractDeepResearchSteps({
    id: 'int_123',
    status: 'completed',
    output_text: 'ignored fallback',
    steps: [
      { id: 's1', type: 'thought', content: { text: 'Planning web verification.' } },
      {
        id: 's2',
        type: 'google_search_call',
        arguments: { queries: ['gemini 4 hydrogen specs', 'webgpu benchmarks'] },
      },
      {
        id: 's3',
        type: 'url_context_call',
        arguments: { urls: ['https://ai.google.dev'] },
      },
      { id: 's4', type: 'model_output', content: { text: '# Part 1' } },
      { id: 's5', type: 'model_output', content: { text: '## Part 2' } },
    ],
  });

  assert.equal(parsed.status, 'completed');
  assert.equal(parsed.thoughts.length, 1);
  assert.equal(parsed.searches.length, 2);
  assert.equal(parsed.reportText, '# Part 1\n\n## Part 2');
});
