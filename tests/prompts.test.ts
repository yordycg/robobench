import { describe, expect, it } from 'vitest';
import {
  buildBundlePrompt,
  buildElectronicsPrompt,
  buildIterationPrompt,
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

  it('1ª iteración pide STL separados y un único bundle.json con las 3 secciones', () => {
    const prompt = buildBundlePrompt({ goal: 'pierna de 42 cm', format: 'build123d' });
    expect(prompt).toContain('pierna de 42 cm');
    expect(prompt).toContain('milímetros');
    expect(prompt).toContain('Z arriba');
    expect(prompt).toContain('.stl');
    expect(prompt).toContain('bundle.json');
    expect(prompt).toContain('"assembly"');
    expect(prompt).toContain('"electronics"');
    expect(prompt).toContain('"system"');
    expect(prompt).toContain('build123d');
    expect(prompt).toContain('servo_mg996');
    expect(prompt).toContain('"geometry"');
    expect(prompt).toContain('shapes');
    expect(prompt).toContain('torus');
    expect(prompt).toContain('"parts"');
  });

  it('la receta geométrica es opcional y el modo STL no la exige', () => {
    const recipe = buildBundlePrompt({ goal: 'pinza', geometry: 'recipe' });
    const stl = buildBundlePrompt({ goal: 'pinza', geometry: 'stl' });
    expect(recipe).toContain('Receta geométrica paramétrica');
    expect(recipe).toContain('tube');
    expect(stl).toContain('Geometría en STL');
    expect(stl).not.toContain('Receta geométrica paramétrica (preferida');
  });

  it('prompt de iteración empaqueta contexto, alimentación, colisiones y cama', () => {
    const prompt = buildIterationPrompt({
      project: {
        version: 2,
        name: 'Pierna',
        author: '',
        notes: '',
        parts: [
          {
            id: 'p1',
            name: 'Tibia',
            stlBase64: 'x',
            color: [0, 0, 0],
            material: 'pvc',
            density: 1.4,
            transform: { position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] },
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
          },
        ],
        joints: [
          {
            id: 'j1',
            name: 'Rodilla',
            partId: 'p1',
            parentId: null,
            pivot: [0, 0, 0],
            axis: 'x',
            min: 0,
            max: 105,
            value: 0,
          },
        ],
        components: [],
        wires: [],
        sequence: [{ id: 'k1', time: 0, jointId: 'j1', value: 0 }],
      },
      change: 'aleja la tibia del muslo',
      powerChecks: [{ level: 'error', message: 'Servo sin fuente externa' }],
      collisions: {
        durationS: 2,
        stepS: 0.1,
        sampleCount: 21,
        events: [
          {
            a: 'p1',
            b: 'p2',
            aName: 'Tibia',
            bName: 'Muslo',
            penetrationMm: 3.5,
            firstTime: 0.8,
            maxPenetrationMm: 7.2,
            jointAngles: { j1: 42 },
          },
        ],
      },
      bedIssues: [
        { name: 'Tibia', material: 'pvc', status: 'overflow', sizeMm: [300, 20, 20], overflowMm: [80, 0, 0] },
      ],
      printerName: 'Anet ET4 Pro',
    });
    expect(prompt).toContain('aleja la tibia del muslo');
    expect(prompt).toContain('id "p1"');
    expect(prompt).toContain('Rodilla');
    expect(prompt).toContain('Servo sin fuente externa');
    expect(prompt).toContain('Tibia');
    expect(prompt).toContain('t=0.80s');
    expect(prompt).toContain('j1=42°');
    expect(prompt).toContain('excede la cama');
    expect(prompt).toContain('Anet ET4 Pro');
    expect(prompt).toContain('bundle.json');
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
