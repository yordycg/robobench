<script lang="ts">
  import Icon from './Icon.svelte';
  import type { Project } from './model';
  import type { CollisionSweepResult, PowerCheck } from './analysis';
  import { PARAMETRIC_TEMPLATES, type ParametricTemplate } from './templates';
  import {
    buildBundlePrompt,
    buildElectronicsPrompt,
    buildIterationPrompt,
    buildModelPrompt,
    buildPrinterPrompt,
    buildSystemPrompt,
    type ImportResult,
    type IterationBedIssue,
    type ModelPromptFormat,
    type PromptTab,
  } from './prompts';

  interface Props {
    tab?: PromptTab;
    project: Project;
    powerChecks?: PowerCheck[];
    collisions?: CollisionSweepResult | null;
    bedIssues?: IterationBedIssue[];
    printerName?: string;
    onClose: () => void;
    onImportBundle: (text: string) => ImportResult;
    onImportAssembly: (text: string) => ImportResult;
    onImportElectronics: (text: string) => ImportResult;
    onImportSystem: (text: string) => ImportResult;
    onImportPrinter: (text: string) => ImportResult;
  }

  let {
    tab = $bindable<PromptTab>('bundle'),
    project,
    powerChecks = [],
    collisions = null,
    bedIssues = [],
    printerName,
    onClose,
    onImportBundle,
    onImportAssembly,
    onImportElectronics,
    onImportSystem,
    onImportPrinter,
  }: Props = $props();

  const TABS: Array<{
    id: PromptTab;
    label: string;
    description: string;
    jsonName: string;
    placeholder: string;
  }> = [
    {
      id: 'bundle',
      label: '1ª Iteración',
      description:
        'Todo en uno: pide a la IA los STL en mm, Z arriba y un único bundle.json con assembly, electronics y system.',
      jsonName: 'bundle.json',
      placeholder: '{"assembly": {...}, "electronics": {...}, "system": {...}}',
    },
    {
      id: 'model',
      label: 'Modelo',
      description:
        'Pide a la IA las piezas STL en mm, Z arriba y malla cerrada, más un assembly.json con materiales y joints.',
      jsonName: 'assembly.json',
      placeholder: '{"parts": [...], "joints": [...]}',
    },
    {
      id: 'electronics',
      label: 'Electricidad',
      description:
        'Genera electronics.json con solo los componentes y pines reales de RoboBench, fuente externa, fusible, interruptor y GND común.',
      jsonName: 'electronics.json',
      placeholder: '{"components": [...], "wires": [...]}',
    },
    {
      id: 'system',
      label: 'Sistema',
      description:
        'Genera la relación pieza ↔ joint ↔ servo y la secuencia de keyframes lista para reproducir en Sistema.',
      jsonName: 'system.json',
      placeholder: '{"keyframes": [{"time": 0, "jointId": "...", "value": 0}]}',
    },
    {
      id: 'printer',
      label: 'Impresoras',
      description:
        'Convierte el nombre o la ficha técnica de cualquier impresora 3D en un printer.json para Fabricación.',
      jsonName: 'printer.json',
      placeholder: '{"name": "...", "kinematics": "...", "buildVolumeMm": [220, 220, 250]}',
    },
  ];

  let bundleGoal = $state('');
  let bundleFormat = $state<ModelPromptFormat>('any');
  let bundleGeometry = $state<'recipe' | 'stl' | 'any'>('recipe');
  let modelGoal = $state('');
  let modelFormat = $state<ModelPromptFormat>('any');
  let modelGeometry = $state<'recipe' | 'stl' | 'any'>('any');
  let electronicsGoal = $state('');
  let systemGoal = $state('');
  let printerQuery = $state('');
  let iterationChange = $state('');
  let pasteOpen = $state(false);
  let pasteText = $state('');
  let feedback = $state<ImportResult | null>(null);
  let bundleExpected = $state<ImportResult['expected'] | null>(null);
  let fileInput = $state<HTMLInputElement | undefined>();

  let activeTab = $derived(TABS.find((item) => item.id === tab) ?? TABS[0]);
  let prompt = $derived.by(() => {
    if (tab === 'bundle') {
      return buildBundlePrompt({
        goal: bundleGoal,
        format: bundleFormat,
        geometry: bundleGeometry,
      });
    }
    if (tab === 'model') {
      return buildModelPrompt({
        goal: modelGoal,
        format: modelFormat,
        geometry: modelGeometry,
      });
    }
    if (tab === 'electronics') return buildElectronicsPrompt({ goal: electronicsGoal });
    if (tab === 'system') {
      return buildSystemPrompt({
        goal: systemGoal,
        joints: project.joints,
        parts: project.parts,
        components: project.components,
      });
    }
    return buildPrinterPrompt({ query: printerQuery });
  });

  const iterationPrompt = $derived(
    buildIterationPrompt({
      project,
      change: iterationChange,
      powerChecks,
      collisions,
      bedIssues,
      printerName,
    }),
  );

  const progressRows = $derived([
    { label: 'Piezas', actual: project.parts.length, expected: bundleExpected?.parts },
    { label: 'Joints', actual: project.joints.length, expected: bundleExpected?.joints },
    { label: 'Componentes', actual: project.components.length, expected: bundleExpected?.components },
    { label: 'Keyframes', actual: project.sequence.length, expected: bundleExpected?.keyframes },
  ]);

  function selectTab(next: PromptTab) {
    tab = next;
    pasteOpen = false;
    pasteText = '';
    feedback = null;
  }

  function fallbackCopy(text: string): boolean {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch {
      ok = false;
    }
    area.remove();
    return ok;
  }

  async function copyText(text: string, okMessage: string) {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        feedback = { ok: true, message: okMessage };
        return;
      }
    } catch {
      /* file:// o permiso denegado: probar fallback */
    }
    const ok = fallbackCopy(text);
    feedback = ok
      ? { ok: true, message: okMessage }
      : { ok: false, message: 'No se pudo copiar; selecciona el texto del prompt manualmente' };
  }

  async function copyPrompt() {
    if (tab === 'system' && project.joints.length === 0) {
      feedback = {
        ok: false,
        message:
          'Aún no hay joints en el proyecto. Importa los STL/asamblea y crea o importa los joints en Modelo antes de pedir la secuencia.',
      };
      return;
    }
    await copyText(prompt, 'Prompt copiado al portapapeles');
  }

  async function copyIteration() {
    await copyText(iterationPrompt, 'Contexto + errores copiado al portapapeles');
  }

  function loadTemplate(template: ParametricTemplate) {
    const result = onImportBundle(JSON.stringify(template.bundle));
    feedback = result;
    if (result.ok) {
      bundleExpected = result.expected ?? null;
      pasteOpen = false;
      pasteText = '';
    }
  }

  async function readJsonFile(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    try {
      pasteText = await file.text();
      pasteOpen = true;
      feedback = { ok: true, message: `${file.name} cargado; pulsa Importar JSON` };
    } catch {
      feedback = { ok: false, message: `No se pudo leer ${file.name}` };
    } finally {
      input.value = '';
    }
  }

  function importJson() {
    const text = pasteText.trim();
    if (!text) {
      feedback = { ok: false, message: `Pega el contenido de ${activeTab.jsonName} antes de importar` };
      return;
    }
    const result =
      tab === 'bundle'
        ? onImportBundle(text)
        : tab === 'model'
          ? onImportAssembly(text)
          : tab === 'electronics'
            ? onImportElectronics(text)
            : tab === 'system'
              ? onImportSystem(text)
              : onImportPrinter(text);
    feedback = result;
    if (result.ok) {
      if (tab === 'bundle') bundleExpected = result.expected ?? null;
      pasteText = '';
      pasteOpen = false;
    }
  }
