# Plataforma — backlog v1.1

> Deudas detectadas en la validación del dedo (2026-12-10). No implementar en el hilo de validación; van en el hilo de plataforma.

## 1. Tema oscuro: controles que siguen blancos

**Síntoma:** al crear/editar un joint en modo oscuro, el nombre, los campos de mínimo/máximo y el pivote siguen con fondo blanco. También puede pasar en selects y campos de formulario.

**Causa probable:** algunos controles usan el fondo por defecto del navegador o `background: #fff` en estilos que no pasaron a variables de tema. El tema oscuro define variables, pero no todos los inputs las consumen.

**Criterio de aceptación:**

- Ningún `input`, `select`, `textarea` o `option` con fondo blanco en `data-theme="dark"`.
- Hover, focus, disabled y autofill legibles.
- Contraste de texto ≥ 4.5:1 en controles y placeholders.
- Captura de: joint inspector, cables, programa, fabricación y modal de atajos en dark.
- `svelte-check` sin warnings.

## 2. Creación y edición de joints

**Síntoma:** el joint se crea al instante con el botón `+`; no hay un paso de “Guardar joint” y no hay undo. El autosave evita perderlo, pero la acción es irreversible sin borrar.

**Opciones:**

| Opción | Cómo | Ventaja | Riesgo |
|---|---|---|---|
| A. Instantáneo + undo | Crear/editar directo, autosave, undo/redo | Menos clics, coherente con el resto | Sin undo se siente frágil |
| B. Borrador + Guardar | Panel de borrador con Guardar/Aplicar/Cancelar | Control explícito | Un clic extra por joint |
| C. Híbrido | Instantáneo + “Aplicar” solo si hay cambios peligrosos | Equilibrio | Más estados que explicar |

**Recomendación:** A con **undo/redo** y un toast; el guardado del proyecto ya está en la cabecera y el autosave cubre la recarga. No agregar “Guardar joint” si el proyecto ya se guarda.

**Criterio:** crear, editar, borrar y rehacer un joint; recargar y conservar; undo/redo con teclado; sin pérdida de datos.

## 3. Keyframes y timeline

**Problema:** la tabla actual de keyframes es manual y el playhead no se usa para crear; mover un slider no crea una clave. Para el dedo hay que editar tiempo, joint y valor a mano, y el flujo no se entiende.

**Opciones:**

- Timeline por joint, con playhead y claves arrastrables.
- Auto-key: al mover un slider en un tiempo, se crea/actualiza la clave de ese joint.
- Lista de keyframes (la tabla actual) como vista de datos.
- DSL de secuencia (texto) para usuarios avanzados.

**Recomendación:** timeline por joint + **“Agregar keyframe en el playhead”** + auto-key opcional + borrar/arrastrar + play/pausa/loop. La tabla queda como vista de datos, no como editor principal.

**Criterio:** crear 0→90° en MCP y PIP, reproducir, hacer scrub, loop, guardar/cargar y test E2E; el servo visual sigue siendo independiente del joint hasta la v1.1 de servo→joint.
