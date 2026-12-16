import {
  COMPONENT_PRESETS,
  MATERIALS,
  jointPartIds,
  type Component,
  type Joint,
  type Part,
  type Project,
} from './model';
import type { CollisionSweepResult, PowerCheck } from './analysis';

export type ModelPromptFormat = 'build123d' | 'cad' | 'any';

export type PromptTab = 'bundle' | 'model' | 'electronics' | 'system' | 'printer';

export interface ImportResult {
  ok: boolean;
  message: string;
  expected?: {
    parts?: number;
    joints?: number;
    components?: number;
    keyframes?: number;
  };
}

export interface ModelPromptOptions {
  goal?: string;
  format?: ModelPromptFormat;
  /** Cómo se pide la geometría: receta JSON paramétrica, STL o cualquiera. */
  geometry?: 'recipe' | 'stl' | 'any';
}

export interface ElectronicsPromptOptions {
  goal?: string;
}

export interface SystemPromptOptions {
  goal?: string;
  joints?: Joint[];
  parts?: Part[];
  components?: Component[];
}

export interface PrinterPromptOptions {
  query?: string;
}

export interface IterationBedIssue {
  name: string;
  material: string;
  status: 'fits' | 'rotated' | 'overflow';
  sizeMm?: [number, number, number];
  overflowMm?: [number, number, number];
}

export interface IterationPromptOptions {
  project?: Project;
  change?: string;
  powerChecks?: PowerCheck[];
  collisions?: CollisionSweepResult | null;
  bedIssues?: IterationBedIssue[];
  printerName?: string;
}

const materialIds = MATERIALS.map((m) => m.id).join(', ');

export const GEOMETRY_RECIPE_RULES = `## Receta geométrica paramétrica (preferida, sin STL)
Si envías "geometry" en cada pieza, RoboBench genera el STL localmente y no necesitas transferir archivos .stl.
- Todas las medidas en milímetros (mm), Z arriba; coordenadas de la pose de reposo del ensamble.
- "geometry": { "shapes": [ ... ] } con primitivas:
  - { "type": "box", "size": [x, y, z], "position": [x, y, z], "rotation": [rx, ry, rz] }
  - { "type": "cylinder", "radius": r, "height": h, "axis": "x"|"y"|"z" (por defecto z), "position": [...], "rotation": [...], "segments": 24 }
  - { "type": "tube", "outerRadius": ro, "innerRadius": ri, "height": h, "axis": "...", "position": [...], "rotation": [...] } (cilindro hueco)
  - { "type": "sphere", "radius": r, "position": [...], "rotation": [...] }
  - { "type": "torus", "radius": R, "tube": r, "position": [...], "rotation": [...] } (aro/guía; eje Z por defecto)
- position y rotation son opcionales; rotation en grados Euler XYZ. Cada shape es sólido y cerrado.
- "file" es opcional si la pieza trae "geometry"; si envías STL, conserva "file".
- En "joints", "part" es la pieza primaria y "parts": ["pieza1", "pieza2", ...] opcional agrupa varias piezas rígidas movidas por el mismo joint (ej. tubo + carcasa + clips + pin).`;

function geometryModeBlock(mode: 'recipe' | 'stl' | 'any'): string {
  if (mode === 'recipe') return GEOMETRY_RECIPE_RULES;
  if (mode === 'stl') {
    return `## Geometría en STL
- Exporta un archivo .stl cerrado por pieza; cada pieza lleva "file": "nombre.stl" y opcionalmente "geometry" no es necesario.`;
  }
  return `${GEOMETRY_RECIPE_RULES}
- Alternativa: si prefieres exportar archivos .stl reales, cada pieza lleva "file": "nombre.stl" y no necesita "geometry".`;
}

