import { jointOrder } from './analysis';
import type { Component, Joint, Project, Wire } from './model';

export interface ServoBinding {
  servo: Component;
  joint: Joint | null;
  pin: string | null;
  pinNumber: number | null;
  keyframes: Array<{ timeMs: number; angle: number }>;
  clamped: number;
}

export interface ArduinoGenerationResult {
  code: string;
  bindings: ServoBinding[];
  warnings: string[];
}

const SERVO_KINDS = new Set(['servo_mg996', 'servo_mg90']);
const GENERIC_WORDS = new Set([
  'servo',
  'joint',
  'motor',
  'mg996',
  'mg996r',
  'mg90',
  'mg90s',
  'uno',
  'arduino',
]);

const normalize = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

const tokens = (value: string) =>
  normalize(value)
    .split(/\s+/)
    .filter((t) => t.length >= 2 && !GENERIC_WORDS.has(t));

const identifier = (value: string) => {
  const clean = normalize(value).replace(/\s+/g, '_').replace(/[^a-z0-9_]/g, '');
  const base = clean || 'servo';
  return /^[0-9]/.test(base) ? `_${base}` : base;
};

function pwmPinForServo(
  servo: Component,
  arduino: Component | undefined,
  wires: Wire[],
): string | null {
  if (!arduino) return null;
  const sigRef = `${servo.id}:sig`;
  const pwmIds = new Set(
    arduino.pins.filter((p) => p.role === 'pwm').map((p) => p.id),
  );
  const arduinoRefs = new Map<string, string>(
    [...pwmIds].map((id) => [`${arduino.id}:${id}`, id]),
  );
  const direct: string[] = [];
  const nets = new Set<string>();
  for (const wire of wires) {
    if (wire.a === sigRef) {
      if (arduinoRefs.has(wire.b)) direct.push(arduinoRefs.get(wire.b)!);
      nets.add(wire.net);
    } else if (wire.b === sigRef) {
      if (arduinoRefs.has(wire.a)) direct.push(arduinoRefs.get(wire.a)!);
      nets.add(wire.net);
    }
  }
  if (direct.length) return direct[0];
  for (const wire of wires) {
    if (nets.has(wire.net)) {
      if (arduinoRefs.has(wire.a)) return arduinoRefs.get(wire.a)!;
      if (arduinoRefs.has(wire.b)) return arduinoRefs.get(wire.b)!;
    }
  }
  return null;
}

function pinNumber(pin: string | null): number | null {
  if (!pin) return null;
  const match = /^d(\d+)$/i.exec(pin);
  return match ? Number(match[1]) : null;
}

function scoreMatch(servo: Component, joint: Joint, parts: Project['parts']): number {
  const servoWords = new Set([...tokens(servo.id), ...tokens(servo.name)]);
  const part = parts.find((p) => p.id === joint.partId);
  const jointWords = new Set([
    ...tokens(joint.id),
    ...tokens(joint.name),
    ...tokens(joint.partId),
    ...(part ? tokens(part.name) : []),
  ]);
  let score = 0;
  for (const word of servoWords) {
    for (const jw of jointWords) {
      if (word === jw) score += 2;
      else if (word.length >= 3 && jw.length >= 3 && (word.includes(jw) || jw.includes(word))) {
        score += 1;
      }
    }
  }
  return score;
}

export function buildServoBindings(project: Project): {
  bindings: ServoBinding[];
  warnings: string[];
} {
  const servos = project.components.filter((c) => SERVO_KINDS.has(c.kind));
  const warnings: string[] = [];
  let orderedJoints: Joint[] = [];
  try {
    orderedJoints = jointOrder(project.joints);
  } catch {
    orderedJoints = [...project.joints];
    if (project.joints.length) warnings.push('Joints con ciclo: se usa el orden de la lista.');
  }
  const arduino = project.components.find((c) => c.kind === 'arduino_uno');
  const usedJoints = new Set<string>();
  const bindings: ServoBinding[] = [];

  for (const servo of servos) {
    const pin = pwmPinForServo(servo, arduino, project.wires);
    const number = pinNumber(pin);
    if (!pin || number === null) {
      warnings.push(`${servo.name}: sin cable PWM hacia el Arduino (D9/D10/D11).`);
    }

    let joint: Joint | null = null;
    let bestScore = 0;
    for (const candidate of orderedJoints) {
      if (usedJoints.has(candidate.id)) continue;
      const score = scoreMatch(servo, candidate, project.parts);
      if (score > bestScore) {
        bestScore = score;
        joint = candidate;
      }
    }
    if (!joint) {
      joint = orderedJoints.find((j) => !usedJoints.has(j.id)) ?? null;
    }
    if (joint) {
      usedJoints.add(joint.id);
    } else {
      warnings.push(`${servo.name}: no hay joint disponible para vincular límites.`);
    }

    const rawFrames = joint
      ? project.sequence
          .filter((k) => k.jointId === joint.id)
          .sort((a, b) => a.time - b.time)
      : [];
    let clamped = 0;
    const keyframes = rawFrames.map((frame) => {
      let angle = frame.value;
      if (joint) {
        const safe = Math.min(joint.max, Math.max(joint.min, angle));
        if (safe !== angle) clamped++;
        angle = safe;
      }
      return { timeMs: Math.round(Math.max(0, frame.time) * 1000), angle };
    });
    if (clamped > 0 && joint) {
      warnings.push(
        `${joint.name}: ${clamped} keyframe(s) fuera de rango se ajustaron a [${joint.min}°, ${joint.max}°].`,
      );
    }

    bindings.push({ servo, joint, pin, pinNumber: number, keyframes, clamped });
  }

  if (!arduino && servos.length) {
    warnings.push('No hay Arduino UNO en el proyecto: los servos no tendrán pin PWM asignado.');
  }
  if (!servos.length) {
    warnings.push('El proyecto no tiene servos (servo_mg996 / servo_mg90).');
  }
  return { bindings, warnings };
}

