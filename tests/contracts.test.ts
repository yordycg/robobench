import { describe, expect, it } from 'vitest';
import {
  applyAssemblySpec,
  applyElectronicsSpec,
  applySystemSpec,
  parseAssemblyJson,
  parseBundleJson,
  parseElectronicsJson,
  parseSystemJson,
} from '../src/lib/contracts';
import { checkPower } from '../src/lib/analysis';
import { createProject, defaultTransform } from '../src/lib/project2';
import type { Part, Project } from '../src/lib/model';

function fakePart(id: string, name: string): Part {
  return {
    id,
    name,
    stlBase64: 'AAECAwQ=',
    color: [200, 200, 200],
    material: 'pla',
    density: 1.24,
    transform: defaultTransform([0, 0, 0]),
    metrics: {
      triangles: 12,
      volumeMm3: 1000,
      areaMm2: 600,
      bboxMin: [-5, -5, -5],
      bboxMax: [5, 5, 5],
      comMm: [0, 0, 0],
      closed: true,
    },
    visible: true,
  };
}

function projectWith(parts: Part[] = []): Project {
  return { ...createProject(), name: 'Prueba', parts };
}

const assemblyJson = JSON.stringify({
  name: 'Brazo de prueba',
  notes: 'Cotas en mm',
  parts: [
    {
      id: 'base',
      file: 'base.stl',
      name: 'Base',
      material: 'aluminum',
      transform: { position: [0, 0, 5], rotation: [0, 0, 0], scale: [1, 1, 1] },
    },
    {
      id: 'brazo',
      file: 'brazo.stl',
      name: 'Brazo',
      material: 'pla',
      color: [20, 30, 40],
      transform: { position: [0, 10, 30] },
    },
  ],
  joints: [
    {
      id: 'j_brazo',
      name: 'Hombro',
      part: 'brazo',
      parent: 'base',
      pivot: [0, 10, 30],
      axis: 'x',
      min: -45,
      max: 90,
      value: 15,
    },
  ],
});

