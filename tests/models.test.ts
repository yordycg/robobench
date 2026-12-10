import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ModelsPayload } from '../src/lib/types';

const here = dirname(fileURLToPath(import.meta.url));
const publicDir = resolve(here, '../public');
const payload = JSON.parse(
  readFileSync(resolve(publicDir, 'models/models.json'), 'utf8'),
) as ModelsPayload;

describe('models.json', () => {
  it('trae los tres esqueletos', () => {
    expect(Object.keys(payload.models).sort()).toEqual(['P1', 'P2', 'P3']);
  });

  it('cada modelo tiene piezas, masa y ejes', () => {
    for (const model of Object.values(payload.models)) {
      expect(model.parts.length).toBeGreaterThanOrEqual(18);
      expect(model.mass_g).toBeGreaterThan(0);
      expect(model.tau_own_nm).toBeGreaterThan(0);
      expect(model.ankle).toEqual([75, 70]);
      expect(model.toe).toEqual([100, 20]);
    }
  });

  it('cada pieza apunta a un STL existente', () => {
    for (const model of Object.values(payload.models)) {
      for (const part of model.parts) {
        expect(existsSync(resolve(publicDir, part.file)), part.file).toBe(true);
      }
    }
  });

  it('P3 tiene rodamientos y dos servos', () => {
    const p3 = payload.models.P3;
    expect(p3.parts.some((p) => p.name.startsWith('bearing_688'))).toBe(true);
    expect(p3.servos).toBe(2);
  });

  it('P2 tiene enlace de resorte y P1 no', () => {
    expect(payload.models.P2.links.some((l) => l.kind === 'spring')).toBe(true);
    expect(payload.models.P1.links.some((l) => l.kind === 'spring')).toBe(false);
  });
});
