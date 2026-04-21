# Batalla Naval — Comanda tu flota

Juego clásico de batalla naval construido con **HTML, CSS y JavaScript vanilla**. Sin frameworks, sin build tools, sin dependencias externas. Abrís el `index.html` y funciona.

![Preview](https://assets.gamecode.me/assets/projects/batalla-naval/full_page_desktop.png)

## Features

- Grilla 10×10 para el jugador y otra para el enemigo, con etiquetas A–J / 1–10
- 5 barcos clásicos: Portaaviones (5), Acorazado (4), Crucero (3), Submarino (3), Destructor (2)
- Colocación con **click para rotar + click para colocar** (o tecla `R` para rotar)
- Botón **"Colocar al azar"** por si querés saltar la fase de setup
- IA que dispara aleatoriamente evitando casillas repetidas, con 500ms de delay para legibilidad
- Feedback visual: agua, tocado, hundido (con el contorno del barco revelado)
- Toast cuando hundís un barco enemigo: `¡Hundiste el Portaaviones!`
- Modales de Victoria / Derrota con stats finales y botón para jugar de nuevo
- **Persistencia en localStorage** — cerrás la pestaña y al volver seguís en el mismo estado
- **Dark / Light mode** con toggle y persistencia
- **Responsive**: desktop muestra las dos grillas lado a lado; mobile las stackea
- **Accesibilidad**: navegación por teclado completa (flechas + Enter + R + N), aria-labels, focus-visible
- **Reduced motion** respetado (sin shake/flash para usuarios con `prefers-reduced-motion`)

## Stack

- **HTML5** semántico
- **CSS3** con custom properties, Grid, Flexbox, `clamp()`, animaciones
- **JavaScript ES2022+** vanilla (sin transpiler)
- **Google Fonts**: Inter + JetBrains Mono
- **Iconos**: SVG inline (cero libs)

**Cero dependencias.** Cero `node_modules`. Cero build.

## Cómo correrlo

Opción 1 — la más rápida:

```bash
open index.html
# o doble click sobre el archivo
```

Opción 2 — con servidor local (recomendado para evitar rarezas de `file://`):

```bash
# Python 3
python3 -m http.server 8080

# o con Node
npx serve .
```

Y abrís `http://localhost:8080`.

## Controles

| Acción | Teclado |
|---|---|
| Mover cursor | Flechas |
| Colocar barco / Disparar | Enter |
| Rotar barco | `R` |
| Nuevo juego | `N` |
| Mostrar ayuda | `?` |
| Cerrar modales | `Esc` |

## Estructura

```
batalla-naval/
├── index.html    # Shell + SVGs inline
├── styles.css    # ~1500 lineas, custom properties + dark/light
├── script.js     # ~1150 lineas, estado + render + IA
└── assets/
```

## Cómo personalizarlo

### Cambiar la paleta

Todos los colores están en custom properties al inicio de `styles.css`:

```css
:root {
  --color-bg: #05101f;
  --color-accent: #45d1ff;
  --color-hit: #ef4444;
  --color-miss: #60a5fa;
  /* ... */
}
```

### Cambiar los barcos

En `script.js`, buscá la constante `FLEET`:

```js
const FLEET = [
  { id: 'carrier', name: 'Portaaviones', size: 5 },
  { id: 'battleship', name: 'Acorazado', size: 4 },
  // ...
];
```

Podés agregar, quitar o redimensionar barcos. La grilla no cambia de tamaño automáticamente — si sumás muchos barcos, asegurate de que caben en 10×10.

### Cambiar la dificultad de la IA

Por defecto la IA es 100% random (pero evita casillas ya disparadas). Si querés subirle la dificultad, buscá `enemyChooseShot` en `script.js` y aplicá una estrategia **cazador-rastreador**: cuando acierta un tiro, dispara en las 4 casillas adyacentes hasta encontrar la orientación del barco, luego sigue esa línea hasta hundirlo.

## Desplegarlo en GitHub Pages

```bash
git init
git add .
git commit -m "initial commit"
git branch -M main
git remote add origin https://github.com/TU-USER/batalla-naval.git
git push -u origin main
```

Luego en GitHub → Settings → Pages → Source: `main / root` → Save. En ~2 minutos tu juego vive en `https://TU-USER.github.io/batalla-naval/`.

## Licencia

MIT — usalo, rompelo, copialo, publicalo. Solo te pido que no lo pases como "hecho desde cero" sin haber entendido realmente el código.

## Créditos

Proyecto construido siguiendo el tutorial paso a paso de [GameCode](https://gamecode.me) — plataforma gamificada de aprendizaje de programación para LATAM.
