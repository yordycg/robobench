import * as THREE from 'three';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';
import type { Part } from './model';
import { base64ToArrayBuffer } from './project2';
import type { PrinterProfile } from './printers';
import { parseGcode, type ParsedGcode } from './gcode';

export type SliceScope = 'all' | 'selected';

export interface SliceOptions {
  scope?: SliceScope;
  selectedPartId?: string | null;
  includeNonPrintable?: boolean;
}

export interface SliceResult {
  parsed: ParsedGcode;
  gcodeText: string;
  partCount: number;
  partNames: string[];
  skippedNonPrintable: string[];
}

/** Materials that cannot be extruded by an FDM printer. */
export const NON_PRINTABLE_MATERIALS = ['pvc', 'steel', 'aluminum'] as const;

export function isPrintableMaterial(material: string): boolean {
  return !(NON_PRINTABLE_MATERIALS as readonly string[]).includes(material.toLowerCase());
}

export type FilamentType = 'PLA' | 'PETG' | 'ABS' | 'PLA+FC';

export interface PrintSettings {
  filament: FilamentType;
  layerHeightMm: number;
  infillPct: number;
  speedMmS: number;
  nozzleTempC: number;
  bedTempC: number;
}

export const FILAMENT_PRESETS: Record<
  FilamentType,
  { nozzleTempC: number; bedTempC: number; label: string }
> = {
  PLA: { nozzleTempC: 200, bedTempC: 60, label: 'PLA (prototipado)' },
  PETG: { nozzleTempC: 235, bedTempC: 75, label: 'PETG (roce / carga)' },
  ABS: { nozzleTempC: 245, bedTempC: 100, label: 'ABS (alta resistencia)' },
  'PLA+FC': { nozzleTempC: 220, bedTempC: 65, label: 'PLA + Fibra Carbono' },
};

export const DEFAULT_PRINT_SETTINGS: PrintSettings = {
  filament: 'PLA',
  layerHeightMm: 0.2,
  infillPct: 25,
  speedMmS: 50,
  nozzleTempC: 200,
  bedTempC: 60,
};

interface Tri {
  ax: number; ay: number; az: number;
  bx: number; by: number; bz: number;
  cx: number; cy: number; cz: number;
  minZ: number;
  maxZ: number;
  piece: number;
}

function intersectEdge(
  x1: number, y1: number, z1: number,
  x2: number, y2: number, z2: number,
  zPlane: number,
): [number, number] | null {
  const dz = z2 - z1;
  if (Math.abs(dz) < 1e-7) return null;
  const t = (zPlane - z1) / dz;
  if (t < 0 || t > 1) return null;
  return [x1 + t * (x2 - x1), y1 + t * (y2 - y1)];
}

function intersectTrianglePlane(tri: Tri, zPlane: number): [number, number, number, number] | null {
  const pts: [number, number][] = [];
  const p1 = intersectEdge(tri.ax, tri.ay, tri.az, tri.bx, tri.by, tri.bz, zPlane);
  if (p1) pts.push(p1);
  const p2 = intersectEdge(tri.bx, tri.by, tri.bz, tri.cx, tri.cy, tri.cz, zPlane);
  if (p2) pts.push(p2);
  const p3 = intersectEdge(tri.cx, tri.cy, tri.cz, tri.ax, tri.ay, tri.az, zPlane);
  if (p3) pts.push(p3);

  if (pts.length < 2) return null;
  // Deduplicate if plane hits a vertex
  const a = pts[0];
  let b = pts[1];
  if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 1e-4 && pts.length === 3) {
    b = pts[2];
  }
  if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 1e-4) return null;
  return [a[0], a[1], b[0], b[1]];
}

