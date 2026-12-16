import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { STLExporter } from 'three/examples/jsm/exporters/STLExporter.js';
import { computeMetrics } from './analysis';
import type { MeshMetrics, Vec3 } from './model';

export type GeometryAxis = 'x' | 'y' | 'z';

interface ShapeBase {
  position?: Vec3;
  rotation?: Vec3;
}

export interface BoxShape extends ShapeBase {
  type: 'box';
  size: Vec3;
}

export interface CylinderShape extends ShapeBase {
  type: 'cylinder';
  radius: number;
  height: number;
  /** Eje del cilindro; por defecto z (Z arriba). */
  axis?: GeometryAxis;
  innerRadius?: number;
  segments?: number;
}

export interface TubeShape extends ShapeBase {
  type: 'tube';
  outerRadius: number;
  innerRadius: number;
  height: number;
  axis?: GeometryAxis;
  segments?: number;
}

export interface SphereShape extends ShapeBase {
  type: 'sphere';
  radius: number;
  segments?: number;
}

export interface TorusShape extends ShapeBase {
  type: 'torus';
  radius: number;
  tube: number;
  segments?: number;
  tubeSegments?: number;
  arcDeg?: number;
}

export type GeometryShape = BoxShape | CylinderShape | TubeShape | SphereShape | TorusShape;

export interface GeometrySpec {
  shapes: GeometryShape[];
}

export interface GeneratedPartMesh {
  stlBase64: string;
  metrics: MeshMetrics;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const finite = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);

function num(
  value: unknown,
  label: string,
  opts: { min?: number; max?: number; integer?: boolean } = {},
): number {
  if (!finite(value)) throw new Error(`${label} debe ser un número finito`);
  if (opts.min !== undefined && value < opts.min) {
    throw new Error(`${label} debe ser >= ${opts.min}`);
  }
  if (opts.max !== undefined && value > opts.max) {
    throw new Error(`${label} debe ser <= ${opts.max}`);
  }
  if (opts.integer && !Number.isInteger(value)) {
    throw new Error(`${label} debe ser entero`);
  }
  return value;
}

function optionalVec3(value: unknown, label: string): Vec3 | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.length !== 3 || !value.every(finite)) {
    throw new Error(`${label} debe ser [x, y, z] numérico`);
  }
  return [value[0], value[1], value[2]];
}

function vec3(value: unknown, label: string): Vec3 {
  if (!Array.isArray(value) || value.length !== 3 || !value.every(finite)) {
    throw new Error(`${label} debe ser [x, y, z] numérico`);
  }
  return [value[0], value[1], value[2]];
}

function axisOf(value: unknown, label: string): GeometryAxis {
  if (value === undefined) return 'z';
  if (value === 'x' || value === 'y' || value === 'z') return value;
  throw new Error(`${label} debe ser "x", "y" o "z"`);
}

