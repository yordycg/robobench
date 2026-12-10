# HL1 Workbench — ensamble y análisis de mallas STL

> **Qué es:** una mesa de trabajo genérica para importar STL de un módulo robótico, analizarlos, ensamblarlos, asignarles joints, agregar electrónica, conectar cables y reproducir una secuencia de comportamiento. No está atada a un pie, un dedo ni a un modelo de ejemplo.
>
> **Qué no es:** un CAD paramétrico, un ECAD ni un simulador de firmware. La geometría se edita en `build123d`/FreeCAD; el PCB en KiCad; el firmware real en Arduino/Wokwi. La plataforma integra y visualiza.

## Abrir sin comandos

Doble clic en [`HL1_platform.html`](HL1_platform.html). Es un solo archivo offline: JS, CSS y fuentes embebidas. No necesita servidor, `npm` ni internet. Se importan los STL desde el disco.

La cabecera tiene **tema claro/oscuro**. El proyecto se **autoguarda** en el navegador (localStorage) y se restaura al volver a abrir; igual conviene guardar el `.hl1proj` para compartirlo.

## Flujo

```text
Importar STL → analizar → crear joints → agregar electrónica → conectar → programar → exportar
```

- **Importar:** uno o varios `.stl` (drag & drop o botón). Se asume **mm**; cada pieza se puede escalar.
- **Analizar:** triángulos, volumen, área, bbox, CoM, malla cerrada y masa según material/densidad.
- **Joints:** selecciona una pieza → Crear joint. Define padre, eje, pivote, mín/máx. El pivote se da en coordenadas del mundo en reposo.
- **Electrónica:** agrega Arduino, servos, fuente, fusible, interruptor o potenciómetro. Cada componente es una envolvente 3D con pines.
- **Cables:** conecta pin A → pin B con un nombre de red. Se dibujan en 3D.
- **Programa:** keyframes de tiempo/joint/valor. Reproducir interpola los ángulos.
- **Fabricación:** BOM CSV, STL del ensamble o de una pieza, captura PNG y perfil de impresión.

## Modos

| Modo | Qué hace |
|---|---|
| **Modelo** | Piezas, análisis, transformación, material y joints. |
| **Sistema** | Una vista con mecánica, electrónica, cables, ángulos y chequeos. |
| **Electrónica** | Librería de componentes, inspector, cables y chequeo de potencia. |
| **Programa** | Keyframes y reproducción de la secuencia. |
| **Fabricación** | BOM, STL, captura y perfil de impresión. |

## Qué analiza de verdad

Un STL es una malla, no un sólido paramétrico. La v1 calcula:

- volumen, área, número de triángulos y bbox;
- centro de masa aproximado por tetraedros;
- si la malla es cerrada (aristas compartidas por dos caras);
- masa si defines material y densidad.

No infiere agujeros, rodamientos, tolerancias, ejes de articulación ni la función de una pieza. Eso se define con el usuario o viene del CAD. Si la malla está abierta, el volumen y la masa se marcan como aproximados.

## Electrónica

Se modela a nivel **componente + pin + red**, no a nivel de PCB:

- componentes con envolvente 3D y pines (potencia, GND, señal, PWM);
- cables como curvas entre pines;
- chequeo de potencia: servo alimentado desde el 5 V del Arduino, servo sin fuente externa, GND no común y consumo estimado vs. fuente.

KiCad se puede integrar más adelante vía netlist/STEP; la v1 no edita ERC/DRC.

## Programa

Los keyframes son una **simulación de comportamiento**, no firmware:

- cada fila es tiempo + joint + valor;
- Reproducir interpola y mueve el mecanismo y los cables;
- para ejecutar Arduino real, la v2 integrará AVR8js o Wokwi.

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
npm run build:single # regenera HL1_platform.html
npm run preview      # sirve dist/
npm test             # Vitest
npm run check        # svelte-check
npm run test:e2e     # smoke test con Chromium (preview corriendo)
```

## Límites de la v1

- No edita geometría paramétrica: importa STL y transforma.
- No lamina: exporta STL; el G-code se hace en Cura.
- No ejecuta Arduino: la secuencia es de comportamiento.
- No hay física/URDF ni colisiones.
- No hay backend ni cuentas: cada proyecto es un archivo.
- Los joints son manuales; no se detectan ejes automáticamente.
- Las masas de componentes son estimadas y editables; las piezas usan material/densidad.

## Roadmap

1. **v1.1** — piloto con `practice-finger`: dedo + servo + Arduino + cables + secuencia en una vista.
2. **v1.2** — importar URDF/netlist KiCad, joints desde URDF, más chequeos eléctricos.
3. **v2** — AVR8js/Wokwi, física, STEP, visión y backend opcional.

## Estructura

```text
platform/
  HL1_platform.html      app completa en un archivo (doble clic)
  src/
    App.svelte           UI, modos y estado del proyecto
    lib/WorkbenchViewport.svelte  escena Three.js, joints, componentes, cables
    lib/model.ts         contrato de datos y librería de componentes
    lib/analysis.ts      métricas, joints, interpolación y potencia
    lib/project2.ts      .hl1proj v2
  scripts/               copia del HTML único y smoke test
  tests/                 Vitest
```
