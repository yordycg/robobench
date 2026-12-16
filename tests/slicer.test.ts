import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import type { Part, Vec3 } from '../src/lib/model';
import { BASE_PRINTERS } from '../src/lib/printers';
import {
  DEFAULT_PRINT_SETTINGS,
  isPrintableMaterial,
  sliceGeometriesToGcode,
  slicePartsToGcode,
} from '../src/lib/slicer';

function boxStlBase64(sizeX: number, sizeY: number, sizeZ: number): string {
  const geo = new THREE.BoxGeometry(sizeX, sizeY, sizeZ);
  const pos = geo.getAttribute('position');
  const index = geo.index;
  const triCount = index ? Math.floor(index.count / 3) : Math.floor(pos.count / 3);
  const buf = new ArrayBuffer(84 + triCount * 50);
  const view = new DataView(buf);
  view.setUint32(80, triCount, true);
  for (let t = 0; t < triCount; t++) {
    const off = 84 + t * 50;
    for (let v = 0; v < 3; v++) {
      const idx = index ? index.getX(t * 3 + v) : t * 3 + v;
      const o = off + 12 + v * 12;
      view.setFloat32(o, pos.getX(idx), true);
      view.setFloat32(o + 4, pos.getY(idx), true);
      view.setFloat32(o + 8, pos.getZ(idx), true);
    }
  }
  geo.dispose();
  const bytes = new Uint8Array(buf);
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary);
}

