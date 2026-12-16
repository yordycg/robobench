import * as THREE from 'three';
import type { BufferGeometry } from 'three';
import { jointPartIds } from './model';
import type {
  Component,
  Joint,
  Keyframe,
  MeshMetrics,
  Part,
  Vec3,
  Wire,
} from './model';

const vec = (a: Vec3, b: Vec3, c: Vec3) => {
  const ux = b[0] - a[0];
  const uy = b[1] - a[1];
  const uz = b[2] - a[2];
  const vx = c[0] - a[0];
  const vy = c[1] - a[1];
  const vz = c[2] - a[2];
  return [
    uy * vz - uz * vy,
    uz * vx - ux * vz,
    ux * vy - uy * vx,
  ] as Vec3;
};

export function computeMetrics(geometry: BufferGeometry): MeshMetrics {
  const position = geometry.getAttribute('position');
  if (!position) throw new Error('La malla no tiene posiciones');
  const index = geometry.index;
  const triCount = index ? index.count / 3 : position.count / 3;
  const get = (i: number) =>
    index ? index.getX(i) : i;

  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  let area = 0;
  let volume = 0;
  let comX = 0, comY = 0, comZ = 0;

  const edges = new Map<string, number>();
  const key = (x: number, y: number, z: number) =>
    `${Math.round(x * 1000)},${Math.round(y * 1000)},${Math.round(z * 1000)}`;
  const tooBig = triCount > 250_000;

  for (let t = 0; t < triCount; t++) {
    const ia = get(t * 3);
    const ib = get(t * 3 + 1);
    const ic = get(t * 3 + 2);
    const a: Vec3 = [position.getX(ia), position.getY(ia), position.getZ(ia)];
    const b: Vec3 = [position.getX(ib), position.getY(ib), position.getZ(ib)];
    const c: Vec3 = [position.getX(ic), position.getY(ic), position.getZ(ic)];

    minX = Math.min(minX, a[0], b[0], c[0]);
    minY = Math.min(minY, a[1], b[1], c[1]);
    minZ = Math.min(minZ, a[2], b[2], c[2]);
    maxX = Math.max(maxX, a[0], b[0], c[0]);
    maxY = Math.max(maxY, a[1], b[1], c[1]);
    maxZ = Math.max(maxZ, a[2], b[2], c[2]);

    const cross = vec(a, b, c);
    area += Math.hypot(cross[0], cross[1], cross[2]) / 2;

    const v = (a[0] * (b[1] * c[2] - b[2] * c[1]) +
      a[1] * (b[2] * c[0] - b[0] * c[2]) +
      a[2] * (b[0] * c[1] - b[1] * c[0])) / 6;
    volume += v;
    comX += v * (a[0] + b[0] + c[0]) / 4;
    comY += v * (a[1] + b[1] + c[1]) / 4;
    comZ += v * (a[2] + b[2] + c[2]) / 4;

    if (!tooBig) {
      const ka = key(...a);
      const kb = key(...b);
      const kc = key(...c);
      for (const [p, q] of [[ka, kb], [kb, kc], [kc, ka]]) {
        const edge = p < q ? `${p}|${q}` : `${q}|${p}`;
        edges.set(edge, (edges.get(edge) ?? 0) + 1);
      }
    }
  }

  const absVolume = Math.abs(volume);
  const bboxCenter: Vec3 = [(minX + maxX) / 2, (minY + maxY) / 2, (minZ + maxZ) / 2];
  const com: Vec3 =
    Math.abs(volume) > 1e-6
      ? [comX / volume, comY / volume, comZ / volume]
      : bboxCenter;

  let closed: boolean | null = null;
  if (!tooBig) {
    closed = true;
    for (const count of edges.values()) {
      if (count !== 2) {
        closed = false;
        break;
      }
    }
  }

  return {
    triangles: triCount,
    volumeMm3: absVolume,
    areaMm2: area,
    bboxMin: [minX, minY, minZ],
    bboxMax: [maxX, maxY, maxZ],
    comMm: com,
    closed,
  };
}

