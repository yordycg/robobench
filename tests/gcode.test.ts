import { describe, expect, it } from 'vitest';
import { parseGcode } from '../src/lib/gcode';

describe('parseGcode', () => {
  it('parses Cura headers, temperatures, layers and bounding box', () => {
    const sample = [
      ';Generated with Cura_SteamEngine 5.14.1',
      ';TIME:4444',
      ';Filament used: 2.43207m',
      'M140 S60',
      'M104 S200',
      'G28',
      'G90',
      'M82',
      'G0 X100 Y100 Z0.3 F3000',
      'G1 X120 Y100 E1.2 F1200',
      'G1 X120 Y120 E2.4',
      'G0 Z0.5',
      'G1 X100 Y120 E3.6',
    ].join('\n');

    const parsed = parseGcode(sample, 'finger.gcode');
    expect(parsed.fileName).toBe('finger.gcode');
    expect(parsed.stats.generator).toBe('Cura_SteamEngine 5.14.1');
    expect(parsed.stats.estimatedSeconds).toBe(4444);
    expect(parsed.stats.filamentMm).toBeCloseTo(2432.07, 1);
    expect(parsed.stats.nozzleTempC).toBe(200);
    expect(parsed.stats.bedTempC).toBe(60);
    expect(parsed.stats.layerCount).toBe(2);
    expect(parsed.stats.extrusionCount).toBe(3);
    expect(parsed.stats.min).toEqual([100, 100, 0.3]);
    expect(parsed.stats.max).toEqual([120, 120, 0.5]);
  });

  it('handles relative extrusion (M83) and relative XYZ (G91)', () => {
    const sample = [
      'G90',
      'M83',
      'G0 X10 Y10 Z0.2',
      'G1 X20 Y10 E0.5 F1000',
      'G91',
      'G1 X0 Y10 E0.5',
    ].join('\n');

    const parsed = parseGcode(sample);
    expect(parsed.stats.layerCount).toBe(1);
    expect(parsed.stats.extrusionCount).toBe(2);
    expect(parsed.stats.filamentMm).toBeCloseTo(1.0, 5);
    expect(parsed.stats.max).toEqual([20, 20, 0.2]);
  });
});