export function sliceGeometriesToGcode(
  geometries: THREE.BufferGeometry[],
  printer: PrinterProfile,
  settings: PrintSettings,
  fileName = 'RoboBench_auto.gcode',
): { parsed: ParsedGcode; gcodeText: string } {
  const [bedX, bedY] = printer.buildVolume;
  // Cada geometría se apoya en Z=0 y se acomoda en filas separadas sobre la cama.
  const margin = 12;
  let cursorX = margin;
  let cursorY = margin;
  let rowHeight = 0;
  const placements: Array<{ dx: number; dy: number; dz: number }> = [];
  for (const geo of geometries) {
    geo.computeBoundingBox();
    const box = geo.boundingBox;
    if (!box || box.isEmpty()) {
      placements.push({ dx: 0, dy: 0, dz: 0 });
      continue;
    }
    const width = box.max.x - box.min.x;
    const depth = box.max.y - box.min.y;
    if (cursorX > margin && cursorX + width > bedX - margin) {
      cursorX = margin;
      cursorY += rowHeight + margin;
      rowHeight = 0;
    }
    placements.push({
      dx: cursorX - box.min.x,
      dy: cursorY - box.min.y,
      dz: -box.min.z,
    });
    cursorX += width + margin;
    rowHeight = Math.max(rowHeight, depth);
  }

  const tris: Tri[] = [];
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;

  geometries.forEach((geo, geoIndex) => {
    const pos = geo.getAttribute('position');
    if (!pos) return;
    const place = placements[geoIndex];
    const index = geo.index;
    const triCount = index ? Math.floor(index.count / 3) : Math.floor(pos.count / 3);
    const getIdx = (i: number) => (index ? index.getX(i) : i);

    for (let t = 0; t < triCount; t++) {
      const ia = getIdx(t * 3);
      const ib = getIdx(t * 3 + 1);
      const ic = getIdx(t * 3 + 2);
      const ax = pos.getX(ia) + place.dx, ay = pos.getY(ia) + place.dy, az = pos.getZ(ia) + place.dz;
      const bx = pos.getX(ib) + place.dx, by = pos.getY(ib) + place.dy, bz = pos.getZ(ib) + place.dz;
      const cx = pos.getX(ic) + place.dx, cy = pos.getY(ic) + place.dy, cz = pos.getZ(ic) + place.dz;

      const tMinZ = Math.min(az, bz, cz);
      const tMaxZ = Math.max(az, bz, cz);
      minX = Math.min(minX, ax, bx, cx);
      minY = Math.min(minY, ay, by, cy);
      minZ = Math.min(minZ, tMinZ);
      maxX = Math.max(maxX, ax, bx, cx);
      maxY = Math.max(maxY, ay, by, cy);
      maxZ = Math.max(maxZ, tMaxZ);

      tris.push({
        ax, ay, az, bx, by, bz, cx, cy, cz,
        minZ: tMinZ,
        maxZ: tMaxZ,
        piece: geoIndex,
      });
    }
  });

  if (tris.length === 0) {
    const empty = `;Generated with RoboBench Slicer\nG28\n`;
    return { parsed: parseGcode(empty, fileName), gcodeText: empty };
  }

  const offsetX = bedX / 2 - (minX + maxX) / 2;
  const offsetY = bedY / 2 - (minY + maxY) / 2;
  const offsetZ = -minZ;
  const totalHeight = maxZ - minZ;

  const layerH = Math.max(0.05, Math.min(0.6, settings.layerHeightMm || 0.2));
  const rawLayers = Math.max(1, Math.ceil(totalHeight / layerH));
  const stepZ = rawLayers > 240 ? totalHeight / 240 : layerH;
  const layerCount = Math.max(1, Math.min(240, rawLayers));

  const feedPrint = Math.round(Math.max(10, settings.speedMmS) * 60);
  const feedTravel = Math.min(9000, Math.round(feedPrint * 2));
  const ePerMm = (printer.nozzleMm * layerH) / (Math.PI * 0.875 * 0.875);

  const lines: string[] = [
    ';Generated with RoboBench Slicer (offline)',
    `M140 S${Math.round(settings.bedTempC)}`,
    `M104 S${Math.round(settings.nozzleTempC)}`,
    'G28',
    'G90',
    'M82',
  ];

  let e = 0;
  let lastX = -9999;
  let lastY = -9999;

  for (let l = 0; l < layerCount; l++) {
    const zLocal = Math.min(totalHeight, (l + 0.5) * stepZ);
    const zModel = minZ + zLocal;
    const zBed = Number((zLocal + offsetZ * 0 + stepZ * 0.5).toFixed(3));
    void zBed;
    const zOut = (l + 1) * stepZ;

    lines.push(`;LAYER:${l}`);
    lines.push(`G0 Z${zOut.toFixed(3)} F${feedTravel}`);

    const pieces = geometries.length;
    const pMinX = new Array<number>(pieces).fill(Infinity);
    const pMinY = new Array<number>(pieces).fill(Infinity);
    const pMaxX = new Array<number>(pieces).fill(-Infinity);
    const pMaxY = new Array<number>(pieces).fill(-Infinity);
    const segsByPiece: Array<Array<[number, number, number, number]>> = Array.from(
      { length: pieces },
      () => [],
    );

    for (let i = 0; i < tris.length; i++) {
      const tri = tris[i];
      if (zModel < tri.minZ || zModel > tri.maxZ) continue;
      const seg = intersectTrianglePlane(tri, zModel);
      if (!seg) continue;

      const x1 = seg[0] + offsetX;
      const y1 = seg[1] + offsetY;
      const x2 = seg[2] + offsetX;
      const y2 = seg[3] + offsetY;

      const piece = tri.piece;
      pMinX[piece] = Math.min(pMinX[piece], x1, x2);
      pMinY[piece] = Math.min(pMinY[piece], y1, y2);
      pMaxX[piece] = Math.max(pMaxX[piece], x1, x2);
      pMaxY[piece] = Math.max(pMaxY[piece], y1, y2);
      segsByPiece[piece].push([x1, y1, x2, y2]);

      if (Math.hypot(x1 - lastX, y1 - lastY) > 0.05) {
        lines.push(`G0 X${x1.toFixed(2)} Y${y1.toFixed(2)} F${feedTravel}`);
      }
      const len = Math.hypot(x2 - x1, y2 - y1);
      e += len * ePerMm;
      lines.push(`G1 X${x2.toFixed(2)} Y${y2.toFixed(2)} E${e.toFixed(4)} F${feedPrint}`);
      lastX = x2;
      lastY = y2;
    }

    // Relleno rectilíneo real por pieza: líneas de barrido recortadas contra
    // los contornos de la capa (regla par-impar), dentro de cada pieza.
    if (settings.infillPct > 0) {
      const spacing = Math.max(1.2, (printer.nozzleMm * 100) / Math.max(5, settings.infillPct));
      const horizontal = l % 2 === 0;
      const pad = printer.nozzleMm * 1.5;
      for (let piece = 0; piece < pieces; piece++) {
        const segs = segsByPiece[piece];
        if (segs.length === 0) continue;
        const minPX = pMinX[piece], minPY = pMinY[piece];
        const maxPX = pMaxX[piece], maxPY = pMaxY[piece];
        if (maxPX - minPX <= 2 || maxPY - minPY <= 2) continue;
        let dir = l % 4 === 0 ? 1 : -1;
        if (horizontal) {
          for (let y = minPY + pad; y <= maxPY - pad; y += spacing) {
            const xs: number[] = [];
            for (const [x1, y1, x2, y2] of segs) {
              if ((y1 <= y && y2 > y) || (y2 <= y && y1 > y)) {
                const t = (y - y1) / (y2 - y1);
                xs.push(x1 + t * (x2 - x1));
              }
            }
            if (xs.length < 2) continue;
            xs.sort((a, b) => a - b);
            for (let k = 0; k + 1 < xs.length; k += 2) {
              let sx = xs[k];
              let ex = xs[k + 1];
              if (ex - sx < 0.4) continue;
              if (dir < 0) [sx, ex] = [ex, sx];
              lines.push(`G0 X${sx.toFixed(2)} Y${y.toFixed(2)} F${feedTravel}`);
              e += Math.abs(ex - sx) * ePerMm * 0.7;
              lines.push(`G1 X${ex.toFixed(2)} Y${y.toFixed(2)} E${e.toFixed(4)} F${feedPrint}`);
              lastX = ex;
              lastY = y;
            }
            dir *= -1;
          }
        } else {
          for (let x = minPX + pad; x <= maxPX - pad; x += spacing) {
            const ys: number[] = [];
            for (const [x1, y1, x2, y2] of segs) {
              if ((x1 <= x && x2 > x) || (x2 <= x && x1 > x)) {
                const t = (x - x1) / (x2 - x1);
                ys.push(y1 + t * (y2 - y1));
              }
            }
            if (ys.length < 2) continue;
            ys.sort((a, b) => a - b);
            for (let k = 0; k + 1 < ys.length; k += 2) {
              let sy = ys[k];
              let ey = ys[k + 1];
              if (ey - sy < 0.4) continue;
              if (dir < 0) [sy, ey] = [ey, sy];
              lines.push(`G0 X${x.toFixed(2)} Y${sy.toFixed(2)} F${feedTravel}`);
              e += Math.abs(ey - sy) * ePerMm * 0.7;
              lines.push(`G1 X${x.toFixed(2)} Y${ey.toFixed(2)} E${e.toFixed(4)} F${feedPrint}`);
              lastX = x;
              lastY = ey;
            }
            dir *= -1;
          }
        }
      }
    }
  }

  lines.push('M104 S0', 'M140 S0', 'G28 X Y');
  const gcodeText = lines.join('\n');
  return {
    parsed: parseGcode(gcodeText, fileName),
    gcodeText,
  };
}