export function massG(part: Pick<Part, 'metrics' | 'density'>): number {
  return (part.metrics.volumeMm3 / 1000) * part.density;
}

export function bboxSize(part: Pick<Part, 'metrics'>): Vec3 {
  return [
    part.metrics.bboxMax[0] - part.metrics.bboxMin[0],
    part.metrics.bboxMax[1] - part.metrics.bboxMin[1],
    part.metrics.bboxMax[2] - part.metrics.bboxMin[2],
  ];
}

function jointsByPartMap(joints: Joint[]): Map<string, Joint> {
  const map = new Map<string, Joint>();
  for (const joint of joints) {
    for (const partId of jointPartIds(joint)) map.set(partId, joint);
  }
  return map;
}

export function jointOrder(joints: Joint[]): Joint[] {
  const byPart = jointsByPartMap(joints);
  const order: Joint[] = [];
  const visiting = new Set<string>();
  const done = new Set<string>();

  const visit = (joint: Joint) => {
    if (done.has(joint.id)) return;
    if (visiting.has(joint.id)) throw new Error('Ciclo de joints');
    visiting.add(joint.id);
    if (joint.parentId) {
      const parent = byPart.get(joint.parentId);
      if (parent) visit(parent);
    }
    visiting.delete(joint.id);
    done.add(joint.id);
    order.push(joint);
  };

  for (const joint of joints) visit(joint);
  return order;
}

export function wouldCycle(
  partId: string,
  parentId: string | null,
  joints: Joint[],
): boolean {
  if (!parentId) return false;
  const byPart = jointsByPartMap(joints);
  let current: string | null = parentId;
  const seen = new Set<string>();
  while (current) {
    if (current === partId) return true;
    if (seen.has(current)) return true;
    seen.add(current);
    const joint = byPart.get(current);
    if (!joint) return false;
    if (jointPartIds(joint).includes(partId)) return true;
    current = joint.parentId;
  }
  return false;
}

export function interpolatePose(
  joints: Joint[],
  sequence: Keyframe[],
  time: number,
): Record<string, number> {
  const pose: Record<string, number> = {};
  for (const joint of joints) {
    const frames = sequence
      .filter((k) => k.jointId === joint.id)
      .sort((a, b) => a.time - b.time);
    if (!frames.length) {
      pose[joint.id] = joint.value;
      continue;
    }
    if (time <= frames[0].time) {
      pose[joint.id] = frames[0].value;
      continue;
    }
    if (time >= frames[frames.length - 1].time) {
      pose[joint.id] = frames[frames.length - 1].value;
      continue;
    }
    let value = frames[0].value;
    for (let i = 0; i < frames.length - 1; i++) {
      const a = frames[i];
      const b = frames[i + 1];
      if (time >= a.time && time <= b.time) {
        const t = (time - a.time) / Math.max(1e-6, b.time - a.time);
        value = a.value + (b.value - a.value) * t;
        break;
      }
    }
    pose[joint.id] = value;
  }
  return pose;
}

export function sequenceDuration(sequence: Keyframe[]): number {
  return Math.max(1, ...sequence.map((k) => k.time));
}

export interface CollisionOptions {
  /** Penetración mínima (mm) para reportar choque. 0 = cualquier solape. */
  marginMm?: number;
  /** Ignora pares pieza padre ↔ pieza hija unidas directamente por un joint. */
  ignoreParentChild?: boolean;
  /** Pares de ids de pieza a ignorar explícitamente. */
  ignorePairs?: Array<[string, string]>;
}

export interface CollisionPair {
  a: string;
  b: string;
  aName: string;
  bName: string;
  penetrationMm: number;
}

export interface CollisionEvent extends CollisionPair {
  firstTime: number;
  maxPenetrationMm: number;
  jointAngles: Record<string, number>;
}

export interface CollisionSweepResult {
  durationS: number;
  stepS: number;
  sampleCount: number;
  events: CollisionEvent[];
}

interface Obb {
  center: THREE.Vector3;
  axes: [THREE.Vector3, THREE.Vector3, THREE.Vector3];
  half: [number, number, number];
}

const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);

