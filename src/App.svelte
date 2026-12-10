<script lang="ts">
  import { onMount } from 'svelte';
  import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';
  import WorkbenchViewport from './lib/WorkbenchViewport.svelte';
  import NumField from './lib/NumField.svelte';
  import Icon from './lib/Icon.svelte';
  import {
    COMPONENT_PRESETS,
    MATERIALS,
    componentPreset,
    materialById,
    type Component,
    type ComponentKind,
    type Joint,
    type Keyframe,
    type Part,
    type Project,
    type Selection,
    type Vec3,
  } from './lib/model';
  import {
    bboxSize,
    checkPower,
    computeMetrics,
    interpolatePose,
    massG,
    sequenceDuration,
    wouldCycle,
  } from './lib/analysis';
  import {
    arrayBufferToBase64,
    createProject,
    defaultTransform,
    downloadBlob,
    downloadText,
    newId,
    parseProject,
    safeFileName,
    serializeProject,
  } from './lib/project2';

  type Mode = 'model' | 'system' | 'electronics' | 'program' | 'fabrication';

  const MODES: [Mode, string][] = [
    ['model', 'Modelo'],
    ['system', 'Sistema'],
    ['electronics', 'Electrónica'],
    ['program', 'Programa'],
    ['fabrication', 'Fabricación'],
  ];

  const COMPONENT_KINDS = Object.keys(COMPONENT_PRESETS) as ComponentKind[];

  const PART_COLORS: Vec3[] = [
    [201, 206, 212],
    [160, 131, 106],
    [154, 164, 174],
    [120, 140, 150],
    [176, 150, 130],
    [140, 155, 140],
  ];

  let project = $state<Project>(createProject());
  let selected = $state<Selection>(null);
  let mode = $state<Mode>('model');
  let pose = $state<Record<string, number>>({});
  let playing = $state(false);
  let time = $state(0);
  let statusMsg = $state('');
  let filter = $state('');
  let showHelp = $state(false);
  let dragOver = $state(false);
  let viewport = $state<WorkbenchViewport>();
  let projectInput: HTMLInputElement;
  let stlInput: HTMLInputElement;
  let raf = 0;
  let playStart = 0;
  let statusTimer: ReturnType<typeof setTimeout> | undefined;

  let wireA = $state('');
  let wireB = $state('');
  let wireNet = $state('sig');
  let newKeyTime = $state(0);
  let pivotPick = $state<string | null>(null);
  let theme = $state<'light' | 'dark'>('light');
  let booted = $state(false);
  let autosaveTimer: ReturnType<typeof setTimeout> | undefined;

  let selectedPart = $derived(
    selected?.type === 'part' ? project.parts.find((p) => p.id === selected?.id) ?? null : null,
  );
  let selectedJoint = $derived(
    selected?.type === 'joint' ? project.joints.find((j) => j.id === selected?.id) ?? null : null,
  );
  let selectedComponent = $derived(
    selected?.type === 'component'
      ? project.components.find((c) => c.id === selected?.id) ?? null
      : null,
  );
  let totalMass = $derived(
    project.parts.reduce((sum, p) => sum + massG(p), 0) +
      project.components.reduce((sum, c) => sum + (c.props.massG ?? 0), 0),
  );
  let checks = $derived(checkPower(project.components, project.wires));
  let errorCount = $derived(checks.filter((c) => c.level === 'error').length);
  let duration = $derived(sequenceDuration(project.sequence));
  let filteredParts = $derived(
    project.parts.filter((p) =>
      filter.trim() ? p.name.toLowerCase().includes(filter.trim().toLowerCase()) : true,
    ),
  );
  let allPins = $derived(
    project.components.flatMap((c) =>
      c.pins.map((p) => ({ id: `${c.id}:${p.id}`, label: `${c.name} / ${p.label}` })),
    ),
  );
  let isEmpty = $derived(project.parts.length === 0 && project.components.length === 0);
  let jointOfPart = $derived(
    selectedPart ? project.joints.find((j) => j.partId === selectedPart?.id) ?? null : null,
  );
  let parentOptions = $derived(
    selectedJoint
      ? project.parts.filter(
          (p) =>
            p.id !== selectedJoint?.partId &&
            project.joints.some((j) => j.partId === p.id) &&
            !wouldCycle(selectedJoint!.partId, p.id, project.joints),
        )
      : [],
  );

  onMount(() => {
    try {
      const savedTheme = localStorage.getItem('hl1_theme');
      if (savedTheme === 'dark' || savedTheme === 'light') theme = savedTheme;
    } catch {
      /* sin persistencia */
    }
    applyTheme(theme);
    try {
      const raw = localStorage.getItem('hl1_project');
      if (raw) {
        const restored = parseProject(raw);
        project = restored;
        pose = Object.fromEntries(restored.joints.map((j) => [j.id, j.value]));
        showStatus('Proyecto restaurado');
      }
    } catch {
      /* autosave inválido o sin storage */
    }
    booted = true;
    window.addEventListener('keydown', handleKeys);
    return () => window.removeEventListener('keydown', handleKeys);
  });

  $effect(() => {
    if (!booted) return;
    const snapshot = serializeProject(project);
    if (autosaveTimer) clearTimeout(autosaveTimer);
    autosaveTimer = setTimeout(() => {
      try {
        localStorage.setItem('hl1_project', snapshot);
      } catch {
        /* cuota llena o file:// sin storage */
      }
    }, 400);
  });

  function applyTheme(next: 'light' | 'dark') {
    document.documentElement.dataset.theme = next;
  }

  function toggleTheme() {
    theme = theme === 'light' ? 'dark' : 'light';
    applyTheme(theme);
    try {
      localStorage.setItem('hl1_theme', theme);
    } catch {
      /* sin persistencia */
    }
  }

  function showStatus(message: string) {
    statusMsg = message;
    if (statusTimer) clearTimeout(statusTimer);
    statusTimer = setTimeout(() => {
      if (statusMsg === message) statusMsg = '';
    }, 2800);
  }

  function select(selection: Selection) {
    selected = selection;
    pivotPick = null;
  }

  function setMode(next: Mode) {
    mode = next;
  }

  function armPose() {
    pose = Object.fromEntries(project.joints.map((j) => [j.id, j.value]));
  }

  async function importFiles(files: FileList | File[]) {
    const list = Array.from(files).filter((f) => /\.stl$/i.test(f.name));
    if (!list.length) {
      showStatus('Solo se aceptan archivos .stl');
      return;
    }
    const loader = new STLLoader();
    let imported = 0;
    for (const file of list) {
      try {
        const buffer = await file.arrayBuffer();
        const geometry = loader.parse(buffer);
        const metrics = computeMetrics(geometry);
        geometry.dispose();
        const part: Part = {
          id: newId('part'),
          name: file.name.replace(/\.stl$/i, ''),
          stlBase64: arrayBufferToBase64(buffer),
          color: PART_COLORS[project.parts.length % PART_COLORS.length],
          material: 'pla',
          density: materialById('pla').density,
          transform: defaultTransform([0, 0, 0]),
          metrics,
          visible: true,
        };
        project.parts = [...project.parts, part];
        selected = { type: 'part', id: part.id };
        imported++;
      } catch (err) {
        showStatus(`${file.name}: ${err instanceof Error ? err.message : 'STL inválido'}`);
      }
    }
    if (imported) {
      mode = 'model';
      showStatus(`${imported} STL importado${imported === 1 ? '' : 's'}`);
      requestAnimationFrame(() => viewport?.fitView());
    }
  }

  async function onStlInput(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    if (input.files) await importFiles(input.files);
    input.value = '';
  }

  function onDrop(event: DragEvent) {
    event.preventDefault();
    dragOver = false;
    if (event.dataTransfer?.files) void importFiles(event.dataTransfer.files);
  }

  function updatePart(id: string, patch: Partial<Part>) {
    project.parts = project.parts.map((p) => (p.id === id ? { ...p, ...patch } : p));
  }

  function setPartVec(
    id: string,
    key: 'position' | 'rotation' | 'scale',
    index: number,
    value: number,
  ) {
    project.parts = project.parts.map((p) => {
      if (p.id !== id) return p;
      const vec = [...p.transform[key]] as Vec3;
      vec[index] = value;
      return { ...p, transform: { ...p.transform, [key]: vec } };
    });
  }

  function setPartMaterial(id: string, materialId: string) {
    const mat = materialById(materialId);
    project.parts = project.parts.map((p) =>
      p.id === id ? { ...p, material: mat.id, density: mat.density } : p,
    );
  }

  function setPartColor(id: string, hex: string) {
    const value = parseInt(hex.replace('#', ''), 16);
    const color: Vec3 = [(value >> 16) & 255, (value >> 8) & 255, value & 255];
    project.parts = project.parts.map((p) => (p.id === id ? { ...p, color } : p));
  }

  function setJointAxis(id: string, value: string) {
    if (value === 'x' || value === 'y' || value === 'z') {
      updateJoint(id, { axis: value });
    }
  }

  function createJointForSelected() {
    if (selectedPart) addJoint(selectedPart.id);
  }

  function deleteSelectedPart() {
    if (selectedPart) deletePart(selectedPart.id);
  }

  function openSelectedJoint() {
    if (jointOfPart) selected = { type: 'joint', id: jointOfPart.id };
  }

  function deletePart(id: string) {
    const removedJoints = project.joints.filter((j) => j.partId === id || j.parentId === id);
    const removedIds = new Set(removedJoints.map((j) => j.id));
    project.parts = project.parts.filter((p) => p.id !== id);
    project.joints = project.joints.filter((j) => !removedIds.has(j.id) && j.partId !== id);
    project.sequence = project.sequence.filter((k) => !removedIds.has(k.jointId));
    pose = Object.fromEntries(
      Object.entries(pose).filter(([jointId]) => !removedIds.has(jointId)),
    );
    if (selected?.type === 'part' && selected.id === id) selected = null;
    showStatus('Pieza eliminada');
  }

  function addJoint(partId: string) {
    const part = project.parts.find((p) => p.id === partId);
    if (!part) return;
    const existing = project.joints.find((j) => j.partId === partId);
    if (existing) {
      selected = { type: 'joint', id: existing.id };
      return;
    }
    const joint: Joint = {
      id: newId('joint'),
      name: `Joint ${project.joints.length + 1}`,
      partId,
      parentId: null,
      pivot: [
        Math.round(part.transform.position[0] * 100) / 100,
        Math.round(part.transform.position[1] * 100) / 100,
        Math.round(part.transform.position[2] * 100) / 100,
      ],
      axis: 'y',
      min: -90,
      max: 90,
      value: 0,
    };
    project.joints = [...project.joints, joint];
    pose = { ...pose, [joint.id]: 0 };
    selected = { type: 'joint', id: joint.id };
    showStatus('Joint creado; ajusta el pivote y el eje');
  }

  function updateJoint(id: string, patch: Partial<Joint>) {
    if (patch.parentId !== undefined && patch.parentId) {
      const joint = project.joints.find((j) => j.id === id);
      if (joint && wouldCycle(joint.partId, patch.parentId, project.joints)) {
        showStatus('Ese padre crearía un ciclo');
        return;
      }
    }
    project.joints = project.joints.map((j) => (j.id === id ? { ...j, ...patch } : j));
  }

  function setJointVec(id: string, index: number, value: number) {
    project.joints = project.joints.map((j) => {
      if (j.id !== id) return j;
      const pivot = [...j.pivot] as Vec3;
      pivot[index] = value;
      return { ...j, pivot };
    });
  }

  function beginPivotPick() {
    if (!selectedJoint) return;
    pivotPick = selectedJoint.partId;
    showStatus('Haz clic en el centro de la bisagra para fijar el pivote');
  }

  function onPivotPick(point: Vec3) {
    if (!selectedJoint) return;
    const rounded = point.map((n) => Math.round(n * 100) / 100) as Vec3;
    updateJoint(selectedJoint.id, { pivot: rounded });
    pivotPick = null;
    showStatus('Pivote actualizado desde el 3D');
  }

  function deleteJoint(id: string) {
    pivotPick = null;
    project.joints = project.joints.filter((j) => j.id !== id);
    project.sequence = project.sequence.filter((k) => k.jointId !== id);
    pose = Object.fromEntries(Object.entries(pose).filter(([jointId]) => jointId !== id));
    if (selected?.type === 'joint' && selected.id === id) selected = null;
    showStatus('Joint eliminado');
  }

  function setJointValue(id: string, value: number) {
    playing = false;
    cancelAnimationFrame(raf);
    project.joints = project.joints.map((j) => (j.id === id ? { ...j, value } : j));
    pose = { ...pose, [id]: value };
  }

  function addComponent(kind: ComponentKind) {
    const preset = componentPreset(kind);
    const n = project.components.length;
    const col = n % 3;
    const row = Math.floor(n / 3);
    const component: Component = {
      id: newId('comp'),
      name: preset.name,
      kind,
      color: preset.color,
      transform: defaultTransform([-10 + col * 85, 75 - row * 70, 40]),
      visible: true,
      pins: preset.pins.map((p) => ({ ...p })),
      props: { ...preset.props },
    };
    project.components = [...project.components, component];
    selected = { type: 'component', id: component.id };
    mode = 'electronics';
    showStatus(`${preset.name} agregado`);
    requestAnimationFrame(() => viewport?.fitView());
  }

  function updateComponent(id: string, patch: Partial<Component>) {
    project.components = project.components.map((c) => (c.id === id ? { ...c, ...patch } : c));
  }

  function setComponentMass(id: string, massG: number) {
    project.components = project.components.map((c) =>
      c.id === id ? { ...c, props: { ...c.props, massG } } : c,
    );
  }

  function setComponentVec(
    id: string,
    key: 'position' | 'rotation' | 'scale',
    index: number,
    value: number,
  ) {
    project.components = project.components.map((c) => {
      if (c.id !== id) return c;
      const vec = [...c.transform[key]] as Vec3;
      vec[index] = value;
      return { ...c, transform: { ...c.transform, [key]: vec } };
    });
  }

  function deleteComponent(id: string) {
    project.components = project.components.filter((c) => c.id !== id);
    project.wires = project.wires.filter((w) => !w.a.startsWith(`${id}:`) && !w.b.startsWith(`${id}:`));
    if (selected?.type === 'component' && selected.id === id) selected = null;
    showStatus('Componente eliminado');
  }

  function pinLabel(ref: string): string {
    const [componentId, pinId] = ref.split(':');
    const component = project.components.find((c) => c.id === componentId);
    const pin = component?.pins.find((p) => p.id === pinId);
    return component && pin ? `${component.name} / ${pin.label}` : ref;
  }

  function addWire() {
    if (!wireA || !wireB || wireA === wireB) {
      showStatus('Elige dos pines distintos');
      return;
    }
    project.wires = [
      ...project.wires,
      { id: newId('wire'), a: wireA, b: wireB, net: wireNet.trim() || 'sig' },
    ];
    wireA = '';
    wireB = '';
    showStatus('Cable agregado');
  }

  function deleteWire(id: string) {
    project.wires = project.wires.filter((w) => w.id !== id);
  }

  function addKeyframe(jointId: string, at = time) {
    const joint = project.joints.find((j) => j.id === jointId);
    if (!joint) return;
    const frame: Keyframe = {
      id: newId('frame'),
      time: Math.round(at * 10) / 10,
      jointId,
      value: pose[jointId] ?? joint.value,
    };
    project.sequence = [...project.sequence, frame];
    showStatus('Keyframe agregado');
  }

  function updateKeyframe(id: string, patch: Partial<Keyframe>) {
    project.sequence = project.sequence.map((k) => (k.id === id ? { ...k, ...patch } : k));
  }

  function deleteKeyframe(id: string) {
    project.sequence = project.sequence.filter((k) => k.id !== id);
  }

  function play() {
    if (!project.joints.length) {
      showStatus('Crea un joint antes de reproducir');
      return;
    }
    if (!project.sequence.length) {
      showStatus('Agrega keyframes en Programa para reproducir');
      return;
    }
    playing = true;
    time = 0;
    playStart = performance.now();
    tick();
  }

  function stop() {
    playing = false;
    cancelAnimationFrame(raf);
  }

  function tick() {
    if (!playing) return;
    const now = performance.now();
    const total = duration + 0.6;
    const t = ((now - playStart) / 1000) % total;
    time = Math.min(duration, t);
    pose = interpolatePose(project.joints, project.sequence, time);
    raf = requestAnimationFrame(tick);
  }

  function scrub(value: number) {
    stop();
    time = value;
    pose = interpolatePose(project.joints, project.sequence, value);
  }

  function saveProject() {
    downloadText(`${safeFileName(project.name)}.hl1proj`, serializeProject(project));
    showStatus('Proyecto guardado');
  }

  async function loadProject(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    try {
      const loaded = parseProject(await file.text());
      project = loaded;
      pose = Object.fromEntries(loaded.joints.map((j) => [j.id, j.value]));
      selected = null;
      time = 0;
      stop();
      showStatus('Proyecto cargado');
      requestAnimationFrame(() => viewport?.fitView());
    } catch (err) {
      showStatus(err instanceof Error ? err.message : 'Proyecto inválido');
    } finally {
      input.value = '';
    }
  }

  function newProject() {
    if (!isEmpty && !window.confirm('¿Vaciar el proyecto actual? Guarda antes si lo necesitas.')) {
      return;
    }
    try {
      localStorage.removeItem('hl1_project');
    } catch {
      /* sin storage */
    }
    project = createProject();
    pose = {};
    selected = null;
    time = 0;
    stop();
    showStatus('Proyecto nuevo');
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
    const a = document.createElement('a');
    a.href = viewport.screenshot();
    a.download = `${safeFileName(project.name)}_captura.png`;
    a.click();
    showStatus('Captura descargada');
  }

  function exportBom() {
    const rows: string[][] = [['tipo', 'nombre', 'material', 'cantidad', 'masa_g']];
    for (const part of project.parts) {
      rows.push(['pieza', part.name, materialById(part.material).name, '1', massG(part).toFixed(2)]);
    }
    for (const component of project.components) {
      rows.push([
        'componente',
        component.name,
        component.kind,
        '1',
        (component.props.massG ?? 0).toFixed(2),
      ]);
    }
    const csv = rows
      .map((row) => row.map((cell) => `"${cell.replace(/"/g, '""')}"`).join(','))
      .join('\n');
    downloadText('HL1_BOM.csv', csv, 'text/csv');
    showStatus('BOM exportado');
  }

  function handleKeys(event: KeyboardEvent) {
    const target = event.target as HTMLElement | null;
    const typing = target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName);
    if (typing) {
      if (event.key === 'Escape') target?.blur();
      return;
    }
    if (event.key === 'Escape') {
      if (showHelp) showHelp = false;
      else selected = null;
      return;
    }
    if (event.key === '?') {
      showHelp = !showHelp;
      return;
    }
    if (showHelp) return;
    if (event.key === ' ' && project.joints.length) {
      event.preventDefault();
      playing ? stop() : play();
      return;
    }
    if (event.key.toLowerCase() === 'f') return viewport?.fitView();
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
      event.preventDefault();
      return saveProject();
    }
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'o') {
      event.preventDefault();
      return projectInput?.click();
    }
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'i') {
      event.preventDefault();
      return stlInput?.click();
    }
    if (event.key === 'Delete' || event.key === 'Backspace') {
      if (selectedPart) return deletePart(selectedPart.id);
      if (selectedComponent) return deleteComponent(selectedComponent.id);
      if (selectedJoint) return deleteJoint(selectedJoint.id);
    }
  }
