# Guía del Prompt Kit

El **Prompt Kit** de RoboBench te da plantillas listas para pedirle a una IA (ChatGPT, Claude, Gemini u otra) las piezas de un mecanismo, su electrónica, una secuencia de movimiento o el perfil de una impresora 3D, y luego importar el resultado como JSON validado.

No necesitas saber Git ni programar: solo copiar, pegar y revisar.

## Flujo general (30 segundos)

1. Abre RoboBench y pulsa **Prompt Kit** en la cabecera.
2. Para una primera versión completa, usa **1ª Iteración (Todo en 1)**: pide STL + un único `bundle.json` y lo importa en orden. Si ya tienes piezas o prefieres ir por áreas, elige **Modelo**, **Electricidad**, **Sistema** o **Impresoras**.
3. Completa el campo opcional con tu idea (ej. “pinza de 2 dedos con un servo”).
4. Pulsa **Copiar prompt**.
5. Pega el texto en tu IA y espera la respuesta.
6. Copia el bloque ```` ```json ... ``` ```` de la respuesta.
7. En la misma pestaña de RoboBench, pulsa **Pegar / Importar JSON**, pega el bloque y pulsa **Importar JSON**.
8. Revisa el resultado en el visor. Todo lo importado se puede editar después (materiales, posiciones, pines, valores).

> **Privacidad:** el Prompt Kit solo copia texto a tu portapapeles. RoboBench no se conecta a ninguna IA ni envía datos. No pegues en un chat de IA información confidencial, datos personales ni material con derechos de autor en servicios que puedan entrenar con tus datos.

## Orden recomendado

```text
1ª Iteración (STL + bundle.json)  o  Modelo (STL + assembly.json) → Electricidad (electronics.json) → Sistema (system.json) → Impresoras (printer.json, opcional)
```

- Si partes de un mecanismo nuevo, la vía más corta es **1ª Iteración**: pide un único `bundle.json` con la geometría como receta paramétrica (`geometry.shapes` en mm, Z arriba: `box`, `cylinder`, `tube`, `sphere`, `torus`) y la plataforma genera los STL localmente; también puedes pedir `.stl` separados. Pega el bundle (o importa los STL primero) y revisa el checklist (piezas, joints, componentes, keyframes): se aplica `assembly → electronics → system`.
- Si no quieres escribir la receta desde cero, usa una **plantilla paramétrica base** en Prompt Kit → 1ª Iteración: extremidad inferior 42 cm, pinza de 2 dedos o brazo de 2 eslabones. Se cargan sin archivos STL.
- Si prefieres separar áreas, genera primero los STL y `assembly.json`, luego la electrónica y el programa.
- El perfil de impresora es independiente; puedes importarlo cuando quieras.
- Para corregir algo de una iteración ya cargada, usa **Iterar con la IA (contexto + errores)**: incluye el estado actual, los chequeos de alimentación, las colisiones del barrido y los problemas de cama. La IA debe devolver solo el parche JSON (claves de `bundle.json`) o el STL corregido; en **Modelo** puedes reemplazar el STL con **Reemplazar STL** conservando id, material, joints y keyframes.

---

## Pestaña 1ª Iteración → `bundle.json`

El prompt maestro pide a la IA todos los `.stl` en **mm** y **Z arriba**, más un único `bundle.json` con tres secciones:

```json
{
  "assembly": { "name": "Mecanismo", "parts": [], "joints": [] },
  "electronics": { "components": [], "wires": [] },
  "system": { "name": "Secuencia", "keyframes": [] }
}
```

- `assembly` es obligatoria y usa el mismo esquema que `assembly.json` (ver abajo).
- Cada pieza puede llevar `file` (STL) o `geometry: { shapes: [...] }` (receta paramétrica en mm, Z arriba). Si trae `geometry`, RoboBench genera el STL localmente; si ya importaste un STL con ese nombre, se conserva el STL importado.
- Un joint puede mover varias piezas rígidas: `"part": "tubo"` es la primaria y `"parts": ["tubo", "carcasa", "clips", "pin"]` el grupo completo. Las piezas del mismo grupo no chocan entre sí en el análisis.
- `electronics` y `system` son opcionales y usan los mismos esquemas que `electronics.json` y `system.json`.
- Si faltan STL sin `geometry`, el `assembly` queda pendiente y se completa al importarlos; vuelve a importar el bundle para aplicar `system` cuando los joints ya existan.

---

## Pestaña Modelo → `assembly.json`

El prompt pide a la IA:

- unidades en **milímetros**, eje **Z arriba**;
- un archivo `.stl` **por cada eslabón que se mueva de forma independiente**, con malla cerrada;
- un bloque JSON `assembly.json` con partes, materiales, transformaciones y joints;
- opcionalmente el script `build123d` o una guía CAD paramétrico.

