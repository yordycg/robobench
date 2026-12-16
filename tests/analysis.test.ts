import { describe, expect, it } from 'vitest';
import { BoxGeometry } from 'three';
import {
  analyzeCollisionSweep,
  bboxSize,
  checkCollisions,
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

function solidPart(
  id: string,
  size: [number, number, number],
  position: [number, number, number] = [0, 0, 0],
): Part {
  const geometry = new BoxGeometry(size[0], size[1], size[2]);
  const metrics = computeMetrics(geometry);
  geometry.dispose();
  return {
    id,
    name: id,
    stlBase64: 'AA==',
    color: [200, 200, 200],
    material: 'pla',
    density: 1.24,
    transform: { position, rotation: [0, 0, 0], scale: [1, 1, 1] },
    metrics,
    visible: true,
  };
}

describe('colisiones cinemáticas', () => {
  it('detecta solape entre cajas y respeta el margen', () => {
    const a = solidPart('a', [10, 10, 10], [0, 0, 0]);
    const b = solidPart('b', [10, 10, 10], [8, 0, 0]);
    const hits = checkCollisions([a, b], []);
    expect(hits).toHaveLength(1);
    expect(hits[0]).toMatchObject({ a: 'a', b: 'b' });
    expect(hits[0].penetrationMm).toBeCloseTo(2, 3);

    expect(checkCollisions([a, b], [], {}, { marginMm: 2 })).toHaveLength(0);
    expect(checkCollisions([a, b], [], {}, { marginMm: 1 })[0]?.penetrationMm).toBeCloseTo(1, 3);

    const far = solidPart('c', [10, 10, 10], [30, 0, 0]);
    expect(checkCollisions([a, far], [])).toHaveLength(0);
  });

  it('ignora pares padre-hijo directos salvo que se desactive', () => {
    const base = solidPart('base', [10, 10, 10], [0, 0, 0]);
    const arm = solidPart('arm', [10, 10, 10], [0, 0, 0]);
    const joints: Joint[] = [joint('j_arm', 'arm', 'base')];
    expect(checkCollisions([base, arm], joints)).toHaveLength(0);
    expect(checkCollisions([base, arm], joints, {}, { ignoreParentChild: false })).toHaveLength(1);
  });

  it('ignora choques internos del grupo rígido y con el padre directo', () => {
    const base = solidPart('base', [20, 20, 20], [0, 0, 0]);
    const tube = solidPart('tube', [10, 10, 60], [0, 0, 20]);
    const bracket = solidPart('bracket', [30, 30, 12], [0, 0, 20]);
    const far = solidPart('far', [10, 10, 10], [60, 0, 0]);
    const groupJoint: Joint = {
      ...joint('j_group', 'tube', 'base'),
      partIds: ['tube', 'bracket'],
    };
    // La prueba de choque usa un padre estático directo; más abajo se amplía al grupo padre.
    expect(checkCollisions([base, tube, bracket, far], [groupJoint])).toHaveLength(0);
    // El bracket es parte del mismo grupo rígido; no choca consigo mismo ni con el tubo.
    const hits = checkCollisions([tube, bracket], [groupJoint], {}, { ignoreParentChild: false });
    expect(hits).toHaveLength(0);
    // También se ignora el choque contra cualquier pieza del grupo padre.
    const parentBracket = solidPart('parent_bracket', [30, 30, 12], [0, 0, 20]);
    const parentBase = solidPart('parent_base', [20, 20, 20], [-20, 0, 0]);
    const parentJoint: Joint = {
      ...joint('j_parent', 'parent_base', null),
      partIds: ['parent_base', 'parent_bracket'],
    };
    const linkedJoint: Joint = { ...groupJoint, parentId: 'parent_base' };
    expect(
      checkCollisions([parentBase, parentBracket, tube, bracket, far], [parentJoint, linkedJoint]),
    ).toHaveLength(0);
  });

  it('barre la secuencia y reporta tiempo, ángulos y penetración máxima', () => {
    const arm = solidPart('arm', [4, 4, 4], [10, 0, 0]);
    const obstacle = solidPart('obstacle', [4, 4, 4], [0, 10, 0]);
    const rotJoint: Joint = {
      id: 'j_arm',
      name: 'Brazo',
      partId: 'arm',
      parentId: null,
      pivot: [0, 0, 0],
      axis: 'z',
      min: -180,
      max: 180,
      value: 0,
    };
    const sequence: Keyframe[] = [
      { id: 'k1', time: 0, jointId: 'j_arm', value: 0 },
      { id: 'k2', time: 1, jointId: 'j_arm', value: 90 },
    ];
    const result = analyzeCollisionSweep([arm, obstacle], [rotJoint], sequence, { stepS: 0.05 });
    expect(result.events).toHaveLength(1);
    const ev = result.events[0];
    expect(ev.a).toBe('arm');
    expect(ev.b).toBe('obstacle');
    expect(ev.firstTime).toBeGreaterThan(0);
    expect(ev.firstTime).toBeLessThan(1);
    expect(ev.maxPenetrationMm).toBeGreaterThan(3.5);
    expect(ev.jointAngles.j_arm).toBeGreaterThan(0);
    expect(ev.jointAngles.j_arm).toBeLessThanOrEqual(90);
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