const axisVector = (axis: Joint['axis']) =>
  axis === 'x'
    ? new THREE.Vector3(1, 0, 0)
    : axis === 'y'
      ? new THREE.Vector3(0, 1, 0)
      : new THREE.Vector3(0, 0, 1);

function partWorldMatrix(
  part: Part,
  joint: Joint | undefined,
  jointWorld: Map<string, THREE.Matrix4>,
): THREE.Matrix4 {
  const tr = part.transform;
  const basePos: Vec3 = joint
    ? [
        tr.position[0] - joint.pivot[0],
        tr.position[1] - joint.pivot[1],
        tr.position[2] - joint.pivot[2],
      ]
    : tr.position;
  const local = new THREE.Matrix4().compose(
    new THREE.Vector3(basePos[0], basePos[1], basePos[2]),
    new THREE.Quaternion().setFromEuler(
      new THREE.Euler(
        THREE.MathUtils.degToRad(tr.rotation[0]),
        THREE.MathUtils.degToRad(tr.rotation[1]),
        THREE.MathUtils.degToRad(tr.rotation[2]),
      ),
    ),
    new THREE.Vector3(tr.scale[0], tr.scale[1], tr.scale[2]),
  );
  const jm = joint ? jointWorld.get(joint.id) : undefined;
  if (!jm) return local;
  return new THREE.Matrix4().multiplyMatrices(jm, local);
}

function computePartObbs(
  parts: Part[],
  joints: Joint[],
  pose: Record<string, number>,
): Array<{ part: Part; obb: Obb }> {
  const jointsByPart = jointsByPartMap(joints);
  const jointWorld = new Map<string, THREE.Matrix4>();
  let ordered: Joint[] = [];
  try {
    ordered = jointOrder(joints);
  } catch {
    ordered = [];
  }
  for (const joint of ordered) {
    const parentJoint = joint.parentId ? jointsByPart.get(joint.parentId) : undefined;
    const parentMat = parentJoint ? jointWorld.get(parentJoint.id) : undefined;
    const parentPivot = parentJoint?.pivot ?? [0, 0, 0];
    const offset = new THREE.Matrix4().makeTranslation(
      joint.pivot[0] - parentPivot[0],
      joint.pivot[1] - parentPivot[1],
      joint.pivot[2] - parentPivot[2],
    );
    const angle = THREE.MathUtils.degToRad(pose[joint.id] ?? joint.value);
    const rot = new THREE.Matrix4().makeRotationAxis(axisVector(joint.axis), angle);
    const world = new THREE.Matrix4();
    if (parentMat) world.multiplyMatrices(parentMat, offset);
    else world.copy(offset);
    world.multiply(rot);
    jointWorld.set(joint.id, world);
  }

  const result: Array<{ part: Part; obb: Obb }> = [];
  for (const part of parts) {
    if (!part.visible) continue;
    const joint = jointsByPart.get(part.id);
    const world = partWorldMatrix(part, joint, jointWorld);
    const min = part.metrics.bboxMin;
    const max = part.metrics.bboxMax;
    const centerLocal = new THREE.Vector3(
      (min[0] + max[0]) / 2,
      (min[1] + max[1]) / 2,
      (min[2] + max[2]) / 2,
    );
    const center = centerLocal.applyMatrix4(world);
    const localHalf: [number, number, number] = [
      Math.abs(max[0] - min[0]) / 2,
      Math.abs(max[1] - min[1]) / 2,
      Math.abs(max[2] - min[2]) / 2,
    ];
    const axes: THREE.Vector3[] = [];
    const half: number[] = [];
    for (let i = 0; i < 3; i++) {
      const col = new THREE.Vector3().setFromMatrixColumn(world, i);
      const len = col.length();
      if (len < 1e-9) {
        axes.push(new THREE.Vector3(i === 0 ? 1 : 0, i === 1 ? 1 : 0, i === 2 ? 1 : 0));
        half.push(0);
      } else {
        axes.push(col.multiplyScalar(1 / len));
        half.push(localHalf[i] * len);
      }
    }
    result.push({
      part,
      obb: {
        center,
        axes: [axes[0], axes[1], axes[2]],
        half: [half[0], half[1], half[2]],
      },
    });
  }
  return result;
}