describe('assembly.json', () => {
  it('parsea partes y joints con transformaciones', () => {
    const spec = parseAssemblyJson(assemblyJson);
    expect(spec.name).toBe('Brazo de prueba');
    expect(spec.parts).toHaveLength(2);
    expect(spec.parts[0].material).toBe('aluminum');
    expect(spec.joints[0]).toMatchObject({ part: 'brazo', parent: 'base', axis: 'x' });
    expect(spec.joints[0].value).toBe(15);
  });

  it('aplica materiales, transformaciones y joints a las piezas existentes', () => {
    const project = projectWith([fakePart('p1', 'base'), fakePart('p2', 'Brazo')]);
    const result = applyAssemblySpec(project, parseAssemblyJson(assemblyJson));
    expect(result.complete).toBe(true);
    expect(result.matchedParts).toBe(2);
    expect(result.appliedJoints).toBe(1);
    expect(result.missing).toEqual([]);
    expect(result.project.name).toBe('Brazo de prueba');

    const base = result.project.parts.find((p) => p.id === 'p1')!;
    expect(base.material).toBe('aluminum');
    expect(base.density).toBe(2.7);
    expect(base.transform.position).toEqual([0, 0, 5]);
    // Conserva la posición anterior si el JSON no la especifica en rotation/scale.
    expect(base.transform.scale).toEqual([1, 1, 1]);

    const arm = result.project.parts.find((p) => p.id === 'p2')!;
    expect(arm.name).toBe('Brazo');
    expect(arm.color).toEqual([20, 30, 40]);
    expect(arm.transform.position).toEqual([0, 10, 30]);
    expect(arm.transform.rotation).toEqual([0, 0, 0]);

    const joint = result.project.joints[0];
    expect(joint).toMatchObject({
      id: 'j_brazo',
      name: 'Hombro',
      partId: 'p2',
      parentId: 'p1',
      axis: 'x',
      min: -45,
      max: 90,
      value: 15,
    });
  });

  it('crea piezas desde geometry.shapes sin STL y agrupa piezas rígidas en joints.parts', () => {
    const spec = parseAssemblyJson(
      JSON.stringify({
        name: 'Receta',
        parts: [
          {
            id: 'base',
            material: 'pla',
            geometry: { shapes: [{ type: 'box', size: [40, 30, 8], position: [0, 0, 4] }] },
          },
          {
            id: 'tube',
            name: 'Tubo',
            material: 'pvc',
            geometry: { shapes: [{ type: 'cylinder', radius: 8, height: 60, position: [0, 0, 40] }] },
          },
          {
            id: 'bracket',
            name: 'Carcasa',
            material: 'pla',
            color: [6, 182, 212],
            geometry: { shapes: [{ type: 'box', size: [24, 20, 10], position: [0, 0, 15] }] },
          },
        ],
        joints: [
          {
            id: 'j_grupo',
            name: 'Grupo rígido',
            part: 'tube',
            parts: ['tube', 'bracket'],
            parent: 'base',
            pivot: [0, 0, 12],
            axis: 'x',
            min: -45,
            max: 45,
            value: 0,
          },
        ],
      }),
    );
    expect(spec.joints[0].parts).toEqual(['tube', 'bracket']);
    const result = applyAssemblySpec(projectWith([]), spec);
    expect(result.complete).toBe(true);
    expect(result.missing).toEqual([]);
    expect(result.generatedParts).toBe(3);
    expect(result.matchedParts).toBe(3);
    expect(result.project.parts).toHaveLength(3);
    const tube = result.project.parts.find((p) => p.id === 'tube')!;
    expect(tube.material).toBe('pvc');
    expect(tube.metrics.closed).toBe(true);
    expect(tube.stlBase64.length).toBeGreaterThan(100);
    const bracket = result.project.parts.find((p) => p.id === 'bracket')!;
    expect(bracket.color).toEqual([6, 182, 212]);
    expect(result.project.joints[0]).toMatchObject({
      id: 'j_grupo',
      partId: 'tube',
      partIds: ['tube', 'bracket'],
      parentId: 'base',
    });
    // Reaplicar no duplica piezas ni joints.
    const again = applyAssemblySpec(result.project, spec);
    expect(again.project.parts).toHaveLength(3);
    expect(again.generatedParts).toBe(0);
    expect(again.project.joints).toHaveLength(1);
  });

  it('rechaza joints sin pieza y piezas inexistentes en parts', () => {
    expect(() =>
      parseAssemblyJson(
        JSON.stringify({
          parts: [{ file: 'a.stl' }],
          joints: [{ pivot: [0, 0, 0], axis: 'y' }],
        }),
      ),
    ).toThrow(/requiere "part" o "parts"/i);
    expect(() =>
      parseAssemblyJson(
        JSON.stringify({
          parts: [{ file: 'a.stl' }],
          joints: [{ part: 'a', parts: ['a', 'fantasma'], pivot: [0, 0, 0], axis: 'y' }],
        }),
      ),
    ).toThrow(/pieza inexistente/i);
  });

  it('queda parcial si faltan STL y se completa al reaplicar', () => {
    const project = projectWith([fakePart('p1', 'base')]);
    const spec = parseAssemblyJson(assemblyJson);
    const partial = applyAssemblySpec(project, spec);
    expect(partial.complete).toBe(false);
    expect(partial.matchedParts).toBe(1);
    expect(partial.missing).toEqual(['brazo.stl']);
    expect(partial.project.joints).toHaveLength(0);

    const completed = applyAssemblySpec(
      { ...partial.project, parts: [...partial.project.parts, fakePart('p2', 'brazo')] },
      spec,
    );
    expect(completed.complete).toBe(true);
    expect(completed.project.joints).toHaveLength(1);
    expect(completed.project.joints[0].partId).toBe('p2');
  });

  it('rechaza material, pivote y referencias inválidas', () => {
    expect(() =>
      parseAssemblyJson(
        JSON.stringify({
          parts: [{ file: 'a.stl', material: 'madera' }],
        }),
      ),
    ).toThrow(/material desconocido/i);
    expect(() =>
      parseAssemblyJson(
        JSON.stringify({
          parts: [{ file: 'a.stl' }],
          joints: [{ part: 'a', pivot: [0, 0], axis: 'y' }],
        }),
      ),
    ).toThrow(/pivot/i);
    expect(() =>
      parseAssemblyJson(
        JSON.stringify({
          parts: [{ file: 'a.stl' }],
          joints: [{ part: 'otra', pivot: [0, 0, 0], axis: 'y' }],
        }),
      ),
    ).toThrow(/pieza inexistente/i);
    expect(() => parseAssemblyJson('{ no es json')).toThrow(/JSON válido/i);
  });
});

