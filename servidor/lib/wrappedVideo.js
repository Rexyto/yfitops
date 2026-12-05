import { randomInt } from 'node:crypto';
import { createCanvas, loadImage, GlobalFonts } from '@napi-rs/canvas';
import { once } from 'node:events';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { AUDIO_EXTS, CANCIONES_DIR, PLAYLIST_DIR, PORTADAS_DIR, ROOT_DIR } from './config.js';
import { normalizeCoverName, parseTrackFilename } from './covers.js';

const WIDTH = 720;
const HEIGHT = 1280;
const FPS = 30;
const SCENE_SECONDS = 4;
const SCENE_COUNT = 9;
const FINAL_SCENE_SECONDS = 8;
const TOTAL_SECONDS = SCENE_SECONDS * (SCENE_COUNT - 1) + FINAL_SCENE_SECONDS;
const TRANSITION = 0.8;
const RANDOM_BED_SECONDS = SCENE_SECONDS * 2;
const TOP_SONG_SECONDS = SCENE_SECONDS * 2;
const GENRE_SONG_SECONDS = TOTAL_SECONDS - RANDOM_BED_SECONDS - TOP_SONG_SECONDS;
const LOGO_PATH = path.join(ROOT_DIR, 'logo.png');

// Fuentes gordas si existen (Windows); si no, cae a lo que haya
for (const file of ['C:\\Windows\\Fonts\\seguibl.ttf', 'C:\\Windows\\Fonts\\ariblk.ttf']) {
  try { if (existsSync(file)) GlobalFonts.registerFromPath(file); } catch { /* ignorar */ }
}
const FONT = '"Segoe UI Black", "Arial Black", "Inter", "DejaVu Sans", Arial, sans-serif';
const font = (weight, size) => `${weight} ${size}px ${FONT}`;

// bg: degradado de fondo · blobs: luces en movimiento · accent/accent2: textos y barras
const PALETTES = [
  { bg: ['#03130c', '#06301f'], blobs: ['#1ed760', '#00c2a8', '#8cffb5'], accent: '#1ed760', accent2: '#b6ffd0' },
  { bg: ['#040b24', '#0a2158'], blobs: ['#2f6bff', '#00c2ff', '#8a5bff'], accent: '#5aa2ff', accent2: '#9be7ff' },
  { bg: ['#0f0626', '#2b0b57'], blobs: ['#8f4dff', '#ff3fa4', '#4d5bff'], accent: '#c49bff', accent2: '#ff8fd0' },
  { bg: ['#1c0710', '#4a1024'], blobs: ['#ff5a3d', '#ffb02e', '#ff2d7a'], accent: '#ffb02e', accent2: '#ff7a59' },
  { bg: ['#03161a', '#06383f'], blobs: ['#00d1b2', '#2fa8ff', '#7dffd9'], accent: '#3be8d0', accent2: '#a6fff1' },
  { bg: ['#190522', '#47103f'], blobs: ['#ff4fb3', '#9b5cff', '#ff8a5c'], accent: '#ff7ac8', accent2: '#ffc2e6' },
  { bg: ['#050b22', '#101f55'], blobs: ['#4d7cff', '#1ed7a8', '#b05cff'], accent: '#7fa8ff', accent2: '#7dffe0' },
  { bg: ['#03130c', '#06301f'], blobs: ['#1ed760', '#00c2a8', '#8cffb5'], accent: '#1ed760', accent2: '#b6ffd0' },
  { bg: ['#06150f', '#102d22'], blobs: ['#1ed760', '#00c2a8', '#8cffb5'], accent: '#1ed760', accent2: '#b6ffd0' },
];
// desde dónde "explota" la transición hacia cada escena
const TRANSITION_ORIGINS = [
  [360, 640], [360, 330], [360, 700], [330, 500], [360, 330], [360, 640], [360, 560], [360, 640],
];
const TRANSITIONS = ['circle', 'slide', 'zoom', 'wipe', 'blur', 'flip', 'circle', 'zoom'];

