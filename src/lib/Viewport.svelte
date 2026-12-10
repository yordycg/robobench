<script lang="ts">
  import { onMount } from 'svelte';
  import * as THREE from 'three';
  import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
  import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';
  import { STLExporter } from 'three/examples/jsm/exporters/STLExporter.js';
  import type { CustomPart, LinkDef, ModelDef, PartDef, Pose, Vec3 } from './types';
  import { base64ToArrayBuffer } from './project';

  interface Props {
    model: ModelDef;
    pose: Pose;
    explode: number;
    cut: boolean;
    visibility: Record<string, boolean>;
    selected: string | null;
    customParts: CustomPart[];
    onselect: (id: string | null) => void;
    onloaded?: () => void;
  }

  let {
    model,
    pose,
    explode,
    cut,
    visibility,
    selected,
    customParts,
    onselect,
    onloaded,
  }: Props = $props();

  let canvas: HTMLCanvasElement;
  let host: HTMLDivElement;
  let loading = $state(true);
  let error = $state('');
  let ready = $state(false);
  let hover = $state<{ x: number; y: number; label: string } | null>(null);

  let scene: THREE.Scene;
  let camera: THREE.PerspectiveCamera;
  let renderer: THREE.WebGLRenderer;
  let controls: OrbitControls;
  let root: THREE.Group;
  let ankleGroup: THREE.Group;
  let toeGroup: THREE.Group;
  let grid: THREE.GridHelper;
  let selectionBox: THREE.BoxHelper;
  let raycaster = new THREE.Raycaster();
  let pointer = new THREE.Vector2();
  let pointerDown = { x: 0, y: 0 };
  let partMeshes = new Map<string, THREE.Mesh>();
  let customMeshes = new Map<string, THREE.Object3D>();
  let linkObjects: { line: THREE.Line; def: LinkDef }[] = [];
  let modelToken = 0;
  let resizeObserver: ResizeObserver;

  const loader = new STLLoader();

  // Paleta de visualización de la interfaz. No cambia los colores del CAD:
  // solo reasigna los colores de ingeniería a una gama más sobria.
  const DISPLAY: Record<string, Vec3> = {
    '148,163,184': [154, 164, 174], // PVC
    '56,189,248': [79, 122, 138], // impreso
    '168,85,247': [160, 131, 106], // servo MG996R
    '192,132,252': [168, 150, 130], // servo MG90S
    '203,213,225': [201, 206, 212], // acero
    '52,211,153': [124, 154, 109], // elástico
    '251,191,36': [192, 138, 62], // biela
    '244,114,182': [176, 106, 106], // STL importado
    '100,116,139': [120, 128, 138], // banco
    '20,184,166': [96, 134, 120], // Arduino
  };
  const displayColor = (c: Vec3): Vec3 => DISPLAY[c.join(',')] ?? c;
  const palette = (c: Vec3) => new THREE.Color(c[0] / 255, c[1] / 255, c[2] / 255);

  function makeMaterial(c: Vec3): THREE.MeshStandardMaterial {
    return new THREE.MeshStandardMaterial({
      color: palette(displayColor(c)),
      metalness: 0.1,
      roughness: 0.68,
      side: THREE.DoubleSide,
    });
  }

  function disposeObject(obj: THREE.Object3D) {
    obj.traverse((child) => {
      const mesh = child as THREE.Mesh;
      if (mesh.isMesh) {
        mesh.geometry?.dispose();
        const material = mesh.material;
        if (Array.isArray(material)) material.forEach((m) => m.dispose());
        else material?.dispose();
      }
    });
  }

  function basePosition(part: PartDef): THREE.Vector3 {
    if (part.group === 'foot') return new THREE.Vector3(-model.ankle[0], 0, -model.ankle[1]);
    if (part.group === 'toe') return new THREE.Vector3(-model.toe[0], 0, -model.toe[1]);
    return new THREE.Vector3(0, 0, 0);
  }

  async function loadModel(def: ModelDef) {
    const token = ++modelToken;
    loading = true;
    error = '';

    if (root) {
      scene.remove(root);
      disposeObject(root);
      root = undefined as unknown as THREE.Group;
    }
    partMeshes.clear();
    customMeshes.clear();
    linkObjects = [];

    const nextRoot = new THREE.Group();
    nextRoot.name = 'model';
    const ankle = new THREE.Group();
    ankle.position.set(def.ankle[0], 0, def.ankle[1]);
    const toe = new THREE.Group();
    toe.position.set(def.toe[0] - def.ankle[0], 0, def.toe[1] - def.ankle[1]);
    ankle.add(toe);
    nextRoot.add(ankle);

    try {
      const geometries = await Promise.all(
        def.parts.map(async (part) => ({
          part,
          geometry: part.stlBase64
            ? loader.parse(base64ToArrayBuffer(part.stlBase64))
            : await loader.loadAsync(`${import.meta.env.BASE_URL}${part.file}`),
        })),
      );
      if (token !== modelToken) {
        geometries.forEach(({ geometry }) => geometry.dispose());
        return;
      }

      for (const { part, geometry } of geometries) {
        geometry.computeVertexNormals();
        const mesh = new THREE.Mesh(geometry, makeMaterial(part.color));
        mesh.name = part.name;
        mesh.userData.partName = part.name;
        mesh.userData.basePosition = basePosition(part);
        mesh.userData.explode = new THREE.Vector3(...part.explode);
        mesh.position.copy(mesh.userData.basePosition as THREE.Vector3);
        if (part.group === 'fixed') nextRoot.add(mesh);
        else if (part.group === 'foot') ankle.add(mesh);
        else toe.add(mesh);
        partMeshes.set(part.name, mesh);
      }

      root = nextRoot;
      ankleGroup = ankle;
      toeGroup = toe;
      scene.add(root);
      buildLinks(def);
      rebuildCustom(customParts);
      applyState();
      setView('iso');
      loading = false;
      onloaded?.();
    } catch (err) {
      if (token !== modelToken) return;
      error = err instanceof Error ? err.message : 'No se pudieron cargar los STL';
      loading = false;
    }
  }

  function buildLinks(def: ModelDef) {
    for (const defLink of def.links) {
      const material = new THREE.LineBasicMaterial({
        color: defLink.kind === 'spring' ? 0x34d399 : 0xfbbf24,
        linewidth: 2,
        depthTest: false,
      });
      const line = new THREE.Line(new THREE.BufferGeometry(), material);
      line.renderOrder = 800;
      root.add(line);
      linkObjects.push({ line, def: defLink });
    }
  }

  function rotatePoint(p: Vec3, pivot: [number, number], deg: number): Vec3 {
    const rad = THREE.MathUtils.degToRad(deg);
    const c = Math.cos(rad);
    const s = Math.sin(rad);
    const dx = p[0] - pivot[0];
    const dz = p[2] - pivot[1];
    return [pivot[0] + dx * c + dz * s, p[1], pivot[1] - dx * s + dz * c];
  }

  function transformedPoint(p: Vec3, group: string): Vec3 {
    let q: Vec3 = [...p] as Vec3;
    if (group === 'toe') q = rotatePoint(q, model.toe, pose.toe);
    if (group === 'toe' || group === 'foot') q = rotatePoint(q, model.ankle, pose.ankle);
    return q;
  }

  function updateLinks() {
    for (const { line, def } of linkObjects) {
      const a = transformedPoint(def.a, def.ga);
      const b = transformedPoint(def.b, def.gb);
      let points: Vec3[];
      if (def.kind === 'spring') {
        const va = new THREE.Vector3(...a);
        const vb = new THREE.Vector3(...b);
        const axis = vb.clone().sub(va);
        let perp = axis.clone().cross(new THREE.Vector3(0, 1, 0));
        if (perp.lengthSq() < 1e-6) perp = axis.clone().cross(new THREE.Vector3(1, 0, 0));
        perp.normalize().multiplyScalar(5);
        const n = 8;
        points = [];
        for (let i = 0; i <= n; i++) {
          const t = i / n;
          const p = va.clone().add(axis.clone().multiplyScalar(t));
          if (i > 0 && i < n) p.add(perp.clone().multiplyScalar(i % 2 === 0 ? 1 : -1));
          points.push([p.x, p.y, p.z]);
        }
      } else {
        points = [a, b];
      }
      line.geometry.dispose();
      line.geometry = new THREE.BufferGeometry().setFromPoints(
        points.map((p) => new THREE.Vector3(...p)),
      );
    }
  }

  function makePrimitive(part: CustomPart): THREE.Object3D {
    const group = new THREE.Group();
    const material = makeMaterial(part.color);
    const add = (geometry: THREE.BufferGeometry) => {
      const mesh = new THREE.Mesh(geometry, material);
      group.add(mesh);
    };
    switch (part.primitive) {
      case 'servo_mg996': {
        add(new THREE.BoxGeometry(40.7, 19.7, 42.9));
        const horn = new THREE.CylinderGeometry(6, 6, 4, 24);
        horn.rotateX(Math.PI / 2);
        horn.translate(0, 0, 21.45 + 2);
        add(horn);
        break;
      }
      case 'servo_mg90': {
        add(new THREE.BoxGeometry(22.2, 11.8, 31));
        const horn = new THREE.CylinderGeometry(4, 4, 3, 20);
        horn.rotateX(Math.PI / 2);
        horn.translate(0, 0, 15.5 + 1.5);
        add(horn);
        break;
      }
      case 'arduino_uno': {
        add(new THREE.BoxGeometry(68.6, 53.4, 10));
        const header = new THREE.BoxGeometry(58, 6, 8);
        header.translate(0, 20, 8);
        add(header);
        break;
      }
      case 'pvc_pipe': {
        const pipe = new THREE.CylinderGeometry(10, 10, 40, 24, 1, true);
        pipe.rotateZ(Math.PI / 2);
        add(pipe);
        break;
      }
      case 'pvc_tee': {
        const run = new THREE.CylinderGeometry(10, 10, 50, 24, 1, true);
        run.rotateZ(Math.PI / 2);
        add(run);
        const branch = new THREE.CylinderGeometry(10, 10, 40, 24, 1, true);
        branch.rotateX(Math.PI / 2);
        branch.translate(0, 0, 20);
        add(branch);
        const ball = new THREE.SphereGeometry(10, 20, 16);
        add(ball);
        break;
      }
      default:
        add(new THREE.BoxGeometry(20, 20, 20));
    }
    group.userData.customId = part.id;
    return group;
  }

  function parentFor(group: string | undefined): THREE.Object3D {
    if (group === 'foot') return ankleGroup;
    if (group === 'toe') return toeGroup;
    return root;
  }

  function rebuildCustom(parts: CustomPart[]) {
    if (!root) return;
    const ids = new Set(parts.map((p) => p.id));
    for (const [id, obj] of customMeshes) {
      if (!ids.has(id)) {
        obj.parent?.remove(obj);
        disposeObject(obj);
        customMeshes.delete(id);
      }
    }
    let added = false;
    for (const part of parts) {
      const target = parentFor(part.group);
      let obj = customMeshes.get(part.id);
      if (obj && obj.parent !== target) {
        obj.parent?.remove(obj);
        target.add(obj);
      }
      if (obj) continue;
      if (part.kind === 'imported' && part.stlBase64) {
        const geometry = loader.parse(base64ToArrayBuffer(part.stlBase64));
        geometry.computeVertexNormals();
        const mesh = new THREE.Mesh(geometry, makeMaterial(part.color));
        mesh.userData.customId = part.id;
        obj = mesh;
      } else {
        obj = makePrimitive(part);
      }
      obj.userData.customId = part.id;
      obj.userData.group = part.group ?? 'fixed';
      target.add(obj);
      customMeshes.set(part.id, obj);
      added = true;
    }
    if (added && model.parts.length === 0) {
      setTimeout(() => fitView(), 0);
    }
  }

  function applyState() {
    if (!root) return;
    ankleGroup.rotation.y = THREE.MathUtils.degToRad(pose.ankle);
    toeGroup.rotation.y = THREE.MathUtils.degToRad(pose.toe);

    for (const [name, mesh] of partMeshes) {
      const base = mesh.userData.basePosition as THREE.Vector3;
      const ex = mesh.userData.explode as THREE.Vector3;
      mesh.position.set(base.x + ex.x * explode, base.y + ex.y * explode, base.z + ex.z * explode);
      const cutaway = cut && (name === 'pvc_top_t' || name === 'leg_clevis');
      const visible = visibility[name] !== false && !cutaway;
      mesh.visible = visible;
    }

    for (const part of customParts) {
      const obj = customMeshes.get(part.id);
      if (!obj) continue;
      obj.visible = part.visible;
      const pivot =
        part.group === 'foot' ? model.ankle : part.group === 'toe' ? model.toe : [0, 0];
      obj.position.set(
        part.transform.position[0] - pivot[0],
        part.transform.position[1],
        part.transform.position[2] - pivot[1],
      );
      obj.rotation.set(
        THREE.MathUtils.degToRad(part.transform.rotation[0]),
        THREE.MathUtils.degToRad(part.transform.rotation[1]),
        THREE.MathUtils.degToRad(part.transform.rotation[2]),
      );
      obj.scale.set(...part.transform.scale);
    }

    updateLinks();
    updateSelection();
    root.updateMatrixWorld(true);
  }

  function findObject(id: string | null): THREE.Object3D | undefined {
    if (!id) return undefined;
    if (partMeshes.has(id)) return partMeshes.get(id);
    return customMeshes.get(id);
  }

  function updateSelection() {
    const obj = findObject(selected);
    if (obj && obj.visible) {
      selectionBox.setFromObject(obj);
      selectionBox.visible = true;
    } else {
      selectionBox.visible = false;
    }
  }

  function hitId(clientX: number, clientY: number): string | null {
    if (!root) return null;
    const rect = canvas.getBoundingClientRect();
    pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(pointer, camera);
    const hits = raycaster.intersectObjects(root.children, true);
    for (const hit of hits) {
      let obj: THREE.Object3D | null = hit.object;
      while (obj && !obj.userData.partName && !obj.userData.customId) obj = obj.parent;
      if (obj) return (obj.userData.partName ?? obj.userData.customId) as string;
    }
    return null;
  }

  function labelFor(id: string | null): string {
    if (!id) return '';
    return (
      model.parts.find((p) => p.name === id)?.label ??
      customParts.find((p) => p.id === id)?.name ??
      id
    );
  }

  function pick(event: PointerEvent) {
    const id = hitId(event.clientX, event.clientY);
    onselect(id);
  }

  function frame(direction?: THREE.Vector3) {
    if (!root) return;
    root.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(root);
    if (box.isEmpty()) return;
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    const radius = Math.max(size.x, size.y, size.z) * 0.5;
    const dir =
      direction ??
      camera.position.clone().sub(controls.target).normalize();
    if (dir.lengthSq() < 1e-6) dir.set(1, -1, 0.8).normalize();
    camera.position.copy(center.clone().add(dir.clone().multiplyScalar(radius * 4.4)));
    camera.up.set(0, 0, 1);
    controls.target.copy(center);
    controls.update();
  }

  export function fitView() {
    frame();
  }

  export function setView(view: 'iso' | 'side' | 'front' | 'top') {
    const dirs: Record<string, [number, number, number]> = {
      iso: [0.25, -1, 0.5],
      side: [0, -1, 0.04],
      front: [1, 0, 0.04],
      top: [0, -0.2, 1],
    };
    const [x, y, z] = dirs[view];
    frame(new THREE.Vector3(x, y, z).normalize());
  }

  export function screenshot(): string {
    renderer.render(scene, camera);
    return renderer.domElement.toDataURL('image/png');
  }

  export function exportStl(scope: 'assembly' | 'selected'): { blob: Blob; name: string } {
    scene.updateMatrixWorld(true);
    const objects: THREE.Object3D[] = [];
    if (scope === 'selected') {
      const obj = findObject(selected);
      if (obj) objects.push(obj);
    } else {
      objects.push(root);
    }
    if (!objects.length) throw new Error('No hay nada seleccionado para exportar.');
    const exportGroup = new THREE.Group();
    for (const obj of objects) {
      obj.traverse((child) => {
        const mesh = child as THREE.Mesh;
        if (mesh.isMesh && mesh.visible) {
          const clone = new THREE.Mesh(mesh.geometry, mesh.material);
          clone.matrixAutoUpdate = false;
          clone.matrix.copy(mesh.matrixWorld);
          exportGroup.add(clone);
        }
      });
    }
    exportGroup.updateMatrixWorld(true);
    const data = new STLExporter().parse(exportGroup, { binary: true }) as unknown as DataView;
    const blob = new Blob([data as unknown as BlobPart], { type: 'model/stl' });
    const suffix = scope === 'selected' && selected ? `_${selected}` : '_ensamble';
    return { blob, name: `${model.id}${suffix}.stl` };
  }

  export function updateView() {
    applyState();
  }

  onMount(() => {
    scene = new THREE.Scene();
    camera = new THREE.PerspectiveCamera(42, 1, 1, 5000);
    camera.up.set(0, 0, 1);
    renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: true,
      preserveDrawingBuffer: true,
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setClearColor(0x000000, 0);

    controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.target.set(model.center[0], model.center[1], model.center[2]);
    setView('iso');

    scene.add(new THREE.HemisphereLight(0xffffff, 0x26324d, 2.2));
    const key = new THREE.DirectionalLight(0xffffff, 2.4);
    key.position.set(250, -320, 500);
    scene.add(key);
    const fill = new THREE.DirectionalLight(0x9ecbff, 1.0);
    fill.position.set(-250, 200, 180);
    scene.add(fill);

    grid = new THREE.GridHelper(400, 40, 0x2c333a, 0x22272c);
    grid.rotation.x = Math.PI / 2;
    scene.add(grid);

    selectionBox = new THREE.BoxHelper(new THREE.Object3D(), 0xe8590c);
    (selectionBox.material as THREE.LineBasicMaterial).depthTest = false;
    selectionBox.renderOrder = 900;
    selectionBox.visible = false;
    scene.add(selectionBox);

    const resize = () => {
      const w = host.clientWidth;
      const h = host.clientHeight;
      if (!w || !h) return;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(host);
    resize();

    ready = true;

    let frame = 0;
    const animate = () => {
      frame = requestAnimationFrame(animate);
      controls.update();
      renderer.render(scene, camera);
    };
    animate();

    let pressed = false;
    const onDown = (e: PointerEvent) => {
      pressed = true;
      pointerDown = { x: e.clientX, y: e.clientY };
      hover = null;
    };
    const onUp = (e: PointerEvent) => {
      pressed = false;
      if (Math.hypot(e.clientX - pointerDown.x, e.clientY - pointerDown.y) < 5) pick(e);
    };
    const onMove = (e: PointerEvent) => {
      if (pressed) return;
      const id = hitId(e.clientX, e.clientY);
      if (!id) {
        hover = null;
        canvas.style.cursor = 'grab';
        return;
      }
      const rect = host.getBoundingClientRect();
      hover = {
        x: e.clientX - rect.left,
        y: e.clientY - rect.top,
        label: labelFor(id),
      };
      canvas.style.cursor = 'pointer';
    };
    const onLeave = () => {
      hover = null;
      canvas.style.cursor = 'grab';
    };
    canvas.addEventListener('pointerdown', onDown);
    canvas.addEventListener('pointerup', onUp);
    canvas.addEventListener('pointermove', onMove);
    canvas.addEventListener('pointerleave', onLeave);

    return () => {
      cancelAnimationFrame(frame);
      resizeObserver.disconnect();
      canvas.removeEventListener('pointerdown', onDown);
      canvas.removeEventListener('pointerup', onUp);
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerleave', onLeave);
      controls.dispose();
      disposeObject(root);
      renderer.dispose();
    };
  });

  $effect(() => {
    if (!ready) return;
    const def = model;
    void loadModel(def);
  });

  $effect(() => {
    const snapshot = { pose, explode, cut, visibility, selected, customParts };
    void snapshot;
    if (!root) return;
    rebuildCustom(customParts);
    applyState();
  });
</script>

<div class="viewport" bind:this={host}>
  <canvas bind:this={canvas} aria-label="Visor 3D del esqueleto"></canvas>
  {#if hover}
    <div class="hover" style="left:{hover.x}px; top:{hover.y}px">{hover.label}</div>
  {/if}
  {#if loading}
    <div class="overlay">Cargando mallas…</div>
  {/if}
  {#if error}
    <div class="overlay error">{error}</div>
  {/if}
</div>

<style>
  .viewport {
    position: relative;
    width: 100%;
    height: 100%;
    min-height: 420px;
    background: #171a1e;
    overflow: hidden;
  }
  canvas {
    width: 100%;
    height: 100%;
    display: block;
    cursor: grab;
    touch-action: none;
  }
  canvas:active {
    cursor: grabbing;
  }
  .overlay {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    font-size: 12px;
    color: #a7adb5;
    background: rgba(23, 26, 30, 0.6);
    pointer-events: none;
  }
  .overlay.error {
    color: #f08c8c;
    padding: 24px;
    text-align: center;
  }
  .hover {
    position: absolute;
    transform: translate(14px, 12px);
    pointer-events: none;
    background: #0e1114;
    border: 1px solid #3a4148;
    border-radius: 2px;
    color: #e7eaed;
    font-size: 11px;
    padding: 3px 6px;
    white-space: nowrap;
    z-index: 5;
  }
</style>