function obbOverlap(a: Obb, b: Obb): number | null {
  const axes: THREE.Vector3[] = [
    a.axes[0],
    a.axes[1],
    a.axes[2],
    b.axes[0],
    b.axes[1],
    b.axes[2],
  ];
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) {
      const cross = new THREE.Vector3().crossVectors(a.axes[i], b.axes[j]);
      if (cross.lengthSq() > 1e-10) axes.push(cross);
    }
  }
  const delta = b.center.clone().sub(a.center);
  let minOverlap = Infinity;
  for (const raw of axes) {
    const axis = raw.clone().normalize();
    const radiusA =
      Math.abs(a.axes[0].dot(axis)) * a.half[0] +
      Math.abs(a.axes[1].dot(axis)) * a.half[1] +
      Math.abs(a.axes[2].dot(axis)) * a.half[2];
    const radiusB =
      Math.abs(b.axes[0].dot(axis)) * b.half[0] +
      Math.abs(b.axes[1].dot(axis)) * b.half[1] +
      Math.abs(b.axes[2].dot(axis)) * b.half[2];
    const overlap = radiusA + radiusB - Math.abs(delta.dot(axis));
    if (overlap <= 0) return null;
    minOverlap = Math.min(minOverlap, overlap);
  }
  return Number.isFinite(minOverlap) ? minOverlap : null;
}

export function checkCollisions(
  parts: Part[],
  joints: Joint[],
  pose: Record<string, number> = {},
  options: CollisionOptions = {},
): CollisionPair[] {
  const margin = Math.max(0, options.marginMm ?? 0);
  const ignored = new Set<string>();
  const jointsByPart = jointsByPartMap(joints);
  for (const joint of joints) {
    const members = jointPartIds(joint);
    // Piezas del mismo grupo rígido no deben chocar entre sí.
    for (let i = 0; i < members.length; i++) {
      for (let j = i + 1; j < members.length; j++) {
        ignored.add(pairKey(members[i], members[j]));
      }
    }
    if (options.ignoreParentChild !== false && joint.parentId) {
      // El grupo hijo es adyacente al grupo rígido del padre (o a la pieza padre estática).
      const parentJoint = jointsByPart.get(joint.parentId);
      const parentMembers = parentJoint ? jointPartIds(parentJoint) : [joint.parentId];
      for (const member of members) {
        for (const parentMember of parentMembers) {
          if (member !== parentMember) ignored.add(pairKey(member, parentMember));
        }
      }
    }
  }
  for (const [a, b] of options.ignorePairs ?? []) ignored.add(pairKey(a, b));

  const obbs = computePartObbs(parts, joints, pose);
  const hits: CollisionPair[] = [];
  for (let i = 0; i < obbs.length; i++) {
    for (let j = i + 1; j < obbs.length; j++) {
      const a = obbs[i];
      const b = obbs[j];
      if (ignored.has(pairKey(a.part.id, b.part.id))) continue;
      const overlap = obbOverlap(a.obb, b.obb);
      const penetration = (overlap ?? 0) - margin;
      if (overlap === null || penetration <= 0) continue;
      hits.push({
        a: a.part.id,
        b: b.part.id,
        aName: a.part.name,
        bName: b.part.name,
        penetrationMm: penetration,
      });
    }
  }
  return hits.sort((x, y) => y.penetrationMm - x.penetrationMm);
}

export interface CollisionSweepOptions extends CollisionOptions {
  durationS?: number;
  stepS?: number;
}

