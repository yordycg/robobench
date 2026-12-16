# RoboBench

**Mesa de trabajo offline para ensamblar, entender y fabricar mecanismos robóticos.** Importa piezas STL, asígnales articulaciones, conecta la electrónica, reproduce un movimiento y prepara la impresión 3D — todo en tu equipo, sin cuentas y sin subir archivos.

[![Última versión](https://img.shields.io/github/v/release/yordycg/robotbench?label=release)](https://github.com/yordycg/robotbench/releases/latest)
[![Licencia MIT](https://img.shields.io/badge/licencia-MIT-informational.svg)](LICENSE)

![RoboBench mostrando el ejemplo guiado](docs/screenshots/robobench.png)

## Descargar y abrir (sin saber Git)

### Windows 10/11 (64 bits)

Elige una opción en la [página de releases](https://github.com/yordycg/robotbench/releases/latest):

| Opción | Archivo | Ideal si… |
|---|---|---|
| **Instalador** | [RoboBench_setup_x64.exe](https://github.com/yordycg/robotbench/releases/latest/download/RoboBench_setup_x64.exe) | Quieres RoboBench en el menú Inicio y en el escritorio. |
| **Instalador MSI** | [RoboBench_x64.msi](https://github.com/yordycg/robotbench/releases/latest/download/RoboBench_x64.msi) | Administras equipos con Windows Installer. |
| **Portable** | [RoboBench.html](https://github.com/yordycg/robotbench/releases/latest/download/RoboBench.html) | No quieres instalar nada: descarga y haz doble clic. |

> **Nota sobre Windows:** los instaladores de esta versión **no tienen firma de código comercial**, así que SmartScreen puede mostrar “Windows protegió tu PC”. Solo continúa si descargaste el archivo desde este repositorio oficial (`yordycg/robotbench`). El HTML portable funciona igual en Chrome, Edge o Firefox, con o sin internet.
>
> **Linux** todavía no tiene instalador nativo; está en el [roadmap](ROADMAP.md). Mientras tanto puedes usar `RoboBench.html` en cualquier navegador.

### Primeros 3 minutos

1. Abre RoboBench. Si no tienes archivos propios, pulsa **Cargar ejemplo guiado**: trae 2 piezas, 1 joint, servo MG996R, Arduino, fuente externa, fusible, interruptor, cables y una secuencia de 3 s.
2. Revisa las piezas en el panel izquierdo y el inspector derecho: material, escala, posición y masa.
3. Pulsa **Sistema** arriba y luego **Play** en la barra inferior para ver moverse el mecanismo.
4. Entra a **Fabricación** para ver si las piezas caben en tu impresora, laminar a G-code o exportar BOM/STL.
5. Guarda tu proyecto con **Guardar** (`.roboproj`) o pulsa **?** en la cabecera para ver la ayuda completa.

### ¿Quieres crear las piezas con IA?

1. Pulsa **Prompt Kit** en la cabecera.
2. Elige una pestaña — **Modelo**, **Electricidad**, **Sistema** o **Impresoras** —, completa el campo opcional y pulsa **Copiar prompt**.
3. Pega el prompt en ChatGPT, Claude, Gemini o tu IA preferida.
4. Copia el bloque JSON de la respuesta y pégalo en **Pegar / Importar JSON** dentro de la misma pestaña.
5. Para **Modelo**, importa primero los `.stl` que generó la IA y luego pega `assembly.json`; si faltan STL, el ensamblaje queda pendiente y se aplica solo al importarlos.

Guía completa y solución de problemas: [`docs/prompts-guide.md`](docs/prompts-guide.md).

## Qué es

- Un **visor y ensamblador genérico de STL**: sirve para un brazo, una pinza, una pata, un mecanismo de cualquier proyecto.
- Una **herramienta de análisis de malla**: volumen, área, caja envolvente, centro de masa aproximado, malla cerrada y masa según material/densidad.
- Un **editor de articulaciones**: joints de revolución con pieza padre, pivote en coordenadas del mundo, eje X/Y/Z, rango mín/máx y clave de ángulo.
- Una **maqueta electrónica 3D**: componentes con pines (potencia, GND, señal, PWM), cables por red y chequeo de alimentación.
- Un **simulador de comportamiento**: timeline con keyframes, reproducción, loop y auto-key.
- Un **taller de fabricación**: perfiles de impresora 3D, validación de volumen de cama, laminado aproximado STL → G-code, visor de G-code por capas, BOM CSV, exportación STL y captura PNG.

## Qué no es

- No es un CAD paramétrico: no edita geometría; importa STL y transforma piezas. Modela en `build123d`, FreeCAD, Fusion u otro CAD.
- No es un ECAD: no diseña PCB ni ejecuta ERC/DRC. La electrónica es componente + pin + red.
- No es un simulador de firmware: los keyframes simulan movimiento; no ejecutan Arduino.
- No es un laminador de producción: el G-code es aproximado para validar el flujo; para imprimir en serio usa Cura, PrusaSlicer u OrcaSlicer.
- No tiene backend ni cuentas: cada proyecto es un archivo `.roboproj` y el autoguardado vive en tu navegador.

## Funciones

| Modo | Para qué sirve |
|---|---|
| **Modelo** | Importar STL (drag & drop o botón), analizar, escalar, cambiar material/color y crear joints. |
| **Electrónica** | Agregar Arduino UNO, servos MG996R/MG90S, fuente 5–6 V, fusible, interruptor y potenciómetro; conectar cables y ver chequeos. |
| **Sistema** | Vista integrada de mecánica + electrónica + cables, con timeline por joint, keyframes y reproducción. |
| **Fabricación** | Perfiles de impresora, validación de cama, parámetros de impresión, G-code, BOM, STL y captura. |

Detalles que conviene conocer:

- **Ejemplo guiado embebido** para probar sin tener archivos propios.
- **Deshacer / rehacer** con historial y aviso con botón **Deshacer**.
- **Tema claro / oscuro** persistente.
- **Autoguardado** en el navegador; sigue disponible al recargar.
- **Ayuda en pestañas**: Primeros pasos, Conceptos básicos y Atajos.
- **Proyectos `.roboproj`** autocontenidos (los STL viajan en base64 dentro del JSON). Se pueden abrir proyectos antiguos `.hl1proj`.
- **Importación validada**: los JSON del Prompt Kit se rechazan con un mensaje claro si tienen un componente, pin o joint inexistente.

## Privacidad y offline

- La app **no envía datos** a ningún servidor: no hay cuentas, analítica ni telemetría.
- El proyecto se guarda en `localStorage` de tu navegador y en archivos `.roboproj` que tú controlas.
- El **Prompt Kit** solo copia texto al portapapeles; tú decides en qué IA pegarlo. No pegues información confidencial, datos personales ni material con derechos de autor en servicios de IA que puedan entrenar con tus datos.
- El archivo `RoboBench.html` incluye JS, CSS y fuentes: funciona con doble clic y sin internet.

## Para desarrolladores

Requisitos: **Node.js 22 LTS** (o 20.19+) y npm. Para la app de escritorio, Rust y Tauri v2 (ver más abajo).

```bash
git clone https://github.com/yordycg/robotbench.git
cd robobench
npm ci
npm run dev          # http://localhost:5173
npm test             # Vitest
npm run check        # svelte-check
npm run build        # dist/ estático
npm run build:single # regenera RoboBench.html (un solo archivo offline)
```

Smoke test de interfaz (requiere el preview corriendo y Chromium/Chrome):

```bash
npm run build
npm run preview -- --host 127.0.0.1 --port 4173
npm run test:e2e     # en otra terminal; opcional CHROME_PATH=/ruta/a/chrome
```

### App de escritorio (Windows)

La app de escritorio usa **Tauri v2** y vive en `src-tauri/`. Los builds de Windows se generan en GitHub Actions al publicar un tag `v*` (ver `.github/workflows/release.yml`). En una máquina Windows con Rust:

```powershell
npm ci
npm run tauri:build
```

### Estructura

```text
.
├── index.html                  entrada Vite
├── RoboBench.html              build único offline (doble clic)
├── src/
│   ├── App.svelte              UI, modos, estado del proyecto e importadores
│   ├── app.css
│   └── lib/
│       ├── WorkbenchViewport.svelte  escena Three.js: STL, joints, cables, impresora, G-code
│       ├── model.ts            contrato de datos y librería de componentes
│       ├── analysis.ts         métricas, joints, interpolación y chequeo de potencia
│       ├── project2.ts         proyecto .roboproj v2
│       ├── contracts.ts        importadores assembly/electronics/system
│       ├── prompts.ts          plantillas del Prompt Kit
│       ├── PromptKitModal.svelte
│       ├── starter.ts          ejemplo guiado embebido
│       ├── printers.ts         perfiles de impresora y parseo de printer.json
│       ├── gcode.ts            parser y estadísticas de G-code
│       ├── slicer.ts           laminado aproximado STL → G-code
│       ├── electronics3d.ts    mallas 3D de componentes
│       ├── FabricationPanel.svelte
│       └── TimelinePanel.svelte
├── tests/                      Vitest
├── scripts/                    copia del HTML único y smoke test
├── docs/                       guía del Prompt Kit, capturas
├── src-tauri/                  app de escritorio Tauri v2
└── .github/workflows/          CI y releases (Windows + portable HTML)
```

## Documentación

- [`docs/prompts-guide.md`](docs/prompts-guide.md) — cómo usar los 4 prompts con IA y qué espera cada JSON.
- [`ROADMAP.md`](ROADMAP.md) — próximos pasos, incluyendo Linux nativo.
- [`LICENSE`](LICENSE) — MIT.

## Licencia

MIT. Puedes usar, modificar y compartir RoboBench, incluyendo proyectos personales o comerciales, conservando el aviso de copyright.
