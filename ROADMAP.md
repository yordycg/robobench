# Roadmap de RoboBench

## v1.2.0 — base pública (actual)

- Prompt Kit con 4 pestañas (Modelo, Electricidad, Sistema, Impresoras) y contratos JSON validados.
- Ejemplo guiado embebido, ayuda ampliada y estado vacío con 3 acciones.
- Proyecto `.roboproj` (compatible con `.hl1proj` antiguo), tema claro/oscuro y autoguardado.
- Fabricación: perfiles de impresora, validación de cama, laminado aproximado y visor de G-code.
- App de escritorio Windows (Tauri v2) con instaladores NSIS (`.exe`) y MSI (`.msi`) + HTML portable.
- CI y release automáticos en GitHub Actions.

## v1.2.x — endurecer la base

- Firmar los instaladores de Windows para evitar el aviso de SmartScreen.
- Asociar archivos `.roboproj` al instalador para abrirlos con doble clic.
- Botón para importar `printer.json` directamente desde Fabricación (además del Prompt Kit).
- Selector de idioma (ES/EN) si hay demanda real.
- Más tests de UI para el flujo completo de Prompt Kit y exportaciones.

## v1.3 — Linux nativo

- Empaquetar con Tauri v2 en `ubuntu-latest`: `.AppImage` y `.deb` (x86_64).
- Publicar los artefactos en el mismo release de GitHub.
- Probar en Ubuntu 24.04 y Wayland/X11; documentar dependencias del sistema.

## v2 — del visor al gemelo digital

- Importar **URDF** y extraer joints del modelo.
- Importar **netlist/STEP de KiCad** y validar ERC/DRC básico.
- **AVR8js / Wokwi** para simular el firmware del Arduino dentro de RoboBench.
- Física simple, colisiones y restricciones de joints; masas calculadas desde geometría real.
- Importar STEP/GLB y exportar formatos de intercambio.
- Backend opcional (sync/colaboración), siempre sin obligar a crear cuenta.

## Cómo proponer cambios

Abre un issue con: qué intentabas hacer, qué esperabas, qué pasó y, si puedes, un archivo `.roboproj` mínimo o captura. Para contribuciones de código, abre un PR con Conventional Commits y verifica con:

```bash
npm test
npm run check
npm run build
npm run build:single
```
