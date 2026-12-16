import { describe, expect, it } from 'vitest';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';
import { base64ToArrayBuffer } from '../src/lib/project2';
import { computeMetrics, checkPower } from '../src/lib/analysis';
import { createStarterProject, STARTER_JOINT_ID } from '../src/lib/starter';

describe('starter pack', () => {
  it('crea un proyecto guiado con piezas, joint, electrónica y secuencia', () => {
    const project = createStarterProject();
    expect(project.parts).toHaveLength(2);
    expect(project.joints).toHaveLength(1);
    expect(project.components).toHaveLength(5);
    expect(project.wires).toHaveLength(6);
    expect(project.sequence).toHaveLength(4);
    expect(project.joints[0].id).toBe(STARTER_JOINT_ID);
    expect(project.sequence.every((k) => k.jointId === STARTER_JOINT_ID)).toBe(true);
  });

  it('genera STL cerrados y pesos consistentes con sus métricas', () => {
    const loader = new STLLoader();
    const project = createStarterProject();
    for (const part of project.parts) {
      expect(part.stlBase64.length).toBeGreaterThan(0);
      expect(part.metrics.volumeMm3).toBeGreaterThan(0);
      expect(part.metrics.closed).toBe(true);
      const geometry = loader.parse(base64ToArrayBuffer(part.stlBase64));
      const parsed = computeMetrics(geometry);
      geometry.dispose();
      expect(parsed.closed).toBe(true);
      expect(parsed.triangles).toBe(12);
      expect(parsed.volumeMm3).toBeCloseTo(part.metrics.volumeMm3, 3);
    }
  });

  it('la electrónica del ejemplo no tiene errores ni advertencias de potencia', () => {
    const project = createStarterProject();
    expect(checkPower(project.components, project.wires)).toEqual([]);
  });

  it('mantiene los keyframes dentro del rango del joint', () => {
    const project = createStarterProject();
    const joint = project.joints[0];
    for (const frame of project.sequence) {
      expect(frame.time).toBeGreaterThanOrEqual(0);
      expect(frame.value).toBeGreaterThanOrEqual(joint.min);
      expect(frame.value).toBeLessThanOrEqual(joint.max);
    }
  });
});
