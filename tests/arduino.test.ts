import { describe, expect, it } from 'vitest';
import { buildServoBindings, generateArduinoIno } from '../src/lib/arduino';
import { createStarterProject } from '../src/lib/starter';
import type { Project } from '../src/lib/model';

describe('generador Arduino .ino', () => {
  it('vincula servos con su pin PWM, joint, límites y keyframes', () => {
    const project = createStarterProject();
    const { bindings, warnings } = buildServoBindings(project);
    expect(bindings).toHaveLength(1);
    expect(warnings).toEqual([]);
    expect(bindings[0].pin).toBe('d9');
    expect(bindings[0].pinNumber).toBe(9);
    expect(bindings[0].joint?.id).toBe('joint_brazo');
    expect(bindings[0].keyframes.map((k) => k.timeMs)).toEqual([0, 1000, 2000, 3000]);
    expect(bindings[0].keyframes.map((k) => k.angle)).toEqual([0, 55, -25, 0]);
  });

  it('genera un sketch con Servo.h, límites seguros y comentarios de seguridad', () => {
    const project = createStarterProject();
    const { code } = generateArduinoIno(project);
    expect(code).toContain('#include <Servo.h>');
    expect(code).toContain('const uint8_t PIN_SERVO1 = 9;');
    expect(code).toContain('const int MIN_SERVO1 = -35;');
    expect(code).toContain('const int MAX_SERVO1 = 70;');
    expect(code).toContain('{ 1000UL, 55 },');
    expect(code).toContain('servo_servo1.attach(PIN_SERVO1);');
    expect(code).toContain('constrain(');
    expect(code).toMatch(/NUNCA alimentes servos desde el pin 5V/i);
    expect(code).toContain('DURATION_MS = 3000UL');
  });

  it('ajusta keyframes fuera de rango y avisa cuando falta pin o joint', () => {
    const base = createStarterProject();
    const project: Project = {
      ...base,
      sequence: [
        { id: 'k1', time: 0, jointId: 'joint_brazo', value: 0 },
        { id: 'k2', time: 1, jointId: 'joint_brazo', value: 200 },
      ],
      wires: base.wires.filter((w) => !w.a.includes('servo1:sig') && !w.b.includes('servo1:sig')),
    };
    const { bindings, warnings } = buildServoBindings(project);
    expect(bindings[0].clamped).toBe(1);
    expect(bindings[0].keyframes[1].angle).toBe(70);
    expect(bindings[0].pin).toBeNull();
    expect(warnings.some((w) => /sin cable PWM/.test(w))).toBe(true);
    expect(warnings.some((w) => /fuera de rango/.test(w))).toBe(true);

    const { code } = generateArduinoIno(project);
    expect(code).toContain('const uint8_t PIN_SERVO1 = 0;');
  });

  it('genera sketch vacío sin servos', () => {
    const project: Project = { ...createStarterProject(), components: [], wires: [] };
    const { code, bindings, warnings } = generateArduinoIno(project);
    expect(bindings).toEqual([]);
    expect(warnings.some((w) => /no tiene servos/.test(w))).toBe(true);
    expect(code).toContain('void setup() {}');
  });
});
