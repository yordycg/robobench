import moduloEFBundle from '../../examples/modulo-e-f/bundle.json';

export interface ParametricTemplate {
  id: string;
  label: string;
  description: string;
  /** Bundle listo para `parseBundleJson` (geometría paramétrica, sin STL). */
  bundle: unknown;
}

const gripperBundle = {
  assembly: {
    name: 'Pinza de 2 dedos · plantilla',
    notes:
      'Plantilla paramétrica: base fija + 2 dedos articulados alrededor de Z. Geometría generada localmente por RoboBench.',
    parts: [
      {
        id: 'base',
        name: 'Base',
        material: 'pla',
        color: [120, 140, 150],
        geometry: { shapes: [{ type: 'box', size: [60, 40, 12], position: [0, 0, 6] }] },
      },
      {
        id: 'jaw_left',
        name: 'Dedo izquierdo',
        material: 'pla',
        color: [6, 182, 212],
        geometry: { shapes: [{ type: 'box', size: [10, 50, 14], position: [-18, 15, 20] }] },
      },
      {
        id: 'jaw_right',
        name: 'Dedo derecho',
        material: 'pla',
        color: [2, 132, 199],
        geometry: { shapes: [{ type: 'box', size: [10, 50, 14], position: [18, 15, 20] }] },
      },
    ],
    joints: [
      {
        id: 'j_jaw_left',
        name: 'Pinza izquierda',
        part: 'jaw_left',
        parent: 'base',
        pivot: [-18, -10, 20],
        axis: 'z',
        min: -25,
        max: 0,
        value: 0,
      },
      {
        id: 'j_jaw_right',
        name: 'Pinza derecha',
        part: 'jaw_right',
        parent: 'base',
        pivot: [18, -10, 20],
        axis: 'z',
        min: 0,
        max: 25,
        value: 0,
      },
    ],
  },
  electronics: {
    components: [
      { id: 'uno', kind: 'arduino_uno', name: 'Arduino UNO', position: [0, -45, 25] },
      {
        id: 'servo_grip',
        kind: 'servo_mg90',
        name: 'Servo pinza MG90S',
        position: [0, -5, 26],
      },
      {
        id: 'power',
        kind: 'power_5v',
        name: 'Fuente 6V 2A',
        position: [55, -40, 25],
        props: { voltage: 6, currentA: 2 },
      },
      { id: 'switch', kind: 'switch', name: 'Interruptor', position: [55, 0, 25] },
      { id: 'fuse', kind: 'fuse', name: 'Fusible 2A', position: [55, 25, 25] },
    ],
    wires: [
      { a: 'power:v+', b: 'switch:a', net: 'v+' },
      { a: 'switch:b', b: 'fuse:a', net: 'v+' },
      { a: 'fuse:b', b: 'servo_grip:v+', net: 'v+' },
      { a: 'servo_grip:gnd', b: 'power:v-', net: 'gnd' },
      { a: 'uno:gnd', b: 'power:v-', net: 'gnd' },
      { a: 'servo_grip:sig', b: 'uno:d9', net: 'servo_grip_sig' },
    ],
  },
  system: {
    name: 'Abrir y cerrar pinza',
    notes: 'Cierre suave en 1 s y apertura en el siguiente segundo.',
    keyframes: [
      { time: 0, jointId: 'j_jaw_left', value: 0 },
      { time: 1, jointId: 'j_jaw_left', value: -20 },
      { time: 2, jointId: 'j_jaw_left', value: 0 },
      { time: 0, jointId: 'j_jaw_right', value: 0 },
      { time: 1, jointId: 'j_jaw_right', value: 20 },
      { time: 2, jointId: 'j_jaw_right', value: 0 },
    ],
  },
};