function makePart(
  id: string,
  material: string,
  size: Vec3,
  position: Vec3 = [0, 0, 0],
): Part {
  return {
    id,
    name: id,
    stlBase64: boxStlBase64(size[0], size[1], size[2]),
    color: [200, 200, 200],
    material,
    density: 1.24,
    transform: { position, rotation: [0, 0, 0], scale: [1, 1, 1] },
    metrics: {
      triangles: 12,
      volumeMm3: size[0] * size[1] * size[2],
      areaMm2: 0,
      bboxMin: [-size[0] / 2, -size[1] / 2, -size[2] / 2],
      bboxMax: [size[0] / 2, size[1] / 2, size[2] / 2],
      comMm: [0, 0, 0],
      closed: true,
    },
    visible: true,
  };
}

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

  it('classifies printable vs non-printable materials', () => {
    expect(isPrintableMaterial('pla')).toBe(true);
    expect(isPrintableMaterial('petg')).toBe(true);
    expect(isPrintableMaterial('tpu')).toBe(true);
    expect(isPrintableMaterial('pvc')).toBe(false);
    expect(isPrintableMaterial('steel')).toBe(false);
    expect(isPrintableMaterial('aluminum')).toBe(false);
  });

  it('omits pvc, steel and aluminum by default when slicing all parts', () => {
    const printer = BASE_PRINTERS.find((p) => p.id === 'anet-et4-pro')!;
    const parts = [
      makePart('shell', 'PLA', [20, 20, 10]),
      makePart('tube', 'pvc', [30, 30, 10]),
      makePart('shaft', 'steel', [10, 10, 30]),
      makePart('bracket', 'aluminum', [15, 15, 5]),
    ];
    const res = slicePartsToGcode(parts, printer, {
      ...DEFAULT_PRINT_SETTINGS,
      layerHeightMm: 0.5,
    });

    expect(res.partCount).toBe(1);
    expect(res.partNames).toEqual(['shell']);
    expect(res.skippedNonPrintable).toEqual(['tube', 'shaft', 'bracket']);
    expect(res.parsed.fileName).toBe('shell.gcode');
  });

  it('includes non-printable parts when explicitly requested', () => {
    const printer = BASE_PRINTERS.find((p) => p.id === 'anet-et4-pro')!;
    const parts = [
      makePart('shell', 'PLA', [20, 20, 10]),
      makePart('tube', 'pvc', [30, 30, 10]),
    ];
    const res = slicePartsToGcode(
      parts,
      printer,
      { ...DEFAULT_PRINT_SETTINGS, layerHeightMm: 0.5 },
      { includeNonPrintable: true },
    );

    expect(res.partCount).toBe(2);
    expect(res.partNames).toEqual(['shell', 'tube']);
    expect(res.skippedNonPrintable).toEqual([]);
  });

  it('slices only the selected part, centered in X/Y and resting on Z=0', () => {
    const printer = BASE_PRINTERS.find((p) => p.id === 'anet-et4-pro')!;
    const parts = [
      makePart('foot', 'PLA', [20, 20, 10], [120, -40, 60]),
      makePart('thigh', 'PLA', [80, 60, 20]),
    ];
    const res = slicePartsToGcode(
      parts,
      printer,
      { ...DEFAULT_PRINT_SETTINGS, layerHeightMm: 0.5, infillPct: 0 },
      { scope: 'selected', selectedPartId: 'foot' },
    );

    expect(res.partCount).toBe(1);
    expect(res.partNames).toEqual(['foot']);
    expect(res.parsed.fileName).toBe('foot.gcode');

    const { min, max } = res.parsed.stats;
    // Centered on the 220x220 bed
    expect((min[0] + max[0]) / 2).toBeGreaterThan(105);
    expect((min[0] + max[0]) / 2).toBeLessThan(115);
    expect((min[1] + max[1]) / 2).toBeGreaterThan(105);
    expect((min[1] + max[1]) / 2).toBeLessThan(115);
    expect(min[0]).toBeGreaterThan(95);
    expect(max[0]).toBeLessThan(125);
    // Bottom sits on Z=0 and the 10 mm height is preserved
    expect(min[2]).toBeGreaterThanOrEqual(0);
    expect(min[2]).toBeLessThan(1);
    expect(max[2]).toBeGreaterThan(9);
    expect(max[2]).toBeLessThan(11);
  });

  it('no extruye relleno entre piezas distintas al laminar varias', () => {
    const printer = BASE_PRINTERS.find((p) => p.id === 'anet-et4-pro')!;
    const parts = [
      makePart('a', 'PLA', [20, 20, 10], [-60, 0, 0]),
      makePart('b', 'PLA', [20, 20, 10], [60, 0, 0]),
    ];
    const res = slicePartsToGcode(parts, printer, {
      ...DEFAULT_PRINT_SETTINGS,
      layerHeightMm: 0.5,
      infillPct: 25,
    });
    expect(res.partCount).toBe(2);
    let maxExtrudeLength = 0;
    for (const seg of res.parsed.segments) {
      if (!seg.extrude) continue;
      maxExtrudeLength = Math.max(
        maxExtrudeLength,
        Math.hypot(seg.x2 - seg.x1, seg.y2 - seg.y1),
      );
    }
    // Un cubo de 20 mm nunca necesita una extrusión recta más larga que su diagonal.
    expect(maxExtrudeLength).toBeLessThan(31);
  });

  it('omits a selected non-printable part unless forced', () => {
    const printer = BASE_PRINTERS.find((p) => p.id === 'anet-et4-pro')!;
    const parts = [makePart('tube', 'pvc', [20, 20, 10])];
    const settings = { ...DEFAULT_PRINT_SETTINGS, layerHeightMm: 0.5 };

    const res = slicePartsToGcode(parts, printer, settings, {
      scope: 'selected',
      selectedPartId: 'tube',
    });
    expect(res.partCount).toBe(0);
    expect(res.partNames).toEqual([]);
    expect(res.skippedNonPrintable).toEqual(['tube']);

    const forced = slicePartsToGcode(parts, printer, settings, {
      scope: 'selected',
      selectedPartId: 'tube',
      includeNonPrintable: true,
    });
    expect(forced.partCount).toBe(1);
    expect(forced.partNames).toEqual(['tube']);
  });
});
