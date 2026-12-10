# HL1 Platform — ensamble 3D del humanoide

> **Qué es:** una aplicación web offline para ensamblar, medir y documentar los módulos del humanoide de 1 m. La v1 trae los tres esqueletos del Módulo F (P1, P2 y P3) y está pensada para que cada compañero cargue sus propios STL, agregue componentes y guarde su proyecto.
>
> **Qué no es:** un CAD paramétrico ni el gemelo digital completo. La geometría final vive en `build123d`/FreeCAD; la plataforma es la interfaz de ensamble y de ingeniería.

## Abrir sin comandos

Doble clic en [`HL1_platform.html`](HL1_platform.html). Es **un solo archivo**: JS, CSS y los 60 STL van embebidos. Funciona bajo `file://`, sin servidor, sin `npm` y sin internet. Los comandos de abajo son solo para desarrollar o regenerar el HTML.

## Diseño de la interfaz

Brief: **mesa de trabajo técnica**, no dashboard SaaS. El visor 3D es el protagonista; el chrome es papel frío, grafito y un solo acento naranja de seguridad, con la densidad de una herramienta CAD/EDA.

- **Tipografía:** IBM Plex Sans para la UI e IBM Plex Mono para medidas, masas y datos. Nada de Inter.
- **Paleta:** papel `#eceef0`, panel `#ffffff`, tinta `#1b1f23`, regla `#d3d8dc`, acento `#e8590c`; visor `#171a1e`.
- **Layout:** barra de proyecto, franja de modos, tres paneles (ledger de piezas, visor, ficha técnica) y barra de estado. Sin tarjetas ni sombras en el chrome.
- **Reglas:** radios de 2 px, reglas de 1 px, iconos de línea, un solo acento, movimiento solo como respuesta a una acción, foco visible.
- **Paleta 3D de visualización:** PVC gris, impresos azul petróleo, servos tan, acero claro, bielas ocre. Es solo de pantalla; los colores del CAD no cambian.

La guía usada es **`frontend-design` de Anthropic**, la skill de diseño más adoptada para agentes: exige un brief específico, tipografía deliberada y evitar los tells de UI generada (gradientes, glass, tarjetas idénticas, mayúsculas de etiqueta, cian/púrpura). También se revisó `web-design-guidelines` de Vercel para foco, contraste y semántica.

## Stack

- **Vite + TypeScript + Svelte 5 + Three.js**.
- Sin backend: los proyectos se guardan como archivo `.hl1proj`.
- Sin CDNs: Three.js y las mallas se sirven desde el propio build.
- Fuente de verdad del CAD: [`../learning/exercises/w3-c1/foot/skeleton_cad.py`](../learning/exercises/w3-c1/foot/skeleton_cad.py).

## Comandos

```bash
cd platform
npm install
npm run dev          # desarrollo en http://localhost:5173
npm run build        # build estático en dist/
npm run build:single # regenera HL1_platform.html (un solo archivo)
npm run preview      # sirve dist/ en http://localhost:4173
npm test             # tests de proyecto y modelos
npm run check        # svelte-check (TypeScript)
npm run test:e2e     # smoke test con Chromium (requiere preview corriendo)
```

Para regenerar las mallas desde el CAD:

```bash
uv run python platform/scripts/export_models.py
```

Requiere `build123d` (el `uv` del repo) y escribe en `platform/public/models/`.

## Flujo de datos

```text
skeleton_cad.py (build123d)
        │
        ▼
export_models.py  ──►  public/models/P1|P2|P3/*.stl
        │              public/models/models.json
        ▼
Plataforma (Svelte + Three.js)
        │
        ├─ proyecto.hl1proj  (JSON + STL importados en base64)
        ├─ STL por pieza/ensamble
        └─ captura PNG
```

`models.json` trae por pieza: grupo (`foot`/`toe`/`fixed`), color, masa, bbox, CoM, vector de despiece y archivo STL. Por modelo: ejes de tobillo/puntera, masa del módulo, masa total CAD, CoM, τ estimado y enlaces (biela/elástico).

## Modelo de ejemplo vs. proyecto propio