export function buildModelPrompt(options: ModelPromptOptions = {}): string {
  const goal =
    options.goal?.trim() ||
    'un mecanismo articulado simple de 2 eslabones (base fija + brazo móvil)';
  const format = options.format ?? 'any';

  const formatBlock =
    format === 'build123d'
      ? `- Usa Python con build123d: un script por pieza que modele y exporte su STL en milímetros.
- Ejecuta mentalmente la sintaxis de build123d antes de responder y mantén el código mínimo, sin dependencias extra.`
      : format === 'cad'
        ? `- Da instrucciones paso a paso para modelar y exportar los STL en FreeCAD, Fusion 360 u otro CAD paramétrico (croquis, operaciones, exportación a STL en mm).`
        : `- Puedes usar build123d (Python) o dar la guía CAD paramétrica equivalente; elige la más directa según el mecanismo.`;

  return `Actúa como ingeniero mecánico y modelador CAD. Diseña ${goal} para RoboBench.

## Reglas de geometría (obligatorias)
- Unidades: milímetros (mm). Eje Z arriba, eje Y hacia atrás según tu convención; sé consistente.
- Un archivo .stl por cada eslabón que se mueva de forma independiente. No fusiones piezas con movimiento distinto. Usa nombres cortos en minúsculas sin espacios (ej. base.stl, brazo.stl).
- Cada malla debe ser cerrada, manifold, con volumen positivo y sin caras sueltas; no uses planos de espesor cero.
- Exporta cada STL en la pose de reposo del ensamble (coordenadas del mundo del ensamble) y deja "transform" en position [0,0,0], o modela centrado en el origen e indica position/rotation/scale en assembly.json.
- Los pivotes de los joints van en coordenadas del mundo en la pose de reposo; axis es "x", "y" o "z"; min, max y value están en grados (min < max y value dentro del rango).
- Materiales permitidos: ${materialIds}. (pvc, steel y aluminum NO se imprimen en FDM; la plataforma los omite al laminar.)
${formatBlock}

${geometryModeBlock(options.geometry ?? 'any')}

## Salida
1) Lista breve de archivos .stl y la función de cada pieza.
2) Un bloque \`\`\`json con un assembly.json válido para RoboBench, con este esquema exacto:

{
  "name": "Nombre del mecanismo",
  "notes": "supuestos y cotas principales",
  "parts": [
    {
      "id": "base",
      "name": "Base",
      "material": "pla",
      "geometry": { "shapes": [{ "type": "box", "size": [60, 40, 12], "position": [0, 0, 6] }] }
    },
    {
      "id": "brazo",
      "name": "Brazo",
      "material": "pla",
      "geometry": { "shapes": [{ "type": "box", "size": [16, 14, 70], "position": [0, 0, 54] }] }
    }
  ],
  "joints": [
    {
      "id": "j_brazo",
      "name": "Articulación del brazo",
      "part": "brazo",
      "parent": "base",
      "pivot": [0, 0, 19],
      "axis": "y",
      "min": -60,
      "max": 90,
      "value": 0
    }
  ]
}

- En "joints", "part" y "parent" pueden referirse al id, file o name de una pieza de "parts"; "parts" agrupa piezas rígidas adicionales; omite "parent" (o usa null) si el joint va al mundo.
- Si la pieza trae "geometry", "file" no es necesario (RoboBench genera el STL localmente); si envías STL, usa "file" y puedes omitir "geometry".
- No agregues componentes electrónicos aquí; eso va en el prompt de Electricidad.
- Si algún dato no está especificado, elige cotas prudentes y anótalas en "notes".`;
}

