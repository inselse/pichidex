import fs from 'node:fs';
import path from 'node:path';

const packDir = process.argv[2];
if (!packDir) {
  console.error('Uso: npm run import:pack -- "/ruta/al/pack"');
  process.exit(1);
}

const root = path.resolve(import.meta.dirname, '..');
const bedrock = path.join(packDir, 'assets/cobblemon/bedrock/pokemon');
const texturesRoot = path.join(packDir, 'assets/cobblemon/textures/pokemon');
const modelsRoot = path.join(bedrock, 'models');
const animsRoot = path.join(bedrock, 'animations');
const destRoot = path.join(root, 'public/models/fusiones');
const fichasRoot = path.join(root, 'src/content/fichas');

const NOMBRES = {
  arcevoir: 'Arcevoir',
  espevoir: 'Espevoir',
  flarevoir: 'Flarevoir',
  glacevoir: 'Glacevoir',
  joltevoir: 'Joltevoir',
  leafevoir: 'Leafevoir',
  queen: 'Queen',
  rayevoir: 'Rayevoir',
  sylvevoir: 'Sylvevoir',
  umbrevoir: 'Umbrevoir',
  vaporevoir: 'Vaporevoir',
  darkzor: 'Darkzor',
};

const TIPOS = {
  arcevoir: ['normal'],
  espevoir: ['psíquico'],
  flarevoir: ['fuego'],
  glacevoir: ['hielo'],
  joltevoir: ['eléctrico'],
  leafevoir: ['planta'],
  rayevoir: ['dragón'],
  sylvevoir: ['hada'],
  umbrevoir: ['siniestro'],
  vaporevoir: ['agua'],
};

const FUSIONES = {
  arcevoir: 'Arceus y Gardevoir',
  espevoir: 'Espeon y Gardevoir',
  flarevoir: 'Flareon y Gardevoir',
  glacevoir: 'Glaceon y Gardevoir',
  joltevoir: 'Jolteon y Gardevoir',
  leafevoir: 'Leafeon y Gardevoir',
  rayevoir: 'Rayquaza y Gardevoir',
  sylvevoir: 'Sylveon y Gardevoir',
  umbrevoir: 'Umbreon y Gardevoir',
  vaporevoir: 'Vaporeon y Gardevoir',
  darkzor: 'Darkrai y Scizor',
};

function* walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(full);
    else if (entry.name.endsWith('.geo.json')) yield full;
  }
}

function copiarSiExiste(src, dest) {
  if (!fs.existsSync(src)) return false;
  fs.copyFileSync(src, dest);
  return true;
}

const geoFiles = [...walk(modelsRoot)].sort();
let importados = 0;
fs.mkdirSync(fichasRoot, { recursive: true });

for (const geoFile of geoFiles) {
  const base = path.basename(geoFile, '.geo.json');
  const familia = path.basename(path.dirname(geoFile));
  const slug = base.replace(/^[^_]+_/, '');
  const destino = path.join(destRoot, slug);
  fs.mkdirSync(destino, { recursive: true });

  copiarSiExiste(geoFile, path.join(destino, 'model.geo.json'));
  copiarSiExiste(
    path.join(animsRoot, familia, `${base}.animation.json`),
    path.join(destino, 'anim.animation.json')
  );

  const texDir = path.join(texturesRoot, familia, slug);
  const tieneNormal = copiarSiExiste(
    path.join(texDir, `${base}.png`),
    path.join(destino, 'normal.png')
  );
  const tieneShiny = copiarSiExiste(
    path.join(texDir, `${base}_shiny.png`),
    path.join(destino, 'shiny.png')
  );

  const fichaPath = path.join(fichasRoot, `${slug}.md`);
  if (fs.existsSync(fichaPath)) continue;

  const nombre = NOMBRES[slug] ?? slug[0].toUpperCase() + slug.slice(1);
  const tipos = TIPOS[slug] ?? [];
  const fusion = FUSIONES[slug] ? `Fusión de ${FUSIONES[slug]}.` : '';

  const frontmatter = [
    '---',
    `titulo: ${nombre}`,
    'seccion: fusiones',
    `descripcion: ${fusion || `Fusión especial de ${nombre}.`}`,
    ...(tipos.length ? ['tipos:', ...tipos.map((t) => `  - ${t}`)] : ['tipos: []']),
    'etiquetas:',
    '  - fusion',
    `orden: ${String(importados + 1).padStart(2, '0')}`,
    `modelo: /models/fusiones/${slug}/model.geo.json`,
    `animacion: /models/fusiones/${slug}/anim.animation.json`,
    `textura: /models/fusiones/${slug}/normal.png`,
    ...(tieneShiny ? [`shiny: /models/fusiones/${slug}/shiny.png`] : []),
    '---',
    '',
    `**${nombre}** es una de las fusiones que aparecen en el modpack.`,
    '',
    '## Cómo conseguirlo',
    '',
    'Completa esta sección desde el panel de administración.',
    '',
  ].join('\n');

  fs.writeFileSync(fichaPath, frontmatter);
  importados++;
  console.log(`✓ ${slug}${tieneNormal ? '' : ' (sin textura normal)'}${tieneShiny ? ' + shiny' : ''}`);
}

console.log(`\n${importados} fichas nuevas. Modelos en public/models/fusiones/.`);