const electronicsJson = JSON.stringify({
  components: [
    { id: 'uno', kind: 'arduino_uno', position: [-50, 60, 40] },
    { id: 'servo1', kind: 'servo_mg996', position: [35, -30, 35] },
    {
      id: 'power',
      kind: 'power_5v',
      name: 'Fuente 6V 4A',
      props: { voltage: 6, currentA: 4 },
    },
    { id: 'switch', kind: 'switch' },
    { id: 'fuse', kind: 'fuse' },
  ],
  wires: [
    { a: 'power:v+', b: 'switch:a', net: 'v+' },
    { a: 'switch:b', b: 'fuse:a', net: 'v+' },
    { a: 'fuse:b', b: 'servo1:v+', net: 'v+' },
    { a: 'servo1:gnd', b: 'power:v-', net: 'gnd' },
    { a: 'uno:gnd', b: 'power:v-', net: 'gnd' },
    { a: 'servo1:sig', b: 'uno:d9', net: 'servo_sig' },
  ],
});

describe('electronics.json', () => {
  it('carga componentes con pines reales y cables validados', () => {
    const spec = parseElectronicsJson(electronicsJson);
    expect(spec.components).toHaveLength(5);
    expect(spec.wires).toHaveLength(6);

    const result = applyElectronicsSpec(projectWith([fakePart('p1', 'Base')]), spec);
    expect(result.components).toHaveLength(5);
    expect(result.wires).toHaveLength(6);
    const uno = result.components.find((c) => c.id === 'uno')!;
    expect(uno.kind).toBe('arduino_uno');
    expect(uno.pins.map((p) => p.id)).toContain('d9');
    expect(uno.transform.position).toEqual([-50, 60, 40]);
    const power = result.components.find((c) => c.id === 'power')!;
    expect(power.props).toMatchObject({ voltage: 6, currentA: 4 });
    // Los componentes sin position usan el layout por defecto y no comparten pines.
    const fuse = result.components.find((c) => c.id === 'fuse')!;
    expect(fuse.transform.position).toEqual([75, 5, 40]);

    expect(checkPower(result.project.components, result.project.wires)).toEqual([]);
  });

  it('genera ids por defecto y permite referencias a esos ids', () => {
    const spec = parseElectronicsJson(
      JSON.stringify({
        components: [{ kind: 'power_5v' }, { kind: 'servo_mg90' }],
        wires: [
          { a: 'power_5v_1:v+', b: 'servo_mg90_2:v+', net: 'v+' },
          { a: 'servo_mg90_2:gnd', b: 'power_5v_1:v-', net: 'gnd' },
        ],
      }),
    );
    expect(spec.components.map((c) => c.id)).toEqual(['power_5v_1', 'servo_mg90_2']);
    expect(spec.wires[0].net).toBe('v+');
  });

  it('rechaza kinds, pines y ids inválidos', () => {
    expect(() =>
      parseElectronicsJson(
        JSON.stringify({ components: [{ id: 'x', kind: 'motor_dc' }], wires: [] }),
      ),
    ).toThrow(/kind inválido/i);
    expect(() =>
      parseElectronicsJson(
        JSON.stringify({
          components: [{ id: 'uno', kind: 'arduino_uno' }],
          wires: [{ a: 'uno:d9', b: 'servo1:sig', net: 'sig' }],
        }),
      ),
    ).toThrow(/no existe/i);
    expect(() =>
      parseElectronicsJson(
        JSON.stringify({
          components: [
            { id: 'repetido', kind: 'fuse' },
            { id: 'repetido', kind: 'switch' },
          ],
          wires: [],
        }),
      ),
    ).toThrow(/id duplicado/i);
    expect(() =>
      parseElectronicsJson(
        JSON.stringify({
          components: [{ id: 'uno', kind: 'arduino_uno' }],
          wires: [{ a: 'uno:gnd', b: 'uno:gnd' }],
        }),
      ),
    ).toThrow(/consigo mismo/i);
  });
});

