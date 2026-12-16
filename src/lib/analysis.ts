import type { BufferGeometry } from 'three';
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

export function jointOrder(joints: Joint[]): Joint[] {
  const byPart = new Map(joints.map((j) => [j.partId, j]));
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
  const byPart = new Map(joints.map((j) => [j.partId, j]));
  let current: string | null = parentId;
  const seen = new Set<string>();
  while (current) {
    if (current === partId) return true;
    if (seen.has(current)) return true;
    seen.add(current);
    current = byPart.get(current)?.parentId ?? null;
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

