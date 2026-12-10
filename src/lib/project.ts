import type { CustomPart, Project, Transform, Vec3 } from './types';

const isVec3 = (v: unknown): v is Vec3 =>
  Array.isArray(v) && v.length === 3 && v.every((n) => typeof n === 'number' && Number.isFinite(n));

const isTransform = (t: unknown): t is Transform => {
  if (!t || typeof t !== 'object') return false;
  const x = t as Record<string, unknown>;
  return isVec3(x.position) && isVec3(x.rotation) && isVec3(x.scale);
};

export function newId(prefix = 'part'): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 9)}`;
}

export function createProject(model: string): Project {
  return {
    version: 1,
    name: 'HL1 · Módulo F',
    author: '',
    model,
    pose: { ankle: 0, toe: 0 },
    explode: 0,
    cut: false,
    visibility: {},
    parts: [],
    notes: '',
  };
}

export function serializeProject(project: Project): string {
  return JSON.stringify(project, null, 2) + '\n';
}

function sanitizePart(raw: unknown): CustomPart {
  if (!raw || typeof raw !== 'object') throw new Error('Pieza inválida');
  const p = raw as Record<string, unknown>;
  if (typeof p.id !== 'string' || typeof p.name !== 'string') {
    throw new Error('Pieza sin id o nombre');
  }
  if (p.kind !== 'imported' && p.kind !== 'primitive') {
    throw new Error(`Tipo de pieza inválido: ${String(p.kind)}`);
  }
  if (!isTransform(p.transform)) throw new Error(`Transformación inválida en ${p.name}`);
  if (!isVec3(p.color)) throw new Error(`Color inválido en ${p.name}`);
  if (p.kind === 'imported' && typeof p.stlBase64 !== 'string') {
    throw new Error(`STL importado sin datos en ${p.name}`);
  }
  return {
    id: p.id,
    name: p.name,
    kind: p.kind,
    primitive: typeof p.primitive === 'string' ? (p.primitive as CustomPart['primitive']) : undefined,
    stlBase64: typeof p.stlBase64 === 'string' ? p.stlBase64 : undefined,
    color: p.color,
    mass_g: typeof p.mass_g === 'number' && Number.isFinite(p.mass_g) ? p.mass_g : 0,
    group:
      p.group === 'foot' || p.group === 'toe' || p.group === 'fixed' ? p.group : 'fixed',
    transform: p.transform,
    visible: p.visible !== false,
  };
}

export function parseProject(text: string): Project {
  const raw = JSON.parse(text) as Record<string, unknown>;
  if (raw.version !== 1) throw new Error('Versión de proyecto no soportada');
  if (typeof raw.name !== 'string' || typeof raw.model !== 'string') {
    throw new Error('Proyecto sin nombre o modelo');
  }
  const pose = raw.pose as Record<string, unknown> | undefined;
  if (!pose || typeof pose.ankle !== 'number' || typeof pose.toe !== 'number') {
    throw new Error('Pose inválida');
  }
  const visibility: Record<string, boolean> = {};
  if (raw.visibility && typeof raw.visibility === 'object') {
    for (const [key, value] of Object.entries(raw.visibility as Record<string, unknown>)) {
      if (typeof value === 'boolean') visibility[key] = value;
    }
  }
  const parts = Array.isArray(raw.parts) ? raw.parts.map(sanitizePart) : [];
  return {
    version: 1,
    name: raw.name,
    author: typeof raw.author === 'string' ? raw.author : '',
    model: raw.model,
    pose: { ankle: pose.ankle, toe: pose.toe },
    explode: typeof raw.explode === 'number' ? raw.explode : 0,
    cut: raw.cut === true,
    visibility,
    parts,
    notes: typeof raw.notes === 'string' ? raw.notes : '',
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

export function downloadText(filename: string, text: string, mime = 'application/json'): void {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function safeFileName(name: string): string {
  const base = name.trim() || 'HL1_proyecto';
  return base.replace(/[^\p{L}\p{N}_-]+/gu, '_').replace(/_+/g, '_');
}
