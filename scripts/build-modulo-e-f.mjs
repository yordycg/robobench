/**
 * Genera el paquete fiel "Módulo E + Módulo F" (extremidad inferior de 42 cm)
 * a partir de la geometría procedural del visor CAD:
 * - Coordenadas originales en cm (1 u = 10 mm), Y vertical -> RoboBench Z arriba
 *   mediante rotación X +90°: (x, y, z) -> (x, -z, y) * 10 mm.
 * - Articulaciones reales: el soporte/bracket va en el eslabón padre y el tambor
 *   (drum) gira con el eslabón hijo; los tubos llegan al pivote para no abrirse.
 * - Un STL por pieza, receta `geometry.shapes` en bundle.json y joints con
 *   grupos rígidos (`parts`): tubo + tambor + clips + herramientas del eslabón.
 *
 * Uso: node scripts/build-modulo-e-f.mjs
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { STLExporter } from 'three/examples/jsm/exporters/STLExporter.js';

const here = dirname(fileURLToPath(import.meta.url));
const outDir = join(here, '..', 'examples', 'modulo-e-f');
mkdirSync(outDir, { recursive: true });

const round = (n) => Math.round(n * 1000) / 1000;
const P = (x, y, z) => [round(x * 10), round(-z * 10), round(y * 10)];
const D = (w, h, d) => [round(w * 10), round(d * 10), round(h * 10)];

const box = (size, position) => ({ type: 'box', size, position });
const cyl = (radius, height, position, axis = 'z', segments = 24) => ({
  type: 'cylinder',
  radius: round(radius),
  height: round(height),
  position,
  axis,
  segments,
});
const sphere = (radius, position, segments = 20) => ({
  type: 'sphere',
  radius: round(radius),
  position,
  segments,
});
const torus = (radius, tube, position, rotation = [0, 0, 0]) => ({
  type: 'torus',
  radius: round(radius),
  tube: round(tube),
  position,
  rotation,
  segments: 28,
  tubeSegments: 10,
});
function cylBetween(p1, p2, radius, segments = 20) {
  const a = new THREE.Vector3(...p1);
  const b = new THREE.Vector3(...p2);
  const dir = b.clone().sub(a);
  const length = dir.length();
  const center = a.clone().add(b).multiplyScalar(0.5);
  const quat = new THREE.Quaternion().setFromUnitVectors(
    new THREE.Vector3(0, 0, 1),
    dir.clone().normalize(),
  );
  const euler = new THREE.Euler().setFromQuaternion(quat, 'XYZ');
  const deg = (r) => round((r * 180) / Math.PI);
  return {
    type: 'cylinder',
    radius: round(radius),
    height: round(length),
    position: [round(center.x), round(center.y), round(center.z)],
    rotation: [deg(euler.x), deg(euler.y), deg(euler.z)],
    axis: 'z',
    segments,
  };
}

// Bracket de bisagra (lado padre): placa superior + orejas + socket del tubo.
function revoluteBracketShapes(pivotHtmlY, widthCm = 3.2) {
  const half = widthCm / 2 - 0.26;
  return [
    box(D(widthCm, 0.65, 2.5), P(0, pivotHtmlY + 1.2, 0)),
    box(D(0.52, 1.9, 2.3), P(-half, pivotHtmlY + 0.3, 0)),
    box(D(0.52, 1.9, 2.3), P(half, pivotHtmlY + 0.3, 0)),
    cyl(12.5, 13, P(0, pivotHtmlY - 1.15, 0), 'z'),
  ];
}

// Tambor (lado hijo) que gira sobre el pin del bracket.
const revoluteDrumShapes = (pivotHtmlY, widthCm = 3.2) => [
  cyl(11, round((widthCm - 1.15) * 10), P(0, pivotHtmlY, 0), 'x'),
];
const revolutePinShapes = (pivotHtmlY, widthCm = 3.2) => [
  cyl(3.4, round((widthCm + 0.5) * 10), P(0, pivotHtmlY, 0), 'x', 16),
];

// --- Estático: pelvis / Módulo B y bracket de cadera ---
const pelvisMountShapes = [
  box(D(7.2, 4.0, 1.2), P(-4.5, 45.8, -1.6)),
];
const hipBracketShapes = revoluteBracketShapes(36.5);
const pelvicElbowShapes = [
  cyl(12.5, 26, P(-1.3, 41.8, 0), 'x'),
  sphere(12.5, P(0, 41.8, 0)),
  cyl(12.5, 24, P(0, 40.6, 0), 'z'),
];
const hipNeckShapes = [cyl(10, 10, P(0, 38.55, 0), 'z')];

// --- j_hip: muslo + tambor de cadera + bracket de rodilla ---
const thighTubeShapes = [cyl(10, 150, P(0, 29.0, 0), 'z')];
const hipDrumShapes = revoluteDrumShapes(36.5);
const hipPinShapes = revolutePinShapes(36.5);
const thighClipsShapes = [
  torus(11.6, 1.8, P(0, 32.0, 0)),
  torus(11.6, 1.8, P(0, 26.0, 0)),
];
const kneeBracketShapes = revoluteBracketShapes(21.5);
const kneePinShapes = revolutePinShapes(21.5);

// --- j_knee: tibia + tambor de rodilla + bracket de tobillo ---
const shinTubeShapes = [cyl(10, 153, P(0, 13.85, 0), 'z')];
const kneeDrumShapes = revoluteDrumShapes(21.5);
const shinClipsShapes = [
  torus(11.6, 1.8, P(0, 17.3, 0)),
  torus(11.6, 1.8, P(0, 11.3, 0)),
];
const ankleBracketShapes = revoluteBracketShapes(6.2);
const anklePinShapes = revolutePinShapes(6.2);

// --- j_ankle: pie + tambor de tobillo + bracket en U de puntera ---
const ankleDrumShapes = revoluteDrumShapes(6.2);
const footTubeShapes = [cyl(10, 33, P(0, 1.25, -3.65), 'y')];
const footFittingShapes = [
  cyl(12.5, 54, P(0, 1.25, 0.6), 'y'),
  cyl(12.5, 50, P(0, 3.75, 0), 'z'),
  sphere(12.5, P(0, 1.25, -5.3)),
  cyl(12.5, 12, P(0, 1.85, -5.3), 'z'),
];
const linkageRodShapes = [
  cylBetween(P(1.65, 5.0, 0.6), P(1.65, 1.8, 3.6), 1.6, 12),
];
const toeBracketShapes = [
  box(D(2.8, 1.7, 0.65), P(0, 1.25, 3.2 - 0.85)),
  box(D(0.48, 1.5, 2.1), P(-1.16, 1.25, 3.3)),
  box(D(0.48, 1.5, 2.1), P(1.16, 1.25, 3.3)),
];
const toePinShapes = [cyl(3, 32, P(0, 1.25, 3.6), 'x', 16)];

// --- j_toe: nudillo + tubo y tapa de puntera ---
const toeTubeShapes = [
  cyl(9, 18, P(0, 1.25, 3.2), 'x'),
  cyl(10, 38, P(0, 1.25, 5.8), 'y'),
];
const toeCapShapes = [cyl(11.25, 8, P(0, 1.25, 7.9), 'y')];

const parts = [
  ['pelvis_mount', 'Pelvis · soporte Arduino', 'pla', [2, 132, 199], pelvisMountShapes],
  ['pelvic_elbow', 'Codo PVC pélvico', 'pvc', [203, 213, 225], pelvicElbowShapes],
  ['hip_neck', 'Cuello PVC cadera', 'pvc', [241, 245, 249], hipNeckShapes],
  ['hip_bracket', 'Bracket bisagra cadera', 'pla', [6, 182, 212], hipBracketShapes],
  ['thigh_tube', 'Muslo PVC', 'pvc', [241, 245, 249], thighTubeShapes],
  ['hip_drum', 'Tambor bisagra cadera', 'pla', [2, 132, 199], hipDrumShapes],
  ['hip_pin', 'Pin bisagra cadera', 'steel', [245, 158, 11], hipPinShapes],
  ['thigh_clips', 'Clips guía-cables muslo', 'pla', [2, 132, 199], thighClipsShapes],
  ['knee_bracket', 'Bracket bisagra rodilla', 'pla', [6, 182, 212], kneeBracketShapes],
  ['knee_pin', 'Pin bisagra rodilla', 'steel', [245, 158, 11], kneePinShapes],
  ['shin_tube', 'Tibia PVC', 'pvc', [241, 245, 249], shinTubeShapes],
  ['knee_drum', 'Tambor bisagra rodilla', 'pla', [2, 132, 199], kneeDrumShapes],
  ['shin_clips', 'Clips guía-cables tibia', 'pla', [2, 132, 199], shinClipsShapes],
  ['ankle_bracket', 'Bracket bisagra tobillo', 'pla', [6, 182, 212], ankleBracketShapes],
  ['ankle_pin', 'Pin bisagra tobillo', 'steel', [245, 158, 11], anklePinShapes],
  ['ankle_drum', 'Tambor bisagra tobillo', 'pla', [2, 132, 199], ankleDrumShapes],
  ['foot_tube', 'Tubo talón PVC', 'pvc', [241, 245, 249], footTubeShapes],
  ['foot_fitting', 'Unión en T y codo pie PVC', 'pvc', [203, 213, 225], footFittingShapes],
  ['linkage_rod', 'Varilla tobillo-puntera', 'aluminum', [16, 185, 129], linkageRodShapes],
  ['toe_bracket', 'Bracket en U puntera', 'pla', [6, 182, 212], toeBracketShapes],
  ['toe_pin', 'Pin puntera', 'steel', [245, 158, 11], toePinShapes],
  ['toe_tube', 'Tubo puntera PVC', 'pvc', [241, 245, 249], toeTubeShapes],
  ['toe_cap', 'Tapa puntera PVC', 'pvc', [203, 213, 225], toeCapShapes],
];

// --- Generador local (mismo subconjunto que src/lib/geometry.ts) ---
const orientAxis = (geometry, axis) => {
  if (axis === 'z') geometry.rotateX(Math.PI / 2);
  else if (axis === 'x') geometry.rotateZ(-Math.PI / 2);
};
function shapeGeometry(shape) {
  if (shape.type === 'box') {
    return new THREE.BoxGeometry(shape.size[0], shape.size[1], shape.size[2]);
  }
  if (shape.type === 'sphere') {
    const seg = shape.segments ?? 24;
    return new THREE.SphereGeometry(shape.radius, seg, Math.max(6, Math.round(seg * 0.6)));
  }
  if (shape.type === 'torus') {
    return new THREE.TorusGeometry(
      shape.radius,
      shape.tube,
      shape.tubeSegments ?? 12,
      shape.segments ?? 32,
    );
  }
  const segments = shape.segments ?? 32;
  const geometry = new THREE.CylinderGeometry(shape.radius, shape.radius, shape.height, segments);
  orientAxis(geometry, shape.axis ?? 'z');
  return geometry;
}
function buildGeometry(shapes) {
  const list = [];
  for (const shape of shapes) {
    const geometry = shapeGeometry(shape);
    const position = new THREE.Vector3(...(shape.position ?? [0, 0, 0]));
    const rotation = shape.rotation
      ? new THREE.Euler(
          THREE.MathUtils.degToRad(shape.rotation[0]),
          THREE.MathUtils.degToRad(shape.rotation[1]),
          THREE.MathUtils.degToRad(shape.rotation[2]),
        )
      : new THREE.Euler();
    geometry.applyMatrix4(
      new THREE.Matrix4().compose(
        position,
        new THREE.Quaternion().setFromEuler(rotation),
        new THREE.Vector3(1, 1, 1),
      ),
    );
    const normalized = geometry.index ? geometry.toNonIndexed() : geometry;
    if (normalized !== geometry) geometry.dispose();
    for (const name of Object.keys(normalized.attributes)) {
      if (name !== 'position' && name !== 'normal') normalized.deleteAttribute(name);
    }
    if (!normalized.getAttribute('normal')) normalized.computeVertexNormals();
    list.push(normalized);
  }
  const merged = mergeGeometries(list, false);
  for (const item of list) item.dispose();
  if (!merged) throw new Error('No se pudieron fusionar shapes');
  return merged;
}

// --- Exportar STL binarios y bundle.json ---
const exporter = new STLExporter();
for (const [id, , , , shapes] of parts) {
  const geometry = buildGeometry(shapes);
  const mesh = new THREE.Mesh(geometry);
  mesh.updateMatrixWorld(true);
  const output = exporter.parse(mesh, { binary: true });
  const bytes = ArrayBuffer.isView(output)
    ? Buffer.from(output.buffer, output.byteOffset, output.byteLength)
    : Buffer.from(output);
  writeFileSync(join(outDir, `${id}.stl`), bytes);
  geometry.dispose();
}

const bundle = {
  assembly: {
    name: 'Módulo E + F · Pierna 42 cm',
    notes:
      'Escala 1 u = 10 mm (coordenadas originales Y vertical -> Z arriba con rotación X +90°). Articulaciones reales: bracket en el eslabón padre y tambor/pin en el hijo; tubos y fittings llegan al pivote para no separarse al articular. 23 piezas, 4 joints con grupos rígidos, geometría paramétrica en bundle.json. Materiales: pla/pvc/steel/aluminum; solo PLA se lamina. Rangos convertidos al eje X de RoboBench: cadera = -hipDeg [-55°, 35°], puntera = -toeDeg [-55°, 0°].',
    parts: parts.map(([id, name, material, color, shapes]) => ({
      id,
      file: `${id}.stl`,
      name,
      material,
      color,
      transform: { position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] },
      geometry: { shapes },
    })),
    joints: [
      {
        id: 'j_hip',
        name: 'Cadera',
        part: 'thigh_tube',
        parts: ['thigh_tube', 'hip_drum', 'hip_pin', 'thigh_clips', 'knee_bracket', 'knee_pin'],
        parent: 'hip_bracket',
        pivot: P(0, 36.5, 0),
        axis: 'x',
        min: -55,
        max: 35,
        value: 0,
      },
      {
        id: 'j_knee',
        name: 'Rodilla',
        part: 'shin_tube',
        parts: ['shin_tube', 'knee_drum', 'shin_clips', 'ankle_bracket', 'ankle_pin'],
        parent: 'thigh_tube',
        pivot: P(0, 21.5, 0),
        axis: 'x',
        min: 0,
        max: 105,
        value: 0,
      },
      {
        id: 'j_ankle',
        name: 'Tobillo',
        part: 'ankle_drum',
        parts: [
          'ankle_drum',
          'foot_tube',
          'foot_fitting',
          'linkage_rod',
          'toe_bracket',
          'toe_pin',
        ],
        parent: 'shin_tube',
        pivot: P(0, 6.2, 0),
        axis: 'x',
        min: -30,
        max: 40,
        value: 0,
      },
      {
        id: 'j_toe',
        name: 'Puntera',
        part: 'toe_tube',
        parts: ['toe_tube', 'toe_cap'],
        parent: 'foot_fitting',
        pivot: P(0, 1.25, 3.2),
        axis: 'x',
        min: -55,
        max: 0,
        value: 0,
      },
    ],
  },
  electronics: {
    components: [
      {
        id: 'uno',
        kind: 'arduino_uno',
        name: 'Arduino UNO (Módulo B)',
        position: P(-4.8, 45.2, -0.85),
        rotation: [90, 0, 0],
      },
      {
        id: 'power',
        kind: 'power_5v',
        name: 'Bus externo 6V 8A',
        position: P(-4.2, 42.3, -0.7),
        rotation: [90, 0, 0],
        props: { voltage: 6, currentA: 8 },
      },
      { id: 'switch', kind: 'switch', name: 'Interruptor', position: [0, 22, 438] },
      { id: 'fuse', kind: 'fuse', name: 'Fusible 8A', position: [18, 22, 438] },
      {
        id: 'servo_hip',
        kind: 'servo_mg996',
        name: 'Servo Cadera MG996R',
        position: P(-2.6, 36.5, 0),
        rotation: [0, 90, 0],
      },
      {
        id: 'servo_knee',
        kind: 'servo_mg996',
        name: 'Servo Rodilla MG996R',
        position: P(-2.5, 21.5, 0),
        rotation: [0, 90, 0],
        jointId: 'j_hip',
      },
      {
        id: 'servo_ankle',
        kind: 'servo_mg996',
        name: 'Servo Tobillo MG996R',
        position: P(-2.4, 6.2, 0),
        rotation: [0, 90, 0],
        jointId: 'j_knee',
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
      { time: 1, jointId: 'j_toe', value: 0 },
      { time: 2, jointId: 'j_toe', value: 0 },
      { time: 3, jointId: 'j_toe', value: 0 },
      { time: 4, jointId: 'j_toe', value: 0 },
    ],
  },
};

writeFileSync(join(outDir, 'bundle.json'), JSON.stringify(bundle, null, 2) + '\n', 'utf8');
console.log(`Paquete fiel Módulo E + F generado en ${outDir} (${parts.length} piezas)`);
