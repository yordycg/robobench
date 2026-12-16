<script lang="ts">
  import { onMount } from 'svelte';
  import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';
  import WorkbenchViewport from './lib/WorkbenchViewport.svelte';
  import NumField from './lib/NumField.svelte';
  import TimelinePanel from './lib/TimelinePanel.svelte';
  import FabricationPanel from './lib/FabricationPanel.svelte';
  import PromptKitModal from './lib/PromptKitModal.svelte';
  import ArduinoPanel from './lib/ArduinoPanel.svelte';
  import Icon from './lib/Icon.svelte';
  import {
    BASE_PRINTERS,
    checkBedFit,
    loadCustomPrinters,
    parsePrinterJson,
    saveCustomPrinters,
    type PrinterProfile,
  } from './lib/printers';
  import {
    applyAssemblySpec,
    applyElectronicsSpec,
    applySystemSpec,
    parseAssemblyJson,
    parseBundleJson,
    parseElectronicsJson,
    parseSystemJson,
    type AssemblySpec,
  } from './lib/contracts';
  import { createStarterProject } from './lib/starter';
  import type { ImportResult, IterationBedIssue, PromptTab } from './lib/prompts';
  import { parseGcode, type ParsedGcode } from './lib/gcode';
  import {
    DEFAULT_PRINT_SETTINGS,
    isPrintableMaterial,
    slicePartsToGcode,
    type PrintSettings,
    type SliceScope,
  } from './lib/slicer';
  import {
    COMPONENT_PRESETS,
    MATERIALS,
    componentPreset,
    jointForPart,
    jointPartIds,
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
    analyzeCollisionSweep,
    bboxSize,
    checkCollisions,
    checkPower,
    computeMetrics,
    interpolatePose,
    massG,
    sequenceDuration,
    wouldCycle,
    type CollisionSweepResult,
  } from './lib/analysis';
  import {
    arrayBufferToBase64,
    createProject,
    defaultTransform,
    downloadBlob,
    downloadText,
    newId,
    parseProject,
    replacePartMesh,
    safeFileName,
    serializeProject,
  } from './lib/project2';
  import {
    createHistory,
    pushHistory,
    redoHistory,
    undoHistory,
    type HistoryState,
  } from './lib/history';

  type Mode = 'model' | 'electronics' | 'system' | 'fabrication';

  const MODES: [Mode, string][] = [
    ['model', 'Modelo'],
    ['electronics', 'Electrónica'],
    ['system', 'Sistema'],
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
  let history = $state<HistoryState>(createHistory(30));
  let mode = $state<Mode>('model');
  let pose = $state<Record<string, number>>({});
  let playing = $state(false);
  let loop = $state(true);
  let autoKey = $state(false);
  let time = $state(0);
  let statusMsg = $state('');
  let toastCanUndo = $state(false);
  let filter = $state('');
  let showHelp = $state(false);
  let helpTab = $state<'steps' | 'concepts' | 'shortcuts'>('steps');
  let showPromptKit = $state(false);
  let promptKitTab = $state<PromptTab>('model');
  let pendingAssembly = $state<AssemblySpec | null>(null);
  let showSaveModal = $state(false);
  let dirty = $state(false);
  let dragOver = $state(false);
  let leftCollapsed = $state(false);
  let rightCollapsed = $state(false);
  let timelineCollapsed = $state(false);
  let viewport = $state<WorkbenchViewport>();
  let projectInput: HTMLInputElement;
  let stlInput: HTMLInputElement;
  let raf = 0;
  let playStart = 0;
  let statusTimer: ReturnType<typeof setTimeout> | undefined;
  let lastHistoryStamp = 0;
  let lastHistoryTag = '';

  let wireA = $state('');
  let wireB = $state('');
  let wireNet = $state('sig');
  let pivotPick = $state<string | null>(null);
  let theme = $state<'light' | 'dark'>('dark');
  let booted = $state(false);
  let autosaveTimer: ReturnType<typeof setTimeout> | undefined;

  let printers = $state<PrinterProfile[]>([...BASE_PRINTERS, ...loadCustomPrinters()]);
  let selectedPrinterId = $state('anet-et4-pro');
  let printSettings = $state<PrintSettings>({ ...DEFAULT_PRINT_SETTINGS });
  let gcode = $state<ParsedGcode | null>(null);
  let gcodeSource = $state<'auto' | 'file' | null>(null);
  let gcodeRawText = $state('');
  let gcodeStep = $state(0);
  let gcodePlaying = $state(false);
  let gcodeSpeed = $state(20);
  let sliceScope = $state<SliceScope>('all');
  let gcodeRaf = 0;
  let collisionSweep = $state<CollisionSweepResult | null>(null);
  let collisionMargin = $state(0);
  let replaceStlInput = $state<HTMLInputElement | undefined>();
  let activePrinter = $derived(
    printers.find((p) => p.id === selectedPrinterId) ?? printers[0],
  );

  let canUndo = $derived(history.past.length > 0);
  let canRedo = $derived(history.future.length > 0);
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
    selectedPart ? jointForPart(project.joints, selectedPart.id) : null,
  );
  let parentOptions = $derived(
    selectedJoint
      ? (() => {
          const members = new Set(jointPartIds(selectedJoint));
          return project.parts.filter(
            (p) =>
              !members.has(p.id) &&
              jointForPart(project.joints, p.id) !== null &&
              ![...members].some((member) => wouldCycle(member, p.id, project.joints)),
          );
        })()
      : [],
  );
  let poseCollisions = $derived(
    checkCollisions(project.parts, project.joints, pose, { marginMm: collisionMargin }),
  );
  let collisionPartIds = $derived(
    [
      ...new Set([
        ...poseCollisions.flatMap((c) => [c.a, c.b]),
        ...(collisionSweep?.events.flatMap((e) => [e.a, e.b]) ?? []),
      ]),
    ],
  );
  let iterationBedIssues = $derived(
    project.parts
      .filter((part) => isPrintableMaterial(part.material))
      .map((part) => {
        const raw = bboxSize(part);
        const size: Vec3 = [
          raw[0] * part.transform.scale[0],
          raw[1] * part.transform.scale[1],
          raw[2] * part.transform.scale[2],
        ];
        const fit = checkBedFit(size, activePrinter);
        const status: IterationBedIssue['status'] = fit.fits
          ? 'fits'
          : fit.fitsRotated90
            ? 'rotated'
            : 'overflow';
        return {
          name: part.name,
          material: part.material,
          status,
          sizeMm: size,
          overflowMm: fit.overflowMm,
        } satisfies IterationBedIssue;
      }),
  );

  onMount(() => {
    try {
      const savedTheme =
        localStorage.getItem('robobench_theme') ?? localStorage.getItem('hl1_theme');
      if (savedTheme === 'dark' || savedTheme === 'light') theme = savedTheme;
    } catch {
      /* sin persistencia */
    }
    applyTheme(theme);
    try {
      const raw =
        localStorage.getItem('robobench_project') ?? localStorage.getItem('hl1_project');
      if (raw) {
        const restored = parseProject(raw);
        project = restored;
        pose = Object.fromEntries(restored.joints.map((j) => [j.id, j.value]));
        showStatus('Proyecto restaurado', false);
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
        localStorage.setItem('robobench_project', snapshot);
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
      localStorage.setItem('robobench_theme', theme);
    } catch {
      /* sin persistencia */
    }
  }

  function showStatus(message: string, allowUndo = false) {
    statusMsg = message;
    toastCanUndo = allowUndo && history.past.length > 0;
    if (statusTimer) clearTimeout(statusTimer);
    statusTimer = setTimeout(() => {
      if (statusMsg === message) {
        statusMsg = '';
        toastCanUndo = false;
      }
    }, 3000);
  }

  function recordUndo(label: string, coalesceKey?: string) {
    dirty = true;
    const now = performance.now();
    if (coalesceKey && coalesceKey === lastHistoryTag && now - lastHistoryStamp < 650) {
      lastHistoryStamp = now;
      return;
    }
    history = pushHistory(history, { label, project, selected });
    lastHistoryTag = coalesceKey ?? '';
    lastHistoryStamp = now;
  }

  function undo() {
    const result = undoHistory(history, { label: 'actual', project, selected });
    if (!result) return;
    stop();
    history = result.history;
    project = result.entry.project;
    selected = result.entry.selected;
    pose = Object.fromEntries(project.joints.map((j) => [j.id, j.value]));
    pivotPick = null;
    showStatus(`Deshecho: ${result.entry.label}`, false);
  }

  function redo() {
    const result = redoHistory(history, { label: 'actual', project, selected });
    if (!result) return;
    stop();
    history = result.history;
    project = result.entry.project;
    selected = result.entry.selected;
    pose = Object.fromEntries(project.joints.map((j) => [j.id, j.value]));
    pivotPick = null;
    showStatus(`Rehecho: ${result.entry.label}`, false);
  }

  function select(selection: Selection) {
    selected = selection;
    pivotPick = null;
    if (selection && rightCollapsed) rightCollapsed = false;
  }

  function setMode(next: Mode) {
    mode = next;
    if (rightCollapsed) rightCollapsed = false;
    if (next === 'system' && timelineCollapsed) timelineCollapsed = false;
  }

  function openPromptKit(tab?: PromptTab) {
    const projectEmpty =
      project.parts.length === 0 && project.joints.length === 0 && project.components.length === 0;
    promptKitTab = tab ?? (projectEmpty ? 'bundle' : 'model');
    showPromptKit = true;
  }

  function openHelp(tab: 'steps' | 'concepts' | 'shortcuts' = 'steps') {
    helpTab = tab;
    showHelp = true;
  }

  function loadStarter() {
    history = createHistory(30);
    project = createStarterProject();
    pose = Object.fromEntries(project.joints.map((j) => [j.id, j.value]));
    selected = { type: 'part', id: project.parts[0].id };
    mode = 'model';
    time = 0;
    playing = false;
    dirty = false;
    pivotPick = null;
    pendingAssembly = null;
    showStatus('Ejemplo guiado cargado: 2 piezas, 1 joint, servo y 3 s de secuencia');
    requestAnimationFrame(() => viewport?.fitView());
  }

  function applyPendingAssembly() {
    if (!pendingAssembly) return null;
    const result = applyAssemblySpec(project, pendingAssembly);
    project = result.project;
    pose = Object.fromEntries(project.joints.map((j) => [j.id, pose[j.id] ?? j.value]));
    if (result.complete) pendingAssembly = null;
    return result;
  }

  function importAssemblyJson(text: string): ImportResult {
    try {
      const spec = parseAssemblyJson(text);
      const preview = applyAssemblySpec(project, spec);
      if (preview.matchedParts === 0 && project.parts.length === 0) {
        pendingAssembly = spec;
        return {
          ok: true,
          message: `assembly.json válido (${spec.parts.length} piezas, ${spec.joints.length} joints). Importa ahora los STL listados; se aplicará automáticamente.`,
        };
      }
      recordUndo('Importar assembly.json');
      project = preview.project;
      pose = Object.fromEntries(project.joints.map((j) => [j.id, pose[j.id] ?? j.value]));
      if (preview.complete) {
        pendingAssembly = null;
        showStatus(
          `assembly.json aplicado: ${preview.matchedParts} piezas, ${preview.appliedJoints} joints`,
          true,
        );
        requestAnimationFrame(() => viewport?.fitView());
        return {
          ok: true,
          message: `assembly.json aplicado a ${preview.matchedParts} piezas y ${preview.appliedJoints} joints.`,
        };
      }
      pendingAssembly = spec;
      showStatus(`assembly.json parcial: faltan STL (${preview.missing.join(', ')})`, true);
      return {
        ok: true,
        message: `Aplicado a ${preview.matchedParts}/${preview.totalParts} piezas. Importa los STL que faltan (${preview.missing.join(', ')}) y se completará automáticamente.`,
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : 'assembly.json inválido';
      showStatus(message);
      return { ok: false, message };
    }
  }

  function importBundleJson(text: string): ImportResult {
    try {
      const bundle = parseBundleJson(text);
      let nextProject = project;
      const assemblyResult = applyAssemblySpec(nextProject, bundle.assembly);
      nextProject = assemblyResult.project;
      const notes: string[] = [];
      if (!assemblyResult.complete) {
        notes.push(
          `${assemblyResult.missing.length} STL pendiente(s): ${assemblyResult.missing.join(', ')}`,
        );
      }
      if (bundle.electronics) {
        nextProject = applyElectronicsSpec(nextProject, bundle.electronics).project;
      }
      let systemApplied = 0;
      if (bundle.system) {
        if (nextProject.joints.length === 0) {
          notes.push('system omitido: aún faltan joints (importa los STL y reimporta el bundle)');
        } else {
          const systemResult = applySystemSpec(nextProject, bundle.system);
          nextProject = systemResult.project;
          systemApplied = systemResult.keyframes.length;
        }
      }
      recordUndo('Importar bundle.json');
      pendingAssembly = assemblyResult.complete ? null : bundle.assembly;
      project = nextProject;
      pose = Object.fromEntries(project.joints.map((j) => [j.id, pose[j.id] ?? j.value]));
      collisionSweep = null;
      stopGcodePlay();
      if (project.components.length) {
        selected = { type: 'component', id: project.components[0].id };
      } else if (project.parts.length) {
        selected = { type: 'part', id: project.parts[0].id };
      }
      mode = bundle.system && systemApplied > 0 ? 'system' : bundle.electronics ? 'electronics' : 'model';
      if (mode === 'system' && timelineCollapsed) timelineCollapsed = false;
      if (rightCollapsed) rightCollapsed = false;
      const summary = `Bundle importado: ${assemblyResult.matchedParts}/${assemblyResult.totalParts} piezas, ${assemblyResult.appliedJoints} joints, ${project.components.length} componentes, ${systemApplied} keyframes`;
      showStatus(notes.length ? `${summary} · ${notes.join(' · ')}` : summary);
      requestAnimationFrame(() => viewport?.fitView());
      return {
        ok: true,
        message: `${summary}.${notes.length ? ` ${notes.join('. ')}.` : ''}`,
        expected: {
          parts: bundle.assembly.parts.length,
          joints: bundle.assembly.joints.length,
          components: bundle.electronics?.components.length ?? 0,
          keyframes: bundle.system?.keyframes.length ?? 0,
        },
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : 'bundle.json inválido';
      showStatus(message);
      return { ok: false, message };
    }
  }

  function importElectronicsJson(text: string): ImportResult {
    try {
      const spec = parseElectronicsJson(text);
      recordUndo('Importar electronics.json');
      const result = applyElectronicsSpec(project, spec);
      project = result.project;
      selected = result.components.length
        ? { type: 'component', id: result.components[0].id }
        : null;
      mode = 'electronics';
      if (rightCollapsed) rightCollapsed = false;
      showStatus(
        `Electrónica importada: ${result.components.length} componentes, ${result.wires.length} cables`,
        true,
      );
      requestAnimationFrame(() => viewport?.fitView());
      return {
        ok: true,
        message: `Electrónica importada: ${result.components.length} componentes y ${result.wires.length} cables.`,
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : 'electronics.json inválido';
      showStatus(message);
      return { ok: false, message };
    }
  }

  function importSystemJson(text: string): ImportResult {
    try {
      const spec = parseSystemJson(text);
      const result = applySystemSpec(project, spec);
      recordUndo('Importar system.json');
      project = result.project;
      stop();
      time = 0;
      pose = Object.fromEntries(project.joints.map((j) => [j.id, j.value]));
      mode = 'system';
      if (timelineCollapsed) timelineCollapsed = false;
      if (rightCollapsed) rightCollapsed = false;
      const jointCount = new Set(result.keyframes.map((k) => k.jointId)).size;
      showStatus(`Programa importado: ${result.keyframes.length} keyframes`, true);
      return {
        ok: true,
        message: `Programa importado: ${result.keyframes.length} keyframes sobre ${jointCount} joints.`,
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : 'system.json inválido';
      showStatus(message);
      return { ok: false, message };
    }
  }

  function importPrinterJson(text: string): ImportResult {
    try {
      const profile = parsePrinterJson(text);
      addCustomPrinter(profile);
      return {
        ok: true,
        message: `Impresora importada: ${profile.name} (${profile.buildVolume.join(' × ')} mm).`,
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : 'printer.json inválido';
      showStatus(message);
      return { ok: false, message };
    }
  }

  async function importFiles(files: FileList | File[]) {
    const list = Array.from(files).filter((f) => /\.stl$/i.test(f.name));
    if (!list.length) {
      showStatus('Solo se aceptan archivos .stl');
      return;
    }
    recordUndo('Importar STL');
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
      let assemblyNote = '';
      const pendingResult = applyPendingAssembly();
      if (pendingResult) {
        assemblyNote = pendingResult.complete
          ? ` · assembly.json aplicado (${pendingResult.appliedJoints} joints)`
          : ` · faltan STL: ${pendingResult.missing.join(', ')}`;
      }
      showStatus(
        `${imported} STL importado${imported === 1 ? '' : 's'}${assemblyNote}`,
        true,
      );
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

  function triggerReplaceStl() {
    replaceStlInput?.click();
  }

  async function onReplaceStlInput(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file || !selectedPart) return;
    const partId = selectedPart.id;
    const partName = selectedPart.name;
    try {
      const buffer = await file.arrayBuffer();
      const loader = new STLLoader();
      const geometry = loader.parse(buffer);
      const metrics = computeMetrics(geometry);
      geometry.dispose();
      recordUndo('Reemplazar STL');
      project.parts = project.parts.map((p) =>
        p.id === partId ? replacePartMesh(p, arrayBufferToBase64(buffer), metrics) : p,
      );
      collisionSweep = null;
      showStatus(
        `STL reemplazado en ${partName}: ${metrics.triangles.toLocaleString('es')} triángulos`,
        true,
      );
    } catch (err) {
      showStatus(`${file.name}: ${err instanceof Error ? err.message : 'STL inválido'}`);
    }
  }

  function runCollisionSweep() {
    if (!project.parts.length) {
      showStatus('Importa al menos una pieza primero');
      return;
    }
    if (!project.joints.length) {
      showStatus('Crea o importa al menos un joint para analizar colisiones');
      return;
    }
    const result = analyzeCollisionSweep(project.parts, project.joints, project.sequence, {
      marginMm: collisionMargin,
      stepS: 0.05,
    });
    collisionSweep = result;
    if (!result.events.length) {
      showStatus(
        `Sin colisiones en ${result.durationS.toFixed(1)} s (${result.sampleCount} muestras)`,
      );
    } else {
      showStatus(
        `${result.events.length} choque(s) detectado(s) en ${result.durationS.toFixed(1)} s`,
      );
    }
  }

  function updatePart(id: string, patch: Partial<Part>) {
    recordUndo('Editar pieza', `part:${id}`);
    project.parts = project.parts.map((p) => (p.id === id ? { ...p, ...patch } : p));
  }

  function setPartVec(
    id: string,
    key: 'position' | 'rotation' | 'scale',
    index: number,
    value: number,
  ) {
    recordUndo('Transformar pieza', `partvec:${id}:${key}`);
    project.parts = project.parts.map((p) => {
      if (p.id !== id) return p;
      const vec = [...p.transform[key]] as Vec3;
      vec[index] = value;
      return { ...p, transform: { ...p.transform, [key]: vec } };
    });
  }

  function setPartMaterial(id: string, materialId: string) {
    recordUndo('Cambiar material');
    const mat = materialById(materialId);
    project.parts = project.parts.map((p) =>
      p.id === id ? { ...p, material: mat.id, density: mat.density } : p,
    );
  }

  function setPartColor(id: string, hex: string) {
    recordUndo('Cambiar color', `partcolor:${id}`);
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
    recordUndo('Eliminar pieza');
    const removedJoints = project.joints.filter(
      (j) => jointPartIds(j).includes(id) || j.parentId === id,
    );
    const removedIds = new Set(removedJoints.map((j) => j.id));
    project.parts = project.parts.filter((p) => p.id !== id);
    project.joints = project.joints.filter((j) => !removedIds.has(j.id));
    project.sequence = project.sequence.filter((k) => !removedIds.has(k.jointId));
    pose = Object.fromEntries(
      Object.entries(pose).filter(([jointId]) => !removedIds.has(jointId)),
    );
    if (selected?.type === 'part' && selected.id === id) selected = null;
    showStatus('Pieza eliminada', true);
  }

  function addJoint(partId: string) {
    const part = project.parts.find((p) => p.id === partId);
    if (!part) return;
    const existing = jointForPart(project.joints, partId);
    if (existing) {
      selected = { type: 'joint', id: existing.id };
      return;
    }
    recordUndo('Crear joint');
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
    if (rightCollapsed) rightCollapsed = false;
    showStatus(`Joint "${joint.name}" creado`, true);
  }

  function updateJoint(id: string, patch: Partial<Joint>) {
    if (patch.parentId !== undefined && patch.parentId) {
      const joint = project.joints.find((j) => j.id === id);
      if (
        joint &&
        (jointPartIds(joint).includes(patch.parentId) ||
          jointPartIds(joint).some((member) =>
            wouldCycle(member, patch.parentId ?? null, project.joints),
          ))
      ) {
        showStatus('Ese padre crearía un ciclo');
        return;
      }
    }
    recordUndo('Editar joint', `joint:${id}`);
    project.joints = project.joints.map((j) => (j.id === id ? { ...j, ...patch } : j));
  }

  function setJointVec(id: string, index: number, value: number) {
    recordUndo('Ajustar pivote', `jointpiv:${id}`);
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
    recordUndo('Pivote desde 3D');
    project.joints = project.joints.map((j) =>
      j.id === selectedJoint!.id ? { ...j, pivot: rounded } : j,
    );
    pivotPick = null;
    showStatus('Pivote actualizado desde el 3D', true);
  }

  function deleteJoint(id: string) {
    recordUndo('Eliminar joint');
    pivotPick = null;
    project.joints = project.joints.filter((j) => j.id !== id);
    project.sequence = project.sequence.filter((k) => k.jointId !== id);
    pose = Object.fromEntries(Object.entries(pose).filter(([jointId]) => jointId !== id));
    if (selected?.type === 'joint' && selected.id === id) selected = null;
    showStatus('Joint eliminado', true);
  }

  function setJointValue(id: string, value: number) {
    playing = false;
    cancelAnimationFrame(raf);
    project.joints = project.joints.map((j) => (j.id === id ? { ...j, value } : j));
    pose = { ...pose, [id]: value };
    if (autoKey) {
      upsertKeyframe(id, time, value, true);
    }
  }

  function addComponent(kind: ComponentKind) {
    recordUndo('Agregar componente');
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
    showStatus(`${preset.name} agregado`, true);
    requestAnimationFrame(() => viewport?.fitView());
  }

  function updateComponent(id: string, patch: Partial<Component>) {
    recordUndo('Editar componente', `comp:${id}`);
    project.components = project.components.map((c) => (c.id === id ? { ...c, ...patch } : c));
  }

  function setComponentMass(id: string, massGVal: number) {
    recordUndo('Masa de componente', `compmass:${id}`);
    project.components = project.components.map((c) =>
      c.id === id ? { ...c, props: { ...c.props, massG: massGVal } } : c,
    );
  }

  function setComponentVec(
    id: string,
    key: 'position' | 'rotation' | 'scale',
    index: number,
    value: number,
  ) {
    recordUndo('Transformar componente', `compvec:${id}:${key}`);
    project.components = project.components.map((c) => {
      if (c.id !== id) return c;
      const vec = [...c.transform[key]] as Vec3;
      vec[index] = value;
      return { ...c, transform: { ...c.transform, [key]: vec } };
    });
  }

  function deleteComponent(id: string) {
    recordUndo('Eliminar componente');
    project.components = project.components.filter((c) => c.id !== id);
    project.wires = project.wires.filter((w) => !w.a.startsWith(`${id}:`) && !w.b.startsWith(`${id}:`));
    if (selected?.type === 'component' && selected.id === id) selected = null;
    showStatus('Componente eliminado', true);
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
    recordUndo('Conectar cable');
    project.wires = [
      ...project.wires,
      { id: newId('wire'), a: wireA, b: wireB, net: wireNet.trim() || 'sig' },
    ];
    wireA = '';
    wireB = '';
    showStatus('Cable agregado', true);
  }

  function deleteWire(id: string) {
    recordUndo('Eliminar cable');
    project.wires = project.wires.filter((w) => w.id !== id);
    showStatus('Cable eliminado', true);
  }

  function upsertKeyframe(jointId: string, at: number, value: number, silent = false) {
    const tRounded = Math.round(Math.max(0, at) * 20) / 20;
    const existing = project.sequence.find(
      (k) => k.jointId === jointId && Math.abs(k.time - tRounded) < 0.04,
    );
    if (existing) {
      recordUndo('Actualizar keyframe', `kf:${existing.id}`);
      project.sequence = project.sequence.map((k) =>
        k.id === existing.id ? { ...k, time: tRounded, value } : k,
      );
      if (!silent) showStatus(`Keyframe actualizado @ ${tRounded.toFixed(2)} s`, true);
    } else {
      recordUndo('Agregar keyframe', silent ? `autokf:${jointId}:${tRounded}` : undefined);
      const frame: Keyframe = {
        id: newId('frame'),
        time: tRounded,
        jointId,
        value,
      };
      project.sequence = [...project.sequence, frame];
      if (!silent) showStatus(`Keyframe @ ${tRounded.toFixed(2)} s`, true);
    }
  }

  function addKeyframe(jointId: string, at = time) {
    const joint = project.joints.find((j) => j.id === jointId);
    if (!joint) return;
    upsertKeyframe(jointId, at, pose[jointId] ?? joint.value, false);
  }

  function moveKeyframe(id: string, nextTime: number) {
    recordUndo('Mover keyframe', `kfmove:${id}`);
    const tRounded = Math.round(Math.max(0, nextTime) * 20) / 20;
    project.sequence = project.sequence.map((k) => (k.id === id ? { ...k, time: tRounded } : k));
    time = tRounded;
    pose = interpolatePose(project.joints, project.sequence, tRounded);
  }

  function updateKeyframe(id: string, patch: Partial<Keyframe>) {
    recordUndo('Editar keyframe', `kfedit:${id}`);
    project.sequence = project.sequence.map((k) => (k.id === id ? { ...k, ...patch } : k));
  }

  function deleteKeyframe(id: string) {
    recordUndo('Eliminar keyframe');
    project.sequence = project.sequence.filter((k) => k.id !== id);
    showStatus('Keyframe eliminado', true);
  }

  function play() {
    if (!project.joints.length) {
      showStatus('Crea un joint antes de reproducir');
      return;
    }
    if (!project.sequence.length) {
      showStatus('Agrega keyframes en el timeline para reproducir');
      return;
    }
    playing = true;
    const startOffset = time >= duration ? 0 : time;
    time = startOffset;
    playStart = performance.now() - startOffset * 1000;
    tick();
  }

  function stop() {
    playing = false;
    cancelAnimationFrame(raf);
  }

  function tick() {
    if (!playing) return;
    const now = performance.now();
    const elapsed = (now - playStart) / 1000;
    if (elapsed >= duration) {
      if (loop) {
        const total = Math.max(0.2, duration) + 0.35;
        const wrapped = elapsed % total;
        time = Math.min(duration, wrapped);
      } else {
        time = duration;
        pose = interpolatePose(project.joints, project.sequence, time);
        stop();
        return;
      }
    } else {
      time = elapsed;
    }
    pose = interpolatePose(project.joints, project.sequence, time);
    raf = requestAnimationFrame(tick);
  }

  function scrub(value: number) {
    stop();
    time = Math.max(0, value);
    pose = interpolatePose(project.joints, project.sequence, time);
  }

  function saveProject() {
    downloadText(`${safeFileName(project.name)}.roboproj`, serializeProject(project));
    dirty = false;
    showSaveModal = false;
    showStatus('Proyecto guardado (.roboproj)');
  }

  function openSaveModal() {
    showSaveModal = true;
  }

  async function loadProject(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    try {
      const loaded = parseProject(await file.text());
      history = createHistory(30);
      project = loaded;
      pose = Object.fromEntries(loaded.joints.map((j) => [j.id, j.value]));
      selected = null;
      time = 0;
      dirty = false;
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
      localStorage.removeItem('robobench_project');
      localStorage.removeItem('hl1_project');
    } catch {
      /* sin storage */
    }
    history = createHistory(30);
    project = createProject();
    pose = {};
    selected = null;
    time = 0;
    dirty = false;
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
    downloadText('RoboBench_BOM.csv', csv, 'text/csv');
    showStatus('BOM exportado');
  }

  function addCustomPrinter(profile: PrinterProfile) {
    const existingCustom = printers.find((p) => p.custom && p.id === profile.id);
    const baseConflict =
      !existingCustom && printers.some((p) => !p.custom && p.id === profile.id);
    const nextProfile = baseConflict
      ? { ...profile, id: `${profile.id}-custom` }
      : profile;
    printers = existingCustom
      ? printers.map((p) => (p.id === nextProfile.id ? nextProfile : p))
      : [...printers, nextProfile];
    saveCustomPrinters(printers);
    selectedPrinterId = nextProfile.id;
    showStatus(`Impresora agregada: ${nextProfile.name}`);
  }

  function updatePrinterProfile(patch: Partial<PrinterProfile>) {
    printers = printers.map((p) =>
      p.id === selectedPrinterId ? { ...p, ...patch } : p,
    );
    saveCustomPrinters(printers);
    if (gcodeSource === 'auto' && mode === 'fabrication') {
      sliceProjectToGcode(true);
    }
  }

  function updatePrintSettings(patch: Partial<PrintSettings>) {
    printSettings = { ...printSettings, ...patch };
    if (gcodeSource === 'auto' && mode === 'fabrication') {
      sliceProjectToGcode(true);
    }
  }

  function sliceProjectToGcode(silent = false, scope: SliceScope = sliceScope) {
    if (!project.parts.length) {
      if (!silent) showStatus('Importa al menos un STL primero');
      return;
    }
    const selectedId = selected?.type === 'part' ? selected.id : null;
    if (scope === 'selected') {
      const part = project.parts.find((p) => p.id === selectedId);
      if (!part) {
        if (!silent) showStatus('Selecciona una pieza en el visor para laminar');
        return;
      }
      if (!isPrintableMaterial(part.material)) {
        if (!silent) {
          showStatus(`${part.name} es ${materialById(part.material).name}: material no imprimible`);
        }
        return;
      }
    }
    stopGcodePlay();
    const result = slicePartsToGcode(
      project.parts,
      activePrinter,
      printSettings,
      { scope, selectedPartId: selectedId },
    );
    if (result.partCount === 0) {
      if (!silent) {
        showStatus(
          result.skippedNonPrintable.length
            ? 'Sin piezas imprimibles: materiales no imprimibles omitidos'
            : 'Sin piezas visibles para laminar',
        );
      }
      return;
    }
    gcode = result.parsed;
    gcodeRawText = result.gcodeText;
    gcodeSource = 'auto';
    gcodeStep = result.parsed.segments.length;
    if (!silent) {
      const partsLabel =
        result.partCount === 1 ? result.partNames[0] : `${result.partCount} piezas`;
      const skipped = result.skippedNonPrintable.length
        ? ` · ${result.skippedNonPrintable.length} no imprimible(s) omitida(s)`
        : '';
      showStatus(`STL laminado: ${partsLabel} · ${result.parsed.stats.layerCount} capas${skipped}`);
    }
  }

  function downloadCurrentGcode() {
    if (!gcode || !gcodeRawText) return;
    downloadText(gcode.fileName || 'RoboBench_modelo.gcode', gcodeRawText);
    showStatus(`G-code descargado: ${gcode.fileName}`);
  }

  async function loadGcodeFile(file: File) {
    try {
      stopGcodePlay();
      const text = await file.text();
      const parsed = parseGcode(text, file.name);
      gcode = parsed;
      gcodeRawText = text;
      gcodeSource = 'file';
      gcodeStep = parsed.segments.length;
      showStatus(`G-code cargado: ${file.name} (${parsed.stats.layerCount} capas)`);
    } catch (err) {
      showStatus(err instanceof Error ? err.message : 'No se pudo leer el G-code');
    }
  }

  function clearGcode() {
    stopGcodePlay();
    gcode = null;
    gcodeRawText = '';
    gcodeSource = null;
    gcodeStep = 0;
    showStatus('G-code limpiado');
  }

  $effect(() => {
    if (mode === 'fabrication' && project.parts.length > 0 && gcodeSource === null) {
      sliceProjectToGcode(true);
    }
  });

  function setGcodeStep(step: number) {
    if (!gcode) return;
    gcodeStep = Math.max(0, Math.min(gcode.segments.length, step));
  }

  function stopGcodePlay() {
    gcodePlaying = false;
    if (gcodeRaf) {
      cancelAnimationFrame(gcodeRaf);
      gcodeRaf = 0;
    }
  }

  function toggleGcodePlay() {
    if (!gcode || gcode.segments.length === 0) return;
    if (gcodePlaying) {
      stopGcodePlay();
      return;
    }
    if (gcodeStep >= gcode.segments.length) gcodeStep = 0;
    gcodePlaying = true;
    const tick = () => {
      if (!gcodePlaying || !gcode) return;
      const next = gcodeStep + Math.max(1, Math.round(gcodeSpeed));
      if (next >= gcode.segments.length) {
        gcodeStep = gcode.segments.length;
        stopGcodePlay();
        return;
      }
      gcodeStep = next;
      gcodeRaf = requestAnimationFrame(tick);
    };
    gcodeRaf = requestAnimationFrame(tick);
  }

  function handleKeys(event: KeyboardEvent) {
    const target = event.target as HTMLElement | null;
    const typing = target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName);

    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'z') {
      if (typing) return;
      event.preventDefault();
      if (event.shiftKey) redo();
      else undo();
      return;
    }
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'y') {
      if (typing) return;
      event.preventDefault();
      redo();
      return;
    }

    if (typing) {
      if (event.key === 'Escape') target?.blur();
      return;
    }
    if (event.key === 'Escape') {
      if (showPromptKit) showPromptKit = false;
      else if (showHelp) showHelp = false;
      else if (pivotPick) pivotPick = null;
      else selected = null;
      return;
    }
    if (showPromptKit) return;
    if (event.key === '?') {
      showHelp = !showHelp;
      if (showHelp) helpTab = 'shortcuts';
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
      if (showSaveModal) saveProject();
      else openSaveModal();
      return;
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

<div class="app" class:timeline-collapsed={timelineCollapsed || mode !== 'system'}>
  <!-- Full-Bleed 3D Viewport (L1) -->
  <main
    class="stage-full"
    class:drag-over={dragOver}
    role="application"
    aria-label="Mesa de trabajo"
    ondragover={(e) => { e.preventDefault(); dragOver = true; }}
    ondragleave={() => (dragOver = false)}
    ondrop={onDrop}
  >
    <WorkbenchViewport
      bind:this={viewport}
      parts={project.parts}
      joints={project.joints}
      {pose}
      components={project.components}
      wires={project.wires}
      {selected}
      {pivotPick}
      fabricationMode={mode === 'fabrication'}
      printer={activePrinter}
      {gcode}
      {gcodeStep}
      {collisionPartIds}
      onselect={select}
      onpivot={onPivotPick}
    />

    {#if isEmpty && mode !== 'fabrication'}
      <div class="drop">
        <Icon name="cube" size={30} />
        <strong>Tu ensamble empieza aquí</strong>
        <p>Prueba el ejemplo guiado, importa tus STL (mm, Z arriba) o pide piezas y JSON a una IA con el Prompt Kit.</p>
        <div class="drop-actions">
          <button class="primary" onclick={loadStarter}>
            <Icon name="cube" size={14} /> Cargar ejemplo guiado
          </button>
          <button onclick={() => stlInput.click()}>
            <Icon name="upload" size={14} /> Importar STL
          </button>
          <button class="ghost" onclick={() => openPromptKit('bundle')}>
            Abrir Prompt Kit (crear con IA)
          </button>
        </div>
      </div>
    {/if}
  </main>

  <!-- Floating Top Capsules (L1) -->
  <header class="hud-top">
    <div class="capsule cap-brand">
      <span class="dot" aria-hidden="true"></span>
      <span class="monogram" title="RoboBench">RB</span>
      <input
        class="proj-input"
        bind:value={project.name}
        spellcheck="false"
        aria-label="Nombre del proyecto"
        title="Nombre del proyecto"
      />
      <div class="sep"></div>
      <button class="ghost small" onclick={undo} disabled={!canUndo} title="Deshacer (Ctrl/Cmd+Z)">
        ↶
      </button>
      <button class="ghost small" onclick={redo} disabled={!canRedo} title="Rehacer (Ctrl/Cmd+Shift+Z)">
        ↷
      </button>
    </div>

    <nav class="capsule cap-modes" aria-label="Modos de trabajo">
      {#each MODES as [id, label]}
        <button class="mode-pill" class:active={mode === id} onclick={() => setMode(id)}>{label}</button>
      {/each}
    </nav>

    <div class="capsule cap-actions">
      <button class="ghost small" onclick={() => stlInput.click()} title="Importar STL (Ctrl/Cmd+I)">
        <Icon name="upload" size={13} /> <span class="lbl">STL</span>
      </button>
      <button class="ghost small" onclick={() => projectInput.click()} title="Abrir proyecto .roboproj / .hl1proj (Ctrl/Cmd+O)">
        <Icon name="folder" size={13} /> <span class="lbl">Abrir</span>
      </button>
      <button class={dirty ? 'primary small' : 'ghost small'} onclick={openSaveModal} title="Guardar proyecto (Ctrl/Cmd+S)">
        <Icon name="save" size={13} /> <span class="lbl">Guardar{dirty ? ' •' : ''}</span>
      </button>
      <button class="ghost small" onclick={() => openPromptKit()} title="Prompt Kit: generar piezas, electrónica, programa o impresoras con IA">
        <Icon name="grid" size={13} /> <span class="lbl">Prompt Kit</span>
      </button>
      <button class="ghost small" onclick={newProject} title="Nuevo proyecto">
        <Icon name="plus" size={13} />
      </button>
      <button class="ghost small" onclick={toggleTheme} title="Cambiar tema claro/oscuro" aria-label="Cambiar tema">
        <Icon name={theme === 'light' ? 'moon' : 'sun'} size={13} />
      </button>
      <button class="ghost small" onclick={() => openHelp('steps')} title="Ayuda y primeros pasos (?)" aria-label="Ayuda">
        <Icon name="help" size={13} />
      </button>
      <input bind:this={projectInput} type="file" accept=".roboproj,.hl1proj,.json,application/json" hidden onchange={loadProject} />
      <input bind:this={stlInput} type="file" accept=".stl,model/stl,application/sla" multiple hidden onchange={onStlInput} />
    </div>
  </header>

  <!-- Centered Compact Viewport Camera Tools -->
  <div class="view-tools">
    <button onclick={() => viewport?.setView('iso')}>Iso</button>
    <button onclick={() => viewport?.setView('side')}>Lateral</button>
    <button onclick={() => viewport?.setView('front')}>Frontal</button>
    <button onclick={() => viewport?.setView('top')}>Superior</button>
    <button onclick={() => viewport?.fitView()} title="Encuadrar (F)"><Icon name="fit" size={12} /></button>
  </div>

  <!-- Left Floating Capsule: Parts, Joints, Electronics -->
  <aside class="hud-left" class:collapsed={leftCollapsed}>
    {#if leftCollapsed}
      <button class="collapse-chip" onclick={() => (leftCollapsed = false)} title="Mostrar árbol de escena">
        ▸ Escena ({project.parts.length})
      </button>
    {:else}
      <div class="capsule panel-card">
        <div class="card-bar">
          <span>Escena</span>
          <span class="mono-meta">{project.parts.length}p · {project.joints.length}j</span>
          <button class="icon-btn" onclick={() => (leftCollapsed = true)} aria-label="Colapsar escena" title="Colapsar">◂</button>
        </div>

        <div class="panel-scroll">
          <section class="list-section">
            <div class="section-head">
              <span>Piezas</span>
              <b>{project.parts.length}</b>
              <input class="search" type="search" placeholder="Filtrar" aria-label="Filtrar piezas" bind:value={filter} />
            </div>
            <div class="list">
              {#each filteredParts as part}
                {@const joint = jointForPart(project.joints, part.id)}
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
                    <Icon name={part.visible ? 'eye' : 'eye-off'} size={14} />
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
                  <span class="mono-deg">{(pose[joint.id] ?? joint.value).toFixed(0)}°</span>
                </button>
              {/each}
              {#if !project.joints.length}
                <p class="empty-line">Selecciona una pieza y pulsa +.</p>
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
                    <Icon name={component.visible ? 'eye' : 'eye-off'} size={14} />
                  </button>
                </div>
              {/each}
              {#if !project.components.length}
                <button class="add-line" onclick={() => setMode('electronics')}><Icon name="plus" size={13} /> Agregar componente</button>
              {/if}
            </div>
          </section>
        </div>
      </div>
    {/if}
  </aside>

  <!-- Right Floating Capsule: Contextual Inspector -->
  <aside class="hud-right" class:collapsed={rightCollapsed}>
    {#if rightCollapsed}
      <button class="collapse-chip" onclick={() => (rightCollapsed = false)} title="Mostrar inspector">
        ◂ Inspector
      </button>
    {:else}
      <div class="capsule panel-card">
        <div class="card-bar">
          <span>Inspector</span>
          <span class="mono-meta">hist:{history.past.length}</span>
          <button class="icon-btn" onclick={() => (rightCollapsed = true)} aria-label="Colapsar inspector" title="Colapsar">▸</button>
        </div>

        <div class="panel-scroll">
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

                <input
                  bind:this={replaceStlInput}
                  type="file"
                  accept=".stl,model/stl,application/sla"
                  hidden
                  onchange={onReplaceStlInput}
                />
                <div class="row-actions">
                  {#if jointOfPart}
                    <button class="ghost small" onclick={openSelectedJoint}><Icon name="cube" size={13} /> Editar joint</button>
                  {:else}
                    <button class="primary small" onclick={createJointForSelected}><Icon name="plus" size={13} /> Crear joint</button>
                  {/if}
                  <button class="ghost small" onclick={triggerReplaceStl} title="Sustituir la malla STL conservando id, material, joints y keyframes">
                    <Icon name="upload" size={13} /> Reemplazar STL
                  </button>
                  <button class="danger small" onclick={deleteSelectedPart}><Icon name="trash" size={13} /> Eliminar</button>
                </div>
              </div>
            {:else if selectedJoint}
              <div class="section">
                <div class="panel-head"><span class="panel-title">Joint</span><span class="kind">revoluta</span></div>
                <input class="name-input" value={selectedJoint.name} oninput={(e) => updateJoint(selectedJoint.id, { name: e.currentTarget.value })} aria-label="Nombre del joint" />
                <p class="muted">
                  Piezas ({jointPartIds(selectedJoint).length}):
                  {jointPartIds(selectedJoint)
                    .map((id) => project.parts.find((p) => p.id === id)?.name ?? id)
                    .join(', ')}
                </p>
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
                <label class="field">
                  Ángulo actual: <b class="mono-deg">{(pose[selectedJoint.id] ?? selectedJoint.value).toFixed(0)}°</b>
                  <input
                    class="range-ctrl"
                    type="range"
                    min={selectedJoint.min}
                    max={selectedJoint.max}
                    step="1"
                    value={pose[selectedJoint.id] ?? selectedJoint.value}
                    oninput={(e) => setJointValue(selectedJoint.id, +e.currentTarget.value)}
                  />
                </label>
                <div class="subhead">Pivote <em>mundo, reposo</em></div>
                <div class="vec">
                  {#each [0, 1, 2] as i}
                    <NumField label={['X', 'Y', 'Z'][i]} value={selectedJoint.pivot[i]} onchange={(v) => setJointVec(selectedJoint.id, i, v)} />
                  {/each}
                </div>
                <div class="row-actions">
                  <button class="ghost small" class:active-teal={pivotPick !== null} onclick={beginPivotPick} title="Haz clic en la bisagra en el visor">
                    <Icon name="cube" size={13} /> Elegir pivote 3D
                  </button>
                  <button class="ghost small" onclick={() => addKeyframe(selectedJoint.id, time)}>
                    <Icon name="plus" size={13} /> Key @ {time.toFixed(1)}s
                  </button>
                </div>
                {#if pivotPick}
                  <p class="note">Modo pivote activo: pon el joint en 0° y haz clic en la bisagra de la pieza en el visor.</p>
                {/if}
                <div class="data">
                  <span>Keyframes</span><b>{project.sequence.filter((k) => k.jointId === selectedJoint.id).length}</b>
                </div>
                <button class="danger small" onclick={() => deleteJoint(selectedJoint.id)}><Icon name="trash" size={13} /> Eliminar joint</button>
              </div>
            {:else if selectedComponent}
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
                <div class="row-actions">
                  <button class="danger small" onclick={() => deleteComponent(selectedComponent.id)}><Icon name="trash" size={13} /> Eliminar</button>
                </div>
              </div>
            {:else}
              <div class="section">
                <div class="panel-head"><span class="panel-title">Resumen</span><span class="kind">sin selección</span></div>
                <p class="empty-lede">Importa un STL o selecciona una pieza.</p>
                <ol class="steps">
                  <li>Importa una malla (.stl).</li>
                  <li>Revisa escala, material y masa.</li>
                  <li>Crea un joint y anima en el timeline inferior.</li>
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
              <p class="muted">Una sola vista: mecánica, electrónica y señales. Usa el timeline inferior para reproducir.</p>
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
                    <div><span>{joint.name}</span><b class="mono-deg">{(pose[joint.id] ?? joint.value).toFixed(0)}°</b></div>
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
            <div class="section">
              <div class="panel-head"><span class="panel-title">Movimiento y programa</span><span class="kind">{project.sequence.length} claves</span></div>
              <div class="data">
                <span>Duración</span><b>{duration.toFixed(2)} s</b>
                <span>Loop</span><b>{loop ? 'activo' : 'desactivado'}</b>
                <span>Auto-key</span><b>{autoKey ? 'activo' : 'manual'}</b>
              </div>
              {#if project.joints.length}
                <div class="subhead">Grabar clave en {time.toFixed(2)}s</div>
                <div class="stack">
                  {#each project.joints as joint}
                    <button class="ghost small" onclick={() => addKeyframe(joint.id, time)}>
                      <Icon name="plus" size={12} /> Clave {joint.name} ({(pose[joint.id] ?? joint.value).toFixed(0)}°)
                    </button>
                  {/each}
                </div>
              {/if}
            </div>
            <div class="section">
              <div class="panel-head">
                <span class="panel-title">Colisiones cinemáticas</span>
                <span class="kind">{collisionSweep ? `${collisionSweep.events.length} evento(s)` : `${poseCollisions.length} en pose`}</span>
              </div>
              <div class="field-row">
                <label>Margen (mm)
                  <input
                    type="number"
                    min="0"
                    step="0.5"
                    value={collisionMargin}
                    oninput={(e) => (collisionMargin = Math.max(0, Number(e.currentTarget.value) || 0))}
                  />
                </label>
              </div>
              <button class="primary small" onclick={runCollisionSweep}>
                <Icon name="cube" size={13} /> Analizar colisiones en secuencia
              </button>
              {#if poseCollisions.length}
                <div class="subhead">Pose actual</div>
                {#each poseCollisions as hit}
                  <p class="check error">{hit.aName} ↔ {hit.bName} · {hit.penetrationMm.toFixed(1)} mm</p>
                {/each}
              {:else}
                <p class="muted">Sin choques en la pose actual.</p>
              {/if}
              {#if collisionSweep}
                <div class="subhead">Barrido 0–{collisionSweep.durationS.toFixed(1)} s</div>
                {#if !collisionSweep.events.length}
                  <p class="muted">Sin colisiones en {collisionSweep.sampleCount} muestras.</p>
                {:else}
                  {#each collisionSweep.events as ev}
                    <p class="check error">
                      {ev.aName} ↔ {ev.bName} · t={ev.firstTime.toFixed(2)} s · máx {ev.maxPenetrationMm.toFixed(1)} mm · {Object.entries(ev.jointAngles)
                        .map(([id, deg]) => `${project.joints.find((j) => j.id === id)?.name ?? id}=${deg.toFixed(0)}°`)
                        .join(' · ')}
                    </p>
                  {/each}
                {/if}
              {/if}
            </div>
            <ArduinoPanel {project} onStatus={showStatus} />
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
              <div class="panel-head"><span class="panel-title">Electrónica</span><span class="kind">{project.components.length} comp</span></div>
              <div class="library-grid">
                {#each COMPONENT_KINDS as kind}
                  <button onclick={() => addComponent(kind)}><Icon name="plus" size={12} /> {COMPONENT_PRESETS[kind].name}</button>
                {/each}
              </div>
            </div>
            <div class="section">
              <div class="panel-head"><span class="panel-title">Cables</span><span class="kind">{project.wires.length}</span></div>
              <div class="wire-form">
                <select bind:value={wireA} aria-label="Pin A"><option value="">Pin A</option>{#each allPins as pin}<option value={pin.id}>{pin.label}</option>{/each}</select>
                <select bind:value={wireB} aria-label="Pin B"><option value="">Pin B</option>{#each allPins as pin}<option value={pin.id}>{pin.label}</option>{/each}</select>
                <input bind:value={wireNet} placeholder="net" aria-label="Nombre de la red" />
                <button class="primary small" onclick={addWire}><Icon name="plus" size={12} /> Conectar</button>
              </div>
              <div class="wire-list">
                {#each project.wires as wire}
                  <div class="wire-row">
                    <span>{pinLabel(wire.a)} → {pinLabel(wire.b)}</span>
                    <span class="mono">{wire.net}</span>
                    <button class="eye" onclick={() => deleteWire(wire.id)} aria-label="Eliminar cable"><Icon name="trash" size={12} /></button>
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
            <ArduinoPanel {project} onStatus={showStatus} />
          {:else}
            <FabricationPanel
              parts={project.parts}
              components={project.components}
              {selected}
              {totalMass}
              {printers}
              {selectedPrinterId}
              {printSettings}
              {gcode}
              {gcodeSource}
              {gcodeStep}
              {gcodePlaying}
              {gcodeSpeed}
              {sliceScope}
              onSelectPrinter={(id) => (selectedPrinterId = id)}
              onAddPrinter={addCustomPrinter}
              onUpdatePrinter={updatePrinterProfile}
              onUpdatePrintSettings={updatePrintSettings}
              onSliceScopeChange={(s) => (sliceScope = s)}
              onSliceProject={(scope) => {
                sliceScope = scope;
                sliceProjectToGcode(false, scope);
              }}
              onDownloadGcode={downloadCurrentGcode}
              onLoadGcode={loadGcodeFile}
              onClearGcode={clearGcode}
              onStepChange={setGcodeStep}
              onTogglePlay={toggleGcodePlay}
              onSpeedChange={(s) => (gcodeSpeed = s)}
              onExportBom={exportBom}
              onExportStl={exportStl}
              onScreenshot={screenshot}
            />
          {/if}
        </div>
      </div>
    {/if}
  </aside>

  <!-- Floating Toast with Undo (F0-52) -->
  {#if statusMsg}
    <div class="toast-float" role="status" aria-live="polite">
      <span>{statusMsg}</span>
      {#if toastCanUndo}
        <button class="toast-undo" onclick={undo}>Deshacer</button>
      {/if}
    </div>
  {/if}

  <!-- Bottom Floating Capsule: Timeline + Integrated Status (F0-53) -->
  <div class="hud-bottom">
    {#if mode === 'system'}
      <TimelinePanel
        joints={project.joints}
        sequence={project.sequence}
        {pose}
        selectedJointId={selectedJoint?.id ?? null}
        {time}
        {duration}
        {playing}
        {loop}
        {autoKey}
        collapsed={timelineCollapsed}
        onPlayToggle={() => (playing ? stop() : play())}
        onLoopToggle={() => (loop = !loop)}
        onAutoKeyToggle={() => (autoKey = !autoKey)}
        onScrub={scrub}
        onAddKeyframe={addKeyframe}
        onMoveKeyframe={moveKeyframe}
        onUpdateKeyframe={updateKeyframe}
        onDeleteKeyframe={deleteKeyframe}
        onSetJointValue={setJointValue}
        onToggleCollapse={() => (timelineCollapsed = !timelineCollapsed)}
      />
    {/if}
    <div class="mini-status">
      <span>mm · Z arriba</span>
      <span>{project.parts.length} piezas · {project.joints.length} joints</span>
      <span>{totalMass.toFixed(1)} g</span>
      <span class:err-txt={errorCount > 0}>{errorCount} {errorCount === 1 ? 'error' : 'errores'}</span>
      <span class="ok-txt">● autoguardado</span>
    </div>
  </div>
</div>

{#if showSaveModal}
  <!-- svelte-ignore a11y_click_events_have_key_events a11y_no_static_element_interactions -->
  <div class="modal-backdrop" role="presentation" onclick={() => (showSaveModal = false)}>
    <div class="modal save-modal" role="dialog" tabindex="-1" aria-modal="true" aria-labelledby="save-title" onclick={(e) => e.stopPropagation()}>
      <div class="modal-head">
        <h2 id="save-title">Guardar proyecto (.roboproj)</h2>
        <button class="icon-btn" onclick={() => (showSaveModal = false)} aria-label="Cerrar"><Icon name="close" size={14} /></button>
      </div>
      <form onsubmit={(e) => { e.preventDefault(); saveProject(); }}>
        <label class="field">
          Nombre del proyecto
          <input bind:value={project.name} placeholder="RoboBench — Mi robot" required />
        </label>
        <label class="field">
          Autor
          <input bind:value={project.author} placeholder="tu nombre o equipo" />
        </label>
        <label class="field">
          Notas técnicas
          <textarea bind:value={project.notes} rows="3" placeholder="Supuestos, tolerancias, versión de firmware o impresora..."></textarea>
        </label>
        <div class="data">
          <span>Contenido</span><b>{project.parts.length} piezas · {project.joints.length} joints · {project.components.length} comp.</b>
          <span>Masa estimada</span><b>{totalMass.toFixed(1)} g</b>
          <span>Impresora activa</span><b>{activePrinter.name}</b>
        </div>
        <div class="row-actions modal-actions">
          <button type="button" class="ghost small" onclick={() => (showSaveModal = false)}>Cancelar</button>
          <button type="submit" class="primary small"><Icon name="save" size={12} /> Descargar .roboproj</button>
        </div>
      </form>
    </div>
  </div>
{/if}

{#if showHelp}
  <!-- svelte-ignore a11y_click_events_have_key_events a11y_no_static_element_interactions -->
  <div class="modal-backdrop" role="presentation" onclick={() => (showHelp = false)}>
    <div class="modal help-modal" role="dialog" tabindex="-1" aria-modal="true" aria-labelledby="help-title" onclick={(e) => e.stopPropagation()}>
      <div class="modal-head">
        <h2 id="help-title">Ayuda y flujo</h2>
        <button class="icon-btn" onclick={() => (showHelp = false)} aria-label="Cerrar ayuda"><Icon name="close" size={14} /></button>
      </div>
      <div class="modal-tabs" role="tablist" aria-label="Secciones de ayuda">
        <button class="modal-tab" class:active={helpTab === 'steps'} role="tab" aria-selected={helpTab === 'steps'} onclick={() => (helpTab = 'steps')}>Primeros pasos</button>
        <button class="modal-tab" class:active={helpTab === 'concepts'} role="tab" aria-selected={helpTab === 'concepts'} onclick={() => (helpTab = 'concepts')}>Conceptos básicos</button>
        <button class="modal-tab" class:active={helpTab === 'shortcuts'} role="tab" aria-selected={helpTab === 'shortcuts'} onclick={() => (helpTab = 'shortcuts')}>Atajos</button>
      </div>
      <div class="help-body">
        {#if helpTab === 'steps'}
          <ol class="steps-list">
            <li><b>Elige punto de partida:</b> pulsa <em>Cargar ejemplo guiado</em>, importa tus STL o abre el <em>Prompt Kit</em> para pedir piezas y <code>assembly.json</code> a una IA.</li>
            <li><b>Revisa el modelo:</b> cada pieza se importa en mm; ajusta material, color, escala y posición en el inspector.</li>
            <li><b>Crea joints:</b> selecciona una pieza, pulsa + en Escena o Crear joint; define padre, eje X/Y/Z, rango mín/máx y pivote (o elige el pivote en 3D).</li>
            <li><b>Agrega electrónica:</b> en modo Electrónica añade Arduino, servos, fuente, fusible, interruptor y potenciómetro; conecta cables por pin y revisa los chequeos de potencia.</li>
            <li><b>Programa y fabrica:</b> en Sistema agrega keyframes y reproduce; en Fabricación valida que las piezas caben en la impresora, lamina a G-code o exporta BOM/STL/PNG.</li>
          </ol>
        {:else if helpTab === 'concepts'}
          <dl class="concepts">
            <dt>STL y malla</dt>
            <dd>Una malla triangular en milímetros. RoboBench calcula volumen, área, caja, centro de masa y si es cerrada; no edita geometría paramétrica.</dd>
            <dt>Joint</dt>
            <dd>Articulación de revolución: vincula una pieza con un padre, un pivote en coordenadas del mundo en reposo, un eje X/Y/Z y un rango en grados.</dd>
            <dt>Keyframe / secuencia</dt>
            <dd>Fila de tiempo (s), joint y ángulo (°). El timeline interpola los ángulos entre keyframes para simular el movimiento.</dd>
            <dt>Componente, pin y red</dt>
            <dd>La electrónica se modela como piezas con pines (potencia, GND, señal, PWM) unidos por cables con nombre de red; no es un PCB.</dd>
            <dt>Perfil de impresora y G-code</dt>
            <dd>Volumen de impresión, cinemática y temperaturas máximas. El G-code describe el recorrido de la boquilla; RoboBench lo lamina de forma aproximada y lo reproduce capa por capa.</dd>
            <dt>Unidades y ejes</dt>
            <dd>Todo en milímetros con Z arriba; ángulos en grados; tiempos en segundos.</dd>
          </dl>
        {:else}
          <table class="shortcuts">
            <tbody>
              <tr><td><kbd>Ctrl</kbd> <kbd>Z</kbd></td><td>Deshacer último cambio</td></tr>
              <tr><td><kbd>Ctrl</kbd> <kbd>⇧</kbd> <kbd>Z</kbd></td><td>Rehacer cambio</td></tr>
              <tr><td><kbd>Ctrl</kbd> <kbd>I</kbd></td><td>Importar STL</td></tr>
              <tr><td><kbd>Ctrl</kbd> <kbd>S</kbd></td><td>Guardar proyecto</td></tr>
              <tr><td><kbd>Ctrl</kbd> <kbd>O</kbd></td><td>Abrir proyecto</td></tr>
              <tr><td><kbd>Espacio</kbd></td><td>Reproducir o pausar timeline</td></tr>
              <tr><td><kbd>F</kbd></td><td>Encuadrar cámara</td></tr>
              <tr><td><kbd>Esc</kbd></td><td>Deseleccionar / cancelar pivote / cerrar modal</td></tr>
              <tr><td><kbd>Supr</kbd></td><td>Eliminar selección</td></tr>
              <tr><td><kbd>?</kbd></td><td>Esta ayuda</td></tr>
            </tbody>
          </table>
        {/if}
      </div>
    </div>
  </div>
{/if}

{#if showPromptKit}
  <PromptKitModal
    bind:tab={promptKitTab}
    {project}
    onClose={() => (showPromptKit = false)}
    powerChecks={checks}
    collisions={collisionSweep}
    bedIssues={iterationBedIssues}
    printerName={activePrinter.name}
    onImportBundle={importBundleJson}
    onImportAssembly={importAssemblyJson}
    onImportElectronics={importElectronicsJson}
    onImportSystem={importSystemJson}
    onImportPrinter={importPrinterJson}
  />
{/if}

<style>
  /* Braun × WebCAD Design Tokens (F0-51) */
  :global(:root) {
    color-scheme: light;
    --paper: #ecebe6;
    --surface: #e6e5df;
    --panel: #f5f4f0;
    --panel-float: rgba(245, 244, 240, 0.94);
    --ink: #1b1c1e;
    --ink-2: #3d4047;
    --muted: #5c5f66;
    --rule: #d3d2ca;
    --rule-strong: #bebdb4;
    --accent: #d9531e;
    --accent-2: #b84214;
    --accent-soft: rgba(217, 83, 30, 0.12);
    --teal: #0f766e;
    --ok: #15803d;
    --bad: #b91c1c;
    --warn: #b45309;
    --viewport: #e3e2dc;
    --hover: #e2e1da;
    --hover-2: #eae9e3;
    --input-bg: #faf9f6;
    --input-border: #b8b7ad;
    --input-text: #18191b;
    --sans: 'IBM Plex Sans', system-ui, -apple-system, 'Segoe UI', sans-serif;
    --mono: 'IBM Plex Mono', ui-monospace, SFMono-Regular, Menlo, monospace;
  }

  :global(html[data-theme='dark']) {
    color-scheme: dark;
    --paper: #17181a;
    --surface: #25282d;
    --panel: #1e2023;
    --panel-float: rgba(28, 30, 34, 0.93);
    --ink: #ecece8;
    --ink-2: #c5c8ce;
    --muted: #9398a1;
    --rule: #2d3138;
    --rule-strong: #3a404a;
    --accent: #d9531e;
    --accent-2: #ea6633;
    --accent-soft: rgba(217, 83, 30, 0.16);
    --teal: #14b8a6;
    --ok: #34d399;
    --bad: #f87171;
    --warn: #fbbf24;
    --viewport: #121315;
    --hover: #2c3037;
    --hover-2: #24272d;
    --input-bg: #131518;
    --input-border: #3c424b;
    --input-text: #f2f3f5;
  }

  :global(html), :global(body), :global(#app) {
    height: 100%;
    margin: 0;
  }

  :global(body) {
    background: var(--viewport);
    color: var(--ink);
    font-family: var(--sans);
    font-size: 12.5px;
    line-height: 1.4;
    -webkit-font-smoothing: antialiased;
    overflow: hidden;
  }

  .app {
    --left-w: 264px;
    --right-w: 316px;
    position: relative;
    width: 100vw;
    height: 100vh;
    overflow: hidden;
  }

  /* Unified Form Controls (F0-51: zero white bleed in dark mode) */
  button, input, textarea, select {
    font: inherit;
    color: inherit;
  }
  input[type='number'],
  input[type='search'],
  input:not([type]),
  textarea,
  select {
    background-color: var(--input-bg);
    color: var(--input-text);
    border: 1px solid var(--input-border);
    border-radius: 4px;
  }
  select option {
    background-color: var(--panel);
    color: var(--ink);
  }
  input::placeholder,
  textarea::placeholder {
    color: var(--muted);
    opacity: 0.9;
  }
  input:-webkit-autofill,
  textarea:-webkit-autofill,
  select:-webkit-autofill {
    -webkit-text-fill-color: var(--input-text);
    box-shadow: 0 0 0 1000px var(--input-bg) inset;
  }
  input:focus-visible,
  textarea:focus-visible,
  select:focus-visible,
  button:focus-visible {
    outline: 1.5px solid var(--teal);
    outline-offset: 1px;
  }

  button {
    background: var(--surface);
    border: 1px solid var(--rule-strong);
    border-radius: 5px;
    height: 26px;
    padding: 0 8px;
    display: inline-flex;
    align-items: center;
    gap: 5px;
    cursor: pointer;
    white-space: nowrap;
    color: var(--ink);
  }
  button:hover:not(:disabled) {
    background: var(--hover);
    border-color: var(--teal);
  }
  button:disabled {
    opacity: 0.38;
    cursor: not-allowed;
  }
  button.primary {
    background: var(--accent);
    border-color: var(--accent);
    color: #fff;
    font-weight: 600;
  }
  button.primary:hover:not(:disabled) {
    background: var(--accent-2);
    border-color: var(--accent-2);
  }
  button.ghost {
    background: transparent;
    border-color: var(--rule-strong);
  }
  button.small {
    height: 24px;
    font-size: 11px;
    padding: 0 7px;
  }
  button.active-teal {
    border-color: var(--teal);
    color: var(--teal);
  }
  .icon-btn {
    width: 24px;
    height: 24px;
    padding: 0;
    justify-content: center;
    border-color: transparent;
    background: transparent;
  }

  /* Full-bleed 3D Stage */
  .stage-full {
    position: absolute;
    inset: 0;
    background: var(--viewport);
  }
  .stage-full.drag-over {
    outline: 2px solid var(--accent);
    outline-offset: -4px;
  }
  .drop {
    position: absolute;
    inset: 0;
    display: grid;
    place-content: center;
    justify-items: center;
    gap: 8px;
    text-align: center;
    padding: 24px;
    color: var(--ink);
    pointer-events: none;
    z-index: 4;
  }
  .drop strong { font-size: 16px; font-weight: 600; }
  .drop p { max-width: 360px; margin: 0; color: var(--muted); font-size: 11.5px; line-height: 1.5; }
  .drop button { pointer-events: auto; margin-top: 0; }
  .drop-actions { display: flex; flex-wrap: wrap; gap: 6px; justify-content: center; margin-top: 4px; }

  /* Floating Capsules */
  .capsule {
    background: var(--panel-float);
    border: 1px solid var(--rule-strong);
    border-radius: 7px;
    backdrop-filter: blur(8px);
  }

  .hud-top {
    position: absolute;
    top: 10px;
    left: 10px;
    right: 10px;
    z-index: 20;
    display: grid;
    grid-template-columns: 1fr auto 1fr;
    align-items: center;
    gap: 8px;
    pointer-events: none;
  }
  .hud-top > * { pointer-events: auto; }

  .cap-brand {
    justify-self: start;
    width: var(--left-w);
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 4px 8px;
  }
  .dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: var(--accent);
    flex-shrink: 0;
  }
  .monogram {
    font: 700 11.5px var(--mono);
    letter-spacing: 0.04em;
    flex-shrink: 0;
  }
  .proj-input {
    flex: 1;
    min-width: 0;
    height: 22px;
    padding: 0 6px;
    font-size: 11.5px;
    font-weight: 500;
    border-color: transparent;
    background-color: transparent;
  }
  .proj-input:hover,
  .proj-input:focus {
    background-color: var(--input-bg);
    border-color: var(--input-border);
  }
  .sep {
    width: 1px;
    height: 16px;
    background: var(--rule-strong);
    flex-shrink: 0;
  }

  .cap-modes {
    justify-self: center;
    display: flex;
    align-items: center;
    gap: 2px;
    padding: 3px;
  }
  .mode-pill {
    border: none;
    background: transparent;
    color: var(--muted);
    height: 24px;
    padding: 0 10px;
    border-radius: 4px;
    font-size: 11.5px;
  }
  .mode-pill:hover {
    color: var(--ink);
    background: var(--hover);
  }
  .mode-pill.active {
    background: var(--accent);
    color: #fff;
    font-weight: 600;
  }

  .cap-actions {
    justify-self: end;
    width: auto;
    max-width: 100%;
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 4px;
    padding: 4px 6px;
  }

  /* Camera View Tools (Centered below modes) */
  .view-tools {
    position: absolute;
    top: 50px;
    left: 50%;
    transform: translateX(-50%);
    z-index: 14;
    display: flex;
    gap: 2px;
    padding: 2px;
    background: var(--panel-float);
    border: 1px solid var(--rule);
    border-radius: 5px;
  }
  .view-tools button {
    height: 22px;
    border: none;
    background: transparent;
    color: var(--muted);
    font-size: 10.5px;
    padding: 0 7px;
    border-radius: 3px;
  }
  .view-tools button:hover {
    color: var(--ink);
    background: var(--hover);
  }

  /* Left & Right Floating Panels */
  .hud-left,
  .hud-right {
    position: absolute;
    top: 54px;
    z-index: 16;
    display: flex;
    flex-direction: column;
    max-height: calc(100vh - 160px);
  }
  .app.timeline-collapsed .hud-left,
  .app.timeline-collapsed .hud-right {
    max-height: calc(100vh - 102px);
  }
  .hud-left { left: 10px; width: var(--left-w); }
  .hud-right { right: 10px; width: var(--right-w); }
  .hud-left.collapsed,
  .hud-right.collapsed {
    width: auto;
  }
  .collapse-chip {
    background: var(--panel-float);
    border: 1px solid var(--rule-strong);
    height: 28px;
    padding: 0 10px;
    font-size: 11px;
    font-weight: 500;
  }
  .panel-card {
    display: flex;
    flex-direction: column;
    min-height: 0;
    max-height: 100%;
    overflow: hidden;
  }
  .card-bar {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 5px 8px;
    border-bottom: 1px solid var(--rule);
    font-size: 10.5px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: var(--muted);
  }
  .mono-meta {
    margin-left: auto;
    font-family: var(--mono);
    font-size: 10px;
    color: var(--teal);
    font-weight: 500;
  }
  .panel-scroll {
    overflow-y: auto;
    min-height: 0;
    display: flex;
    flex-direction: column;
  }

  /* Left Tree Sections */
  .list-section { border-bottom: 1px solid var(--rule); }
  .section-head {
    display: flex;
    align-items: center;
    gap: 6px;
    height: 30px;
    padding: 0 8px;
    border-bottom: 1px solid var(--rule);
  }
  .section-head span { font-size: 11px; font-weight: 600; }
  .section-head b { font: 10px var(--mono); color: var(--muted); margin-left: auto; }
  .search {
    width: 82px;
    height: 22px;
    padding: 0 6px;
    font-size: 10.5px;
  }
  .list { padding: 3px 0 4px; max-height: 170px; overflow-y: auto; }
  .part-row {
    display: flex;
    align-items: center;
    border-left: 2px solid transparent;
    padding-right: 4px;
  }
  .part-row:hover { background: var(--hover-2); }
  .part-row.active { background: var(--accent-soft); border-left-color: var(--accent); }
  .part-main {
    flex: 1;
    min-width: 0;
    height: 25px;
    border: 0;
    border-radius: 0;
    background: transparent;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    padding: 0 6px 0 8px;
    text-align: left;
  }
  .part-main:hover { background: transparent; }
  .part-label { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 11.5px; }
  .part-mass { font: 10px var(--mono); color: var(--muted); }
  .eye {
    width: 22px;
    height: 22px;
    border: 0;
    border-radius: 3px;
    padding: 0;
    justify-content: center;
    background: transparent;
    color: var(--muted);
  }
  .eye:hover { color: var(--ink); background: var(--hover); }
  .joint-btn { color: var(--accent); }
  .joint-btn.existing { color: var(--teal); }
  .row-line {
    width: 100%;
    height: 25px;
    border: 0;
    border-radius: 0;
    background: transparent;
    display: flex;
    justify-content: space-between;
    gap: 8px;
    padding: 0 8px;
    font-size: 11.5px;
    text-align: left;
    border-left: 2px solid transparent;
  }
  .row-line:hover { background: var(--hover-2); }
  .row-line.active { background: var(--accent-soft); border-left-color: var(--accent); }
  .mono-deg { font: 10.5px var(--mono); color: var(--teal); }
  .add-line {
    width: calc(100% - 14px);
    margin: 4px 7px;
    justify-content: flex-start;
    border-color: transparent;
    background: transparent;
    color: var(--accent);
    font-size: 11px;
  }
  .add-line:hover { border-color: var(--rule); background: var(--hover); }
  .empty-line { padding: 6px 8px; font-size: 10.5px; color: var(--muted); margin: 0; }

  /* Right Inspector Sections */
  .section { padding: 9px 10px; border-bottom: 1px solid var(--rule); }
  .panel-head { display: flex; align-items: center; gap: 6px; margin-bottom: 6px; }
  .panel-title { font-size: 11.5px; font-weight: 600; }
  .kind {
    font: 10px var(--mono);
    color: var(--muted);
    margin-left: auto;
    border: 1px solid var(--rule);
    border-radius: 4px;
    padding: 1px 5px;
  }
  .name-input {
    width: 100%;
    padding: 4px 7px;
    font-size: 12.5px;
    font-weight: 500;
    margin-bottom: 4px;
  }
  .field-row {
    display: flex;
    gap: 6px;
    align-items: end;
    margin-top: 7px;
    flex-wrap: wrap;
  }
  .field-row label {
    display: flex;
    align-items: center;
    gap: 4px;
    font-size: 10.5px;
    color: var(--muted);
    white-space: nowrap;
  }
  .field-row input[type='number'] {
    width: 60px;
    height: 24px;
    padding: 0 5px;
    font: 11px var(--mono);
  }
  .field-row input[type='color'] {
    width: 32px;
    height: 24px;
    border: 1px solid var(--input-border);
    border-radius: 4px;
    background: var(--input-bg);
    padding: 1px;
  }
  .field-row select,
  .field select {
    height: 24px;
    padding: 0 5px;
    font-size: 11px;
  }
  .range-ctrl {
    width: 100%;
    accent-color: var(--accent);
    margin: 2px 0;
  }
  .subhead {
    display: flex;
    justify-content: space-between;
    font-size: 10px;
    color: var(--muted);
    margin: 9px 0 4px;
    border-bottom: 1px solid var(--rule);
    padding-bottom: 2px;
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }
  .subhead em { font-style: normal; font-family: var(--mono); text-transform: none; }
  .vec { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 4px; }
  .data {
    display: grid;
    grid-template-columns: 1fr auto;
    gap: 3px 8px;
    margin: 8px 0;
    font-size: 11px;
  }
  .data span { color: var(--muted); }
  .data b { font: 11px var(--mono); font-weight: 500; text-align: right; }
  .row-actions { display: flex; gap: 5px; margin-top: 7px; flex-wrap: wrap; }
  .danger { border-color: var(--bad); color: var(--bad); background: transparent; }
  .danger:hover:not(:disabled) { background: rgba(248, 113, 113, 0.14); border-color: var(--bad); }
  .stack { display: grid; gap: 5px; margin-top: 7px; }
  .note {
    color: var(--muted);
    font-size: 10.5px;
    line-height: 1.45;
    margin: 8px 0 0;
    padding-left: 7px;
    border-left: 2px solid var(--rule-strong);
  }
  .muted { color: var(--muted); font-size: 11px; margin: 0; line-height: 1.45; }
  .empty-lede { font-size: 12px; color: var(--ink-2); margin: 6px 0 4px; }
  .steps { margin: 6px 0; padding-left: 16px; font-size: 11px; color: var(--ink-2); line-height: 1.55; }
  .field {
    display: grid;
    gap: 3px;
    font-size: 10.5px;
    color: var(--muted);
    margin-top: 7px;
  }
  .field input,
  .field textarea {
    width: 100%;
    padding: 4px 6px;
    font-size: 11.5px;
  }
  table { width: 100%; border-collapse: collapse; font-size: 11px; }
  td { text-align: left; padding: 3px 3px; border-bottom: 1px solid var(--rule); }
  .library-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 4px; }
  .library-grid button {
    justify-content: flex-start;
    font-size: 10.5px;
    height: 25px;
    padding: 0 5px;
    border-color: var(--rule);
  }
  .wire-form { display: grid; grid-template-columns: 1fr; gap: 4px; }
  .wire-form select,
  .wire-form input { width: 100%; height: 24px; padding: 0 5px; font-size: 10.5px; }
  .wire-list { margin-top: 6px; }
  .wire-row {
    display: grid;
    grid-template-columns: 1fr auto 22px;
    gap: 5px;
    align-items: center;
    padding: 3px 0;
    border-bottom: 1px solid var(--rule);
    font-size: 10.5px;
  }
  .wire-row .mono { font: 9.5px var(--mono); color: var(--muted); }
  .check {
    font-size: 10.5px;
    line-height: 1.4;
    margin: 4px 0;
    padding-left: 7px;
    border-left: 2px solid var(--rule);
    color: var(--muted);
  }
  .check.error { border-left-color: var(--bad); color: var(--bad); }
  .check.warning { border-left-color: var(--warn); color: var(--warn); }
  .live-list { display: grid; gap: 3px; font-size: 11px; }
  .live-list div { display: flex; justify-content: space-between; }

  /* Floating Toast (F0-52) */
  .toast-float {
    position: absolute;
    bottom: 162px;
    left: 50%;
    transform: translateX(-50%);
    z-index: 25;
    display: flex;
    align-items: center;
    gap: 8px;
    background: var(--panel);
    border: 1px solid var(--accent);
    color: var(--ink);
    padding: 5px 10px;
    border-radius: 6px;
    font-size: 11.5px;
    box-shadow: 0 6px 20px rgba(0, 0, 0, 0.25);
  }
  .toast-undo {
    height: 20px;
    padding: 0 7px;
    font-size: 10.5px;
    background: var(--accent);
    border-color: var(--accent);
    color: #fff;
    font-weight: 600;
  }

  /* Bottom Floating Timeline + Mini Status */
  .hud-bottom {
    position: absolute;
    bottom: 10px;
    left: 50%;
    transform: translateX(-50%);
    width: clamp(480px, 58vw, 860px);
    max-width: calc(100vw - 20px);
    z-index: 18;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 5px;
    pointer-events: none;
  }
  .hud-bottom > :global(*) {
    pointer-events: auto;
    width: 100%;
  }
  .mini-status {
    width: fit-content;
    max-width: 100%;
    display: flex;
    align-items: center;
    justify-content: center;
    flex-wrap: wrap;
    gap: 14px;
    padding: 3px 12px;
    font: 10px var(--mono);
    color: var(--muted);
    background: var(--panel-float);
    border: 1px solid var(--rule);
    border-radius: 5px;
  }
  .err-txt { color: var(--bad); font-weight: 600; }
  .ok-txt { color: var(--teal); }

  /* Help Modal */
  .modal-backdrop {
    position: fixed;
    inset: 0;
    background: rgba(12, 14, 18, 0.55);
    display: grid;
    place-items: center;
    z-index: 100;
  }
  .modal {
    width: 380px;
    max-width: calc(100vw - 32px);
    max-height: calc(100vh - 40px);
    display: flex;
    flex-direction: column;
    background: var(--panel);
    border: 1px solid var(--rule-strong);
    border-radius: 7px;
    box-shadow: 0 18px 48px rgba(0, 0, 0, 0.32);
  }
  .help-modal { width: min(500px, calc(100vw - 32px)); }
  .modal-tabs {
    display: flex;
    gap: 4px;
    padding: 7px 10px 0;
    border-bottom: 1px solid var(--rule);
  }
  .modal-tab {
    height: 27px;
    padding: 0 10px;
    border: 1px solid transparent;
    border-bottom: none;
    border-radius: 4px 4px 0 0;
    background: transparent;
    color: var(--muted);
    font-size: 11px;
    font-weight: 500;
  }
  .modal-tab.active {
    background: var(--surface);
    border-color: var(--rule-strong);
    color: var(--ink);
    box-shadow: inset 0 2px 0 var(--accent);
  }
  .help-body {
    padding: 10px 14px 12px;
    overflow-y: auto;
    min-height: 0;
  }
  .steps-list {
    margin: 0;
    padding-left: 18px;
    display: grid;
    gap: 7px;
    font-size: 11.5px;
    line-height: 1.55;
    color: var(--ink-2);
  }
  .steps-list b { color: var(--ink); }
  .steps-list code {
    font: 10px var(--mono);
    color: var(--teal);
  }
  .concepts { margin: 0; font-size: 11.5px; line-height: 1.5; }
  .concepts dt { font-weight: 600; color: var(--ink); margin-top: 8px; }
  .concepts dt:first-child { margin-top: 0; }
  .concepts dd { margin: 2px 0 0; color: var(--muted); }
  .modal-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 8px 10px;
    border-bottom: 1px solid var(--rule);
  }
  .save-modal form {
    padding: 4px 12px 12px;
    display: grid;
    gap: 6px;
  }
  .modal-actions {
    justify-content: flex-end;
    margin-top: 8px;
  }
  .modal-head h2 { font-size: 13px; margin: 0; font-weight: 600; }
  .shortcuts td { padding: 6px 10px; border-bottom: 1px solid var(--rule); font-size: 11.5px; }
  .shortcuts td:first-child { width: 132px; white-space: nowrap; }
  kbd {
    font: 10px var(--mono);
    border: 1px solid var(--rule-strong);
    border-bottom-width: 2px;
    border-radius: 3px;
    padding: 1px 5px;
    background: var(--surface);
    color: var(--ink);
  }

  @media (max-width: 1040px) {
    .app {
      --left-w: 224px;
      --right-w: 256px;
    }
    .cap-actions .lbl { display: none; }
  }
  @media (max-width: 780px) {
    .hud-top { display: flex; flex-wrap: wrap; }
    .cap-brand, .cap-actions { width: auto; }
    .view-tools { display: none; }
    .hud-left, .hud-right { top: 96px; max-height: 36vh; }
  }
  @media (prefers-reduced-motion: reduce) {
    * { transition: none !important; animation: none !important; }
  }
</style>
