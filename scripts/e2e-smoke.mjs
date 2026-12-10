/**
 * Smoke test E2E de la plataforma (Playwright Core + Chromium del sistema).
 *
 * Uso:
 *   npm run build && npm run preview -- --host 127.0.0.1 --port 4173
 *   CHROME_PATH=/ruta/al/chrome npm run test:e2e
 *
 * Si no se pasa CHROME_PATH, busca en ~/.cache/ms-playwright.
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright-core';

function findChrome() {
  if (process.env.CHROME_PATH && existsSync(process.env.CHROME_PATH)) {
    return process.env.CHROME_PATH;
  }
  const base = join(homedir(), '.cache', 'ms-playwright');
  if (!existsSync(base)) return null;
  const dirs = readdirSync(base).filter((d) => d.startsWith('chromium-'));
  const candidates = [];
  for (const dir of dirs) {
    for (const sub of ['chrome-linux/chrome', 'chrome-linux64/chrome', 'chrome-linux-arm64/chrome']) {
      candidates.push(join(base, dir, sub));
    }
  }
  return candidates.find((p) => existsSync(p)) ?? null;
}

const executablePath = findChrome();
if (!executablePath) {
  console.error('No encontré Chromium. Define CHROME_PATH.');
  process.exit(1);
}

const url = process.env.PLATFORM_URL ?? 'http://127.0.0.1:4173/';
const browser = await chromium.launch({
  executablePath,
  headless: true,
  args: ['--no-sandbox', '--disable-gpu'],
});
const context = await browser.newContext({ acceptDownloads: true, viewport: { width: 1440, height: 960 } });
const page = await context.newPage();
const errors = [];
page.on('console', (msg) => {
  if (msg.type() === 'error') errors.push(msg.text());
});
page.on('pageerror', (err) => errors.push(err.message));

const check = (condition, message) => {
  if (!condition) throw new Error(message);
  console.log(`✓ ${message}`);
};

try {
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(
    () => document.querySelector('[data-testid="part-count"]')?.textContent === '19',
    null,
    { timeout: 30000 },
  );
  check(true, 'P1 carga 19 piezas');

  await page.getByRole('button', { name: 'P3', exact: true }).click();
  await page.waitForFunction(
    () => document.querySelector('[data-testid="part-count"]')?.textContent === '21',
    null,
    { timeout: 30000 },
  );
  check(
    (await page.locator('body').innerText()).includes('Tubo + rodamientos 688ZZ'),
    'P3 carga 21 piezas',
  );
  await page.getByRole('button', { name: 'Corte P3', exact: true }).click();
  check(true, 'corte P3 disponible');

  await page.getByRole('button', { name: 'Ingeniería', exact: true }).click();
  check((await page.locator('body').innerText()).includes('τ tobillo'), 'modo Ingeniería');

  await page.getByRole('button', { name: 'Eléctrica', exact: true }).click();
  check((await page.locator('body').innerText()).includes('D11'), 'modo Eléctrica');

  await page.getByRole('button', { name: 'Imprimir', exact: true }).click();
  check((await page.locator('body').innerText()).includes('Anet ET4'), 'modo Imprimir');

  const [stlDownload] = await Promise.all([
    page.waitForEvent('download', { timeout: 15000 }),
    page.getByRole('button', { name: 'Exportar ensamble STL', exact: true }).click(),
  ]);
  const stlPath = join(tmpdir(), 'hl1_e2e_export.stl');
  await stlDownload.saveAs(stlPath);
  check(statSync(stlPath).size > 1000, `STL exportado (${statSync(stlPath).size} bytes)`);

  await page.getByRole('button', { name: 'Presentar', exact: true }).click();
  check((await page.locator('body').innerText()).includes('Captura PNG'), 'modo Presentar');

  await page.getByRole('button', { name: 'Ensamblar', exact: true }).click();
  await page.getByText('Tubo talón', { exact: true }).click();
  check(
    (await page.locator('body').innerText()).includes('pieza CAD'),
    'selección de pieza y inspector',
  );

  const [projectDownload] = await Promise.all([
    page.waitForEvent('download', { timeout: 15000 }),
    page.getByRole('button', { name: 'Guardar', exact: true }).click(),
  ]);
  const projectPath = join(tmpdir(), 'hl1_e2e_project.hl1proj');
  await projectDownload.saveAs(projectPath);
  const project = JSON.parse(readFileSync(projectPath, 'utf8'));
  check(project.version === 1 && project.model === 'P3', 'proyecto .hl1proj guardado');

  await page.getByRole('button', { name: 'Propio', exact: true }).click();
  await page.waitForFunction(
    () => document.querySelector('[data-testid="part-count"]')?.textContent === '0',
    null,
    { timeout: 10000 },
  );
  check(
    (await page.locator('body').innerText()).includes('Mi ensamble'),
    'escena propia vacía',
  );

  check(errors.length === 0, `sin errores de consola (${errors.length})`);
} catch (err) {
  console.error('✗', err instanceof Error ? err.message : err);
  if (errors.length) console.error('Errores de consola:', errors);
  process.exitCode = 1;
} finally {
  await browser.close();
}
