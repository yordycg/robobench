<script lang="ts">
  import Icon from './Icon.svelte';
  import type { Project } from './model';
  import { arduinoFileName, generateArduinoIno } from './arduino';
  import { downloadText } from './project2';

  interface Props {
    project: Project;
    onStatus?: (message: string, toast?: boolean) => void;
  }

  let { project, onStatus }: Props = $props();

  const generated = $derived(generateArduinoIno(project));
  const fileName = $derived(arduinoFileName(project));
  const bindingSummary = $derived(
    generated.bindings.map((b) => ({
      id: b.servo.id,
      name: b.servo.name,
      joint: b.joint?.name ?? '—',
      pin: b.pin && b.pinNumber !== null ? `D${b.pinNumber}` : 'sin pin',
      limits: b.joint ? `${b.joint.min}° a ${b.joint.max}°` : '—',
      keyframes: b.keyframes.length,
    })),
  );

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

  async function copyCode() {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(generated.code);
        onStatus?.('Código .ino copiado al portapapeles', true);
        return;
      }
    } catch {
      /* file:// o permiso denegado: probar fallback */
    }
    const ok = fallbackCopy(generated.code);
    onStatus?.(ok ? 'Código .ino copiado al portapapeles' : 'No se pudo copiar el .ino', ok);
  }

  function downloadIno() {
    downloadText(fileName, generated.code, 'text/plain');
    onStatus?.(`Sketch descargado: ${fileName}`, true);
  }
</script>

<div class="section">
  <div class="panel-head">
    <span class="panel-title">Arduino (.ino)</span>
    <span class="kind">{generated.bindings.length} servo(s)</span>
  </div>
  {#if bindingSummary.length}
    <div class="data">
      {#each bindingSummary as row}
        <span>{row.id} → {row.joint}</span>
        <b>{row.pin} · {row.limits} · {row.keyframes} kf</b>
      {/each}
    </div>
  {:else}
    <p class="note">Agrega servos y cablea su señal PWM a D9/D10/D11 para generar el sketch.</p>
  {/if}
  {#if generated.warnings.length}
    <div class="warnings">
      {#each generated.warnings as warning}
        <p class="check warning">{warning}</p>
      {/each}
    </div>
  {/if}
  <div class="row-actions">
    <button class="primary small" onclick={copyCode} disabled={!generated.bindings.length}>
      <Icon name="save" size={12} /> Copiar .ino
    </button>
    <button class="ghost small" onclick={downloadIno} disabled={!generated.bindings.length}>
      <Icon name="save" size={12} /> Descargar .ino
    </button>
  </div>
  <details class="ino-preview">
    <summary>Vista previa {fileName}</summary>
    <pre>{generated.code}</pre>
  </details>
</div>

<style>
  .section {
    padding: 10px 12px;
    border-bottom: 1px solid var(--rule);
  }
  .panel-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    margin-bottom: 7px;
  }
  .panel-title {
    font-size: 11px;
    font-weight: 600;
    color: var(--ink);
  }
  .kind {
    font: 10px var(--mono);
    color: var(--muted);
    border: 1px solid var(--rule-strong);
    border-radius: 3px;
    padding: 1px 5px;
    flex-shrink: 0;
  }
  .data {
    display: grid;
    grid-template-columns: 1fr auto;
    gap: 4px 8px;
    margin: 8px 0;
    font-size: 11px;
  }
  .data span {
    color: var(--muted);
  }
  .data b {
    font: 11px var(--mono);
    font-weight: 500;
    text-align: right;
    color: var(--ink);
  }
  .warnings {
    margin: 6px 0;
  }
  .check {
    margin: 4px 0;
    font-size: 10.5px;
    line-height: 1.4;
  }
  .check.warning {
    color: var(--warn, #e5b54f);
  }
  .note {
    color: var(--muted);
    font-size: 10.5px;
    line-height: 1.45;
    margin: 8px 0 0;
    padding-left: 7px;
    border-left: 2px solid var(--rule-strong);
  }
  .row-actions {
    display: flex;
    gap: 5px;
    margin-top: 7px;
    flex-wrap: wrap;
    align-items: center;
  }
  button {
    height: 28px;
    padding: 0 9px;
    border: 1px solid var(--rule-strong);
    border-radius: 4px;
    background: var(--panel);
    color: var(--ink);
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 5px;
    font-size: 11px;
    font-weight: 500;
    white-space: nowrap;
  }
  button:hover:not(:disabled) {
    border-color: var(--ink-2);
    background: var(--surface);
  }
  button:disabled {
    opacity: 0.42;
    cursor: not-allowed;
  }
  button.primary {
    background: var(--accent);
    border-color: var(--accent);
    color: #fff;
  }
  button.primary:hover:not(:disabled) {
    background: var(--accent-hover);
    border-color: var(--accent-hover);
  }
  button.ghost {
    background: transparent;
    border-color: var(--rule-strong);
  }
  button.ghost:hover:not(:disabled) {
    background: var(--surface);
  }
  button.small {
    height: 24px;
    padding: 0 8px;
    font-size: 10.5px;
  }
  .ino-preview summary {
    cursor: pointer;
    font-size: 10.5px;
    color: var(--muted);
    margin-top: 8px;
    user-select: none;
  }
  .ino-preview summary:hover {
    color: var(--teal);
  }
  .ino-preview pre {
    margin: 6px 0 0;
    padding: 8px;
    max-height: 260px;
    overflow: auto;
    font: 10px/1.45 var(--mono);
    white-space: pre;
    border: 1px solid var(--rule);
    border-radius: 4px;
    background: var(--viewport);
    color: var(--ink-2);
  }
</style>
