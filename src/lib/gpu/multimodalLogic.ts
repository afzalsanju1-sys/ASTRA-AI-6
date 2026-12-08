export type WebGPUMediaIntent = 'text' | 'image' | 'video' | 'audio_lyrics';
export type WebGPUMediaMode = 'auto' | 'image' | 'video' | 'audio_lyrics';

export interface SceneSpec {
  mood: 'cyberpunk' | 'space' | 'sunset' | 'forest' | 'ocean' | 'abstract';
  palette: [string, string, string, string];
  aspectRatio: string;
  width: number;
  height: number;
  seed: number;
  subjectLabel: string;
  waveFrequency: number;
  particleCount: number;
  hasHorizonGlow: boolean;
  hasCitySilhouette: boolean;
}

export interface MusicArrangementSpec {
  title: string;
  genre: 'Synthwave' | 'Lo-Fi Chill' | 'Pop Elektronik' | 'Acoustic Ambient' | 'Epic Cinematic';
  mood: string;
  bpm: number;
  keyLabel: string;
  chordProgressionHz: number[][];
  melodyHz: number[];
  bassHz: number[];
  durationSec: number;
  lyrics: string;
}

function hashString(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Detects whether a user prompt is asking WebGPU Free to generate an image,
 * video, or lyrics/audio track, supporting both Indonesian and English phrasing.
 */
export function detectWebGPUMediaIntent(
  prompt: string,
  explicitMode: WebGPUMediaMode = 'auto',
): WebGPUMediaIntent {
  if (explicitMode !== 'auto') {
    return explicitMode;
  }

  const trimmed = prompt.trim().toLowerCase();
  if (!trimmed) return 'text';

  if (/^\/(image|gambar|img)\b/.test(trimmed)) return 'image';
  if (/^\/(video|vid|animasi)\b/.test(trimmed)) return 'video';
  if (/^\/(audio|music|musik|lagu|lirik|lyrics)\b/.test(trimmed)) return 'audio_lyrics';

  const videoRegex =
    /\b(buat(?:kan)?|bikin|generate|create|render|make|animate|animasikan)\b.{0,35}\b(video|animasi|animation|clip|klip|film|reel|shorts)\b|\b(video|animasi)\s+(tentang|of|dari|untuk|for)\b/;
  if (videoRegex.test(trimmed)) {
    return 'video';
  }

  const audioLyricsRegex =
    /\b(buat(?:kan)?|bikin|generate|create|compose|tulis(?:kan)?|nyanyikan|write|make)\b.{0,40}\b(lagu|musik|music|audio|lirik|lyrics|song|track|beat|melodi|jingle|instrumen)\b|\b(lirik|lyrics)\s+(dan|and|&|\+)\s*(audio|musik|music|lagu)\b/;
  if (audioLyricsRegex.test(trimmed)) {
    return 'audio_lyrics';
  }

  const imageRegex =
    /\b(buat(?:kan)?|bikin|generate|create|draw|lukis(?:kan)?|gambar(?:kan)?|design|render)\b.{0,35}\b(gambar|image|foto|photo|ilustrasi|illustration|poster|wallpaper|logo|art|artwork|kartun|avatar|sketsa|picture)\b|\b(draw|lukis(?:kan)?|gambarkan|ilustrasikan)\s+(a|an|the|sebuah|pemandangan|kota|foto|gambar)?\b|\b(gambar|ilustrasi|poster)\s+(tentang|of|dari|untuk|for)\b/;
  if (imageRegex.test(trimmed)) {
    return 'image';
  }

  return 'text';
}

export function stripMediaSlashCommand(prompt: string): string {
  return prompt.replace(/^\/(image|gambar|img|video|vid|animasi|audio|music|musik|lagu|lirik|lyrics)\s*/i, '').trim();
}

export function resolveCanvasDimensions(
  aspectRatio: string = '16:9',
  maxEdge: number = 960,
): { width: number; height: number } {
  switch (aspectRatio) {
    case '1:1':
      return { width: Math.min(maxEdge, 768), height: Math.min(maxEdge, 768) };
    case '9:16':
      return { width: Math.round((maxEdge * 9) / 16), height: maxEdge };
    case '4:3':
      return { width: maxEdge, height: Math.round((maxEdge * 3) / 4) };
    case '3:4':
      return { width: Math.round((maxEdge * 3) / 4), height: maxEdge };
    case '21:9':
      return { width: maxEdge, height: Math.round((maxEdge * 9) / 21) };
    case '16:9':
    default:
      return { width: maxEdge, height: Math.round((maxEdge * 9) / 16) };
  }
}

export function buildSceneSpecFromPrompt(prompt: string, aspectRatio = '16:9'): SceneSpec {
  const clean = stripMediaSlashCommand(prompt) || 'ASTRA AI 6 Neural Vision';
  const lower = clean.toLowerCase();
  const seed = hashString(clean);
  const { width, height } = resolveCanvasDimensions(aspectRatio, 960);

  let mood: SceneSpec['mood'] = 'abstract';
  let palette: [string, string, string, string] = ['#070b1a', '#1d4ed8', '#7c3aed', '#38bdf8'];
  let hasCitySilhouette = false;
  let hasHorizonGlow = true;

  if (/cyber|neon|kota|city|futur|robot|sci-fi|tech|tokyo|jakarta/.test(lower)) {
    mood = 'cyberpunk';
    palette = ['#090616', '#3b0764', '#ec4899', '#22d3ee'];
    hasCitySilhouette = true;
  } else if (/space|galaxy|galaksi|bintang|star|planet|nebula|cosmos|bulan|astronot/.test(lower)) {
    mood = 'space';
    palette = ['#040612', '#1e1b4b', '#6366f1', '#f472b6'];
    hasHorizonGlow = false;
  } else if (/sunset|senja|matahari|sun|gurun|desert|api|fire|lava|emas|gold/.test(lower)) {
    mood = 'sunset';
    palette = ['#1a0814', '#9d174d', '#f97316', '#fde047'];
  } else if (/hutan|forest|alam|nature|gunung|mountain|hijau|green|pohon/.test(lower)) {
    mood = 'forest';
    palette = ['#041612', '#065f46', '#10b981', '#a7f3d0'];
  } else if (/laut|ocean|sea|air|water|pantai|beach|ombak|biru|blue/.test(lower)) {
    mood = 'ocean';
    palette = ['#041122', '#0c4a6e', '#0284c7', '#67e8f9'];
  }

  return {
    mood,
    palette,
    aspectRatio,
    width,
    height,
    seed,
    subjectLabel: clean.slice(0, 68),
    waveFrequency: 2 + (seed % 4),
    particleCount: 45 + (seed % 55),
    hasHorizonGlow,
    hasCitySilhouette,
  };
}

export function buildMusicArrangementFromPrompt(prompt: string): MusicArrangementSpec {
  const clean = stripMediaSlashCommand(prompt) || 'Langit Digital ASTRA';
  const lower = clean.toLowerCase();
  const isIndonesian =
    /\b(buat|bikin|lagu|lirik|musik|tentang|cinta|malam|mimpi|hujan|langit|bintang|pagi|rindu|jiwa|masa|depan|indonesia)\b/.test(
      lower,
    );

  let genre: MusicArrangementSpec['genre'] = 'Pop Elektronik';
  let mood = 'Uplifting & Melodic';
  let bpm = 104;
  let keyLabel = 'C Major / A Minor';
  // C4-E4-G4, F4-A4-C5, G4-B4-D5, A3-C4-E4
  let chordProgressionHz = [
    [261.63, 329.63, 392.0],
    [220.0, 261.63, 329.63],
    [174.61, 220.0, 261.63],
    [196.0, 246.94, 293.66],
  ];
  let bassHz = [130.81, 110.0, 87.31, 98.0];
  let melodyHz = [523.25, 587.33, 659.25, 523.25, 440.0, 523.25, 392.0, 440.0];

  if (/lofi|lo-fi|chill|santai|hujan|rain|kopi|coffee|study|tidur/.test(lower)) {
    genre = 'Lo-Fi Chill';
    mood = 'Warm, Nostalgic & Relaxed';
    bpm = 82;
    keyLabel = 'F Major 7';
    chordProgressionHz = [
      [174.61, 220.0, 261.63, 329.63],
      [196.0, 246.94, 293.66, 349.23],
      [164.81, 196.0, 246.94, 293.66],
      [220.0, 261.63, 329.63, 392.0],
    ];
    bassHz = [87.31, 98.0, 82.41, 110.0];
    melodyHz = [349.23, 440.0, 392.0, 329.63, 293.66, 349.23, 329.63, 261.63];
  } else if (/synth|cyber|neon|retro|80s|electronic|edm|dance|disko|futur/.test(lower)) {
    genre = 'Synthwave';
    mood = 'Energetic Retro-Futuristic';
    bpm = 118;
    keyLabel = 'A Minor';
    chordProgressionHz = [
      [220.0, 261.63, 329.63],
      [174.61, 220.0, 261.63],
      [261.63, 329.63, 392.0],
      [196.0, 246.94, 293.66],
    ];
    bassHz = [110.0, 87.31, 130.81, 98.0];
    melodyHz = [440.0, 523.25, 659.25, 587.33, 523.25, 440.0, 392.0, 440.0];
  } else if (/epic|cinematic|orchestra|hero|perang|bintang|galaxy|semesta/.test(lower)) {
    genre = 'Epic Cinematic';
    mood = 'Expansive & Heroic';
    bpm = 96;
    keyLabel = 'D Minor';
    chordProgressionHz = [
      [146.83, 220.0, 293.66],
      [116.54, 174.61, 233.08],
      [130.81, 196.0, 261.63],
      [110.0, 164.81, 220.0],
    ];
    bassHz = [73.42, 58.27, 65.41, 55.0];
    melodyHz = [293.66, 349.23, 440.0, 523.25, 440.0, 392.0, 349.23, 329.63];
  } else if (/akustik|acoustic|ambient|tenang|damai|alam|senja/.test(lower)) {
    genre = 'Acoustic Ambient';
    mood = 'Calm & Atmospheric';
    bpm = 88;
    keyLabel = 'G Major';
    chordProgressionHz = [
      [196.0, 246.94, 293.66],
      [164.81, 196.0, 246.94],
      [130.81, 164.81, 196.0],
      [146.83, 220.0, 293.66],
    ];
    bassHz = [98.0, 82.41, 65.41, 73.42];
    melodyHz = [392.0, 493.88, 587.33, 493.88, 440.0, 392.0, 329.63, 293.66];
  }

  const theme = clean
    .replace(/^(buatkan|buat|bikin|tolong|generate|create|write|compose)\s+(lagu|lirik|musik|audio|song|music|lyrics)\s*(tentang|about|untuk|for|bertema)?\s*/i, '')
    .trim() || clean;
  const titleWords = theme.split(/\s+/).slice(0, 5).join(' ');
  const title = titleWords.charAt(0).toUpperCase() + titleWords.slice(1);

  const lyrics = isIndonesian
    ? [
        `Judul: ${title}`,
        `Genre: ${genre} · ${bpm} BPM · ${keyLabel}`,
        '',
        '[Verse 1]',
        `Di bawah cahaya malam tentang ${theme.toLowerCase()}`,
        'Langkah kecil menyusuri waktu yang tenang',
        'Setiap nada berbisik membawa harapan baru',
        'Menghidupkan cerita di dalam ruang tanpa batas',
        '',
        '[Pre-Chorus]',
        'Langit berubah warna seiring detak irama',
        'Semua bayangan perlahan menemukan sinarnya',
        '',
        '[Chorus]',
        `Ini melodi kita tentang ${theme.toLowerCase()}`,
        'Mengalun bebas menembus sunyi dan jarak',
        'Takkan padam meski waktu terus berputar',
        'Suara hati bergema dalam harmoni abadi',
        '',
        '[Verse 2]',
        'Gelombang frekuensi menyapa di ujung senja',
        'Mengikat kenangan menjadi simfoni sederhana',
        '',
        '[Outro]',
        `${title}... terus bersinar dalam nada`,
        'ASTRA WebGPU Audio Engine · Selesai.',
      ].join('\n')
    : [
        `Title: ${title}`,
        `Genre: ${genre} · ${bpm} BPM · ${keyLabel}`,
        '',
        '[Verse 1]',
        `Under glowing skies shaped by ${theme.toLowerCase()}`,
        'Every quiet pulse finds a rhythm of its own',
        'Drifting through the signal where new horizons start',
        'Turning fleeting thoughts into a living spark',
        '',
        '[Pre-Chorus]',
        'Colors rise above the static in the air',
        'Every echo calls us forward without fear',
        '',
        '[Chorus]',
        `We are singing out loud for ${theme.toLowerCase()}`,
        'Riding every wave across the endless night',
        'Hold the melody, let the frequencies shine',
        'Resonating strong until the morning light',
        '',
        '[Outro]',
        `${title}... fading softly into gold`,
        'Generated locally via ASTRA WebGPU Audio Engine.',
      ].join('\n');

  return {
    title,
    genre,
    mood,
    bpm,
    keyLabel,
    chordProgressionHz,
    melodyHz,
    bassHz,
    durationSec: 12,
    lyrics,
  };
}

/**
 * Encodes stereo normalized [-1, 1] Float32 PCM buffers into a standard 16-bit
 * RIFF WAVE byte array playable in every browser `<audio>` element.
 */
export function encodeWavFromStereoFloat32(
  left: Float32Array,
  right: Float32Array,
  sampleRate: number = 44100,
): Uint8Array {
  const numChannels = 2;
  const bitsPerSample = 16;
  const numFrames = Math.min(left.length, right.length);
  const blockAlign = (numChannels * bitsPerSample) / 8;
  const byteRate = sampleRate * blockAlign;
  const dataSize = numFrames * blockAlign;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (let i = 0; i < numFrames; i++) {
    const l = Math.max(-1, Math.min(1, left[i]));
    const r = Math.max(-1, Math.min(1, right[i]));
    view.setInt16(offset, l < 0 ? l * 0x8000 : l * 0x7fff, true);
    view.setInt16(offset + 2, r < 0 ? r * 0x8000 : r * 0x7fff, true);
    offset += 4;
  }

  return new Uint8Array(buffer);
}