export function generateArduinoIno(project: Project): ArduinoGenerationResult {
  const { bindings, warnings } = buildServoBindings(project);
  const title = project.name || 'RoboBench';
  const durationMs = bindings.reduce(
    (max, b) => Math.max(max, ...b.keyframes.map((k) => k.timeMs), 0),
    0,
  );
  const cycleMs = durationMs + 500;
  const lines: string[] = [];

  lines.push('/*');
  lines.push(` * ${title} — sketch generado por RoboBench`);
  lines.push(' *');
  lines.push(' * SEGURIDAD ANTES DE CARGAR:');
  lines.push(' * - Prueba primero con las aspas/brazos desconectados o sin carga.');
  lines.push(' * - Los servos se alimentan de una fuente externa (V+ 6V) con fusible e interruptor.');
  lines.push(' * - NUNCA alimentes servos desde el pin 5V del Arduino.');
  lines.push(' * - Une el GND de la fuente, el Arduino y todos los servos (masa común).');
  lines.push(' * - Verifica que los límites MIN/MAX no choquen con topes mecánicos.');
  lines.push(' * - Ten un paro de emergencia accesible: corta la alimentación de la fuente.');
  lines.push(' */');
  lines.push('#include <Servo.h>');
  lines.push('');
  lines.push(`const unsigned long DURATION_MS = ${durationMs}UL;`);
  lines.push(`const unsigned long CYCLE_MS = ${cycleMs}UL; // secuencia + pausa`);
  lines.push('');
  lines.push('struct Keyframe {');
  lines.push('  unsigned long timeMs;');
  lines.push('  int angle;');
  lines.push('};');
  lines.push('');

  if (!bindings.length) {
    lines.push('// No se encontraron servos en el proyecto; sketch sin actuadores.');
    lines.push('void setup() {}');
    lines.push('');
    lines.push('void loop() {}');
    lines.push('');
    return { code: lines.join('\n'), bindings, warnings };
  }

  for (const binding of bindings) {
    const key = identifier(binding.servo.id);
    const pin = binding.pinNumber ?? 0;
    const min = binding.joint?.min ?? 0;
    const max = binding.joint?.max ?? 180;
    const initial = binding.joint?.value ?? 0;
    const frames = binding.keyframes.length
      ? binding.keyframes
      : [{ timeMs: 0, angle: initial }];
    lines.push(`// ${binding.servo.name}${binding.joint ? ` → ${binding.joint.name}` : ' (sin joint)'}`);
    lines.push(`const uint8_t PIN_${key.toUpperCase()} = ${pin};`);
    lines.push(`const int MIN_${key.toUpperCase()} = ${min};`);
    lines.push(`const int MAX_${key.toUpperCase()} = ${max};`);
    lines.push(`const Keyframe SEQ_${key.toUpperCase()}[] = {`);
    for (const frame of frames) {
      lines.push(`  { ${frame.timeMs}UL, ${frame.angle} },`);
    }
    lines.push('};');
    lines.push(`const uint8_t SEQ_COUNT_${key.toUpperCase()} = ${frames.length};`);
    lines.push(`Servo servo_${key};`);
    lines.push('');
  }

  lines.push('int angleAt(const Keyframe* frames, uint8_t count, unsigned long tMs, int fallback) {');
  lines.push('  if (count == 0) return fallback;');
  lines.push('  if (tMs <= frames[0].timeMs) return frames[0].angle;');
  lines.push('  for (uint8_t i = 1; i < count; i++) {');
  lines.push('    if (tMs <= frames[i].timeMs) {');
  lines.push('      const Keyframe &a = frames[i - 1];');
  lines.push('      const Keyframe &b = frames[i];');
  lines.push('      unsigned long span = b.timeMs - a.timeMs;');
  lines.push('      if (span == 0) return b.angle;');
  lines.push('      long delta = (long)(tMs - a.timeMs) * (long)(b.angle - a.angle);');
  lines.push('      return a.angle + (int)(delta / (long)span);');
  lines.push('    }');
  lines.push('  }');
  lines.push('  return frames[count - 1].angle;');
  lines.push('}');
  lines.push('');
  lines.push('void setup() {');
  lines.push('  Serial.begin(9600);');
  for (const binding of bindings) {
    const key = identifier(binding.servo.id);
    const upper = key.toUpperCase();
    const initial = binding.joint?.value ?? 0;
    lines.push(`  servo_${key}.attach(PIN_${upper});`);
    lines.push(
      `  servo_${key}.write(constrain(${initial}, MIN_${upper}, MAX_${upper}));`,
    );
  }
  lines.push('}');
  lines.push('');
  lines.push('void loop() {');
  lines.push('  unsigned long t = millis() % CYCLE_MS;');
  lines.push('  unsigned long seqT = t > DURATION_MS ? DURATION_MS : t;');
  for (const binding of bindings) {
    const key = identifier(binding.servo.id);
    const upper = key.toUpperCase();
    lines.push(
      `  servo_${key}.write(constrain(angleAt(SEQ_${upper}, SEQ_COUNT_${upper}, seqT, MIN_${upper}), MIN_${upper}, MAX_${upper}));`,
    );
  }
  lines.push('  delay(20); // ~50 Hz, compatible con servos PWM');
  lines.push('}');
  lines.push('');

  return { code: lines.join('\n'), bindings, warnings };
}

export function arduinoFileName(project: Project): string {
  const base = identifier(project.name || 'robobench').slice(0, 48);
  return `${base}.ino`;
}