</script>

<div class="app">
  <header class="topbar">
    <div class="brand">
      <span class="monogram">HL1</span>
      <span class="brand-copy">
        <strong>Workbench</strong>
        <small>Ensamble y análisis STL</small>
      </span>
    </div>
    <div class="project-field">
      <label for="project-name">Proyecto</label>
      <input id="project-name" bind:value={project.name} spellcheck="false" />
    </div>
    <div class="file-actions">
      <button class="ghost" onclick={toggleTheme} title="Cambiar tema claro/oscuro">
        <Icon name={theme === 'light' ? 'moon' : 'sun'} size={14} /> {theme === 'light' ? 'Oscuro' : 'Claro'}
      </button>
      <button class="ghost" onclick={newProject} title="Nuevo proyecto">
        <Icon name="plus" size={14} /> Nuevo
      </button>
      <button class="ghost" onclick={() => projectInput.click()} title="Abrir .hl1proj">
        <Icon name="folder" size={14} /> Abrir
      </button>
      <button class="ghost" onclick={() => stlInput.click()} title="Importar STL (Ctrl/Cmd+I)">
        <Icon name="upload" size={14} /> Importar STL
      </button>
      <button class="primary" onclick={saveProject} title="Guardar proyecto (Ctrl/Cmd+S)">
        <Icon name="save" size={14} /> Guardar
      </button>
      <input bind:this={projectInput} type="file" accept=".hl1proj,.json,application/json" hidden onchange={loadProject} />
      <input bind:this={stlInput} type="file" accept=".stl,model/stl,application/sla" multiple hidden onchange={onStlInput} />
    </div>
  </header>

  <div class="modebar">
    <nav class="modes" aria-label="Modos de trabajo">
      {#each MODES as [id, label]}
        <button class:active={mode === id} onclick={() => setMode(id)}>{label}</button>
      {/each}
    </nav>
    <div class="summary">
      <span>{project.parts.length} piezas</span>
      <span>{project.joints.length} joints</span>
      <span>{project.components.length} componentes</span>
    </div>
  </div>

  <main class="workspace">
    <aside class="panel left">
      <section class="list-section">
        <div class="section-head">
          <span>Piezas</span>
          <b>{project.parts.length}</b>
          <input class="search" type="search" placeholder="Filtrar" aria-label="Filtrar piezas" bind:value={filter} />
        </div>
        <div class="list">
          {#each filteredParts as part}
            {@const joint = project.joints.find((j) => j.partId === part.id)}
            <div class="part-row" class:active={selected?.type === 'part' && selected.id === part.id}>
              <button class="part-main" onclick={() => select({ type: 'part', id: part.id })}>
                <span class="part-label">{part.name}</span>
                <span class="part-mass">{massG(part).toFixed(1)} g</span>
              </button>
              {#if joint}
                <button
                  class="eye joint-btn existing"
                  title="Editar joint"
                  aria-label={`Editar joint de ${part.name}`}
                  onclick={() => select({ type: 'joint', id: joint.id })}
                >
                  <Icon name="cube" size={13} />
                </button>
              {:else}
                <button
                  class="eye joint-btn"
                  title="Crear joint"
                  aria-label={`Crear joint para ${part.name}`}
                  onclick={() => addJoint(part.id)}
                >
                  <Icon name="plus" size={13} />
                </button>
              {/if}
              <button
                class="eye"
                aria-label={`${part.visible ? 'Ocultar' : 'Mostrar'} ${part.name}`}
                aria-pressed={part.visible}
                onclick={() => updatePart(part.id, { visible: !part.visible })}
              >
                <Icon name={part.visible ? 'eye' : 'eye-off'} size={15} />
              </button>
            </div>
          {/each}
          {#if !project.parts.length}
            <button class="add-line" onclick={() => stlInput.click()}><Icon name="upload" size={13} /> Importar STL</button>
          {:else if !filteredParts.length}
            <p class="empty-line">Sin coincidencias.</p>
          {/if}
        </div>
      </section>

      <section class="list-section">
        <div class="section-head"><span>Joints</span><b>{project.joints.length}</b></div>
        <div class="list">
          {#each project.joints as joint}
            <button
              class="row-line"
              class:active={selected?.type === 'joint' && selected.id === joint.id}
              onclick={() => select({ type: 'joint', id: joint.id })}
            >
              <span>{joint.name}</span>
              <span class="mono">{project.parts.find((p) => p.id === joint.partId)?.name ?? '—'}</span>
            </button>
          {/each}
          {#if !project.joints.length}
            <p class="empty-line">Selecciona una pieza y crea un joint.</p>
          {/if}
        </div>
      </section>

      <section class="list-section">
        <div class="section-head"><span>Electrónica</span><b>{project.components.length}</b></div>
        <div class="list">
          {#each project.components as component}
            <div class="part-row" class:active={selected?.type === 'component' && selected.id === component.id}>
              <button class="part-main" onclick={() => select({ type: 'component', id: component.id })}>
                <span class="part-label">{component.name}</span>
                <span class="part-mass">{component.kind.replace('_', ' ')}</span>
              </button>
              <button
                class="eye"
                aria-label={`${component.visible ? 'Ocultar' : 'Mostrar'} ${component.name}`}
                aria-pressed={component.visible}
                onclick={() => updateComponent(component.id, { visible: !component.visible })}
              >
                <Icon name={component.visible ? 'eye' : 'eye-off'} size={15} />
              </button>
            </div>
          {/each}
          {#if !project.components.length}
            <button class="add-line" onclick={() => setMode('electronics')}><Icon name="plus" size={13} /> Agregar componente</button>
          {/if}
        </div>
      </section>
    </aside>

    <section
      class="stage"
      class:drag-over={dragOver}
      role="application"
      aria-label="Mesa de trabajo"
      ondragover={(e) => { e.preventDefault(); dragOver = true; }}
      ondragleave={() => (dragOver = false)}
      ondrop={onDrop}
    >
      <div class="stage-view">
        <WorkbenchViewport
          bind:this={viewport}
          parts={project.parts}
          joints={project.joints}
          {pose}
          components={project.components}
          wires={project.wires}
          {selected}
          {pivotPick}
          onselect={select}
          onpivot={onPivotPick}
        />

        <div class="view-tools">
          <button onclick={() => viewport?.setView('iso')}>Iso</button>
          <button onclick={() => viewport?.setView('side')}>Lateral</button>
          <button onclick={() => viewport?.setView('front')}>Frontal</button>
          <button onclick={() => viewport?.setView('top')}>Superior</button>
          <button onclick={() => viewport?.fitView()} title="Encuadrar (F)"><Icon name="fit" size={13} /></button>
        </div>

        <div class="stage-meta">
          <span>mm</span><span>Z arriba</span>
          <span>{project.parts.length ? `${project.parts.length} ${project.parts.length === 1 ? 'malla' : 'mallas'}` : 'sin geometría'}</span>
        </div>

        {#if isEmpty}
          <div class="drop">
            <Icon name="cube" size={30} />
            <strong>Arrastra tus STL aquí</strong>
            <p>o importa un archivo para empezar. Se asume milímetros; puedes escalar cada pieza en el inspector.</p>
            <button class="primary" onclick={() => stlInput.click()}><Icon name="upload" size={14} /> Importar STL</button>
          </div>
        {/if}
      </div>

      <div class="timeline">
        <div class="transport">
          <button class="primary" onclick={() => (playing ? stop() : play())} disabled={!project.joints.length}>
            <Icon name={playing ? 'pause' : 'play'} size={13} /> {playing ? 'Detener' : 'Reproducir'}
          </button>
          <span class="time">{time.toFixed(2)} / {duration.toFixed(2)} s</span>
          <input
            class="scrub"
            type="range"
            min="0"
            max={duration}
            step="0.02"
            value={time}
            oninput={(e) => scrub(+e.currentTarget.value)}
            aria-label="Línea de tiempo"
          />
        </div>
        <div class="joint-strip">
          <span class="pose-label">Pose manual</span>
          {#each project.joints as joint}
            <label class="joint-slider">
              <span>{joint.name}</span>
              <input
                type="range"
                min={joint.min}
                max={joint.max}
                step="1"
                value={pose[joint.id] ?? joint.value}
                oninput={(e) => setJointValue(joint.id, +e.currentTarget.value)}
              />
              <b>{(pose[joint.id] ?? joint.value).toFixed(0)}°</b>
            </label>
          {/each}
          {#if !project.joints.length}
            <span class="muted">Sin joints: selecciona una pieza y crea uno.</span>
          {/if}
        </div>
      </div>
    </section>

    <aside class="panel right">
      {#if mode === 'model'}
        {#if selectedPart}
          <div class="section">
            <div class="panel-head"><span class="panel-title">Pieza</span><span class="kind">{selectedPart.metrics.triangles.toLocaleString('es')} tri</span></div>
            <input class="name-input" value={selectedPart.name} oninput={(e) => updatePart(selectedPart.id, { name: e.currentTarget.value })} aria-label="Nombre de la pieza" />
            <div class="field-row">
              <label>Material
                <select value={selectedPart.material} onchange={(e) => setPartMaterial(selectedPart.id, e.currentTarget.value)}>
                  {#each MATERIALS as mat}<option value={mat.id}>{mat.name}</option>{/each}
                </select>
              </label>
              <label>Densidad
                <input type="number" step="0.01" value={selectedPart.density} oninput={(e) => updatePart(selectedPart.id, { density: +e.currentTarget.value })} />
              </label>
              <label>Color
                <input type="color" value={`#${selectedPart.color.map((n) => n.toString(16).padStart(2, '0')).join('')}`} oninput={(e) => setPartColor(selectedPart.id, e.currentTarget.value)} />
              </label>
            </div>

            <div class="subhead">Transformación <em>posición mm</em></div>
            <div class="vec">
              {#each [0, 1, 2] as i}
                <NumField label={['X', 'Y', 'Z'][i]} value={selectedPart.transform.position[i]} onchange={(v) => setPartVec(selectedPart.id, 'position', i, v)} />
              {/each}
            </div>
            <div class="subhead">Rotación <em>°</em></div>
            <div class="vec">
              {#each [0, 1, 2] as i}
                <NumField label={['X', 'Y', 'Z'][i]} value={selectedPart.transform.rotation[i]} onchange={(v) => setPartVec(selectedPart.id, 'rotation', i, v)} />
              {/each}
            </div>
            <div class="subhead">Escala</div>
            <div class="vec">
              {#each [0, 1, 2] as i}
                <NumField label={['X', 'Y', 'Z'][i]} value={selectedPart.transform.scale[i]} step={0.1} onchange={(v) => setPartVec(selectedPart.id, 'scale', i, v)} />
              {/each}
            </div>

            <div class="data">
              <span>Masa</span><b>{massG(selectedPart).toFixed(2)} g</b>
              <span>Volumen</span><b>{(selectedPart.metrics.volumeMm3 / 1000).toFixed(2)} cm³</b>
              <span>Área</span><b>{(selectedPart.metrics.areaMm2 / 100).toFixed(1)} cm²</b>
              <span>Envolvente</span><b>{bboxSize(selectedPart).map((n) => n.toFixed(1)).join(' × ')} mm</b>
              <span>CoM</span><b>{selectedPart.metrics.comMm.map((n) => n.toFixed(1)).join(' / ')} mm</b>
              <span>Cerrada</span><b>{selectedPart.metrics.closed === null ? 'sin verificar' : selectedPart.metrics.closed ? 'sí' : 'no'}</b>
            </div>
            {#if selectedPart.metrics.closed === false}
              <p class="note">La malla tiene bordes abiertos; el volumen y la masa son aproximados.</p>
            {/if}

            <div class="row-actions">
              {#if jointOfPart}
                <button class="ghost small" onclick={openSelectedJoint}><Icon name="cube" size={13} /> Editar joint</button>
              {:else}
                <button class="ghost small" onclick={createJointForSelected}><Icon name="plus" size={13} /> Crear joint</button>
              {/if}
              <button class="danger small" onclick={deleteSelectedPart}><Icon name="trash" size={13} /> Eliminar</button>
            </div>
          </div>
        {:else if selectedJoint}
          <div class="section">
            <div class="panel-head"><span class="panel-title">Joint</span><span class="kind">revoluta</span></div>
            <input class="name-input" value={selectedJoint.name} oninput={(e) => updateJoint(selectedJoint.id, { name: e.currentTarget.value })} aria-label="Nombre del joint" />
            <p class="muted">Pieza: {project.parts.find((p) => p.id === selectedJoint.partId)?.name ?? '—'}</p>
            <label class="field">Padre
              <select value={selectedJoint.parentId ?? ''} onchange={(e) => updateJoint(selectedJoint.id, { parentId: e.currentTarget.value || null })}>
                <option value="">Mundo</option>
                {#each parentOptions as part}<option value={part.id}>{part.name}</option>{/each}
              </select>
            </label>
            <div class="field-row">
              <label>Eje
                <select value={selectedJoint.axis} onchange={(e) => setJointAxis(selectedJoint.id, e.currentTarget.value)}>
                  <option value="x">X</option><option value="y">Y</option><option value="z">Z</option>
                </select>
              </label>
              <label>Mín <input type="number" value={selectedJoint.min} oninput={(e) => updateJoint(selectedJoint.id, { min: +e.currentTarget.value })} /></label>
              <label>Máx <input type="number" value={selectedJoint.max} oninput={(e) => updateJoint(selectedJoint.id, { max: +e.currentTarget.value })} /></label>
            </div>
            <div class="subhead">Pivote <em>mundo, reposo</em></div>
            <div class="vec">
              {#each [0, 1, 2] as i}
                <NumField label={['X', 'Y', 'Z'][i]} value={selectedJoint.pivot[i]} onchange={(v) => setJointVec(selectedJoint.id, i, v)} />
              {/each}
            </div>
            <button class="ghost small" class:active={pivotPick !== null} onclick={beginPivotPick} title="Haz clic en la bisagra en el visor">
              <Icon name="cube" size={13} /> Elegir pivote en 3D
            </button>
            {#if pivotPick}
              <p class="note">Modo pivote activo: pon el joint en 0° y haz clic en la bisagra de la pieza en el visor.</p>
            {/if}
            <div class="data">
              <span>Valor actual</span><b>{(pose[selectedJoint.id] ?? selectedJoint.value).toFixed(0)}°</b>
              <span>Keyframes</span><b>{project.sequence.filter((k) => k.jointId === selectedJoint.id).length}</b>
            </div>
            <p class="note">El pivote se define en coordenadas del mundo en reposo. Si mueves la pieza después, ajusta el pivote.</p>
            <button class="danger small" onclick={() => deleteJoint(selectedJoint.id)}><Icon name="trash" size={13} /> Eliminar joint</button>
          </div>
        {:else if selectedComponent}
          <div class="section">
            <div class="panel-head"><span class="panel-title">Componente</span><span class="kind">{selectedComponent.kind.replace('_', ' ')}</span></div>
            <input class="name-input" value={selectedComponent.name} oninput={(e) => updateComponent(selectedComponent.id, { name: e.currentTarget.value })} aria-label="Nombre del componente" />
            <div class="subhead">Transformación</div>
            <div class="vec">
              {#each [0, 1, 2] as i}
                <NumField label={['X', 'Y', 'Z'][i]} value={selectedComponent.transform.position[i]} onchange={(v) => setComponentVec(selectedComponent.id, 'position', i, v)} />
              {/each}
            </div>
            <div class="vec">
              {#each [0, 1, 2] as i}
                <NumField label={['RX', 'RY', 'RZ'][i]} value={selectedComponent.transform.rotation[i]} onchange={(v) => setComponentVec(selectedComponent.id, 'rotation', i, v)} />
              {/each}
            </div>
            <div class="field-row">
              <label>Masa <input type="number" step="1" value={selectedComponent.props.massG ?? 0} oninput={(e) => setComponentMass(selectedComponent.id, +e.currentTarget.value)} /> g</label>
            </div>
            <div class="row-actions">
              <button class="danger small" onclick={() => deleteComponent(selectedComponent.id)}><Icon name="trash" size={13} /> Eliminar</button>
            </div>
          </div>
        {:else}
          <div class="section">
            <div class="panel-head"><span class="panel-title">Inspector</span><span class="kind">sin selección</span></div>
            <p class="empty-lede">Importa un STL o selecciona una pieza.</p>
            <ol class="steps">
              <li>Importa una malla.</li>
              <li>Revisa escala, material y masa.</li>
              <li>Crea un joint si la pieza se mueve.</li>
            </ol>
            <div class="data">
              <span>Piezas</span><b>{project.parts.length}</b>
              <span>Joints</span><b>{project.joints.length}</b>
              <span>Componentes</span><b>{project.components.length}</b>
              <span>Masa total</span><b>{totalMass.toFixed(1)} g</b>
            </div>
          </div>
        {/if}
      {:else if mode === 'system'}
        <div class="section">
          <div class="panel-head"><span class="panel-title">Sistema</span><span class="kind">en vivo</span></div>
          <p class="muted">Una sola vista: mecánica, electrónica y señales. Usa Reproducir en la barra inferior.</p>
          <div class="data">
            <span>Piezas</span><b>{project.parts.length}</b>
            <span>Joints</span><b>{project.joints.length}</b>
            <span>Componentes</span><b>{project.components.length}</b>
            <span>Cables</span><b>{project.wires.length}</b>
            <span>Masa</span><b>{totalMass.toFixed(1)} g</b>
          </div>
          {#if project.joints.length}
            <div class="subhead">Ángulos</div>
            <div class="live-list">
              {#each project.joints as joint}
                <div><span>{joint.name}</span><b>{(pose[joint.id] ?? joint.value).toFixed(0)}°</b></div>
              {/each}
            </div>
          {/if}
          {#if checks.length}
            <div class="subhead">Chequeos</div>
            {#each checks as check}
              <p class:error={check.level === 'error'} class:warning={check.level === 'warning'} class="check">{check.message}</p>
            {/each}
          {/if}
        </div>
      {:else if mode === 'electronics'}
        {#if selectedComponent}
          <div class="section">
            <div class="panel-head"><span class="panel-title">Componente</span><span class="kind">{selectedComponent.kind.replace('_', ' ')}</span></div>
            <input class="name-input" value={selectedComponent.name} oninput={(e) => updateComponent(selectedComponent.id, { name: e.currentTarget.value })} aria-label="Nombre del componente" />
            <div class="subhead">Posición <em>mm</em></div>
            <div class="vec">
              {#each [0, 1, 2] as i}
                <NumField label={['X', 'Y', 'Z'][i]} value={selectedComponent.transform.position[i]} onchange={(v) => setComponentVec(selectedComponent.id, 'position', i, v)} />
              {/each}
            </div>
            <div class="subhead">Rotación <em>°</em></div>
            <div class="vec">
              {#each [0, 1, 2] as i}
                <NumField label={['RX', 'RY', 'RZ'][i]} value={selectedComponent.transform.rotation[i]} onchange={(v) => setComponentVec(selectedComponent.id, 'rotation', i, v)} />
              {/each}
            </div>
            <div class="field-row">
              <label>Masa <input type="number" step="1" value={selectedComponent.props.massG ?? 0} oninput={(e) => setComponentMass(selectedComponent.id, +e.currentTarget.value)} /> g</label>
            </div>
            <button class="danger small" onclick={() => deleteComponent(selectedComponent.id)}><Icon name="trash" size={13} /> Eliminar</button>
          </div>
        {/if}
        <div class="section">
          <div class="panel-head"><span class="panel-title">Electrónica</span><span class="kind">{project.components.length} componentes</span></div>
          <div class="library-grid">
            {#each COMPONENT_KINDS as kind}
              <button onclick={() => addComponent(kind)}><Icon name="plus" size={13} /> {COMPONENT_PRESETS[kind].name}</button>
            {/each}
          </div>
          <p class="note">Los componentes son envolventes 3D con pines. La electrónica se modela a nivel de componente y red, no de PCB.</p>
        </div>
        <div class="section">
          <div class="panel-head"><span class="panel-title">Cables</span><span class="kind">{project.wires.length}</span></div>
          <div class="wire-form">
            <select bind:value={wireA} aria-label="Pin A"><option value="">Pin A</option>{#each allPins as pin}<option value={pin.id}>{pin.label}</option>{/each}</select>
            <select bind:value={wireB} aria-label="Pin B"><option value="">Pin B</option>{#each allPins as pin}<option value={pin.id}>{pin.label}</option>{/each}</select>
            <input bind:value={wireNet} placeholder="net" aria-label="Nombre de la red" />
            <button class="primary" onclick={addWire}><Icon name="plus" size={13} /> Conectar</button>
          </div>
          <div class="wire-list">
            {#each project.wires as wire}
              <div class="wire-row">
                <span>{pinLabel(wire.a)} → {pinLabel(wire.b)}</span>
                <span class="mono">{wire.net}</span>
                <button class="eye" onclick={() => deleteWire(wire.id)} aria-label="Eliminar cable"><Icon name="trash" size={13} /></button>
              </div>
            {/each}
          </div>
        </div>
        <div class="section">
          <div class="panel-head"><span class="panel-title">Chequeos</span><span class="kind">{checks.length}</span></div>
          {#if !checks.length}
            <p class="muted">Sin advertencias de alimentación.</p>
          {:else}
            {#each checks as check}
              <p class:error={check.level === 'error'} class:warning={check.level === 'warning'} class="check">{check.message}</p>
            {/each}
          {/if}
        </div>
      {:else if mode === 'program'}
        <div class="section">
          <div class="panel-head"><span class="panel-title">Programa</span><span class="kind">secuencia</span></div>
          <p class="muted">Los keyframes mueven los joints. No ejecuta Arduino: es una simulación de comportamiento. Para firmware real, Wokwi/AVR8js es la v2.</p>
          <div class="field-row">
            <label>Tiempo <input type="number" step="0.1" min="0" bind:value={newKeyTime} /></label>
            <button class="ghost small" onclick={() => project.joints[0] && addKeyframe(project.joints[0].id, newKeyTime)} disabled={!project.joints.length}>
              <Icon name="plus" size={13} /> Keyframe
            </button>
            <button class="ghost small" onclick={() => (playing ? stop() : play())} disabled={!project.joints.length}>
              <Icon name={playing ? 'pause' : 'play'} size={13} /> {playing ? 'Detener' : 'Reproducir'}
            </button>
          </div>
          <p class="note">El keyframe se agrega en el tiempo indicado con el ángulo actual. Edita la tabla para cambiar joint o valor.</p>
          <table class="keyframes">
            <thead><tr><th>t (s)</th><th>Joint</th><th>Valor</th><th></th></tr></thead>
            <tbody>
              {#each project.sequence as frame}
                <tr>
                  <td><input type="number" step="0.1" value={frame.time} oninput={(e) => updateKeyframe(frame.id, { time: +e.currentTarget.value })} /></td>
                  <td>
                    <select value={frame.jointId} onchange={(e) => updateKeyframe(frame.id, { jointId: e.currentTarget.value })}>
                      {#each project.joints as joint}<option value={joint.id}>{joint.name}</option>{/each}
                    </select>
                  </td>
                  <td><input type="number" value={frame.value} oninput={(e) => updateKeyframe(frame.id, { value: +e.currentTarget.value })} /></td>
                  <td><button class="eye" onclick={() => deleteKeyframe(frame.id)} aria-label="Eliminar keyframe"><Icon name="trash" size={13} /></button></td>
                </tr>
              {/each}
            </tbody>
          </table>
          {#if !project.sequence.length}<p class="empty-line">Sin keyframes. Agrega uno con el botón de arriba.</p>{/if}
        </div>
      {:else}
        <div class="section">
          <div class="panel-head"><span class="panel-title">Fabricación</span><span class="kind">BOM</span></div>
          <table class="bom">
            <thead><tr><th>Elemento</th><th>Tipo</th><th class="num">Masa</th></tr></thead>
            <tbody>
              {#each project.parts as part}
                <tr><td>{part.name}</td><td>{materialById(part.material).name}</td><td class="num">{massG(part).toFixed(1)} g</td></tr>
              {/each}
              {#each project.components as component}
                <tr><td>{component.name}</td><td>componente</td><td class="num">{(component.props.massG ?? 0).toFixed(1)} g</td></tr>
              {/each}
            </tbody>
          </table>
          <div class="data">
            <span>Masa total</span><b>{totalMass.toFixed(1)} g</b>
            <span>Piezas</span><b>{project.parts.length}</b>
            <span>Componentes</span><b>{project.components.length}</b>
          </div>
          <div class="stack">
            <button class="primary" onclick={exportBom}><Icon name="save" size={13} /> Exportar BOM CSV</button>
            <button class="ghost" onclick={() => exportStl('assembly')} disabled={!project.parts.length}><Icon name="save" size={13} /> Exportar ensamble STL</button>
            <button class="ghost" onclick={() => exportStl('selected')} disabled={selected?.type !== 'part'}><Icon name="save" size={13} /> Exportar pieza STL</button>
            <button class="ghost" onclick={screenshot}><Icon name="save" size={13} /> Captura PNG</button>
          </div>
          <p class="note">Anet ET4 / Cura / capa 0,2 mm / 3 paredes / 25 % relleno. La plataforma exporta STL; el G-code se genera en Cura. Las masas de componentes son estimadas: edítalas en el inspector si tienes datasheet.</p>
        </div>
      {/if}

      <div class="section project-section">
        <div class="panel-head"><span class="panel-title">Proyecto</span><span class="kind">.hl1proj</span></div>
        <label class="field">Autor <input bind:value={project.author} placeholder="tu nombre" /></label>
        <label class="field">Notas <textarea bind:value={project.notes} rows="2"></textarea></label>
      </div>
    </aside>
  </main>

  <footer class="statusbar">
    <span>mm</span>
    <span>Z arriba</span>
    <span class="status-message">{statusMsg || (selectedPart?.name ?? selectedJoint?.name ?? selectedComponent?.name ?? 'Sin selección')}</span>
    <span class="status-right">{totalMass.toFixed(1)} g</span>
    <span class="status-right">{errorCount} {errorCount === 1 ? 'error' : 'errores'}</span>
    <button class="help" onclick={() => (showHelp = true)} title="Atajos (?)"><Icon name="help" size={13} /> Atajos</button>
  </footer>
</div>

{#if showHelp}
  <!-- svelte-ignore a11y_click_events_have_key_events a11y_no_static_element_interactions -->
  <div class="modal-backdrop" role="presentation" onclick={() => (showHelp = false)}>
    <div class="modal" role="dialog" tabindex="-1" aria-modal="true" aria-labelledby="help-title" onclick={(e) => e.stopPropagation()}>
      <div class="modal-head">
        <h2 id="help-title">Atajos y flujo</h2>
        <button class="icon-btn" onclick={() => (showHelp = false)} aria-label="Cerrar ayuda"><Icon name="close" size={14} /></button>
      </div>
      <table class="shortcuts">
        <tbody>
          <tr><td><kbd>Ctrl</kbd> <kbd>I</kbd></td><td>Importar STL</td></tr>
          <tr><td><kbd>Ctrl</kbd> <kbd>S</kbd></td><td>Guardar proyecto</td></tr>
          <tr><td><kbd>Ctrl</kbd> <kbd>O</kbd></td><td>Abrir proyecto</td></tr>
          <tr><td><kbd>Espacio</kbd></td><td>Reproducir o detener</td></tr>
          <tr><td><kbd>F</kbd></td><td>Encuadrar</td></tr>
          <tr><td><kbd>Esc</kbd></td><td>Deseleccionar</td></tr>
          <tr><td><kbd>Supr</kbd></td><td>Eliminar selección</td></tr>
          <tr><td><kbd>?</kbd></td><td>Esta ayuda</td></tr>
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
    --warn: #b7791f;
    --viewport: #171a1e;
    --hover: #eef0f2;
    --hover-2: #f0f2f4;
    --input-bg: #ffffff;
    --sans: 'IBM Plex Sans', system-ui, -apple-system, 'Segoe UI', sans-serif;
    --mono: 'IBM Plex Mono', ui-monospace, SFMono-Regular, Menlo, monospace;
  }
  :global(html[data-theme='dark']) {
    --paper: #0f1216;
    --surface: #14191e;
    --panel: #171c21;
    --ink: #e6e9ec;
    --ink-2: #c2c9d0;
    --muted: #8b949d;
    --rule: #2a3138;
    --rule-strong: #3a434b;
    --accent: #f08c3a;
    --accent-2: #ffb07c;
    --accent-soft: #2a1a10;
    --ok: #4ade80;
    --bad: #f87171;
    --warn: #fbbf24;
    --viewport: #0b0e11;
    --hover: #20262b;
    --hover-2: #1d2328;
    --input-bg: #11161a;
  }
  :global(html), :global(body), :global(#app) { height: 100%; margin: 0; }
  :global(body) {
    background: var(--paper);
    color: var(--ink);
    font-family: var(--sans);
    font-size: 13px;
    line-height: 1.4;
    -webkit-font-smoothing: antialiased;
    overflow: hidden;
  }
  .app { height: 100vh; display: flex; flex-direction: column; min-height: 0; }
  button, input, textarea, select { font: inherit; color: inherit; }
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
  button:hover { background: var(--hover); border-color: var(--rule-strong); }
  button:focus-visible, input:focus-visible, textarea:focus-visible, select:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 1px;
  }
  button:disabled { color: #a6adb4; cursor: not-allowed; background: transparent; }
  button.primary { background: var(--accent); border-color: var(--accent); color: #fff; font-weight: 500; }
  button.primary:hover { background: var(--accent-2); border-color: var(--accent-2); }
  button.primary:disabled { background: var(--hover); border-color: var(--rule); color: var(--muted); }
  button.ghost { background: transparent; }
  button.small { height: 24px; font-size: 11.5px; }
  .icon-btn { width: 26px; padding: 0; justify-content: center; border-color: transparent; }

  header.topbar {
    height: 52px; flex: 0 0 52px; display: flex; align-items: center; gap: 18px;
    padding: 0 12px; background: var(--panel); border-bottom: 1px solid var(--rule-strong);
  }
  .brand { display: flex; align-items: center; gap: 9px; min-width: 190px; }
  .monogram { font: 600 12px var(--mono); letter-spacing: .04em; border: 1px solid var(--ink); border-radius: 2px; padding: 4px 5px; line-height: 1; }
  .brand-copy strong { display: block; font-size: 13px; font-weight: 600; line-height: 1.1; }
  .brand-copy small { display: block; font-size: 10.5px; color: var(--muted); }
  .project-field { display: flex; align-items: center; gap: 8px; flex: 1; min-width: 120px; max-width: 430px; }
  .project-field label { font-size: 10.5px; color: var(--muted); }
  .project-field input { flex: 1; min-width: 0; border: 0; border-bottom: 1px solid var(--rule); background: transparent; font-size: 13px; font-weight: 500; padding: 4px 1px; border-radius: 0; }
  .project-field input:focus { outline: none; border-bottom-color: var(--accent); }
  .file-actions { display: flex; gap: 5px; margin-left: auto; }

  .modebar { height: 36px; flex: 0 0 36px; display: flex; align-items: stretch; padding: 0 12px; background: var(--surface); border-bottom: 1px solid var(--rule); }
  .modes { display: flex; align-items: stretch; gap: 2px; }
  .modes button { border: 0; border-radius: 0; height: 100%; padding: 0 11px; color: var(--ink-2); background: transparent; border-bottom: 2px solid transparent; }
  .modes button:hover { background: var(--hover); }
  .modes button.active { color: var(--accent-2); border-bottom-color: var(--accent); font-weight: 500; }
  .summary { margin-left: auto; display: flex; gap: 12px; align-items: center; font-size: 10.5px; color: var(--muted); }
  .summary span { white-space: nowrap; }

  .workspace { flex: 1; min-height: 0; display: grid; grid-template-columns: 264px minmax(0, 1fr) 328px; }
  .panel { background: var(--panel); min-height: 0; overflow: auto; display: flex; flex-direction: column; }
  .left { border-right: 1px solid var(--rule-strong); overflow: hidden; }
  .right { border-left: 1px solid var(--rule-strong); }
  .list-section { border-bottom: 1px solid var(--rule); }
  .section-head { display: flex; align-items: center; gap: 7px; height: 32px; padding: 0 10px; border-bottom: 1px solid var(--rule); }
  .section-head span { font-size: 11.5px; font-weight: 600; }
  .section-head b { font: 10.5px var(--mono); color: var(--muted); margin-left: auto; }
  .search { width: 84px; height: 23px; border: 1px solid var(--rule); border-radius: 2px; padding: 0 6px; font-size: 11px; background: var(--surface); }
  .search:focus { background: var(--input-bg); border-color: var(--accent); outline: none; }
  .list { padding: 3px 0 5px; max-height: 252px; overflow: auto; }
  .part-row { display: flex; align-items: center; border-left: 2px solid transparent; padding-right: 4px; }
  .part-row:hover { background: var(--hover-2); }
  .part-row.active { background: var(--accent-soft); border-left-color: var(--accent); }
  .part-main { flex: 1; min-width: 0; height: 26px; border: 0; border-radius: 0; background: transparent; display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 0 6px 0 10px; text-align: left; }
  .part-main:hover { background: transparent; }
  .part-label { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12px; }
  .part-mass { font: 10.5px var(--mono); color: var(--muted); }
  .eye { width: 24px; height: 24px; border: 0; border-radius: 2px; padding: 0; justify-content: center; color: var(--muted); }
  .eye:hover { color: var(--ink); background: var(--hover); border: 0; }
  .joint-btn { color: var(--accent-2); }
  .joint-btn.existing { color: var(--muted); }
  .row-line { width: 100%; height: 26px; border: 0; border-radius: 0; display: flex; justify-content: space-between; gap: 8px; padding: 0 10px; font-size: 11.5px; text-align: left; border-left: 2px solid transparent; }
  .row-line:hover { background: var(--hover-2); }
  .row-line.active { background: var(--accent-soft); border-left-color: var(--accent); }
  .row-line .mono { font: 10px var(--mono); color: var(--muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .add-line { width: calc(100% - 16px); margin: 4px 8px; justify-content: flex-start; border-color: transparent; color: var(--accent-2); font-size: 11px; }
  .add-line:hover { border-color: var(--rule); background: var(--surface); }
  .empty-line { padding: 7px 10px; font-size: 11px; color: var(--muted); margin: 0; }

  .stage { display: flex; flex-direction: column; min-width: 0; min-height: 0; background: var(--viewport); }
  .stage.drag-over { outline: 2px solid var(--accent); outline-offset: -2px; }
  .stage-view { position: relative; flex: 1; min-height: 0; }
  .view-tools { position: absolute; top: 10px; left: 10px; display: flex; gap: 2px; z-index: 3; }
  .view-tools button { height: 24px; border: 1px solid #3a4148; border-radius: 2px; background: rgba(14, 17, 20, .82); color: #c7cdd3; font-size: 10.5px; padding: 0 7px; }
  .view-tools button:hover { background: #24292f; border-color: #5a636c; }
  .stage-meta { position: absolute; right: 10px; bottom: 10px; z-index: 3; display: flex; gap: 8px; border: 1px solid #3a4148; background: rgba(14, 17, 20, .72); padding: 3px 6px; font: 9.5px var(--mono); color: #9aa2aa; }
  .drop {
    position: absolute; inset: 0; display: grid; place-content: center; justify-items: center; gap: 7px;
    text-align: center; padding: 24px; color: #c7cdd3; pointer-events: none;
    background: rgba(23, 26, 30, .35);
  }
  .drop strong { font-size: 16px; font-weight: 600; }
  .drop p { max-width: 340px; margin: 0; color: #9aa2aa; font-size: 11.5px; line-height: 1.5; }
  .drop button { pointer-events: auto; margin-top: 4px; }

  .timeline { flex: 0 0 58px; display: flex; flex-direction: column; gap: 4px; padding: 6px 10px; background: var(--surface); border-top: 1px solid var(--rule-strong); }
  .transport { display: flex; align-items: center; gap: 9px; }
  .transport .time { font: 10px var(--mono); color: var(--muted); white-space: nowrap; }
  .scrub { flex: 1; accent-color: var(--accent); }
  .joint-strip { display: flex; gap: 14px; overflow-x: auto; align-items: center; min-height: 22px; }
  .pose-label { font-size: 10px; color: var(--muted); white-space: nowrap; }
  .joint-slider { display: grid; grid-template-columns: auto 90px 30px; gap: 5px; align-items: center; font-size: 10px; color: var(--muted); white-space: nowrap; }
  .joint-slider input { width: 90px; accent-color: var(--accent); }
  .joint-slider b { font: 10px var(--mono); color: var(--ink); text-align: right; }
  .muted { color: var(--muted); font-size: 11px; margin: 0; line-height: 1.45; }

  .section { padding: 10px 12px; border-bottom: 1px solid var(--rule); }
  .panel-head { display: flex; align-items: center; gap: 7px; margin-bottom: 7px; }
  .panel-title { font-size: 11.5px; font-weight: 600; }
  .kind { font: 10px var(--mono); color: var(--muted); margin-left: auto; border: 1px solid var(--rule); border-radius: 2px; padding: 1px 5px; }
  .name-input { width: 100%; border: 1px solid var(--rule); border-radius: 2px; padding: 5px 6px; font-size: 13px; font-weight: 500; margin-bottom: 4px; }
  .field-row { display: flex; gap: 8px; align-items: end; margin-top: 8px; flex-wrap: wrap; }
  .field-row label { display: flex; align-items: center; gap: 4px; font-size: 10.5px; color: var(--muted); white-space: nowrap; }
  .field-row input[type="number"] { width: 64px; height: 24px; border: 1px solid var(--rule); border-radius: 2px; padding: 0 5px; font: 11px var(--mono); }
  .field-row input[type="color"] { width: 34px; height: 24px; border: 1px solid var(--rule); border-radius: 2px; background: none; padding: 1px; }
  .field-row select, .field select { height: 24px; border: 1px solid var(--rule); border-radius: 2px; background: var(--input-bg); padding: 0 4px; font-size: 11px; }
  .subhead { display: flex; justify-content: space-between; font-size: 10.5px; color: var(--muted); margin: 10px 0 3px; border-bottom: 1px solid var(--rule); padding-bottom: 2px; }
  .subhead em { font-style: normal; font-family: var(--mono); }
  .vec { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 4px; }
  .data { display: grid; grid-template-columns: 1fr auto; gap: 4px 10px; margin: 9px 0; font-size: 11.5px; }
  .data span { color: var(--muted); }
  .data b { font: 11.5px var(--mono); font-weight: 500; text-align: right; }
  .row-actions { display: flex; gap: 5px; margin-top: 8px; flex-wrap: wrap; }
  .danger { border-color: #d9a3a3; color: var(--bad); }
  .danger:hover { background: #fbeaea; border-color: var(--bad); }
  .stack { display: grid; gap: 5px; margin-top: 8px; }
  .note { color: var(--muted); font-size: 10.5px; line-height: 1.45; margin: 9px 0 0; padding-left: 8px; border-left: 2px solid var(--rule); }
  .empty-lede { font-size: 12.5px; color: var(--ink-2); margin: 8px 0 4px; }
  .steps { margin: 8px 0; padding-left: 18px; font-size: 11.5px; color: var(--ink-2); line-height: 1.6; }
  .field { display: grid; gap: 3px; font-size: 10.5px; color: var(--muted); margin-top: 7px; }
  .field input, .field textarea { width: 100%; border: 1px solid var(--rule); border-radius: 2px; padding: 5px 6px; font-size: 12px; background: var(--input-bg); }
  table { width: 100%; border-collapse: collapse; font-size: 11px; }
  th, td { text-align: left; padding: 4px 3px; border-bottom: 1px solid var(--rule); }
  th { color: var(--muted); font-weight: 400; }
  td.num, th.num { text-align: right; font-family: var(--mono); white-space: nowrap; }
  tbody tr:hover { background: var(--surface); }
  .library-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 3px; }
  .library-grid button { justify-content: flex-start; font-size: 10.5px; height: 25px; padding: 0 5px; border-color: transparent; }
  .library-grid button:hover { border-color: var(--rule); background: var(--surface); }
  .wire-form { display: grid; grid-template-columns: 1fr; gap: 4px; }
  .wire-form select, .wire-form input { width: 100%; height: 25px; border: 1px solid var(--rule); border-radius: 2px; padding: 0 5px; font-size: 10.5px; background: var(--input-bg); }
  .wire-list { margin-top: 6px; }
  .wire-row { display: grid; grid-template-columns: 1fr auto 24px; gap: 6px; align-items: center; padding: 3px 0; border-bottom: 1px solid var(--rule); font-size: 10.5px; }
  .wire-row .mono { font: 9.5px var(--mono); color: var(--muted); }
  .check { font-size: 10.5px; line-height: 1.4; margin: 4px 0; padding-left: 7px; border-left: 2px solid var(--rule); color: var(--muted); }
  .check.error { border-left-color: var(--bad); color: var(--bad); }
  .check.warning { border-left-color: var(--warn); color: var(--warn); }
  .live-list { display: grid; gap: 2px; font-size: 11px; }
  .live-list div { display: flex; justify-content: space-between; }
  .live-list b { font: 10.5px var(--mono); }
  .keyframes input, .keyframes select { width: 100%; height: 23px; border: 1px solid var(--rule); border-radius: 2px; padding: 0 4px; font-size: 10.5px; }
  .keyframes th:nth-child(2), .keyframes td:nth-child(2) { width: 82px; }
  .keyframes select { min-width: 78px; }
  .project-section { margin-top: auto; }

  .statusbar {
    flex: 0 0 26px; display: flex; align-items: center; gap: 14px; padding: 0 10px;
    background: var(--surface); border-top: 1px solid var(--rule-strong);
    font: 10px var(--mono); color: var(--muted);
  }
  .status-message { color: var(--accent-2); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .status-right { margin-left: auto; }
  .help { border: 0; height: 20px; font-size: 10px; color: var(--muted); padding: 0 4px; }
  .help:hover { color: var(--ink); background: var(--hover); border: 0; }

  .modal-backdrop { position: fixed; inset: 0; background: rgba(27, 31, 35, .45); display: grid; place-items: center; z-index: 100; }
  .modal { width: 380px; max-width: calc(100vw - 32px); background: var(--panel); border: 1px solid var(--rule-strong); border-radius: 2px; box-shadow: 0 18px 48px rgba(0, 0, 0, .18); }
  .modal-head { display: flex; align-items: center; justify-content: space-between; padding: 8px 10px; border-bottom: 1px solid var(--rule); }
  .modal-head h2 { font-size: 13px; margin: 0; font-weight: 600; }
  .shortcuts td { padding: 6px 10px; border-bottom: 1px solid var(--rule); font-size: 11.5px; }
  .shortcuts td:first-child { width: 132px; white-space: nowrap; }
  kbd { font: 10px var(--mono); border: 1px solid var(--rule-strong); border-bottom-width: 2px; border-radius: 2px; padding: 1px 4px; background: var(--surface); color: var(--ink-2); }

  @media (max-width: 1120px) {
    .workspace { grid-template-columns: 232px minmax(0, 1fr) 292px; }
    .brand-copy small { display: none; }
  }
  @media (max-width: 900px) {
    :global(body) { overflow: auto; }
    .app { height: auto; min-height: 100vh; }
    .workspace { grid-template-columns: 1fr; }
    .left, .right { border: 0; border-top: 1px solid var(--rule-strong); max-height: 46vh; }
    .stage-view { min-height: 58vh; }
    .project-field { display: none; }
  }
  @media (prefers-reduced-motion: reduce) { * { transition: none !important; animation: none !important; } }
</style>
