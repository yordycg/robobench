export type Vec3 = [number, number, number];
export type PartGroup = 'foot' | 'toe' | 'fixed';

export interface PartDef {
  name: string;
  label: string;
  group: PartGroup;
  color: Vec3;
  mass_g: number;
  bbox: [Vec3, Vec3];
  com_mm: Vec3;
  explode: Vec3;
  file: string;
  stlBase64?: string;
}

export interface LinkDef {
  a: Vec3;
  ga: PartGroup;
  b: Vec3;
  gb: PartGroup;
  kind: 'rod' | 'spring';
}

export interface ModelDef {
  id: string;
  title: string;
  sub: string;
  points: string[];
  servos: number;
  ankle: [number, number];
  toe: [number, number];
  center: Vec3;
  mass_g: number;
  mass_total_g: number;
  com_mm: Vec3;
  tau_own_nm: number;
  bbox: { x: [number, number]; y: [number, number]; z: [number, number] };
  links: LinkDef[];
  parts: PartDef[];
}

export interface PrinterProfile {
  name: string;
  slicer: string;
  layer_mm: number;
  walls: number;
  infill_pct: number;
  material: string;
}

export interface ModelsPayload {
  version: number;
  units: string;
  printer: PrinterProfile;
  models: Record<string, ModelDef>;
}

export type PrimitiveType =
  | 'servo_mg996'
  | 'servo_mg90'
  | 'arduino_uno'
  | 'pvc_pipe'
  | 'pvc_tee';

export interface Transform {
  position: Vec3;
  rotation: Vec3;
  scale: Vec3;
}

export interface CustomPart {
  id: string;
  name: string;
  kind: 'imported' | 'primitive';
  primitive?: PrimitiveType;
  stlBase64?: string;
  color: Vec3;
  mass_g: number;
  group?: PartGroup;
  transform: Transform;
  visible: boolean;
}

export interface Pose {
  ankle: number;
  toe: number;
}

export interface Project {
  version: 1;
  name: string;
  author: string;
  model: string;
  pose: Pose;
  explode: number;
  cut: boolean;
  visibility: Record<string, boolean>;
  parts: CustomPart[];
  notes: string;
}

export type Mode = 'assemble' | 'engineering' | 'electrical' | 'print' | 'present';
