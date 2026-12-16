# RoboBench — mesa de trabajo para ensambles robóticos

> **Qué es:** una plataforma offline para importar STL de cualquier proyecto robótico, analizarlos, ensamblarlos con joints, agregar electrónica 3D, conectar cables, reproducir una secuencia de movimiento y preparar la fabricación (BOM, STL, impresora 3D y G-code). No está atada a un pie, un dedo ni a un modelo de ejemplo.
>
> **Qué no es:** un CAD paramétrico, un ECAD ni un simulador de firmware. La geometría se modela en `build123d`/FreeCAD; el PCB en KiCad; el firmware real en Arduino/Wokwi. RoboBench integra, valida y visualiza.

## Abrir sin comandos

Doble clic en [`RoboBench.html`](RoboBench.html). Es un solo archivo offline: JS, CSS y fuentes embebidas. No necesita servidor, `npm` ni internet. Se importan los STL desde el disco.

La cabecera tiene **tema claro/oscuro**. El proyecto se **autoguarda** en el navegador (localStorage) y se restaura al volver a abrir; conviene guardar el `.hl1proj` para compartirlo.

## Inicio rápido

1. Sin piezas cargadas, el visor ofrece tres caminos: **Cargar ejemplo guiado**, **Importar STL** o **Abrir Prompt Kit (crear con IA)**.
2. El **ejemplo guiado** trae 2 piezas, 1 joint, servo MG996R, Arduino, fuente externa, fusible, interruptor, cables y una secuencia de 3 s para probar la app en un clic.
3. El botón **Prompt Kit** de la cabecera genera e importa JSON hechos con IA (ver abajo).
4. El botón **?** abre la ayuda con pestañas **Primeros pasos**, **Conceptos básicos** y **Atajos**.

## Prompt Kit

Cuatro pestañas con campos rápidos, botón **Copiar prompt** y **Pegar / Importar JSON**:

| Pestaña | Prompt | JSON que importa |
|---|---|---|
| **Modelo** | Pide piezas en mm, Z arriba, malla cerrada y un STL por eslabón móvil | `assembly.json` con partes, materiales, transformaciones y joints |
| **Electricidad** | Restringe a los 7 componentes y pines reales de RoboBench | `electronics.json` con `components` y `wires` |
| **Sistema** | Pide la relación pieza ↔ joint ↔ servo y los keyframes | `system.json` con `keyframes` (`time`, `jointId`, `value`) |
| **Impresoras** | Convierte un nombre o ficha técnica en un perfil de impresora | `printer.json` guardado en la librería local |

### Contratos JSON

**`assembly.json`** — se aplica a las piezas que coincidan por `id`, `file` o `name`; si faltan STL, queda pendiente y se aplica al importarlos.

```json
{
  "name": "Mecanismo",
  "notes": "supuestos",
  "parts": [
    { "id": "base", "file": "base.stl", "name": "Base", "material": "pla",
      "transform": { "position": [0, 0, 0], "rotation": [0, 0, 0], "scale": [1, 1, 1] } }
  ],
  "joints": [
    { "id": "j1", "name": "Hombro", "part": "base", "parent": null,
      "pivot": [0, 0, 40], "axis": "y", "min": -60, "max": 90, "value": 0 }
  ]
}
```

Materiales: `pla`, `petg`, `tpu`, `pvc`, `steel`, `aluminum`. Pivotes en coordenadas del mundo en reposo; ángulos en grados.

**`electronics.json`** — referencia pines como `idComponente:pin`; reemplaza la electrónica actual.

```json
{
  "components": [
    { "id": "uno", "kind": "arduino_uno", "position": [-55, 60, 40] },
    { "id": "servo1", "kind": "servo_mg996", "position": [35, -30, 35] },
    { "id": "power", "kind": "power_5v", "props": { "voltage": 6, "currentA": 3 } }
  ],
  "wires": [
    { "a": "power:v+", "b": "servo1:v+", "net": "v+" },
    { "a": "servo1:gnd", "b": "power:v-", "net": "gnd" }
  ]
}
```

Kinds y pines: `arduino_uno` (`5v`, `gnd`, `d9`, `d10`, `d11`), `servo_mg996`/`servo_mg90` (`sig`, `v+`, `gnd`), `power_5v` (`v+`, `v-`), `fuse` (`a`, `b`), `switch` (`a`, `b`), `sensor_pot` (`v+`, `gnd`, `sig`).

**`system.json`** — reemplaza la secuencia de keyframes; `jointId` puede ser el id o el nombre de un joint existente.

```json
{
  "name": "Secuencia",
  "notes": "ida y vuelta",
  "keyframes": [
    { "time": 0, "jointId": "j1", "value": 0 },
    { "time": 1, "jointId": "j1", "value": 45 }
  ]
}
```

**`printer.json`** — perfil local de impresora 3D.

```json
{
  "name": "Prusa MK4S",
  "kinematics": "cartesiana-bed-slinger",
  "buildVolumeMm": [250, 210, 220],
  "frameMm": [500, 430, 470],
  "nozzleMm": 0.4,
  "maxNozzleC": 300,
  "maxBedC": 120,
  "maxSpeedMmS": 300,
  "notes": "datos de ficha"
}
```

