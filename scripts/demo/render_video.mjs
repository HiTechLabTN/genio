#!/usr/bin/env node
/**
 * Genio — rendu de la démo motion design (1280×720, 30 i/s, H.264 + AAC).
 *
 * Pipeline reproductible :
 *   1. génère la bande-son (scripts/demo/make_audio.py, numpy, déterministe)
 *   2. sert le dépôt en HTTP local (polices + captures réelles docs/demo/screenshots)
 *   3. rend chaque frame via Playwright/Chromium (window.renderAt(t) pure)
 *   4. encode docs/demo/genio-demo.mp4, poster.jpg, poster-intro.jpg, demo-highlight.gif
 *
 * Usage :
 *   node scripts/demo/render_video.mjs [--workers 4] [--fps 30] [--keep-frames]
 * Variables : GENIO_CHROMIUM (défaut /snap/bin/chromium), GENIO_RENDER_WORKERS
 */
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '../..');
const require = createRequire(path.join(ROOT, 'genio_client', 'package.json'));
const { chromium } = require('playwright');

const args = process.argv.slice(2);
const argValue = (flag, fallback) => {
  const i = args.indexOf(flag);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const hasFlag = (flag) => args.includes(flag);

const FPS = Number(argValue('--fps', '30'));
const WORKERS = Number(argValue('--workers', process.env.GENIO_RENDER_WORKERS || Math.min(4, os.cpus().length)));
const KEEP_FRAMES = hasFlag('--keep-frames');
const DURATION = 35.2;
const W = 1280;
const H = 720;
const FRAMES_DIR = process.env.GENIO_FRAMES_DIR || '/tmp/opencode/genio_motion_frames';
const OUT_DIR = path.join(ROOT, 'docs', 'demo');
const AUDIO_WAV = path.join(OUT_DIR, 'genio-demo-audio.wav');
const OUT_MP4 = path.join(OUT_DIR, 'genio-demo.mp4');
const OUT_GIF = path.join(OUT_DIR, 'demo-highlight.gif');
const OUT_POSTER = path.join(OUT_DIR, 'poster.jpg');
const OUT_POSTER_INTRO = path.join(OUT_DIR, 'poster-intro.jpg');
const MOTION_URL_PATH = '/scripts/demo/motion/index.html';

const run = (cmd, cmdArgs, opts = {}) => {
  const r = spawnSync(cmd, cmdArgs, { stdio: 'inherit', ...opts });
  if (r.error) throw r.error;
  if (r.status !== 0) throw new Error(`${cmd} exited with code ${r.status}`);
};

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.woff2': 'font/woff2',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
};

function startStaticServer() {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      try {
        const urlPath = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
        const file = path.normalize(path.join(ROOT, urlPath));
        if (!file.startsWith(ROOT + path.sep) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
          res.writeHead(404, { 'Content-Type': 'text/plain' });
          res.end('not found');
          return;
        }
        res.writeHead(200, {
          'Content-Type': MIME[path.extname(file)] || 'application/octet-stream',
          'Cache-Control': 'no-store',
        });
        fs.createReadStream(file).pipe(res);
      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'text/plain' });
        res.end(String(err));
      }
    });
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

