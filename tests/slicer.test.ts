import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { BASE_PRINTERS } from '../src/lib/printers';
import { DEFAULT_PRINT_SETTINGS, sliceGeometriesToGcode } from '../src/lib/slicer';

describe('slicer', () => {
  it('slices a 20x20x10 mm box geometry into centered G-code layers', () => {
    const printer = BASE_PRINTERS.find((p) => p.id === 'anet-et4-pro')!;
    const box = new THREE.BoxGeometry(20, 20, 10);
    const { parsed, gcodeText } = sliceGeometriesToGcode([box], printer, {
      ...DEFAULT_PRINT_SETTINGS,
      layerHeightMm: 0.5,
      infillPct: 20,
    });
    box.dispose();

    expect(gcodeText).toContain(';Generated with RoboBench Slicer');
    expect(parsed.stats.layerCount).toBe(20);
    expect(parsed.stats.extrusionCount).toBeGreaterThan(20);
    expect(parsed.stats.nozzleTempC).toBe(200);
    expect(parsed.stats.bedTempC).toBe(60);
    // Centered on 220x220 bed -> ~100..120 in X and Y
    expect(parsed.stats.min[0]).toBeGreaterThan(95);
    expect(parsed.stats.max[0]).toBeLessThan(125);
  });
});