const armBundle = {
  assembly: {
    name: 'Brazo de 2 eslabones · plantilla',
    notes:
      'Plantilla paramétrica: base + eslabón 1 + eslabón 2 con 2 joints en X y 2 servos. Geometría generada localmente.',
    parts: [
      {
        id: 'base',
        name: 'Base',
        material: 'pla',
        color: [120, 140, 150],
        geometry: { shapes: [{ type: 'box', size: [70, 40, 12], position: [0, 0, 6] }] },
      },
      {
        id: 'arm1',
        name: 'Brazo 1',
        material: 'pla',
        color: [6, 182, 212],
        geometry: { shapes: [{ type: 'box', size: [16, 16, 60], position: [0, 0, 46] }] },
      },
      {
        id: 'arm2',
        name: 'Brazo 2',
        material: 'pla',
        color: [2, 132, 199],
        geometry: { shapes: [{ type: 'box', size: [14, 14, 55], position: [0, 0, 103.5] }] },
      },
    ],
    joints: [
      {
        id: 'j_shoulder',
        name: 'Hombro',
        part: 'arm1',
        parent: 'base',
        pivot: [0, 0, 16],
        axis: 'x',
        min: -60,
        max: 90,
        value: 0,
      },
      {
        id: 'j_elbow',
        name: 'Codo',
        part: 'arm2',
        parent: 'arm1',
        pivot: [0, 0, 76],
        axis: 'x',
        min: -90,
        max: 90,
        value: 0,
      },
    ],
  },
  electronics: {
    components: [
      { id: 'uno', kind: 'arduino_uno', name: 'Arduino UNO', position: [-55, 50, 30] },
      {
        id: 'servo_shoulder',
        kind: 'servo_mg90',
        name: 'Servo hombro MG90S',
        position: [25, 0, 16],
      },
      {
        id: 'servo_elbow',
        kind: 'servo_mg90',
        name: 'Servo codo MG90S',
        position: [25, 0, 76],
      },
      {
        id: 'power',
        kind: 'power_5v',
        name: 'Fuente 6V 2A',
        position: [60, 50, 30],
        props: { voltage: 6, currentA: 2 },
      },
      { id: 'switch', kind: 'switch', name: 'Interruptor', position: [20, 70, 30] },
      { id: 'fuse', kind: 'fuse', name: 'Fusible 2A', position: [45, 70, 30] },
    ],
    wires: [
      { a: 'power:v+', b: 'switch:a', net: 'v+' },
      { a: 'switch:b', b: 'fuse:a', net: 'v+' },
      { a: 'fuse:b', b: 'servo_shoulder:v+', net: 'v+' },
      { a: 'fuse:b', b: 'servo_elbow:v+', net: 'v+' },
      { a: 'servo_shoulder:gnd', b: 'power:v-', net: 'gnd' },
      { a: 'servo_elbow:gnd', b: 'power:v-', net: 'gnd' },
      { a: 'uno:gnd', b: 'power:v-', net: 'gnd' },
      { a: 'servo_shoulder:sig', b: 'uno:d9', net: 'servo_shoulder_sig' },
      { a: 'servo_elbow:sig', b: 'uno:d10', net: 'servo_elbow_sig' },
    ],
  },
  system: {
    name: 'Saludo del brazo',
    notes: 'Hombro y codo coordinados en 3 s.',
    keyframes: [
      { time: 0, jointId: 'j_shoulder', value: 0 },
      { time: 1, jointId: 'j_shoulder', value: 55 },
      { time: 2, jointId: 'j_shoulder', value: -25 },
      { time: 3, jointId: 'j_shoulder', value: 0 },
      { time: 0, jointId: 'j_elbow', value: 0 },
      { time: 1, jointId: 'j_elbow', value: -45 },
      { time: 2, jointId: 'j_elbow', value: 30 },
      { time: 3, jointId: 'j_elbow', value: 0 },
    ],
  },
};

export const PARAMETRIC_TEMPLATES: ParametricTemplate[] = [
  {
    id: 'lower-limb',
    label: 'Extremidad inferior 42 cm',
    description:
      'Módulo E + F fiel: pelvis, muslo, tibia, pie, puntera, 4 joints y 3 servos (genera toda la geometría sin STL).',
    bundle: moduloEFBundle,
  },
  {
    id: 'gripper-2-finger',
    label: 'Pinza de 2 dedos',
    description: 'Base fija + 2 dedos con joints en Z, servo y secuencia de abrir/cerrar.',
    bundle: gripperBundle,
  },
  {
    id: 'arm-2-link',
    label: 'Brazo de 2 eslabones',
    description: 'Base + 2 eslabones con joints en X, 2 servos y secuencia de saludo.',
    bundle: armBundle,
  },
];