</script>

<!-- svelte-ignore a11y_click_events_have_key_events a11y_no_static_element_interactions -->
<div class="pk-backdrop" role="presentation" onclick={onClose}>
  <div
    class="pk-modal"
    role="dialog"
    tabindex="-1"
    aria-modal="true"
    aria-labelledby="pk-title"
    onclick={(e) => e.stopPropagation()}
  >
    <div class="pk-head">
      <div>
        <h2 id="pk-title">Prompt Kit</h2>
        <span class="pk-sub">Genera insumos con IA e impórtalos directo a RoboBench</span>
      </div>
      <button class="pk-icon" onclick={onClose} aria-label="Cerrar Prompt Kit" title="Cerrar">
        <Icon name="close" size={14} />
      </button>
    </div>

    <div class="pk-tabs" role="tablist" aria-label="Tipos de prompt">
      {#each TABS as item}
        <button
          class="pk-tab"
          class:active={tab === item.id}
          role="tab"
          aria-selected={tab === item.id}
          onclick={() => selectTab(item.id)}
        >
          {item.label}
        </button>
      {/each}
    </div>

    <div class="pk-body">
      <p class="pk-lede">{activeTab.description}</p>

      {#if tab === 'bundle'}
        <label class="pk-field">
          ¿Qué mecanismo completo quieres diseñar? (opcional)
          <input
            bind:value={bundleGoal}
            placeholder="Ej. extremidad inferior de 42 cm con 4 joints, tubos PVC y 3 servos"
          />
        </label>
        <label class="pk-field">
          Formato de salida de los STL (si usas STL)
          <select bind:value={bundleFormat}>
            <option value="any">Sin preferencia (la IA elige)</option>
            <option value="build123d">build123d (Python)</option>
            <option value="cad">Guía CAD paramétrico (FreeCAD / Fusion)</option>
          </select>
        </label>
        <label class="pk-field">
          Geometría
          <select bind:value={bundleGeometry}>
            <option value="recipe">Receta paramétrica JSON (recomendado, sin STL)</option>
            <option value="stl">STL + bundle.json</option>
            <option value="any">Sin preferencia</option>
          </select>
        </label>
        <p class="pk-note">
          Salida esperada: un único <code>bundle.json</code> con <code>assembly</code>,{' '}
          <code>electronics</code> y <code>system</code>. Cada pieza puede traer{' '}
          <code>geometry.shapes</code> (primitivas en mm, Z arriba) para que RoboBench genere los
          STL localmente; si la IA entrega <code>.stl</code>, importa primero los archivos y luego
          pega el bundle. Se aplica en orden: piezas → joints → electrónica → secuencia.
        </p>
        <div class="pk-templates">
          <span class="pk-section-title">Plantillas paramétricas base (sin STL)</span>
          <div class="pk-template-list">
            {#each PARAMETRIC_TEMPLATES as template}
              <button
                class="pk-template"
                onclick={() => loadTemplate(template)}
                title={template.description}
              >
                <b>{template.label}</b>
                <span>{template.description}</span>
              </button>
            {/each}
          </div>
        </div>
        <div class="pk-checklist" aria-label="Progreso de importación">
          <span class="pk-checklist-title">Progreso del proyecto</span>
          {#each progressRows as row}
            {@const done = row.expected !== undefined ? row.actual >= row.expected : row.actual > 0}
            <div class="pk-check-row" class:done>
              <span class="pk-check-mark">{done ? '✓' : '○'}</span>
              <span>{row.label}</span>
              <b>{row.actual}{row.expected !== undefined ? ` / ${row.expected}` : ''}</b>
            </div>
          {/each}
        </div>
      {:else if tab === 'model'}
        <label class="pk-field">
          ¿Qué mecanismo quieres diseñar? (opcional)
          <input
            bind:value={modelGoal}
            placeholder="Ej. pinza de 2 dedos con un servo, brazo de 2 eslabones, patas de un pie..."
          />
        </label>
        <label class="pk-field">
          Formato de salida
          <select bind:value={modelFormat}>
            <option value="any">Sin preferencia (la IA elige)</option>
            <option value="build123d">build123d (Python)</option>
            <option value="cad">Guía CAD paramétrico (FreeCAD / Fusion)</option>
          </select>
        </label>
        <label class="pk-field">
          Geometría
          <select bind:value={modelGeometry}>
            <option value="any">Sin preferencia (receta o STL)</option>
            <option value="recipe">Receta paramétrica JSON (sin STL)</option>
            <option value="stl">STL + assembly.json</option>
          </select>
        </label>
        <p class="pk-note">
          Salida esperada: uno o varios <code>.stl</code> + <code>assembly.json</code>, o un{' '}
          <code>assembly.json</code> con <code>geometry.shapes</code> por pieza (RoboBench genera el
          STL localmente). Si faltan STL sin receta, el ensamblaje queda pendiente y se aplica al
          importarlos.
        </p>
      {:else if tab === 'electronics'}
        <label class="pk-field">
          ¿Qué actuadores o sensores usa tu mecanismo? (opcional)
          <input
            bind:value={electronicsGoal}
            placeholder="Ej. 1 servo MG996R, o 2 servos MG90S + potenciómetro"
          />
        </label>
        <p class="pk-note">
          Salida esperada: <code>electronics.json</code>. La plataforma reemplaza la electrónica
          actual por la del JSON y valida alimentación externa, cables y pines.
        </p>
      {:else if tab === 'system'}
        {#if project.joints.length === 0}
          <div class="pk-warning" role="alert">
            <p>
              Este proyecto todavía no tiene joints. El prompt de Sistema necesita los joints y sus
              rangos para generar keyframes válidos.
            </p>
            <button class="pk-btn ghost small" onclick={() => selectTab('model')}>
              Ir a Modelo
            </button>
          </div>
        {/if}
        <label class="pk-field">
          ¿Qué movimiento o secuencia quieres reproducir? (opcional)
          <input
            bind:value={systemGoal}
            placeholder="Ej. saludo suave de ida y vuelta en 3 segundos, abrir y cerrar pinza..."
          />
        </label>
        <p class="pk-note">
          Contexto actual: {project.joints.length} joints · {project.components.length} componentes ·
          {project.parts.length} piezas. Salida esperada: tabla pieza ↔ joint ↔ servo y{' '}
          <code>system.json</code>; reemplaza la secuencia de keyframes actual.
        </p>
      {:else}
        <label class="pk-field">
          Nombre o ficha técnica de la impresora
          <input
            bind:value={printerQuery}
            placeholder="Ej. Prusa MK4S, o pega las cotas de volumen, boquilla y temperaturas"
          />
        </label>
        <p class="pk-note">
          Salida esperada: <code>printer.json</code>. Se guarda como perfil local en Fabricación y
          queda disponible en la lista de impresoras.
        </p>
      {/if}

      <div class="pk-actions">
        <button class="pk-btn primary" onclick={copyPrompt}>
          <Icon name="save" size={13} /> Copiar prompt
        </button>
        <button
          class="pk-btn ghost"
          class:active={pasteOpen}
          onclick={() => (pasteOpen = !pasteOpen)}
          aria-expanded={pasteOpen}
        >
          Pegar / Importar JSON
        </button>
      </div>

      {#if pasteOpen}
        <div class="pk-import">
          <div class="pk-import-head">
            <span>Pega aquí <code>{activeTab.jsonName}</code></span>
            <button class="pk-btn ghost small" onclick={() => fileInput?.click()}>
              Desde archivo…
            </button>
            <input
              bind:this={fileInput}
              type="file"
              accept=".json,application/json"
              hidden
              onchange={readJsonFile}
            />
          </div>
          <textarea
            class="pk-json"
            rows="6"
            bind:value={pasteText}
            placeholder={activeTab.placeholder}
            spellcheck="false"
            aria-label={`Contenido de ${activeTab.jsonName}`}
          ></textarea>
          <div class="pk-actions">
            <button class="pk-btn primary small" onclick={importJson}>
              <Icon name="check" size={12} /> Importar JSON
            </button>
            <button
              class="pk-btn ghost small"
              onclick={() => {
                pasteText = '';
                feedback = null;
              }}
            >
              Limpiar
            </button>
          </div>
        </div>
      {/if}

      {#if tab !== 'printer'}
        <div class="pk-iteration">
          <div class="pk-section-title">Iterar con la IA (contexto + errores)</div>
          <label class="pk-field">
            ¿Qué quieres corregir o cambiar?
            <input
              bind:value={iterationChange}
              placeholder="Ej. la pieza X choca con Y; cambia el rango del joint o reemplaza este STL..."
            />
          </label>
          <div class="pk-actions">
            <button class="pk-btn ghost small" onclick={copyIteration}>
              Copiar contexto + errores
            </button>
          </div>
          <details class="pk-preview">
            <summary>Ver prompt de iteración</summary>
            <pre>{iterationPrompt}</pre>
          </details>
        </div>
      {/if}

      {#if feedback}
        <p class="pk-feedback" class:ok={feedback.ok} class:error={!feedback.ok} role="status">
          {feedback.message}
        </p>
      {/if}

      <details class="pk-preview">
        <summary>Ver prompt generado</summary>
        <pre>{prompt}</pre>
      </details>
    </div>
  </div>
</div>

<style>
  .pk-backdrop {
    position: fixed;
    inset: 0;
    background: rgba(12, 14, 18, 0.6);
    display: grid;
    place-items: center;
    z-index: 110;
    padding: 16px;
  }
  .pk-modal {
    width: min(680px, calc(100vw - 32px));
    max-height: min(86vh, 760px);
    display: flex;
    flex-direction: column;
    background: var(--panel, #1e2023);
    color: var(--ink, #ecece8);
    border: 1px solid var(--rule-strong, #3a404a);
    border-radius: 8px;
    box-shadow: 0 18px 48px rgba(0, 0, 0, 0.38);
    overflow: hidden;
  }
  .pk-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 10px 12px;
    border-bottom: 1px solid var(--rule, #2d3138);
  }
  .pk-head h2 {
    margin: 0;
    font-size: 14px;
    font-weight: 600;
  }
  .pk-sub {
    display: block;
    margin-top: 2px;
    font-size: 10.5px;
    color: var(--muted, #9398a1);
  }
  .pk-icon {
    width: 26px;
    height: 26px;
    padding: 0;
    justify-content: center;
    border: 1px solid transparent;
    border-radius: 4px;
    background: transparent;
    color: var(--muted, #9398a1);
    cursor: pointer;
  }
  .pk-icon:hover {
    color: var(--ink, #ecece8);
    background: var(--hover, #2c3037);
  }
  .pk-tabs {
    display: flex;
    gap: 4px;
    padding: 6px 10px 0;
    border-bottom: 1px solid var(--rule, #2d3138);
  }
  .pk-tab {
    height: 30px;
    padding: 0 12px;
    border: 1px solid transparent;
    border-bottom: none;
    border-radius: 5px 5px 0 0;
    background: transparent;
    color: var(--muted, #9398a1);
    font-size: 11.5px;
    font-weight: 500;
    cursor: pointer;
  }
  .pk-tab:hover {
    color: var(--ink, #ecece8);
    background: var(--hover, #2c3037);
  }
  .pk-tab.active {
    color: var(--ink, #ecece8);
    background: var(--surface, #25282d);
    border-color: var(--rule-strong, #3a404a);
    box-shadow: inset 0 2px 0 var(--accent, #d9531e);
  }
  .pk-body {
    padding: 12px;
    overflow-y: auto;
    display: grid;
    gap: 8px;
  }
  .pk-lede {
    margin: 0;
    font-size: 11.5px;
    line-height: 1.5;
    color: var(--ink-2, #c5c8ce);
  }
  .pk-field {
    display: grid;
    gap: 4px;
    font-size: 10.5px;
    color: var(--muted, #9398a1);
  }
  .pk-field input,
  .pk-field select {
    width: 100%;
    height: 30px;
    padding: 0 8px;
    font-size: 12px;
    border: 1px solid var(--input-border, #3c424b);
    border-radius: 4px;
    background: var(--input-bg, #131518);
    color: var(--input-text, #f2f3f5);
  }
  .pk-field input:focus-visible,
  .pk-field select:focus-visible,
  .pk-json:focus-visible {
    outline: 1.5px solid var(--teal, #14b8a6);
    outline-offset: 1px;
  }
  .pk-note {
    margin: 0;
    font-size: 10.5px;
    line-height: 1.5;
    color: var(--muted, #9398a1);
    padding-left: 8px;
    border-left: 2px solid var(--rule-strong, #3a404a);
  }
  code {
    font-family: var(--mono, monospace);
    font-size: 10px;
    color: var(--teal, #14b8a6);
  }
  .pk-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    align-items: center;
  }
  .pk-btn {
    height: 30px;
    padding: 0 10px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 5px;
    border: 1px solid var(--rule-strong, #3a404a);
    border-radius: 4px;
    background: var(--surface, #25282d);
    color: var(--ink, #ecece8);
    font-size: 11.5px;
    font-weight: 500;
    cursor: pointer;
    white-space: nowrap;
  }
  .pk-btn:hover {
    background: var(--hover, #2c3037);
    border-color: var(--teal, #14b8a6);
  }
  .pk-btn.small {
    height: 26px;
    padding: 0 8px;
    font-size: 10.5px;
  }
  .pk-btn.primary {
    background: var(--accent, #d9531e);
    border-color: var(--accent, #d9531e);
    color: #fff;
    font-weight: 600;
  }
  .pk-btn.primary:hover {
    background: var(--accent-2, #ea6633);
    border-color: var(--accent-2, #ea6633);
  }
  .pk-btn.ghost {
    background: transparent;
  }
  .pk-btn.ghost.active {
    border-color: var(--teal, #14b8a6);
    color: var(--teal, #14b8a6);
  }
  .pk-import {
    display: grid;
    gap: 6px;
    padding: 8px;
    border: 1px solid var(--rule-strong, #3a404a);
    border-radius: 5px;
    background: var(--surface, #25282d);
  }
  .pk-import-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    font-size: 10.5px;
    color: var(--muted, #9398a1);
  }
  .pk-json {
    width: 100%;
    resize: vertical;
    min-height: 110px;
    padding: 7px 8px;
    font: 11px/1.45 var(--mono, monospace);
    border: 1px solid var(--input-border, #3c424b);
    border-radius: 4px;
    background: var(--input-bg, #131518);
    color: var(--input-text, #f2f3f5);
  }
  .pk-feedback {
    margin: 0;
    padding: 6px 8px;
    border-radius: 4px;
    font-size: 11px;
    line-height: 1.45;
    border: 1px solid transparent;
  }
  .pk-feedback.ok {
    color: var(--ok, #34d399);
    border-color: rgba(52, 211, 153, 0.35);
    background: rgba(52, 211, 153, 0.08);
  }
  .pk-feedback.error {
    color: var(--bad, #f87171);
    border-color: rgba(248, 113, 113, 0.35);
    background: rgba(248, 113, 113, 0.08);
  }
  .pk-checklist {
    display: grid;
    gap: 3px;
    padding: 8px;
    border: 1px solid var(--rule-strong, #3a404a);
    border-radius: 5px;
    background: var(--surface, #25282d);
    font-size: 11px;
  }
  .pk-checklist-title {
    font-size: 10px;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: var(--muted, #9398a1);
    margin-bottom: 2px;
  }
  .pk-check-row {
    display: grid;
    grid-template-columns: 16px 1fr auto;
    gap: 6px;
    align-items: center;
    color: var(--muted, #9398a1);
  }
  .pk-check-row b {
    font: 11px var(--mono, monospace);
    font-weight: 500;
    color: var(--ink-2, #c5c8ce);
  }
  .pk-check-row.done {
    color: var(--ink, #ecece8);
  }
  .pk-check-row.done .pk-check-mark {
    color: var(--ok, #34d399);
  }
  .pk-warning {
    display: grid;
    gap: 6px;
    padding: 8px;
    border: 1px solid rgba(229, 181, 79, 0.45);
    border-radius: 5px;
    background: rgba(229, 181, 79, 0.08);
    font-size: 11px;
    line-height: 1.45;
    color: var(--warn, #e5b54f);
  }
  .pk-warning p {
    margin: 0;
  }
  .pk-warning .pk-btn {
    justify-self: start;
    color: var(--ink, #ecece8);
  }
  .pk-templates {
    display: grid;
    gap: 6px;
    padding: 8px;
    border: 1px solid var(--rule-strong, #3a404a);
    border-radius: 5px;
    background: var(--surface, #25282d);
  }
  .pk-template-list {
    display: grid;
    gap: 5px;
  }
  .pk-template {
    display: grid;
    gap: 2px;
    text-align: left;
    padding: 7px 9px;
    border: 1px solid var(--rule-strong, #3a404a);
    border-radius: 4px;
    background: var(--panel, #1e2023);
    color: var(--ink, #ecece8);
    cursor: pointer;
    height: auto;
    white-space: normal;
  }
  .pk-template:hover {
    border-color: var(--teal, #14b8a6);
  }
  .pk-template b {
    font-size: 11.5px;
    font-weight: 600;
  }
  .pk-template span {
    font-size: 10px;
    line-height: 1.4;
    color: var(--muted, #9398a1);
  }
  .pk-iteration {
    display: grid;
    gap: 6px;
    padding: 8px;
    border: 1px solid var(--rule-strong, #3a404a);
    border-radius: 5px;
    background: var(--surface, #25282d);
  }
  .pk-section-title {
    font-size: 10.5px;
    font-weight: 600;
    color: var(--ink-2, #c5c8ce);
  }
  .pk-preview summary {
    cursor: pointer;
    font-size: 10.5px;
    color: var(--muted, #9398a1);
    user-select: none;
  }
  .pk-preview summary:hover {
    color: var(--teal, #14b8a6);
  }
  .pk-preview pre {
    margin: 6px 0 0;
    padding: 8px;
    max-height: 200px;
    overflow: auto;
    font: 10px/1.45 var(--mono, monospace);
    white-space: pre-wrap;
    border: 1px solid var(--rule, #2d3138);
    border-radius: 4px;
    background: var(--viewport, #121315);
    color: var(--ink-2, #c5c8ce);
  }
</style>
