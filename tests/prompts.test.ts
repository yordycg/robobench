import { describe, expect, it } from 'vitest';
import {
  buildElectronicsPrompt,
  buildModelPrompt,
  buildPrinterPrompt,
  buildSystemPrompt,
} from '../src/lib/prompts';
import { COMPONENT_PRESETS } from '../src/lib/model';

describe('prompts del Prompt Kit', () => {
  it('modelo exige mm, Z arriba, STL separados y assembly.json', () => {
    const prompt = buildModelPrompt({ goal: 'una pinza de 2 dedos', format: 'build123d' });
    expect(prompt).toContain('una pinza de 2 dedos');
    expect(prompt).toContain('milímetros');
    expect(prompt).toContain('Z arriba');
    expect(prompt).toContain('assembly.json');
    expect(prompt).toContain('build123d');
    expect(prompt).toContain('"parts"');
    expect(prompt).toContain('"joints"');
    expect(prompt).toContain('pla');
  });

  it('electricidad lista los 7 componentes reales, sus pines y las reglas de potencia', () => {
    const prompt = buildElectronicsPrompt({ goal: 'dos servos MG90S' });
    expect(prompt).toContain('dos servos MG90S');
    for (const kind of Object.keys(COMPONENT_PRESETS)) {
      expect(prompt).toContain(kind);
    }
    expect(prompt).toContain('5v (5V, power)');
    expect(prompt).toContain('d9');
    expect(prompt).toContain('electronics.json');
    expect(prompt).toContain('fuente externa');
    expect(prompt).toMatch(/fusible/i);
  });

  it('sistema incluye los joints actuales y el esquema de keyframes', () => {
    const prompt = buildSystemPrompt({
      goal: 'saludo en 3 segundos',
      parts: [
        {
          id: 'p1',
          name: 'Brazo',
          stlBase64: 'x',
          color: [0, 0, 0],
          material: 'pla',
          density: 1.24,
          transform: { position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] },
          metrics: {
            triangles: 0,
            volumeMm3: 0,
            areaMm2: 0,
            bboxMin: [0, 0, 0],
            bboxMax: [0, 0, 0],
            comMm: [0, 0, 0],
            closed: null,
          },
          visible: true,
        },
      ],
      joints: [
        {
          id: 'j_brazo',
          name: 'Hombro',
          partId: 'p1',
          parentId: null,
          pivot: [0, 0, 0],
          axis: 'y',
          min: -30,
          max: 75,
          value: 0,
        },
      ],
    });
    expect(prompt).toContain('saludo en 3 segundos');
    expect(prompt).toContain('j_brazo');
    expect(prompt).toContain('Hombro');
    expect(prompt).toContain('-30° a 75°');
    expect(prompt).toContain('system.json');
    expect(prompt).toContain('"keyframes"');
    expect(prompt).toContain('Pieza');
    expect(prompt).toContain('Servo/componente');
  });

  it('impresoras pide un printer.json con cinemática y unidades', () => {
    const prompt = buildPrinterPrompt({ query: 'Prusa MK4S, 250x210x220 mm' });
    expect(prompt).toContain('Prusa MK4S, 250x210x220 mm');
    expect(prompt).toContain('printer.json');
    expect(prompt).toContain('cartesiana-bed-slinger');
    expect(prompt).toContain('corexy');
    expect(prompt).toContain('cantilever');
    expect(prompt).toContain('buildVolumeMm');
    expect(prompt).toContain('frameMm');
    expect(prompt).toContain('maxNozzleC');
    expect(prompt).toContain('maxBedC');
    expect(prompt).toContain('maxSpeedMmS');
  });
});