function parseShape(raw: unknown, label: string): GeometryShape {
  if (!isRecord(raw)) throw new Error(`${label} debe ser un objeto`);
  const type = raw.type;
  const base = {
    position: optionalVec3(raw.position, `${label}.position`),
    rotation: optionalVec3(raw.rotation, `${label}.rotation`),
  };
  if (type === 'box') {
    const size = vec3(raw.size, `${label}.size`);
    if (size.some((n) => n <= 0)) throw new Error(`${label}.size debe ser positivo`);
    return { type, size, ...base };
  }
  if (type === 'cylinder') {
    const radius = num(raw.radius, `${label}.radius`, { min: 0.001 });
    const height = num(raw.height, `${label}.height`, { min: 0.001 });
    const innerRadius =
      raw.innerRadius === undefined
        ? undefined
        : num(raw.innerRadius, `${label}.innerRadius`, { min: 0 });
    if (innerRadius !== undefined && innerRadius >= radius) {
      throw new Error(`${label}.innerRadius debe ser menor que radius`);
    }
    const segments =
      raw.segments === undefined
        ? undefined
        : num(raw.segments, `${label}.segments`, { min: 3, max: 128, integer: true });
    return {
      type,
      radius,
      height,
      ...(raw.axis !== undefined ? { axis: axisOf(raw.axis, `${label}.axis`) } : {}),
      ...(innerRadius !== undefined && innerRadius > 0 ? { innerRadius } : {}),
      ...(segments !== undefined ? { segments } : {}),
      ...base,
    };
  }
  if (type === 'tube') {
    const outerRadius = num(raw.outerRadius, `${label}.outerRadius`, { min: 0.001 });
    const innerRadius = num(raw.innerRadius, `${label}.innerRadius`, { min: 0.001 });
    if (innerRadius >= outerRadius) {
      throw new Error(`${label}.innerRadius debe ser menor que outerRadius`);
    }
    const height = num(raw.height, `${label}.height`, { min: 0.001 });
    const segments =
      raw.segments === undefined
        ? undefined
        : num(raw.segments, `${label}.segments`, { min: 3, max: 128, integer: true });
    return {
      type,
      outerRadius,
      innerRadius,
      height,
      ...(raw.axis !== undefined ? { axis: axisOf(raw.axis, `${label}.axis`) } : {}),
      ...(segments !== undefined ? { segments } : {}),
      ...base,
    };
  }
  if (type === 'sphere') {
    const radius = num(raw.radius, `${label}.radius`, { min: 0.001 });
    const segments =
      raw.segments === undefined
        ? undefined
        : num(raw.segments, `${label}.segments`, { min: 6, max: 96, integer: true });
    return { type, radius, ...(segments !== undefined ? { segments } : {}), ...base };
  }
  if (type === 'torus') {
    const radius = num(raw.radius, `${label}.radius`, { min: 0.001 });
    const tube = num(raw.tube, `${label}.tube`, { min: 0.001 });
    const segments =
      raw.segments === undefined
        ? undefined
        : num(raw.segments, `${label}.segments`, { min: 3, max: 160, integer: true });
    const tubeSegments =
      raw.tubeSegments === undefined
        ? undefined
        : num(raw.tubeSegments, `${label}.tubeSegments`, {
            min: 3,
            max: 64,
            integer: true,
          });
    const arcDeg =
      raw.arcDeg === undefined
        ? undefined
        : num(raw.arcDeg, `${label}.arcDeg`, { min: 1, max: 360 });
    return {
      type,
      radius,
      tube,
      ...(segments !== undefined ? { segments } : {}),
      ...(tubeSegments !== undefined ? { tubeSegments } : {}),
      ...(arcDeg !== undefined ? { arcDeg } : {}),
      ...base,
    };
  }
  throw new Error(
    `${label}.type inválido "${String(type)}" (usa: box, cylinder, tube, sphere, torus)`,
  );
}

export function parseGeometrySpec(raw: unknown, label = 'geometry'): GeometrySpec {
  const shapesRaw = Array.isArray(raw)
    ? raw
    : isRecord(raw) && Array.isArray(raw.shapes)
      ? raw.shapes
      : null;
  if (!shapesRaw) throw new Error(`${label} debe ser una lista de shapes o { shapes: [...] }`);
  if (shapesRaw.length === 0) throw new Error(`${label} necesita al menos un shape`);
  if (shapesRaw.length > 500) throw new Error(`${label} tiene demasiados shapes (máx. 500)`);
  return {
    shapes: shapesRaw.map((item, index) => parseShape(item, `${label}.shapes[${index}]`)),
  };
}

function orientAxis(geometry: THREE.BufferGeometry, axis: GeometryAxis) {
  // Los primitivos se generan con el eje largo en Y (Three.js).
  if (axis === 'z') geometry.rotateX(Math.PI / 2);
  else if (axis === 'x') geometry.rotateZ(-Math.PI / 2);
}

function hollowCylinder(
  outerRadius: number,
  innerRadius: number,
  height: number,
  segments: number,
): THREE.BufferGeometry {
  const half = height / 2;
  const points = [
    new THREE.Vector2(outerRadius, -half),
    new THREE.Vector2(outerRadius, half),
    new THREE.Vector2(innerRadius, half),
    new THREE.Vector2(innerRadius, -half),
    new THREE.Vector2(outerRadius, -half),
  ];
  return new THREE.LatheGeometry(points, segments);
}

