# Plataforma — backlog v1.2

> Implementado y en `review` el 2026-12-16: **Prompt Kit** (4 pestañas + contratos `assembly.json`, `electronics.json`, `system.json`, `printer.json`), **ejemplo guiado embebido**, ayuda ampliada (`Primeros pasos`, `Conceptos`, `Atajos`) y estado vacío con 3 acciones. Verificado con 40 tests Vitest, `svelte-check` 0/0, build único y E2E de UI.
>
> La base UI/UX **v1.1** (layout L1 Braun × WebCAD, tema oscuro sin controles blancos, undo/redo + toast y timeline por joint) quedó implementada y validada visualmente el 2026-12-14 (`F0-51`, `F0-52`, `F0-53` en `review`).

## 1. Prompt Kit portable + contrato de importación (`F0-56`)

**Objetivo:** que cualquier persona (modelando a mano o con IA, sin tener este repositorio) pueda generar piezas `.stl` compatibles e importar un ensamble limpio en la plataforma.

**Alcance:**
- Modal o drawer **"Prompt Kit"** accesible desde la cabecera con plantillas copiables:
  - Prompt estándar para generar piezas `.stl` separadas (unidades `mm`, orientación `Z` arriba, malla cerrada, un archivo por eslabón móvil).
  - Esquema opcional `assembly.json` (piezas, materiales, pivotes y ejes de joints).
- Importador capaz de leer `*.stl` + `assembly.json` opcional para pre-armar materiales y joints.
- Guía breve embebida para quienes modelan manualmente (FreeCAD, Fusion, SolidCraft, `build123d`).

## 2. Módulo de impresoras 3D y simulador G-code en Fabricación (`F0-57`)

**Objetivo:** integrar en el modo `Fabricación` (100% offline, sin CDNs) la validación de volumen de impresión y la previsualización capa por capa de archivos `.gcode`.

**Alcance:**
- Catálogo de **impresoras base** en JSON: `Anet ET4 Pro` (220×220×250 mm, cartesiana), `Ender 3` (220×220×250 mm), `Bambu Lab A1 Mini` (180×180×180 mm, cantilever) y `CoreXY 250` (250×250×250 mm).
- Cambio rápido de impresora en el visor 3D y verificación automática de si las piezas `.stl` del proyecto caben en la cama.
- Parser y visor `.gcode` offline (capas, scrubber, tiempo/filamento estimado y consola básica), portando lo útil del prototipo de clase (`learning/exercises/w3-c2/printer/`).

## 3. Generador paramétrico de impresoras desde nombre + especificaciones (`F0-58`)

**Objetivo:** permitir agregar cualquier impresora nueva sin programarla a mano.

**Alcance:**
- Esquema JSON de perfil de impresora (`nombre`, `cinemática`, `build_volume`, `frame_mm`, `boquilla`, `t_max_nozzle`, `t_max_bed`, `velocidad`).
- Generador 3D paramétrico por arquetipo cinemático (`cartesiana-bed-slinger`, `corexy`, `cantilever`).
- Formulario rápido + botón **"Copiar prompt de perfil de impresora"** para que una IA convierta cualquier ficha técnica en el JSON listo para pegar y guardar en la librería local.

---

## Cerrado en v1.1 (2026-12-14)

- `F0-51` — Tema oscuro/claro Braun × WebCAD sin controles blancos (`NumField.svelte` + `App.svelte`, `svelte-check` 0 warnings).
- `F0-52` — Edición instantánea de joints + historial undo/redo (`history.ts`, `Ctrl/Cmd+Z`, toast con Deshacer).
- `F0-53` — Timeline por joint (`TimelinePanel.svelte`: playhead, scrubbing, diamantes arrastrables, `Play/Loop`, `+ Keyframe`, `Auto-key` y vista `Tabla`).