export function buildBundlePrompt(options: ModelPromptOptions = {}): string {
  const goal =
    options.goal?.trim() ||
    'una extremidad robótica articulada simple (base fija + eslabones móviles)';
  const format = options.format ?? 'any';
  const formatBlock =
    format === 'build123d'
      ? `- Usa Python con build123d: un script por pieza que modele y exporte su STL en milímetros.
- Ejecuta mentalmente la sintaxis de build123d antes de responder y mantén el código mínimo, sin dependencias extra.`
      : format === 'cad'
        ? `- Da instrucciones paso a paso para modelar y exportar los STL en FreeCAD, Fusion 360 u otro CAD paramétrico (croquis, operaciones, exportación a STL en mm).`
        : `- Puedes usar build123d (Python) o dar la guía CAD paramétrica equivalente; elige la más directa según el mecanismo.`;

  const componentLines = Object.entries(COMPONENT_PRESETS)
    .map(([kind, preset]) => {
      const pins = preset.pins.map((pin) => `${pin.id} (${pin.label}, ${pin.role})`).join(', ');
      return `  - ${kind} — ${preset.name}: pines ${pins}`;
    })
    .join('\n');

  return `Actúa como ingeniero mecánico, electrónico y de robótica. Diseña ${goal} completo para RoboBench en UNA sola respuesta: archivos .stl separados + un único bundle.json.

## 1) Geometría (obligatorio)
- Unidades: milímetros (mm). Eje Z arriba.
- Un archivo .stl por cada eslabón que se mueva de forma independiente (o una receta "geometry" por pieza). No fusiones piezas con movimiento distinto. Nombres cortos en minúsculas sin espacios (ej. base.stl, brazo.stl).
- Cada malla debe ser cerrada, manifold, con volumen positivo y sin caras sueltas; no uses planos de espesor cero.
- Exporta cada STL en la pose de reposo del ensamble (coordenadas del mundo del ensamble) con "transform" en position [0,0,0], o modela centrado en el origen e indica position/rotation/scale en bundle.assembly.
- Materiales permitidos: ${materialIds}. (pvc, steel y aluminum NO se imprimen en FDM; la plataforma los omite al laminar.)
- Los pivotes de los joints van en coordenadas del mundo en la pose de reposo; axis es "x", "y" o "z"; min, max y value en grados (min < max y value dentro del rango).
${formatBlock}

${geometryModeBlock(options.geometry ?? 'recipe')}

## 2) Electrónica (obligatorio)
- Usa SOLO estos componentes y pines exactos:
${componentLines}
- Los servos se alimentan de una fuente externa power_5v (V+ y GND); nunca del pin 5V del Arduino. La señal va a un pin PWM del Arduino (d9, d10 o d11).
- Incluye fusible (fuse) e interruptor (switch) en serie en V+ desde la fuente hacia los servos; todos los GND comparten masa con power_5v:v-.
- Cables referencian pines como "id:pin".

## 3) Sistema (obligatorio)
- Define keyframes con time en segundos (>= 0, creciente), jointId existente y value en grados dentro de [min, max] del joint. Incluye un keyframe en time 0 por cada joint que se mueva.
- "jointId" puede ser el id o el nombre del joint; usa el id.

## Salida
1) Lista breve de archivos .stl y la función de cada pieza.
2) UN bloque \`\`\`json con bundle.json válido para RoboBench, con este esquema exacto:

{
  "assembly": {
    "name": "Nombre del mecanismo",
    "notes": "supuestos y cotas principales",
    "parts": [
      { "id": "base", "name": "Base", "material": "pla", "geometry": { "shapes": [{ "type": "box", "size": [60, 40, 12], "position": [0, 0, 6] }] } },
      { "id": "brazo", "name": "Brazo", "material": "pla", "geometry": { "shapes": [{ "type": "box", "size": [16, 14, 70], "position": [0, 0, 54] }] } }
    ],
    "joints": [
      { "id": "j_brazo", "name": "Articulación del brazo", "part": "brazo", "parent": "base", "pivot": [0, 0, 19], "axis": "y", "min": -60, "max": 90, "value": 0 }
    ]
  },
  "electronics": {
    "components": [
      { "id": "uno", "kind": "arduino_uno", "name": "Arduino UNO", "position": [-55, 60, 40] },
      { "id": "servo1", "kind": "servo_mg996", "name": "Servo MG996R", "position": [35, -30, 35] },
      { "id": "power", "kind": "power_5v", "name": "Fuente 6V 3A", "position": [65, 60, 40], "props": { "voltage": 6, "currentA": 3 } },
      { "id": "switch", "kind": "switch", "name": "Interruptor", "position": [20, 90, 40] },
      { "id": "fuse", "kind": "fuse", "name": "Fusible 3A", "position": [45, 90, 40] }
    ],
    "wires": [
      { "a": "power:v+", "b": "switch:a", "net": "v+" },
      { "a": "switch:b", "b": "fuse:a", "net": "v+" },
      { "a": "fuse:b", "b": "servo1:v+", "net": "v+" },
      { "a": "servo1:gnd", "b": "power:v-", "net": "gnd" },
      { "a": "uno:gnd", "b": "power:v-", "net": "gnd" },
      { "a": "servo1:sig", "b": "uno:d9", "net": "servo_sig" }
    ]
  },
  "system": {
    "name": "Secuencia de ejemplo",
    "notes": "supuestos de movimiento",
    "keyframes": [
      { "time": 0, "jointId": "j_brazo", "value": 0 },
      { "time": 1, "jointId": "j_brazo", "value": 55 },
      { "time": 2, "jointId": "j_brazo", "value": -25 },
      { "time": 3, "jointId": "j_brazo", "value": 0 }
    ]
  }
}

No agregues texto fuera del bloque JSON salvo la lista breve de archivos .stl.`;
}

