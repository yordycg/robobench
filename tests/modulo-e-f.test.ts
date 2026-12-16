import { readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';
import {
  analyzeCollisionSweep,
  bboxSize,
  checkPower,
  computeMetrics,
} from '../src/lib/analysis';
import { generateArduinoIno } from '../src/lib/arduino';
import {
  applyAssemblySpec,
  applyElectronicsSpec,
  applySystemSpec,
  parseBundleJson,
} from '../src/lib/contracts';
import { BASE_PRINTERS, checkBedFit } from '../src/lib/printers';
import { createProject, defaultTransform } from '../src/lib/project2';
import { DEFAULT_PRINT_SETTINGS, slicePartsToGcode } from '../src/lib/slicer';
import { MATERIALS, type Part, type Project } from '../src/lib/model';

const exampleDir = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  'examples',
  'modulo-e-f',
);

function loadModuloEFProject(): Project {
  const bundle = parseBundleJson(readFileSync(join(exampleDir, 'bundle.json'), 'utf8'));
  const loader = new STLLoader();
  const parts: Part[] = bundle.assembly.parts.map((spec, index) => {
    const fileName = spec.file!;
    const bytes = readFileSync(join(exampleDir, fileName));
    const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    const geometry = loader.parse(buffer as ArrayBuffer);
    const metrics = computeMetrics(geometry);
    geometry.dispose();
    const basePla = MATERIALS.find((m) => m.id === 'pla')!;
    return {
      id: `part_${index + 1}`,
      name: fileName.replace(/\.stl$/i, ''),
      stlBase64: bytes.toString('base64'),
      color: [200, 200, 200],
      material: basePla.id,
      density: basePla.density,
      transform: defaultTransform([0, 0, 0]),
      metrics,
      visible: true,
    };
  });

  let project = { ...createProject(), name: bundle.assembly.name ?? 'Módulo E+F', parts };
  const assembly = applyAssemblySpec(project, bundle.assembly);
  expect(assembly.complete).toBe(true);
  project = assembly.project;
  if (bundle.electronics) {
    project = applyElectronicsSpec(project, bundle.electronics).project;
  }
  if (bundle.system) {
    project = applySystemSpec(project, bundle.system).project;
  }
  return project;
}

describe('paquete real Módulo E + Módulo F', () => {
  it('contiene STL separados y bundle.json con 4 joints y electrónica 6V', () => {
    const bundle = parseBundleJson(readFileSync(join(exampleDir, 'bundle.json'), 'utf8'));
    expect(bundle.assembly.parts).toHaveLength(5);
    expect(bundle.assembly.joints).toHaveLength(4);
    for (const part of bundle.assembly.parts) {
      expect(statSync(join(exampleDir, part.file!)).size).toBeGreaterThan(1000);
    }
    const project = loadModuloEFProject();
    expect(project.parts).toHaveLength(5);
    expect(project.joints.map((j) => j.id)).toEqual(['j_hip', 'j_knee', 'j_ankle', 'j_toe']);
    expect(project.components).toHaveLength(7);
    expect(project.sequence).toHaveLength(20);
    // Materiales PVC respetados y masa total coherente (>0).
    expect(project.parts.find((p) => p.name === 'Muslo PVC')?.material).toBe('pvc');
    expect(project.parts.find((p) => p.name === 'Pelvis · soporte Arduino')?.material).toBe('pla');
  });

  it('pasa chequeo eléctrico sin errores (Pin ~11, bus 6V, fusible y GND común)', () => {
    const project = loadModuloEFProject();
    expect(checkPower(project.components, project.wires)).toEqual([]);
    const hipSignal = project.wires.find(
      (w) => w.a === 'servo_hip:sig' || w.b === 'servo_hip:sig',
    );
    expect(hipSignal).toBeDefined();
    expect([hipSignal?.a, hipSignal?.b]).toContain('uno:d11');
  });

  it('no reporta colisiones en la secuencia de marcha', () => {
    const project = loadModuloEFProject();
    const sweep = analyzeCollisionSweep(project.parts, project.joints, project.sequence, {
      stepS: 0.1,
    });
    expect(sweep.durationS).toBe(4);
    expect(sweep.events).toEqual([]);
  });

  it('lamina solo piezas imprimibles y reporta los tubos PVC omitidos', () => {
    const project = loadModuloEFProject();
    const printer = BASE_PRINTERS.find((p) => p.id === 'anet-et4-pro')!;
    const pelvis = project.parts.find((p) => p.material === 'pla')!;
    const size = bboxSize(pelvis);
    expect(checkBedFit(size, printer).fits).toBe(true);

    const result = slicePartsToGcode(project.parts, printer, {
      ...DEFAULT_PRINT_SETTINGS,
      layerHeightMm: 0.5,
      infillPct: 0,
    });
    expect(result.partCount).toBe(1);
    expect(result.partNames).toEqual(['Pelvis · soporte Arduino']);
    expect(result.skippedNonPrintable).toHaveLength(4);
    expect(result.parsed.stats.layerCount).toBeGreaterThan(50);
    const [bx, by, bz] = printer.buildVolume;
    expect(result.parsed.stats.min[0]).toBeGreaterThanOrEqual(0);
    expect(result.parsed.stats.max[0]).toBeLessThanOrEqual(bx);
    expect(result.parsed.stats.min[1]).toBeGreaterThanOrEqual(0);
    expect(result.parsed.stats.max[1]).toBeLessThanOrEqual(by);
    expect(result.parsed.stats.max[2]).toBeLessThanOrEqual(bz);
  });

  it('genera el .ino con 3 servos vinculados a cadera/rodilla/tobillo y límites seguros', () => {
    const project = loadModuloEFProject();
    const { bindings, warnings, code } = generateArduinoIno(project);
    expect(warnings).toEqual([]);
    expect(bindings).toHaveLength(3);
    const byJoint = Object.fromEntries(bindings.map((b) => [b.joint?.id, b]));
    expect(byJoint.j_hip.pin).toBe('d11');
    expect(byJoint.j_knee.pin).toBe('d10');
    expect(byJoint.j_ankle.pin).toBe('d9');
    expect(byJoint.j_hip.keyframes).toHaveLength(5);
    expect(byJoint.j_hip.keyframes[1]).toEqual({ timeMs: 1000, angle: -20 });
    expect(code).toContain('#include <Servo.h>');
    expect(code).toContain('const int MIN_SERVO_HIP = -55;');
    expect(code).toContain('const int MAX_SERVO_HIP = 35;');
    expect(code).toContain('void loop()');
  });
});
