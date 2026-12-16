import { describe, expect, it } from 'vitest';
import { analyzeCollisionSweep, checkPower } from '../src/lib/analysis';
import {
  applyAssemblySpec,
  applyElectronicsSpec,
  applySystemSpec,
  parseBundleJson,
} from '../src/lib/contracts';
import {
  buildGeometryFromSpec,
  generatePartMesh,
  parseGeometrySpec,
} from '../src/lib/geometry';
import { createProject } from '../src/lib/project2';
import { PARAMETRIC_TEMPLATES } from '../src/lib/templates';

describe('geometría paramétrica', () => {
  it('parsea recetas válidas y normaliza opcionales', () => {
    const spec = parseGeometrySpec({
      shapes: [
        { type: 'box', size: [10, 20, 30], position: [0, 0, 15] },
        { type: 'cylinder', radius: 5, height: 40, axis: 'x' },
        { type: 'tube', outerRadius: 8, innerRadius: 4, height: 30 },
        { type: 'sphere', radius: 6 },
        { type: 'torus', radius: 12, tube: 2 },
      ],
    });
    expect(spec.shapes).toHaveLength(5);
    expect(spec.shapes[1]).toMatchObject({ type: 'cylinder', axis: 'x' });
    expect(parseGeometrySpec([{ type: 'box', size: [1, 1, 1] }]).shapes).toHaveLength(1);
  });

  it('rechaza shapes y valores inválidos', () => {
    expect(() => parseGeometrySpec({ shapes: [] })).toThrow(/al menos un shape/i);
    expect(() => parseGeometrySpec({ shapes: [{ type: 'cone', radius: 1 }] })).toThrow(
      /type inválido/i,
    );
    expect(() => parseGeometrySpec({ shapes: [{ type: 'box', size: [1, 0, 1] }] })).toThrow(
      /positivo/i,
    );
    expect(() =>
      parseGeometrySpec({ shapes: [{ type: 'tube', outerRadius: 4, innerRadius: 5, height: 10 }] }),
    ).toThrow(/innerRadius/i);
    expect(() =>
      parseGeometrySpec({ shapes: [{ type: 'cylinder', radius: 5, height: 10, segments: 10.5 }] }),
    ).toThrow(/entero/i);
  });

  it('genera mallas cerradas con métricas y STL base64', () => {
    const box = generatePartMesh({
      shapes: [{ type: 'box', size: [10, 10, 10], position: [0, 0, 5] }],
    });
    expect(box.metrics.closed).toBe(true);
    expect(box.metrics.volumeMm3).toBeCloseTo(1000, 3);
    expect(box.metrics.bboxMin[2]).toBeCloseTo(0, 3);
    expect(box.metrics.bboxMax[2]).toBeCloseTo(10, 3);
    expect(box.stlBase64.length).toBeGreaterThan(100);

    const solid = generatePartMesh({
      shapes: [{ type: 'cylinder', radius: 10, height: 20 }],
    });
    const hollow = generatePartMesh({
      shapes: [{ type: 'tube', outerRadius: 10, innerRadius: 6, height: 20 }],
    });
    expect(hollow.metrics.volumeMm3).toBeLessThan(solid.metrics.volumeMm3);
    const expectedHollow = Math.PI * (100 - 36) * 20;
    expect(Math.abs(hollow.metrics.volumeMm3 - expectedHollow) / expectedHollow).toBeLessThan(0.02);
  });

  it('fusiona varios shapes y aplica rotación/posición', () => {
    const geometry = buildGeometryFromSpec({
      shapes: [
        { type: 'box', size: [10, 10, 10], position: [0, 0, 5] },
        { type: 'cylinder', radius: 3, height: 20, axis: 'x', position: [20, 0, 5] },
      ],
    });
    geometry.computeBoundingBox();
    expect(geometry.boundingBox?.min.x).toBeLessThanOrEqual(-5);
    expect(geometry.boundingBox?.max.x).toBeCloseTo(30, 2);
    geometry.dispose();
  });
});

describe('plantillas paramétricas base', () => {
  it('cada plantilla genera proyecto completo sin STL externos', () => {
    expect(PARAMETRIC_TEMPLATES.map((t) => t.id)).toEqual([
      'lower-limb',
      'gripper-2-finger',
      'arm-2-link',
    ]);
    for (const template of PARAMETRIC_TEMPLATES) {
      const bundle = parseBundleJson(JSON.stringify(template.bundle));
      let project = { ...createProject(), name: template.label };
      const assembly = applyAssemblySpec(project, bundle.assembly);
      expect(assembly.complete, `${template.id} assembly`).toBe(true);
      expect(assembly.missing, `${template.id} missing`).toEqual([]);
      expect(assembly.generatedParts, `${template.id} generated`).toBe(
        bundle.assembly.parts.length,
      );
      project = assembly.project;
      if (bundle.electronics) {
        project = applyElectronicsSpec(project, bundle.electronics).project;
      }
      if (bundle.system) {
        project = applySystemSpec(project, bundle.system).project;
      }
      expect(project.parts.length).toBeGreaterThan(0);
      expect(project.joints.length).toBeGreaterThan(0);
      expect(project.components.length).toBeGreaterThan(0);
      expect(project.sequence.length).toBeGreaterThan(0);
      expect(checkPower(project.components, project.wires)).toEqual([]);
      const sweep = analyzeCollisionSweep(project.parts, project.joints, project.sequence, {
        stepS: 0.25,
      });
      expect(Array.isArray(sweep.events)).toBe(true);
    }
  });
});
