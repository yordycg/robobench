import { describe, expect, it } from 'vitest';
import {
  BASE_PRINTERS,
  buildPrinterRig,
  checkBedFit,
  isValidPrinterProfile,
  parsePrinterJson,
} from '../src/lib/printers';

describe('printers', () => {
  it('validates built-in printer catalog', () => {
    expect(BASE_PRINTERS.length).toBeGreaterThanOrEqual(4);
    for (const printer of BASE_PRINTERS) {
      expect(isValidPrinterProfile(printer)).toBe(true);
    }
    const anet = BASE_PRINTERS.find((p) => p.id === 'anet-et4-pro');
    expect(anet?.buildVolume).toEqual([220, 220, 250]);
  });

  it('checks bed fit and 90-degree rotation hint', () => {
    const bambu = BASE_PRINTERS.find((p) => p.id === 'bambu-a1-mini')!;
    expect(checkBedFit([120, 100, 80], bambu).fits).toBe(true);

    const tall = checkBedFit([100, 100, 210], bambu);
    expect(tall.fits).toBe(false);
    expect(tall.overflowMm).toEqual([0, 0, 30]);

    const anet = BASE_PRINTERS.find((p) => p.id === 'anet-et4-pro')!;
    const wide = checkBedFit([240, 100, 50], anet);
    expect(wide.fits).toBe(false);
    expect(wide.fitsRotated90).toBe(false);
  });

  it('parsea printer.json y normaliza la cinemática', () => {
    const profile = parsePrinterJson(
      JSON.stringify({
        name: 'Prusa MK4S',
        kinematics: 'cartesian-bed-slinger',
        buildVolumeMm: [250, 210, 220],
        frameMm: [500, 430, 470],
        nozzleMm: 0.4,
        maxNozzleC: 300,
        maxBedC: 120,
        maxSpeedMmS: 300,
        notes: 'datos de ficha',
      }),
    );
    expect(profile.id).toBe('prusa-mk4s');
    expect(profile.kinematics).toBe('cartesiana-bed-slinger');
    expect(profile.buildVolume).toEqual([250, 210, 220]);
    expect(profile.frameMm).toEqual([500, 430, 470]);
    expect(profile.nozzleMm).toBe(0.4);
    expect(profile.maxNozzleC).toBe(300);
    expect(profile.maxBedC).toBe(120);
    expect(profile.maxSpeedMmS).toBe(300);
    expect(profile.custom).toBe(true);
    expect(isValidPrinterProfile(profile)).toBe(true);

    const minimal = parsePrinterJson(
      JSON.stringify({
        name: 'Core XY Ñandú',
        kinematics: 'corexy',
        buildVolumeMm: [300, 300, 300],
      }),
    );
    expect(minimal.id).toBe('core-xy-nandu');
    expect(minimal.frameMm).toEqual([480, 420, 500]);
    expect(minimal.nozzleMm).toBe(0.4);
    expect(minimal.notes).toBeUndefined();
  });

  it('rechaza printer.json inválido', () => {
    expect(() => parsePrinterJson('{no json')).toThrow(/JSON válido/);
    expect(() =>
      parsePrinterJson(JSON.stringify({ name: 'X', kinematics: 'delta', buildVolumeMm: [1, 2, 3] })),
    ).toThrow(/kinematics inválida/);
    expect(() =>
      parsePrinterJson(
        JSON.stringify({ name: 'X', kinematics: 'corexy', buildVolumeMm: [250, 0, 250] }),
      ),
    ).toThrow(/buildVolumeMm/);
    expect(() =>
      parsePrinterJson(
        JSON.stringify({
          name: 'X',
          kinematics: 'corexy',
          buildVolumeMm: [250, 250, 250],
          frameMm: [200, 400, 400],
        }),
      ),
    ).toThrow(/frameMm/);
    expect(() =>
      parsePrinterJson(
        JSON.stringify({
          name: 'X',
          kinematics: 'cantilever',
          buildVolumeMm: [180, 180, 180],
          nozzleMm: 9,
        }),
      ),
    ).toThrow(/nozzleMm/);
  });

  it('builds 3D rig and updates kinematics without throwing', () => {
    for (const printer of BASE_PRINTERS) {
      const rig = buildPrinterRig(printer);
      expect(rig.root.children.length).toBeGreaterThan(0);
      rig.updateKinematics(50, 80, 12);
      if (printer.kinematics === 'corexy') {
        expect(rig.bedGroup.position.y).toBe(0);
        expect(rig.gantryZGroup.position.z).toBe(12);
      } else {
        expect(rig.bedGroup.position.y).toBe(-(80 - printer.buildVolume[1] / 2));
        expect(rig.gantryZGroup.position.z).toBe(12);
      }
    }
  });
});