function shapeGeometry(shape: GeometryShape): THREE.BufferGeometry {
  if (shape.type === 'box') {
    return new THREE.BoxGeometry(shape.size[0], shape.size[1], shape.size[2]);
  }
  if (shape.type === 'sphere') {
    const seg = shape.segments ?? 24;
    return new THREE.SphereGeometry(shape.radius, seg, Math.max(6, Math.round(seg * 0.6)));
  }
  if (shape.type === 'torus') {
    const arc = ((shape.arcDeg ?? 360) * Math.PI) / 180;
    return new THREE.TorusGeometry(
      shape.radius,
      shape.tube,
      shape.tubeSegments ?? 12,
      shape.segments ?? 32,
      arc,
    );
  }
  if (shape.type === 'tube') {
    const geometry = hollowCylinder(
      shape.outerRadius,
      shape.innerRadius,
      shape.height,
      shape.segments ?? 32,
    );
    orientAxis(geometry, shape.axis ?? 'z');
    return geometry;
  }
  // cylinder (sólido o hueco si trae innerRadius)
  const segments = shape.segments ?? 32;
  const geometry =
    shape.innerRadius && shape.innerRadius > 0
      ? hollowCylinder(shape.radius, shape.innerRadius, shape.height, segments)
      : new THREE.CylinderGeometry(shape.radius, shape.radius, shape.height, segments);
  orientAxis(geometry, shape.axis ?? 'z');
  return geometry;
}

function normalizeForMerge(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  const result = geometry.index ? geometry.toNonIndexed() : geometry;
  if (result !== geometry) geometry.dispose();
  for (const name of Object.keys(result.attributes)) {
    if (name !== 'position' && name !== 'normal') result.deleteAttribute(name);
  }
  if (!result.getAttribute('normal')) result.computeVertexNormals();
  return result;
}

/** Construye una BufferGeometry fusionada a partir de una receta paramétrica. */
export function buildGeometryFromSpec(spec: GeometrySpec): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  try {
    for (const shape of spec.shapes) {
      const geometry = shapeGeometry(shape);
      const position = new THREE.Vector3(...(shape.position ?? [0, 0, 0]));
      const rotation = shape.rotation
        ? new THREE.Euler(
            THREE.MathUtils.degToRad(shape.rotation[0]),
            THREE.MathUtils.degToRad(shape.rotation[1]),
            THREE.MathUtils.degToRad(shape.rotation[2]),
          )
        : new THREE.Euler(0, 0, 0);
      const matrix = new THREE.Matrix4().compose(
        position,
        new THREE.Quaternion().setFromEuler(rotation),
        new THREE.Vector3(1, 1, 1),
      );
      geometry.applyMatrix4(matrix);
      parts.push(normalizeForMerge(geometry));
    }
    const merged = mergeGeometries(parts, false);
    if (!merged) throw new Error('No se pudieron fusionar los shapes de geometry');
    return merged;
  } finally {
    for (const part of parts) part.dispose();
  }
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

/** Genera malla STL (base64) y métricas a partir de una receta de geometría. */
export function generatePartMesh(spec: GeometrySpec): GeneratedPartMesh {
  const geometry = buildGeometryFromSpec(spec);
  try {
    const metrics = computeMetrics(geometry);
    const mesh = new THREE.Mesh(geometry);
    mesh.updateMatrixWorld(true);
    const exporter = new STLExporter();
    const output = exporter.parse(mesh, { binary: true }) as unknown;
    let bytes: Uint8Array;
    if (output instanceof ArrayBuffer) {
      bytes = new Uint8Array(output);
    } else if (ArrayBuffer.isView(output)) {
      bytes = new Uint8Array(output.buffer, output.byteOffset, output.byteLength);
    } else {
      bytes = new TextEncoder().encode(String(output));
    }
    return { stlBase64: bytesToBase64(bytes), metrics };
  } finally {
    geometry.dispose();
  }
}
