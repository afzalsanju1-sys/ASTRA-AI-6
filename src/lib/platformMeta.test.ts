import test from 'node:test';
import assert from 'node:assert/strict';
import { ASTRA_DEVELOPER_PROFILE, buildAstraSystemInstruction } from './platformMeta';

test('ASTRA_DEVELOPER_PROFILE exposes accurate developer and studio metadata', () => {
  assert.equal(ASTRA_DEVELOPER_PROFILE.name, 'cak_gozen');
  assert.equal(ASTRA_DEVELOPER_PROFILE.ageYears, 18);
  assert.equal(ASTRA_DEVELOPER_PROFILE.ageLabel, '18 tahun');
  assert.equal(ASTRA_DEVELOPER_PROFILE.role, 'CEO');
  assert.equal(ASTRA_DEVELOPER_PROFILE.company, 'ASTRA AI Studio');
  assert.equal(ASTRA_DEVELOPER_PROFILE.platformName, 'ASTRA AI 6');
});

test('buildAstraSystemInstruction includes developer identity with and without custom project instruction', () => {
  const base = buildAstraSystemInstruction();
  assert.match(base, /cak_gozen/);
  assert.match(base, /18/);
  assert.match(base, /ASTRA AI Studio/);

  const combined = buildAstraSystemInstruction('Respond concisely in Indonesian.');
  assert.ok(combined.startsWith('Respond concisely in Indonesian.'));
  assert.match(combined, /cak_gozen/);
  assert.match(combined, /CEO of ASTRA AI Studio/);
});
