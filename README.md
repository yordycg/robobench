# RoboBench

**Mesa de trabajo offline para ensamblar, entender y fabricar mecanismos robóticos.** Importa piezas STL, asígnales articulaciones, conecta la electrónica, reproduce un movimiento y prepara la impresión 3D — todo en tu equipo, sin cuentas y sin subir archivos.

[![Última versión](https://img.shields.io/github/v/release/yordycg/robobench?label=release)](https://github.com/yordycg/robobench/releases/latest)
[![Licencia MIT](https://img.shields.io/badge/licencia-MIT-informational.svg)](LICENSE)

![RoboBench mostrando el ejemplo guiado](docs/screenshots/robobench.png)

## Descargar y abrir (sin saber Git)

### Windows 10/11 (64 bits)

Elige una opción en la [página de releases](https://github.com/yordycg/robobench/releases/latest):

| Opción | Archivo | Ideal si… |
|---|---|---|
| **Instalador** | [RoboBench_setup_x64.exe](https://github.com/yordycg/robobench/releases/latest/download/RoboBench_setup_x64.exe) | Quieres RoboBench en el menú Inicio y en el escritorio. |
| **Instalador MSI** | [RoboBench_x64.msi](https://github.com/yordycg/robobench/releases/latest/download/RoboBench_x64.msi) | Administras equipos con Windows Installer. |
| **Portable** | [RoboBench.html](https://github.com/yordycg/robobench/releases/latest/download/RoboBench.html) | No quieres instalar nada: descarga y haz doble clic. |

> **Nota sobre Windows:** los instaladores de esta versión **no tienen firma de código comercial**, así que SmartScreen puede mostrar “Windows protegió tu PC”. Solo continúa si descargaste el archivo desde este repositorio oficial (`yordycg/robobench`). El HTML portable funciona igual en Chrome, Edge o Firefox, con o sin internet.
>
> **Linux** todavía no tiene instalador nativo; está en el [roadmap](ROADMAP.md). Mientras tanto puedes usar `RoboBench.html` en cualquier navegador.

### Primeros 3 minutos

1. Abre RoboBench. Si no tienes archivos propios, pulsa **Cargar ejemplo guiado**: trae 2 piezas, 1 joint, servo MG996R, Arduino, fuente externa, fusible, interruptor, cables y una secuencia de 3 s.
2. Revisa las piezas en el panel izquierdo y el inspector derecho: material, escala, posición y masa.
3. Pulsa **Sistema** arriba y luego **Play** en la barra inferior para ver moverse el mecanismo. Ahí mismo puedes analizar **colisiones cinemáticas** y copiar/descargar el sketch **Arduino `.ino`** generado.
4. Entra a **Fabricación** para ver si las piezas caben en tu impresora, laminar a G-code o exportar BOM/STL. Los materiales no imprimibles (PVC, acero, aluminio) se omiten por defecto; puedes laminar todas las imprimibles o solo la pieza seleccionada.
5. Guarda tu proyecto con **Guardar** (`.roboproj`) o pulsa **?** en la cabecera para ver la ayuda completa.

### ¿Quieres crear las piezas con IA?

1. Pulsa **Prompt Kit** en la cabecera. Con el proyecto vacío abre en **1ª Iteración (Todo en 1)**.
2. Para empezar de cero, usa **1ª Iteración**: pide a la IA un único `bundle.json` con `assembly`, `electronics` y `system`. Cada pieza puede traer una **receta geométrica** (`geometry.shapes`: box, cylinder, tube, sphere, torus en mm, Z arriba) y RoboBench genera los STL localmente, sin transferir archivos; también puedes pedir `.stl` separados. La app muestra un checklist (piezas, joints, componentes, keyframes) y aplica el bundle en orden. Si no quieres partir de cero, carga una **plantilla paramétrica base** (extremidad inferior 42 cm, pinza de 2 dedos o brazo de 2 eslabones) desde la misma pestaña.
3. Si prefieres ir por áreas, elige **Modelo**, **Electricidad**, **Sistema** o **Impresoras**, completa el campo opcional y pulsa **Copiar prompt**.
4. Pega el prompt en ChatGPT, Claude, Gemini o tu IA preferida.
5. Copia el bloque JSON de la respuesta y pégalo en **Pegar / Importar JSON** dentro de la misma pestaña.
6. Para iterar sobre lo que ya tienes (arreglar un choque, un error de alimentación o una pieza que no cabe), escribe el cambio en **Iterar con la IA (contexto + errores)** y pulsa **Copiar contexto + errores**: la IA recibe el estado del proyecto y los errores activos, y devuelve solo el parche JSON o el STL corregido. En **Modelo** puedes sustituir un STL con **Reemplazar STL** sin perder el id, material, joints ni keyframes.

Guía completa y solución de problemas: [`docs/prompts-guide.md`](docs/prompts-guide.md).

## Qué es

- Un **visor y ensamblador genérico de STL**: sirve para un brazo, una pinza, una pata, un mecanismo de cualquier proyecto.
- Una **herramienta de análisis de malla**: volumen, área, caja envolvente, centro de masa aproximado, malla cerrada y masa según material/densidad.
- Un **editor de articulaciones**: joints de revolución con pieza padre, pivote en coordenadas del mundo, eje X/Y/Z, rango mín/máx y clave de ángulo.
- Una **maqueta electrónica 3D**: componentes con pines (potencia, GND, señal, PWM), cables por red y chequeo de alimentación.
- Un **simulador de comportamiento**: timeline con keyframes, reproducción, loop y auto-key.
- Un **analizador de colisiones cinemáticas**: cajas orientadas en movimiento, barrido de la secuencia con tiempo y ángulos, y resaltado de piezas en conflicto. Un joint puede mover un **grupo rígido de varias piezas** (`parts`), que no chocan entre sí; las articulaciones se marcan con un aro/eje naranja en el visor.
- Un **generador de sketch Arduino `.ino`**: servos, pines PWM, límites del joint y keyframes interpolados, listo para copiar o descargar.
- Un **taller de fabricación**: perfiles de impresora 3D, validación de volumen de cama, laminado aproximado STL → G-code, visor de G-code por capas, BOM CSV, exportación STL y captura PNG.

## Qué no es

- No es un CAD paramétrico: no edita geometría; importa STL y transforma piezas. Modela en `build123d`, FreeCAD, Fusion u otro CAD.
- No es un ECAD: no diseña PCB ni ejecuta ERC/DRC. La electrónica es componente + pin + red.
- No es un simulador de firmware: los keyframes simulan movimiento y el `.ino` es un sketch generado; no ejecuta Arduino en el navegador.
- Las colisiones usan cajas orientadas (OBB), no física ni malla triángulo a triángulo.
- No es un laminador de producción: el G-code es aproximado para validar el flujo; para imprimir en serio usa Cura, PrusaSlicer u OrcaSlicer.
- No tiene backend ni cuentas: cada proyecto es un archivo `.roboproj` y el autoguardado vive en tu navegador.

## Funciones

| Modo | Para qué sirve |
|---|---|
| **Modelo** | Importar STL (drag & drop o botón), analizar, escalar, cambiar material/color, crear joints y reemplazar un STL en sitio. |
| **Electrónica** | Agregar Arduino UNO, servos MG996R/MG90S, fuente 5–6 V, fusible, interruptor y potenciómetro; conectar cables, ver chequeos y exportar `.ino`. |
| **Sistema** | Vista integrada de mecánica + electrónica + cables, timeline por joint, keyframes, reproducción, colisiones cinemáticas y exportación `.ino`. |
| **Fabricación** | Perfiles de impresora, validación de cama (omite PVC/acero/aluminio por defecto), parámetros de impresión, G-code, BOM, STL y captura. |

Detalles que conviene conocer:

- **Ejemplo guiado embebido** para probar sin tener archivos propios.
- **Paquete real y fiel Módulo E + F** en `examples/modulo-e-f/` (23 STL: pelvis, brackets de bisagra en el eslabón padre, tambores/pines en el hijo, unión en U, clips, codo y unión en T, talón, puntera, varilla y tubos; `bundle.json` con receta `geometry.shapes`, 4 joints con grupos rígidos, Arduino Pin ~11 y bus 6V) para probar el flujo completo o generar la geometría solo con el JSON.
- **Articulaciones que no se separan**: bracket en el eslabón padre + tambor/pin en el hijo; los servos de rodilla/tobillo se montan en el joint anterior (`jointId`) y los cables forman un arnés de tubos que recorre la cadena de joints entre extremos, con carriles por red y anclas recalculadas en cada pose.
- **Fabricación por pieza**: las piezas imprimibles se acomodan en filas separadas sobre la cama y el relleno usa líneas de barrido recortadas contra los contornos reales de cada capa de cada pieza (regla par-impar), mostrando siluetas y huecos sin cruzar entre piezas.
- **Prompt Kit 1ª Iteración (Todo en 1)** con `bundle.json`, receta geométrica o STL, plantillas paramétricas base, checklist de progreso y prompt de iteración con contexto + errores.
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
git clone https://github.com/yordycg/robobench.git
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
│       ├── analysis.ts         métricas, joints, interpolación, potencia y colisiones OBB
│       ├── project2.ts         proyecto .roboproj v2
│       ├── contracts.ts        importadores bundle/assembly/electronics/system
│       ├── geometry.ts         parser y generador local de STL desde geometry.shapes
│       ├── templates.ts        plantillas paramétricas base (extremidad, pinza, brazo)
│       ├── prompts.ts          plantillas del Prompt Kit y prompt de iteración
│       ├── PromptKitModal.svelte
│       ├── arduino.ts          generador de sketch Arduino (.ino)
│       ├── ArduinoPanel.svelte vista previa/copia/descarga del .ino
│       ├── starter.ts          ejemplo guiado embebido
│       ├── printers.ts         perfiles de impresora y parseo de printer.json
│       ├── gcode.ts            parser y estadísticas de G-code
│       ├── slicer.ts           laminado aproximado STL → G-code
│       ├── electronics3d.ts    mallas 3D de componentes
│       ├── FabricationPanel.svelte
│       └── TimelinePanel.svelte
├── tests/                      Vitest
├── examples/modulo-e-f/        paquete fiel Módulo E+F (23 STL + bundle.json con receta)
├── scripts/                    copia del HTML único, ejemplo Módulo E+F y smoke test
├── docs/                       guía del Prompt Kit, capturas
├── src-tauri/                  app de escritorio Tauri v2
└── .github/workflows/          CI y releases (Windows + portable HTML)
```

## Documentación

- [`docs/prompts-guide.md`](docs/prompts-guide.md) — cómo usar los 5 prompts con IA, `bundle.json`, iteración y qué espera cada JSON.
- [`ROADMAP.md`](ROADMAP.md) — próximos pasos, incluyendo Linux nativo.
- [`LICENSE`](LICENSE) — MIT.

## Licencia

MIT. Puedes usar, modificar y compartir RoboBench, incluyendo proyectos personales o comerciales, conservando el aviso de copyright.