### Qué hace RoboBench al importarlo

- Busca cada parte de `parts` entre las piezas ya importadas por `id`, `file` (sin `.stl`) o `name`.
- Si coincide, aplica material, densidad, color y transformación (`position`, `rotation`, `scale`).
- Si no hay piezas todavía (o faltan STL), el ensamblaje queda **pendiente** y se aplica automáticamente cuando importas los `.stl`.
- Crea o actualiza los joints definidos en `joints`.

### Esquema

```json
{
  "name": "Nombre del mecanismo",
  "notes": "supuestos y cotas",
  "parts": [
    {
      "id": "base",
      "file": "base.stl",
      "name": "Base",
      "material": "pla",
      "density": 1.24,
      "color": [201, 206, 212],
      "transform": {
        "position": [0, 0, 0],
        "rotation": [0, 0, 0],
        "scale": [1, 1, 1]
      }
    }
  ],
  "joints": [
    {
      "id": "j_brazo",
      "name": "Hombro",
      "part": "brazo",
      "parent": "base",
      "pivot": [0, 0, 60],
      "axis": "y",
      "min": -60,
      "max": 90,
      "value": 0
    }
  ]
}
```

Reglas:

- `material` debe ser uno de: `pla`, `petg`, `tpu`, `pvc`, `steel`, `aluminum`.
- `pivot` está en coordenadas del mundo en la pose de reposo, en mm.
- `axis` es `x`, `y` o `z`; `min`, `max` y `value` están en grados, con `min < max` y `value` dentro del rango.
- En `joints`, `part` y `parent` pueden usar el `id`, `file` o `name` de cualquier pieza de `parts`. Omite `parent` (o usa `null`) si el joint va al mundo.
- Un STL exportado ya en la pose del ensamble usa `transform.position: [0, 0, 0]`; si modelas cada pieza centrada en su origen, indica su `position` en el ensamblaje.

### Rutina sugerida

1. Pega el prompt en la IA.
2. Descarga los `.stl` que indique la respuesta (o genera el código `build123d` que te dio).
3. En RoboBench, importa los `.stl` (botón **STL** o arrastrándolos al visor).
4. Abre **Prompt Kit → Modelo** y pega el `assembly.json` para aplicar materiales y joints. Si lo pegas antes de importar los STL, también funciona: queda pendiente.

---

## Pestaña Electricidad → `electronics.json`

El prompt fija las reglas de RoboBench:

- solo los **7 componentes reales** y sus pines exactos;
- los servos se alimentan de una **fuente externa** `power_5v`, nunca del 5 V del Arduino;
- `fuse` e `switch` en serie en la línea V+ hacia los servos;
- todos los GND comparten masa con `power_5v:v-`;
- la señal del servo va a un PWM del Arduino (`d9`, `d10` o `d11`);
- cables referenciados como `idComponente:pin`.

Al importar `electronics.json`, RoboBench **reemplaza la electrónica actual** (componentes y cables) y luego muestra los chequeos de potencia en el modo Electrónica.

Un componente puede incluir `"jointId": "j_rodilla"` para montarse en ese joint y moverse con el eslabón (ej. servo de rodilla en el muslo, servo de tobillo en la tibia). Los cables largos se dibujan como un arnés posterior con carriles por red (señal, V+, GND) que sigue la pose.

### Componentes y pines permitidos

| `kind` | Nombre | Pines (`id` → uso) |
|---|---|---|
| `arduino_uno` | Arduino UNO | `5v` (5V), `gnd`, `d9`/`d10`/`d11` (PWM) |
| `servo_mg996` | Servo MG996R | `sig`, `v+`, `gnd` |
| `servo_mg90` | Servo MG90S | `sig`, `v+`, `gnd` |
| `power_5v` | Fuente 5–6 V | `v+`, `v-` |
| `fuse` | Fusible | `a`, `b` |
| `switch` | Interruptor | `a`, `b` |
| `sensor_pot` | Potenciómetro | `v+`, `gnd`, `sig` |

### Esquema

```json
{
  "components": [
    { "id": "uno", "kind": "arduino_uno", "name": "Arduino UNO", "position": [-55, 60, 40] },
    { "id": "servo1", "kind": "servo_mg996", "name": "Servo MG996R", "position": [35, -30, 35] },
    {
      "id": "power",
      "kind": "power_5v",
      "name": "Fuente 6V 4A",
      "position": [65, 60, 40],
      "props": { "voltage": 6, "currentA": 4 }
    },
    { "id": "switch", "kind": "switch", "position": [10, 85, 40] },
    { "id": "fuse", "kind": "fuse", "position": [35, 85, 40] }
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
```

