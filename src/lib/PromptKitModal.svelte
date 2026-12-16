<script lang="ts">
  import Icon from './Icon.svelte';
  import type { Project } from './model';
  import {
    buildElectronicsPrompt,
    buildModelPrompt,
    buildPrinterPrompt,
    buildSystemPrompt,
    type ImportResult,
    type ModelPromptFormat,
    type PromptTab,
  } from './prompts';

  interface Props {
    tab?: PromptTab;
    project: Project;
    onClose: () => void;
    onImportAssembly: (text: string) => ImportResult;
    onImportElectronics: (text: string) => ImportResult;
    onImportSystem: (text: string) => ImportResult;
    onImportPrinter: (text: string) => ImportResult;
  }

  let {
    tab = $bindable<PromptTab>('model'),
    project,
    onClose,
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

  let modelGoal = $state('');
  let modelFormat = $state<ModelPromptFormat>('any');
  let electronicsGoal = $state('');
  let systemGoal = $state('');
  let printerQuery = $state('');
  let pasteOpen = $state(false);
  let pasteText = $state('');
  let feedback = $state<ImportResult | null>(null);
  let fileInput = $state<HTMLInputElement | undefined>();

  let activeTab = $derived(TABS.find((item) => item.id === tab) ?? TABS[0]);
  let prompt = $derived.by(() => {
    if (tab === 'model') {
      return buildModelPrompt({ goal: modelGoal, format: modelFormat });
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

  async function copyPrompt() {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(prompt);
        feedback = { ok: true, message: 'Prompt copiado al portapapeles' };
        return;
      }
    } catch {
      /* file:// o permiso denegado: probar fallback */
    }
    const ok = fallbackCopy(prompt);
    feedback = ok
      ? { ok: true, message: 'Prompt copiado al portapapeles' }
      : { ok: false, message: 'No se pudo copiar; selecciona el texto del prompt manualmente' };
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
      tab === 'model'
        ? onImportAssembly(text)
        : tab === 'electronics'
          ? onImportElectronics(text)
          : tab === 'system'
            ? onImportSystem(text)
            : onImportPrinter(text);
    feedback = result;
    if (result.ok) {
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

      {#if tab === 'model'}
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
        <p class="pk-note">
          Salida esperada: uno o varios <code>.stl</code> + <code>assembly.json</code>. Importa primero
          los STL en RoboBench y luego pega el JSON aquí; si aún faltan STL, el ensamblaje queda
          pendiente y se aplica al importarlos.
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
