import {
  COMPONENT_PRESETS,
  MATERIALS,
  componentPreset,
  jointPartIds,
  materialById,
  type Component,
  type ComponentKind,
  type Joint,
  type JointAxis,
  type Keyframe,
  type Part,
  type PartTransform,
  type Project,
  type Vec3,
  type Wire,
} from './model';
import { wouldCycle } from './analysis';
import {
  generatePartMesh,
  parseGeometrySpec,
  type GeometrySpec,
} from './geometry';

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isFiniteNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);

const asVec3 = (value: unknown, label: string): Vec3 => {
  if (!Array.isArray(value) || value.length !== 3 || !value.every(isFiniteNumber)) {
    throw new Error(`${label} debe ser [x, y, z] numérico`);
  }
  return [value[0], value[1], value[2]];
};

const optionalVec3 = (value: unknown, label: string): Vec3 | undefined =>
  value === undefined ? undefined : asVec3(value, label);

const asOptionalString = (value: unknown): string | undefined =>
  typeof value === 'string' && value.trim() ? value.trim() : undefined;

const MATERIAL_IDS: string[] = MATERIALS.map((m) => m.id);
const COMPONENT_KINDS = Object.keys(COMPONENT_PRESETS) as ComponentKind[];

function parseJsonObject(text: string, label: string): Record<string, unknown> {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error(`${label} no es JSON válido`);
  }
  if (!isRecord(raw)) throw new Error(`${label} debe ser un objeto JSON`);
  return raw;
}

const norm = (value: string) => value.trim().toLowerCase();
const baseName = (value: string) => (value.split(/[\\/]/).pop() ?? value).replace(/\.stl$/i, '');

export interface AssemblyPartSpec {
  id?: string;
  file?: string;
  name?: string;
  material?: string;
  density?: number;
  color?: Vec3;
  transform?: Partial<PartTransform>;
  /** Receta paramétrica opcional para generar el STL localmente. */
  geometry?: GeometrySpec;
}

export interface AssemblyJointSpec {
  id?: string;
  name?: string;
  part: string;
  /** Piezas rígidas adicionales movidas por el mismo joint. */
  parts?: string[];
  parent?: string | null;
  pivot: Vec3;
  axis: JointAxis;
  min: number;
  max: number;
  value: number;
}

export interface AssemblySpec {
  name?: string;
  notes?: string;
  parts: AssemblyPartSpec[];
  joints: AssemblyJointSpec[];
}

