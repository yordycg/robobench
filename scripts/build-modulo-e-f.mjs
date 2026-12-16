/**
 * Genera el paquete de ejemplo "Módulo E + Módulo F" (extremidad inferior de 42 cm)
 * a partir de las cotas del visor CAD del docente/alumno:
 * - Coordenadas originales en cm (1 u = 10 mm) con Y vertical -> RoboBench X, Y, Z(mm).
 * - Un STL separado por pieza y un bundle.json { assembly, electronics, system }.
 *
 * Uso: node scripts/build-modulo-e-f.mjs
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { STLExporter } from 'three/examples/jsm/exporters/STLExporter.js';

const here = dirname(fileURLToPath(import.meta.url));
const outDir = join(here, '..', 'examples', 'modulo-e-f');
mkdirSync(outDir, { recursive: true });

const exporter = new STLExporter();

function box(size, center) {
  const geometry = new THREE.BoxGeometry(size[0], size[1], size[2]);
  geometry.translate(center[0], center[1], center[2]);
  return geometry;
}

function cylinderZ(radius, height, center, segments = 24) {
  const geometry = new THREE.CylinderGeometry(radius, radius, height, segments);
  geometry.rotateX(Math.PI / 2);
  geometry.translate(center[0], center[1], center[2]);
  return geometry;
}

function cylinderY(radius, height, center, segments = 24) {
  const geometry = new THREE.CylinderGeometry(radius, radius, height, segments);
  geometry.translate(center[0], center[1], center[2]);
  return geometry;
}

function exportStl(fileName, geometries) {
  const group = new THREE.Group();
  const material = new THREE.MeshBasicMaterial();
  for (const geometry of geometries) {
    group.add(new THREE.Mesh(geometry, material));
  }
  const ascii = exporter.parse(group, { binary: false });
  writeFileSync(join(outDir, fileName), ascii, 'utf8');
  for (const geometry of geometries) geometry.dispose();
  material.dispose();
}

// 1) Pelvis (Módulo B): soporte impreso + tray para Arduino UNO.
exportStl('pelvis.stl', [
  cylinderZ(12.5, 40, [0, 0, 402]),
  box([70, 50, 6], [-5, 0, 425]),
]);

// 2) Muslo PVC: tubo Ø20 mm de 120 mm (cadera Z=365 -> rodilla Z=215).
exportStl('thigh.stl', [cylinderZ(10, 120, [0, 0, 287])]);

// 3) Tibia PVC: tubo Ø20 mm de 120 mm (rodilla Z=215 -> tobillo Z=62).
exportStl('shin.stl', [cylinderZ(10, 120, [0, 0, 140])]);

// 4) Pie PVC (Módulo F): puente en T, talón y codo.
exportStl('foot.stl', [
  cylinderZ(12.5, 45, [0, 0, 35]),
  cylinderY(12.5, 42, [0, 0, 12.5]),
  cylinderY(10, 35, [0, -17.5, 12.5]),
  cylinderZ(12.5, 22, [0, -35, 11]),
]);

// 5) Puntera PVC: unión en U + tubo de puntera.
exportStl('toe.stl', [
  box([28, 18, 20], [0, 36, 12.5]),
  cylinderY(10, 38, [0, 58, 12.5]),
  cylinderY(11.25, 8, [0, 79, 12.5]),
]);

const bundle = {
  assembly: {
    name: 'Módulo E + F · Pierna 42 cm',
    notes:
      'Escala 1 u = 10 mm (coordenadas originales en cm, Y vertical -> RoboBench Z arriba). 4 joints: cadera, rodilla, tobillo y puntera. El tubo de PVC (Ø20 mm) y las uniones en T/codo usan material pvc (no imprimible); el soporte pélvico es PLA. Rangos convertidos al eje X de RoboBench: cadera = -hipDeg [-55°, 35°], puntera = -toeDeg [-55°, 0°].',
    parts: [
      {
        id: 'pelvis',
        file: 'pelvis.stl',
        name: 'Pelvis · soporte Arduino',
        material: 'pla',
        transform: { position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] },
      },
      {
        id: 'thigh',
        file: 'thigh.stl',
        name: 'Muslo PVC',
        material: 'pvc',
        transform: { position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] },
      },
      {
        id: 'shin',
        file: 'shin.stl',
        name: 'Tibia PVC',
        material: 'pvc',
        transform: { position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] },
      },
      {
        id: 'foot',
        file: 'foot.stl',
        name: 'Pie PVC (talón + T)',
        material: 'pvc',
        transform: { position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] },
      },
      {
        id: 'toe',
        file: 'toe.stl',
        name: 'Puntera PVC',
        material: 'pvc',
        transform: { position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] },
      },
    ],
    joints: [
      {
        id: 'j_hip',
        name: 'Cadera',
        part: 'thigh',
        parent: 'pelvis',
        pivot: [0, 0, 365],
        axis: 'x',
        min: -55,
        max: 35,
        value: 0,
      },
      {
        id: 'j_knee',
        name: 'Rodilla',
        part: 'shin',
        parent: 'thigh',
        pivot: [0, 0, 215],
        axis: 'x',
        min: 0,
        max: 105,
        value: 0,
      },
      {
        id: 'j_ankle',
        name: 'Tobillo',
        part: 'foot',
        parent: 'shin',
        pivot: [0, 0, 62],
        axis: 'x',
        min: -30,
        max: 40,
        value: 0,
      },
      {
        id: 'j_toe',
        name: 'Puntera',
        part: 'toe',
        parent: 'foot',
        pivot: [0, 32, 12.5],
        axis: 'x',
        min: -55,
        max: 0,
        value: 0,
      },
    ],
  },
  electronics: {
    components: [
      { id: 'uno', kind: 'arduino_uno', name: 'Arduino UNO (Módulo B)', position: [-26, -5, 452] },
      {
        id: 'power',
        kind: 'power_5v',
        name: 'Bus externo 6V 5A',
        position: [35, 0, 440],
        props: { voltage: 6, currentA: 5 },
      },
      { id: 'switch', kind: 'switch', name: 'Interruptor', position: [10, 40, 440] },
      { id: 'fuse', kind: 'fuse', name: 'Fusible 5A', position: [10, 62, 440] },
      {
        id: 'servo_hip',
        kind: 'servo_mg996',
        name: 'Servo Cadera MG996R',
        position: [-26, 0, 365],
      },
      {
        id: 'servo_knee',
        kind: 'servo_mg90',
        name: 'Servo Rodilla MG90S',
        position: [-25, 0, 215],
      },
      {
        id: 'servo_ankle',
        kind: 'servo_mg90',
        name: 'Servo Tobillo MG90S',
        position: [-24, 0, 62],
      },
    ],
    wires: [
      { a: 'power:v+', b: 'switch:a', net: 'v+' },
      { a: 'switch:b', b: 'fuse:a', net: 'v+' },
      { a: 'fuse:b', b: 'servo_hip:v+', net: 'v+' },
      { a: 'fuse:b', b: 'servo_knee:v+', net: 'v+' },
      { a: 'fuse:b', b: 'servo_ankle:v+', net: 'v+' },
      { a: 'servo_hip:gnd', b: 'power:v-', net: 'gnd' },
      { a: 'servo_knee:gnd', b: 'power:v-', net: 'gnd' },
      { a: 'servo_ankle:gnd', b: 'power:v-', net: 'gnd' },
      { a: 'uno:gnd', b: 'power:v-', net: 'gnd' },
      { a: 'servo_hip:sig', b: 'uno:d11', net: 'servo_hip_sig' },
      { a: 'servo_knee:sig', b: 'uno:d10', net: 'servo_knee_sig' },
      { a: 'servo_ankle:sig', b: 'uno:d9', net: 'servo_ankle_sig' },
    ],
  },
  system: {
    name: 'Marcha suave de 4 s',
    notes: 'Secuencia de ejemplo; la puntera queda pasiva respecto al tobillo.',
    keyframes: [
      { time: 0, jointId: 'j_hip', value: 0 },
      { time: 1, jointId: 'j_hip', value: -20 },
      { time: 2, jointId: 'j_hip', value: 0 },
      { time: 3, jointId: 'j_hip', value: 15 },
      { time: 4, jointId: 'j_hip', value: 0 },
      { time: 0, jointId: 'j_knee', value: 0 },
      { time: 1, jointId: 'j_knee', value: 55 },
      { time: 2, jointId: 'j_knee', value: 15 },
      { time: 3, jointId: 'j_knee', value: 0 },
      { time: 4, jointId: 'j_knee', value: 0 },
      { time: 0, jointId: 'j_ankle', value: 0 },
      { time: 1, jointId: 'j_ankle', value: 18 },
      { time: 2, jointId: 'j_ankle', value: 0 },
      { time: 3, jointId: 'j_ankle', value: -12 },
      { time: 4, jointId: 'j_ankle', value: 0 },
      { time: 0, jointId: 'j_toe', value: 0 },
      { time: 1, jointId: 'j_toe', value: -30 },
      { time: 2, jointId: 'j_toe', value: 0 },
      { time: 3, jointId: 'j_toe', value: 0 },
      { time: 4, jointId: 'j_toe', value: 0 },
    ],
  },
};

writeFileSync(join(outDir, 'bundle.json'), JSON.stringify(bundle, null, 2) + '\n', 'utf8');
console.log(`Paquete Módulo E + F generado en ${outDir}`);