- **P1, P2 y P3** son las tres propuestas de esqueleto para comparar; no son el proyecto final.
- **Propio** abre una escena vacía para trabajar con tu ensamble. No carga ningún esqueleto de ejemplo.
- **Importar STL**: un STL completo entra como **una pieza rígida**. Si tu módulo tiene varias piezas, impórtalas por separado y ubícalas con el inspector.
- Cada pieza agregada se puede asignar a **Fijo**, **Pie** o **Puntera**. Las piezas asignadas a Pie/Puntera giran con los sliders de tobillo/puntera alrededor de los ejes del módulo; las fijas no.
- La v1 **no tiene editor de joints** para ejes personalizados. Para articular un módulo propio, usa P1/P2/P3 como base o asigna tus piezas a los grupos existentes. El editor de joints es la siguiente fase.
- **Corte P3**: solo aplica al esqueleto P3. Oculta el barril del tobillo y la horquilla fija para dejar ver los dos rodamientos 688ZZ y el eje. En P1/P2 el botón está deshabilitado porque no hay barril ni rodamientos.

## Modos

| Modo | Qué hace |
|---|---|
| **Ensamblar** | Árbol de piezas, visibilidad, selección en 3D, importar STL, agregar servos/Arduino/PVC, mover/rotar/escalar, sliders de tobillo/puntera y despiece. |
| **Ingeniería** | Masa por pieza, masa del módulo, CoM, τ del tobillo con FS 2.5 y margen del servo. |
| **Eléctrica** | Pinout del módulo (D11 tobillo, D10 puntera en P3), fuente externa, fusible, paro y masa común. |
| **Imprimir** | Perfil de la Anet ET4 y exportación STL del ensamble o de la selección. |
| **Presentar** | Corte del tobillo (para ver los 688ZZ de P3), despiece y captura PNG. |

## Proyecto `.hl1proj`

Es un JSON versionado con:

- modelo (`P1`/`P2`/`P3`), pose, despiece, corte y visibilidad;
- piezas agregadas: primitivas (servo, Arduino, PVC) o STL importados con su transformación;
- nombre, autor y notas.

Cargar un proyecto restaura la escena. Los STL importados viajan dentro del JSON en base64, así que el archivo es autocontenido (pesa lo que pese el STL).

## Publicar

- **Para compartir con una persona:** manda `HL1_platform.html`. Se abre con doble clic y funciona offline.
- **Para hostear la plataforma completa:** `npm run build` y sube `dist/` a GitHub Pages, Netlify o un servidor del laboratorio. `dist/` usa archivos separados y necesita servidor; no lo abras con `file://`.
- **Para regenerar el HTML único:** `npm run build:single`.

Durante el taller el repo es privado; el release público se prepara con `docs/public-release.md`.

## Límites de la v1

- **No edita geometría paramétrica.** Importa STL (malla) y transforma; si hay que cambiar cotas, se cambia `skeleton_cad.py` y se regenera.
- **No lamina.** Exporta STL en mm; el G-code se genera en Cura con el perfil del laboratorio.
- **Sin backend ni cuentas.** Es local-first: cada alumno guarda su `.hl1proj` y lo comparte por Drive/Git. La biblioteca compartida y los roles quedan para una v2.
- **Sin física/URDF.** CoM y τ son estimaciones con la masa del CAD; el cuerpo de 2 kg pide ≈2.45 N·m y no lo aguanta un MG996R directo.
- **Una sola pieza del humanoide.** La v1 cubre el Módulo F; los módulos A–F y las interfaces al torso son la siguiente fase.

## Roadmap

1. **v1.1** — multi-módulo A–F, import STEP, etiquetas, undo/redo y biblioteca de componentes data-driven.
2. **v1.2** — backend opcional para biblioteca compartida, cuentas y roles; el frontend no cambia.
3. **v2** — STL → G-code, URDF/física y captura de visión (M5).

## Estructura

```text
platform/
  HL1_platform.html    app completa en un archivo (doble clic)
  src/
    App.svelte          UI de tres paneles y modos
    lib/Viewport.svelte escena Three.js, STL, selección, enlaces
    lib/project.ts      .hl1proj: crear, validar, serializar
    lib/types.ts        contrato de datos
  public/models/        STL + models.json (generados)
  scripts/
    export_models.py    CAD → STL + models.json
    e2e-smoke.mjs       smoke test Playwright
  tests/                Vitest
```