export function buildIterationPrompt(options: IterationPromptOptions = {}): string {
  const project = options.project;
  const change =
    options.change?.trim() ||
    'corrige los errores activos sin cambiar la estructura general del proyecto';

  const partLines = project?.parts.length
    ? project.parts
        .map(
          (p) =>
            `- id "${p.id}" · ${p.name} · material ${p.material} · bbox ${p.metrics.bboxMin.map((n) => n.toFixed(0)).join(',')} → ${p.metrics.bboxMax.map((n) => n.toFixed(0)).join(',')} · transform pos ${p.transform.position.join(',')} rot ${p.transform.rotation.join(',')} scale ${p.transform.scale.join(',')}`,
        )
        .join('\n')
    : '- (sin piezas cargadas)';

  const jointLines = project?.joints.length
    ? project.joints
        .map(
          (j) => {
        const members = jointPartIds(j)
          .map((id) => project?.parts.find((p) => p.id === id)?.name ?? id)
          .join(', ');
        return `- id "${j.id}" · ${j.name} · pieza(s) [${members}] · padre ${j.parentId ?? 'mundo'} · pivote [${j.pivot.join(', ')}] · eje ${j.axis} · rango ${j.min}° a ${j.max}° · valor ${j.value}°`;
      },
        )
        .join('\n')
    : '- (sin joints)';

  const componentLines = project?.components.length
    ? project.components
        .map(
          (c) =>
            `- id "${c.id}" · ${c.name} · kind ${c.kind} · posición [${c.transform.position.join(', ')}]`,
        )
        .join('\n')
    : '- (sin componentes)';

  const wireLines = project?.wires.length
    ? project.wires.map((w) => `- ${w.a} → ${w.b} · net ${w.net}`).join('\n')
    : '- (sin cables)';

  const frameLines = project?.sequence.length
    ? project.sequence
        .map((k) => `- t=${k.time}s · joint "${k.jointId}" = ${k.value}°`)
        .join('\n')
    : '- (sin keyframes)';

  const powerLines = (options.powerChecks ?? []).length
    ? (options.powerChecks ?? [])
        .map((c) => `- [${c.level === 'error' ? 'ERROR' : 'AVISO'}] ${c.message}`)
        .join('\n')
    : '- Sin errores de alimentación.';

  const collisionLines = options.collisions?.events.length
    ? options.collisions.events
        .map((e) => {
          const angles = Object.entries(e.jointAngles)
            .map(([id, deg]) => `${id}=${deg.toFixed(0)}°`)
            .join(' ');
          return `- "${e.aName}" (${e.a}) choca con "${e.bName}" (${e.b}) desde t=${e.firstTime.toFixed(2)}s (penetración máx. ${e.maxPenetrationMm.toFixed(1)} mm; ángulos: ${angles})`;
        })
        .join('\n')
    : '- Sin colisiones detectadas en el barrido de la secuencia.';

  const bedLines = (options.bedIssues ?? []).length
    ? (options.bedIssues ?? [])
        .map((b) => {
          const size = b.sizeMm ? ` · ${b.sizeMm.map((n) => n.toFixed(0)).join('×')} mm` : '';
          const overflow = b.overflowMm
            ? ` · excede ${b.overflowMm.map((n) => n.toFixed(0)).join('×')} mm`
            : '';
          const state =
            b.status === 'fits' ? 'cabe' : b.status === 'rotated' ? 'requiere rotar 90°' : 'excede la cama';
          return `- ${b.name} (${b.material})${size}: ${state}${overflow}`;
        })
        .join('\n')
    : '- Sin problemas de cama detectados.';

  return `Actúa como ingeniero de robótica iterando un gemelo digital en RoboBench. Quiero este cambio: ${change}

## Estado actual del proyecto
### Piezas
${partLines}

### Joints
${jointLines}

### Componentes electrónicos
${componentLines}

### Cables
${wireLines}

### Secuencia (keyframes)
${frameLines}

### Errores activos
#### Alimentación
${powerLines}

#### Colisiones cinemáticas (${options.collisions ? `${options.collisions.events.length} evento(s)` : 'sin analizar'})
${collisionLines}

#### Validación de cama${options.printerName ? ` (${options.printerName})` : ''}
${bedLines}

## Formato de respuesta (obligatorio)
- Si el cambio es de geometría de una pieza: devuelve SOLO ese archivo .stl corregido en mm con Z arriba.
- Si el cambio es de parámetros (materiales, joints, electrónica o secuencia): devuelve SOLO un bloque \`\`\`json con las claves de bundle.json que cambian: { "assembly"?: {...}, "electronics"?: {...}, "system"?: {...} }.
- Si devuelves "assembly", incluye partes y joints completos (no solo el fragmento) para poder reaplicarlos; conserva los ids existentes.
- Si devuelves "electronics", respeta los pines exactos del Arduino (d9, d10, d11) y la fuente externa 6V con fusible, interruptor y GND común.
- No agregues texto fuera del bloque JSON salvo una nota breve de qué cambió.`;
}

