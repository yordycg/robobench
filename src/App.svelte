<script lang="ts">
  import { onMount } from 'svelte';
  import Viewport from './lib/Viewport.svelte';
  import NumField from './lib/NumField.svelte';
  import Icon from './lib/Icon.svelte';
  import { loadModels } from './lib/modelsSource';
  import type {
    CustomPart,
    Mode,
    ModelDef,
    ModelsPayload,
    PartGroup,
    Pose,
    PrimitiveType,
    Project,
    Vec3,
  } from './lib/types';
  import {
    arrayBufferToBase64,
    createProject,
    downloadText,
    newId,
    parseProject,
    safeFileName,
    serializeProject,
  } from './lib/project';

  const EMPTY_MODEL: ModelDef = {
    id: 'custom',
    title: 'Mi ensamble',
    sub: 'Escena vacía. Importa tu STL o agrega componentes de la biblioteca.',
    points: [],
    servos: 0,
    ankle: [75, 70],
    toe: [100, 20],
    center: [75, 0, 55],
    mass_g: 0,
    mass_total_g: 0,
    com_mm: [0, 0, 0],
    tau_own_nm: 0,
    bbox: { x: [0, 0], y: [0, 0], z: [0, 0] },
    links: [],
    parts: [],
  };

  let payload = $state<ModelsPayload | null>(null);
  let modelId = $state('P1');
  let model = $derived(
    modelId === 'custom' ? EMPTY_MODEL : payload ? payload.models[modelId] : null,
  );
  let pose = $state<Pose>({ ankle: 0, toe: 0 });
  let explode = $state(0);
  let cut = $state(false);
  let visibility = $state<Record<string, boolean>>({});
  let selected = $state<string | null>(null);
  let mode = $state<Mode>('assemble');
  let customParts = $state<CustomPart[]>([]);
  let projectName = $state('HL1 · Módulo F');
  let author = $state('');
  let notes = $state('');
  let animating = $state(false);
  let statusMsg = $state('');
  let filter = $state('');
  let shortcutsOpen = $state(false);
  let viewport = $state<Viewport>();
  let projectInput: HTMLInputElement;
  let stlInput: HTMLInputElement;
  let raf = 0;
  let animT = 0;
  let statusTimer: ReturnType<typeof setTimeout> | undefined;

  const groupLabels: Record<PartGroup, string> = {
    foot: 'Pie',
    toe: 'Puntera',
    fixed: 'Fijo / banco',
  };

  const primitiveConfig: Record<
    PrimitiveType,
    { name: string; color: Vec3; mass: number }
  > = {
    servo_mg996: { name: 'Servo MG996R', color: [168, 85, 247], mass: 55 },
    servo_mg90: { name: 'Servo MG90S', color: [192, 132, 252], mass: 13 },
    arduino_uno: { name: 'Arduino UNO', color: [20, 184, 166], mass: 25 },
    pvc_pipe: { name: 'Tubo PVC 1/2"', color: [148, 163, 184], mass: 30 },
    pvc_tee: { name: 'T PVC 1/2"', color: [148, 163, 184], mass: 20 },
  };

  const modes: [Mode, string][] = [
    ['assemble', 'Ensamblar'],
    ['engineering', 'Ingeniería'],
    ['electrical', 'Eléctrica'],
    ['print', 'Imprimir'],
    ['present', 'Presentar'],
  ];

  let selectedBuiltin = $derived(model?.parts.find((p) => p.name === selected) ?? null);
  let selectedCustom = $derived(customParts.find((p) => p.id === selected) ?? null);
  let customMass = $derived(customParts.reduce((sum, p) => sum + p.mass_g, 0));
  let totalMass = $derived((model?.mass_g ?? 0) + customMass);
  let servoLabel = $derived(`${model?.servos ?? 0} ${(model?.servos ?? 0) === 1 ? 'servo' : 'servos'}`);
  let hasCutaway = $derived(
    (model?.parts ?? []).some((p) => p.name === 'pvc_top_t' || p.name === 'leg_clevis'),
  );
  let hasJoints = $derived(
    (model?.parts.length ?? 0) > 0 ||
      customParts.some((p) => p.group === 'foot' || p.group === 'toe'),
  );
  let filteredParts = $derived(
    (model?.parts ?? []).filter((p) =>
      filter.trim() ? p.label.toLowerCase().includes(filter.trim().toLowerCase()) : true,
    ),
  );

  onMount(() => {
    try {
      payload = loadModels();
      resetForModel('P1', false);
    } catch (err) {
      showStatus(err instanceof Error ? err.message : 'No se pudieron cargar los modelos');
    }
    window.addEventListener('keydown', handleKeys);
    return () => window.removeEventListener('keydown', handleKeys);
  });

  function showStatus(message: string) {
    statusMsg = message;
    if (statusTimer) clearTimeout(statusTimer);
    statusTimer = setTimeout(() => {
      if (statusMsg === message) statusMsg = '';
    }, 2600);
  }

  function resetForModel(id: string, announce = true) {
    modelId = id;
    pose = { ankle: 0, toe: 0 };
    explode = 0;
    cut = false;
    selected = null;
    visibility = {};
    const next = id === 'custom' ? EMPTY_MODEL : payload?.models[id];
    if (next) for (const part of next.parts) visibility[part.name] = true;
    if (announce) showStatus(id === 'custom' ? 'Escena propia' : `Esqueleto ${id} cargado`);
  }

  function setPose(key: keyof Pose, value: number) {
    pose = { ...pose, [key]: value };
  }

  function setMode(next: string) {
    mode = next as Mode;
  }

  function groupLabel(group: string): string {
    return groupLabels[group as PartGroup] ?? group;
  }

  function toggleVisibility(name: string) {
    visibility = { ...visibility, [name]: visibility[name] === false };
  }

  function toggleAnim() {
    animating = !animating;
    if (animating) {
      animT = 0;
      tick();
    } else {
      cancelAnimationFrame(raf);
    }
  }

  function tick() {
    if (!animating) return;
    animT += 0.035;
    pose = {
      ankle: Math.round(5 + 22 * Math.sin(animT)),
      toe: Math.round(22.5 + 22.5 * Math.sin(animT + 0.9)),
    };
    raf = requestAnimationFrame(tick);
  }

  function fit() {
    viewport?.fitView();
  }

  function addPrimitive(type: PrimitiveType) {
    const cfg = primitiveConfig[type];
    const n = customParts.length;
    const part: CustomPart = {
      id: newId('prim'),
      name: cfg.name,
      kind: 'primitive',
      primitive: type,
      color: cfg.color,
      mass_g: cfg.mass,
      group: 'fixed',
      transform: {
        position: [75, 45 + n * 18, 55],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
      },
      visible: true,
    };
    customParts = [...customParts, part];
    selected = part.id;
    mode = 'assemble';
    showStatus(`${cfg.name} agregado`);
  }

  async function importStl(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    const buffer = await file.arrayBuffer();
    const part: CustomPart = {
      id: newId('stl'),
      name: file.name.replace(/\.stl$/i, ''),
      kind: 'imported',
      stlBase64: arrayBufferToBase64(buffer),
      color: [244, 114, 182],
      mass_g: 0,
      group: 'fixed',
      transform: {
        position: [75, 0, 55],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
      },
      visible: true,
    };
    customParts = [...customParts, part];
    selected = part.id;
    mode = 'assemble';
    input.value = '';
    showStatus(`STL importado: ${part.name}`);
  }

  function setCustomName(id: string, name: string) {
    customParts = customParts.map((p) => (p.id === id ? { ...p, name } : p));
  }

  function setCustomMass(id: string, mass_g: number) {
    customParts = customParts.map((p) => (p.id === id ? { ...p, mass_g } : p));
  }

  function setCustomVisible(id: string, visible: boolean) {
    customParts = customParts.map((p) => (p.id === id ? { ...p, visible } : p));
  }

  function setCustomGroup(id: string, group: PartGroup) {
    customParts = customParts.map((p) => (p.id === id ? { ...p, group } : p));
    showStatus(`Grupo: ${groupLabels[group]}`);
  }

  function setCustomGroupValue(id: string, value: string) {
    setCustomGroup(id, value === 'foot' || value === 'toe' ? value : 'fixed');
  }

  function setVec(id: string, key: 'position' | 'rotation' | 'scale', index: number, value: number) {
    customParts = customParts.map((p) => {
      if (p.id !== id) return p;
      const vec = [...p.transform[key]] as Vec3;
      vec[index] = value;
      return { ...p, transform: { ...p.transform, [key]: vec } };
    });
  }

  function hexToRgb(hex: string): Vec3 {
    const num = parseInt(hex.replace('#', ''), 16);
    return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
  }

  function rgbToHex(rgb: Vec3): string {
    return '#' + rgb.map((n) => Math.max(0, Math.min(255, n)).toString(16).padStart(2, '0')).join('');
  }

  function setCustomColor(id: string, hex: string) {
    customParts = customParts.map((p) => (p.id === id ? { ...p, color: hexToRgb(hex) } : p));
  }

  function deleteCustom(id: string) {
    customParts = customParts.filter((p) => p.id !== id);
    if (selected === id) selected = null;
    showStatus('Pieza eliminada');
  }

  function saveProject() {
    if (!model) return;
    const project: Project = {
      version: 1,
      name: projectName,
      author,
      model: modelId,
      pose: { ...pose },
      explode,
      cut,
      visibility: { ...visibility },
      parts: customParts,
      notes,
    };
    downloadText(`${safeFileName(projectName)}.hl1proj`, serializeProject(project));
    showStatus('Proyecto guardado');
  }

  async function loadProject(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    try {
      const project = parseProject(await file.text());
      if (project.model !== 'custom' && !payload?.models[project.model]) {
        throw new Error(`Modelo ${project.model} no disponible`);
      }
      modelId = project.model;
      pose = { ...project.pose };
      explode = project.explode;
      cut = project.cut;
      visibility = { ...project.visibility };
      customParts = project.parts;
      projectName = project.name;
      author = project.author;
      notes = project.notes;
      selected = null;
      showStatus('Proyecto cargado');
    } catch (err) {
      showStatus(err instanceof Error ? err.message : 'Proyecto inválido');
    } finally {
      input.value = '';
    }
  }

  function newProject() {
    const fresh = createProject(modelId);
    pose = { ...fresh.pose };
    explode = fresh.explode;
    cut = fresh.cut;
    visibility = {};
    for (const part of model?.parts ?? []) visibility[part.name] = true;
    customParts = [];
    projectName = fresh.name;
    author = fresh.author;
    notes = fresh.notes;
    selected = null;
    showStatus('Proyecto nuevo');
  }

  function downloadBlob(blob: Blob, name: string) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function exportStl(scope: 'assembly' | 'selected') {
    if (!viewport) return;
    try {
      const { blob, name } = viewport.exportStl(scope);
      downloadBlob(blob, name);
      showStatus(`STL exportado: ${name}`);
    } catch (err) {
      showStatus(err instanceof Error ? err.message : 'No se pudo exportar');
    }
  }

  function screenshot() {
    if (!viewport) return;
    const url = viewport.screenshot();
    const a = document.createElement('a');
    a.href = url;
    a.download = `${modelId}_captura.png`;
    a.click();
    showStatus('Captura descargada');
  }

  function handleKeys(event: KeyboardEvent) {
    const target = event.target as HTMLElement | null;
    const typing = target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName);
    if (typing) {
      if (event.key === 'Escape') target?.blur();
      return;
    }
    if (event.key === 'Escape') {
      if (shortcutsOpen) shortcutsOpen = false;
      else selected = null;
      return;
    }
    if (event.key === '?') {
      shortcutsOpen = !shortcutsOpen;
      return;
    }
    if (shortcutsOpen) return;
    if (event.key === '1') return resetForModel('P1');
    if (event.key === '2') return resetForModel('P2');
    if (event.key === '3') return resetForModel('P3');
    if (event.key.toLowerCase() === 'c') {
      if (!hasCutaway) return showStatus('El corte solo aplica al esqueleto P3');
      cut = !cut;
      return;
    }
    if (event.key.toLowerCase() === 'a') return toggleAnim();
    if (event.key.toLowerCase() === 'f') return fit();
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
      event.preventDefault();
      return saveProject();
    }
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'o') {
      event.preventDefault();
      return projectInput?.click();
    }
    if ((event.key === 'Delete' || event.key === 'Backspace') && selectedCustom) {
      event.preventDefault();
      deleteCustom(selectedCustom.id);
    }
  }
