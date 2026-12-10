<script lang="ts">
  import { onMount } from 'svelte';
  import * as THREE from 'three';
  import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
  import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';
  import { STLExporter } from 'three/examples/jsm/exporters/STLExporter.js';
  import { base64ToArrayBuffer } from './project2';
  import { componentPreset, type Component, type Joint, type Part, type Selection, type Vec3, type Wire } from './model';
  import { jointOrder } from './analysis';

  interface Props {
    parts: Part[];
    joints: Joint[];
    pose: Record<string, number>;
    components: Component[];
    wires: Wire[];
    selected: Selection;
    pivotPick: string | null;
    onselect: (selection: Selection) => void;
    onpivot: (point: Vec3) => void;
  }

  let {
    parts,
    joints,
    pose,
    components,
    wires,
    selected,
    pivotPick,
    onselect,
    onpivot,
  }: Props = $props();

  let canvas: HTMLCanvasElement;
  let host: HTMLDivElement;
  let loading = $state(false);
  let error = $state('');
  let ready = $state(false);
  let hover = $state<{ x: number; y: number; label: string } | null>(null);

  let scene: THREE.Scene;
  let camera: THREE.PerspectiveCamera;
  let renderer: THREE.WebGLRenderer;
  let controls: OrbitControls;
  let root: THREE.Group | null = null;
  let grid: THREE.GridHelper;
  let selectionBox: THREE.BoxHelper;
  let raycaster = new THREE.Raycaster();
  let pointer = new THREE.Vector2();
  let pointerDown = { x: 0, y: 0 };
  let partMeshes = new Map<string, THREE.Mesh>();
  let componentGroups = new Map<string, THREE.Group>();
  let jointGroups = new Map<string, THREE.Group>();
  let pinWorlds = new Map<string, THREE.Vector3>();
  let geometryCache = new Map<string, THREE.BufferGeometry>();
  let lastSignature = '';
  let lastContentCount = -1;
  let resizeObserver: ResizeObserver;

  const loader = new STLLoader();

  const DISPLAY: Record<string, Vec3> = {
    '201,206,212': [201, 206, 212],
    '154,164,174': [154, 164, 174],
    '120,128,138': [120, 128, 138],
    '164,172,180': [164, 172, 180],
    '190,198,206': [190, 198, 206],
  };
  const colorOf = (c: Vec3) => new THREE.Color(c[0] / 255, c[1] / 255, c[2] / 255);
  const materialFor = (c: Vec3) =>
    new THREE.MeshStandardMaterial({
      color: colorOf(DISPLAY[c.join(',')] ?? c),
      metalness: 0.08,
      roughness: 0.7,
      side: THREE.DoubleSide,
    });

  function disposeObject(obj: THREE.Object3D) {
    obj.traverse((child) => {
      const mesh = child as THREE.Mesh;
      if (mesh.isMesh) {
        const material = mesh.material;
        if (Array.isArray(material)) material.forEach((m) => m.dispose());
        else material?.dispose();
      }
    });
  }

  function geometryFor(part: Part): THREE.BufferGeometry {
    const cached = geometryCache.get(part.id);
    if (cached) return cached;
    const geometry = loader.parse(base64ToArrayBuffer(part.stlBase64));
    geometry.computeVertexNormals();
    geometryCache.set(part.id, geometry);
    return geometry;
  }

  function signature(): string {
    return JSON.stringify({
      p: parts.map((p) => [p.id, p.stlBase64.length, p.transform, p.color, p.visible]),
      j: joints.map((j) => [j.id, j.partId, j.parentId, j.pivot, j.axis, j.min, j.max]),
      c: components.map((c) => [c.id, c.kind, c.transform, c.color, c.visible]),
      w: wires.map((w) => [w.id, w.a, w.b, w.net]),
    });
  }

  function rebuild() {
    if (!scene) return;
    const sig = signature();
    if (sig === lastSignature) return;
    lastSignature = sig;

    if (root) {
      scene.remove(root);
      disposeObject(root);
      root = null;
    }
    partMeshes.clear();
    componentGroups.clear();
    jointGroups.clear();
    pinWorlds.clear();

    const nextRoot = new THREE.Group();
    nextRoot.name = 'workbench';
    const jointsByPart = new Map(joints.map((j) => [j.partId, j]));

    try {
      const ordered = jointOrder(joints);
      for (const joint of ordered) {
        const parentJoint = joint.parentId ? jointsByPart.get(joint.parentId) : undefined;
        const parentGroup = parentJoint ? jointGroups.get(parentJoint.id) : nextRoot;
        const parentPivot = parentJoint?.pivot ?? [0, 0, 0];
        const group = new THREE.Group();
        group.position.set(
          joint.pivot[0] - parentPivot[0],
          joint.pivot[1] - parentPivot[1],
          joint.pivot[2] - parentPivot[2],
        );
        (parentGroup ?? nextRoot).add(group);
        jointGroups.set(joint.id, group);
      }
    } catch (err) {
      error = err instanceof Error ? err.message : 'Joints inválidos';
    }

    for (const part of parts) {
      if (!part.visible) continue;
      const mesh = new THREE.Mesh(geometryFor(part), materialFor(part.color));
      mesh.name = part.name;
      mesh.userData.partId = part.id;
      const joint = jointsByPart.get(part.id);
      if (joint) {
        const group = jointGroups.get(joint.id);
        if (group) {
          mesh.position.set(
            part.transform.position[0] - joint.pivot[0],
            part.transform.position[1] - joint.pivot[1],
            part.transform.position[2] - joint.pivot[2],
          );
          group.add(mesh);
        } else {
          nextRoot.add(mesh);
        }
      } else {
        mesh.position.set(...part.transform.position);
        nextRoot.add(mesh);
      }
      mesh.rotation.set(
        THREE.MathUtils.degToRad(part.transform.rotation[0]),
        THREE.MathUtils.degToRad(part.transform.rotation[1]),
        THREE.MathUtils.degToRad(part.transform.rotation[2]),
      );
      mesh.scale.set(...part.transform.scale);
      partMeshes.set(part.id, mesh);
    }

    for (const component of components) {
      if (!component.visible) continue;
      const preset = componentPreset(component.kind);
      const group = new THREE.Group();
      group.position.set(...component.transform.position);
      group.rotation.set(
        THREE.MathUtils.degToRad(component.transform.rotation[0]),
        THREE.MathUtils.degToRad(component.transform.rotation[1]),
        THREE.MathUtils.degToRad(component.transform.rotation[2]),
      );
      group.scale.set(...component.transform.scale);
      group.userData.componentId = component.id;

      const box = new THREE.Mesh(
        new THREE.BoxGeometry(...preset.size),
        materialFor(component.color),
      );
      group.add(box);
      for (const pin of preset.pins) {
        const marker = new THREE.Mesh(
          new THREE.SphereGeometry(2.2, 10, 8),
          new THREE.MeshBasicMaterial({
            color:
              pin.role === 'power'
                ? 0xc94a06
                : pin.role === 'gnd'
                  ? 0x4a525a
                  : pin.role === 'pwm'
                    ? 0x3b6f8f
                    : 0x7c9a6d,
          }),
        );
        marker.position.set(...pin.local);
        group.add(marker);
      }
      nextRoot.add(group);
      componentGroups.set(component.id, group);
    }

    nextRoot.updateMatrixWorld(true);
    for (const component of components) {
      const preset = componentPreset(component.kind);
      const group = componentGroups.get(component.id);
      if (!group) continue;
      for (const pin of preset.pins) {
        pinWorlds.set(
          `${component.id}:${pin.id}`,
          new THREE.Vector3(...pin.local).applyMatrix4(group.matrixWorld),
        );
      }
    }

    for (const wire of wires) {
      const a = pinWorlds.get(wire.a);
      const b = pinWorlds.get(wire.b);
      if (!a || !b) continue;
      const mid = a.clone().add(b).multiplyScalar(0.5);
      mid.z += Math.max(8, a.distanceTo(b) * 0.12);
      const curve = new THREE.QuadraticBezierCurve3(a, mid, b);
      const pts = curve.getPoints(24);
      const color = /gnd|v-/i.test(wire.net)
        ? 0x4a525a
        : /v\+|pwr|power/i.test(wire.net)
          ? 0xc94a06
          : 0x3f738c;
      const line = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(pts),
        new THREE.LineBasicMaterial({ color, linewidth: 2 }),
      );
      line.userData.wireId = wire.id;
      nextRoot.add(line);
    }

    root = nextRoot;
    scene.add(root);
    applyPose();
    updateSelection();

    const contentCount = parts.length + components.length;
    if (contentCount > 0 && contentCount !== lastContentCount) {
      lastContentCount = contentCount;
      frame();
    } else {
      lastContentCount = contentCount;
    }
  }

  function applyPose() {
    for (const [jointId, group] of jointGroups) {
      const joint = joints.find((j) => j.id === jointId);
      if (!joint) continue;
      const value = pose[jointId] ?? joint.value;
      group.rotation.set(0, 0, 0);
      group.rotation[joint.axis] = THREE.MathUtils.degToRad(value);
    }
    updateSelection();
  }

  function findObject(selection: Selection): THREE.Object3D | undefined {
    if (!selection) return undefined;
    if (selection.type === 'part') return partMeshes.get(selection.id);
    if (selection.type === 'component') return componentGroups.get(selection.id);
    return undefined;
  }

  function updateSelection() {
    const obj = findObject(selected);
    if (obj) {
      selectionBox.setFromObject(obj);
      selectionBox.visible = true;
    } else {
      selectionBox.visible = false;
    }
  }

  function hitAt(clientX: number, clientY: number): Selection {
    if (!root) return null;
    const rect = canvas.getBoundingClientRect();
    pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(pointer, camera);
    const hits = raycaster.intersectObjects(root.children, true);
    for (const hit of hits) {
      let obj: THREE.Object3D | null = hit.object;
      while (obj && !obj.userData.partId && !obj.userData.componentId) obj = obj.parent;
      if (obj?.userData.partId) return { type: 'part', id: obj.userData.partId as string };
      if (obj?.userData.componentId) {
        return { type: 'component', id: obj.userData.componentId as string };
      }
    }
    return null;
  }

  function hitInfo(clientX: number, clientY: number): { id: string; point: Vec3 } | null {
    if (!root) return null;
    const rect = canvas.getBoundingClientRect();
    pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(pointer, camera);
    const hits = raycaster.intersectObjects(root.children, true);
    for (const hit of hits) {
      let obj: THREE.Object3D | null = hit.object;
      while (obj && !obj.userData.partId && !obj.userData.componentId) obj = obj.parent;
      if (obj?.userData.partId) {
        return {
          id: obj.userData.partId as string,
          point: [hit.point.x, hit.point.y, hit.point.z],
        };
      }
    }
    return null;
  }

  function labelFor(selection: Selection): string {
    if (!selection) return '';
    if (selection.type === 'part') {
      return parts.find((p) => p.id === selection.id)?.name ?? 'pieza';
    }
    if (selection.type === 'component') {
      return components.find((c) => c.id === selection.id)?.name ?? 'componente';
    }
    return '';
  }

  function frame(direction?: THREE.Vector3) {
    if (!root) return;
    root.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(root);
    if (box.isEmpty()) return;
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    const radius = Math.max(size.x, size.y, size.z) * 0.5;
    const dir = direction ?? camera.position.clone().sub(controls.target).normalize();
    if (dir.lengthSq() < 1e-6) dir.set(0.25, -1, 0.5).normalize();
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
    const meshes: THREE.Mesh[] = [];
    if (scope === 'selected' && selected?.type === 'part') {
      const mesh = partMeshes.get(selected.id);
      if (mesh) meshes.push(mesh);
    } else {
      meshes.push(...partMeshes.values());
    }
    if (!meshes.length) throw new Error('No hay piezas para exportar.');
    const group = new THREE.Group();
    for (const mesh of meshes) {
      if (!mesh.visible) continue;
      const clone = new THREE.Mesh(mesh.geometry, mesh.material);
      clone.matrixAutoUpdate = false;
      clone.matrix.copy(mesh.matrixWorld);
      group.add(clone);
    }
    group.updateMatrixWorld(true);
    const data = new STLExporter().parse(group, { binary: true }) as unknown as DataView;
    const blob = new Blob([data as unknown as BlobPart], { type: 'model/stl' });
    return { blob, name: 'HL1_ensamble.stl' };
  }

  onMount(() => {
    scene = new THREE.Scene();
    camera = new THREE.PerspectiveCamera(42, 1, 0.1, 10000);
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
    controls.target.set(0, 0, 0);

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

    let pressed = false;
    const onDown = (e: PointerEvent) => {
      pressed = true;
      pointerDown = { x: e.clientX, y: e.clientY };
      hover = null;
    };
    const onUp = (e: PointerEvent) => {
      pressed = false;
      if (Math.hypot(e.clientX - pointerDown.x, e.clientY - pointerDown.y) >= 5) return;
      if (pivotPick) {
        const hit = hitInfo(e.clientX, e.clientY);
        if (hit && hit.id === pivotPick) onpivot(hit.point);
        return;
      }
      onselect(hitAt(e.clientX, e.clientY));
    };
    const onMove = (e: PointerEvent) => {
      if (pressed) return;
      if (pivotPick) canvas.style.cursor = 'crosshair';
      const hit = hitAt(e.clientX, e.clientY);
      if (!hit) {
        hover = null;
        if (!pivotPick) canvas.style.cursor = 'grab';
        return;
      }
      const rect = host.getBoundingClientRect();
      hover = {
        x: e.clientX - rect.left,
        y: e.clientY - rect.top,
        label: labelFor(hit),
      };
      if (!pivotPick) canvas.style.cursor = 'pointer';
    };
    const onLeave = () => {
      hover = null;
      canvas.style.cursor = 'grab';
    };
    canvas.addEventListener('pointerdown', onDown);
    canvas.addEventListener('pointerup', onUp);
    canvas.addEventListener('pointermove', onMove);
    canvas.addEventListener('pointerleave', onLeave);

    let frameId = 0;
    const animate = () => {
      frameId = requestAnimationFrame(animate);
      controls.update();
      renderer.render(scene, camera);
    };
    animate();
    ready = true;

    return () => {
      cancelAnimationFrame(frameId);
      resizeObserver.disconnect();
      canvas.removeEventListener('pointerdown', onDown);
      canvas.removeEventListener('pointerup', onUp);
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerleave', onLeave);
      controls.dispose();
      if (root) disposeObject(root);
      geometryCache.forEach((g) => g.dispose());
      renderer.dispose();
    };
  });

  $effect(() => {
    if (!ready) return;
    const _ = [parts, joints, components, wires];
    void _;
    rebuild();
  });

  $effect(() => {
    const _ = pose;
    void _;
    if (ready) applyPose();
  });

  $effect(() => {
    const _ = selected;
    void _;
    if (ready) updateSelection();
  });
</script>

<div class="viewport" bind:this={host}>
  <canvas bind:this={canvas} aria-label="Visor 3D del ensamble"></canvas>
  {#if hover}
    <div class="hover" style="left:{hover.x}px; top:{hover.y}px">{hover.label}</div>
  {/if}
  {#if loading}
    <div class="overlay">Cargando STL…</div>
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
    background: var(--viewport, #171a1e);
    overflow: hidden;
  }
  canvas {
    width: 100%;
    height: 100%;
    display: block;
    cursor: grab;
    touch-action: none;
  }
  canvas:active { cursor: grabbing; }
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
  .overlay.error { color: #f08c8c; padding: 24px; text-align: center; }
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
