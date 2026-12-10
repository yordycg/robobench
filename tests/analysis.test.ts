import { describe, expect, it } from 'vitest';
import { BoxGeometry } from 'three';
import {
  bboxSize,
  checkPower,
  computeMetrics,
  interpolatePose,
  jointOrder,
  massG,
  wouldCycle,
} from '../src/lib/analysis';
import {
  componentPreset,
  type Component,
  type Joint,
  type Keyframe,
  type Part,
} from '../src/lib/model';

function boxMetrics() {
  const geometry = new BoxGeometry(10, 10, 10);
  const metrics = computeMetrics(geometry);
  geometry.dispose();
  return metrics;
}

function part(density = 1.24): Part {
  return {
    id: 'p1',
    name: 'pieza',
    stlBase64: 'AA==',
    color: [200, 200, 200],
    material: 'pla',
    density,
    transform: { position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] },
    metrics: boxMetrics(),
    visible: true,
  };
}

function joint(id: string, partId: string, parentId: string | null = null): Joint {
  return {
    id,
    name: id,
    partId,
    parentId,
    pivot: [0, 0, 0],
    axis: 'y',
    min: -90,
    max: 90,
    value: 0,
  };
}

function component(kind: 'arduino_uno' | 'servo_mg996' | 'power_5v', id: string): Component {
  const preset = componentPreset(kind);
  return {
    id,
    name: preset.name,
    kind,
    color: preset.color,
    transform: { position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] },
    visible: true,
    pins: preset.pins,
    props: preset.props,
  };
}

describe('análisis de malla', () => {
  it('calcula volumen, área y bbox de un cubo de 10 mm', () => {
    const metrics = boxMetrics();
    expect(metrics.volumeMm3).toBeCloseTo(1000, 3);
    expect(metrics.areaMm2).toBeCloseTo(600, 3);
    expect(metrics.bboxMin.map((n) => Math.round(n))).toEqual([-5, -5, -5]);
    expect(metrics.bboxMax.map((n) => Math.round(n))).toEqual([5, 5, 5]);
    expect(metrics.closed).toBe(true);
    expect(metrics.triangles).toBe(12);
  });

  it('calcula masa a partir de la densidad', () => {
    expect(massG(part(1.24))).toBeCloseTo(1.24, 3);
  });

  it('calcula el tamaño del bbox', () => {
    expect(bboxSize(part())).toEqual([10, 10, 10]);
  });
});

describe('joints', () => {
  it('ordena padres antes que hijos', () => {
    const joints = [joint('j2', 'p2', 'p1'), joint('j1', 'p1')];
    expect(jointOrder(joints).map((j) => j.id)).toEqual(['j1', 'j2']);
  });

  it('detecta un ciclo', () => {
    const joints = [joint('j1', 'p1', 'p2'), joint('j2', 'p2', 'p1')];
    expect(() => jointOrder(joints)).toThrow(/Ciclo/);
    expect(wouldCycle('p1', 'p2', joints)).toBe(true);
    expect(wouldCycle('p3', 'p2', [joint('j1', 'p1'), joint('j2', 'p2', 'p1')])).toBe(false);
  });

  it('interpola keyframes y respeta los extremos', () => {
    const joints = [joint('j1', 'p1')];
    const frames: Keyframe[] = [
      { id: 'k1', time: 0, jointId: 'j1', value: 0 },
      { id: 'k2', time: 1, jointId: 'j1', value: 90 },
    ];
    expect(interpolatePose(joints, frames, 0.5).j1).toBeCloseTo(45, 3);
    expect(interpolatePose(joints, frames, 2).j1).toBe(90);
    expect(interpolatePose(joints, frames, -1).j1).toBe(0);
  });
});

describe('chequeo de potencia', () => {
  it('marca un servo alimentado desde el 5V del Arduino', () => {
    const arduino = component('arduino_uno', 'a');
    const servo = component('servo_mg996', 's');
    const checks = checkPower(
      [arduino, servo],
      [{ id: 'w1', a: 's:v+', b: 'a:5v', net: '5v' }],
    );
    expect(checks.some((c) => c.level === 'error' && /5V del Arduino/.test(c.message))).toBe(true);
  });

  it('acepta servo con fuente externa y masa común', () => {
    const arduino = component('arduino_uno', 'a');
    const servo = component('servo_mg996', 's');
    const power = component('power_5v', 'p');
    const checks = checkPower(
      [arduino, servo, power],
      [
        { id: 'w1', a: 's:v+', b: 'p:v+', net: '5v' },
        { id: 'w2', a: 's:gnd', b: 'p:v-', net: 'gnd' },
        { id: 'w3', a: 'a:gnd', b: 'p:v-', net: 'gnd' },
      ],
    );
    expect(checks.filter((c) => c.level === 'error')).toHaveLength(0);
  });
});