export function buildElectronicsPrompt(options: ElectronicsPromptOptions = {}): string {
  const goal =
    options.goal?.trim() ||
    'un servo MG996R que debe alimentarse de forma externa y recibir señal PWM del Arduino';

  const componentLines = Object.entries(COMPONENT_PRESETS)
    .map(([kind, preset]) => {
      const pins = preset.pins.map((pin) => `${pin.id} (${pin.label}, ${pin.role})`).join(', ');
      const current =
        preset.props.currentA !== undefined ? `, consumo ${preset.props.currentA} A` : '';
      return `- ${kind} — ${preset.name}: pines ${pins}${current}`;
    })
    .join('\n');

  return `Actúa como ingeniero electrónico. Diseña el cableado de ${goal} para RoboBench usando SOLO los componentes y pines permitidos.

## Componentes permitidos (kind exacto y pines exactos)
${componentLines}

## Reglas eléctricas obligatorias
- Los servos (servo_mg996, servo_mg90) deben alimentarse desde una fuente externa power_5v (V+ y GND); nunca desde el pin 5V del Arduino.
- La señal de los servos va a un pin PWM del Arduino (d9, d10 o d11), nunca a 5V/GND.
- Coloca una fuente power_5v con corriente (props.currentA) mayor o igual a la suma de consumos de los servos; usa props.voltage 6 para servos MG996R/MG90S.
- Incluye fusible (fuse) e interruptor (switch) en serie en la línea V+ de la fuente hacia los servos: power_5v:v+ → switch:a, switch:b → fuse:a, fuse:b → servo:v+.
- Todos los GND deben compartir masa con power_5v:v- (todos los componentes con pin gnd conectados al mismo neto).
- Si hay potenciómetro u otro sensor, aliméntalo desde 5V/GND del Arduino y su señal a una entrada analógica/digital disponible; no inventes pines fuera de esta lista.
- Cada componente debe tener un id único (letras, números, _ o -); los cables referencian pines como "id:pin" (ej. "servo1:v+").
- Posiciones en milímetros [x, y, z] aproximadas para que los componentes no se solapen.

## Salida
Responde ÚNICAMENTE con un bloque \`\`\`json que contenga electronics.json válido para RoboBench:

{
  "components": [
    { "id": "uno", "kind": "arduino_uno", "name": "Arduino UNO", "position": [-55, 60, 40] },
    { "id": "servo1", "kind": "servo_mg996", "name": "Servo MG996R", "position": [35, -30, 35] },
    { "id": "power", "kind": "power_5v", "name": "Fuente 6V 3A", "position": [65, 60, 40], "props": { "voltage": 6, "currentA": 3 } },
    { "id": "switch", "kind": "switch", "name": "Interruptor", "position": [20, 90, 40] },
    { "id": "fuse", "kind": "fuse", "name": "Fusible 3A", "position": [45, 90, 40] }
  ],
  "wires": [
    { "a": "power:v+", "b": "switch:a", "net": "v+" },
    { "a": "switch:b", "b": "fuse:a", "net": "v+" },
    { "a": "fuse:b", "b": "servo1:v+", "net": "v+" },
    { "a": "servo1:gnd", "b": "power:v-", "net": "gnd" },
    { "a": "uno:gnd", "b": "power:v-", "net": "gnd" },
    { "a": "servo1:sig", "b": "uno:d9", "net": "servo_sig" }
  ]
}

No agregues texto fuera del bloque JSON ni componentes que no estén en la lista permitida.`;
}