// ───────────────────────── utilidades ─────────────────────────
const clamp = (value, min = 0, max = 1) => Math.min(max, Math.max(min, value));
const lerp = (a, b, t) => a + (b - a) * t;
const prog = (t, start, dur) => clamp((t - start) / dur);
const ease = {
  out: v => 1 - Math.pow(1 - clamp(v), 3),
  outExpo: v => (clamp(v) === 1 ? 1 : 1 - Math.pow(2, -10 * clamp(v))),
  inOut: v => { v = clamp(v); return v < 0.5 ? 4 * v * v * v : 1 - Math.pow(-2 * v + 2, 3) / 2; },
  back: v => { v = clamp(v); const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(v - 1, 3) + c1 * Math.pow(v - 1, 2); },
  elastic: v => { v = clamp(v); return v === 0 || v === 1 ? v : Math.pow(2, -9 * v) * Math.sin((v * 10 - 0.75) * (2 * Math.PI / 3)) + 1; },
};
const rgba = (hex, alpha = 1) => {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${alpha})`;
};
const rand = seed => { const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
const formatNumber = value => Math.round(Number(value) || 0).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
const cleanText = value => String(value ?? '').replace(/[\r\n\t]+/g, ' ').trim();

function roundedRect(context, x, y, width, height, radius) {
  const r = Math.max(0, Math.min(radius, width / 2, height / 2));
  context.beginPath();
  context.moveTo(x + r, y);
  context.arcTo(x + width, y, x + width, y + height, r);
  context.arcTo(x + width, y + height, x, y + height, r);
  context.arcTo(x, y + height, x, y, r);
  context.arcTo(x, y, x + width, y, r);
  context.closePath();
}

function setSpacing(context, px) {
  if ('letterSpacing' in context) context.letterSpacing = `${px}px`;
}

function drawText(context, value, x, y, o = {}) {
  const { size = 40, weight = 800, color = '#fff', align = 'left', alpha = 1, scale = 1, rotate = 0, spacing = 0, shadow = false } = o;
  if (alpha <= 0.001) return;
  context.save();
  context.globalAlpha *= alpha;
  context.translate(x, y);
  if (rotate) context.rotate(rotate);
  context.scale(scale, scale);
  context.font = font(weight, size);
  context.textAlign = align;
  context.textBaseline = 'alphabetic';
  setSpacing(context, spacing);
  if (shadow) { context.shadowColor = 'rgba(0,0,0,0.35)'; context.shadowBlur = 24; context.shadowOffsetY = 6; }
  context.fillStyle = color;
  context.fillText(String(value), 0, 0);
  context.restore();
}

// recorta con "…" si no cabe
function fitText(context, value, maxWidth) {
  let text = cleanText(value);
  if (context.measureText(text).width <= maxWidth) return text;
  while (text && context.measureText(`${text}…`).width > maxWidth) text = text.slice(0, -1);
  return `${text.trimEnd()}…`;
}

function wrapLines(context, value, maxWidth, maxLines = 3) {
  const words = cleanText(value).split(/\s+/).filter(Boolean);
  const lines = [];
  let line = '';
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (line && context.measureText(next).width > maxWidth) { lines.push(line); line = word; } else line = next;
  }
  if (line) lines.push(line);
  if (lines.length > maxLines) {
    lines.length = maxLines;
    lines[maxLines - 1] = fitText(context, `${lines[maxLines - 1]} …`, maxWidth);
  }
  return lines;
}

// texto que sube desde una máscara
function revealText(context, value, x, y, o, p) {
  const size = o.size || 40;
  if (p <= 0) return;
  context.save();
  context.beginPath();
  context.rect(0, y - size * 1.05, WIDTH, size * 1.45);
  context.clip();
  drawText(context, value, x, y + (1 - ease.out(p)) * size * 1.25, { ...o, alpha: 1 });
  context.restore();
}

// texto que se encoge si no cabe en maxWidth
function fitNumber(context, value, x, y, maxWidth, o) {
  context.save();
  context.font = font(o.weight || 900, o.size);
  const width = context.measureText(value).width;
  context.restore();
  const fit = Math.min(1, maxWidth / Math.max(1, width));
  drawText(context, value, x, y, { ...o, scale: (o.scale || 1) * fit });
}

function pill(context, value, cx, cy, { size = 26, color = '#fff', bg = 'rgba(255,255,255,0.14)', alpha = 1, scale = 1 } = {}) {
  context.save();
  context.translate(cx, cy);
  context.scale(scale, scale);
  context.globalAlpha *= alpha;
  context.font = font(800, size);
  setSpacing(context, 1);
  const w = context.measureText(value).width + 52;
  const h = size + 28;
  context.fillStyle = bg;
  roundedRect(context, -w / 2, -h / 2, w, h, h / 2);
  context.fill();
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.fillStyle = color;
  context.fillText(value, 0, 2);
  context.restore();
}

function noteGlyph(context, cx, cy, size, color) {
  // nota musical dibujada con formas (no depende de la fuente)
  context.save();
  context.translate(cx, cy);
  context.fillStyle = color;
  context.strokeStyle = color;
  context.lineWidth = size * 0.1;
  context.lineCap = 'round';
  context.beginPath();
  context.ellipse(-size * 0.2, size * 0.28, size * 0.22, size * 0.16, -0.4, 0, Math.PI * 2);
  context.fill();
  context.beginPath();
  context.moveTo(-size * 0.03, size * 0.22);
  context.lineTo(-size * 0.03, -size * 0.38);
  context.lineTo(size * 0.3, -size * 0.28);
  context.stroke();
  context.restore();
}

// ───────────────────────── elementos ─────────────────────────
function drawBackground(context, time, palette) {
  const gradient = context.createLinearGradient(0, 0, WIDTH * 0.35, HEIGHT);
  gradient.addColorStop(0, palette.bg[0]);
  gradient.addColorStop(1, palette.bg[1]);
  context.fillStyle = gradient;
  context.fillRect(0, 0, WIDTH, HEIGHT);

  context.save();
  context.globalCompositeOperation = 'screen';
  palette.blobs.forEach((color, index) => {
    const x = WIDTH * (0.5 + 0.45 * Math.sin(time * 0.45 + index * 2.1));
    const y = HEIGHT * (0.5 + 0.40 * Math.cos(time * 0.34 + index * 1.7));
    const radius = 480 + 80 * Math.sin(time * 0.8 + index);
    const glow = context.createRadialGradient(x, y, 0, x, y, radius);
    glow.addColorStop(0, rgba(color, 0.5));
    glow.addColorStop(1, rgba(color, 0));
    context.fillStyle = glow;
    context.fillRect(0, 0, WIDTH, HEIGHT);
  });
  context.restore();

  for (let i = 0; i < 36; i++) {
    const speed = 14 + rand(i) * 40;
    const x = rand(i + 50) * WIDTH + Math.sin(time * 0.7 + i) * 18;
    const y = HEIGHT - ((rand(i + 99) * HEIGHT + time * speed) % (HEIGHT + 40)) + 20;
    context.fillStyle = `rgba(255,255,255,${(0.08 + 0.22 * rand(i + 3)) * (0.6 + 0.4 * Math.sin(time * 3 + i))})`;
    context.beginPath();
    context.arc(x, y, 1.5 + rand(i + 7) * 3.2, 0, Math.PI * 2);
    context.fill();
  }

  const vignette = context.createRadialGradient(WIDTH / 2, HEIGHT / 2, HEIGHT * 0.35, WIDTH / 2, HEIGHT / 2, HEIGHT * 0.82);
  vignette.addColorStop(0, 'rgba(0,0,0,0)');
  vignette.addColorStop(1, 'rgba(0,0,0,0.45)');
  context.fillStyle = vignette;
  context.fillRect(0, 0, WIDTH, HEIGHT);
}

function drawHeader(context, time, slideIndex, palette) {
  const gap = 8;
  const segment = (WIDTH - 112 - gap * (SCENE_COUNT - 1)) / SCENE_COUNT;
  const localTime = time - slideIndex * SCENE_SECONDS;
  for (let i = 0; i < SCENE_COUNT; i++) {
    const x = 56 + i * (segment + gap);
    context.fillStyle = 'rgba(255,255,255,0.18)';
    roundedRect(context, x, 62, segment, 5, 2.5);
    context.fill();
    const fill = i < slideIndex ? 1 : i === slideIndex ? clamp(localTime / SCENE_SECONDS) : 0;
    if (fill > 0) {
      context.fillStyle = '#ffffff';
      roundedRect(context, x, 62, Math.max(5, segment * fill), 5, 2.5);
      context.fill();
    }
  }
  drawText(context, 'YFITOPS  ·  WRAPPED', 58, 112, { size: 18, weight: 800, color: palette.accent2, spacing: 2 });
  drawText(context, `${String(slideIndex + 1).padStart(2, '0')} / ${String(SCENE_COUNT).padStart(2, '0')}`, WIDTH - 58, 112, { size: 18, weight: 800, color: 'rgba(255,255,255,0.6)', align: 'right', spacing: 2 });
}

function ringsPulse(context, time, cx, cy, color, count = 4, speed = 0.5) {
  for (let i = 0; i < count; i++) {
    const phase = (time * speed + i / count) % 1;
    context.strokeStyle = rgba(color, (1 - phase) * 0.45);
    context.lineWidth = 2 + (1 - phase) * 6;
    context.beginPath();
    context.arc(cx, cy, 70 + phase * 520, 0, Math.PI * 2);
    context.stroke();
  }
}

function drawEqualizer(context, time, palette, progress = 1) {
  const count = 22;
  const gap = 8;
  const width = (WIDTH - 116 - gap * (count - 1)) / count;
  for (let i = 0; i < count; i++) {
    const wave = Math.abs(Math.sin(time * 3.1 + i * 0.55)) * 0.55 + Math.abs(Math.sin(time * 5.3 + i * 1.3)) * 0.45;
    const grow = ease.out(clamp(progress * 1.5 - (i / count) * 0.5));
    const height = Math.max(width, (24 + wave * 130) * grow);
    const x = 58 + i * (width + gap);
    const y = HEIGHT - 90 - height;
    const bar = context.createLinearGradient(0, y, 0, y + height);
    bar.addColorStop(0, palette.accent2);
    bar.addColorStop(1, palette.accent);
    context.fillStyle = bar;
    roundedRect(context, x, y, width, height, width / 2);
    context.fill();
  }
}

function drawCover(context, image, x, y, size, palette) {
  const radius = Math.min(28, size * 0.14);
  context.save();
  context.shadowColor = 'rgba(0,0,0,0.5)';
  context.shadowBlur = size * 0.18;
  context.shadowOffsetY = size * 0.06;
  context.fillStyle = '#10151a';
  roundedRect(context, x, y, size, size, radius);
  context.fill();
  context.restore();

  context.save();
  roundedRect(context, x, y, size, size, radius);
  context.clip();
  if (image) {
    const scale = Math.max(size / image.width, size / image.height);
    const w = image.width * scale;
    const h = image.height * scale;
    context.drawImage(image, x + (size - w) / 2, y + (size - h) / 2, w, h);
  } else {
    const fallback = context.createLinearGradient(x, y, x + size, y + size);
    fallback.addColorStop(0, palette.accent);
    fallback.addColorStop(1, '#10151a');
    context.fillStyle = fallback;
    context.fillRect(x, y, size, size);
    noteGlyph(context, x + size / 2, y + size / 2, size * 0.55, 'rgba(255,255,255,0.9)');
  }
  // brillo diagonal suave
  const shine = context.createLinearGradient(x, y, x + size, y + size);
  shine.addColorStop(0, 'rgba(255,255,255,0.18)');
  shine.addColorStop(0.45, 'rgba(255,255,255,0)');
  context.fillStyle = shine;
  context.fillRect(x, y, size, size);
  context.restore();

  context.save();
  context.strokeStyle = 'rgba(255,255,255,0.25)';
  context.lineWidth = 2;
  roundedRect(context, x, y, size, size, radius);
  context.stroke();
  context.restore();
}

function drawVinyl(context, time, cx, cy, radius, palette) {
  context.save();
  context.translate(cx, cy);
  context.rotate(time * 1.1);
  const body = context.createRadialGradient(0, 0, radius * 0.1, 0, 0, radius);
  body.addColorStop(0, '#1b1b22');
  body.addColorStop(1, '#050507');
  context.fillStyle = body;
  context.beginPath();
  context.arc(0, 0, radius, 0, Math.PI * 2);
  context.fill();
  for (let k = 0.34; k < 0.97; k += 0.06) {
    context.strokeStyle = `rgba(255,255,255,${0.05 + 0.04 * Math.sin(k * 50)})`;
    context.lineWidth = 1.2;
    context.beginPath();
    context.arc(0, 0, radius * k, 0, Math.PI * 2);
    context.stroke();
  }
  context.strokeStyle = 'rgba(255,255,255,0.22)';
  context.lineWidth = 6;
  context.lineCap = 'round';
  context.beginPath(); context.arc(0, 0, radius * 0.85, -0.9, -0.25); context.stroke();
  context.beginPath(); context.arc(0, 0, radius * 0.85, Math.PI - 0.9, Math.PI - 0.25); context.stroke();
  const label = context.createLinearGradient(-radius * 0.3, -radius * 0.3, radius * 0.3, radius * 0.3);
  label.addColorStop(0, palette.accent2);
  label.addColorStop(1, palette.accent);
  context.fillStyle = label;
  context.beginPath(); context.arc(0, 0, radius * 0.28, 0, Math.PI * 2); context.fill();
  context.fillStyle = '#07090b';
  context.beginPath(); context.arc(0, 0, radius * 0.045, 0, Math.PI * 2); context.fill();
  context.restore();
}

function glassCard(context, x, y, w, h, radius, highlight) {
  context.save();
  context.fillStyle = 'rgba(255,255,255,0.09)';
  roundedRect(context, x, y, w, h, radius);
  context.fill();
  context.strokeStyle = highlight ? rgba(highlight, 0.75) : 'rgba(255,255,255,0.14)';
  context.lineWidth = highlight ? 2.5 : 1.5;
  roundedRect(context, x, y, w, h, radius);
  context.stroke();
  context.restore();
}

// ───────────────────────── escenas ─────────────────────────
function sceneContent(context, snapshot, slideIndex, time, images, logo) {
  const palette = PALETTES[slideIndex];
  const t = time - slideIndex * SCENE_SECONDS; // tiempo local
  const songs = snapshot.songRanking || [];
  const topSong = snapshot.mostPlayedSong || songs[0] || null;
  const CX = WIDTH / 2;

  drawBackground(context, time, palette);

  if (slideIndex === 0) {
    ringsPulse(context, t, CX, 640, palette.accent, 4, 0.45);
    pill(context, 'TU AÑO EN MÚSICA', CX, 420, {
      size: 24, color: palette.accent2, alpha: ease.out(prog(t, 0.1, 0.5)), scale: lerp(0.8, 1, ease.back(prog(t, 0.1, 0.6))),
    });
    const p = prog(t, 0.3, 1.0);
    drawText(context, String(snapshot.year), CX, 640, {
      size: 220, weight: 900, color: '#ffffff', align: 'center', shadow: true,
      alpha: ease.out(clamp(p * 2)), scale: ease.elastic(p), rotate: (1 - ease.out(p)) * -0.07,
    });
    revealText(context, cleanText(snapshot.username).slice(0, 24), CX, 740, { size: 52, weight: 900, color: palette.accent, align: 'center' }, prog(t, 1.0, 0.7));
    drawText(context, 'Tu banda sonora, a tu manera.', CX, 805, { size: 30, weight: 600, color: 'rgba(255,255,255,0.8)', align: 'center', alpha: ease.out(prog(t, 1.5, 0.6)) });
    drawEqualizer(context, t, palette, prog(t, 1.2, 1.0));
  } else if (slideIndex === 1) {
    revealText(context, 'Tus canciones top', 58, 235, { size: 56, weight: 900, color: '#fff' }, prog(t, 0.1, 0.7));
    const rows = songs.slice(0, 5);
    const maxPlays = Math.max(1, ...rows.map(s => Number(s.playCount) || 0));
    rows.forEach((song, index) => {
      const y = 290 + index * 172;
      const p = ease.out(prog(t, 0.35 + index * 0.17, 0.7));
      context.save();
      context.globalAlpha *= p;
      context.translate((1 - p) * 120, 0);
      glassCard(context, 52, y, WIDTH - 104, 150, 28, index === 0 ? palette.accent : null);
      drawCover(context, images.get(String(song.id)), 70, y + 17, 116, palette);
      drawText(context, String(index + 1).padStart(2, '0'), 208, y + 56, { size: 44, weight: 900, color: index === 0 ? palette.accent : palette.accent2 });
      context.font = font(800, 27);
      drawText(context, fitText(context, song.title || 'Canción', 300), 208, y + 96, { size: 27, weight: 800, color: '#fff' });
      drawText(context, `${formatNumber(song.playCount)} reproducciones`, WIDTH - 76, y + 60, { size: 20, weight: 800, color: palette.accent2, align: 'right' });
      // barra de reproducciones relativa
      const bw = WIDTH - 104 - 156 - 24;
      context.fillStyle = 'rgba(255,255,255,0.12)';
      roundedRect(context, 208, y + 114, bw, 10, 5);
      context.fill();
      const fill = bw * clamp((Number(song.playCount) || 0) / maxPlays) * ease.outExpo(prog(t, 0.8 + index * 0.17, 1.0));
      if (fill > 1) {
        const g = context.createLinearGradient(208, 0, 208 + bw, 0);
        g.addColorStop(0, palette.accent); g.addColorStop(1, palette.accent2);
        context.fillStyle = g;
        roundedRect(context, 208, y + 114, Math.max(10, fill), 10, 5);
        context.fill();
      }
      context.restore();
    });
  } else if (slideIndex === 2) {
    ringsPulse(context, t, CX, 900, palette.accent2, 4, 0.5);
    drawText(context, 'PERO HA HABIDO UNA…', CX, 400, { size: 30, weight: 800, color: palette.accent2, align: 'center', spacing: 3, alpha: ease.out(prog(t, 0.1, 0.5)) });
    const lines = ['canción', 'que siempre', 'te ha llamado', 'la atención'];
    lines.forEach((line, i) => {
      const p = prog(t, 0.6 + i * 0.4, 0.7);
      drawText(context, line, CX, 530 + i * 105, {
        size: 78, weight: 900, align: 'center', color: i === lines.length - 1 ? palette.accent : '#ffffff',
        alpha: ease.out(clamp(p * 2)), scale: lerp(0.6, 1, ease.back(p)), rotate: (1 - ease.out(p)) * (i % 2 ? 0.05 : -0.05), shadow: true,
      });
    });
    // puntos suspensivos animados
    const dots = Math.floor(clamp((t - 2.4) / 0.9) * 3.99);
    for (let i = 0; i < 3; i++) {
      context.fillStyle = rgba(palette.accent, i < dots ? 1 : 0.2);
      context.beginPath();
      context.arc(CX + (i - 1) * 44, 1000, 11, 0, Math.PI * 2);
      context.fill();
    }
  } else if (slideIndex === 3) {
    const p = prog(t, 0.2, 1.0);
    const coverX = 330, coverY = 270, size = 400;
    // halo
    context.save();
    context.globalCompositeOperation = 'screen';
    const halo = context.createRadialGradient(coverX, coverY + size / 2, 0, coverX, coverY + size / 2, 420);
    halo.addColorStop(0, rgba(palette.accent, 0.35 * ease.out(p)));
    halo.addColorStop(1, rgba(palette.accent, 0));
    context.fillStyle = halo;
    context.fillRect(0, 100, WIDTH, 800);
    context.restore();
    // vinilo asomando por detrás
    const slide = ease.out(prog(t, 0.7, 1.1));
    context.save();
    context.globalAlpha *= ease.out(prog(t, 0.6, 0.4));
    drawVinyl(context, t, coverX + 130 * slide, coverY + size / 2, 195, palette);
    context.restore();
    // portada
    context.save();
    const s = ease.back(p);
    context.translate(coverX, coverY + size / 2);
    context.scale(s, s);
    context.rotate((1 - ease.out(p)) * -0.12);
    if (topSong) drawCover(context, images.get(String(topSong.id)), -size / 2, -size / 2, size, palette);
    else drawCover(context, null, -size / 2, -size / 2, size, palette);
    context.restore();

    drawText(context, 'TU CANCIÓN MÁS ESCUCHADA', CX, 850, { size: 22, weight: 800, color: palette.accent2, align: 'center', spacing: 3, alpha: ease.out(prog(t, 1.2, 0.5)) });
    context.font = font(900, 50);
    const titleLines = wrapLines(context, topSong?.title || 'Tu próxima favorita', WIDTH - 110, 2);
    titleLines.forEach((line, i) => revealText(context, line, CX, 920 + i * 60, { size: 50, weight: 900, color: '#fff', align: 'center' }, prog(t, 1.4 + i * 0.15, 0.7)));
    const plays = Math.round((Number(topSong?.playCount) || 0) * ease.outExpo(prog(t, 1.8, 1.6)));
    const baseY = 920 + titleLines.length * 60 + 50;
    drawText(context, `${formatNumber(plays)} reproducciones`, CX, baseY, { size: 34, weight: 900, color: palette.accent, align: 'center', alpha: ease.out(prog(t, 1.8, 0.5)) });
  } else if (slideIndex === 4) {
    revealText(context, 'Tus géneros', 58, 235, { size: 56, weight: 900, color: '#fff' }, prog(t, 0.1, 0.7));
    const genres = (snapshot.genres || []).slice(0, 5);
    const maxCount = Math.max(1, ...genres.map(g => Number(g.playCount) || 0));
    genres.forEach((genre, index) => {
      const y = 320 + index * 140;
      const p = ease.out(prog(t, 0.3 + index * 0.15, 0.6));
      const fill = clamp((Number(genre.playCount) || 0) / maxCount) * ease.outExpo(prog(t, 0.5 + index * 0.15, 1.1));
      context.save();
      context.globalAlpha *= p;
      context.translate((1 - p) * -90, 0);
      glassCard(context, 58, y, WIDTH - 116, 112, 28, index === 0 ? palette.accent : null);
      drawText(context, String(index + 1), 100, y + 70, { size: 46, weight: 900, color: index === 0 ? palette.accent : palette.accent2, align: 'center' });
      context.font = font(800, 30);
      drawText(context, fitText(context, genre.name, 330), 146, y + 52, { size: 30, weight: 800, color: '#ffffff' });
      drawText(context, `${formatNumber(genre.playCount)} reproducciones`, WIDTH - 86, y + 52, { size: 20, weight: 900, color: palette.accent2, align: 'right' });
      const trackX = 146, trackW = WIDTH - 116 - 88 - 24;
      context.fillStyle = 'rgba(255,255,255,0.14)';
      roundedRect(context, trackX, y + 70, trackW, 16, 8);
      context.fill();
      const barW = Math.max(16, trackW * fill);
      const g = context.createLinearGradient(trackX, 0, trackX + trackW, 0);
      g.addColorStop(0, palette.accent); g.addColorStop(1, palette.accent2);
      context.fillStyle = g;
      roundedRect(context, trackX, y + 70, barW, 16, 8);
      context.fill();
      context.restore();
    });
  } else if (slideIndex === 5) {
    const minutes = Number(snapshot.totalMinutes) || 0;
    drawText(context, 'TODO ESE TIEMPO CONTIGO', CX, 400, { size: 28, weight: 800, color: palette.accent2, align: 'center', spacing: 3, alpha: ease.out(prog(t, 0.1, 0.5)) });
    const value = formatNumber(minutes * ease.outExpo(prog(t, 0.4, 2.2)));
    const pop = 1 + 0.05 * Math.sin(clamp((t - 2.7) / 0.5) * Math.PI);
    context.save();
    context.globalCompositeOperation = 'screen';
    const glow = context.createRadialGradient(CX, 560, 0, CX, 560, 380);
    glow.addColorStop(0, rgba(palette.accent, 0.3)); glow.addColorStop(1, rgba(palette.accent, 0));
    context.fillStyle = glow; context.fillRect(0, 200, WIDTH, 700);
    context.restore();
    fitNumber(context, value, CX, 640, WIDTH - 90, { size: 190, weight: 900, color: '#fff', align: 'center', alpha: ease.out(prog(t, 0.3, 0.4)), scale: pop, shadow: true });
    revealText(context, 'MINUTOS ESCUCHADOS', CX, 735, { size: 40, weight: 900, color: palette.accent, align: 'center', spacing: 3 }, prog(t, 1.0, 0.6));
    drawText(context, 'de música durante el año.', CX, 805, { size: 30, weight: 600, color: 'rgba(255,255,255,0.8)', align: 'center', alpha: ease.out(prog(t, 1.6, 0.6)) });
    drawEqualizer(context, t, palette, prog(t, 0.6, 1.0));
  } else if (slideIndex === 6) {
    const days = Number(snapshot.daysRounded) || 0;
    const fraction = clamp(days / 365);
    drawText(context, 'Y ESO SIGNIFICA', CX, 400, { size: 28, weight: 800, color: palette.accent2, align: 'center', spacing: 3, alpha: ease.out(prog(t, 0.1, 0.5)) });
    // anillo de progreso (días del año)
    const ringY = 640, ringR = 195;
    context.save();
    context.lineCap = 'round';
    context.lineWidth = 26;
    context.strokeStyle = 'rgba(255,255,255,0.12)';
    context.beginPath(); context.arc(CX, ringY, ringR, 0, Math.PI * 2); context.stroke();
    const sweep = Math.max(0.001, fraction * ease.outExpo(prog(t, 0.4, 1.8))) * Math.PI * 2;
    const ringGradient = context.createLinearGradient(CX - ringR, ringY - ringR, CX + ringR, ringY + ringR);
    ringGradient.addColorStop(0, palette.accent); ringGradient.addColorStop(1, palette.accent2);
    context.strokeStyle = ringGradient;
    context.shadowColor = rgba(palette.accent, 0.8); context.shadowBlur = 28;
    context.beginPath(); context.arc(CX, ringY, ringR, -Math.PI / 2, -Math.PI / 2 + sweep); context.stroke();
    context.restore();
    const shown = Math.round(days * ease.outExpo(prog(t, 0.4, 1.8)));
    fitNumber(context, formatNumber(shown), CX, ringY + 40, 300, { size: 150, weight: 900, color: '#fff', align: 'center', alpha: ease.out(prog(t, 0.3, 0.4)), shadow: true });
    drawText(context, days === 1 ? 'DÍA' : 'DÍAS', CX, ringY + 100, { size: 30, weight: 900, color: palette.accent, align: 'center', spacing: 4, alpha: ease.out(prog(t, 0.9, 0.5)) });
    drawText(context, 'de música acompañándote.', CX, 960, { size: 32, weight: 600, color: 'rgba(255,255,255,0.85)', align: 'center', alpha: ease.out(prog(t, 1.6, 0.6)) });
    drawText(context, 'redondeando', CX, 1005, { size: 22, weight: 600, color: 'rgba(255,255,255,0.5)', align: 'center', alpha: ease.out(prog(t, 1.9, 0.6)) });
  } else if (slideIndex === 7) {
    ringsPulse(context, t, CX, 520, palette.accent, 4, 0.45);
    const p = prog(t, 0.1, 1.1);
    context.save();
    context.translate(CX, 520);
    const s = ease.elastic(p) * (1 + Math.sin(t * 2) * 0.015);
    context.globalAlpha *= ease.out(prog(t, 0.1, 0.7));
    context.scale(s, s);
    context.shadowColor = rgba(palette.accent, 0.55);
    context.shadowBlur = 36;
    roundedRect(context, -270, -115, 540, 230, 28);
    context.fillStyle = 'rgba(0,0,0,0.5)';
    context.fill();
    context.save();
    roundedRect(context, -260, -105, 520, 210, 22);
    context.clip();
    context.drawImage(logo, 82, 325, 860, 345, -260, -105, 520, 210);
    context.restore();
    context.shadowBlur = 0;
    context.restore();
    revealText(context, 'ESE FUE TU', CX, 785, { size: 36, weight: 800, color: palette.accent2, align: 'center', spacing: 4 }, prog(t, 0.9, 0.6));
    revealText(context, String(snapshot.year), CX, 920, { size: 120, weight: 900, color: '#fff', align: 'center' }, prog(t, 1.1, 0.7));
    pill(context, 'Nos vemos en el próximo Wrapped', CX, 1010, {
      size: 26, color: '#04140d', bg: palette.accent, alpha: ease.out(prog(t, 1.8, 0.5)), scale: lerp(0.8, 1, ease.back(prog(t, 1.8, 0.6))),
    });
  } else {
    const mostPlayedSong = topSong;
    const topGenre = snapshot.genres?.[0] || null;
    const rows = ease.out(prog(t, 0.15, 0.7));

    context.save();
    context.globalAlpha *= rows;
    drawText(context, 'TU AÑO EN UNA MIRADA', CX, 165, {
      size: 38, weight: 900, color: '#fff', align: 'center', spacing: 2,
    });

    glassCard(context, 40, 190, WIDTH - 80, 220, 28, palette.accent);
    drawCover(context, images.get(String(mostPlayedSong?.id)), 60, 215, 170, palette);
    drawText(context, 'CANCIÓN MÁS ESCUCHADA', 255, 250, {
      size: 19, weight: 800, color: palette.accent2, spacing: 1,
    });
    context.font = font(900, 30);
    drawText(context, fitText(context, mostPlayedSong?.title || 'Sin datos', 395), 255, 300, {
      size: 30, weight: 900, color: '#fff',
    });
    context.font = font(600, 22);
    drawText(context, fitText(context, mostPlayedSong?.artist || '', 395), 255, 340, {
      size: 22, weight: 600, color: 'rgba(255,255,255,0.78)',
    });
    drawText(context, `${formatNumber(mostPlayedSong?.playCount)} reproducciones`, 255, 380, {
      size: 20, weight: 800, color: palette.accent,
    });

    const columns = [
      { x: 40, title: 'CANCIONES TOP', items: songs.slice(0, 5), kind: 'songs' },
      { x: 370, title: 'GÉNEROS TOP', items: (snapshot.genres || []).slice(0, 5), kind: 'genres' },
    ];
    for (const column of columns) {
      glassCard(context, column.x, 435, 310, 505, 24, null);
      drawText(context, column.title, column.x + 22, 480, {
        size: 20, weight: 900, color: palette.accent2, spacing: 1,
      });
      column.items.forEach((item, index) => {
        const y = 535 + index * 75;
        const label = column.kind === 'songs' ? item.title : item.name;
        context.font = font(800, 21);
        drawText(context, String(index + 1).padStart(2, '0'), column.x + 22, y, {
          size: 19, weight: 900, color: index === 0 ? palette.accent : 'rgba(255,255,255,0.55)',
        });
        drawText(context, fitText(context, label || 'Sin datos', 230), column.x + 62, y, {
          size: 21, weight: 800, color: '#fff',
        });
        drawText(context, `${formatNumber(item.playCount)} reproducciones`, column.x + 62, y + 29, {
          size: 16, weight: 600, color: 'rgba(255,255,255,0.68)',
        });
      });
      if (column.items.length === 0) {
        drawText(context, 'Sin datos', column.x + 22, 540, {
          size: 20, weight: 600, color: 'rgba(255,255,255,0.65)',
        });
      }
    }

    glassCard(context, 40, 970, 310, 230, 24, palette.accent);
    drawText(context, 'TIEMPO ESCUCHADO', 195, 1020, {
      size: 19, weight: 800, color: palette.accent2, align: 'center', spacing: 1,
    });
    fitNumber(context, formatNumber(snapshot.totalMinutes), 195, 1110, 260, {
      size: 68, weight: 900, color: '#fff', align: 'center',
    });
    drawText(context, 'minutos de música', 195, 1155, {
      size: 19, weight: 600, color: 'rgba(255,255,255,0.72)', align: 'center',
    });

    glassCard(context, 370, 970, 310, 230, 24, palette.accent);
    drawText(context, 'GÉNERO MÁS ESCUCHADO', 525, 1020, {
      size: 18, weight: 800, color: palette.accent2, align: 'center', spacing: 1,
    });
    context.font = font(900, 30);
    drawText(context, fitText(context, topGenre?.name || 'Sin datos', 260), 525, 1100, {
      size: 30, weight: 900, color: '#fff', align: 'center',
    });
    drawText(context, topGenre ? `${formatNumber(topGenre.playCount)} reproducciones` : '', 525, 1155, {
      size: 18, weight: 600, color: 'rgba(255,255,255,0.72)', align: 'center',
    });
    context.restore();
  }
}

function drawFrame(context, snapshot, time, images, logo) {
  const slide = Math.min(SCENE_COUNT - 1, Math.floor(time / SCENE_SECONDS));
  const local = time - slide * SCENE_SECONDS;

  if (slide > 0 && local < TRANSITION) {
    sceneContent(context, snapshot, slide - 1, time, images, logo);
    const p = ease.inOut(local / TRANSITION);
    const [ox, oy] = TRANSITION_ORIGINS[slide - 1];
    const transition = TRANSITIONS[slide - 1];
    context.save();
    if (transition === 'slide') {
      context.beginPath();
      context.rect(WIDTH * (1 - p), 0, WIDTH * p, HEIGHT);
      context.clip();
      context.translate(WIDTH * (1 - p), 0);
      sceneContent(context, snapshot, slide, time, images, logo);
      context.translate(-WIDTH * (1 - p), 0);
    } else if (transition === 'zoom') {
      context.translate(WIDTH / 2, HEIGHT / 2);
      context.scale(0.72 + p * 0.28, 0.72 + p * 0.28);
      context.translate(-WIDTH / 2, -HEIGHT / 2);
      context.globalAlpha = p;
      sceneContent(context, snapshot, slide, time, images, logo);
    } else if (transition === 'wipe') {
      context.beginPath();
      context.rect(0, HEIGHT * (1 - p), WIDTH, HEIGHT * p);
      context.clip();
      sceneContent(context, snapshot, slide, time, images, logo);
    } else if (transition === 'flip') {
      context.translate(WIDTH / 2, 0);
      context.scale(Math.max(0.001, Math.cos(p * Math.PI / 2)), 1);
      context.translate(-WIDTH / 2, 0);
      context.globalAlpha = 0.35 + p * 0.65;
      sceneContent(context, snapshot, slide, time, images, logo);
    } else if (transition === 'blur') {
      context.filter = `blur(${Math.round((1 - p) * 18)}px)`;
      context.globalAlpha = p;
      sceneContent(context, snapshot, slide, time, images, logo);
      context.filter = 'none';
    } else {
      const radius = p * Math.hypot(WIDTH, HEIGHT);
      context.beginPath();
      context.arc(ox, oy, radius, 0, Math.PI * 2);
      context.clip();
      sceneContent(context, snapshot, slide, time, images, logo);
    }
    context.restore();
    if (transition === 'circle') {
      const radius = p * Math.hypot(WIDTH, HEIGHT);
      context.strokeStyle = `rgba(255,255,255,${0.55 * (1 - p)})`;
      context.lineWidth = 6;
      context.beginPath();
      context.arc(ox, oy, radius, 0, Math.PI * 2);
      context.stroke();
    }
  } else {
    sceneContent(context, snapshot, slide, time, images, logo);
  }

  drawHeader(context, time, slide, PALETTES[slide]);

  // fundido de entrada y salida
  const black = Math.max(1 - clamp(time / 0.4), clamp((time - (TOTAL_SECONDS - 0.5)) / 0.5));
  if (black > 0) {
    context.fillStyle = `rgba(0,0,0,${black})`;
    context.fillRect(0, 0, WIDTH, HEIGHT);
  }
}

// ───────────────────────── portadas y vídeo ─────────────────────────
const artworkDirectories = [
  ['/portadas/', PORTADAS_DIR],
  ['/playlist/', PLAYLIST_DIR],
  ['/Colection/', PLAYLIST_DIR],
  ['/canciones/', CANCIONES_DIR],
];

async function localArtworkPath(coverUrl) {
  if (typeof coverUrl !== 'string' || !coverUrl.trim()) return null;
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(coverUrl, 'http://localhost').pathname);
  } catch {
    return null;
  }
  const match = artworkDirectories.find(([prefix]) => pathname.toLowerCase().startsWith(prefix.toLowerCase()));
  if (!match) return null;
  const [prefix, directory] = match;
  const root = path.resolve(directory);
  const candidate = path.resolve(root, pathname.slice(prefix.length));
  const relative = path.relative(root, candidate);
  if (!relative || relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) return null;
  try {
    const stat = await fs.stat(candidate);
    return stat.isFile() ? candidate : null;
  } catch {
    return null;
  }
}

function normalizeName(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/^\d+\s*[-_.]\s*/, '')
    .replace(/\.(mp3|m4a|wav|flac|ogg|jpg|jpeg|png|webp)$/i, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLocaleLowerCase();
}

async function firstExisting(paths) {
  for (const candidate of paths) {
    try {
      const stat = await fs.stat(candidate);
      if (stat.isFile()) return candidate;
    } catch {}
  }
  return null;
}

async function localSongArtwork(song) {
  const candidates = [];
  if (song?.filename) {
    const base = path.parse(String(song.filename)).name.replace(/^\d+[-_.\s]+/, '');
    candidates.push(
      path.join(CANCIONES_DIR, `${base}.jpg`),
      path.join(CANCIONES_DIR, `${base}.jpeg`),
      path.join(CANCIONES_DIR, `${base}.png`),
      path.join(CANCIONES_DIR, `${base}.webp`),
      path.join(CANCIONES_DIR, `${song.id}.jpg`),
      path.join(CANCIONES_DIR, `${song.id}.jpeg`),
      path.join(CANCIONES_DIR, `${song.id}.png`),
      path.join(CANCIONES_DIR, `${song.id}.webp`),
    );
  }

  const embedded = await firstExisting(candidates);
  if (embedded) return embedded;

  try {
    const portadaFiles = await fs.readdir(PORTADAS_DIR);
    const wanted = new Set([
      normalizeName(song?.title),
      normalizeName(`${song?.title} ${song?.artist}`),
      normalizeName(song?.filename),
    ].filter(Boolean));
    for (const file of portadaFiles) {
      if (!/\.(jpg|jpeg|png|webp)$/i.test(file)) continue;
      const normalizedFile = normalizeName(path.parse(file).name);
      if (wanted.has(normalizedFile) || [...wanted].some(value => normalizedFile.includes(value) || value.includes(normalizedFile))) {
        const candidate = path.join(PORTADAS_DIR, file);
        const stat = await fs.stat(candidate).catch(() => null);
        if (stat?.isFile()) return candidate;
      }
    }
  } catch (error) {
    console.warn(`[WRAPPED] No se pudieron buscar portadas alternativas: ${error.message}`);
  }
  return localArtworkPath(song?.coverUrl);
}

async function loadSongArtwork(songs) {
  const images = new Map();
  await Promise.all((Array.isArray(songs) ? songs : []).map(async song => {
    const filePath = await localSongArtwork(song);
    if (!filePath) return;
    try {
      images.set(String(song.id), await loadImage(filePath));
    } catch (error) {
      console.warn(`[WRAPPED] No se pudo cargar la portada de ${cleanText(song.title)}: ${error.message}`);
    }
  }));
  return images;
}

async function localSongAudio(song) {
  const candidates = [];
  if (typeof song?.url === 'string' && song.url.trim()) {
    try {
      const pathname = decodeURIComponent(new URL(song.url, 'http://localhost').pathname);
      if (pathname.startsWith('/canciones/') || pathname.startsWith('/playlist/') || pathname.startsWith('/Colection/')) {
        if (pathname.startsWith('/canciones/')) candidates.push(path.join(CANCIONES_DIR, pathname.slice('/canciones/'.length)));
        else {
          for (const prefix of ['/playlist/', '/Colection/']) {
            if (pathname.startsWith(prefix)) candidates.push(path.join(PLAYLIST_DIR, pathname.slice(prefix.length)));
          }
        }
      }
    } catch {}
  }
  if (song?.filename) {
    candidates.push(path.join(CANCIONES_DIR, String(song.filename)));
    const parsed = path.parse(String(song.filename));
    for (const extension of AUDIO_EXTS) {
      candidates.push(path.join(CANCIONES_DIR, `${parsed.name}${extension}`));
    }
  }
  for (const candidate of candidates) {
    try {
      const stat = await fs.stat(path.resolve(candidate));
      if (stat.isFile()) return path.resolve(candidate);
    } catch {}
  }
  return null;
}

function songHasGenre(song, genreName) {
  return String(song.genre || '').split(/[,;|]/).map(value => value.trim().toLocaleLowerCase())
    .includes(String(genreName || '').toLocaleLowerCase());
}

function songsForTopGenre(snapshot, excludedSongId) {
  const genre = snapshot.genres?.[0];
  if (!genre) return [];
  return (snapshot.songRanking || []).filter(song =>
    String(song.id) !== String(excludedSongId)
    && songHasGenre(song, genre.name)
  );
}

async function findDistinctAudio(songs, excludedPaths = new Set()) {
  const candidates = songs.slice();
  while (candidates.length) {
    const song = candidates.splice(randomInt(candidates.length), 1)[0];
    const audioPath = await localSongAudio(song);
    if (!audioPath) continue;
    const canonicalPath = await fs.realpath(audioPath);
    if (!excludedPaths.has(canonicalPath)) return { song, audioPath: canonicalPath };
  }
  return null;
}

async function libraryAudioFiles() {
  const files = [];
  const scan = async directory => {
    let entries;
    try {
      entries = await fs.readdir(directory, { withFileTypes: true });
    } catch (error) {
      if (error.code === 'ENOENT') return;
      throw error;
    }

    for (const entry of entries) {
      const filePath = path.join(directory, entry.name);
      if (entry.isDirectory()) await scan(filePath);
      else if (entry.isFile() && AUDIO_EXTS.includes(path.extname(entry.name).toLowerCase())) {
        files.push(filePath);
      }
    }
  };

  await scan(PLAYLIST_DIR);
  const playlistPath = path.resolve(PLAYLIST_DIR);
  const songsPath = path.resolve(CANCIONES_DIR);
  const relativeSongsPath = path.relative(playlistPath, songsPath);
  if (relativeSongsPath === '..' || relativeSongsPath.startsWith(`..${path.sep}`) || path.isAbsolute(relativeSongsPath)) {
    await scan(CANCIONES_DIR);
  }
  return files;
}

async function randomLibraryAudio(files, excludedPaths) {
  const candidates = files.slice();
  while (candidates.length) {
    const filePath = candidates.splice(randomInt(candidates.length), 1)[0];
    let canonicalPath;
    try {
      canonicalPath = await fs.realpath(filePath);
    } catch (error) {
      if (error.code === 'ENOENT') continue;
      throw error;
    }
    if (!excludedPaths.has(canonicalPath)) return canonicalPath;
  }
  return null;
}

async function findLibrarySongAudio(song, files) {
  const title = normalizeCoverName(song?.title);
  if (!title) return null;

  const artistNames = String(song?.artist || '')
    .split(/\s*(?:,|;|&|\bfeat\.?\b)\s*/i)
    .map(normalizeCoverName)
    .filter(Boolean);
  const filename = normalizeCoverName(path.parse(String(song?.filename || '')).name);
  const parsedFiles = files.map(filePath => {
    const parsed = parseTrackFilename(path.basename(filePath));
    return {
      filePath,
      filename: normalizeCoverName(path.parse(filePath).name),
      title: normalizeCoverName(parsed.title),
      artist: normalizeCoverName(parsed.artist),
    };
  });

  const filenameMatch = filename && parsedFiles.find(file => file.filename === filename);
  const exactMatches = parsedFiles.filter(file =>
    (file.title === title && artistNames.includes(file.artist))
    || (file.artist === title && artistNames.includes(file.title))
  );
  const titleOnlyMatches = parsedFiles.filter(file =>
    file.title === title || file.artist === title
  );
  const match = filenameMatch || exactMatches[0]
    || (titleOnlyMatches.length === 1 ? titleOnlyMatches[0] : null);
  if (!match) return null;

  try {
    return await fs.realpath(match.filePath);
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

export async function generateWrappedVideo(snapshot, outputPath, onProgress = () => {}, onStage = () => {}) {
  if (!snapshot || !Number.isInteger(Number(snapshot.year))) {
    throw new Error('No hay datos válidos para generar el Wrapped');
  }
  onStage('collecting');
  const canvas = createCanvas(WIDTH, HEIGHT);
  const context = canvas.getContext('2d');
  const images = await loadWrappedArtwork(snapshot);
  const logo = await loadImage(LOGO_PATH);
  const output = path.resolve(outputPath);
  await fs.mkdir(path.dirname(output), { recursive: true });

  const ranking = Array.isArray(snapshot.songRanking) ? snapshot.songRanking : [];
  const audioPool = Array.isArray(snapshot.allSongs) && snapshot.allSongs.length
    ? snapshot.allSongs
    : ranking;
  const topSong = snapshot.mostPlayedSong || ranking[0] || null;
  const topCatalogSong = topSong && audioPool.find(song => String(song.id) === String(topSong.id));
  const topSongForAudio = topSong ? {
    ...(topCatalogSong || {}),
    ...topSong,
    filename: topSong.filename || topCatalogSong?.filename,
    url: topSong.url || topCatalogSong?.url,
  } : null;
  let libraryFiles = null;
  const getLibraryFiles = async () => {
    if (!libraryFiles) libraryFiles = await libraryAudioFiles();
    return libraryFiles;
  };
  const chooseLibraryAudio = async excludedPaths => {
    return randomLibraryAudio(await getLibraryFiles(), excludedPaths);
  };
  let topAudioPath = await localSongAudio(topSongForAudio);
  if (!topAudioPath && topSongForAudio) {
    topAudioPath = await findLibrarySongAudio(topSongForAudio, await getLibraryFiles());
    if (topAudioPath) console.warn('[WRAPPED] Audio favorito resuelto por título y artista en la biblioteca.');
  }
  const topAudio = topAudioPath ? await fs.realpath(topAudioPath) : null;
  if (topSongForAudio && !topAudio) {
    throw new Error(`No se encontró el archivo de audio de la canción más escuchada: ${cleanText(topSong.title)} - ${cleanText(topSong.artist)}.`);
  }
  const usedAudioPaths = new Set(topAudio ? [topAudio] : []);
  const genreChoice = await findDistinctAudio(
    songsForTopGenre({ ...snapshot, songRanking: audioPool }, topSong?.id),
    usedAudioPaths,
  );
  let genreAudio = genreChoice?.audioPath || null;
  if (!genreAudio) {
    console.warn('[WRAPPED] No se encontró una pista del género principal; buscando una alternativa en la biblioteca.');
    genreAudio = await chooseLibraryAudio(usedAudioPaths);
  }
  if (genreAudio) usedAudioPaths.add(genreAudio);
  const excludedSongIds = new Set(
    [topSong?.id, genreChoice?.song.id].filter(id => id !== undefined && id !== null).map(String),
  );
  const randomChoice = await findDistinctAudio(
    audioPool.filter(song => !excludedSongIds.has(String(song.id))),
    usedAudioPaths,
  );
  let randomAudio = randomChoice?.audioPath || null;
  if (!randomAudio) randomAudio = await chooseLibraryAudio(usedAudioPaths);
  if (randomAudio) usedAudioPaths.add(randomAudio);
  const audioInputs = [randomAudio, topAudio, genreAudio];
  console.info('[WRAPPED] Audios por tramo:', audioInputs.map(filePath => filePath ? path.basename(filePath) : null));
  if (!randomAudio) console.warn('[WRAPPED] No hay una pista de fondo distinta disponible; ese tramo quedará en silencio.');
  if (!topAudio) console.warn('[WRAPPED] No se pudo resolver el audio de la canción más escuchada; ese tramo quedará en silencio.');
  if (!genreAudio) console.warn('[WRAPPED] No hay una canción reproducible y distinta del género principal; ese tramo quedará en silencio.');
  onStage('rendering');
  const args = [
    '-hide_banner', '-loglevel', 'error', '-y', '-filter_complex_threads', '1',
    '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${WIDTH}x${HEIGHT}`, '-r', String(FPS), '-i', '-',
  ];
  if (audioInputs.some(Boolean)) {
    for (const audioPath of audioInputs) {
      if (audioPath) args.push('-i', audioPath);
      else args.push('-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo');
    }
  }

  let audioFilter = null;
  if (audioInputs.some(Boolean)) {
    const norm = 'aresample=48000,aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo';
    const segment = (index, duration, volume, label) =>
      `[${index}:a]atrim=duration=${duration},asetpts=PTS-STARTPTS,${norm},volume=${volume},afade=t=in:d=0.4,afade=t=out:st=${duration - 0.6}:d=0.6,apad=whole_dur=${duration}[${label}]`;
    audioFilter = [
      segment(1, RANDOM_BED_SECONDS, 0.55, 'bed'),
      segment(2, TOP_SONG_SECONDS, 0.68, 'top'),
      segment(3, GENRE_SONG_SECONDS, 0.68, 'genre'),
      '[bed][top][genre]concat=n=3:v=0:a=1[a]',
    ].join(';');
  }
  args.push(
    ...(audioFilter ? ['-filter_complex', audioFilter, '-map', '0:v:0', '-map', '[a]', '-c:a', 'aac', '-b:a', '192k'] : ['-an']),
    '-t', String(TOTAL_SECONDS), '-c:v', 'libx264', '-threads', '2', '-preset', 'ultrafast',
    '-profile:v', 'baseline', '-level', '3.1',
    '-crf', '18', '-pix_fmt', 'yuv420p', '-movflags', '+faststart',
    '-metadata', `title=YFitops Wrapped ${snapshot.year}`,
    output,
  );
  const ffmpeg = spawn(process.env.FFMPEG_PATH || 'ffmpeg', args, { stdio: ['pipe', 'ignore', 'pipe'], windowsHide: true });

  let ffmpegError = '';
  ffmpeg.stderr.setEncoding('utf8');
  ffmpeg.stderr.on('data', chunk => { ffmpegError += chunk; });
  ffmpeg.stdin.on('error', () => {});
  const done = new Promise((resolve, reject) => {
    ffmpeg.once('error', error => reject(new Error(`No se pudo iniciar FFmpeg: ${error.message}`)));
    ffmpeg.once('close', code => code === 0
      ? resolve()
      : reject(new Error(ffmpegError.trim() || `FFmpeg terminó con código ${code}`)));
  });

  try {
    const totalFrames = TOTAL_SECONDS * FPS;
    let lastProgress = -1;
    for (let frame = 0; frame < totalFrames; frame++) {
      drawFrame(context, snapshot, frame / FPS, images, logo);
      const pixels = canvas.data();
      if (!ffmpeg.stdin.write(pixels)) await Promise.race([once(ffmpeg.stdin, 'drain'), done]);
      const progress = Math.floor((frame + 1) / totalFrames * 100);
      if (progress !== lastProgress) {
        lastProgress = progress;
        onProgress(progress);
      }
      if (frame % (FPS * 4) === 0) console.log(`[WRAPPED] Renderizando ${Math.round(frame / totalFrames * 100)}%`);
      await new Promise(resolve => setImmediate(resolve));
    }
    onStage('finalizing');
    ffmpeg.stdin.end();
    await done;
    onProgress(100);
    return output;
  } catch (error) {
    ffmpeg.stdin.destroy();
    if (ffmpeg.exitCode === null) ffmpeg.kill();
    throw error;
  }
}

async function loadWrappedArtwork(snapshot) {
  const images = await loadSongArtwork((snapshot.songRanking || []).slice(0, 5));
  const mostPlayedSong = snapshot.mostPlayedSong || snapshot.songRanking?.[0] || null;
  if (mostPlayedSong && !images.has(String(mostPlayedSong.id))) {
    const extra = await loadSongArtwork([mostPlayedSong]);
    extra.forEach((image, key) => images.set(key, image));
  }
  return images;
}

export async function generateWrappedSummaryPreview(snapshot) {
  if (!snapshot || !Number.isInteger(Number(snapshot.year))) {
    throw new Error('No hay datos válidos para generar la vista previa de Wrapped');
  }
  const canvas = createCanvas(WIDTH, HEIGHT);
  const context = canvas.getContext('2d');
  const images = await loadWrappedArtwork(snapshot);
  const finalSceneTime = (SCENE_COUNT - 1) * SCENE_SECONDS + FINAL_SCENE_SECONDS / 2;
  drawFrame(context, snapshot, finalSceneTime, images, null);
  return canvas.toBuffer('image/png');
}