async function main() {
  const required = [
    'scripts/demo/motion/index.html',
    'docs/demo/screenshots/keygate-mobile.png',
    'docs/demo/screenshots/command-mobile.png',
    'docs/demo/screenshots/answer-mobile.png',
    'docs/demo/screenshots/activity-mobile.png',
    'docs/demo/screenshots/desktop-answer.png',
  ];
  for (const rel of required) {
    if (!fs.existsSync(path.join(ROOT, rel))) throw new Error(`asset manquant: ${rel}`);
  }
  fs.mkdirSync(OUT_DIR, { recursive: true });

  // 1) audio
  console.log('▶ audio…');
  const py = fs.existsSync('/usr/bin/python3') ? '/usr/bin/python3' : 'python3';
  run(py, [path.join(__dirname, 'make_audio.py'), '--out', AUDIO_WAV, '--duration', String(DURATION)]);

  // 2) serveur statique + navigateur
  const server = await startStaticServer();
  const base = `http://127.0.0.1:${server.address().port}`;
  const url = base + MOTION_URL_PATH;
  const executablePath = process.env.GENIO_CHROMIUM || '/snap/bin/chromium';
  const browser = await chromium.launch({
    headless: true,
    executablePath,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--force-color-profile=srgb', '--hide-scrollbars'],
  });

  try {
    fs.rmSync(FRAMES_DIR, { recursive: true, force: true });
    fs.mkdirSync(FRAMES_DIR, { recursive: true });
    const total = Math.round(DURATION * FPS);
    const framePath = (i) => path.join(FRAMES_DIR, `f_${String(i).padStart(5, '0')}.png`);
    let done = 0;
    const t0 = Date.now();
    let lastLog = 0;

    const worker = async (w) => {
      const ctx = await browser.newContext({
        viewport: { width: W, height: H },
        deviceScaleFactor: 1,
        locale: 'ar-TN',
        reducedMotion: 'no-preference',
      });
      const page = await ctx.newPage();
      page.on('pageerror', (e) => console.error('pageerror:', e.message));
      await page.goto(url, { waitUntil: 'load', timeout: 45000 });
      await page.waitForFunction(
        () => typeof window.renderAt === 'function' && window.DURATION > 0
          && [...document.images].every((img) => img.complete && img.naturalWidth > 0),
        null, { timeout: 45000 });
      await page.evaluate(async () => {
        // Charger explicitement les 3 graisses utilisées (évite d'attendre
        // des FontFace déclarées mais jamais rendues → .loaded jamais résolue)
        await Promise.all([
          document.fonts.load('400 16px Orbitron'),
          document.fonts.load('700 16px Orbitron'),
          document.fonts.load('900 16px Orbitron'),
        ]);
        await document.fonts.ready;
        if (document.fonts.status !== 'loaded') {
          await new Promise((resolve) => document.fonts.addEventListener('loadingdone', resolve));
        }
      });
      for (let i = w; i < total; i += WORKERS) {
        await page.evaluate((time) => window.renderAt(time), i / FPS);
        await page.screenshot({ path: framePath(i), type: 'png' });
        done += 1;
        const now = Date.now();
        if (now - lastLog > 4000) {
          lastLog = now;
          const el = (now - t0) / 1000;
          console.log(`  frames ${done}/${total} (${(done / el).toFixed(1)} fps, ${el.toFixed(0)}s)`);
        }
      }
      await ctx.close();
    };

    console.log(`▶ rendu ${total} frames (${WORKERS} workers, ${W}×${H}@${FPS})…`);
    await Promise.all(Array.from({ length: WORKERS }, (_, w) => worker(w)));
    console.log(`  rendu terminé en ${((Date.now() - t0) / 1000).toFixed(1)}s`);

    // Poster images (frames exactes)
    const frameAt = (sec) => framePath(Math.min(total - 1, Math.round(sec * FPS)));
    run('ffmpeg', ['-y', '-loglevel', 'error', '-i', frameAt(15.9), '-q:v', '2', OUT_POSTER]);
    run('ffmpeg', ['-y', '-loglevel', 'error', '-i', frameAt(2.8), '-q:v', '2', OUT_POSTER_INTRO]);

    // 4) encodage H.264 + AAC
    console.log('▶ encodage H.264…');
    run('ffmpeg', [
      '-y', '-loglevel', 'error', '-stats',
      '-framerate', String(FPS),
      '-i', path.join(FRAMES_DIR, 'f_%05d.png'),
      '-i', AUDIO_WAV,
      '-c:v', 'libx264', '-preset', 'slow', '-crf', '17',
      '-profile:v', 'high', '-level', '4.0',
      '-pix_fmt', 'yuv420p',
      '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709',
      '-c:a', 'aac', '-b:a', '192k', '-ar', '48000',
      '-movflags', '+faststart', '-shortest',
      OUT_MP4,
    ]);

    // 5) GIF highlight (scène 3 : requête → réponse)
    console.log('▶ GIF highlight…');
    run('ffmpeg', [
      '-y', '-loglevel', 'error',
      '-ss', '9.55', '-t', '8.2', '-i', OUT_MP4,
      '-filter_complex',
      '[0:v] fps=12,scale=640:-1:flags=lanczos,split[s0][s1];[s0] palettegen=stats_mode=diff[p];[s1][p] paletteuse=dither=bayer:bayer_scale=4',
      OUT_GIF,
    ]);
  } finally {
    await browser.close();
  }

  // 6) nettoyage frames (sauf --keep-frames)
  if (!KEEP_FRAMES) fs.rmSync(FRAMES_DIR, { recursive: true, force: true });

  // 7) ffprobe + tailles
  const probe = spawnSync('ffprobe', [
    '-v', 'error', '-show_entries',
    'format=duration,size,bit_rate:stream=codec_name,width,height,r_frame_rate,channels,sample_rate',
    '-of', 'json', OUT_MP4,
  ], { encoding: 'utf8' });
  if (probe.status === 0) console.log('ffprobe:', probe.stdout.trim());
  for (const f of [OUT_MP4, OUT_POSTER, OUT_POSTER_INTRO, OUT_GIF, AUDIO_WAV]) {
    if (fs.existsSync(f)) {
      console.log(`  ${path.relative(ROOT, f)} — ${(fs.statSync(f).size / 1024 / 1024).toFixed(2)} MB`);
    }
  }
  server.close();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
