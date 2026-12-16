/**
 * Smoke test E2E de RoboBench.
 *
 * Uso:
 *   npm run build && npm run preview -- --host 127.0.0.1 --port 4173
 *   npm run test:e2e
 *
 * Variables opcionales: PLATFORM_URL, CHROME_PATH.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright-core';

function findChrome() {
  if (process.env.CHROME_PATH && existsSync(process.env.CHROME_PATH)) {
    return process.env.CHROME_PATH;
  }
  const base = join(homedir(), '.cache', 'ms-playwright');
  if (!existsSync(base)) return null;
  const dirs = readdirSync(base)
    .filter((d) => d.startsWith('chromium-'))
    .sort()
    .reverse();
  const candidates = [];
  for (const dir of dirs) {
    for (const sub of [
      'chrome-linux/chrome',
      'chrome-linux64/chrome',
      'chrome-linux-arm64/chrome',
      'chrome-mac/Chromium.app/Contents/MacOS/Chromium',
      'chrome-win/chrome.exe',
    ]) {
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
  await page.goto(url, { waitUntil: 'networkidle' });
  let text = await page.locator('body').innerText();
  check(text.includes('Tu ensamble empieza aquí'), 'inicia vacío con acciones de arranque');
  check(text.includes('Cargar ejemplo guiado'), 'botón de ejemplo guiado visible');

  await page.getByRole('button', { name: /Cargar ejemplo guiado/ }).click();
  await page.waitForFunction(() => document.body.innerText.includes('Brazo'));
  text = await page.locator('body').innerText();
  check(text.includes('Base') && text.includes('Brazo'), 'ejemplo guiado carga 2 piezas');
  check(text.includes('Servo MG996R') && text.includes('Articulación'), 'incluye joint y electrónica');

  await page.getByRole('button', { name: /Prompt Kit/ }).first().click();
  await page.waitForSelector('.pk-modal');
  for (const tab of ['Modelo', 'Electricidad', 'Sistema', 'Impresoras']) {
    await page.getByRole('tab', { name: tab, exact: true }).click();
    check((await page.locator('.pk-modal').innerText()).includes('Copiar prompt'), `pestaña ${tab} lista`);
  }

  await page.getByRole('tab', { name: 'Sistema', exact: true }).click();
  await page.getByRole('button', { name: /Pegar \/ Importar JSON/ }).click();
  await page.locator('.pk-json').fill(
    JSON.stringify({
      keyframes: [
        { time: 0, jointId: 'joint_brazo', value: 0 },
        { time: 1, jointId: 'joint_brazo', value: 30 },
      ],
    }),
  );
  await page.getByRole('button', { name: 'Importar JSON', exact: true }).click();
  await page.waitForFunction(() =>
    document.querySelector('.pk-feedback')?.textContent?.includes('Programa importado'),
  );
  check(true, 'system.json importado desde el Prompt Kit');
  await page.getByRole('button', { name: 'Cerrar Prompt Kit' }).click();

  await page.getByRole('button', { name: /Ayuda/ }).click();
  check((await page.locator('.help-modal').innerText()).includes('Primeros pasos'), 'ayuda ampliada');
  await page.getByRole('button', { name: 'Cerrar ayuda' }).click();

  await page.getByRole('button', { name: /^Guardar/ }).first().click();
  await page.waitForSelector('.save-modal');
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 15000 }),
    page.getByRole('button', { name: /Descargar .roboproj/ }).click(),
  ]);
  check(download.suggestedFilename().endsWith('.roboproj'), 'descarga .roboproj');
  const projectPath = join(tmpdir(), 'robobench_e2e_project.roboproj');
  await download.saveAs(projectPath);
  const project = JSON.parse(readFileSync(projectPath, 'utf8'));
  check(
    project.version === 2 &&
      project.parts.length === 2 &&
      project.joints.length === 1 &&
      project.components.length === 5 &&
      project.sequence.length === 2,
    'proyecto v2 guardado',
  );

  check(errors.length === 0, `sin errores de consola (${errors.length})`);
} catch (err) {
  console.error('✗', err instanceof Error ? err.message : err);
  if (errors.length) console.error('Errores de consola:', errors);
  process.exitCode = 1;
} finally {
  await browser.close();
}
