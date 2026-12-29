import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT, 'dist');
const OUT_DIR = path.join(ROOT, '.visual-check');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.woff2': 'font/woff2',
  '.ico': 'image/x-icon',
};

function findBrowserExecutable() {
  if (process.env.PLAYWRIGHT_CHROME_PATH && fs.existsSync(process.env.PLAYWRIGHT_CHROME_PATH)) {
    return process.env.PLAYWRIGHT_CHROME_PATH;
  }

  const cacheRoots = [
    process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'ms-playwright') : null,
    process.env.XDG_CACHE_HOME ? path.join(process.env.XDG_CACHE_HOME, 'ms-playwright') : null,
    process.env.HOME ? path.join(process.env.HOME, '.cache', 'ms-playwright') : null,
  ].filter(Boolean);

  for (const pwDir of cacheRoots) {
    if (!fs.existsSync(pwDir)) continue;
    const entries = fs.readdirSync(pwDir)
      .filter((name) => name.startsWith('chromium-'))
      .sort((a, b) => {
        const na = Number(a.split('-')[1]) || 0;
        const nb = Number(b.split('-')[1]) || 0;
        return nb - na;
      });
    for (const entry of entries) {
      const candidates = [
        path.join(pwDir, entry, 'chrome-win64', 'chrome.exe'),
        path.join(pwDir, entry, 'chrome-win', 'chrome.exe'),
        path.join(pwDir, entry, 'chrome-linux', 'chrome'),
      ];
      for (const c of candidates) {
        if (fs.existsSync(c)) return c;
      }
    }
  }

  const localAppData = process.env.LOCALAPPDATA;
  const systemCandidates = [
    path.join(process.env.ProgramFiles || '', 'Google', 'Chrome', 'Application', 'chrome.exe'),
    path.join(process.env['ProgramFiles(x86)'] || '', 'Google', 'Chrome', 'Application', 'chrome.exe'),
    path.join(localAppData || '', 'Google', 'Chrome', 'Application', 'chrome.exe'),
    path.join(process.env.ProgramFiles || '', 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    path.join(process.env['ProgramFiles(x86)'] || '', 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ];
  return systemCandidates.find((c) => c && fs.existsSync(c)) || null;
}

function startStaticServer(dir) {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const rawUrl = (req.url || '/').split('?')[0];
      const relPath = rawUrl === '/' ? 'index.html' : rawUrl.replace(/^\/+/, '');
      const fullPath = path.resolve(dir, relPath);
      if (fullPath !== dir && !fullPath.startsWith(dir + path.sep)) {
        res.writeHead(403);
        res.end('Forbidden');
        return;
      }
      const target = fs.existsSync(fullPath) && fs.statSync(fullPath).isFile()
        ? fullPath
        : path.join(dir, 'index.html');
      const ext = path.extname(target).toLowerCase();
      res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
      fs.createReadStream(target).pipe(res);
    });
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, url: `http://127.0.0.1:${addr.port}/` });
    });
  });
}

async function waitFrames(page, ms = 700) {
  await page.waitForTimeout(ms);
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  );
}

const STATIONS = [
  { rowLabel: 'Mercado del Sol', file: '07-station-market.png' },
  { rowLabel: 'Bahía de la Brújula', file: '08-station-compass.png' },
  { rowLabel: 'Atelier Camaleón', file: '09-station-colors.png' },
  { rowLabel: 'Cocina del Bosque', file: '10-station-recipe.png' },
  { rowLabel: 'Estación Central', file: '11-station-train.png' },
  { rowLabel: 'Plaza de Pistas', file: '12-station-detective.png' },
  { rowLabel: 'Torre del Búho', file: '13-station-words.png' },
  { rowLabel: 'Jardín de Maya', file: '14-station-garden.png' },
  { rowLabel: 'Arrecife Musical', file: '15-station-melody.png' },
  { rowLabel: 'Taller de Balanzas', file: '16-station-balance.png' },
  { rowLabel: 'Observatorio Estelar', file: '17-station-stars.png' },
  { rowLabel: 'Patio de Mosaicos', file: '18-station-mosaic.png' },
];

async function capture(page, filename, captured) {
  const full = path.join(OUT_DIR, filename);
  await page.screenshot({ path: full });
  captured.push(filename);
  console.log(`Captured ${filename}`);
}

