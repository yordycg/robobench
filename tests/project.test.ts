import { describe, expect, it } from 'vitest';
import {
  arrayBufferToBase64,
  base64ToArrayBuffer,
  createProject,
  parseProject,
  safeFileName,
  serializeProject,
} from '../src/lib/project';
import type { CustomPart, Project } from '../src/lib/types';

const part: CustomPart = {
  id: 'stl_abc',
  name: 'mi_pieza',
  kind: 'imported',
  stlBase64: 'AAECAwQ=',
  color: [244, 114, 182],
  mass_g: 12.5,
  group: 'toe',
  transform: {
    position: [75, 0, 55],
    rotation: [0, 15, 0],
    scale: [1, 1, 1],
  },
  visible: true,
};

describe('proyecto .hl1proj', () => {
  it('crea un proyecto válido', () => {
    const project = createProject('P1');
    expect(project.version).toBe(1);
    expect(project.model).toBe('P1');
    expect(project.pose).toEqual({ ankle: 0, toe: 0 });
    expect(project.parts).toEqual([]);
  });

  it('serializa y parsea sin perder datos', () => {
    const project: Project = {
      ...createProject('P3'),
      name: 'Prueba',
      author: 'Ana',
      pose: { ankle: 12, toe: 30 },
      explode: 0.4,
      cut: true,
      visibility: { pvc_top_t: false },
      parts: [part],
      notes: 'nota',
    };
    const parsed = parseProject(serializeProject(project));
    expect(parsed).toEqual(project);
  });

  it('rechaza versiones y poses inválidas', () => {
    expect(() => parseProject(JSON.stringify({ ...createProject('P1'), version: 2 }))).toThrow(
      /Versión/,
    );
    expect(() =>
      parseProject(JSON.stringify({ ...createProject('P1'), pose: { ankle: 'x', toe: 0 } })),
    ).toThrow(/Pose/);
  });

  it('rechaza una pieza importada sin STL', () => {
    const bad = { ...part, stlBase64: undefined };
    expect(() =>
      parseProject(JSON.stringify({ ...createProject('P1'), parts: [bad] })),
    ).toThrow(/STL/);
  });

  it('asigna el grupo fijo cuando falta', () => {
    const withoutGroup = { ...part, group: undefined };
    const parsed = parseProject(
      JSON.stringify({ ...createProject('P1'), parts: [withoutGroup] }),
    );
    expect(parsed.parts[0].group).toBe('fixed');
  });

  it('convierte base64 de ida y vuelta', () => {
    const buffer = new Uint8Array([0, 1, 2, 3, 4]).buffer;
    const base64 = arrayBufferToBase64(buffer);
    expect(new Uint8Array(base64ToArrayBuffer(base64))).toEqual(new Uint8Array([0, 1, 2, 3, 4]));
  });

  it('genera un nombre de archivo seguro', () => {
    expect(safeFileName('HL1 · Módulo F / pie')).toBe('HL1_Módulo_F_pie');
  });
});
