import * as THREE from 'three';
import type { Vec3 } from './model';

export type PrinterKinematics = 'cartesiana-bed-slinger' | 'corexy' | 'cantilever';

export interface PrinterProfile {
  id: string;
  name: string;
  kinematics: PrinterKinematics;
  buildVolume: [number, number, number];
  frameMm: [number, number, number];
  nozzleMm: number;
  maxNozzleC: number;
  maxBedC: number;
  maxSpeedMmS: number;
  notes?: string;
  custom?: boolean;
}

export interface BedFitResult {
  fits: boolean;
  fitsRotated90: boolean;
  overflowMm: Vec3;
}

export interface PrinterRig {
  root: THREE.Group;
  bedGroup: THREE.Group;
  gantryZGroup: THREE.Group;
  headGroup: THREE.Group;
  buildVolumeBox: THREE.LineSegments;
  updateKinematics: (xMm: number, yMm: number, zMm: number) => void;
}

export const BASE_PRINTERS: PrinterProfile[] = [
  {
    id: 'anet-et4-pro',
    name: 'Anet ET4 Pro',
    kinematics: 'cartesiana-bed-slinger',
    buildVolume: [220, 220, 250],
    frameMm: [440, 340, 480],
    nozzleMm: 0.4,
    maxNozzleC: 250,
    maxBedC: 100,
    maxSpeedMmS: 150,
    notes: 'Cotas base de clase W3C2 (220×220×250 mm, vidrio templado, boquilla 0,4 mm).',
  },
  {
    id: 'ender-3',
    name: 'Creality Ender 3',
    kinematics: 'cartesiana-bed-slinger',
    buildVolume: [220, 220, 250],
    frameMm: [440, 410, 465],
    nozzleMm: 0.4,
    maxNozzleC: 260,
    maxBedC: 110,
    maxSpeedMmS: 180,
    notes: 'Cartesiana estándar con cama móvil en Y.',
  },
  {
    id: 'bambu-a1-mini',
    name: 'Bambu Lab A1 Mini',
    kinematics: 'cantilever',
    buildVolume: [180, 180, 180],
    frameMm: [347, 315, 365],
    nozzleMm: 0.4,
    maxNozzleC: 300,
    maxBedC: 80,
    maxSpeedMmS: 500,
    notes: 'Brazo cantilever en X/Z con cama móvil en Y.',
  },
  {
    id: 'corexy-250',
    name: 'CoreXY 250',
    kinematics: 'corexy',
    buildVolume: [250, 250, 250],
    frameMm: [410, 410, 460],
    nozzleMm: 0.4,
    maxNozzleC: 280,
    maxBedC: 110,
    maxSpeedMmS: 300,
    notes: 'Marco cúbico cerrado con cabezal XY superior.',
  },
];

const CUSTOM_PRINTERS_KEY = 'robobench.customPrinters.v1';
const LEGACY_CUSTOM_PRINTERS_KEY = 'hl1.customPrinters.v1';

export function loadCustomPrinters(): PrinterProfile[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw =
      localStorage.getItem(CUSTOM_PRINTERS_KEY) ??
      localStorage.getItem(LEGACY_CUSTOM_PRINTERS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isValidPrinterProfile).map((p) => ({ ...p, custom: true }));
  } catch {
    return [];
  }
}

export function saveCustomPrinters(printers: PrinterProfile[]): void {
  try {
    if (typeof localStorage === 'undefined') return;
    const custom = printers.filter((p) => p.custom);
    localStorage.setItem(CUSTOM_PRINTERS_KEY, JSON.stringify(custom));
  } catch {
    // Ignore storage quota / sandbox SecurityError
  }
}