</script>

<div class="app">
  <header class="topbar">
    <div class="brand">
      <span class="monogram">HL1</span>
      <span class="brand-copy">
        <strong>Ensamblador</strong>
        <small>Módulo F</small>
      </span>
    </div>

    <div class="project-field">
      <label for="project-name">Proyecto</label>
      <input id="project-name" bind:value={projectName} spellcheck="false" />
    </div>

    <div class="file-actions">
      <button class="ghost" onclick={newProject} title="Nuevo proyecto (limpia la escena)">
        <Icon name="plus" size={14} /> Nuevo
      </button>
      <button class="ghost" onclick={() => projectInput.click()} title="Abrir .hl1proj (Ctrl/Cmd+O)">
        <Icon name="folder" size={14} /> Abrir
      </button>
      <button class="ghost" onclick={() => stlInput.click()} title="Importar un STL propio">
        <Icon name="upload" size={14} /> Importar STL
      </button>
      <button class="primary" onclick={saveProject} title="Guardar proyecto (Ctrl/Cmd+S)">
        <Icon name="save" size={14} /> Guardar
      </button>
      <input bind:this={projectInput} type="file" accept=".hl1proj,.json,application/json" hidden onchange={loadProject} />
      <input bind:this={stlInput} type="file" accept=".stl,model/stl,application/sla" hidden onchange={importStl} />
    </div>
  </header>

  <div class="modebar">
    <nav class="modes" aria-label="Modos de trabajo">
      {#each modes as [id, label]}
        <button class:active={mode === id} onclick={() => setMode(id)}>{label}</button>
      {/each}
    </nav>
    <div class="model-switch">
      <span>Modelo</span>
      {#each ['P1', 'P2', 'P3'] as id}
        <button class:active={modelId === id} onclick={() => resetForModel(id)}>{id}</button>
      {/each}
      <button class:active={modelId === 'custom'} onclick={() => resetForModel('custom')}>Propio</button>
    </div>
  </div>

  <main class="workspace">
    <aside class="panel parts-panel">
      <div class="panel-head">
        <span class="panel-title">Piezas</span>
        <span class="count" data-testid="part-count">{model?.parts.length ?? 0}</span>
        <input
          class="search"
          type="search"
          placeholder="Filtrar"
          aria-label="Filtrar piezas"
          bind:value={filter}
        />
      </div>

      {#if model}
        <div class="model-caption" title={model.sub}>
          <strong>{model.title}</strong>
          <span>{model.sub}</span>
        </div>
      {/if}

      <div class="tree">
        {#each ['foot', 'toe', 'fixed'] as group}
          {@const parts = filteredParts.filter((p) => p.group === group)}
          {#if parts.length}
            <div class="group">
              <div class="group-head"><span>{groupLabel(group)}</span><span>{parts.length}</span></div>
              {#each parts as part}
                <div class="part-row" class:active={selected === part.name}>
                  <button class="part-main" onclick={() => (selected = part.name)}>
                    <span class="part-label">{part.label}</span>
                    <span class="part-mass">{part.mass_g.toFixed(1)} g</span>
                  </button>
                  <button
                    class="eye"
                    aria-label={`${visibility[part.name] === false ? 'Mostrar' : 'Ocultar'} ${part.label}`}
                    aria-pressed={visibility[part.name] !== false}
                    onclick={() => toggleVisibility(part.name)}
                  >
                    <Icon name={visibility[part.name] === false ? 'eye-off' : 'eye'} size={15} />
                  </button>
                </div>
              {/each}
            </div>
          {/if}
        {/each}

        {#if customParts.length}
          <div class="group">
            <div class="group-head"><span>Agregadas</span><span>{customParts.length}</span></div>
            {#each customParts as part}
              <div class="part-row" class:active={selected === part.id}>
                <button class="part-main" onclick={() => (selected = part.id)}>
                  <span class="part-label">{part.name}</span>
                  <span class="part-mass">{part.mass_g.toFixed(0)} g</span>
                </button>
                <button
                  class="eye"
                  aria-label={`${part.visible ? 'Ocultar' : 'Mostrar'} ${part.name}`}
                  aria-pressed={part.visible}
                  onclick={() => setCustomVisible(part.id, !part.visible)}
                >
                  <Icon name={part.visible ? 'eye' : 'eye-off'} size={15} />
                </button>
              </div>
            {/each}
          </div>
        {/if}

        {#if filter && filteredParts.length === 0}
          <p class="empty-line">Sin coincidencias.</p>
        {/if}
      </div>

      <div class="library-block">
        <div class="group-head"><span>Biblioteca</span><span>agregar</span></div>
        <div class="library">
          <button onclick={() => addPrimitive('servo_mg996')}><Icon name="plus" size={13} /> Servo MG996R</button>
          <button onclick={() => addPrimitive('servo_mg90')}><Icon name="plus" size={13} /> Servo MG90S</button>
          <button onclick={() => addPrimitive('arduino_uno')}><Icon name="plus" size={13} /> Arduino UNO</button>
          <button onclick={() => addPrimitive('pvc_pipe')}><Icon name="plus" size={13} /> Tubo PVC</button>
          <button onclick={() => addPrimitive('pvc_tee')}><Icon name="plus" size={13} /> T PVC</button>
          <button class="import-line" onclick={() => stlInput.click()}><Icon name="upload" size={13} /> Importar STL propio</button>
        </div>
      </div>
    </aside>

    <section class="stage">
      <div class="stage-view">
        {#if model}
          <Viewport
            bind:this={viewport}
            {model}
            {pose}
            {explode}
            {cut}
            {visibility}
            {selected}
            {customParts}
            onselect={(id) => (selected = id)}
          />
        {:else}
          <div class="stage-empty">Cargando plataforma…</div>
        {/if}

        <div class="view-tools">
          <button onclick={() => viewport?.setView('iso')}>Iso</button>
          <button onclick={() => viewport?.setView('side')}>Lateral</button>
          <button onclick={() => viewport?.setView('front')}>Frontal</button>
          <button onclick={() => viewport?.setView('top')}>Superior</button>
          <button onclick={fit} title="Encuadrar (F)"><Icon name="fit" size={13} /></button>
        </div>

        <div class="stage-tools">
          <button
            class:active={cut}
            disabled={!hasCutaway}
            onclick={() => (cut = !cut)}
            title={hasCutaway ? 'Oculta el barril del tobillo y la horquilla fija para ver los rodamientos (C)' : 'Solo P3 tiene barril y rodamientos'}
          >
            <Icon name="cut" size={13} /> Corte P3
          </button>
          <button class:active={animating} disabled={!hasJoints} onclick={toggleAnim} title="Animar pose (A)">
            <Icon name={animating ? 'pause' : 'play'} size={13} /> {animating ? 'Detener' : 'Animar'}
          </button>
          <button
            onclick={() => {
              pose = { ankle: 0, toe: 0 };
              explode = 0;
              cut = false;
            }}
            title="Volver a la pose neutral"
          >
            <Icon name="reset" size={13} /> Reset
          </button>
        </div>

        <div class="axis" title="Convención de ejes: X largo, Y ancho, Z alto">
          <svg viewBox="0 0 56 56" aria-hidden="true">
            <path d="M10 46 H46" stroke="#8f969e" stroke-width="1.2" />
            <path d="M10 46 L30 30" stroke="#8f969e" stroke-width="1.2" />
            <path d="M10 46 V10" stroke="#e8590c" stroke-width="1.2" />
            <text x="48" y="49">X</text>
            <text x="31" y="28">Y</text>
            <text x="6" y="8">Z</text>
          </svg>
        </div>

        <div class="stage-meta">
          <span>mm</span><span>Z arriba</span>
          <span>{modelId === 'custom' ? 'geometría propia' : model ? `${(model.bbox.x[1] - model.bbox.x[0]).toFixed(0)} × ${(model.bbox.y[1] - model.bbox.y[0]).toFixed(0)} × ${(model.bbox.z[1] - model.bbox.z[0]).toFixed(0)} mm` : ''}</span>
        </div>
      </div>

      <div class="sliders">
        <label title={hasJoints ? '' : 'Asigna una pieza a Pie o Puntera para articularla'}>
          <span>Tobillo</span>
          <input type="range" min="-20" max="30" step="1" value={pose.ankle} disabled={!hasJoints} oninput={(e) => setPose('ankle', +e.currentTarget.value)} />
          <b>{pose.ankle}°</b>
        </label>
        <label title={hasJoints ? '' : 'Asigna una pieza a Pie o Puntera para articularla'}>
          <span>Puntera</span>
          <input type="range" min="0" max="45" step="1" value={pose.toe} disabled={!hasJoints} oninput={(e) => setPose('toe', +e.currentTarget.value)} />
          <b>{pose.toe}°</b>
        </label>
        <label>
          <span>Despiece</span>
          <input type="range" min="0" max="100" step="1" value={Math.round(explode * 100)} oninput={(e) => (explode = +e.currentTarget.value / 100)} />
          <b>{Math.round(explode * 100)}%</b>
        </label>
      </div>
    </section>

    <aside class="panel inspector">
      {#if mode === 'assemble'}
        {#if selectedBuiltin}
          <div class="section">
            <div class="panel-head"><span class="panel-title">Inspector</span><span class="kind">pieza CAD</span></div>
            <h2>{selectedBuiltin.label}</h2>
            <p class="muted">{groupLabel(selectedBuiltin.group)}</p>
            <div class="data">
              <span>Masa</span><b>{selectedBuiltin.mass_g.toFixed(1)} g</b>
              <span>CoM</span><b>{selectedBuiltin.com_mm.map((n) => n.toFixed(1)).join(' / ')} mm</b>
              <span>Envolvente</span><b>{selectedBuiltin.bbox[1].map((n, i) => (n - selectedBuiltin.bbox[0][i]).toFixed(0)).join(' × ')} mm</b>
            </div>
            <div class="row-actions">
              <button class="ghost small" onclick={() => toggleVisibility(selectedBuiltin.name)}>
                <Icon name={visibility[selectedBuiltin.name] === false ? 'eye-off' : 'eye'} size={13} />
                {visibility[selectedBuiltin.name] === false ? 'Mostrar' : 'Ocultar'}
              </button>
            </div>
            <p class="note">La geometría se edita en <code>skeleton_cad.py</code>. Aquí se ensambla, se mide y se documenta.</p>
          </div>
        {:else if selectedCustom}
          <div class="section">
            <div class="panel-head"><span class="panel-title">Inspector</span><span class="kind">agregada</span></div>
            <input class="name-input" value={selectedCustom.name} oninput={(e) => setCustomName(selectedCustom.id, e.currentTarget.value)} aria-label="Nombre de la pieza" />
            <p class="muted">
              {selectedCustom.kind === 'imported' ? 'STL importado' : selectedCustom.primitive} /
              {groupLabel(selectedCustom.group ?? 'fixed')}
            </p>

            <div class="field-row">
              <label>Masa <input type="number" value={selectedCustom.mass_g} oninput={(e) => setCustomMass(selectedCustom.id, +e.currentTarget.value)} /> g</label>
              <label>Color <input type="color" value={rgbToHex(selectedCustom.color)} oninput={(e) => setCustomColor(selectedCustom.id, e.currentTarget.value)} /></label>
              <label>Grupo
                <select value={selectedCustom.group ?? 'fixed'} onchange={(e) => setCustomGroupValue(selectedCustom.id, e.currentTarget.value)}>
                  <option value="fixed">Fijo</option>
                  <option value="foot">Pie</option>
                  <option value="toe">Puntera</option>
                </select>
              </label>
            </div>

            <div class="subhead">Posición <em>mm</em></div>
            <div class="vec">
              {#each [0, 1, 2] as i}
                <NumField label={['X', 'Y', 'Z'][i]} value={selectedCustom.transform.position[i]} onchange={(v) => setVec(selectedCustom.id, 'position', i, v)} />
              {/each}
            </div>
            <div class="subhead">Rotación <em>°</em></div>
            <div class="vec">
              {#each [0, 1, 2] as i}
                <NumField label={['X', 'Y', 'Z'][i]} value={selectedCustom.transform.rotation[i]} onchange={(v) => setVec(selectedCustom.id, 'rotation', i, v)} />
              {/each}
            </div>
            <div class="subhead">Escala</div>
            <div class="vec">
              {#each [0, 1, 2] as i}
                <NumField label={['X', 'Y', 'Z'][i]} value={selectedCustom.transform.scale[i]} step={0.1} onchange={(v) => setVec(selectedCustom.id, 'scale', i, v)} />
              {/each}
            </div>
            <div class="row-actions">
              <button class="ghost small" onclick={() => setCustomVisible(selectedCustom.id, !selectedCustom.visible)}>
                <Icon name={selectedCustom.visible ? 'eye' : 'eye-off'} size={13} />
                {selectedCustom.visible ? 'Ocultar' : 'Mostrar'}
              </button>
              <button class="danger small" onclick={() => deleteCustom(selectedCustom.id)}>
                <Icon name="trash" size={13} /> Eliminar
              </button>
            </div>
          </div>
        {:else}
          <div class="section">
            <div class="panel-head"><span class="panel-title">Inspector</span><span class="kind">sin selección</span></div>
            <p class="empty-lede">Elige una pieza para ver su masa, centro de masa y envolvente.</p>
            <p class="muted">Arrastra para orbitar, rueda para acercar y usa los controles de abajo para mover tobillo y puntera.</p>
            <ol class="steps">
              <li>Selecciona una pieza.</li>
              <li>Ajusta la pose o importa un STL.</li>
              <li>Guarda el proyecto para compartirlo.</li>
            </ol>
            <div class="data">
              <span>Piezas</span><b>{model?.parts.length ?? 0}</b>
              <span>Agregadas</span><b>{customParts.length}</b>
              <span>Masa módulo</span><b>{totalMass.toFixed(1)} g</b>
              <span>Servos</span><b>{model?.servos ?? 0}</b>
            </div>
          </div>
        {/if}
      {:else if mode === 'engineering'}
        <div class="section">
          <div class="panel-head"><span class="panel-title">Ingeniería</span><span class="kind">{modelId}</span></div>
          <div class="data">
            <span>Masa módulo</span><b>{totalMass.toFixed(1)} g</b>
            <span>Total CAD</span><b>{(model?.mass_total_g ?? 0).toFixed(1)} g</b>
            <span>CoM X</span><b>{(model?.com_mm[0] ?? 0).toFixed(1)} mm</b>
            <span>τ tobillo (FS 2.5)</span><b>{(model?.tau_own_nm ?? 0).toFixed(3)} N·m</b>
            <span>MG996R</span><b>≈ 1.08 N·m</b>
            <span>Margen</span><b>{(1.08 / (model?.tau_own_nm || 1)).toFixed(1)}×</b>
          </div>
          <p class="note">CoM y τ son estimaciones con la masa del CAD. El cuerpo de 2 kg pide ≈2.45 N·m y no lo aguanta un servo directo.</p>
        </div>
        <div class="section">
          <div class="panel-head"><span class="panel-title">Piezas</span><span class="kind">masa</span></div>
          <table>
            <tbody>
              {#each model?.parts ?? [] as part}
                <tr onclick={() => { selected = part.name; mode = 'assemble'; }}>
                  <td>{part.label}</td>
                  <td class="num">{part.mass_g.toFixed(1)} g</td>
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
      {:else if mode === 'electrical'}
        <div class="section">
          <div class="panel-head"><span class="panel-title">Eléctrica</span><span class="kind">D11 / D10</span></div>
          <table>
            <tbody>
              <tr><th>Tobillo</th><td class="num">{(model?.servos ?? 0) > 0 ? 'D11' : '—'}</td><td>{(model?.servos ?? 0) > 0 ? 'MG996R' : '—'}</td></tr>
              <tr><th>Puntera</th><td class="num">{model?.servos === 2 ? 'D10' : '—'}</td><td>{model?.servos === 2 ? 'MG90S' : model?.servos === 1 ? 'pasiva' : '—'}</td></tr>
              <tr><th>Servos +</th><td class="num">5–6 V</td><td>fuente externa</td></tr>
              <tr><th>GND</th><td class="num">común</td><td>fuente + UNO + servos</td></tr>
            </tbody>
          </table>
          <p class="note">No alimentes los servos desde el 5 V del Arduino. Fusible de 2 A, paro accesible y masa común.</p>
        </div>
        <div class="section schematic">
          <svg viewBox="0 0 320 210" role="img" aria-label="Esquema eléctrico del módulo">
            <rect x="12" y="20" width="86" height="150" rx="2" />
            <text x="55" y="42" text-anchor="middle">Arduino</text>
            <text x="55" y="56" text-anchor="middle">UNO</text>
            <text x="88" y="86" text-anchor="end">D11</text>
            <text x="88" y="120" text-anchor="end">D10</text>
            <text x="88" y="154" text-anchor="end">GND</text>
            <rect x="210" y="30" width="92" height="54" rx="2" />
            <text x="256" y="52" text-anchor="middle">Servo tobillo</text>
            <text x="256" y="68" text-anchor="middle">MG996R</text>
            <rect x="210" y="110" width="92" height="54" rx="2" />
            <text x="256" y="132" text-anchor="middle">Servo puntera</text>
            <text x="256" y="148" text-anchor="middle">{model?.servos === 2 ? 'MG90S' : model?.servos === 1 ? 'pasiva' : '—'}</text>
            <path class="sig" d="M 98 82 H 170 V 45 H 210" />
            <path class="sig2" d="M 98 116 H 180 V 125 H 210" />
            <path class="gnd" d="M 98 150 H 190 V 185 H 310" />
            <text class="note" x="12" y="200">Fuente 5–6 V + fusible 2 A + paro (no dibujados)</text>
          </svg>
          <p class="note">Esquema de referencia; el cableado real se documenta en <code>twin/electronics/</code>.</p>
        </div>
      {:else if mode === 'print'}
        <div class="section">
          <div class="panel-head"><span class="panel-title">Imprimir</span><span class="kind">STL</span></div>
          <div class="data">
            <span>Impresora</span><b>{payload?.printer.name ?? 'Anet ET4'}</b>
            <span>Laminador</span><b>{payload?.printer.slicer ?? 'Cura'}</b>
            <span>Capa</span><b>{payload?.printer.layer_mm ?? 0.2} mm</b>
            <span>Paredes</span><b>{payload?.printer.walls ?? 3}</b>
            <span>Relleno</span><b>{payload?.printer.infill_pct ?? 25} %</b>
            <span>Material</span><b>{payload?.printer.material ?? 'PETG'}</b>
          </div>
          <div class="stack">
            <button class="primary" onclick={() => exportStl('assembly')}><Icon name="save" size={13} /> Exportar ensamble STL</button>
            <button class="ghost" onclick={() => exportStl('selected')} disabled={!selected}><Icon name="save" size={13} /> Exportar selección STL</button>
          </div>
          <p class="note">La plataforma exporta STL en mm; el G-code se genera en Cura con el perfil del laboratorio. Imprime primero las articulaciones como probeta.</p>
        </div>
      {:else}
        <div class="section">
          <div class="panel-head"><span class="panel-title">Presentar</span><span class="kind">{modelId}</span></div>
          <div class="stack">
            <button class="primary" onclick={screenshot}><Icon name="save" size={13} /> Captura PNG</button>
            <button class="ghost" class:active={cut} disabled={!hasCutaway} onclick={() => (cut = !cut)}><Icon name="cut" size={13} /> Corte del tobillo (P3)</button>
            <button class="ghost" onclick={() => (explode = explode > 0.5 ? 0 : 1)}><Icon name="cube" size={13} /> Despiece</button>
            <button class="ghost" onclick={() => { pose = { ankle: 0, toe: 0 }; explode = 0; cut = false; }}><Icon name="reset" size={13} /> Reset de pose</button>
          </div>
          <p class="note">
            {#if hasCutaway}
              Activa el corte y gira el modelo para mostrar los dos rodamientos 688ZZ dentro del tubo.
            {:else}
              El corte solo aplica al esqueleto P3, que tiene barril y rodamientos.
            {/if}
          </p>
          <div class="data">
            <span>Modelo</span><b>{modelId}</b>
            <span>Piezas</span><b>{model?.parts.length ?? 0}</b>
            <span>Masa</span><b>{totalMass.toFixed(1)} g</b>
          </div>
        </div>
      {/if}

      <div class="section project-section">
        <div class="panel-head"><span class="panel-title">Proyecto</span><span class="kind">.hl1proj</span></div>
        <label class="field">Autor <input bind:value={author} placeholder="tu nombre" /></label>
        <label class="field">Notas <textarea bind:value={notes} rows="2"></textarea></label>
      </div>
    </aside>
  </main>

  <footer class="statusbar">
    <span class="status-left">mm</span>
    <span class="status-left">Z arriba</span>
    <span class="status-left">2 DoF</span>
    <span class="status-message">{statusMsg || (selectedBuiltin?.label ?? selectedCustom?.name ?? 'Sin selección')}</span>
    <span class="status-right">{totalMass.toFixed(1)} g</span>
    <span class="status-right">{servoLabel}</span>
    <button class="help" onclick={() => (shortcutsOpen = true)} title="Atajos de teclado (?)"><Icon name="help" size={13} /> Atajos</button>
  </footer>
</div>

{#if shortcutsOpen}
  <!-- svelte-ignore a11y_click_events_have_key_events a11y_no_static_element_interactions -->
  <div class="modal-backdrop" role="presentation" onclick={() => (shortcutsOpen = false)}>
    <div class="modal" role="dialog" tabindex="-1" aria-modal="true" aria-labelledby="shortcuts-title" onclick={(e) => e.stopPropagation()}>
      <div class="modal-head">
        <h2 id="shortcuts-title">Atajos</h2>
        <button class="icon-btn" onclick={() => (shortcutsOpen = false)} aria-label="Cerrar atajos"><Icon name="close" size={14} /></button>
      </div>
      <table class="shortcuts">
        <tbody>
          <tr><td><kbd>1</kbd> <kbd>2</kbd> <kbd>3</kbd></td><td>Cambiar de esqueleto</td></tr>
          <tr><td><kbd>C</kbd></td><td>Corte del tobillo</td></tr>
          <tr><td><kbd>A</kbd></td><td>Animar la pose</td></tr>
          <tr><td><kbd>F</kbd></td><td>Encuadrar el modelo</td></tr>
          <tr><td><kbd>Esc</kbd></td><td>Deseleccionar o cerrar</td></tr>
          <tr><td><kbd>Supr</kbd></td><td>Eliminar pieza agregada</td></tr>
          <tr><td><kbd>Ctrl</kbd> <kbd>S</kbd></td><td>Guardar proyecto</td></tr>
          <tr><td><kbd>Ctrl</kbd> <kbd>O</kbd></td><td>Abrir proyecto</td></tr>
          <tr><td><kbd>?</kbd></td><td>Mostrar esta ayuda</td></tr>
        </tbody>
      </table>
    </div>
  </div>
{/if}

<style>
  :global(:root) {
    --paper: #eceef0;
    --surface: #f5f6f7;
    --panel: #ffffff;
    --ink: #1b1f23;
    --ink-2: #4a525a;
    --muted: #747c85;
    --rule: #d3d8dc;
    --rule-strong: #b6bdc4;
    --accent: #e8590c;
    --accent-2: #c94a06;
    --accent-soft: #fbe9df;
    --ok: #2b8a3e;
    --bad: #c92a2a;
    --viewport: #171a1e;
    --sans: 'IBM Plex Sans', system-ui, -apple-system, 'Segoe UI', sans-serif;
    --mono: 'IBM Plex Mono', ui-monospace, SFMono-Regular, Menlo, monospace;
  }
  :global(html), :global(body), :global(#app) {
    height: 100%;
    margin: 0;
  }
  :global(body) {
    background: var(--paper);
    color: var(--ink);
    font-family: var(--sans);
    font-size: 13px;
    line-height: 1.4;
    -webkit-font-smoothing: antialiased;
    overflow: hidden;
  }
  .app {
    height: 100vh;
    display: flex;
    flex-direction: column;
    min-height: 0;
  }
  button, input, textarea {
    font: inherit;
    color: inherit;
  }
  button {
    background: transparent;
    border: 1px solid var(--rule-strong);
    border-radius: 2px;
    height: 26px;
    padding: 0 8px;
    display: inline-flex;
    align-items: center;
    gap: 5px;
    cursor: pointer;
    white-space: nowrap;
  }
  button:hover { background: #eef0f2; border-color: #9aa2aa; }
  button:focus-visible, input:focus-visible, textarea:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 1px;
  }
  button:disabled { color: #a6adb4; cursor: not-allowed; background: transparent; }
  button.primary {
    background: var(--accent);
    border-color: var(--accent);
    color: #fff;
    font-weight: 500;
  }
  button.primary:hover { background: var(--accent-2); border-color: var(--accent-2); }
  button.ghost { background: transparent; }
  button.ghost.active, button.active.ghost { border-color: var(--accent); color: var(--accent-2); background: var(--accent-soft); }
  button.small { height: 24px; font-size: 11.5px; }
  .icon-btn { width: 26px; padding: 0; justify-content: center; border-color: transparent; }
  .icon-btn:hover { border-color: var(--rule-strong); }

  header.topbar {
    height: 52px;
    flex: 0 0 52px;
    display: flex;
    align-items: center;
    gap: 18px;
    padding: 0 12px;
    background: var(--panel);
    border-bottom: 1px solid var(--rule-strong);
  }
  .brand { display: flex; align-items: center; gap: 9px; min-width: 190px; }
  .monogram {
    font: 600 12px var(--mono);
    letter-spacing: .04em;
    border: 1px solid var(--ink);
    border-radius: 2px;
    padding: 4px 5px;
    line-height: 1;
  }
  .brand-copy strong { display: block; font-size: 13px; font-weight: 600; line-height: 1.1; }
  .brand-copy small { display: block; font-size: 10.5px; color: var(--muted); }
  .project-field {
    display: flex;
    align-items: center;
    gap: 8px;
    flex: 1;
    min-width: 120px;
    max-width: 430px;
  }
  .project-field label { font-size: 10.5px; color: var(--muted); }
  .project-field input {
    flex: 1;
    min-width: 0;
    border: 0;
    border-bottom: 1px solid var(--rule);
    background: transparent;
    font-size: 13px;
    font-weight: 500;
    padding: 4px 1px;
    border-radius: 0;
  }
  .project-field input:hover { border-bottom-color: var(--rule-strong); }
  .project-field input:focus { outline: none; border-bottom-color: var(--accent); }
  .file-actions { display: flex; gap: 5px; margin-left: auto; }

  .modebar {
    height: 36px;
    flex: 0 0 36px;
    display: flex;
    align-items: stretch;
    padding: 0 12px;
    background: var(--surface);
    border-bottom: 1px solid var(--rule);
  }
  .modes { display: flex; align-items: stretch; gap: 2px; }
  .modes button {
    border: 0;
    border-radius: 0;
    height: 100%;
    padding: 0 11px;
    color: var(--ink-2);
    background: transparent;
    border-bottom: 2px solid transparent;
  }
  .modes button:hover { background: #eceff1; }
  .modes button.active { color: var(--accent-2); border-bottom-color: var(--accent); font-weight: 500; }
  .model-switch {
    margin-left: auto;
    display: flex;
    align-items: center;
    gap: 2px;
    font-size: 10.5px;
    color: var(--muted);
  }
  .model-switch > span { margin-right: 6px; }
  .model-switch button {
    border: 1px solid var(--rule);
    border-radius: 2px;
    height: 24px;
    padding: 0 9px;
    font-family: var(--mono);
    font-size: 11px;
    color: var(--ink-2);
  }
  .model-switch button.active {
    border-color: var(--accent);
    background: var(--accent-soft);
    color: var(--accent-2);
    font-weight: 500;
  }

  .workspace {
    flex: 1;
    min-height: 0;
    display: grid;
    grid-template-columns: 264px minmax(0, 1fr) 328px;
  }
  .panel {
    background: var(--panel);
    min-height: 0;
    overflow: auto;
    display: flex;
    flex-direction: column;
  }
  .parts-panel { border-right: 1px solid var(--rule-strong); overflow: hidden; }
  .inspector { border-left: 1px solid var(--rule-strong); }
  .panel-head {
    display: flex;
    align-items: center;
    gap: 7px;
    height: 34px;
    flex: 0 0 34px;
    padding: 0 10px;
    border-bottom: 1px solid var(--rule);
  }
  .panel-title { font-size: 11.5px; font-weight: 600; }
  .count, .kind {
    font: 10.5px var(--mono);
    color: var(--muted);
    margin-left: auto;
  }
  .kind {
    border: 1px solid var(--rule);
    border-radius: 2px;
    padding: 1px 5px;
    text-transform: none;
  }
  .search {
    width: 84px;
    height: 24px;
    border: 1px solid var(--rule);
    border-radius: 2px;
    padding: 0 6px;
    font-size: 11px;
    background: var(--surface);
  }
  .search:focus { background: #fff; border-color: var(--accent); outline: none; }
  .model-caption {
    padding: 8px 10px;
    border-bottom: 1px solid var(--rule);
    display: grid;
    gap: 2px;
  }
  .model-caption strong { font-size: 12px; font-weight: 600; line-height: 1.3; }
  .model-caption span {
    font-size: 10.5px;
    color: var(--muted);
    line-height: 1.4;
    display: -webkit-box;
    line-clamp: 2;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }
  .tree { flex: 1; min-height: 0; overflow: auto; padding: 4px 0 8px; }
  .group { padding-top: 4px; }
  .group-head {
    display: flex;
    justify-content: space-between;
    align-items: center;
    padding: 5px 10px 3px;
    font-size: 10.5px;
    color: var(--muted);
    border-bottom: 1px solid var(--rule);
  }
  .part-row {
    display: flex;
    align-items: center;
    border-left: 2px solid transparent;
    padding-right: 4px;
  }
  .part-row:hover { background: #f0f2f4; }
  .part-row.active { background: var(--accent-soft); border-left-color: var(--accent); }
  .part-main {
    flex: 1;
    min-width: 0;
    height: 26px;
    border: 0;
    border-radius: 0;
    background: transparent;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 0 6px 0 10px;
    text-align: left;
  }
  .part-main:hover { background: transparent; }
  .part-label {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 12px;
  }
  .part-mass { font: 10.5px var(--mono); color: var(--muted); }
  .eye {
    width: 24px;
    height: 24px;
    border: 0;
    border-radius: 2px;
    padding: 0;
    justify-content: center;
    color: var(--muted);
  }
  .eye:hover { color: var(--ink); background: #e6e9ec; border: 0; }
  .empty-line { padding: 10px; font-size: 11.5px; color: var(--muted); }
  .library-block { flex: 0 0 auto; border-top: 1px solid var(--rule-strong); padding-bottom: 8px; }
  .library { display: grid; grid-template-columns: 1fr 1fr; gap: 2px; padding: 6px 8px 0; }
  .library button {
    justify-content: flex-start;
    border-color: transparent;
    font-size: 11px;
    height: 25px;
    padding: 0 5px;
    color: var(--ink-2);
  }
  .library button:hover { border-color: var(--rule); background: var(--surface); }
  .library .import-line { grid-column: 1 / -1; border-color: var(--rule); color: var(--accent-2); }

  .stage { display: flex; flex-direction: column; min-width: 0; min-height: 0; background: var(--viewport); }
  .stage-view { position: relative; flex: 1; min-height: 0; }
  .stage-empty { display: grid; place-items: center; height: 100%; color: #a7adb5; font-size: 12px; }
  .view-tools, .stage-tools {
    position: absolute;
    top: 10px;
    display: flex;
    gap: 2px;
    z-index: 2;
  }
  .view-tools { left: 10px; }
  .stage-tools { right: 10px; }
  .view-tools button, .stage-tools button {
    height: 24px;
    border: 1px solid #3a4148;
    border-radius: 2px;
    background: rgba(14, 17, 20, .82);
    color: #c7cdd3;
    font-size: 10.5px;
    padding: 0 7px;
  }
  .view-tools button:hover, .stage-tools button:hover { background: #24292f; border-color: #5a636c; }
  .stage-tools button.active { border-color: var(--accent); color: #ffb08a; }
  .axis {
    position: absolute;
    left: 10px;
    bottom: 10px;
    width: 56px;
    height: 56px;
    z-index: 2;
    opacity: .8;
  }
  .axis svg { width: 100%; height: 100%; }
  .axis text { fill: #b6bdc4; font: 9px var(--mono); }
  .stage-meta {
    position: absolute;
    right: 10px;
    bottom: 10px;
    z-index: 2;
    display: flex;
    gap: 8px;
    border: 1px solid #3a4148;
    background: rgba(14, 17, 20, .72);
    padding: 3px 6px;
    font: 9.5px var(--mono);
    color: #9aa2aa;
  }
  .sliders {
    flex: 0 0 44px;
    display: grid;
    grid-template-columns: 1fr 1fr 1fr;
    gap: 16px;
    align-items: center;
    padding: 0 12px;
    background: var(--surface);
    border-top: 1px solid var(--rule-strong);
  }
  .sliders label {
    display: grid;
    grid-template-columns: auto 1fr 34px;
    gap: 7px;
    align-items: center;
    font-size: 10.5px;
    color: var(--muted);
  }
  .sliders input { width: 100%; accent-color: var(--accent); }
  .sliders input:disabled { opacity: .45; }
  .sliders b { font: 10.5px var(--mono); color: var(--ink); text-align: right; }

  .section { padding: 10px 12px; border-bottom: 1px solid var(--rule); }
  .section:last-child { border-bottom: 0; }
  .section h2 { font-size: 14px; font-weight: 600; margin: 8px 0 2px; line-height: 1.25; }
  .empty-lede { font-size: 12.5px; color: var(--ink-2); margin: 9px 0 4px; }
  .muted { color: var(--muted); font-size: 11.5px; margin: 0; line-height: 1.45; }
  .note {
    color: var(--muted);
    font-size: 10.5px;
    line-height: 1.45;
    margin: 9px 0 0;
    padding-left: 8px;
    border-left: 2px solid var(--rule);
  }
  .note code { font: 10px var(--mono); color: var(--ink-2); }
  .data { display: grid; grid-template-columns: 1fr auto; gap: 5px 10px; margin: 9px 0; font-size: 11.5px; }
  .data span { color: var(--muted); }
  .data b { font: 11.5px var(--mono); font-weight: 500; text-align: right; }
  .row-actions { display: flex; gap: 5px; margin-top: 8px; }
  .danger { border-color: #d9a3a3; color: var(--bad); }
  .danger:hover { background: #fbeaea; border-color: var(--bad); }
  .stack { display: grid; gap: 5px; margin-top: 9px; }
  .name-input {
    width: 100%;
    border: 1px solid var(--rule);
    border-radius: 2px;
    padding: 5px 6px;
    font-size: 13px;
    font-weight: 500;
    margin-top: 8px;
  }
  .field-row { display: flex; gap: 10px; align-items: end; margin-top: 8px; }
  .field-row label {
    display: flex;
    align-items: center;
    gap: 4px;
    font-size: 10.5px;
    color: var(--muted);
    white-space: nowrap;
  }
  .field-row input[type="number"] {
    width: 66px;
    height: 24px;
    border: 1px solid var(--rule);
    border-radius: 2px;
    padding: 0 5px;
    font: 11px var(--mono);
  }
  .field-row input[type="color"] {
    width: 34px;
    height: 24px;
    border: 1px solid var(--rule);
    border-radius: 2px;
    background: none;
    padding: 1px;
  }
  .field-row select {
    height: 24px;
    border: 1px solid var(--rule);
    border-radius: 2px;
    background: #fff;
    padding: 0 4px;
    font-size: 11px;
  }
  .subhead {
    display: flex;
    justify-content: space-between;
    font-size: 10.5px;
    color: var(--muted);
    margin: 10px 0 3px;
    border-bottom: 1px solid var(--rule);
    padding-bottom: 2px;
  }
  .subhead em { font-style: normal; font-family: var(--mono); }
  .vec { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 4px; }
  .steps { margin: 8px 0; padding-left: 18px; font-size: 11.5px; color: var(--ink-2); line-height: 1.6; }
  .field { display: grid; gap: 3px; font-size: 10.5px; color: var(--muted); margin-top: 7px; }
  .field input, .field textarea {
    width: 100%;
    border: 1px solid var(--rule);
    border-radius: 2px;
    padding: 5px 6px;
    font-size: 12px;
    background: #fff;
  }
  .field textarea { resize: vertical; }
  table { width: 100%; border-collapse: collapse; font-size: 11px; }
  th, td { text-align: left; padding: 4px 3px; border-bottom: 1px solid var(--rule); }
  th { color: var(--muted); font-weight: 400; }
  td.num { text-align: right; font-family: var(--mono); white-space: nowrap; }
  tbody tr:hover { background: var(--surface); cursor: pointer; }
  .schematic svg { width: 100%; height: auto; }
  .schematic rect { fill: #fff; stroke: var(--rule-strong); stroke-width: 1.2; }
  .schematic text { fill: var(--ink-2); font: 10px var(--mono); }
  .schematic .sig { fill: none; stroke: var(--accent); stroke-width: 2; }
  .schematic .sig2 { fill: none; stroke: var(--ok); stroke-width: 2; }
  .schematic .gnd { fill: none; stroke: var(--muted); stroke-width: 2; }
  .schematic .note { fill: var(--muted); font-size: 8.5px; }

  .statusbar {
    flex: 0 0 26px;
    display: flex;
    align-items: center;
    gap: 14px;
    padding: 0 10px;
    background: var(--surface);
    border-top: 1px solid var(--rule-strong);
    font: 10px var(--mono);
    color: var(--muted);
  }
  .status-message { color: var(--accent-2); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .status-right { margin-left: auto; }
  .help { border: 0; height: 20px; font-size: 10px; color: var(--muted); padding: 0 4px; }
  .help:hover { color: var(--ink); background: #e6e9ec; border: 0; }

  .modal-backdrop {
    position: fixed;
    inset: 0;
    background: rgba(27, 31, 35, .45);
    display: grid;
    place-items: center;
    z-index: 100;
  }
  .modal {
    width: 380px;
    max-width: calc(100vw - 32px);
    background: var(--panel);
    border: 1px solid var(--rule-strong);
    border-radius: 2px;
    box-shadow: 0 18px 48px rgba(0, 0, 0, .18);
  }
  .modal-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 8px 10px;
    border-bottom: 1px solid var(--rule);
  }
  .modal-head h2 { font-size: 13px; margin: 0; font-weight: 600; }
  .shortcuts td { padding: 6px 10px; border-bottom: 1px solid var(--rule); font-size: 11.5px; }
  .shortcuts td:first-child { width: 132px; white-space: nowrap; }
  kbd {
    font: 10px var(--mono);
    border: 1px solid var(--rule-strong);
    border-bottom-width: 2px;
    border-radius: 2px;
    padding: 1px 4px;
    background: var(--surface);
    color: var(--ink-2);
  }

  @media (max-width: 1120px) {
    .workspace { grid-template-columns: 232px minmax(0, 1fr) 292px; }
    .brand-copy small { display: none; }
  }
  @media (max-width: 900px) {
    :global(body) { overflow: auto; }
    .app { height: auto; min-height: 100vh; }
    .workspace { grid-template-columns: 1fr; }
    .parts-panel, .inspector { border: 0; border-top: 1px solid var(--rule-strong); max-height: 46vh; }
    .stage-view { min-height: 58vh; }
    .project-field { display: none; }
  }
  @media (prefers-reduced-motion: reduce) {
    * { transition: none !important; animation: none !important; }
  }
</style>