export function buildSystemPrompt(options: SystemPromptOptions = {}): string {
  const goal =
    options.goal?.trim() ||
    'mover el mecanismo con una secuencia suave de ida y vuelta que respete los límites de cada joint';
  const joints = options.joints ?? [];
  const parts = options.parts ?? [];
  const components = options.components ?? [];

  const jointLines = joints.length
    ? joints
        .map((joint) => {
          const partName = parts.find((p) => p.id === joint.partId)?.name ?? joint.partId;
          return `- jointId: "${joint.id}" — nombre: "${joint.name}" — pieza: "${partName}" — rango: ${joint.min}° a ${joint.max}°`;
        })
        .join('\n')
    : '- (El proyecto aún no tiene joints: primero importa los STL y crea los joints o importa assembly.json.)';

  const componentLines = components.length
    ? components.map((c) => `- ${c.id}: ${c.name} (${c.kind})`).join('\n')
    : '- (Sin componentes electrónicos cargados todavía.)';

  return `Actúa como ingeniero de robótica y programador de movimiento. Define la relación pieza ↔ joint ↔ servo y la secuencia de keyframes para ${goal} en RoboBench.

## Contexto actual del proyecto
### Joints existentes
${jointLines}

### Componentes electrónicos existentes
${componentLines}

## Reglas
- Usa exactamente los jointId existentes (o su nombre) cuando el proyecto ya tenga joints; no inventes identificadores nuevos si ya existen.
- Cada servo debe corresponder a un joint con una relación clara; si falta un servo o una pieza, indícalo en la tabla y en "notes".
- Los valores de cada keyframe están en grados y deben quedar dentro del rango [min, max] de su joint.
- "time" está en segundos, es >= 0 y crece de forma ordenada; incluye un keyframe inicial en time 0 para cada joint que se mueva y transiciones suaves.
- "jointId" en system.json puede ser el id o el nombre del joint; usa el id si aparece en la lista.

## Salida
1) Una tabla markdown breve: | Pieza | Joint | Servo/componente | Rango | Movimiento |
2) Un bloque \`\`\`json con system.json válido para RoboBench:

{
  "name": "Secuencia de ejemplo",
  "notes": "supuestos de movimiento",
  "keyframes": [
    { "time": 0, "jointId": "j_brazo", "value": 0 },
    { "time": 1, "jointId": "j_brazo", "value": 55 },
    { "time": 2, "jointId": "j_brazo", "value": -25 },
    { "time": 3, "jointId": "j_brazo", "value": 0 }
  ]
}

Si no hay joints en el proyecto, propón primero los nombres de joint en la tabla y usa esos nombres en "jointId" para que el usuario los cree con assembly.json antes de importar la secuencia.`;
}

export function buildPrinterPrompt(options: PrinterPromptOptions = {}): string {
  const query =
    options.query?.trim() ||
    'una impresora 3D FDM doméstica estándar (si no doy modelo, usa valores típicos y anótalo como ejemplo)';

  return `Convierte esta impresora en un printer.json válido para RoboBench: "${query}".

## Reglas
- Devuelve un perfil de impresora 3D FDM con unidades en milímetros (mm), grados Celsius (°C) y milímetros por segundo (mm/s).
- "kinematics" debe ser exactamente uno de: "cartesiana-bed-slinger", "corexy" o "cantilever".
- "buildVolumeMm" y "frameMm" son [X, Y, Z]. frameMm son dimensiones externas aproximadas del marco y deben ser mayores o iguales a buildVolumeMm en cada eje.
- Si el usuario pega una ficha técnica, respeta sus números. Si falta un dato, usa un valor típico prudente y dilo en "notes" (no inventes prestaciones que no conozcas).
- "nozzleMm" típico 0.4 (rango 0.1–2); "maxNozzleC" típico 250 (100–500); "maxBedC" típico 100 (0–200); "maxSpeedMmS" típico 150 (1–1000).

## Salida
Responde ÚNICAMENTE con un bloque \`\`\`json que contenga printer.json con este esquema exacto:

{
  "name": "Nombre de la impresora",
  "kinematics": "cartesiana-bed-slinger",
  "buildVolumeMm": [220, 220, 250],
  "frameMm": [440, 340, 480],
  "nozzleMm": 0.4,
  "maxNozzleC": 250,
  "maxBedC": 100,
  "maxSpeedMmS": 150,
  "notes": "fuente de los datos o valores estimados"
}

No agregues texto fuera del bloque JSON.`;
}
