<script lang="ts">
  import { onMount } from 'svelte';
  import * as THREE from 'three';
  import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
  import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';
  import { STLExporter } from 'three/examples/jsm/exporters/STLExporter.js';
  import { base64ToArrayBuffer } from './project2';
  import { componentPreset, jointPartIds, type Component, type Joint, type Part, type Selection, type Vec3, type Wire } from './model';
  import { bboxSize, jointOrder } from './analysis';
  import { buildPrinterRig, type PrinterProfile, type PrinterRig } from './printers';
  import { buildComponentMesh } from './electronics3d';
  import type { ParsedGcode } from './gcode';

  interface Props {
    parts: Part[];
    joints: Joint[];
    pose: Record<string, number>;
    components: Component[];
    wires: Wire[];
    selected: Selection;
    pivotPick: string | null;
    fabricationMode?: boolean;
    printer?: PrinterProfile | null;
    gcode?: ParsedGcode | null;
    gcodeStep?: number;
    collisionPartIds?: string[];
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
    fabricationMode = false,
    printer = null,
    gcode = null,
    gcodeStep = 0,
    collisionPartIds = [],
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
  let wireMeshes = new Map<string, THREE.Mesh>();
  let harnessLocal = new Map<string, THREE.Vector3>();
  let rootAnchor = new THREE.Vector3(0, 16, 0);
  let geometryCache = new Map<string, { key: string; geometry: THREE.BufferGeometry }>();
  let lastSignature = '';
  let lastContentCount = -1;
  let resizeObserver: ResizeObserver;
  let printerRig: PrinterRig | null = null;
  let lastPrinterId = '';
  let gcodeLineObj: THREE.LineSegments | null = null;
  let gcodeVertexBySegment: Int32Array = new Int32Array(0);
  let lastGcodeRef: ParsedGcode | null = null;
  let lastFabMode = false;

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

  function hashString(value: string): number {
    let hash = 5381;
    for (let i = 0; i < value.length; i += 7) {
      hash = ((hash << 5) + hash + value.charCodeAt(i)) | 0;
    }
    return hash;
  }

  function meshKey(part: Part): string {
    return `${part.stlBase64.length}:${hashString(part.stlBase64)}`;
  }

  function geometryFor(part: Part): THREE.BufferGeometry {
    const key = meshKey(part);
    const cached = geometryCache.get(part.id);
    if (cached && cached.key === key) return cached.geometry;
    if (cached) cached.geometry.dispose();
    const geometry = loader.parse(base64ToArrayBuffer(part.stlBase64));
    geometry.computeVertexNormals();
    geometryCache.set(part.id, { key, geometry });
    return geometry;
  }

  function applyCollisionHighlight() {
    const ids = new Set(collisionPartIds);
    for (const [partId, mesh] of partMeshes) {
      const material = mesh.material as THREE.MeshStandardMaterial;
      if (!material || !material.isMeshStandardMaterial) continue;
      if (ids.has(partId)) {
        material.emissive.setHex(0x991b1b);
        material.emissiveIntensity = 0.9;
      } else {
        material.emissive.setHex(0x000000);
        material.emissiveIntensity = 1;
      }
    }
  }

  function signature(): string {
    return JSON.stringify({
      p: parts.map((p) => [p.id, meshKey(p), p.transform, p.color, p.visible]),
      j: joints.map((j) => [j.id, j.partId, j.partIds ?? [], j.parentId, j.pivot, j.axis, j.min, j.max]),
      c: components.map((c) => [c.id, c.kind, c.transform, c.color, c.visible, c.jointId ?? '']),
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
    wireMeshes.forEach((mesh) => mesh.geometry.dispose());
    wireMeshes.clear();
    harnessLocal.clear();

    const nextRoot = new THREE.Group();
    nextRoot.name = 'workbench';
    const jointsByPart = new Map<string, Joint>();
    for (const joint of joints) {
      for (const partId of jointPartIds(joint)) jointsByPart.set(partId, joint);
    }

    const makeJointMarker = (joint: Joint): THREE.Group => {
      const marker = new THREE.Group();
      marker.name = `joint-marker-${joint.id}`;
      const members = new Set(jointPartIds(joint));
      let maxDim = 0;
      for (const part of parts) {
        if (!members.has(part.id)) continue;
        const size = bboxSize(part);
        const scaled = [
          size[0] * Math.abs(part.transform.scale[0]),
          size[1] * Math.abs(part.transform.scale[1]),
          size[2] * Math.abs(part.transform.scale[2]),
        ];
        maxDim = Math.max(maxDim, ...scaled);
      }
      const radius = Math.max(6, Math.min(16, maxDim * 0.12 || 8));
      const tube = Math.max(0.7, radius * 0.09);
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(radius, tube, 8, 30),
        new THREE.MeshBasicMaterial({
          color: 0xff7a1a,
          transparent: true,
          opacity: 0.9,
          depthTest: false,
        }),
      );
      if (joint.axis === 'x') ring.rotation.y = Math.PI / 2;
      else if (joint.axis === 'y') ring.rotation.x = Math.PI / 2;
      ring.renderOrder = 999;
      marker.add(ring);
      const axisMesh = new THREE.Mesh(
        new THREE.CylinderGeometry(tube * 0.7, tube * 0.7, radius * 2.2, 8),
        new THREE.MeshBasicMaterial({
          color: 0xffc078,
          transparent: true,
          opacity: 0.9,
          depthTest: false,
        }),
      );
      if (joint.axis === 'x') axisMesh.rotation.z = Math.PI / 2;
      else if (joint.axis === 'z') axisMesh.rotation.x = Math.PI / 2;
      axisMesh.renderOrder = 999;
      marker.add(axisMesh);
      marker.userData.jointId = joint.id;
      return marker;
    };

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
        group.add(makeJointMarker(joint));
        (parentGroup ?? nextRoot).add(group);
        jointGroups.set(joint.id, group);
        harnessLocal.set(joint.id, computeJointAnchor(joint));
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
      const attachJoint = component.jointId
        ? joints.find((j) => j.id === component.jointId)
        : undefined;
      const attachGroup = attachJoint ? jointGroups.get(attachJoint.id) : undefined;
      if (attachJoint && attachGroup) {
        group.position.set(
          component.transform.position[0] - attachJoint.pivot[0],
          component.transform.position[1] - attachJoint.pivot[1],
          component.transform.position[2] - attachJoint.pivot[2],
        );
        attachGroup.add(group);
      } else {
        group.position.set(...component.transform.position);
        nextRoot.add(group);
      }
      group.rotation.set(
        THREE.MathUtils.degToRad(component.transform.rotation[0]),
        THREE.MathUtils.degToRad(component.transform.rotation[1]),
        THREE.MathUtils.degToRad(component.transform.rotation[2]),
      );
      group.scale.set(...component.transform.scale);
      group.userData.componentId = component.id;

      const mesh3d = buildComponentMesh(component.kind);
      group.add(mesh3d);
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
      componentGroups.set(component.id, group);
    }

    const staticComponents = components.filter((c) => c.visible && !c.jointId);
    if (staticComponents.length) {
      const avg = staticComponents.reduce(
        (sum, c) => {
          sum.x += c.transform.position[0];
          sum.y += c.transform.position[1];
          sum.z += c.transform.position[2];
          return sum;
        },
        { x: 0, y: 0, z: 0 },
      );
      rootAnchor = new THREE.Vector3(
        avg.x / staticComponents.length,
        avg.y / staticComponents.length + 16,
        avg.z / staticComponents.length,
      );
    } else {
      rootAnchor = new THREE.Vector3(0, 16, 0);
    }

    for (const wire of wires) {
      const color = wireColor(wire.net);
      const mesh = new THREE.Mesh(
        new THREE.BufferGeometry(),
        new THREE.MeshStandardMaterial({ color, roughness: 0.42, metalness: 0.08 }),
      );
      mesh.userData.wireId = wire.id;
      mesh.visible = false;
      nextRoot.add(mesh);
      wireMeshes.set(wire.id, mesh);
    }

    root = nextRoot;
    root.visible = !fabricationMode;
    scene.add(root);
    applyPose();
    applyCollisionHighlight();
    updateSelection();

    const contentCount = parts.length + components.length;
    if (contentCount > 0 && contentCount !== lastContentCount) {
      lastContentCount = contentCount;
      frame();
    } else {
      lastContentCount = contentCount;
    }
  }

  function pinWorld(ref: string): THREE.Vector3 | null {
    const separator = ref.indexOf(':');
    if (separator <= 0) return null;
    const componentId = ref.slice(0, separator);
    const pinId = ref.slice(separator + 1);
    const component = components.find((c) => c.id === componentId);
    const group = componentGroups.get(componentId);
    if (!component || !group) return null;
    const pin = component.pins.find((p) => p.id === pinId);
    if (!pin) return null;
    return new THREE.Vector3(...pin.local).applyMatrix4(group.matrixWorld);
  }

  function updateWireLines() {
    if (!root) return;
    root.updateMatrixWorld(true);
    for (const wire of wires) {
      const mesh = wireMeshes.get(wire.id);
      if (!mesh) continue;
      const a = pinWorld(wire.a);
      const b = pinWorld(wire.b);
      if (!a || !b) {
        mesh.visible = false;
        continue;
      }
      const curve = wireCurve(wire, a, b);
      const tubular = Math.max(18, Math.min(64, Math.round(curve.getLength() / 7)));
      const old = mesh.geometry;
      mesh.geometry = new THREE.TubeGeometry(curve, tubular, 0.9, 6, false);
      old.dispose();
      mesh.visible = true;
    }
  }

  function computeJointAnchor(joint: Joint): THREE.Vector3 {
    const members = new Set(jointPartIds(joint));
    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    let found = false;
    for (const part of parts) {
      if (!members.has(part.id)) continue;
      found = true;
      const tr = part.transform;
      const offset: [number, number, number] = [
        tr.position[0] - joint.pivot[0],
        tr.position[1] - joint.pivot[1],
        tr.position[2] - joint.pivot[2],
      ];
      const bbMin = part.metrics.bboxMin;
      const bbMax = part.metrics.bboxMax;
      for (let axis = 0; axis < 3; axis++) {
        const a = offset[axis] + Math.min(bbMin[axis] * tr.scale[axis], bbMax[axis] * tr.scale[axis]);
        const b = offset[axis] + Math.max(bbMin[axis] * tr.scale[axis], bbMax[axis] * tr.scale[axis]);
        if (axis === 0) { minX = Math.min(minX, a); maxX = Math.max(maxX, b); }
        else if (axis === 1) { minY = Math.min(minY, a); maxY = Math.max(maxY, b); }
        else { minZ = Math.min(minZ, a); maxZ = Math.max(maxZ, b); }
      }
    }
    if (!found) return new THREE.Vector3(0, 0, 0);
    // Arnés por la cara posterior local (+Y) del eslabón, a media altura.
    return new THREE.Vector3((minX + maxX) / 2, maxY + 1, (minZ + maxZ) / 2);
  }

  function jointChain(jointId: string | null): string[] {
    const chain: string[] = [];
    const seen = new Set<string>();
    let current = jointId ? joints.find((j) => j.id === jointId) ?? null : null;
    while (current && !seen.has(current.id)) {
      seen.add(current.id);
      chain.push(current.id);
      current = current.parentId
        ? joints.find((j) => jointPartIds(j).includes(current!.parentId!)) ?? null
        : null;
    }
    return chain;
  }

  function wireLane(net: string): { x: number; y: number; color: number } {
    if (/gnd|v-/i.test(net)) return { x: -1.8, y: 0, color: 0x343a42 };
    if (/v\+|pwr|power/i.test(net)) return { x: 0, y: 0.8, color: 0xd94b3c };
    return { x: 1.8, y: 1.6, color: 0xe8752a };
  }

  function wireColor(net: string): number {
    return wireLane(net).color;
  }

  function jointAnchorWorld(jointId: string): THREE.Vector3 | null {
    const group = jointGroups.get(jointId);
    const local = harnessLocal.get(jointId);
    if (!group || !local) return null;
    return local.clone().applyMatrix4(group.matrixWorld);
  }

  function wireCurve(
    wire: Wire,
    a: THREE.Vector3,
    b: THREE.Vector3,
  ): THREE.Curve<THREE.Vector3> {
    const lane = wireLane(wire.net);
    const compA = components.find((c) => wire.a.startsWith(`${c.id}:`));
    const compB = components.find((c) => wire.b.startsWith(`${c.id}:`));
    const chainA = jointChain(compA?.jointId ?? null);
    const chainB = jointChain(compB?.jointId ?? null);

    let lcaIndexA = -1;
    let lcaId: string | null = null;
    for (let i = 0; i < chainA.length; i++) {
      if (chainB.includes(chainA[i])) {
        lcaId = chainA[i];
        lcaIndexA = i;
        break;
      }
    }
    const anchorIds: string[] = [];
    if (lcaId) {
      const lcaIndexB = chainB.indexOf(lcaId);
      for (let i = 0; i <= lcaIndexA; i++) anchorIds.push(chainA[i]);
      for (let i = lcaIndexB - 1; i >= 0; i--) anchorIds.push(chainB[i]);
    } else {
      for (const id of chainA) anchorIds.push(id);
      for (const id of [...chainB].reverse()) anchorIds.push(id);
    }

    const points: THREE.Vector3[] = [a.clone()];
    const dist = a.distanceTo(b);
    if (anchorIds.length > 0) {
      for (const id of anchorIds) {
        const world = jointAnchorWorld(id);
        if (!world) continue;
        world.x += lane.x;
        world.y += lane.y;
        points.push(world);
      }
    } else if (dist > 55) {
      const root = rootAnchor.clone();
      root.x += lane.x;
      root.y += lane.y;
      points.push(root);
    }
    points.push(b.clone());

    if (points.length === 2) {
      const mid = a.clone().add(b).multiplyScalar(0.5);
      mid.y += 3 + dist * 0.06;
      mid.x += lane.x * 0.5;
      mid.z += 2;
      return new THREE.QuadraticBezierCurve3(a.clone(), mid, b.clone());
    }
    return new THREE.CatmullRomCurve3(points, false, 'centripetal', 0.5);
  }

  function applyPose() {
    for (const [jointId, group] of jointGroups) {
      const joint = joints.find((j) => j.id === jointId);
      if (!joint) continue;
      const value = pose[jointId] ?? joint.value;
      group.rotation.set(0, 0, 0);
      group.rotation[joint.axis] = THREE.MathUtils.degToRad(value);
    }
    updateWireLines();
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
    const targetObj = fabricationMode && printerRig ? printerRig.root : root;
    if (!targetObj) return;
    targetObj.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(targetObj);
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

  function rebuildPrinter() {
    if (!scene) return;
    if (root) root.visible = !fabricationMode;
    grid.visible = !fabricationMode;

    if (!fabricationMode || !printer) {
      if (printerRig) printerRig.root.visible = false;
      lastFabMode = fabricationMode;
      return;
    }

    const sig = `${printer.id}:${printer.buildVolume.join(',')}:${printer.kinematics}`;
    if (!printerRig || lastPrinterId !== sig) {
      if (printerRig) {
        scene.remove(printerRig.root);
        disposeObject(printerRig.root);
        printerRig = null;
        gcodeLineObj = null;
        lastGcodeRef = null;
      }
      printerRig = buildPrinterRig(printer);
      scene.add(printerRig.root);
      lastPrinterId = sig;
    }
    printerRig.root.visible = true;
    selectionBox.visible = false;

    if (!lastFabMode && fabricationMode) {
      frame(new THREE.Vector3(0.45, -1, 0.55).normalize());
    }
    lastFabMode = fabricationMode;
    rebuildGcodeMesh();
    updateGcodeStep();
  }

  function rebuildGcodeMesh() {
    if (!printerRig || !printer) return;
    if (gcode === lastGcodeRef) return;
    lastGcodeRef = gcode;

    if (gcodeLineObj) {
      printerRig.bedGroup.remove(gcodeLineObj);
      gcodeLineObj.geometry.dispose();
      (gcodeLineObj.material as THREE.Material).dispose();
      gcodeLineObj = null;
      gcodeVertexBySegment = new Int32Array(0);
    }

    if (!gcode || gcode.segments.length === 0) return;

    const [bx, by] = printer.buildVolume;
    const extCount = gcode.stats.extrusionCount;
    const positions = new Float32Array(extCount * 6);
    const vertexBySeg = new Int32Array(gcode.segments.length);
    let v = 0;

    for (let i = 0; i < gcode.segments.length; i++) {
      const s = gcode.segments[i];
      if (s.extrude) {
        const base = v * 3;
        positions[base] = s.x1 - bx / 2;
        positions[base + 1] = s.y1 - by / 2;
        positions[base + 2] = s.z1;
        positions[base + 3] = s.x2 - bx / 2;
        positions[base + 4] = s.y2 - by / 2;
        positions[base + 5] = s.z2;
        v += 2;
      }
      vertexBySeg[i] = v;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setDrawRange(0, v);
    const mat = new THREE.LineBasicMaterial({ color: 0xe8590c, transparent: true, opacity: 0.9 });
    gcodeLineObj = new THREE.LineSegments(geo, mat);
    gcodeLineObj.name = 'gcode-toolpath';
    printerRig.bedGroup.add(gcodeLineObj);
    gcodeVertexBySegment = vertexBySeg;
  }

  function updateGcodeStep() {
    if (!printerRig || !printer) return;
    if (!gcode || gcode.segments.length === 0) {
      printerRig.updateKinematics(printer.buildVolume[0] / 2, printer.buildVolume[1] / 2, 15);
      return;
    }
    const clamped = Math.max(0, Math.min(gcode.segments.length, Math.floor(gcodeStep)));
    if (gcodeLineObj) {
      const drawVerts = clamped === 0 ? 0 : gcodeVertexBySegment[clamped - 1] ?? 0;
      gcodeLineObj.geometry.setDrawRange(0, drawVerts);
    }
    const seg = clamped > 0 ? gcode.segments[clamped - 1] : gcode.segments[0];
    printerRig.updateKinematics(seg.x2, seg.y2, seg.z2);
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
    return { blob, name: 'RoboBench_ensamble.stl' };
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
      geometryCache.forEach((entry) => entry.geometry.dispose());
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
    const _ = collisionPartIds;
    void _;
    if (ready) applyCollisionHighlight();
  });

  $effect(() => {
    const _ = selected;
    void _;
    if (ready) updateSelection();
  });

  $effect(() => {
    const _ = [fabricationMode, printer, gcode];
    void _;
    if (ready) rebuildPrinter();
  });

  $effect(() => {
    const _ = [gcodeStep, gcode, fabricationMode];
    void _;
    if (ready && fabricationMode) updateGcodeStep();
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