describe('system.json', () => {
  it('importa keyframes resolviendo joint por id o nombre', () => {
    const base: Project = {
      ...projectWith([fakePart('p1', 'Brazo')]),
      joints: [
        {
          id: 'j1',
          name: 'Hombro',
          partId: 'p1',
          parentId: null,
          pivot: [0, 0, 0],
          axis: 'y',
          min: -60,
          max: 90,
          value: 0,
        },
      ],
    };
    const spec = parseSystemJson(
      JSON.stringify({
        name: 'Saludo',
        notes: 'ida y vuelta',
        keyframes: [
          { time: 0, jointId: 'j1', value: 0 },
          { time: 1, jointId: 'Hombro', value: 45 },
          { time: 2, jointId: 'j1', value: 0 },
        ],
      }),
    );
    const result = applySystemSpec(base, spec);
    expect(result.project.name).toBe('Saludo');
    expect(result.keyframes).toHaveLength(3);
    expect(result.keyframes.every((k) => k.jointId === 'j1')).toBe(true);
    expect(result.project.sequence.map((k) => k.value)).toEqual([0, 45, 0]);
  });

  it('parsea bundle.json con assembly, electronics y system en un solo paso', () => {
    const bundle = parseBundleJson(
      JSON.stringify({
        assembly: JSON.parse(assemblyJson),
        electronics: JSON.parse(electronicsJson),
        system: {
          name: 'Marcha',
          keyframes: [{ time: 0, jointId: 'j_brazo', value: 0 }],
        },
      }),
    );
    expect(bundle.assembly.parts).toHaveLength(2);
    expect(bundle.assembly.joints).toHaveLength(1);
    expect(bundle.electronics?.components).toHaveLength(5);
    expect(bundle.system?.keyframes).toHaveLength(1);
  });

  it('bundle.json exige assembly y valida las secciones anidadas', () => {
    expect(() => parseBundleJson(JSON.stringify({ electronics: {} }))).toThrow(/assembly/i);
    expect(() =>
      parseBundleJson(
        JSON.stringify({
          assembly: JSON.parse(assemblyJson),
          electronics: { components: [{ id: 'x', kind: 'motor_dc' }], wires: [] },
        }),
      ),
    ).toThrow(/kind inválido/i);
    expect(() =>
      parseBundleJson(
        JSON.stringify({
          assembly: JSON.parse(assemblyJson),
          system: { keyframes: [{ time: -1, jointId: 'j_brazo', value: 0 }] },
        }),
      ),
    ).toThrow(/time inválido/i);
  });

  it('informa joints inexistentes y valida tiempos', () => {
    const base: Project = {
      ...projectWith([fakePart('p1', 'Brazo')]),
      joints: [
        {
          id: 'j1',
          name: 'Hombro',
          partId: 'p1',
          parentId: null,
          pivot: [0, 0, 0],
          axis: 'y',
          min: -60,
          max: 90,
          value: 0,
        },
      ],
    };
    const spec = parseSystemJson(
      JSON.stringify({ keyframes: [{ time: 0, jointId: 'no_existe', value: 10 }] }),
    );
    expect(() => applySystemSpec(base, spec)).toThrow(/no existe/i);
    expect(() =>
      parseSystemJson(JSON.stringify({ keyframes: [{ time: -1, jointId: 'j1', value: 0 }] })),
    ).toThrow(/time inválido/i);
    expect(() => parseSystemJson(JSON.stringify({ keyframes: [{ time: 0, value: 0 }] }))).toThrow(
      /jointId/i,
    );
  });
});