- `id` es opcional; si lo omites se genera `kind_1`, `kind_2`, etc. Es más claro pedirle a la IA ids cortos.
- `props` es opcional: `voltage` (V), `currentA` (A) y `massG` (g) se mezclan con los valores del preset.
- `position` y `rotation` son opcionales; si faltan se usa un layout aproximado.

---

## Pestaña Sistema → `system.json`

> Si el proyecto aún no tiene joints, la pestaña avisa antes de copiar el prompt y ofrece el botón **Ir a Modelo** para cargar primero las piezas y la asamblea.


El prompt incluye el estado actual del proyecto (lista de joints con su pieza y rango, y componentes cargados) y pide:

1. una tabla **pieza ↔ joint ↔ servo**;
2. un `system.json` con los keyframes del movimiento.

Al importarlo, RoboBench **reemplaza la secuencia actual** y salta al modo **Sistema** listo para reproducir. `jointId` puede ser el id o el nombre de un joint existente; los keyframes se validan contra los joints del proyecto.

### Esquema

```json
{
  "name": "Saludo",
  "notes": "ida y vuelta suave",
  "keyframes": [
    { "time": 0, "jointId": "j_brazo", "value": 0 },
    { "time": 1, "jointId": "j_brazo", "value": 55 },
    { "time": 2, "jointId": "j_brazo", "value": -25 },
    { "time": 3, "jointId": "j_brazo", "value": 0 }
  ]
}
```

- `time` en segundos, `>= 0` y en orden creciente.
- `value` en grados, dentro de `[min, max]` del joint (revisa la tabla que genere la IA).
- Si aún no hay joints en el proyecto, crea primero las piezas/joints o importa `assembly.json`; si el JSON referencia un joint inexistente, RoboBench lo informa y no aplica el programa.

---

## Pestaña Impresoras → `printer.json`

El prompt convierte un nombre o una ficha técnica en un perfil de impresora para el modo **Fabricación**. Al importarlo se guarda en la librería local del navegador (`localStorage`) y queda seleccionado como perfil activo.

### Esquema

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
  "notes": "datos de ficha; cotas externas aproximadas"
}
```

- `kinematics`: `cartesiana-bed-slinger` (también acepta `cartesian-bed-slinger`), `corexy` o `cantilever`.
- `buildVolumeMm` es obligatorio; `frameMm` si falta se estima como `[X+180, Y+120, Z+200]` y debe ser mayor o igual al volumen de impresión en cada eje.
- Rangos validados: boquilla 0.1–2 mm, hotend 100–500 °C, cama 0–200 °C, velocidad 1–1000 mm/s.
- Si la IA no tiene datos oficiales, pídele valores prudentes y que los marque como estimados en `notes`; **no inventes cotas** de seguridad.

---

## Solución de problemas

| Mensaje | Qué significa | Cómo lo arreglas |
|---|---|---|
| `… no es JSON válido` | Copiaste texto de más (por ejemplo ```` ``` ````) o faltan comas/llaves. | Copia solo el bloque JSON completo. |
| `material desconocido` | `assembly.json` usa un material fuera de la lista. | Pide a la IA que use `pla`, `petg`, `tpu`, `pvc`, `steel` o `aluminum`. |
| `kind inválido` | `electronics.json` pide un componente que RoboBench no modela. | Cambia a uno de los 7 `kind` permitidos o agrégalo al código. |
| `cable … referencia "x:y": el pin … no existe` | El `id` del componente o el pin no coincide. | Revisa `components[].id` y los pines de la tabla; vuelve a pedir el JSON. |
| `joint "…" no existe` | `system.json` usa un `jointId` que no está en el proyecto. | Crea los joints o importa `assembly.json` antes de importar la secuencia. |
| `frameMm[...] no puede ser menor que buildVolumeMm[...]` | El marco externo es más chico que el volumen de impresión. | Pide a la IA que corrija las dimensiones externas o importa un perfil más realista. |
| `assembly.json` quedó pendiente | Faltan `.stl` con los nombres de `parts`. | Importa los STL que faltan; se aplica automáticamente al coincidir. |

## Consejos para mejores respuestas de IA

- Sé concreto en el campo opcional: “pinza de 2 dedos, apertura 60 mm, un servo MG996R”.
- Si la IA devuelve varios bloques JSON, pide **solo el JSON del archivo** que necesitas.
- Revisa siempre cotas, rangos de joint y consumos antes de construir nada físico.
- Para fabricar, valida primero en **Fabricación** que las piezas caben en tu cama y que el modelo tiene sentido; el laminado de RoboBench es aproximado.
- En proyectos con servos, recuerda la regla de seguridad de RoboBench: **fuente externa, fusible, interruptor y masa común**; nunca alimentes un servo desde el 5 V del Arduino.
