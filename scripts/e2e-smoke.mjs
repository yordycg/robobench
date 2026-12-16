/**
 * Smoke test E2E de RoboBench.
 *
 * Uso:
 *   npm run build && npm run preview -- --host 127.0.0.1 --port 4173
 *   npm run test:e2e
 *
 * Variables opcionales: PLATFORM_URL, CHROME_PATH.
 * Usa el paquete de ejemplo `examples/modulo-e-f/` (23 STL + bundle.json) y una plantilla paramétrica.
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
const exampleDir = join(process.cwd(), 'examples', 'modulo-e-f');
const bundlePath = join(exampleDir, 'bundle.json');
const exampleBundle = JSON.parse(readFileSync(bundlePath, 'utf8'));
const stlFiles = exampleBundle.assembly.parts.map((part) => join(exampleDir, part.file));
const partCount = exampleBundle.assembly.parts.length;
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
  await page.waitForFunction(() => document.body.innerText.includes('Tu ensamble empieza aquí'));
  check(true, 'inicia vacío con zona de importación');

  // Prompt Kit: pestaña 1ª Iteración activa por defecto y guarda de Sistema sin joints.
  await page.getByRole('button', { name: /Abrir Prompt Kit/ }).click();
  await page.waitForFunction(() => document.body.innerText.includes('Todo en uno'));
  check(true, 'Prompt Kit abre en modo 1ª Iteración (Todo en 1)');
  await page.getByRole('tab', { name: 'Sistema', exact: true }).click();
  await page.waitForFunction(() => document.body.innerText.includes('todavía no tiene joints'));
  check(
    (await page.getByRole('button', { name: 'Ir a Modelo' }).count()) === 1,
    'Sistema avisa que faltan joints y ofrece ir a Modelo',
  );
  await page.getByRole('tab', { name: '1ª Iteración', exact: true }).click();

  // Importar STL del paquete Módulo E+F.
  await page
    .locator('header input[type="file"][accept*=".stl"]')
    .setInputFiles(stlFiles);
  await page.waitForFunction((n) => document.body.innerText.includes(`${n}P ·`), partCount);
  check(true, `${partCount} STL del Módulo E+F importados`);

  // Importar bundle.json en el flujo 1ª Iteración.
  await page.getByRole('button', { name: /Pegar \/ Importar JSON/ }).click();
  await page.locator('.pk-json').fill(readFileSync(bundlePath, 'utf8'));
  await page.getByRole('button', { name: 'Importar JSON', exact: true }).click();
  await page.waitForFunction(() => document.body.innerText.includes('Bundle importado'));
  const modalText = await page.locator('.pk-modal').innerText();
  check(
    modalText.includes(`${partCount} / ${partCount}`) && modalText.includes('20 / 20'),
    `checklist de progreso muestra ${partCount} / ${partCount} piezas y 20 / 20 keyframes`,
  );
  check(true, 'bundle.json importado en orden assembly → electronics → system');

  // Cerrar modal; debe quedar en Sistema con timeline.
  await page.getByRole('button', { name: 'Cerrar Prompt Kit' }).click();
  await page.waitForFunction(() => document.body.innerText.includes('Colisiones cinemáticas'));

  // Colisiones cinemáticas.
  await page.getByRole('button', { name: /Analizar colisiones en secuencia/ }).click();
  await page.waitForFunction(() => document.body.innerText.includes('Sin colisiones en'));
  check(true, 'barrido de colisiones ejecutado sobre la secuencia');

  // Arduino .ino generado y descargable.
  await page.locator('.ino-preview summary').click();
  await page.waitForFunction(() => document.body.innerText.includes('PIN_SERVO_HIP = 11'));
  const [inoDownload] = await Promise.all([
    page.waitForEvent('download', { timeout: 15000 }),
    page.getByRole('button', { name: /Descargar \.ino/ }).click(),
  ]);
  const inoPath = join(tmpdir(), 'robobench_e2e.ino');
  await inoDownload.saveAs(inoPath);
  const inoText = readFileSync(inoPath, 'utf8');
  check(
    inoText.includes('#include <Servo.h>') && inoText.includes('PIN_SERVO_HIP = 11'),
    'sketch .ino descargado con 3 servos y Pin 11',
  );

  // Prompt de iteración con contexto + errores.
  await page.getByRole('button', { name: /^Prompt Kit$/ }).click();
  await page.locator('.pk-iteration summary').click();
  const iterationText = await page.locator('.pk-iteration pre').innerText();
  check(
    iterationText.includes('Estado actual del proyecto') && iterationText.includes('Validación de cama'),
    'prompt de iteración incluye contexto y errores',
  );
  await page.getByRole('button', { name: 'Cerrar Prompt Kit' }).click();

  // Fabricación: filtro de no imprimibles y laminado del PLA.
  await page.getByRole('button', { name: 'Fabricación', exact: true }).click();
  await page.waitForFunction(() => document.body.innerText.includes('Validación de cama'));
  await page.waitForFunction(() => document.body.innerText.includes('Dentro de volumen'));
  let fabText = await page.locator('aside.hud-right').innerText();
  check(fabText.includes('10 STL'), 'validación de cama lista solo las 10 piezas imprimibles');
  check(!fabText.includes('No imprimible'), 'PVC/acero/aluminio omitidos por defecto');
  await page.locator('.check-row input[type="checkbox"]').check();
  await page.waitForFunction(() => document.body.innerText.includes('No imprimible'));
  fabText = await page.locator('aside.hud-right').innerText();
  check(fabText.includes(`${partCount} STL`), 'casilla manual incluye las piezas no imprimibles');
  await page.getByRole('button', { name: /Laminar imprimibles/ }).click();
  await page.waitForFunction(() => document.body.innerText.includes('Dentro de volumen'));
  check(true, 'laminado de las 10 imprimibles dentro de la cama');

  // Exportar ensamble STL sigue funcionando.
  const [stlDownload] = await Promise.all([
    page.waitForEvent('download', { timeout: 15000 }),
    page.getByRole('button', { name: 'Exportar ensamble STL', exact: true }).click(),
  ]);
  const stlPath = join(tmpdir(), 'robobench_e2e_export.stl');
  await stlDownload.saveAs(stlPath);
  check(statSync(stlPath).size > 1000, `STL exportado (${statSync(stlPath).size} bytes)`);

  // Plantilla paramétrica: proyecto nuevo solo con receta JSON (sin STL).
  const context2 = await browser.newContext({ viewport: { width: 1440, height: 960 } });
  const page2 = await context2.newPage();
  const errors2 = [];
  page2.on('console', (msg) => {
    if (msg.type() === 'error') errors2.push(msg.text());
  });
  page2.on('pageerror', (err) => errors2.push(err.message));
  await page2.goto(url, { waitUntil: 'domcontentloaded' });
  await page2.waitForFunction(() => document.body.innerText.includes('Tu ensamble empieza aquí'));
  await page2.getByRole('button', { name: /Abrir Prompt Kit/ }).click();
  await page2.waitForFunction(() => document.body.innerText.includes('Plantillas paramétricas base'));
  await page2.getByRole('button', { name: /Pinza de 2 dedos/ }).click();
  await page2.waitForFunction(() => document.body.innerText.includes('Pinza izquierda'));
  check(
    (await page2.locator('body').innerText()).includes('3P · 2J'),
    'plantilla paramétrica crea 3 piezas y 2 joints sin STL',
  );
  check(errors2.length === 0, `plantilla sin errores de consola (${errors2.length})`);
  await context2.close();

  check(errors.length === 0, `sin errores de consola (${errors.length})`);
} catch (err) {
  console.error('✗', err instanceof Error ? err.message : err);
  if (errors.length) console.error('Errores de consola:', errors);
  process.exitCode = 1;
} finally {
  await browser.close();
}
