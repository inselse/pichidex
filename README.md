# Pichidex

Wiki del modpack de Cobblemon x Minecraft, publicada en GitHub Pages:
**https://inselse.github.io/pichidex/**

## Stack

- [Astro](https://astro.build) estático + Tailwind CSS v4
- [three.js](https://threejs.org) para el visor 3D
- Modelos de Cobblemon en formato Bedrock (`.geo.json` + `.animation.json` + `.png`) cargados **directamente**, sin convertir a GLB
- Búsqueda instantánea sobre un índice JSON generado en el build
- Panel `/admin` que edita el repo con la API de GitHub (sin backend)

## Desarrollo

Requiere Node 22+.

```bash
npm install
npm run dev        # http://localhost:4321/pichidex/
npm run build      # genera dist/
npm run preview    # sirve dist/
```

## Contenido

- `src/content/secciones/*.json` — secciones del menú (nombre, emoji, color, orden, descripción)
- `src/content/fichas/*.md` — fichas con frontmatter validado en `src/content.config.ts`
- `public/models/<seccion>/<slug>/` — `model.geo.json`, `anim.animation.json`, `normal.png`, `shiny.png`

### Importar el pack de fusiones

```bash
npm run import:pack -- "/ruta/a/CobblemonInfiniteFusion 1.7.1"
```

Copia los modelos y texturas a `public/models/fusiones/` y crea las fichas que falten (no pisa las existentes).

## Panel de administración (`/admin`)

1. Crea un **fine-grained token** en GitHub: Settings → Developer settings → Fine-grained tokens → acceso solo al repo `pichidex` → permiso **Contents: Read and write**.
2. Entra a `https://inselse.github.io/pichidex/admin/` y pega el token. Se guarda en `localStorage` de ese navegador.
3. Desde ahí puedes crear/editar secciones, fichas y subir modelos (`.geo.json`, animaciones y texturas PNG). Cada guardado hace un commit atómico a `main` y la Action republica la web en 1-2 minutos.

El token nunca se sube al repo. No añadas scripts de terceros a la web: podrían leer el token del navegador.

## Tema

Toda la paleta (claro y oscuro) está en `src/styles/theme.css`. Cambia los hex de `:root` y `[data-theme='dark']` y se actualiza todo el sitio.

## Despliegue

`.github/workflows/deploy.yml` construye y publica en GitHub Pages en cada push a `main`. Requiere que en Settings → Pages → Source esté seleccionado **GitHub Actions**.

## Créditos y licencias

Los modelos y texturas de las fusiones pertenecen a **CobblemonInfiniteFusion**, por KuriyamaYasura. Pokémon es marca de Nintendo, Game Freak y The Pokémon Company; este proyecto no está afiliado a ellos.