Cinemáticas válidas: `cartesiana-bed-slinger` (alias `cartesian-bed-slinger`), `corexy`, `cantilever`.

## Modos

| Modo | Qué hace |
|---|---|
| **Modelo** | Piezas, análisis, transformación, material y joints. |
| **Electrónica** | Librería de componentes, inspector, cables y chequeo de potencia. |
| **Sistema** | Vista integrada de mecánica, electrónica y cables, timeline por joint y reproducción. |
| **Fabricación** | Perfiles de impresora, validación de cama, parámetros de impresión, laminado aproximado a G-code, visor/scrubber de G-code, BOM, STL y captura. |

## Qué analiza de verdad

Un STL es una malla, no un sólido paramétrico. RoboBench calcula:

- volumen, área, número de triángulos y bbox;
- centro de masa aproximado por tetraedros;
- si la malla es cerrada (aristas compartidas por dos caras);
- masa si defines material y densidad.

No infiere agujeros, rodamientos, tolerancias, ejes de articulación ni la función de una pieza. Eso se define con el usuario o viene del CAD. Si la malla está abierta, el volumen y la masa se marcan como aproximados.

## Electrónica

Se modela a nivel **componente + pin + red**, no a nivel de PCB:

- componentes con envolvente 3D y pines (potencia, GND, señal, PWM);
- cables como curvas entre pines;
- chequeo de potencia: servo alimentado desde el 5 V del Arduino, servo sin fuente externa, GND no común, consumo estimado vs. fuente y continuidad de fusible/interruptor en serie.

KiCad se puede integrar más adelante vía netlist/STEP; esta versión no edita ERC/DRC.

## Programa

Los keyframes son una **simulación de comportamiento**, no firmware:

- cada fila es tiempo + joint + valor;
- El timeline (playhead, scrubbing, diamantes arrastrables, `Play/Loop`, `+ Keyframe`, `Auto-key` y vista tabla) interpola y mueve el mecanismo y los cables;
- para ejecutar Arduino real, una versión futura integrará AVR8js o Wokwi.

## Fabricación

- Catálogo base de impresoras: Anet ET4 Pro, Creality Ender 3, Bambu Lab A1 Mini y CoreXY 250; se pueden crear o importar perfiles propios y quedan en localStorage.
- Validación de cama por pieza (`Cabe`, `Rotar 90°`, `Excede`).
- Laminado aproximado STL → G-code con filamento, capa, relleno, velocidad y temperaturas; también carga y reproduce `.gcode` externo por capas.
- BOM CSV, exportación de ensamble/pieza STL y captura PNG.

## Proyecto `.hl1proj`

JSON v2 con:

- piezas: STL en base64, material, densidad, transformación y métricas;
- joints: pieza, padre, pivote, eje, límites y valor;
- componentes, cables y red;
- secuencia de keyframes;
- nombre, autor y notas.

Es autocontenido: los STL viajan dentro del proyecto.

## Comandos

```bash
cd platform
npm install
npm run dev          # http://localhost:5173
npm run build        # dist/ estático
npm run build:single # regenera RoboBench.html
npm run preview      # sirve dist/
npm test             # Vitest
npm run check        # svelte-check
npm run test:e2e     # smoke test con Chromium (preview corriendo)
```

## Límites de esta versión

- No edita geometría paramétrica: importa STL y transforma.
- El laminado y el G-code son aproximados para validar el flujo, no reemplazan a Cura/PrusaSlicer.
- No ejecuta Arduino: la secuencia es de comportamiento.
- No hay física/URDF ni colisiones.
- No hay backend ni cuentas: cada proyecto es un archivo.
- Los joints son manuales; no se detectan ejes automáticamente.
- Las masas de componentes son estimadas y editables; las piezas usan material/densidad.

## Roadmap

1. **v1.3** — repositorio propio `robobench`, docs públicas, instalador Windows (`.exe`/`.msi`) y artifact portable `RoboBench.html`.
2. **Linux** — AppImage y `.deb` con Tauri v2.
3. **v2** — importar URDF/netlist KiCad, AVR8js/Wokwi, física, STEP y backend opcional.

## Estructura

```text
platform/
  RoboBench.html              app completa en un archivo (doble clic)
  src/
    App.svelte                UI, modos y estado del proyecto
    lib/WorkbenchViewport.svelte  escena Three.js, joints, componentes, cables, impresora y G-code
    lib/model.ts              contrato de datos y librería de componentes
    lib/analysis.ts           métricas, joints, interpolación y potencia
    lib/project2.ts           .hl1proj v2
    lib/contracts.ts          importadores assembly/electronics/system
    lib/prompts.ts            plantillas del Prompt Kit
    lib/PromptKitModal.svelte modal del Prompt Kit
    lib/starter.ts            ejemplo guiado embebido
    lib/printers.ts           perfiles de impresora y parseo de printer.json
    lib/gcode.ts              parser y estadísticas de G-code
    lib/slicer.ts             laminado aproximado STL → G-code
    lib/electronics3d.ts      mallas 3D de componentes
    lib/FabricationPanel.svelte  panel de Fabricación
    lib/TimelinePanel.svelte  timeline por joint
  scripts/                    copia del HTML único y smoke test
  tests/                      Vitest (contratos, prompt kit, starter, impresora, G-code...)
```
