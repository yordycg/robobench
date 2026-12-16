import * as THREE from 'three';
import { STLExporter } from 'three/examples/jsm/exporters/STLExporter.js';
import { computeMetrics } from './analysis';
import { COMPONENT_PRESETS, materialById, type Component, type ComponentKind, type Part, type Project, type Vec3 } from './model';

function boxStlBase64(size: Vec3): string {
  const geometry = new THREE.BoxGeometry(size[0], size[1], size[2]);
  try {
    const mesh = new THREE.Mesh(geometry);
    const ascii = new STLExporter().parse(mesh, { binary: false }) as string;
    return btoa(ascii);
  } finally {
    geometry.dispose();
  }
}

function boxPart(
  id: string,
  name: string,
  size: Vec3,
  position: Vec3,
  color: Vec3,
): Part {
  const geometry = new THREE.BoxGeometry(size[0], size[1], size[2]);
  const metrics = computeMetrics(geometry);
  const volume = metrics.volumeMm3;
  geometry.dispose();
  const material = materialById('pla');
  return {
    id,
    name,
    stlBase64: boxStlBase64(size),
    color,
    material: material.id,
    density: material.density,
    transform: { position, rotation: [0, 0, 0], scale: [1, 1, 1] },
    metrics: { ...metrics, volumeMm3: volume },
    visible: true,
  };
}

function component(
  id: string,
  kind: ComponentKind,
  position: Vec3,
  name?: string,
  props?: Component['props'],
): Component {
  const preset = COMPONENT_PRESETS[kind];
  return {
    id,
    name: name ?? preset.name,
    kind,
    color: [...preset.color] as Vec3,
    transform: { position, rotation: [0, 0, 0], scale: [1, 1, 1] },
    visible: true,
    pins: preset.pins.map((pin) => ({ ...pin, local: [...pin.local] as Vec3 })),
    props: { ...preset.props, ...props },
  };
}

export const STARTER_JOINT_ID = 'joint_brazo';

export function createStarterProject(): Project {
  const base = boxPart('part_base', 'Base', [70, 40, 12], [0, 0, 6], [120, 140, 150]);
  const arm = boxPart('part_brazo', 'Brazo', [16, 70, 14], [0, 15, 19], [176, 150, 130]);

  return {
    version: 2,
    name: 'RoboBench · ejemplo guiado',
    author: 'RoboBench',
    notes:
      'Ejemplo de 2 eslabones: base fija + brazo articulado con servo MG996R, fuente externa, fusible e interruptor. Los cables respetan masa común y la señal PWM va a D9.',
    parts: [base, arm],
    joints: [
      {
        id: STARTER_JOINT_ID,
        name: 'Articulación del brazo',
        partId: arm.id,
        parentId: base.id,
        pivot: [0, -20, 19],
        axis: 'x',
        min: -35,
        max: 70,
        value: 0,
      },
    ],
    components: [
      component('uno', 'arduino_uno', [-55, 60, 40]),
      component('servo1', 'servo_mg996', [35, -30, 35]),
      component('power', 'power_5v', [65, 60, 40], 'Fuente 6V 4A', {
        voltage: 6,
        currentA: 4,
      }),
      component('switch', 'switch', [10, 85, 40]),
      component('fuse', 'fuse', [35, 85, 40], 'Fusible 3A'),
    ],
    wires: [
      { id: 'wire_1', a: 'power:v+', b: 'switch:a', net: 'v+' },
      { id: 'wire_2', a: 'switch:b', b: 'fuse:a', net: 'v+' },
      { id: 'wire_3', a: 'fuse:b', b: 'servo1:v+', net: 'v+' },
      { id: 'wire_4', a: 'servo1:gnd', b: 'power:v-', net: 'gnd' },
      { id: 'wire_5', a: 'uno:gnd', b: 'power:v-', net: 'gnd' },
      { id: 'wire_6', a: 'servo1:sig', b: 'uno:d9', net: 'servo_sig' },
    ],
    sequence: [
      { id: 'frame_1', time: 0, jointId: STARTER_JOINT_ID, value: 0 },
      { id: 'frame_2', time: 1, jointId: STARTER_JOINT_ID, value: 55 },
      { id: 'frame_3', time: 2, jointId: STARTER_JOINT_ID, value: -25 },
      { id: 'frame_4', time: 3, jointId: STARTER_JOINT_ID, value: 0 },
    ],
  };
}
