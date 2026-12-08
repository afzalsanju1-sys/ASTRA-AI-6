import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildMusicArrangementFromPrompt,
  buildSceneSpecFromPrompt,
  detectWebGPUMediaIntent,
  encodeWavFromStereoFloat32,
  resolveCanvasDimensions,
} from './multimodalLogic';

test('detectWebGPUMediaIntent accurately routes Indonesian and English multimodal prompts', () => {
  assert.equal(detectWebGPUMediaIntent('buatkan gambar kota cyberpunk neon'), 'image');
  assert.equal(detectWebGPUMediaIntent('draw a sunset over ocean waves'), 'image');
  assert.equal(detectWebGPUMediaIntent('buatkan video galaxy nebula bergerak'), 'video');
  assert.equal(detectWebGPUMediaIntent('create a futuristic city animation clip'), 'video');
  assert.equal(detectWebGPUMediaIntent('buatkan lirik dan lagu pop tentang mimpi'), 'audio_lyrics');
  assert.equal(detectWebGPUMediaIntent('compose a lo-fi chill music track'), 'audio_lyrics');
  assert.equal(detectWebGPUMediaIntent('jelaskan cara kerja React hooks'), 'text');
  assert.equal(detectWebGPUMediaIntent('apa saja kabar hari ini', 'video'), 'video');
  assert.equal(detectWebGPUMediaIntent('/image futuristic dragon'), 'image');
});

test('buildSceneSpecFromPrompt adapts mood, palette, and aspect ratio deterministically', () => {
  const cyber = buildSceneSpecFromPrompt('cyberpunk neon city skyline', '16:9');
  assert.equal(cyber.mood, 'cyberpunk');
  assert.equal(cyber.hasCitySilhouette, true);
  assert.equal(cyber.width, 960);
  assert.equal(cyber.height, 540);

  const square = resolveCanvasDimensions('1:1', 960);
  assert.equal(square.width, 768);
  assert.equal(square.height, 768);
});

test('buildMusicArrangementFromPrompt generates structured lyrics and valid arrangement', () => {
  const track = buildMusicArrangementFromPrompt('buatkan lagu lofi hujan di malam hari');
  assert.equal(track.genre, 'Lo-Fi Chill');
  assert.equal(track.bpm, 82);
  assert.match(track.lyrics, /\[Verse 1\]/);
  assert.match(track.lyrics, /\[Chorus\]/);
  assert.equal(track.chordProgressionHz.length, 4);
  assert.ok(track.melodyHz.length >= 8);
});

test('encodeWavFromStereoFloat32 emits a valid RIFF WAVE header and PCM payload', () => {
  const sampleRate = 8000;
  const frames = 800;
  const left = new Float32Array(frames);
  const right = new Float32Array(frames);
  for (let i = 0; i < frames; i++) {
    left[i] = Math.sin((2 * Math.PI * 440 * i) / sampleRate) * 0.5;
    right[i] = Math.sin((2 * Math.PI * 440 * i) / sampleRate) * 0.5;
  }
  const wav = encodeWavFromStereoFloat32(left, right, sampleRate);
  assert.equal(wav.length, 44 + frames * 4);
  assert.equal(String.fromCharCode(wav[0], wav[1], wav[2], wav[3]), 'RIFF');
  assert.equal(String.fromCharCode(wav[8], wav[9], wav[10], wav[11]), 'WAVE');
  assert.equal(String.fromCharCode(wav[12], wav[13], wav[14], wav[15]), 'fmt ');
  assert.equal(String.fromCharCode(wav[36], wav[37], wav[38], wav[39]), 'data');
});
