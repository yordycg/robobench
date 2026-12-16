<script lang="ts">
  import Icon from './Icon.svelte';
  import { materialById, type Component, type Part, type Selection } from './model';
  import { bboxSize, massG } from './analysis';
  import {
    checkBedFit,
    type PrinterKinematics,
    type PrinterProfile,
  } from './printers';
  import type { ParsedGcode } from './gcode';
  import {
    FILAMENT_PRESETS,
    isPrintableMaterial,
    type FilamentType,
    type PrintSettings,
    type SliceScope,
  } from './slicer';

  interface Props {
    parts: Part[];
    components: Component[];
    selected: Selection;
    totalMass: number;
    printers: PrinterProfile[];
    selectedPrinterId: string;
    printSettings: PrintSettings;
    gcode: ParsedGcode | null;
    gcodeSource: 'auto' | 'file' | null;
    gcodeStep: number;
    gcodePlaying: boolean;
    gcodeSpeed: number;
    sliceScope: SliceScope;
    onSelectPrinter: (id: string) => void;
    onAddPrinter: (printer: PrinterProfile) => void;
    onUpdatePrinter: (patch: Partial<PrinterProfile>) => void;
    onUpdatePrintSettings: (patch: Partial<PrintSettings>) => void;
    onSliceScopeChange: (scope: SliceScope) => void;
    onSliceProject: (scope: SliceScope) => void;
    onDownloadGcode: () => void;
    onLoadGcode: (file: File) => void;
    onClearGcode: () => void;
    onStepChange: (step: number) => void;
    onTogglePlay: () => void;
    onSpeedChange: (speed: number) => void;
    onExportBom: () => void;
    onExportStl: (scope: 'assembly' | 'selected') => void;
    onScreenshot: () => void;
  }

  let {
    parts,
    components,
    selected,
    totalMass,
    printers,
    selectedPrinterId,
    printSettings,
    gcode,
    gcodeSource,
    gcodeStep,
    gcodePlaying,
    gcodeSpeed,
    sliceScope,
    onSelectPrinter,
    onAddPrinter,
    onUpdatePrinter,
    onUpdatePrintSettings,
    onSliceScopeChange,
    onSliceProject,
    onDownloadGcode,
    onLoadGcode,
    onClearGcode,
    onStepChange,
    onTogglePlay,
    onSpeedChange,
    onExportBom,
    onExportStl,
    onScreenshot,
  }: Props = $props();

  let gcodeInput: HTMLInputElement;
  let showAddForm = $state(false);
  let showEditPrinter = $state(false);
  let newName = $state('');
  let newKinematics = $state<PrinterKinematics>('cartesiana-bed-slinger');
  let newVolX = $state(220);
  let newVolY = $state(220);
  let newVolZ = $state(250);
  let newNozzle = $state(0.4);
  let newMaxNozzle = $state(250);
  let newMaxBed = $state(100);
  let includeNonPrintableBed = $state(false);

  const activePrinter = $derived(
    printers.find((p) => p.id === selectedPrinterId) ?? printers[0],
  );

  const nonPrintableCount = $derived(
    parts.filter((p) => !isPrintableMaterial(p.material)).length,
  );

  const listedParts = $derived(
    includeNonPrintableBed
      ? parts
      : parts.filter((p) => isPrintableMaterial(p.material)),
  );

  const selectedPart = $derived(
    selected?.type === 'part' ? parts.find((p) => p.id === selected.id) ?? null : null,
  );

  const selectedPrintable = $derived(
    !!selectedPart && isPrintableMaterial(selectedPart.material),
  );

  const currentLayerIndex = $derived.by(() => {
    if (!gcode || gcode.layers.length === 0) return 0;
    const step = Math.max(0, Math.min(gcode.segments.length - 1, gcodeStep - 1));
    return gcode.segments[step]?.layer ?? 0;
  });

  const gcodeFit = $derived.by(() => {
    if (!gcode || !activePrinter) return null;
    const { min, max } = gcode.stats;
    const [bx, by, bz] = activePrinter.buildVolume;
    const fits =
      min[0] >= -0.1 &&
      min[1] >= -0.1 &&
      min[2] >= -0.1 &&
      max[0] <= bx + 0.1 &&
      max[1] <= by + 0.1 &&
      max[2] <= bz + 0.1;
    return {
      fits,
      size: [max[0] - min[0], max[1] - min[1], max[2] - min[2]] as const,
    };
  });

  function formatDuration(seconds: number): string {
    const s = Math.max(0, Math.round(seconds));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const rem = s % 60;
    if (h > 0) return `${h}h ${m}m ${rem}s`;
    if (m > 0) return `${m}m ${rem}s`;
    return `${rem}s`;
  }

  function handleGcodeFiles(e: Event) {
    const input = e.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    if (file) onLoadGcode(file);
    input.value = '';
  }

  function handleFilamentChange(filament: FilamentType) {
    const preset = FILAMENT_PRESETS[filament];
    onUpdatePrintSettings({
      filament,
      nozzleTempC: Math.min(activePrinter.maxNozzleC, preset.nozzleTempC),
      bedTempC: Math.min(activePrinter.maxBedC, preset.bedTempC),
    });
  }

  function submitNewPrinter(e: SubmitEvent) {
    e.preventDefault();
    const name = newName.trim();
    if (!name) return;
    const id = `${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${Date.now().toString(36)}`;
    onAddPrinter({
      id,
      name,
      kinematics: newKinematics,
      buildVolume: [
        Math.max(50, Number(newVolX) || 220),
        Math.max(50, Number(newVolY) || 220),
        Math.max(50, Number(newVolZ) || 250),
      ],
      frameMm: [
        Math.max(150, (Number(newVolX) || 220) + 180),
        Math.max(150, (Number(newVolY) || 220) + 120),
        Math.max(200, (Number(newVolZ) || 250) + 200),
      ],
      nozzleMm: Math.max(0.1, Number(newNozzle) || 0.4),
      maxNozzleC: Math.max(150, Number(newMaxNozzle) || 250),
      maxBedC: Math.max(0, Number(newMaxBed) || 100),
      maxSpeedMmS: 150,
      custom: true,
    });
    newName = '';
    showAddForm = false;
  }

  function selectLayer(layerIdx: number) {
    if (!gcode || !gcode.layers[layerIdx]) return;
    onStepChange(gcode.layers[layerIdx].segmentEnd);
  }