export function parseAssemblyJson(text: string): AssemblySpec {
  const raw = parseJsonObject(text, 'assembly.json');
  if (!Array.isArray(raw.parts) || raw.parts.length === 0) {
    throw new Error('assembly.json requiere "parts" con al menos una pieza');
  }
  const parts: AssemblyPartSpec[] = raw.parts.map((item, index) => {
    if (!isRecord(item)) throw new Error(`assembly.json: parts[${index}] debe ser un objeto`);
    const label = asOptionalString(item.name) ?? `parte ${index + 1}`;
    const file = asOptionalString(item.file);
    const name = asOptionalString(item.name);
    const id = asOptionalString(item.id);
    const hasGeometry = item.geometry !== undefined;
    if (!file && !name && !id) {
      throw new Error(`assembly.json: "${label}" necesita al menos "file", "name" o "id"`);
    }
    const geometry = hasGeometry
      ? parseGeometrySpec(item.geometry, `assembly.json: geometry de "${label}"`)
      : undefined;
    let material: string | undefined;
    if (item.material !== undefined) {
      if (typeof item.material !== 'string') {
        throw new Error(`assembly.json: material inválido en "${label}"`);
      }
      material = norm(item.material);
      if (!MATERIAL_IDS.includes(material)) {
        throw new Error(
          `assembly.json: material desconocido "${item.material}" en "${label}" (usa: ${MATERIAL_IDS.join(', ')})`,
        );
      }
    }
    if (item.density !== undefined && (!isFiniteNumber(item.density) || item.density <= 0)) {
      throw new Error(`assembly.json: densidad inválida en "${label}" (debe ser > 0)`);
    }
    let color: Vec3 | undefined;
    if (item.color !== undefined) {
      color = asVec3(item.color, `color de "${label}"`);
      if (color.some((n) => n < 0 || n > 255)) {
        throw new Error(`assembly.json: color fuera de rango 0–255 en "${label}"`);
      }
    }
    let transform: Partial<PartTransform> | undefined;
    if (item.transform !== undefined) {
      if (!isRecord(item.transform)) {
        throw new Error(`assembly.json: transform inválido en "${label}"`);
      }
      transform = {
        position: optionalVec3(item.transform.position, `transform.position de "${label}"`),
        rotation: optionalVec3(item.transform.rotation, `transform.rotation de "${label}"`),
        scale: optionalVec3(item.transform.scale, `transform.scale de "${label}"`),
      };
      for (const value of [transform.position, transform.rotation, transform.scale]) {
        if (value === undefined) continue;
        if (value === transform.scale && value.some((n) => n <= 0)) {
          throw new Error(`assembly.json: scale debe ser positivo en "${label}"`);
        }
      }
      if (
        transform.position === undefined &&
        transform.rotation === undefined &&
        transform.scale === undefined
      ) {
        transform = undefined;
      }
    }
    return {
      id,
      file,
      name,
      material,
      density: isFiniteNumber(item.density) ? item.density : undefined,
      color,
      transform,
      ...(geometry ? { geometry } : {}),
    };
  });

  const partKeys = new Set<string>();
  for (const part of parts) {
    for (const ref of [part.id, part.file, part.name]) {
      if (!ref) continue;
      partKeys.add(norm(ref));
      partKeys.add(norm(baseName(ref)));
    }
  }

  const rawJoints = raw.joints === undefined ? [] : raw.joints;
  if (!Array.isArray(rawJoints)) throw new Error('assembly.json: "joints" debe ser un array');
  const joints: AssemblyJointSpec[] = rawJoints.map((item, index) => {
    if (!isRecord(item)) throw new Error(`assembly.json: joints[${index}] debe ser un objeto`);
    const name = asOptionalString(item.name);
    const label = name ?? `joint ${index + 1}`;
    const rawRefs =
      item.parts !== undefined
        ? item.parts
        : item.part !== undefined
          ? [item.part]
          : [];
    if (!Array.isArray(rawRefs) || rawRefs.length === 0) {
      throw new Error(`assembly.json: "${label}" requiere "part" o "parts"`);
    }
    const refs = rawRefs.map((ref, refIndex) => {
      const value = asOptionalString(ref);
      if (!value) {
        throw new Error(`assembly.json: "${label}" tiene una pieza inválida en parts[${refIndex}]`);
      }
      return value;
    });
    for (const partRef of refs) {
      if (!partKeys.has(norm(partRef)) && !partKeys.has(norm(baseName(partRef)))) {
        throw new Error(
          `assembly.json: "${label}" referencia una pieza inexistente en parts: "${partRef}"`,
        );
      }
    }
    const part = refs[0];
    let parent: string | null | undefined;
    if (item.parent !== undefined && item.parent !== null) {
      if (typeof item.parent !== 'string' || !item.parent.trim()) {
        throw new Error(`assembly.json: parent inválido en "${label}"`);
      }
      parent = item.parent.trim();
      if (!partKeys.has(norm(parent)) && !partKeys.has(norm(baseName(parent)))) {
        throw new Error(
          `assembly.json: "${label}" referencia un padre inexistente en parts: "${parent}"`,
        );
      }
    }
    const axisRaw = item.axis === undefined ? 'y' : item.axis;
    if (axisRaw !== 'x' && axisRaw !== 'y' && axisRaw !== 'z') {
      throw new Error(`assembly.json: eje inválido en "${label}" (usa x, y o z)`);
    }
    const min = item.min === undefined ? -90 : item.min;
    const max = item.max === undefined ? 90 : item.max;
    if (!isFiniteNumber(min) || !isFiniteNumber(max) || min >= max) {
      throw new Error(`assembly.json: rango [min, max] inválido en "${label}"`);
    }
    let value = item.value === undefined ? Math.min(max, Math.max(min, 0)) : item.value;
    if (!isFiniteNumber(value) || value < min || value > max) {
      throw new Error(`assembly.json: value fuera de rango en "${label}"`);
    }
    return {
      id: asOptionalString(item.id),
      name,
      part,
      ...(refs.length > 1 ? { parts: refs } : {}),
      parent,
      pivot: asVec3(item.pivot, `pivot de "${label}"`),
      axis: axisRaw,
      min,
      max,
      value,
    };
  });

  return {
    name: asOptionalString(raw.name),
    notes: asOptionalString(raw.notes),
    parts,
    joints,
  };
}

