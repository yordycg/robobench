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
import { MATERIALS, jointPartIds, type Part, type Project } from '../src/lib/model';

const exampleDir = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  'examples',
  'modulo-e-f',
);

const bundle = parseBundleJson(readFileSync(join(exampleDir, 'bundle.json'), 'utf8'));

function loadModuloEFProject(): Project {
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

describe('paquete real Módulo E + Módulo F (fiel)', () => {
  it('contiene 23 STL separados, receta de geometría y 4 joints con grupos rígidos', () => {
    expect(bundle.assembly.parts).toHaveLength(23);
    expect(bundle.assembly.joints).toHaveLength(4);
    for (const part of bundle.assembly.parts) {
      expect(statSync(join(exampleDir, part.file!)).size).toBeGreaterThan(100);
      expect(part.geometry?.shapes.length).toBeGreaterThan(0);
    }
    const project = loadModuloEFProject();
    expect(project.parts).toHaveLength(23);
    expect(project.joints.map((j) => j.id)).toEqual(['j_hip', 'j_knee', 'j_ankle', 'j_toe']);
    const hipMemberNames = jointPartIds(project.joints[0]).map(
      (id) => project.parts.find((p) => p.id === id)?.name,
    );
    expect(hipMemberNames).toEqual([
      'Muslo PVC',
      'Tambor bisagra cadera',
      'Pin bisagra cadera',
      'Clips guía-cables muslo',
      'Bracket bisagra rodilla',
      'Pin bisagra rodilla',
    ]);
    const toeMemberNames = jointPartIds(project.joints[3]).map(
      (id) => project.parts.find((p) => p.id === id)?.name,
    );
    expect(toeMemberNames).toEqual(['Tubo puntera PVC', 'Tapa puntera PVC']);
    expect(project.components).toHaveLength(7);
    expect(project.components.find((c) => c.id === 'servo_knee')?.jointId).toBe('j_hip');
    expect(project.components.find((c) => c.id === 'servo_ankle')?.jointId).toBe('j_knee');
    expect(project.sequence).toHaveLength(20);
    const byName = new Map(project.parts.map((p) => [p.name, p]));
    expect(byName.get('Muslo PVC')?.material).toBe('pvc');
    expect(byName.get('Bracket bisagra rodilla')?.material).toBe('pla');
    expect(byName.get('Pelvis · soporte Arduino')?.material).toBe('pla');
  });

  it('genera las 23 piezas solo con bundle.json (geometry.shapes, sin STL)', () => {
    const assembly = applyAssemblySpec(
      { ...createProject(), name: 'Receta' },
      bundle.assembly,
    );
    expect(assembly.complete).toBe(true);
    expect(assembly.missing).toEqual([]);
    expect(assembly.generatedParts).toBe(23);
    expect(assembly.project.parts).toHaveLength(23);
    expect(assembly.project.joints).toHaveLength(4);
    for (const part of assembly.project.parts) {
      expect(part.stlBase64.length).toBeGreaterThan(100);
      expect(part.metrics.volumeMm3).toBeGreaterThan(0);
    }
  });

  it('pasa chequeo eléctrico sin errores (Pin ~11, bus 6V 8A, fusible y GND común)', () => {
    const project = loadModuloEFProject();
    expect(checkPower(project.components, project.wires)).toEqual([]);
    const hipSignal = project.wires.find(
      (w) => w.a === 'servo_hip:sig' || w.b === 'servo_hip:sig',
    );
    expect(hipSignal).toBeDefined();
    expect([hipSignal?.a, hipSignal?.b]).toContain('uno:d11');
    const power = project.components.find((c) => c.kind === 'power_5v');
    expect(power?.props).toMatchObject({ voltage: 6, currentA: 8 });
  });

  it('no reporta colisiones en la secuencia de marcha (grupos rígidos ignorados)', () => {
    const project = loadModuloEFProject();
    const sweep = analyzeCollisionSweep(project.parts, project.joints, project.sequence, {
      stepS: 0.1,
    });
    expect(sweep.durationS).toBe(4);
    expect(sweep.events).toEqual([]);
  });

  it('lamina solo las 10 piezas imprimibles y reporta 13 no imprimibles omitidas', () => {
    const project = loadModuloEFProject();
    const printer = BASE_PRINTERS.find((p) => p.id === 'anet-et4-pro')!;
    const printable = project.parts.filter((p) => ['pla', 'petg', 'tpu'].includes(p.material));
    expect(printable).toHaveLength(10);
    for (const part of printable) {
      expect(checkBedFit(bboxSize(part), printer).fits).toBe(true);
    }

    const result = slicePartsToGcode(project.parts, printer, {
      ...DEFAULT_PRINT_SETTINGS,
      layerHeightMm: 0.5,
      infillPct: 0,
    });
    expect(result.partCount).toBe(10);
    expect(result.skippedNonPrintable).toHaveLength(13);
    expect(result.parsed.stats.layerCount).toBeGreaterThan(20);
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
