export type Vec3 = [number, number, number];

export interface MeshMetrics {
  triangles: number;
  volumeMm3: number;
  areaMm2: number;
  bboxMin: Vec3;
  bboxMax: Vec3;
  comMm: Vec3;
  closed: boolean | null;
}

export interface PartTransform {
  position: Vec3;
  rotation: Vec3;
  scale: Vec3;
}

export interface Part {
  id: string;
  name: string;
  stlBase64: string;
  color: Vec3;
  material: string;
  density: number;
  transform: PartTransform;
  metrics: MeshMetrics;
  visible: boolean;
}

export type JointAxis = 'x' | 'y' | 'z';

export interface Joint {
  id: string;
  name: string;
  /** Pieza primaria movida por el joint (compatibilidad). */
  partId: string;
  /** Piezas rígidas adicionales que se mueven con el mismo joint. */
  partIds?: string[];
  parentId: string | null;
  pivot: Vec3;
  axis: JointAxis;
  min: number;
  max: number;
  value: number;
}

/** Todos los ids de pieza movidos por un joint (primaria primero, sin duplicados). */
export function jointPartIds(joint: Pick<Joint, 'partId' | 'partIds'>): string[] {
  return [joint.partId, ...(joint.partIds ?? []).filter((id) => id && id !== joint.partId)];
}

export function jointForPart(joints: Joint[], partId: string): Joint | null {
  return joints.find((joint) => jointPartIds(joint).includes(partId)) ?? null;
}

export type PinRole = 'power' | 'gnd' | 'signal' | 'pwm';

export interface Pin {
  id: string;
  label: string;
  role: PinRole;
  local: Vec3;
}

export type ComponentKind =
  | 'arduino_uno'
  | 'servo_mg996'
  | 'servo_mg90'
  | 'power_5v'
  | 'fuse'
  | 'switch'
  | 'sensor_pot';

export interface Component {
  id: string;
  name: string;
  kind: ComponentKind;
  color: Vec3;
  transform: PartTransform;
  visible: boolean;
  /** Joint al que va montado el componente (se mueve con ese grupo rígido). */
  jointId?: string;
  pins: Pin[];
  props: {
    voltage?: number;
    currentA?: number;
    massG?: number;
  };
}

export interface Wire {
  id: string;
  a: string;
  b: string;
  net: string;
}

export interface Keyframe {
  id: string;
  time: number;
  jointId: string;
  value: number;
}

export interface Project {
  version: 2;
  name: string;
  author: string;
  notes: string;
  parts: Part[];
  joints: Joint[];
  components: Component[];
  wires: Wire[];
  sequence: Keyframe[];
}

export const MATERIALS = [
  { id: 'pla', name: 'PLA', density: 1.24, color: [201, 206, 212] },
  { id: 'petg', name: 'PETG', density: 1.27, color: [154, 164, 174] },
  { id: 'tpu', name: 'TPU', density: 1.2, color: [120, 128, 138] },
  { id: 'pvc', name: 'PVC', density: 1.4, color: [164, 172, 180] },
  { id: 'steel', name: 'Acero', density: 7.85, color: [201, 206, 212] },
  { id: 'aluminum', name: 'Aluminio', density: 2.7, color: [190, 198, 206] },
] as const;

export type MaterialId = (typeof MATERIALS)[number]['id'];

export function materialById(id: string) {
  return MATERIALS.find((m) => m.id === id) ?? MATERIALS[0];
}

export interface ComponentPreset {
  kind: ComponentKind;
  name: string;
  color: Vec3;
  size: Vec3;
  pins: Pin[];
  props: Component['props'];
}

const pin = (id: string, label: string, role: PinRole, local: Vec3): Pin => ({
  id,
  label,
  role,
  local,
});

export const COMPONENT_PRESETS: Record<ComponentKind, ComponentPreset> = {
  arduino_uno: {
    kind: 'arduino_uno',
    name: 'Arduino UNO',
    color: [96, 134, 120],
    size: [68.6, 53.4, 10],
    pins: [
      pin('5v', '5V', 'power', [28, 20, 6]),
      pin('gnd', 'GND', 'gnd', [28, 10, 6]),
      pin('d9', 'D9', 'pwm', [40, -12, 6]),
      pin('d10', 'D10', 'pwm', [45, -12, 6]),
      pin('d11', 'D11', 'pwm', [50, -12, 6]),
    ],
    props: { voltage: 5, currentA: 0.5, massG: 25 },
  },
  servo_mg996: {
    kind: 'servo_mg996',
    name: 'Servo MG996R',
    color: [160, 131, 106],
    size: [40.7, 19.7, 42.9],
    pins: [
      pin('sig', 'SIG', 'signal', [-20, 0, 0]),
      pin('v+', 'V+', 'power', [-16, 0, 0]),
      pin('gnd', 'GND', 'gnd', [-12, 0, 0]),
    ],
    props: { voltage: 6, currentA: 2.5, massG: 55 },
  },
  servo_mg90: {
    kind: 'servo_mg90',
    name: 'Servo MG90S',
    color: [168, 150, 130],
    size: [22.2, 11.8, 31],
    pins: [
      pin('sig', 'SIG', 'signal', [-11, 0, 0]),
      pin('v+', 'V+', 'power', [-8, 0, 0]),
      pin('gnd', 'GND', 'gnd', [-5, 0, 0]),
    ],
    props: { voltage: 6, currentA: 0.7, massG: 13 },
  },
  power_5v: {
    kind: 'power_5v',
    name: 'Fuente 5–6 V',
    color: [96, 106, 118],
    size: [50, 32, 22],
    pins: [
      pin('v+', 'V+', 'power', [25, 0, 0]),
      pin('v-', 'V−', 'gnd', [-25, 0, 0]),
    ],
    props: { voltage: 6, currentA: 3, massG: 0 },
  },
  fuse: {
    kind: 'fuse',
    name: 'Fusible 2 A',
    color: [192, 138, 62],
    size: [20, 10, 10],
    pins: [pin('a', 'A', 'power', [-10, 0, 0]), pin('b', 'B', 'power', [10, 0, 0])],
    props: { massG: 0 },
  },
  switch: {
    kind: 'switch',
    name: 'Interruptor',
    color: [120, 128, 138],
    size: [20, 10, 10],
    pins: [pin('a', 'A', 'power', [-10, 0, 0]), pin('b', 'B', 'power', [10, 0, 0])],
    props: { massG: 0 },
  },
  sensor_pot: {
    kind: 'sensor_pot',
    name: 'Potenciómetro',
    color: [96, 134, 120],
    size: [20, 20, 12],
    pins: [
      pin('v+', 'V+', 'power', [-8, 0, 0]),
      pin('gnd', 'GND', 'gnd', [0, 0, 0]),
      pin('sig', 'SIG', 'signal', [8, 0, 0]),
    ],
    props: { voltage: 5, currentA: 0.001, massG: 0 },
  },
};

export function componentPreset(kind: ComponentKind): ComponentPreset {
  return COMPONENT_PRESETS[kind];
}

export type Selection =
  | { type: 'part'; id: string }
  | { type: 'component'; id: string }
  | { type: 'joint'; id: string }
  | null;