</script>

<div class="section">
  <div class="panel-head">
    <span class="panel-title">Impresora 3D</span>
    <span class="kind">{activePrinter.kinematics === 'corexy' ? 'CoreXY' : activePrinter.kinematics === 'cantilever' ? 'Cantilever' : 'Cartesiana'}</span>
  </div>

  <label class="field">
    Perfil activo
    <select value={selectedPrinterId} onchange={(e) => onSelectPrinter((e.currentTarget as HTMLSelectElement).value)}>
      {#each printers as p}
        <option value={p.id}>{p.name} ({p.buildVolume.join('×')} mm)</option>
      {/each}
    </select>
  </label>

  <div class="data">
    <span>Volumen</span><b>{activePrinter.buildVolume.join(' × ')} mm</b>
    <span>Boquilla</span><b>{activePrinter.nozzleMm.toFixed(1)} mm · máx {activePrinter.maxNozzleC} °C</b>
    <span>Cama máx</span><b>{activePrinter.maxBedC} °C</b>
  </div>

  <div class="row-actions">
    <button class="ghost small" onclick={() => (showEditPrinter = !showEditPrinter)}>
      {showEditPrinter ? 'Cerrar edición' : 'Editar cotas / máquina'}
    </button>
    <button class="ghost small" onclick={() => (showAddForm = !showAddForm)}>
      <Icon name="plus" size={12} /> {showAddForm ? 'Cancelar' : 'Nueva impresora'}
    </button>
  </div>

  {#if showEditPrinter}
    <div class="add-printer">
      <div class="grid-3">
        <label class="field">
          X (mm)
          <input
            type="number"
            min="50"
            max="1000"
            value={activePrinter.buildVolume[0]}
            onchange={(e) =>
              onUpdatePrinter({
                buildVolume: [
                  Math.max(50, Number((e.currentTarget as HTMLInputElement).value) || 220),
                  activePrinter.buildVolume[1],
                  activePrinter.buildVolume[2],
                ],
              })}
          />
        </label>
        <label class="field">
          Y (mm)
          <input
            type="number"
            min="50"
            max="1000"
            value={activePrinter.buildVolume[1]}
            onchange={(e) =>
              onUpdatePrinter({
                buildVolume: [
                  activePrinter.buildVolume[0],
                  Math.max(50, Number((e.currentTarget as HTMLInputElement).value) || 220),
                  activePrinter.buildVolume[2],
                ],
              })}
          />
        </label>
        <label class="field">
          Z (mm)
          <input
            type="number"
            min="50"
            max="1000"
            value={activePrinter.buildVolume[2]}
            onchange={(e) =>
              onUpdatePrinter({
                buildVolume: [
                  activePrinter.buildVolume[0],
                  activePrinter.buildVolume[1],
                  Math.max(50, Number((e.currentTarget as HTMLInputElement).value) || 250),
                ],
              })}
          />
        </label>
      </div>
      <div class="grid-3">
        <label class="field">
          Boquilla (mm)
          <input
            type="number"
            step="0.1"
            min="0.1"
            max="1.2"
            value={activePrinter.nozzleMm}
            onchange={(e) =>
              onUpdatePrinter({ nozzleMm: Math.max(0.1, Number((e.currentTarget as HTMLInputElement).value) || 0.4) })}
          />
        </label>
        <label class="field">
          Máx hotend
          <input
            type="number"
            min="150"
            max="350"
            value={activePrinter.maxNozzleC}
            onchange={(e) =>
              onUpdatePrinter({ maxNozzleC: Math.max(150, Number((e.currentTarget as HTMLInputElement).value) || 250) })}
          />
        </label>
        <label class="field">
          Máx cama
          <input
            type="number"
            min="0"
            max="150"
            value={activePrinter.maxBedC}
            onchange={(e) =>
              onUpdatePrinter({ maxBedC: Math.max(0, Number((e.currentTarget as HTMLInputElement).value) || 100) })}
          />
        </label>
      </div>
    </div>
  {/if}

  {#if showAddForm}
    <form class="add-printer" onsubmit={submitNewPrinter}>
      <label class="field">Nombre <input bind:value={newName} placeholder="Ej. Prusa MK4" required /></label>
      <label class="field">
        Cinemática
        <select bind:value={newKinematics}>
          <option value="cartesiana-bed-slinger">Cartesiana (cama móvil Y)</option>
          <option value="corexy">CoreXY (cabezal XY)</option>
          <option value="cantilever">Cantilever (brazo lateral)</option>
        </select>
      </label>
      <div class="grid-3">
        <label class="field">X (mm) <input type="number" min="50" max="1000" bind:value={newVolX} /></label>
        <label class="field">Y (mm) <input type="number" min="50" max="1000" bind:value={newVolY} /></label>
        <label class="field">Z (mm) <input type="number" min="50" max="1000" bind:value={newVolZ} /></label>
      </div>
      <div class="grid-3">
        <label class="field">Boquilla <input type="number" step="0.1" min="0.1" max="1.2" bind:value={newNozzle} /></label>
        <label class="field">T° hotend <input type="number" min="150" max="350" bind:value={newMaxNozzle} /></label>
        <label class="field">T° cama <input type="number" min="0" max="150" bind:value={newMaxBed} /></label>
      </div>
      <button class="primary small" type="submit">Guardar perfil local</button>
    </form>
  {/if}
</div>

<div class="section">
  <div class="panel-head">
    <span class="panel-title">Parámetros de impresión</span>
    <span class="kind">{printSettings.filament}</span>
  </div>
  <label class="field">
    Filamento
    <select
      value={printSettings.filament}
      onchange={(e) => handleFilamentChange((e.currentTarget as HTMLSelectElement).value as FilamentType)}
    >
      {#each Object.entries(FILAMENT_PRESETS) as [key, val]}
        <option value={key}>{val.label}</option>
      {/each}
    </select>
  </label>
  <div class="grid-3">
    <label class="field">
      Capa (mm)
      <input
        type="number"
        step="0.05"
        min="0.08"
        max="0.4"
        value={printSettings.layerHeightMm}
        onchange={(e) =>
          onUpdatePrintSettings({ layerHeightMm: Math.max(0.08, Number((e.currentTarget as HTMLInputElement).value) || 0.2) })}
      />
    </label>
    <label class="field">
      Relleno (%)
      <input
        type="number"
        step="5"
        min="0"
        max="100"
        value={printSettings.infillPct}
        onchange={(e) =>
          onUpdatePrintSettings({ infillPct: Math.max(0, Math.min(100, Number((e.currentTarget as HTMLInputElement).value) || 0)) })}
      />
    </label>
    <label class="field">
      Vel. (mm/s)
      <input
        type="number"
        step="5"
        min="10"
        max={activePrinter.maxSpeedMmS}
        value={printSettings.speedMmS}
        onchange={(e) =>
          onUpdatePrintSettings({
            speedMmS: Math.max(10, Math.min(activePrinter.maxSpeedMmS, Number((e.currentTarget as HTMLInputElement).value) || 50)),
          })}
      />
    </label>
  </div>
  <div class="grid-2">
    <label class="field">
      Boquilla (°C)
      <input
        type="number"
        min="0"
        max={activePrinter.maxNozzleC}
        value={printSettings.nozzleTempC}
        onchange={(e) =>
          onUpdatePrintSettings({ nozzleTempC: Math.min(activePrinter.maxNozzleC, Number((e.currentTarget as HTMLInputElement).value) || 200) })}
      />
    </label>
    <label class="field">
      Cama (°C)
      <input
        type="number"
        min="0"
        max={activePrinter.maxBedC}
        value={printSettings.bedTempC}
        onchange={(e) =>
          onUpdatePrintSettings({ bedTempC: Math.min(activePrinter.maxBedC, Number((e.currentTarget as HTMLInputElement).value) || 60) })}
      />
    </label>
  </div>
</div>

{#if parts.length > 0}
  <div class="section">
    <div class="panel-head"><span class="panel-title">Validación de cama</span><span class="kind">{listedParts.length} STL</span></div>
    <table class="bom">
      <thead><tr><th>Pieza</th><th>Material</th><th>Cotas (mm)</th><th class="num">Estado</th></tr></thead>
      <tbody>
        {#each listedParts as part}
          {@const printable = isPrintableMaterial(part.material)}
          {@const raw = bboxSize(part)}
          {@const size = [raw[0] * part.transform.scale[0], raw[1] * part.transform.scale[1], raw[2] * part.transform.scale[2]] as [number, number, number]}
          {@const fit = checkBedFit(size, activePrinter)}
          <tr>
            <td>{part.name}</td>
            <td>{materialById(part.material).name}</td>
            <td>{size.map((n) => n.toFixed(0)).join('×')}</td>
            <td class="num">
              {#if !printable}
                <span class="badge warn">No imprimible</span>
              {:else if fit.fits}
                <span class="badge ok">Cabe</span>
              {:else if fit.fitsRotated90}
                <span class="badge warn">Rotar 90°</span>
              {:else}
                <span class="badge err">Excede</span>
              {/if}
            </td>
          </tr>
        {/each}
      </tbody>
    </table>
    {#if nonPrintableCount > 0}
      <label class="check-row">
        <input type="checkbox" bind:checked={includeNonPrintableBed} />
        Incluir {nonPrintableCount} pieza(s) no imprimible(s) (PVC / acero / aluminio)
      </label>
    {/if}
  </div>
{/if}

<div class="section">
  <div class="panel-head">
    <span class="panel-title">Simulador G-code</span>
    <span class="kind">{gcodeSource === 'auto' ? 'STL → G-code' : gcodeSource === 'file' ? `${gcode?.stats.layerCount ?? 0} capas` : 'offline'}</span>
  </div>

  <input bind:this={gcodeInput} type="file" accept=".gcode,.gco,.txt" hidden onchange={handleGcodeFiles} />

  {#if parts.length > 0}
    <label class="field">
      Alcance de laminado
      <select
        value={sliceScope}
        onchange={(e) => onSliceScopeChange((e.currentTarget as HTMLSelectElement).value as SliceScope)}
      >
        <option value="all">Todas las imprimibles</option>
        <option value="selected" disabled={!selectedPrintable}>
          Pieza seleccionada{selectedPart ? `: ${selectedPart.name}` : ' (ninguna)'}
        </option>
      </select>
    </label>
    {#if sliceScope === 'selected' && !selectedPrintable}
      <p class="note">
        Selecciona una pieza imprimible en el visor (las de PVC, acero o aluminio se omiten).
      </p>
    {/if}
  {/if}

  <div class="row-actions">
    {#if parts.length > 0}
      <button
        class="primary small"
        onclick={() => onSliceProject(sliceScope)}
        disabled={sliceScope === 'selected' && !selectedPrintable}
      >
        {sliceScope === 'selected' ? 'Laminar pieza' : 'Laminar imprimibles'}
      </button>
    {/if}
    <button class={parts.length > 0 ? 'ghost small' : 'primary small'} onclick={() => gcodeInput.click()}>
      <Icon name="upload" size={12} /> Cargar .gcode
    </button>
    {#if gcode}
      <button class="ghost small" onclick={onDownloadGcode} title="Descargar G-code actual">
        <Icon name="save" size={12} /> .gcode
      </button>
      <button class="ghost small" onclick={onClearGcode}>Limpiar</button>
    {/if}
  </div>

  {#if gcode}
    <div class="data">
      <span>Origen</span><b>{gcodeSource === 'auto' ? 'Laminado desde STL' : gcode.fileName}</b>
      <span>Capas</span><b>{gcode.stats.layerCount}</b>
      <span>Tiempo est.</span><b>{formatDuration(gcode.stats.estimatedSeconds)}</b>
      <span>Filamento</span><b>{(gcode.stats.filamentMm / 1000).toFixed(2)} m</b>
      <span>Temperaturas</span><b>{gcode.stats.nozzleTempC ?? '—'} °C / {gcode.stats.bedTempC ?? '—'} °C</b>
      {#if gcodeFit}
        <span>Cama</span>
        <b class:err-txt={!gcodeFit.fits}>
          {gcodeFit.fits ? 'Dentro de volumen' : 'Fuera de límites'} ({gcodeFit.size.map((n) => n.toFixed(0)).join('×')} mm)
        </b>
      {/if}
    </div>

    <div class="sim-controls">
      <div class="row-actions">
        <button class="primary small" onclick={onTogglePlay}>
          {gcodePlaying ? 'Pausar' : 'Reproducir'}
        </button>
        <button class="ghost small" onclick={() => onStepChange(0)}>Inicio</button>
        <button class="ghost small" onclick={() => onStepChange(gcode.segments.length)}>Fin</button>
        <select
          class="speed-sel"
          value={gcodeSpeed}
          onchange={(e) => onSpeedChange(Number((e.currentTarget as HTMLSelectElement).value))}
        >
          <option value={1}>1×</option>
          <option value={5}>5×</option>
          <option value={20}>20×</option>
          <option value={60}>60×</option>
        </select>
      </div>

      {#if gcode.layers.length > 0}
        <label class="field">
          Capa {currentLayerIndex + 1} / {gcode.layers.length} (Z = {gcode.layers[currentLayerIndex]?.z.toFixed(2)} mm)
          <input
            class="range-ctrl"
            type="range"
            min="0"
            max={gcode.layers.length - 1}
            value={currentLayerIndex}
            oninput={(e) => selectLayer(Number((e.currentTarget as HTMLInputElement).value))}
          />
        </label>
      {/if}

      <label class="field">
        Progreso ({gcode.segments.length ? Math.round((gcodeStep / gcode.segments.length) * 100) : 0} %)
        <input
          class="range-ctrl"
          type="range"
          min="0"
          max={gcode.segments.length}
          value={gcodeStep}
          oninput={(e) => onStepChange(Number((e.currentTarget as HTMLInputElement).value))}
        />
      </label>
    </div>

    {#if gcode.sampleLines.length > 0}
      <pre class="gcode-console">{gcode.sampleLines.slice(0, 8).join('\n')}</pre>
    {/if}
  {:else}
    <p class="note">Importa un STL (se lamina automáticamente al entrar aquí) o carga un `.gcode` externo de UltiMaker Cura.</p>
  {/if}
</div>

<div class="section">
  <div class="panel-head"><span class="panel-title">Fabricación</span><span class="kind">BOM</span></div>
  <table class="bom">
    <thead><tr><th>Elemento</th><th>Tipo</th><th class="num">Masa</th></tr></thead>
    <tbody>
      {#each parts as part}
        <tr><td>{part.name}</td><td>{materialById(part.material).name}</td><td class="num">{massG(part).toFixed(1)} g</td></tr>
      {/each}
      {#each components as component}
        <tr><td>{component.name}</td><td>componente</td><td class="num">{(component.props.massG ?? 0).toFixed(1)} g</td></tr>
      {/each}
    </tbody>
  </table>
  <div class="data">
    <span>Masa total</span><b>{totalMass.toFixed(1)} g</b>
    <span>Piezas</span><b>{parts.length}</b>
    <span>Componentes</span><b>{components.length}</b>
  </div>
  <div class="stack">
    <button class="primary small" onclick={onExportBom}><Icon name="save" size={12} /> Exportar BOM CSV</button>
    <button class="ghost small" onclick={() => onExportStl('assembly')} disabled={!parts.length}><Icon name="save" size={12} /> Exportar ensamble STL</button>
    <button class="ghost small" onclick={() => onExportStl('selected')} disabled={selected?.type !== 'part'}><Icon name="save" size={12} /> Exportar pieza STL</button>
    <button class="ghost small" onclick={onScreenshot}><Icon name="save" size={12} /> Captura PNG</button>
  </div>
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
  .field {
    display: grid;
    gap: 3px;
    font-size: 10.5px;
    color: var(--muted);
    margin-top: 7px;
  }
  .field input:not([type='range']),
  .field select,
  .speed-sel {
    width: 100%;
    height: 26px;
    padding: 0 7px;
    font-size: 11px;
    background: var(--input-bg);
    color: var(--ink);
    border: 1px solid var(--input-border);
    border-radius: 4px;
    outline: none;
  }
  .field input:focus,
  .field select:focus,
  .speed-sel:focus {
    border-color: var(--accent);
  }
  .range-ctrl {
    width: 100%;
    accent-color: var(--accent);
    margin: 2px 0;
  }
  .data {
    display: grid;
    grid-template-columns: 1fr auto;
    gap: 4px 8px;
    margin: 8px 0;
    font-size: 11px;
  }
  .data span { color: var(--muted); }
  .data b { font: 11px var(--mono); font-weight: 500; text-align: right; color: var(--ink); }
  .row-actions {
    display: flex;
    gap: 5px;
    margin-top: 7px;
    flex-wrap: wrap;
    align-items: center;
  }
  .stack {
    display: grid;
    gap: 5px;
    margin-top: 7px;
  }
  .note {
    color: var(--muted);
    font-size: 10.5px;
    line-height: 1.45;
    margin: 8px 0 0;
    padding-left: 7px;
    border-left: 2px solid var(--rule-strong);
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
  button:hover:not(:disabled) { border-color: var(--ink-2); background: var(--surface); }
  button:disabled { opacity: 0.42; cursor: not-allowed; }
  button.primary { background: var(--accent); border-color: var(--accent); color: #fff; }
  button.primary:hover:not(:disabled) { background: var(--accent-hover); border-color: var(--accent-hover); }
  button.ghost { background: transparent; border-color: var(--rule-strong); }
  button.ghost:hover:not(:disabled) { background: var(--surface); }
  button.small { height: 24px; padding: 0 8px; font-size: 10.5px; }
  .add-printer {
    display: flex;
    flex-direction: column;
    gap: 6px;
    margin-top: 8px;
    padding: 8px;
    border: 1px solid var(--rule-strong);
    border-radius: 4px;
    background: var(--surface);
  }
  .grid-2 {
    display: grid;
    grid-template-columns: repeat(2, 1fr);
    gap: 6px;
  }
  .grid-3 {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 6px;
  }
  .sim-controls {
    display: flex;
    flex-direction: column;
    gap: 6px;
    margin-top: 6px;
  }
  .speed-sel {
    width: auto;
    min-width: 56px;
    height: 24px;
  }
  .gcode-console {
    margin: 8px 0 0;
    padding: 6px 8px;
    font-family: var(--mono);
    font-size: 10px;
    line-height: 1.4;
    background: var(--viewport);
    color: var(--muted);
    border: 1px solid var(--rule);
    border-radius: 4px;
    overflow-x: auto;
    max-height: 96px;
  }
  .badge {
    display: inline-block;
    padding: 1px 5px;
    border-radius: 3px;
    font-size: 10px;
    font-weight: 600;
  }
  .badge.ok { background: rgba(76, 154, 109, 0.18); color: var(--ok, #6ec492); }
  .badge.warn { background: rgba(216, 150, 20, 0.18); color: var(--warn, #e5b54f); }
  .badge.err { background: rgba(216, 68, 68, 0.18); color: var(--bad, #f08c8c); }
  .err-txt { color: var(--bad, #f08c8c); }
  .check-row {
    display: flex;
    align-items: flex-start;
    gap: 6px;
    margin-top: 7px;
    font-size: 10.5px;
    color: var(--muted);
    line-height: 1.35;
  }
  .check-row input {
    margin: 1px 0 0;
    accent-color: var(--accent);
  }
  table.bom { width: 100%; border-collapse: collapse; font-size: 11px; }
  table.bom th, table.bom td { text-align: left; padding: 3px 3px; border-bottom: 1px solid var(--rule); }
  table.bom th { color: var(--muted); font-weight: 500; font-size: 10px; }
  table.bom td.num, table.bom th.num { text-align: right; font-family: var(--mono); white-space: nowrap; }
</style>
