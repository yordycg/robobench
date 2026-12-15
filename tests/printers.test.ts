import { describe, expect, it } from 'vitest';
import { BASE_PRINTERS, buildPrinterRig, checkBedFit, isValidPrinterProfile } from '../src/lib/printers';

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