export interface AssemblyApplyResult {
  project: Project;
  matchedParts: number;
  generatedParts: number;
  totalParts: number;
  appliedJoints: number;
  missing: string[];
  complete: boolean;
}

export function applyAssemblySpec(project: Project, spec: AssemblySpec): AssemblyApplyResult {
  const existingKeys = new Map<string, string>();
  const usedIds = new Set<string>();
  for (const part of project.parts) {
    existingKeys.set(norm(part.id), part.id);
    existingKeys.set(norm(part.name), part.id);
    usedIds.add(part.id);
  }
  const lookup = (ref: string): string | undefined =>
    existingKeys.get(norm(ref)) ?? existingKeys.get(norm(baseName(ref)));

  const specToPart = new Map<number, string>();
  const missing: string[] = [];
  const generated: Part[] = [];
  let matchedParts = 0;
  let generatedParts = 0;

  spec.parts.forEach((part, index) => {
    const refs = [part.id, part.file, part.name].filter(Boolean) as string[];
    let found: string | undefined;
    for (const ref of refs) {
      found = lookup(ref);
      if (found) break;
    }
    if (found) {
      specToPart.set(index, found);
      matchedParts++;
      return;
    }
    if (!part.geometry) {
      missing.push(part.file ?? part.name ?? part.id ?? `parte ${index + 1}`);
      return;
    }
    const mesh = generatePartMesh(part.geometry);
    const material = materialById(part.material ?? 'pla');
    const rawId = part.id ?? baseName(part.file ?? part.name ?? '') ?? '';
    const baseId =
      rawId.replace(/[^A-Za-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '') || `part_${index + 1}`;
    let id = baseId;
    let suffix = 2;
    while (usedIds.has(id)) id = `${baseId}_${suffix++}`;
    usedIds.add(id);
    const transform: PartTransform = {
      position: part.transform?.position
        ? ([...part.transform.position] as Vec3)
        : [0, 0, 0],
      rotation: part.transform?.rotation
        ? ([...part.transform.rotation] as Vec3)
        : [0, 0, 0],
      scale: part.transform?.scale ? ([...part.transform.scale] as Vec3) : [1, 1, 1],
    };
    const newPart: Part = {
      id,
      name: part.name ?? baseName(part.file ?? '') ?? id,
      stlBase64: mesh.stlBase64,
      color: part.color ? ([...part.color] as Vec3) : ([...material.color] as Vec3),
      material: material.id,
      density: part.density ?? material.density,
      transform,
      metrics: mesh.metrics,
      visible: true,
    };
    generated.push(newPart);
    existingKeys.set(norm(id), id);
    existingKeys.set(norm(newPart.name), id);
    specToPart.set(index, id);
    matchedParts++;
    generatedParts++;
  });

  const refToPart = new Map(existingKeys);
  spec.parts.forEach((part, index) => {
    const partId = specToPart.get(index);
    if (!partId) return;
    for (const ref of [part.id, part.file, part.name]) {
      if (!ref) continue;
      refToPart.set(norm(ref), partId);
      refToPart.set(norm(baseName(ref)), partId);
    }
  });
  const resolveRef = (ref: string | null | undefined): string | null => {
    if (!ref) return null;
    return refToPart.get(norm(ref)) ?? refToPart.get(norm(baseName(ref))) ?? null;
  };

  let nextParts = [...project.parts, ...generated];
  for (const [index, partId] of specToPart) {
    const specPart = spec.parts[index];
    nextParts = nextParts.map((part) => {
      if (part.id !== partId) return part;
      let updated = part;
      if (specPart.name) updated = { ...updated, name: specPart.name };
      if (specPart.material) {
        const mat = materialById(specPart.material);
        const density =
          specPart.density ?? (updated.material === mat.id ? updated.density : mat.density);
        updated = { ...updated, material: mat.id, density };
      } else if (specPart.density !== undefined) {
        updated = { ...updated, density: specPart.density };
      }
      if (specPart.color) updated = { ...updated, color: [...specPart.color] as Vec3 };
      if (specPart.transform) {
        updated = {
          ...updated,
          transform: {
            position:
              specPart.transform.position !== undefined
                ? ([...specPart.transform.position] as Vec3)
                : ([...updated.transform.position] as Vec3),
            rotation:
              specPart.transform.rotation !== undefined
                ? ([...specPart.transform.rotation] as Vec3)
                : ([...updated.transform.rotation] as Vec3),
            scale:
              specPart.transform.scale !== undefined
                ? ([...specPart.transform.scale] as Vec3)
                : ([...updated.transform.scale] as Vec3),
          },
        };
      }
      return updated;
    });
  }

  let nextJoints = project.joints;
  let appliedJoints = 0;
  for (const specJoint of spec.joints) {
    const requested = specJoint.parts ?? (specJoint.part ? [specJoint.part] : []);
    const resolved = requested.map((ref) => resolveRef(ref));
    if (resolved.some((id) => !id)) continue;
    const members = [...new Set(resolved as string[])];
    const partId = members[0];
    const parentId = resolveRef(specJoint.parent ?? null);
    if (specJoint.parent && !parentId) continue;

    const existing = nextJoints.find((joint) =>
      jointPartIds(joint).some((id) => members.includes(id)),
    );
    let id = existing?.id;
    if (!id) {
      const wanted = specJoint.id;
      id = wanted && !nextJoints.some((joint) => joint.id === wanted) ? wanted : `joint_${partId}`;
    }
    const others = nextJoints.filter((joint) => joint.id !== id);
    if (
      parentId &&
      (members.includes(parentId) ||
        members.some((member) => wouldCycle(member, parentId, others)))
    ) {
      throw new Error(`Joint "${specJoint.name ?? id}" crearía un ciclo de joints`);
    }
    const joint: Joint = {
      id,
      name: specJoint.name ?? existing?.name ?? `Joint ${appliedJoints + 1}`,
      partId,
      ...(members.length > 1 ? { partIds: members } : {}),
      parentId: parentId ?? null,
      pivot: [...specJoint.pivot] as Vec3,
      axis: specJoint.axis,
      min: specJoint.min,
      max: specJoint.max,
      value: specJoint.value,
    };
    nextJoints = existing
      ? nextJoints.map((item) => (item.id === id ? joint : item))
      : [...nextJoints, joint];
    appliedJoints++;
  }

  const nextProject: Project = {
    ...project,
    name: spec.name ?? project.name,
    notes: spec.notes ?? project.notes,
    parts: nextParts,
    joints: nextJoints,
  };

  return {
    project: nextProject,
    matchedParts,
    generatedParts,
    totalParts: spec.parts.length,
    appliedJoints,
    missing,
    complete: matchedParts === spec.parts.length,
  };
}

export interface ElectronicsComponentSpec {
  id: string;
  kind: ComponentKind;
  name?: string;
  position?: Vec3;
  rotation?: Vec3;
  jointId?: string;
  props?: Component['props'];
}

export interface ElectronicsWireSpec {
  a: string;
  b: string;
  net: string;
}

export interface ElectronicsSpec {
  components: ElectronicsComponentSpec[];
  wires: ElectronicsWireSpec[];
}

export function parseElectronicsJson(text: string): ElectronicsSpec {
  const raw = parseJsonObject(text, 'electronics.json');
  if (!Array.isArray(raw.components)) {
    throw new Error('electronics.json requiere "components" (array)');
  }
  const usedIds = new Set<string>();
  const components: ElectronicsComponentSpec[] = raw.components.map((item, index) => {
    if (!isRecord(item)) {
      throw new Error(`electronics.json: components[${index}] debe ser un objeto`);
    }
    const kind = item.kind;
    if (typeof kind !== 'string' || !COMPONENT_KINDS.includes(kind as ComponentKind)) {
      throw new Error(
        `electronics.json: kind inválido "${String(kind)}" en component ${index + 1}. Usa: ${COMPONENT_KINDS.join(', ')}`,
      );
    }
    const typedKind = kind as ComponentKind;
    let id = asOptionalString(item.id);
    if (id && !/^[A-Za-z0-9_-]+$/.test(id)) {
      throw new Error(
        `electronics.json: id "${id}" inválido (solo letras, números, _ y -)`,
      );
    }
    id ??= `${typedKind}_${index + 1}`;
    if (usedIds.has(id)) throw new Error(`electronics.json: id duplicado "${id}"`);
    usedIds.add(id);
    const preset = componentPreset(typedKind);
    let props: Component['props'] | undefined;
    if (item.props !== undefined) {
      if (!isRecord(item.props)) throw new Error(`electronics.json: props inválido en "${id}"`);
      props = {};
      for (const key of ['voltage', 'currentA', 'massG'] as const) {
        if (item.props[key] === undefined) continue;
        const value = item.props[key];
        if (!isFiniteNumber(value) || value < (key === 'voltage' ? 0.01 : 0)) {
          throw new Error(`electronics.json: props.${key} inválido en "${id}"`);
        }
        props[key] = value;
      }
    }
    return {
      id,
      kind: typedKind,
      name: asOptionalString(item.name) ?? preset.name,
      position: optionalVec3(item.position, `position de "${id}"`),
      rotation: optionalVec3(item.rotation, `rotation de "${id}"`),
      jointId: asOptionalString(item.jointId),
      props,
    };
  });

  const pinRefs = new Set<string>();
  const componentIds = new Set(components.map((c) => c.id));
  for (const component of components) {
    for (const pin of componentPreset(component.kind).pins) {
      pinRefs.add(`${component.id}:${pin.id}`);
    }
  }

  const rawWires = raw.wires === undefined ? [] : raw.wires;
  if (!Array.isArray(rawWires)) throw new Error('electronics.json: "wires" debe ser un array');
  const wires: ElectronicsWireSpec[] = rawWires.map((item, index) => {
    if (!isRecord(item)) throw new Error(`electronics.json: wires[${index}] debe ser un objeto`);
    const a = asOptionalString(item.a);
    const b = asOptionalString(item.b);
    if (!a || !b) throw new Error(`electronics.json: cable ${index + 1} requiere "a" y "b"`);
    for (const ref of [a, b]) {
      if (!pinRefs.has(ref)) {
        const [componentId] = ref.split(':');
        const detail = componentIds.has(componentId)
          ? `el pin "${ref.split(':')[1] ?? ''}" no existe en ${componentId}`
          : `el componente "${componentId ?? ref}" no existe`;
        throw new Error(`electronics.json: cable ${index + 1} referencia "${ref}": ${detail}`);
      }
    }
    if (a === b) throw new Error(`electronics.json: cable ${index + 1} conecta un pin consigo mismo`);
    return {
      a,
      b,
      net: asOptionalString(item.net) ?? 'sig',
    };
  });

  return { components, wires };
}

export function applyElectronicsSpec(
  project: Project,
  spec: ElectronicsSpec,
): { project: Project; components: Component[]; wires: Wire[] } {
  const components: Component[] = spec.components.map((item, index) => {
    const preset = componentPreset(item.kind);
    const col = index % 3;
    const row = Math.floor(index / 3);
    const defaultPosition: Vec3 = [-10 + col * 85, 75 - row * 70, 40];
    return {
      id: item.id,
      name: item.name ?? preset.name,
      kind: item.kind,
      color: [...preset.color] as Vec3,
      transform: {
        position: item.position !== undefined ? ([...item.position] as Vec3) : defaultPosition,
        rotation:
          item.rotation !== undefined ? ([...item.rotation] as Vec3) : ([0, 0, 0] as Vec3),
        scale: [1, 1, 1],
      },
      visible: true,
      ...(item.jointId ? { jointId: item.jointId } : {}),
      pins: preset.pins.map((pin) => ({ ...pin, local: [...pin.local] as Vec3 })),
      props: { ...preset.props, ...item.props },
    };
  });
  const wires: Wire[] = spec.wires.map((wire, index) => ({
    id: `wire_${index + 1}`,
    a: wire.a,
    b: wire.b,
    net: wire.net,
  }));
  return {
    project: { ...project, components, wires },
    components,
    wires,
  };
}

export interface BundleSpec {
  assembly: AssemblySpec;
  electronics?: ElectronicsSpec;
  system?: SystemSpec;
}

/**
 * Parsea el paquete único `bundle.json` de la 1ª iteración:
 * `{ assembly, electronics?, system? }`. Cada sección usa el mismo contrato
 * estricto que su importador individual.
 */
export function parseBundleJson(text: string): BundleSpec {
  const raw = parseJsonObject(text, 'bundle.json');
  if (raw.assembly === undefined || raw.assembly === null) {
    throw new Error('bundle.json requiere la sección "assembly"');
  }
  const asText = (value: unknown) => (typeof value === 'string' ? value : JSON.stringify(value));
  const assembly = parseAssemblyJson(asText(raw.assembly));
  let electronics: ElectronicsSpec | undefined;
  if (raw.electronics !== undefined && raw.electronics !== null) {
    electronics = parseElectronicsJson(asText(raw.electronics));
  }
  let system: SystemSpec | undefined;
  if (raw.system !== undefined && raw.system !== null) {
    system = parseSystemJson(asText(raw.system));
  }
  return { assembly, electronics, system };
}

export interface SystemKeyframeSpec {
  time: number;
  jointId: string;
  value: number;
}

export interface SystemSpec {
  name?: string;
  notes?: string;
  keyframes: SystemKeyframeSpec[];
}

export function parseSystemJson(text: string): SystemSpec {
  const raw = parseJsonObject(text, 'system.json');
  const rawFrames = raw.keyframes ?? raw.sequence;
  if (!Array.isArray(rawFrames)) {
    throw new Error('system.json requiere "keyframes" (array)');
  }
  const keyframes: SystemKeyframeSpec[] = rawFrames.map((item, index) => {
    if (!isRecord(item)) throw new Error(`system.json: keyframes[${index}] debe ser un objeto`);
    const time = item.time;
    if (!isFiniteNumber(time) || time < 0) {
      throw new Error(`system.json: time inválido en keyframe ${index + 1} (debe ser >= 0)`);
    }
    const jointId = asOptionalString(item.jointId) ?? asOptionalString(item.joint);
    if (!jointId) {
      throw new Error(`system.json: keyframe ${index + 1} requiere "jointId"`);
    }
    const value = item.value;
    if (!isFiniteNumber(value)) {
      throw new Error(`system.json: value inválido en keyframe ${index + 1}`);
    }
    return { time, jointId, value };
  });
  return {
    name: asOptionalString(raw.name),
    notes: asOptionalString(raw.notes),
    keyframes,
  };
}

export function applySystemSpec(
  project: Project,
  spec: SystemSpec,
): { project: Project; keyframes: Keyframe[] } {
  const byId = new Map(project.joints.map((joint) => [joint.id, joint]));
  const byName = new Map(project.joints.map((joint) => [joint.name.toLowerCase(), joint]));
  const errors: string[] = [];
  const keyframes: Keyframe[] = [];
  spec.keyframes.forEach((frame, index) => {
    const joint = byId.get(frame.jointId) ?? byName.get(frame.jointId.toLowerCase());
    if (!joint) {
      const available = project.joints.map((j) => `${j.id} (${j.name})`).join(', ');
      errors.push(
        `keyframe ${index + 1} (t=${frame.time}s): joint "${frame.jointId}" no existe; disponibles: ${available || 'ninguno'}`,
      );
      return;
    }
    keyframes.push({
      id: `kf_${index + 1}`,
      time: frame.time,
      jointId: joint.id,
      value: frame.value,
    });
  });
  if (errors.length) throw new Error(`system.json: ${errors.join('; ')}`);
  return {
    project: {
      ...project,
      name: spec.name ?? project.name,
      notes: spec.notes ?? project.notes,
      sequence: keyframes,
    },
    keyframes,
  };
}