export function slicePartsToGcode(
  parts: Part[],
  printer: PrinterProfile,
  settings: PrintSettings,
  options: SliceOptions = {},
): SliceResult {
  const scope = options.scope ?? 'all';
  const includeNonPrintable = options.includeNonPrintable ?? false;
  const loader = new STLLoader();
  const geos: THREE.BufferGeometry[] = [];
  const mat = new THREE.Matrix4();
  const euler = new THREE.Euler();
  const quat = new THREE.Quaternion();
  const pos = new THREE.Vector3();
  const scl = new THREE.Vector3();
  const sliced: Part[] = [];
  const skippedNonPrintable: string[] = [];

  for (const part of parts) {
    if (scope === 'selected' && part.id !== options.selectedPartId) continue;
    if (!includeNonPrintable && !isPrintableMaterial(part.material)) {
      skippedNonPrintable.push(part.name);
      continue;
    }
    if (!part.visible) continue;
    const geo = loader.parse(base64ToArrayBuffer(part.stlBase64));
    pos.set(...part.transform.position);
    euler.set(
      THREE.MathUtils.degToRad(part.transform.rotation[0]),
      THREE.MathUtils.degToRad(part.transform.rotation[1]),
      THREE.MathUtils.degToRad(part.transform.rotation[2]),
    );
    quat.setFromEuler(euler);
    scl.set(...part.transform.scale);
    mat.compose(pos, quat, scl);
    geo.applyMatrix4(mat);
    geos.push(geo);
    sliced.push(part);
  }

  const label =
    sliced.length === 1 ? `${sliced[0].name}.gcode` : 'RoboBench_ensamble_auto.gcode';
  const result = sliceGeometriesToGcode(geos, printer, settings, label);
  for (const g of geos) g.dispose();
  return {
    ...result,
    partCount: sliced.length,
    partNames: sliced.map((p) => p.name),
    skippedNonPrintable,
  };
}
