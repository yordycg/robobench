import type {
  Component,
  ComponentKind,
  Joint,
  Keyframe,
  MeshMetrics,
  Part,
  PartTransform,
  Project,
  Vec3,
  Wire,
} from './model';

/**
 * Sustituye la malla de una pieza conservando id, nombre, material,
 * transformación, joints y keyframes asociados.
 */
export function replacePartMesh(part: Part, stlBase64: string, metrics: MeshMetrics): Part {
  return { ...part, stlBase64, metrics };
}

export function newId(prefix = 'id'): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 9)}`;
}

const isVec3 = (v: unknown): v is Vec3 =>
  Array.isArray(v) &&
  v.length === 3 &&
  v.every((n) => typeof n === 'number' && Number.isFinite(n));

const isTransform = (t: unknown): t is PartTransform => {
  if (!t || typeof t !== 'object') return false;
  const o = t as Record<string, unknown>;
  return isVec3(o.position) && isVec3(o.rotation) && isVec3(o.scale);
};

function sanitizePart(raw: unknown): Part {
  if (!raw || typeof raw !== 'object') throw new Error('Pieza inválida');
  const p = raw as Record<string, unknown>;
  if (typeof p.id !== 'string' || typeof p.name !== 'string') {
    throw new Error('Pieza sin id o nombre');
  }
  if (typeof p.stlBase64 !== 'string' || !p.stlBase64) {
    throw new Error(`Pieza ${p.name} sin STL`);
  }
  if (!isTransform(p.transform)) throw new Error(`Transformación inválida en ${p.name}`);
  if (!isVec3(p.color)) throw new Error(`Color inválido en ${p.name}`);
  const metrics = p.metrics as Record<string, unknown> | undefined;
  if (!metrics || !isVec3(metrics.bboxMin) || !isVec3(metrics.bboxMax)) {
    throw new Error(`Métricas inválidas en ${p.name}`);
  }
  return {
    id: p.id,
    name: p.name,
    stlBase64: p.stlBase64,
    color: p.color,
    material: typeof p.material === 'string' ? p.material : 'pla',
    density: typeof p.density === 'number' ? p.density : 1.24,
    transform: p.transform,
    metrics: {
      triangles: Number(metrics.triangles ?? 0),
      volumeMm3: Number(metrics.volumeMm3 ?? 0),
      areaMm2: Number(metrics.areaMm2 ?? 0),
      bboxMin: metrics.bboxMin,
      bboxMax: metrics.bboxMax,
      comMm: isVec3(metrics.comMm) ? metrics.comMm : [0, 0, 0],
      closed: typeof metrics.closed === 'boolean' ? metrics.closed : null,
    },
    visible: p.visible !== false,
  };
}

function sanitizeJoint(raw: unknown): Joint {
  if (!raw || typeof raw !== 'object') throw new Error('Joint inválido');
  const j = raw as Record<string, unknown>;
  if (typeof j.id !== 'string' || typeof j.partId !== 'string') {
    throw new Error('Joint sin id o pieza');
  }
  if (!isVec3(j.pivot)) throw new Error(`Pivote inválido en ${j.name ?? j.id}`);
  const axis = j.axis === 'x' || j.axis === 'y' || j.axis === 'z' ? j.axis : 'y';
  const members = Array.isArray(j.partIds)
    ? j.partIds.filter((id): id is string => typeof id === 'string' && id.length > 0)
    : [];
  const allMembers = [j.partId, ...members.filter((id) => id !== j.partId)];
  return {
    id: j.id,
    name: typeof j.name === 'string' ? j.name : 'Joint',
    partId: j.partId,
    ...(allMembers.length > 1 ? { partIds: allMembers } : {}),
    parentId: typeof j.parentId === 'string' ? j.parentId : null,
    pivot: j.pivot,
    axis,
    min: typeof j.min === 'number' ? j.min : -90,
    max: typeof j.max === 'number' ? j.max : 90,
    value: typeof j.value === 'number' ? j.value : 0,
  };
}

function sanitizeComponent(raw: unknown): Component {
  if (!raw || typeof raw !== 'object') throw new Error('Componente inválido');
  const c = raw as Record<string, unknown>;
  if (typeof c.id !== 'string' || typeof c.name !== 'string') {
    throw new Error('Componente sin id o nombre');
  }
  if (!isTransform(c.transform)) throw new Error(`Transformación inválida en ${c.name}`);
  if (!Array.isArray(c.pins)) throw new Error(`Pines inválidos en ${c.name}`);
  return {
    id: c.id,
    name: c.name,
    kind: c.kind as ComponentKind,
    color: isVec3(c.color) ? c.color : [148, 164, 174],
    transform: c.transform,
    visible: c.visible !== false,
    ...(typeof c.jointId === 'string' && c.jointId.trim() ? { jointId: c.jointId.trim() } : {}),
    pins: c.pins as Component['pins'],
    props: (c.props as Component['props']) ?? {},
  };
}

function sanitizeWire(raw: unknown): Wire {
  if (!raw || typeof raw !== 'object') throw new Error('Cable inválido');
  const w = raw as Record<string, unknown>;
  if (typeof w.id !== 'string' || typeof w.a !== 'string' || typeof w.b !== 'string') {
    throw new Error('Cable sin extremos');
  }
  return { id: w.id, a: w.a, b: w.b, net: typeof w.net === 'string' ? w.net : 'net' };
}

function sanitizeKeyframe(raw: unknown): Keyframe {
  if (!raw || typeof raw !== 'object') throw new Error('Keyframe inválido');
  const k = raw as Record<string, unknown>;
  if (typeof k.id !== 'string' || typeof k.jointId !== 'string' || typeof k.time !== 'number') {
    throw new Error('Keyframe inválido');
  }
  return {
    id: k.id,
    time: k.time,
    jointId: k.jointId,
    value: typeof k.value === 'number' ? k.value : 0,
  };
}

export function createProject(): Project {
  return {
    version: 2,
    name: 'RoboBench · proyecto',
    author: '',
    notes: '',
    parts: [],
    joints: [],
    components: [],
    wires: [],
    sequence: [],
  };
}

export function serializeProject(project: Project): string {
  return JSON.stringify(project, null, 2) + '\n';
}

export function parseProject(text: string): Project {
  const raw = JSON.parse(text) as Record<string, unknown>;
  if (raw.version !== 2) throw new Error('Versión de proyecto no soportada');
  if (typeof raw.name !== 'string') throw new Error('Proyecto sin nombre');
  const parts = Array.isArray(raw.parts) ? raw.parts.map(sanitizePart) : [];
  const partIds = new Set(parts.map((p) => p.id));
  const joints = Array.isArray(raw.joints) ? raw.joints.map(sanitizeJoint) : [];
  for (const joint of joints) {
    for (const id of [joint.partId, ...(joint.partIds ?? [])]) {
      if (!partIds.has(id)) throw new Error(`Joint sin pieza: ${joint.name}`);
    }
    if (joint.parentId && !partIds.has(joint.parentId)) {
      throw new Error(`Joint con padre inexistente: ${joint.name}`);
    }
  }
  return {
    version: 2,
    name: raw.name,
    author: typeof raw.author === 'string' ? raw.author : '',
    notes: typeof raw.notes === 'string' ? raw.notes : '',
    parts,
    joints,
    components: Array.isArray(raw.components)
      ? raw.components.map(sanitizeComponent)
      : [],
    wires: Array.isArray(raw.wires) ? raw.wires.map(sanitizeWire) : [],
    sequence: Array.isArray(raw.sequence) ? raw.sequence.map(sanitizeKeyframe) : [],
  };
}

export function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export function base64ToArrayBuffer(base64: string): ArrayBuffer {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}

export function safeFileName(name: string): string {
  const base = name.trim() || 'RoboBench_proyecto';
  return base.replace(/[^\p{L}\p{N}_-]+/gu, '_').replace(/_+/g, '_');
}

export function downloadText(filename: string, text: string, mime = 'application/json'): void {
  const blob = new Blob([text], { type: mime });
  downloadBlob(blob, filename);
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function defaultTransform(position: Vec3 = [0, 0, 0]): PartTransform {
  return {
    position,
    rotation: [0, 0, 0],
    scale: [1, 1, 1],
  };
}

