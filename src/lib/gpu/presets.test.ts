import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getWebGPUChatModels,
  LARGE_MODEL_WARNING_MB,
  requiresLargeDownloadWarning,
  WEBGPU_CATEGORIES,
  WEBGPU_MODEL_PRESETS,
} from './presets';

test('WebGPU catalog has 45 unique open-source presets across all 8 required categories', () => {
  assert.equal(WEBGPU_MODEL_PRESETS.length, 45);

  const ids = new Set(WEBGPU_MODEL_PRESETS.map((p) => p.id));
  assert.equal(ids.size, 45);

  const repos = new Set(WEBGPU_MODEL_PRESETS.map((p) => p.repoId));
  assert.equal(repos.size, 45);

  for (const cat of WEBGPU_CATEGORIES) {
    const count = WEBGPU_MODEL_PRESETS.filter((p) => p.category === cat).length;
    assert.ok(count >= 4, `Expected category ${cat} to have at least 4 presets, got ${count}`);
  }
});

test('Large download warning triggers strictly above threshold', () => {
  const tiny = WEBGPU_MODEL_PRESETS.find((p) => p.downloadSizeMb < LARGE_MODEL_WARNING_MB)!;
  const large = WEBGPU_MODEL_PRESETS.find((p) => p.downloadSizeMb >= LARGE_MODEL_WARNING_MB)!;
  assert.equal(requiresLargeDownloadWarning(tiny), false);
  assert.equal(requiresLargeDownloadWarning(large), true);
});

test('Free WebGPU chat models are active, free-tier, and carry valid MLC repo IDs', () => {
  const models = getWebGPUChatModels();
  assert.ok(models.length >= 10);
  for (const m of models) {
    assert.equal(m.provider, 'webgpu');
    assert.equal(m.status, 'active');
    assert.equal(m.pricing.freeTierAvailable, true);
    assert.equal(m.pricing.inputPerMillionUsd, 0);
    assert.equal(m.pricing.outputPerMillionUsd, 0);
    assert.ok(m.apiModelId.endsWith('-MLC'), `Expected MLC repo ID, got ${m.apiModelId}`);
  }
});
