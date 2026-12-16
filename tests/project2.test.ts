import { describe, expect, it } from 'vitest';
import {
  arrayBufferToBase64,
  base64ToArrayBuffer,
  createProject,
  defaultTransform,
  parseProject,
  replacePartMesh,
  safeFileName,
  serializeProject,
} from '../src/lib/project2';
import type { Part, Project } from '../src/lib/model';

function part(): Part {
  return {
    id: 'part_1',
    name: 'pieza',
    stlBase64: 'AAECAwQ=',
    color: [200, 200, 200],
    material: 'pla',
    density: 1.24,
    transform: defaultTransform([1, 2, 3]),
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

describe('proyecto v2', () => {
  it('crea un proyecto vacío', () => {
    const project = createProject();
    expect(project.version).toBe(2);
    expect(project.parts).toEqual([]);
    expect(project.joints).toEqual([]);
  });

  it('serializa y parsea sin perder datos', () => {
    const project: Project = {
      ...createProject(),
      name: 'Prueba',
      author: 'Ana',
      parts: [part()],
      joints: [
        {
          id: 'j1',
          name: 'MCP',
          partId: 'part_1',
          parentId: null,
          pivot: [0, 0, 0],
          axis: 'y',
          min: -20,
          max: 90,
          value: 10,
        },
      ],
      components: [],
      wires: [],
      sequence: [{ id: 'k1', time: 0, jointId: 'j1', value: 10 }],
    };
    expect(parseProject(serializeProject(project))).toEqual(project);
  });

  it('serializa joints con varias piezas rígidas', () => {
    const project: Project = {
      ...createProject(),
      name: 'Grupo',
      parts: [part(), { ...part(), id: 'part_2', name: 'pieza 2' }],
      joints: [
        {
          id: 'j1',
          name: 'Grupo rígido',
          partId: 'part_1',
          partIds: ['part_1', 'part_2'],
          parentId: null,
          pivot: [0, 0, 0],
          axis: 'y',
          min: -20,
          max: 90,
          value: 10,
        },
      ],
    };
    const parsed = parseProject(serializeProject(project));
    expect(parsed.joints[0].partIds).toEqual(['part_1', 'part_2']);
    expect(parsed).toEqual(project);
  });

  it('rechaza un joint con miembro de grupo inexistente', () => {
    const project: Project = {
      ...createProject(),
      parts: [part()],
      joints: [
        {
          id: 'j1',
          name: 'MCP',
          partId: 'part_1',
          partIds: ['part_1', 'fantasma'],
          parentId: null,
          pivot: [0, 0, 0],
          axis: 'y',
          min: 0,
          max: 90,
          value: 0,
        },
      ],
    };
    expect(() => parseProject(serializeProject(project))).toThrow(/Joint sin pieza/);
  });

  it('rechaza un joint con pieza inexistente', () => {
    const project: Project = {
      ...createProject(),
      parts: [part()],
      joints: [
        {
          id: 'j1',
          name: 'MCP',
          partId: 'otra',
          parentId: null,
          pivot: [0, 0, 0],
          axis: 'y',
          min: 0,
          max: 90,
          value: 0,
        },
      ],
    };
    expect(() => parseProject(serializeProject(project))).toThrow(/pieza/);
  });

  it('convierte base64 de ida y vuelta', () => {
    const buffer = new Uint8Array([0, 1, 2, 3, 4]).buffer;
    expect(new Uint8Array(base64ToArrayBuffer(arrayBufferToBase64(buffer)))).toEqual(
      new Uint8Array([0, 1, 2, 3, 4]),
    );
  });

  it('reemplaza la malla conservando id, material y transformación', () => {
    const original = part();
    const metrics = {
      ...original.metrics,
      triangles: 99,
      volumeMm3: 2000,
      bboxMin: [-1, -2, -3] as [number, number, number],
      bboxMax: [4, 5, 6] as [number, number, number],
    };
    const replaced = replacePartMesh(original, 'nuevaMallaBase64', metrics);
    expect(replaced.id).toBe(original.id);
    expect(replaced.name).toBe(original.name);
    expect(replaced.material).toBe(original.material);
    expect(replaced.transform).toEqual(original.transform);
    expect(replaced.stlBase64).toBe('nuevaMallaBase64');
    expect(replaced.metrics).toEqual(metrics);
    expect(original.stlBase64).toBe('AAECAwQ=');
  });

  it('genera nombres de archivo seguros', () => {
    expect(safeFileName('HL1 · Módulo F / pie')).toBe('HL1_Módulo_F_pie');
  });
});
