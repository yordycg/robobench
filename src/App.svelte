<script lang="ts">
  import { onMount } from 'svelte';
  import Viewport from './lib/Viewport.svelte';
  import NumField from './lib/NumField.svelte';
  import type {
    CustomPart,
    Mode,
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

  let payload = $state<ModelsPayload | null>(null);
  let modelId = $state('P1');
  let model = $derived(payload ? payload.models[modelId] : null);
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
  let toast = $state('');
  let viewport = $state<Viewport>();
  let projectInput: HTMLInputElement;
  let stlInput: HTMLInputElement;
  let raf = 0;
  let animT = 0;

  const groupLabels: Record<PartGroup, string> = {
    foot: 'Pie',
    toe: 'Puntera',
    fixed: 'Fijo / banco',
  };

  const primitiveConfig: Record<
    PrimitiveType,
    { name: string; color: Vec3; mass: number; note: string }
  > = {
    servo_mg996: { name: 'Servo MG996R', color: [168, 85, 247], mass: 55, note: '5–6 V · 11 kg·cm' },
    servo_mg90: { name: 'Servo MG90S', color: [192, 132, 252], mass: 13, note: 'micro servo' },
    arduino_uno: { name: 'Arduino UNO', color: [20, 184, 166], mass: 25, note: 'placa de control' },
    pvc_pipe: { name: 'Tubo PVC 1/2"', color: [148, 163, 184], mass: 30, note: 'Ø20 mm · 40 mm' },
    pvc_tee: { name: 'T PVC 1/2"', color: [148, 163, 184], mass: 20, note: 'fitting' },
  };

  let selectedBuiltin = $derived(model?.parts.find((p) => p.name === selected) ?? null);
  let selectedCustom = $derived(customParts.find((p) => p.id === selected) ?? null);
  let customMass = $derived(customParts.reduce((sum, p) => sum + p.mass_g, 0));
  let totalMass = $derived((model?.mass_g ?? 0) + customMass);

  onMount(async () => {
    try {
      const res = await fetch(`${import.meta.env.BASE_URL}models/models.json`);
      if (!res.ok) throw new Error(`models.json: ${res.status}`);
      payload = (await res.json()) as ModelsPayload;
      resetForModel('P1', false);
    } catch (err) {
      toast = err instanceof Error ? err.message : 'No se pudo cargar models.json';
    }
  });

  function showToast(message: string) {
    toast = message;
    setTimeout(() => {
      if (toast === message) toast = '';
    }, 2600);
  }

  function resetForModel(id: string, announce = true) {
    modelId = id;
    pose = { ankle: 0, toe: 0 };
    explode = 0;
    cut = false;
    selected = null;
    visibility = {};
    const next = payload?.models[id];
    if (next) {
      for (const part of next.parts) visibility[part.name] = true;
    }
    if (announce) showToast(`Modelo ${id} cargado`);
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
    showToast(`${cfg.name} agregado`);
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
    showToast(`STL importado: ${part.name}`);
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

  function setVec(id: string, key: 'position' | 'rotation' | 'scale', index: number, value: number) {
    customParts = customParts.map((p) => {
      if (p.id !== id) return p;
      const vec = [...p.transform[key]] as Vec3;
      vec[index] = value;
      return { ...p, transform: { ...p.transform, [key]: vec } };
    });
  }

  function hexToRgb(hex: string): Vec3 {
    const clean = hex.replace('#', '');
    const num = parseInt(clean, 16);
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
    showToast('Pieza eliminada');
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
    showToast('Proyecto guardado');
  }

  async function loadProject(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    try {
      const project = parseProject(await file.text());
      if (!payload?.models[project.model]) throw new Error(`Modelo ${project.model} no disponible`);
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
      showToast('Proyecto cargado');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Proyecto inválido');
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
    showToast('Proyecto nuevo');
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
      showToast(`STL exportado: ${name}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'No se pudo exportar');
    }
  }

  function screenshot() {
    if (!viewport) return;
    const url = viewport.screenshot();
    const a = document.createElement('a');
    a.href = url;
    a.download = `${modelId}_captura.png`;
    a.click();
    showToast('Captura descargada');
  }
</script>

<div class="app">
  <header>
    <div class="brand">
      <span class="logo">HL1</span>
      <div>
        <strong>Plataforma de ensamble</strong>
        <small>Módulo F · esqueleto PVC</small>
      </div>
    </div>
    <input class="project-name" bind:value={projectName} aria-label="Nombre del proyecto" />
    <div class="actions">
      <button onclick={newProject}>Nuevo</button>
      <button onclick={saveProject}>Guardar</button>
      <button onclick={() => projectInput.click()}>Cargar</button>
      <button onclick={() => stlInput.click()}>Importar STL</button>
      <input
        bind:this={projectInput}
        type="file"
        accept=".hl1proj,.json,application/json"
        hidden
        onchange={loadProject}
      />
      <input
        bind:this={stlInput}
        type="file"
        accept=".stl,model/stl,application/sla"
        hidden
        onchange={importStl}
      />
    </div>
  </header>

  <nav class="modes" aria-label="Modos de trabajo">
    {#each [
      ['assemble', 'Ensamblar'],
      ['engineering', 'Ingeniería'],
      ['electrical', 'Eléctrica'],
      ['print', 'Imprimir'],
      ['present', 'Presentar'],
    ] as [id, label]}
      <button class:active={mode === id} onclick={() => setMode(id)}>{label}</button>
    {/each}
    <span class="spacer"></span>
    <span class="model-tag">{modelId}</span>
  </nav>

  <main class="main">
    <aside class="left">
      <section class="card">
        <div class="card-title">Modelo</div>
        <div class="model-tabs">
          {#each ['P1', 'P2', 'P3'] as id}
            <button class:active={modelId === id} onclick={() => resetForModel(id)}>{id}</button>
          {/each}
        </div>
        {#if model}
          <h2>{model.title}</h2>
          <p class="muted">{model.sub}</p>
        {/if}
      </section>

      {#if model}
        <section class="card tree">
          <div class="card-title">Piezas · {model.parts.length}</div>
          {#each ['foot', 'toe', 'fixed'] as group}
            <div class="group">
              <div class="group-title">{groupLabel(group)}</div>
              {#each model.parts.filter((p) => p.group === group) as part}
                <div
                  class="row"
                  class:active={selected === part.name}
                  onclick={() => (selected = part.name)}
                  onkeydown={(e) => e.key === 'Enter' && (selected = part.name)}
                  role="button"
                  tabindex="0"
                >
                  <input
                    type="checkbox"
                    checked={visibility[part.name] !== false}
                    onclick={(e) => e.stopPropagation()}
                    onchange={() => toggleVisibility(part.name)}
                    aria-label={`Ver ${part.label}`}
                  />
                  <span class="name">{part.label}</span>
                  <span class="mass">{part.mass_g.toFixed(1)} g</span>
                </div>
              {/each}
            </div>
          {/each}
          {#if customParts.length}
            <div class="group">
              <div class="group-title">Agregadas</div>
              {#each customParts as part}
                <div
                  class="row"
                  class:active={selected === part.id}
                  onclick={() => (selected = part.id)}
                  onkeydown={(e) => e.key === 'Enter' && (selected = part.id)}
                  role="button"
                  tabindex="0"
                >
                  <input
                    type="checkbox"
                    checked={part.visible}
                    onclick={(e) => e.stopPropagation()}
                    onchange={() => setCustomVisible(part.id, !part.visible)}
                    aria-label={`Ver ${part.name}`}
                  />
                  <span class="name">{part.name}</span>
                  <span class="mass">{part.mass_g.toFixed(0)} g</span>
                </div>
              {/each}
            </div>
          {/if}
        </section>

        <section class="card">
          <div class="card-title">Biblioteca</div>
          <div class="library">
            <button onclick={() => addPrimitive('servo_mg996')}>Servo MG996R</button>
            <button onclick={() => addPrimitive('servo_mg90')}>Servo MG90S</button>
            <button onclick={() => addPrimitive('arduino_uno')}>Arduino UNO</button>
            <button onclick={() => addPrimitive('pvc_pipe')}>Tubo PVC</button>
            <button onclick={() => addPrimitive('pvc_tee')}>T PVC</button>
            <button class="import" onclick={() => stlInput.click()}>Importar STL…</button>
          </div>
          <p class="muted tiny">Los componentes son envolventes para ensamblar; la geometría final vive en el CAD.</p>
        </section>
      {/if}
    </aside>

    <section class="center">
      <div class="toolbar">
        <div class="btns">
          <button onclick={() => viewport?.setView('iso')}>Iso</button>
          <button onclick={() => viewport?.setView('side')}>Lateral</button>
          <button onclick={() => viewport?.setView('front')}>Frontal</button>
          <button onclick={() => viewport?.setView('top')}>Superior</button>
        </div>
        <div class="btns">
          <button class:active={cut} onclick={() => (cut = !cut)}>Corte</button>
          <button class:active={animating} onclick={toggleAnim}>{animating ? 'Detener' : 'Animar'}</button>
          <button
            onclick={() => {
              pose = { ankle: 0, toe: 0 };
              explode = 0;
              cut = false;
            }}>Reset</button
          >
        </div>
      </div>

      <div class="canvas-wrap">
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
          <div class="empty">Cargando plataforma…</div>
        {/if}
      </div>

      <div class="timeline">
        <label>
          <span>Tobillo θ1</span>
          <input
            type="range"
            min="-20"
            max="30"
            step="1"
            value={pose.ankle}
            oninput={(e) => setPose('ankle', +e.currentTarget.value)}
          />
          <b>{pose.ankle}°</b>
        </label>
        <label>
          <span>Puntera θ2</span>
          <input
            type="range"
            min="0"
            max="45"
            step="1"
            value={pose.toe}
            oninput={(e) => setPose('toe', +e.currentTarget.value)}
          />
          <b>{pose.toe}°</b>
        </label>
        <label>
          <span>Despiece</span>
          <input
            type="range"
            min="0"
            max="100"
            step="1"
            value={Math.round(explode * 100)}
            oninput={(e) => (explode = +e.currentTarget.value / 100)}
          />
          <b>{Math.round(explode * 100)}%</b>
        </label>
        <span class="status">
          {selectedBuiltin?.label ?? selectedCustom?.name ?? 'Sin selección'} ·
          {totalMass.toFixed(1)} g
        </span>
      </div>
    </section>

    <aside class="right">
      {#if mode === 'assemble'}
        {#if selectedBuiltin}
          <section class="card">
            <div class="card-title">Inspector</div>
            <h2>{selectedBuiltin.label}</h2>
            <p class="muted tiny">Pieza del CAD · grupo {groupLabels[selectedBuiltin.group]}</p>
            <div class="kv">
              <span>Masa</span><b>{selectedBuiltin.mass_g.toFixed(1)} g</b>
              <span>CoM</span><b>{selectedBuiltin.com_mm.map((n) => n.toFixed(1)).join(' / ')} mm</b>
              <span>BBox</span><b>{selectedBuiltin.bbox[1].map((n) => n.toFixed(0)).join(' × ')} mm</b>
            </div>
            <label class="check">
              <input
                type="checkbox"
                checked={visibility[selectedBuiltin.name] !== false}
                onchange={() => toggleVisibility(selectedBuiltin.name)}
              />
              visible
            </label>
            <p class="muted tiny">
              La geometría se edita en <code>skeleton_cad.py</code> y se regenera; aquí solo se ensambla y se mide.
            </p>
          </section>
        {:else if selectedCustom}
          <section class="card">
            <div class="card-title">Inspector</div>
            <input
              class="name-input"
              value={selectedCustom.name}
              oninput={(e) => setCustomName(selectedCustom.id, e.currentTarget.value)}
              aria-label="Nombre de la pieza"
            />
            <p class="muted tiny">
              {selectedCustom.kind === 'imported' ? 'STL importado' : selectedCustom.primitive} ·
              masa estimada
            </p>
            <div class="field-row">
              <label>Masa <input type="number" value={selectedCustom.mass_g} oninput={(e) => setCustomMass(selectedCustom.id, +e.currentTarget.value)} /> g</label>
              <label>Color <input type="color" value={rgbToHex(selectedCustom.color)} oninput={(e) => setCustomColor(selectedCustom.id, e.currentTarget.value)} /></label>
            </div>

            <div class="subhead">Posición (mm)</div>
            <div class="vec">
              {#each [0, 1, 2] as i}
                <NumField
                  label={['X', 'Y', 'Z'][i]}
                  value={selectedCustom.transform.position[i]}
                  onchange={(v) => setVec(selectedCustom.id, 'position', i, v)}
                />
              {/each}
            </div>
            <div class="subhead">Rotación (°)</div>
            <div class="vec">
              {#each [0, 1, 2] as i}
                <NumField
                  label={['X', 'Y', 'Z'][i]}
                  value={selectedCustom.transform.rotation[i]}
                  onchange={(v) => setVec(selectedCustom.id, 'rotation', i, v)}
                />
              {/each}
            </div>
            <div class="subhead">Escala</div>
            <div class="vec">
              {#each [0, 1, 2] as i}
                <NumField
                  label={['X', 'Y', 'Z'][i]}
                  value={selectedCustom.transform.scale[i]}
                  step={0.1}
                  onchange={(v) => setVec(selectedCustom.id, 'scale', i, v)}
                />
              {/each}
            </div>
            <label class="check">
              <input
                type="checkbox"
                checked={selectedCustom.visible}
                onchange={() => setCustomVisible(selectedCustom.id, !selectedCustom.visible)}
              />
              visible
            </label>
            <button class="danger" onclick={() => deleteCustom(selectedCustom.id)}>Eliminar pieza</button>
          </section>
        {:else}
          <section class="card">
            <div class="card-title">Sin selección</div>
            <h2>Elige una pieza</h2>
            <p class="muted">
              Haz clic en una pieza del árbol o en el modelo 3D. Arrastra para orbitar, rueda para
              acercar y usa los sliders para mover tobillo y puntera.
            </p>
            <div class="kv">
              <span>Piezas CAD</span><b>{model?.parts.length ?? 0}</b>
              <span>Agregadas</span><b>{customParts.length}</b>
              <span>Masa módulo</span><b>{totalMass.toFixed(1)} g</b>
              <span>Servos</span><b>{model?.servos ?? 0}</b>
            </div>
          </section>
        {/if}
      {:else if mode === 'engineering'}
        <section class="card">
          <div class="card-title">Ingeniería</div>
          <h2>Masa y torque</h2>
          <div class="kv">
            <span>Módulo</span><b>{totalMass.toFixed(1)} g</b>
            <span>Total CAD</span><b>{(model?.mass_total_g ?? 0).toFixed(1)} g</b>
            <span>CoM X</span><b>{(model?.com_mm[0] ?? 0).toFixed(1)} mm</b>
            <span>τ tobillo (FS 2.5)</span><b>{(model?.tau_own_nm ?? 0).toFixed(3)} N·m</b>
            <span>Servo MG996R</span><b>≈ 1.08 N·m</b>
            <span>Margen</span><b>{((1.08 / (model?.tau_own_nm || 1))).toFixed(1)}×</b>
          </div>
          <p class="muted tiny">
            CoM y τ son estimaciones con la masa del CAD; el cuerpo de 2 kg pide ≈ 2.45 N·m y no lo aguanta un servo directo.
          </p>
        </section>
        <section class="card">
          <div class="card-title">Piezas</div>
          <table>
            <thead><tr><th>Pieza</th><th>Grupo</th><th class="num">Masa</th></tr></thead>
            <tbody>
              {#each model?.parts ?? [] as part}
                <tr onclick={() => { selected = part.name; mode = 'assemble'; }}>
                  <td>{part.label}</td>
                  <td>{groupLabels[part.group]}</td>
                  <td class="num">{part.mass_g.toFixed(1)} g</td>
                </tr>
              {/each}
            </tbody>
          </table>
        </section>
      {:else if mode === 'electrical'}
        <section class="card">
          <div class="card-title">Eléctrica</div>
          <h2>Pinout del módulo</h2>
          <table>
            <tbody>
              <tr><th>Tobillo</th><td class="num">D11</td><td>MG996R</td></tr>
              <tr><th>Puntera</th><td class="num">{model?.servos && model.servos > 1 ? 'D10' : '—'}</td><td>{model?.servos && model.servos > 1 ? 'MG90S' : 'pasiva'}</td></tr>
              <tr><th>Servos +</th><td class="num">5–6 V</td><td>fuente externa</td></tr>
              <tr><th>GND</th><td class="num">común</td><td>fuente + UNO + servos</td></tr>
            </tbody>
          </table>
          <p class="muted tiny">
            Nunca alimentes los servos desde el 5 V del Arduino. Fusible de 2 A, paro accesible y masa común.
          </p>
        </section>
        <section class="card schematic">
          <svg viewBox="0 0 320 210" role="img" aria-label="Esquema eléctrico del módulo">
            <rect x="12" y="20" width="86" height="150" rx="8" />
            <text x="55" y="42" text-anchor="middle">Arduino</text>
            <text x="55" y="56" text-anchor="middle">UNO</text>
            <text x="88" y="86" text-anchor="end">D11</text>
            <text x="88" y="120" text-anchor="end">D10</text>
            <text x="88" y="154" text-anchor="end">GND</text>
            <rect x="210" y="30" width="92" height="54" rx="8" />
            <text x="256" y="52" text-anchor="middle">Servo tobillo</text>
            <text x="256" y="68" text-anchor="middle">MG996R</text>
            <rect x="210" y="110" width="92" height="54" rx="8" />
            <text x="256" y="132" text-anchor="middle">Servo puntera</text>
            <text x="256" y="148" text-anchor="middle">{model?.servos && model.servos > 1 ? 'MG90S' : 'pasiva'}</text>
            <path class="sig" d="M 98 82 H 170 V 45 H 210" />
            <path class="sig2" d="M 98 116 H 180 V 125 H 210" />
            <path class="gnd" d="M 98 150 H 190 V 185 H 310" />
            <text class="note" x="12" y="200">Fuente 5–6 V + fusible 2 A + paro (no dibujados)</text>
          </svg>
          <p class="muted tiny">Esquema de referencia; el cableado real se documenta en <code>twin/electronics/</code>.</p>
        </section>
      {:else if mode === 'print'}
        <section class="card">
          <div class="card-title">Imprimir</div>
          <h2>{payload?.printer.name ?? 'Anet ET4'}</h2>
          <div class="kv">
            <span>Laminador</span><b>{payload?.printer.slicer ?? 'Cura'}</b>
            <span>Capa</span><b>{payload?.printer.layer_mm ?? 0.2} mm</b>
            <span>Paredes</span><b>{payload?.printer.walls ?? 3}</b>
            <span>Relleno</span><b>{payload?.printer.infill_pct ?? 25}%</b>
            <span>Material</span><b>{payload?.printer.material ?? 'PETG'}</b>
          </div>
          <div class="stack">
            <button onclick={() => exportStl('assembly')}>Exportar ensamble STL</button>
            <button onclick={() => exportStl('selected')} disabled={!selected}>Exportar selección STL</button>
          </div>
          <p class="muted tiny">
            La plataforma exporta STL en mm; el G-code se genera en Cura con el perfil del laboratorio. Imprime primero las articulaciones como probeta.
          </p>
        </section>
      {:else}
        <section class="card">
          <div class="card-title">Presentar</div>
          <h2>Vista de demo</h2>
          <div class="stack">
            <button onclick={screenshot}>Captura PNG</button>
            <button class:active={cut} onclick={() => (cut = !cut)}>Corte del tobillo</button>
            <button onclick={() => (explode = explode > 0.5 ? 0 : 1)}>Despiece</button>
            <button onclick={() => { pose = { ankle: 0, toe: 0 }; explode = 0; cut = false; }}>Reset de pose</button>
          </div>
          <p class="muted tiny">
            Para P3, activa <strong>corte</strong> y gira el modelo para mostrar los dos rodamientos 688ZZ dentro del tubo.
          </p>
          <div class="kv">
            <span>Modelo</span><b>{modelId}</b>
            <span>Piezas</span><b>{model?.parts.length ?? 0}</b>
            <span>Masa</span><b>{totalMass.toFixed(1)} g</b>
          </div>
        </section>
      {/if}

      <section class="card">
        <div class="card-title">Proyecto</div>
        <label class="field">Nombre <input bind:value={projectName} /></label>
        <label class="field">Autor <input bind:value={author} placeholder="tu nombre" /></label>
        <label class="field">Notas <textarea bind:value={notes} rows="2"></textarea></label>
        <div class="stack">
          <button onclick={saveProject}>Guardar .hl1proj</button>
          <button onclick={() => projectInput.click()}>Cargar .hl1proj</button>
        </div>
      </section>
    </aside>
  </main>
</div>

{#if toast}
  <div class="toast">{toast}</div>
{/if}

<style>
  :global(:root) {
    --bg: #0b1220;
    --panel: #111a2e;
    --card: #16213a;
    --sec: #0f172a;
    --border: #26324d;
    --fg: #e5edf8;
    --muted: #8fa0bb;
    --primary: #38bdf8;
    --ok: #34d399;
    --warn: #fbbf24;
    --bad: #f87171;
    --mono: ui-monospace, SFMono-Regular, Menlo, monospace;
  }
  :global(html), :global(body), :global(#app) {
    height: 100%;
    margin: 0;
  }
  :global(body) {
    background: var(--bg);
    color: var(--fg);
    font-family: system-ui, -apple-system, "Segoe UI", sans-serif;
    overflow: hidden;
  }
  .app {
    height: 100vh;
    display: flex;
    flex-direction: column;
    min-height: 0;
  }
  header {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 8px 12px;
    border-bottom: 1px solid var(--border);
    background: var(--panel);
  }
  .brand {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 210px;
  }
  .logo {
    font: 800 12px var(--mono);
    letter-spacing: .08em;
    color: #04121f;
    background: var(--primary);
    border-radius: 6px;
    padding: 5px 7px;
  }
  .brand strong { display: block; font-size: 13px; line-height: 1.1; }
  .brand small { display: block; font-size: 10px; color: var(--muted); }
  .project-name {
    flex: 1;
    min-width: 120px;
    max-width: 360px;
    background: var(--sec);
    border: 1px solid var(--border);
    border-radius: 7px;
    color: var(--fg);
    font: inherit;
    font-size: 12px;
    padding: 6px 8px;
  }
  .actions { display: flex; flex-wrap: wrap; gap: 5px; margin-left: auto; }
  button {
    font: inherit;
    font-size: 11.5px;
    color: var(--fg);
    background: var(--sec);
    border: 1px solid var(--border);
    border-radius: 7px;
    padding: 5px 9px;
    cursor: pointer;
  }
  button:hover { border-color: var(--primary); }
  button:disabled { opacity: .45; cursor: not-allowed; }
  button.active { border-color: var(--primary); color: var(--primary); background: #0b2233; }
  .modes {
    display: flex;
    gap: 5px;
    align-items: center;
    padding: 6px 12px;
    border-bottom: 1px solid var(--border);
    background: var(--panel);
  }
  .modes .spacer { flex: 1; }
  .model-tag {
    font: 700 10px var(--mono);
    color: var(--primary);
    border: 1px solid var(--border);
    border-radius: 999px;
    padding: 3px 8px;
  }
  .main {
    flex: 1;
    min-height: 0;
    display: grid;
    grid-template-columns: 270px minmax(0, 1fr) 330px;
    gap: 8px;
    padding: 8px;
  }
  .left, .right {
    min-height: 0;
    overflow: auto;
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding-right: 2px;
  }
  .center {
    min-width: 0;
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .card {
    background: var(--card);
    border: 1px solid var(--border);
    border-radius: 10px;
    padding: 10px;
  }
  .card-title {
    font-size: 9.5px;
    letter-spacing: .08em;
    text-transform: uppercase;
    color: var(--muted);
    margin-bottom: 6px;
  }
  h2 { font-size: 13px; margin: 4px 0 4px; line-height: 1.25; }
  .muted { color: var(--muted); font-size: 11px; line-height: 1.45; margin: 0; }
  .tiny { font-size: 10.5px; margin-top: 6px; }
  .model-tabs { display: flex; gap: 5px; margin-bottom: 6px; }
  .model-tabs button { flex: 1; font-weight: 700; }
  .group { margin-top: 7px; }
  .group-title {
    font-size: 9.5px;
    text-transform: uppercase;
    letter-spacing: .06em;
    color: var(--muted);
    margin: 4px 0 3px;
  }
  .row {
    display: grid;
    grid-template-columns: 16px 1fr auto;
    gap: 5px;
    align-items: center;
    padding: 3px 5px;
    border-radius: 5px;
    cursor: pointer;
    font-size: 11px;
  }
  .row:hover { background: #1b2740; }
  .row.active { background: #0b2233; outline: 1px solid var(--primary); }
  .row input { accent-color: var(--primary); }
  .row .name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .row .mass { font-family: var(--mono); font-size: 9.5px; color: var(--muted); }
  .library { display: grid; gap: 4px; }
  .library button { text-align: left; }
  .library .import { border-color: var(--primary); color: var(--primary); }
  .toolbar {
    display: flex;
    justify-content: space-between;
    gap: 8px;
    flex-wrap: wrap;
  }
  .btns { display: flex; gap: 5px; flex-wrap: wrap; }
  .canvas-wrap {
    flex: 1;
    min-height: 0;
    border: 1px solid var(--border);
    border-radius: 10px;
    overflow: hidden;
    background: var(--sec);
  }
  .empty { display: grid; place-items: center; height: 100%; color: var(--muted); font-size: 12px; }
  .timeline {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr)) auto;
    gap: 10px;
    align-items: center;
    background: var(--card);
    border: 1px solid var(--border);
    border-radius: 10px;
    padding: 8px 10px;
  }
  .timeline label {
    display: grid;
    grid-template-columns: auto 1fr auto;
    gap: 6px;
    align-items: center;
    font-size: 10.5px;
    color: var(--muted);
  }
  .timeline input { width: 100%; accent-color: var(--primary); }
  .timeline b { font-family: var(--mono); font-size: 10.5px; color: var(--fg); min-width: 30px; text-align: right; }
  .status { font-size: 10.5px; color: var(--muted); white-space: nowrap; }
  .kv { display: grid; grid-template-columns: 1fr auto; gap: 4px 8px; margin: 8px 0; font-size: 11px; }
  .kv span { color: var(--muted); }
  .kv b { font-family: var(--mono); font-size: 11px; text-align: right; }
  .check { display: flex; align-items: center; gap: 6px; font-size: 11px; color: var(--muted); margin-top: 6px; }
  .check input { accent-color: var(--primary); }
  .name-input, .field input, .field textarea {
    width: 100%;
    background: var(--sec);
    border: 1px solid var(--border);
    border-radius: 6px;
    color: var(--fg);
    font: inherit;
    font-size: 11.5px;
    padding: 5px 7px;
  }
  .name-input { font-size: 13px; font-weight: 700; }
  .field { display: grid; gap: 3px; font-size: 10.5px; color: var(--muted); margin-top: 6px; }
  .field textarea { resize: vertical; }
  .field-row { display: flex; gap: 10px; align-items: end; margin-top: 8px; }
  .field-row label { display: grid; gap: 3px; font-size: 10.5px; color: var(--muted); }
  .field-row input[type="number"] { width: 70px; background: var(--sec); border: 1px solid var(--border); border-radius: 5px; color: var(--fg); padding: 3px 5px; font: inherit; font-size: 11px; }
  .field-row input[type="color"] { width: 36px; height: 26px; background: none; border: 1px solid var(--border); border-radius: 5px; }
  .subhead { font-size: 9.5px; text-transform: uppercase; letter-spacing: .06em; color: var(--muted); margin: 9px 0 3px; }
  .vec { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 4px; }
  .stack { display: grid; gap: 5px; margin-top: 8px; }
  .danger { border-color: #6b2424; color: var(--bad); margin-top: 8px; }
  table { width: 100%; border-collapse: collapse; font-size: 10.5px; }
  th, td { text-align: left; padding: 4px 5px; border-bottom: 1px solid var(--border); }
  th { color: var(--muted); font-size: 9.5px; text-transform: uppercase; }
  td.num, th.num { text-align: right; font-family: var(--mono); white-space: nowrap; }
  tbody tr:hover { background: #1b2740; cursor: pointer; }
  .schematic svg { width: 100%; height: auto; }
  .schematic rect { fill: var(--sec); stroke: #3b4b6b; stroke-width: 1.4; }
  .schematic text { fill: var(--fg); font: 10px var(--mono); }
  .schematic .sig { fill: none; stroke: var(--primary); stroke-width: 2; }
  .schematic .sig2 { fill: none; stroke: var(--ok); stroke-width: 2; }
  .schematic .gnd { fill: none; stroke: var(--muted); stroke-width: 2; }
  .schematic .note { fill: var(--muted); font-size: 8.5px; }
  code { font-family: var(--mono); font-size: 10px; color: var(--primary); }
  .toast {
    position: fixed;
    right: 14px;
    bottom: 14px;
    background: var(--panel);
    border: 1px solid var(--primary);
    border-radius: 8px;
    padding: 8px 12px;
    font-size: 11.5px;
    color: var(--fg);
    box-shadow: 0 8px 24px rgba(0,0,0,.35);
    z-index: 50;
  }
  @media (max-width: 1100px) {
    .main { grid-template-columns: 230px minmax(0, 1fr) 290px; }
  }
  @media (max-width: 900px) {
    :global(body) { overflow: auto; }
    .app { height: auto; min-height: 100vh; }
    .main { grid-template-columns: 1fr; }
    .canvas-wrap { min-height: 60vh; }
    .timeline { grid-template-columns: 1fr; }
  }
</style>
