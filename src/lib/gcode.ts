import type { Vec3 } from './model';

export interface GcodeSegment {
  x1: number;
  y1: number;
  z1: number;
  x2: number;
  y2: number;
  z2: number;
  extrude: boolean;
  layer: number;
  feedRate: number;
}

export interface GcodeLayer {
  index: number;
  z: number;
  segmentStart: number;
  segmentEnd: number;
}

export interface GcodeStats {
  lineCount: number;
  layerCount: number;
  segmentCount: number;
  extrusionCount: number;
  filamentMm: number;
  estimatedSeconds: number;
  nozzleTempC: number | null;
  bedTempC: number | null;
  min: Vec3;
  max: Vec3;
  generator: string;
}

export interface ParsedGcode {
  fileName: string;
  segments: GcodeSegment[];
  layers: GcodeLayer[];
  stats: GcodeStats;
  sampleLines: string[];
}

function parseParam(tokens: string[], prefix: string): number | null {
  for (let i = 1; i < tokens.length; i++) {
    const tok = tokens[i];
    if (tok.startsWith(prefix) && tok.length > 1) {
      const val = Number(tok.slice(1));
      if (Number.isFinite(val)) return val;
    }
  }
  return null;
}

export function parseGcode(text: string, fileName = 'modelo.gcode'): ParsedGcode {
  const lines = text.split(/\r?\n/);
  const segments: GcodeSegment[] = [];
  const layers: GcodeLayer[] = [];
  const sampleLines: string[] = [];

  let x = 0;
  let y = 0;
  let z = 0;
  let e = 0;
  let feedRate = 1800;
  let absXYZ = true;
  let absE = true;

  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  let extrusionCount = 0;
  let filamentAccumMm = 0;
  let timeAccumSec = 0;
  let headerTimeSec: number | null = null;
  let headerFilamentMm: number | null = null;
  let nozzleTempC: number | null = null;
  let bedTempC: number | null = null;
  let generator = '';

  let currentLayer = -1;
  let currentLayerZ = -1;

  const openLayer = (layerZ: number, segIdx: number) => {
    if (layers.length > 0) {
      layers[layers.length - 1].segmentEnd = segIdx;
    }
    currentLayer = layers.length;
    currentLayerZ = layerZ;
    layers.push({
      index: currentLayer,
      z: layerZ,
      segmentStart: segIdx,
      segmentEnd: segIdx,
    });
  };

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i].trim();
    if (!raw) continue;

    if (sampleLines.length < 40 && !raw.startsWith(';')) {
      sampleLines.push(raw);
    }

    if (raw.startsWith(';')) {
      if (raw.startsWith(';TIME:')) {
        const s = Number(raw.slice(6).trim());
        if (Number.isFinite(s) && s > 0) headerTimeSec = s;
      } else if (raw.startsWith(';Filament used:')) {
        const m = raw.slice(15).trim().match(/^([\d.]+)\s*([mM]{1,2})?/);
        if (m) {
          const val = Number(m[1]);
          if (Number.isFinite(val)) {
            headerFilamentMm = m[2]?.toLowerCase() === 'mm' ? val : val * 1000;
          }
        }
      } else if (raw.startsWith(';Generated with ')) {
        generator = raw.slice(16).trim();
      }
      continue;
    }

    const commentIdx = raw.indexOf(';');
    const clean = (commentIdx >= 0 ? raw.slice(0, commentIdx) : raw).trim();
    if (!clean) continue;

    const tokens = clean.split(/\s+/);
    const cmd = tokens[0].toUpperCase();

    if (cmd === 'G90') {
      absXYZ = true;
    } else if (cmd === 'G91') {
      absXYZ = false;
    } else if (cmd === 'M82') {
      absE = true;
    } else if (cmd === 'M83') {
      absE = false;
    } else if (cmd === 'G92') {
      const rx = parseParam(tokens, 'X');
      const ry = parseParam(tokens, 'Y');
      const rz = parseParam(tokens, 'Z');
      const re = parseParam(tokens, 'E');
      if (rx !== null) x = rx;
      if (ry !== null) y = ry;
      if (rz !== null) z = rz;
      if (re !== null) e = re;
    } else if (cmd === 'G28') {
      const hasAxis = tokens.some((t) => /^[XYZ]/i.test(t));
      if (!hasAxis || tokens.some((t) => /^X/i.test(t))) x = 0;
      if (!hasAxis || tokens.some((t) => /^Y/i.test(t))) y = 0;
      if (!hasAxis || tokens.some((t) => /^Z/i.test(t))) z = 0;
    } else if (cmd === 'M104' || cmd === 'M109') {
      const s = parseParam(tokens, 'S');
      if (s !== null && s > 0) nozzleTempC = s;
    } else if (cmd === 'M140' || cmd === 'M190') {
      const s = parseParam(tokens, 'S');
      if (s !== null && s > 0) bedTempC = s;
    } else if (cmd === 'G0' || cmd === 'G1') {
      const px = parseParam(tokens, 'X');
      const py = parseParam(tokens, 'Y');
      const pz = parseParam(tokens, 'Z');
      const pe = parseParam(tokens, 'E');
      const pf = parseParam(tokens, 'F');

      if (pf !== null && pf > 0) feedRate = pf;

      const nx = px === null ? x : absXYZ ? px : x + px;
      const ny = py === null ? y : absXYZ ? py : y + py;
      const nz = pz === null ? z : absXYZ ? pz : z + pz;
      const de = pe === null ? 0 : absE ? pe - e : pe;
      if (pe !== null) e = absE ? pe : e + pe;

      const dx = nx - x;
      const dy = ny - y;
      const dz = nz - z;
      const dist = Math.hypot(dx, dy, dz);
      const extrude = de > 1e-6 && dist > 1e-5;

      if (dist > 1e-5) {
        if (extrude) {
          if (currentLayer === -1 || Math.abs(nz - currentLayerZ) > 1e-3) {
            openLayer(nz, segments.length);
          }
          extrusionCount++;
          filamentAccumMm += de;
          minX = Math.min(minX, x, nx);
          minY = Math.min(minY, y, ny);
          minZ = Math.min(minZ, z, nz);
          maxX = Math.max(maxX, x, nx);
          maxY = Math.max(maxY, y, ny);
          maxZ = Math.max(maxZ, z, nz);
        }

        timeAccumSec += dist / Math.max(1, feedRate / 60);
        segments.push({
          x1: x,
          y1: y,
          z1: z,
          x2: nx,
          y2: ny,
          z2: nz,
          extrude,
          layer: Math.max(0, currentLayer),
          feedRate,
        });
      }

      x = nx;
      y = ny;
      z = nz;
    }
  }

  if (layers.length > 0) {
    layers[layers.length - 1].segmentEnd = segments.length;
  }

  const hasExtrusion = extrusionCount > 0;

  return {
    fileName,
    segments,
    layers,
    sampleLines,
    stats: {
      lineCount: lines.length,
      layerCount: layers.length,
      segmentCount: segments.length,
      extrusionCount,
      filamentMm: headerFilamentMm ?? filamentAccumMm,
      estimatedSeconds: headerTimeSec ?? timeAccumSec,
      nozzleTempC,
      bedTempC,
      min: hasExtrusion ? [minX, minY, minZ] : [0, 0, 0],
      max: hasExtrusion ? [maxX, maxY, maxZ] : [0, 0, 0],
      generator,
    },
  };
}