async function main() {
  if (!fs.existsSync(DIST_DIR)) {
    throw new Error('dist/ not found. Run "npm.cmd run build" first.');
  }
  const executablePath = findBrowserExecutable();
  if (!executablePath) {
    throw new Error('No Chromium/Edge executable found. Set PLAYWRIGHT_CHROME_PATH.');
  }

  fs.mkdirSync(OUT_DIR, { recursive: true });
  for (const f of fs.readdirSync(OUT_DIR)) {
    if (f.endsWith('.png')) fs.unlinkSync(path.join(OUT_DIR, f));
  }

  const { server, url } = await startStaticServer(DIST_DIR);
  const consoleErrors = [];
  const pageErrors = [];
  const captured = [];
  let browser;

  try {
    console.log(`Using browser: ${executablePath}`);
    console.log(`Serving dist/ at ${url}`);

    browser = await chromium.launch({
      executablePath,
      headless: true,
      args: [
        '--use-gl=angle',
        '--use-angle=swiftshader',
        '--enable-webgl',
        '--enable-unsafe-swiftshader',
        '--ignore-gpu-blocklist',
        '--no-sandbox',
      ],
    });

    const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
    const page = await context.newPage();

    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => {
      pageErrors.push(String(err));
    });

    await page.goto(url, { waitUntil: 'networkidle' });
    await page.waitForSelector('.world-canvas', { timeout: 15000 });
    await waitFrames(page, 1200);

    // 1. Morning island initial view
    const canvasInfo = await page.evaluate(() => {
      const c = document.querySelector('.world-canvas');
      if (!c) return { found: false };
      const rect = c.getBoundingClientRect();
      return { found: true, width: rect.width, height: rect.height };
    });
    console.log('Canvas info:', JSON.stringify(canvasInfo));
    await capture(page, '01-island-morning.png', captured);

    // Check topbar overlap bounding boxes for diagnostics
    const hudMetrics = await page.evaluate(() => {
      const topbar = document.querySelector('.topbar')?.getBoundingClientRect();
      const tl = document.querySelector('.wh-cluster--tl')?.getBoundingClientRect();
      const tr = document.querySelector('.wh-cluster--tr')?.getBoundingClientRect();
      return { topbar, tl, tr };
    });
    console.log('HUD boxes:', JSON.stringify(hudMetrics));

    // 2. Click-to-walk on open ground
    await page.mouse.click(540, 420);
    await waitFrames(page, 450);
    await capture(page, '02-click-to-walk.png', captured);
    await waitFrames(page, 900);

    // 3. Avatar wardrobe drawer (Aspecto tab)
    await page.getByRole('button', { name: /Personaje/i }).click();
    await waitFrames(page, 900);
    await capture(page, '03-avatar-wardrobe.png', captured);

    // 4. Avatar wardrobe drawer (Equipo tab)
    await page.getByRole('button', { name: /Equipo/i }).click();
    await waitFrames(page, 350);
    await capture(page, '04-avatar-gear-tab.png', captured);

    // Close wardrobe
    await page.getByRole('button', { name: 'Cerrar vestidor' }).click();
    await waitFrames(page, 500);

    // 5. Map modal
    await page.getByRole('button', { name: /Mapa/i }).click();
    await waitFrames(page, 350);
    await capture(page, '05-map-modal.png', captured);
    await page.getByRole('button', { name: 'Cerrar mapa' }).click();
    await waitFrames(page, 350);

    // 6. Evening mood (fireflies & lanterns)
    const moodBtn = page.getByRole('button', { name: 'Cambiar ambiente de la isla' });
    await moodBtn.click(); // afternoon
    await waitFrames(page, 250);
    await moodBtn.click(); // evening
    await waitFrames(page, 650);
    await capture(page, '06-island-evening.png', captured);
    await moodBtn.click(); // back to morning
    await waitFrames(page, 400);

    // 7-18. Visit all 12 3D game stations
    for (const st of STATIONS) {
      await page.getByRole('button', { name: /Mapa/i }).click();
      await waitFrames(page, 200);
      const row = page.locator('.wm-row').filter({ hasText: st.rowLabel });
      await row.getByRole('button', { name: /Viajar/i }).click();
      await waitFrames(page, 450);

      // Click the contextual station interact button when near the landmark
      const interactBtn = page.locator('.wh-interact-btn');
      if (await interactBtn.isVisible()) {
        await interactBtn.click();
      } else {
        console.warn(`Interact button not visible at ${st.rowLabel}, pressing Enter`);
        await page.keyboard.press('Enter');
      }
      await waitFrames(page, 1000);
      await capture(page, st.file, captured);

      const exitBtn = page.getByRole('button', { name: 'Volver a la isla' });
      if (await exitBtn.isVisible()) {
        await exitBtn.click();
        await waitFrames(page, 450);
      } else {
        console.warn(`Exit button not visible at ${st.rowLabel}`);
        await page.keyboard.press('Escape');
        await waitFrames(page, 400);
      }
    }

    // 19. Album modal (LP2- code & shelves)
    await page.getByRole('button', { name: /Álbum/i }).click();
    await waitFrames(page, 350);
    await capture(page, '19-album-modal.png', captured);
    await page.getByRole('button', { name: 'Cerrar álbum' }).click();
    await waitFrames(page, 300);

    // 20. Classic 2D view
    await page.getByRole('link', { name: /Vista 2D/i }).click();
    await waitFrames(page, 600);
    await capture(page, '20-classic-2d.png', captured);

    console.log('\n=== Visual Check Summary ===');
    console.log(`Screenshots: ${captured.length}`);
    console.log(`Console errors: ${consoleErrors.length}`);
    console.log(`Page errors: ${pageErrors.length}`);
    if (consoleErrors.length) console.log('Console errors detail:', consoleErrors);
    if (pageErrors.length) console.log('Page errors detail:', pageErrors);
    if (consoleErrors.length || pageErrors.length || captured.length !== 20) {
      process.exitCode = 1;
    }
  } finally {
    if (browser) await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