export function isValidPrinterProfile(value: unknown): value is PrinterProfile {
  if (!value || typeof value !== 'object') return false;
  const p = value as Record<string, unknown>;
  return (
    typeof p.id === 'string' &&
    p.id.length > 0 &&
    typeof p.name === 'string' &&
    p.name.length > 0 &&
    (p.kinematics === 'cartesiana-bed-slinger' ||
      p.kinematics === 'corexy' ||
      p.kinematics === 'cantilever') &&
    Array.isArray(p.buildVolume) &&
    p.buildVolume.length === 3 &&
    p.buildVolume.every((n) => typeof n === 'number' && Number.isFinite(n) && n > 0) &&
    Array.isArray(p.frameMm) &&
    p.frameMm.length === 3 &&
    p.frameMm.every((n) => typeof n === 'number' && Number.isFinite(n) && n > 0)
  );
}

export function parsePrinterJson(text: string): PrinterProfile {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error('printer.json no es JSON válido');
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('printer.json debe ser un objeto JSON');
  }
  const p = raw as Record<string, unknown>;
  if (typeof p.name !== 'string' || !p.name.trim()) {
    throw new Error('printer.json requiere "name"');
  }
  const name = p.name.trim();

  const kinRaw = typeof p.kinematics === 'string' ? p.kinematics.trim().toLowerCase() : '';
  let kinematics: PrinterKinematics;
  if (
    kinRaw === 'cartesiana-bed-slinger' ||
    kinRaw === 'cartesian-bed-slinger' ||
    kinRaw === 'cartesiana'
  ) {
    kinematics = 'cartesiana-bed-slinger';
  } else if (kinRaw === 'corexy') {
    kinematics = 'corexy';
  } else if (kinRaw === 'cantilever') {
    kinematics = 'cantilever';
  } else {
    throw new Error(
      `printer.json: kinematics inválida "${String(p.kinematics)}". Usa cartesiana-bed-slinger, corexy o cantilever`,
    );
  }

  const vec3 = (value: unknown, label: string): [number, number, number] => {
    if (
      !Array.isArray(value) ||
      value.length !== 3 ||
      !value.every((n) => typeof n === 'number' && Number.isFinite(n) && n > 0)
    ) {
      throw new Error(`printer.json: ${label} debe ser [X, Y, Z] con números positivos (mm)`);
    }
    return [value[0], value[1], value[2]];
  };

  const volumeRaw = p.buildVolumeMm ?? p.buildVolume;
  if (volumeRaw === undefined) {
    throw new Error('printer.json requiere "buildVolumeMm": [X, Y, Z]');
  }
  const buildVolume = vec3(volumeRaw, 'buildVolumeMm');
  const frameRaw =
    p.frameMm ?? [buildVolume[0] + 180, buildVolume[1] + 120, buildVolume[2] + 200];
  const frameMm = vec3(frameRaw, 'frameMm');
  for (let i = 0; i < 3; i++) {
    if (frameMm[i] < buildVolume[i]) {
      throw new Error(
        `printer.json: frameMm[${i}] (${frameMm[i]}) no puede ser menor que buildVolumeMm[${i}] (${buildVolume[i]})`,
      );
    }
  }

  const numberOr = (key: string, fallback: number, min: number, max: number): number => {
    const value = p[key] === undefined ? fallback : p[key];
    if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
      throw new Error(
        `printer.json: ${key} inválido ("${String(p[key])}"); debe estar entre ${min} y ${max}`,
      );
    }
    return value;
  };

  const nozzleMm = numberOr('nozzleMm', 0.4, 0.1, 2);
  const maxNozzleC = numberOr('maxNozzleC', 250, 100, 500);
  const maxBedC = numberOr('maxBedC', 100, 0, 200);
  const maxSpeedMmS = numberOr('maxSpeedMmS', 150, 1, 1000);

  const slug = name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  const rawId = typeof p.id === 'string' && p.id.trim() ? p.id.trim() : '';
  const id = /^[A-Za-z0-9_-]+$/.test(rawId) ? rawId : slug || 'impresora';

  return {
    id,
    name,
    kinematics,
    buildVolume,
    frameMm,
    nozzleMm,
    maxNozzleC,
    maxBedC,
    maxSpeedMmS,
    notes: typeof p.notes === 'string' && p.notes.trim() ? p.notes.trim() : undefined,
    custom: true,
  };
}