export function analyzeCollisionSweep(
  parts: Part[],
  joints: Joint[],
  sequence: Keyframe[],
  options: CollisionSweepOptions = {},
): CollisionSweepResult {
  const durationS =
    options.durationS !== undefined
      ? Math.max(0, options.durationS)
      : sequence.length
        ? sequenceDuration(sequence)
        : 0;
  const rawStep = Math.max(0.01, options.stepS ?? 0.1);
  const steps =
    durationS <= 0 ? 0 : Math.min(500, Math.max(1, Math.ceil(durationS / rawStep)));
  const stepS = steps > 0 ? durationS / steps : 0;
  const sampleCount = steps + 1;
  const events = new Map<string, CollisionEvent>();

  for (let i = 0; i <= steps; i++) {
    const t = steps > 0 ? Math.min(durationS, i * stepS) : 0;
    const pose = interpolatePose(joints, sequence, t);
    const hits = checkCollisions(parts, joints, pose, options);
    for (const hit of hits) {
      const key = pairKey(hit.a, hit.b);
      const existing = events.get(key);
      if (!existing) {
        events.set(key, {
          ...hit,
          firstTime: t,
          maxPenetrationMm: hit.penetrationMm,
          jointAngles: { ...pose },
        });
      } else if (hit.penetrationMm > existing.maxPenetrationMm) {
        existing.maxPenetrationMm = hit.penetrationMm;
      }
    }
  }

  return {
    durationS,
    stepS,
    sampleCount,
    events: [...events.values()].sort(
      (a, b) => a.firstTime - b.firstTime || b.maxPenetrationMm - a.maxPenetrationMm,
    ),
  };
}

export interface PowerCheck {
  level: 'error' | 'warning';
  message: string;
}

function pinRef(componentId: string, pinId: string): string {
  return `${componentId}:${pinId}`;
}

export function checkPower(components: Component[], wires: Wire[]): PowerCheck[] {
  const checks: PowerCheck[] = [];
  if (!components.length) return checks;

  const parent = new Map<string, string>();
  const find = (x: string): string => {
    const p = parent.get(x) ?? x;
    if (p === x) return x;
    const root = find(p);
    parent.set(x, root);
    return root;
  };
  const union = (a: string, b: string) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent.set(ra, rb);
  };
  for (const wire of wires) union(wire.a, wire.b);
  // Fusible e interruptor son conductores en serie cuando están en el circuito.
  for (const component of components) {
    if (component.kind === 'fuse' || component.kind === 'switch') {
      union(pinRef(component.id, 'a'), pinRef(component.id, 'b'));
    }
  }

  const sameNet = (a: string, b: string) => find(a) === find(b);
  const arduino = components.find((c) => c.kind === 'arduino_uno');
  const power = components.find((c) => c.kind === 'power_5v');
  const servos = components.filter(
    (c) => c.kind === 'servo_mg996' || c.kind === 'servo_mg90',
  );

  for (const servo of servos) {
    if (arduino) {
      const poweredFromArduino = sameNet(
        pinRef(servo.id, 'v+'),
        pinRef(arduino.id, '5v'),
      );
      if (poweredFromArduino) {
        checks.push({
          level: 'error',
          message: `${servo.name}: V+ está conectado al 5V del Arduino. Usa fuente externa.`,
        });
      }
    }
    if (power) {
      const hasPower = sameNet(pinRef(servo.id, 'v+'), pinRef(power.id, 'v+'));
      if (!hasPower) {
        checks.push({
          level: 'warning',
          message: `${servo.name}: V+ no está conectado a la fuente externa.`,
        });
      }
    } else {
      checks.push({
        level: 'warning',
        message: `${servo.name}: no hay fuente externa en el proyecto.`,
      });
    }
  }

  if (power) {
    for (const component of components) {
      const gndPin = component.pins.find((p) => p.role === 'gnd');
      if (!gndPin) continue;
      const common = sameNet(
        pinRef(component.id, gndPin.id),
        pinRef(power.id, 'v-'),
      );
      if (!common) {
        checks.push({
          level: 'warning',
          message: `${component.name}: GND no comparte masa con la fuente.`,
        });
      }
    }
    const budget = components.reduce((sum, c) => {
      if (c.kind === 'servo_mg996' || c.kind === 'servo_mg90') {
        return sum + (c.props.currentA ?? 0);
      }
      return sum;
    }, 0);
    if (power.props.currentA && budget > power.props.currentA) {
      checks.push({
        level: 'warning',
        message: `Consumo de servos ${budget.toFixed(1)} A > fuente ${power.props.currentA} A.`,
      });
    }
  }

  return checks;
}

