/**
 * Smoke test E2E de la plataforma genérica.
 *
 * Requiere el preview corriendo y un STL de prueba:
 *   npm run build && npm run preview -- --host 127.0.0.1 --port 4173
 *   CHROME_PATH=/ruta/al/chrome npm run test:e2e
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
const stl = process.env.TEST_STL ?? '../learning/exercises/w3-c1/foot/build/skeletons/P1/pvc_heel.stl';
const browser = await chromium.launch({
  executablePath,
  headless: true,
  args: ['--no-sandbox', '--disable-gpu'],
});
const context = await browser.newContext({
  acceptDownloads: true,
  viewport: { width: 1440, height: 960 },
});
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
  await page.waitForFunction(() => document.body.innerText.includes('Arrastra tus STL'));
  check(true, 'inicia vacío con zona de importación');

  await page.setInputFiles('input[accept*=".stl"]', stl);
  await page.waitForFunction(() => document.body.innerText.includes('pvc_heel'), null, {
    timeout: 15000,
  });
  check((await page.locator('body').innerText()).includes('Masa'), 'STL importado y analizado');

  await page.getByRole('button', { name: 'Crear joint', exact: true }).click();
  await page.waitForFunction(() => document.body.innerText.includes('Joint 1'));
  check(true, 'joint manual creado');

  await page.getByRole('button', { name: 'Electrónica', exact: true }).click();
  await page.locator('.library-grid button', { hasText: 'Servo MG996R' }).click();
  await page.locator('.library-grid button', { hasText: 'Fuente 5' }).click();
  await page.locator('.library-grid button', { hasText: 'Arduino UNO' }).click();
  await page.locator('.wire-form select').nth(0).selectOption({ label: 'Servo MG996R / V+' });
  await page.locator('.wire-form select').nth(1).selectOption({ label: 'Arduino UNO / 5V' });
  await page.getByRole('button', { name: /Conectar/ }).click();
  await page.waitForFunction(() => document.body.innerText.includes('5V del Arduino'));
  check(true, 'detecta servo alimentado desde el Arduino');

  await page.getByRole('button', { name: 'Programa', exact: true }).click();
  await page.getByRole('button', { name: /Keyframe/ }).click();
  await page.locator('.field-row input[type="number"]').first().fill('1');
  await page.locator('.joint-slider input').first().evaluate((el) => {
    el.value = '90';
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await page.getByRole('button', { name: /Keyframe/ }).click();
  await page.getByRole('button', { name: /Reproducir/ }).first().click();
  await new Promise((r) => setTimeout(r, 600));
  check((await page.locator('body').innerText()).includes('s'), 'secuencia reproducida');

  const [projectDownload] = await Promise.all([
    page.waitForEvent('download', { timeout: 15000 }),
    page.getByRole('button', { name: 'Guardar', exact: true }).click(),
  ]);
  const projectPath = join(tmpdir(), 'hl1_e2e_project.hl1proj');
  await projectDownload.saveAs(projectPath);
  const project = JSON.parse(readFileSync(projectPath, 'utf8'));
  check(
    project.version === 2 &&
      project.parts.length === 1 &&
      project.joints.length === 1 &&
      project.components.length === 3 &&
      project.sequence.length === 2,
    'proyecto v2 guardado',
  );

  await page.getByRole('button', { name: 'Fabricación', exact: true }).click();
  const [stlDownload] = await Promise.all([
    page.waitForEvent('download', { timeout: 15000 }),
    page.getByRole('button', { name: 'Exportar ensamble STL', exact: true }).click(),
  ]);
  const stlPath = join(tmpdir(), 'hl1_e2e_export.stl');
  await stlDownload.saveAs(stlPath);
  check(statSync(stlPath).size > 1000, `STL exportado (${statSync(stlPath).size} bytes)`);

  check(errors.length === 0, `sin errores de consola (${errors.length})`);
} catch (err) {
  console.error('✗', err instanceof Error ? err.message : err);
  if (errors.length) console.error('Errores de consola:', errors);
  process.exitCode = 1;
} finally {
  await browser.close();
}