export function checkBedFit(sizeMm: Vec3, profile: PrinterProfile): BedFitResult {
  const [sx, sy, sz] = sizeMm;
  const [bx, by, bz] = profile.buildVolume;
  const ox = Math.max(0, sx - bx);
  const oy = Math.max(0, sy - by);
  const oz = Math.max(0, sz - bz);
  const fits = ox <= 0.01 && oy <= 0.01 && oz <= 0.01;
  const fitsRotated90 = !fits && sy <= bx + 0.01 && sx <= by + 0.01 && sz <= bz + 0.01;
  return {
    fits,
    fitsRotated90,
    overflowMm: [ox, oy, oz],
  };
}

function makeBox(
  w: number,
  d: number,
  h: number,
  color: number,
  metalness = 0.35,
  roughness = 0.55,
): THREE.Mesh {
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(w, d, h),
    new THREE.MeshStandardMaterial({ color, metalness, roughness }),
  );
  return mesh;
}

/**
 * Builds a parametric 3D printer rig in Z-up millimeter coordinates.
 * The top surface of the build plate sits at Z = 0, centered at (0, 0).
 */
export function buildPrinterRig(profile: PrinterProfile): PrinterRig {
  const [bx, by, bz] = profile.buildVolume;
  const [fw, fd, fh] = profile.frameMm;
  const root = new THREE.Group();
  root.name = `printer-${profile.id}`;

  const frameColor = 0x2b3038;
  const accentColor = 0xd85614;
  const railColor = 0x9aa4ae;
  const plateColor = 0x1c2128;

  // Base plate & rubber feet below bed (bed top = Z 0)
  const bedThickness = 6;
  const baseZ = -48;
  const basePlate = makeBox(Math.max(fw, bx + 80), Math.max(fd, by + 60), 14, frameColor, 0.45, 0.5);
  basePlate.position.set(0, 0, baseZ);
  root.add(basePlate);

  // Build volume wireframe (from Z = 0 to Z = bz)
  const volGeo = new THREE.EdgesGeometry(new THREE.BoxGeometry(bx, by, bz));
  const buildVolumeBox = new THREE.LineSegments(
    volGeo,
    new THREE.LineBasicMaterial({ color: accentColor, transparent: true, opacity: 0.42 }),
  );
  buildVolumeBox.position.set(0, 0, bz / 2);
  root.add(buildVolumeBox);

  // Movable bed group (for bed-slinger / cantilever)
  const bedGroup = new THREE.Group();
  bedGroup.name = 'printer-bed';
  const bedPlate = makeBox(bx + 12, by + 12, bedThickness, plateColor, 0.25, 0.4);
  bedPlate.position.set(0, 0, -bedThickness / 2);
  bedGroup.add(bedPlate);

  const bedGrid = new THREE.GridHelper(Math.max(bx, by), Math.max(8, Math.round(bx / 20)), 0x4c5662, 0x2e353e);
  bedGrid.rotation.x = Math.PI / 2;
  bedGrid.scale.set(bx / Math.max(bx, by), 1, by / Math.max(bx, by));
  bedGrid.position.set(0, 0, 0.15);
  bedGroup.add(bedGrid);
  root.add(bedGroup);

  // Gantry Z group & toolhead group
  const gantryZGroup = new THREE.Group();
  const headGroup = new THREE.Group();
  headGroup.name = 'printer-head';

  // Extruder / Hotend assembly (nozzle tip at local 0, 0, 0)
  const carriage = makeBox(38, 34, 42, frameColor, 0.4, 0.5);
  carriage.position.set(0, 0, 34);
  headGroup.add(carriage);

  const fanShroud = makeBox(28, 12, 26, accentColor, 0.2, 0.55);
  fanShroud.position.set(0, -21, 26);
  headGroup.add(fanShroud);

  const nozzle = new THREE.Mesh(
    new THREE.ConeGeometry(4, 14, 12),
    new THREE.MeshStandardMaterial({ color: 0xc89b3c, metalness: 0.75, roughness: 0.3 }),
  );
  nozzle.rotation.x = -Math.PI / 2;
  nozzle.position.set(0, 0, 7);
  headGroup.add(nozzle);

  const postSpanX = bx + 58;
  const postW = 20;
  const totalZ = Math.max(fh - 60, bz + 85);

  if (profile.kinematics === 'cartesiana-bed-slinger') {
    const leftPost = makeBox(postW, postW, totalZ, frameColor);
    leftPost.position.set(-postSpanX / 2, 0, baseZ + totalZ / 2);
    root.add(leftPost);

    const rightPost = makeBox(postW, postW, totalZ, frameColor);
    rightPost.position.set(postSpanX / 2, 0, baseZ + totalZ / 2);
    root.add(rightPost);

    const topBeam = makeBox(postSpanX + postW, postW, postW, frameColor);
    topBeam.position.set(0, 0, baseZ + totalZ + postW / 2);
    root.add(topBeam);

    const xBeam = makeBox(postSpanX - postW, 18, 20, railColor, 0.6, 0.35);
    xBeam.position.set(0, 14, 34);
    gantryZGroup.add(xBeam);
    gantryZGroup.add(headGroup);
    root.add(gantryZGroup);
  } else if (profile.kinematics === 'cantilever') {
    const columnX = -bx / 2 - 44;
    const column = makeBox(32, 36, totalZ, frameColor);
    column.position.set(columnX, 0, baseZ + totalZ / 2);
    root.add(column);

    const xArm = makeBox(bx + 70, 20, 22, railColor, 0.55, 0.4);
    xArm.position.set((columnX + bx / 2) / 2, 16, 34);
    gantryZGroup.add(xArm);
    gantryZGroup.add(headGroup);
    root.add(gantryZGroup);
  } else {
    // CoreXY cube frame
    const halfW = (bx + 72) / 2;
    const halfD = (by + 72) / 2;
    for (const sx of [-1, 1]) {
      for (const sy of [-1, 1]) {
        const post = makeBox(postW, postW, totalZ, frameColor);
        post.position.set(sx * halfW, sy * halfD, baseZ + totalZ / 2);
        root.add(post);
      }
    }
    for (const sy of [-1, 1]) {
      const topX = makeBox(halfW * 2 + postW, postW, postW, frameColor);
      topX.position.set(0, sy * halfD, baseZ + totalZ + postW / 2);
      root.add(topX);
    }
    for (const sx of [-1, 1]) {
      const topY = makeBox(postW, halfD * 2 - postW, postW, frameColor);
      topY.position.set(sx * halfW, 0, baseZ + totalZ + postW / 2);
      root.add(topY);
    }

    const xBridge = makeBox(halfW * 2 - postW, 16, 18, railColor, 0.6, 0.35);
    xBridge.position.set(0, 0, 34);
    gantryZGroup.add(xBridge);
    gantryZGroup.add(headGroup);
    root.add(gantryZGroup);
  }

  const updateKinematics = (xMm: number, yMm: number, zMm: number) => {
    const cx = Math.min(bx, Math.max(0, xMm)) - bx / 2;
    const cy = Math.min(by, Math.max(0, yMm)) - by / 2;
    const cz = Math.min(bz, Math.max(0, zMm));

    if (profile.kinematics === 'corexy') {
      bedGroup.position.set(0, 0, 0);
      gantryZGroup.position.set(0, cy, cz);
      headGroup.position.set(cx, 0, 0);
    } else {
      // Cartesiana & cantilever: bed moves in -Y so nozzle hits +Y on bed
      bedGroup.position.set(0, -cy, 0);
      gantryZGroup.position.set(0, 0, cz);
      headGroup.position.set(cx, 0, 0);
    }
  };

  updateKinematics(bx / 2, by / 2, 15);

  return {
    root,
    bedGroup,
    gantryZGroup,
    headGroup,
    buildVolumeBox,
    updateKinematics,
  };
}
