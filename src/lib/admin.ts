const OWNER = 'inselse';
const REPO = 'pichidex';
const BRANCH = 'main';
const TOKEN_KEY = 'pichidex-token';

let token = '';
let secciones: Seccion[] = [];
let fichas: { slug: string; raw: string }[] = [];
let editandoFicha: string | null = null;
let editandoSeccion: string | null = null;

interface Seccion {
  nombre: string;
  emoji: string;
  color: string;
  orden: number;
  descripcion: string;
}

interface Ficha {
  titulo: string;
  seccion: string;
  descripcion: string;
  tipos: string[];
  etiquetas: string[];
  orden: number;
  modelo?: string;
  animacion?: string;
  textura?: string;
  shiny?: string;
}

/* ---------------- GitHub API ---------------- */

async function api<T = any>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`https://api.github.com/repos/${OWNER}/${REPO}${path}`, {
    ...init,
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`,
      'X-GitHub-Api-Version': '2022-11-28',
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      ...(init.headers ?? {}),
    },
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.message || `Error ${res.status} de GitHub`);
  }
  return res.status === 204 ? (null as T) : res.json();
}

async function listar(dir: string): Promise<Array<{ name: string; path: string }>> {
  try {
    const res = await api<Array<{ name: string; path: string }>>(
      `/contents/${dir}?ref=${BRANCH}`
    );
    return Array.isArray(res) ? res : [];
  } catch {
    return [];
  }
}

async function leer(path: string): Promise<string> {
  const res = await api<{ content: string; encoding: string }>(`/contents/${path}?ref=${BRANCH}`);
  return b64ToText(res.content);
}

type Cambio = { path: string; contenido: string | null; encoding?: 'utf8' | 'base64' };

async function commit(cambios: Cambio[], mensaje: string) {
  const ref = await api<{ object: { sha: string } }>(`/git/ref/heads/${BRANCH}`);
  const parent = ref.object.sha;
  const base = await api<{ tree: { sha: string } }>(`/git/commits/${parent}`);

  const tree: Array<Record<string, unknown>> = [];
  for (const cambio of cambios) {
    if (cambio.contenido === null) {
      tree.push({ path: cambio.path, mode: '100644', type: 'blob', sha: null });
      continue;
    }
    const blob = await api<{ sha: string }>('/git/blobs', {
      method: 'POST',
      body: JSON.stringify({ content: cambio.contenido, encoding: cambio.encoding ?? 'utf8' }),
    });
    tree.push({ path: cambio.path, mode: '100644', type: 'blob', sha: blob.sha });
  }

  const newTree = await api<{ sha: string }>('/git/trees', {
    method: 'POST',
    body: JSON.stringify({ base_tree: base.tree.sha, tree }),
  });
  const newCommit = await api<{ sha: string }>('/git/commits', {
    method: 'POST',
    body: JSON.stringify({ message: mensaje, tree: newTree.sha, parents: [parent] }),
  });
  await api(`/git/refs/heads/${BRANCH}`, {
    method: 'PATCH',
    body: JSON.stringify({ sha: newCommit.sha, force: false }),
  });
  return newCommit.sha;
}

/* ---------------- utilidades ---------------- */

const encoder = new TextEncoder();
function toB64(bytes: Uint8Array) {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(bin);
}
function b64ToText(b64: string) {
  const bin = atob(b64.replace(/\s/g, ''));
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}
async function fileToB64(file: File) {
  return toB64(new Uint8Array(await file.arrayBuffer()));
}

function slugify(texto: string) {
  return texto
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function parseFicha(md: string): { data: Record<string, unknown>; body: string } {
  const match = md.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  const fm = match ? match[1] : '';
  const body = match ? match[2] : md;
  const data: Record<string, unknown> = {};
  let actual = '';
  for (const line of fm.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const item = line.match(/^\s+-\s+(.*)$/);
    if (item && actual) {
      if (!Array.isArray(data[actual])) data[actual] = [];
      (data[actual] as unknown[]).push(scalar(item[1]));
      continue;
    }
    const kv = line.match(/^([A-Za-z_]\w*):\s*(.*)$/);
    if (!kv) continue;
    actual = kv[1];
    const val = kv[2].trim();
    if (val === '') data[actual] = [];
    else if (val === '[]') data[actual] = [];
    else if (val.startsWith('[') && val.endsWith(']')) {
      data[actual] = val
        .slice(1, -1)
        .split(',')
        .map((s) => scalar(s))
        .filter((s) => s !== '');
    } else data[actual] = scalar(val);
  }
  return { data, body: body.replace(/^\n+/, '').trimEnd() };
}

function scalar(s: string) {
  const t = s.trim();
  if (t.startsWith('"') && t.endsWith('"')) {
    try {
      return JSON.parse(t);
    } catch {
      return t.slice(1, -1);
    }
  }
  if (t.startsWith("'") && t.endsWith("'")) return t.slice(1, -1).replace(/''/g, "'");
  return t;
}

const q = (s: string) => JSON.stringify(s ?? '');
const listaYaml = (key: string, valores: string[]) =>
  valores.length ? [key + ':', ...valores.map((v) => `  - ${q(v)}`)] : [`${key}: []`];

function buildFicha(f: Ficha, body: string) {
  const lines = [
    '---',
    `titulo: ${q(f.titulo)}`,
    `seccion: ${q(f.seccion)}`,
    `descripcion: ${q(f.descripcion)}`,
    ...listaYaml('tipos', f.tipos),
    ...listaYaml('etiquetas', f.etiquetas),
    `orden: ${f.orden}`,
    ...(f.modelo ? [`modelo: ${q(f.modelo)}`] : []),
    ...(f.animacion ? [`animacion: ${q(f.animacion)}`] : []),
    ...(f.textura ? [`textura: ${q(f.textura)}`] : []),
    ...(f.shiny ? [`shiny: ${q(f.shiny)}`] : []),
    '---',
    '',
    body,
    '',
  ];
  return lines.join('\n');
}

/* ---------------- inicialización ---------------- */

export function initAdmin() {
  const $ = <T extends HTMLElement>(sel: string) => document.querySelector<T>(sel)!;
  const gate = $('[data-gate]');
  const app = $('[data-app]');
  const gateMsg = $('[data-gate-msg]');
  const log = $('[data-log]');

  const say = (msg: string, isError = false) => {
    log.textContent = msg;
    log.className = isError
      ? 'mt-4 rounded-2xl border-2 border-pink-deep/50 bg-pink/20 p-3 text-sm font-bold'
      : 'mt-4 rounded-2xl border-2 border-line bg-surface2 p-3 text-sm font-bold';
    log.classList.remove('hidden');
  };

  function showGate(msg = '') {
    gate.classList.remove('hidden');
    app.classList.add('hidden');
    gateMsg.textContent = msg;
  }

  async function showApp() {
    gate.classList.add('hidden');
    app.classList.remove('hidden');
    await refrescar();
  }

  /* Token */
  const tokenForm = $<HTMLFormElement>('[data-token-form]');
  const tokenInput = $<HTMLInputElement>('[data-token-input]');
  tokenForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const value = tokenInput.value.trim();
    if (!value) return;
    gateMsg.textContent = 'Comprobando token…';
    token = value;
    try {
      await api('');
      localStorage.setItem(TOKEN_KEY, token);
      tokenInput.value = '';
      gateMsg.textContent = '';
      await showApp();
    } catch (err) {
      token = '';
      gateMsg.textContent = `No sirve: ${(err as Error).message}`;
    }
  });

  $('[data-logout]').addEventListener('click', () => {
    localStorage.removeItem(TOKEN_KEY);
    token = '';
    showGate('Sesión cerrada.');
  });

  /* ---------- Secciones ---------- */

  const sForm = {
    nombre: $<HTMLInputElement>('[data-s-nombre]'),
    slug: $<HTMLInputElement>('[data-s-slug]'),
    emoji: $<HTMLInputElement>('[data-s-emoji]'),
    color: $<HTMLInputElement>('[data-s-color]'),
    orden: $<HTMLInputElement>('[data-s-orden]'),
    descripcion: $<HTMLInputElement>('[data-s-descripcion]'),
  };
  let slugSeccionManual = false;
  sForm.slug.addEventListener('input', () => (slugSeccionManual = true));
  sForm.nombre.addEventListener('input', () => {
    if (!slugSeccionManual && !editandoSeccion) sForm.slug.value = slugify(sForm.nombre.value);
  });

  function renderSecciones() {
    const ul = $('[data-secciones]');
    ul.replaceChildren();
    if (!secciones.length) {
      const li = document.createElement('li');
      li.className = 'text-sm text-muted';
      li.textContent = 'Aún no hay secciones.';
      ul.append(li);
    }
    for (const s of secciones) {
      const li = document.createElement('li');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className =
        'flex w-full items-center gap-2 rounded-2xl px-3 py-2 text-left text-sm hover:bg-surface2';
      const emoji = document.createElement('span');
      emoji.textContent = s.emoji;
      const name = document.createElement('span');
      name.className = 'font-bold';
      name.textContent = s.nombre;
      const slug = document.createElement('span');
      slug.className = 'ml-auto font-mono text-xs text-muted';
      slug.textContent = '/' + s.slug;
      btn.append(emoji, name, slug);
      btn.addEventListener('click', () => {
        editandoSeccion = s.slug;
        slugSeccionManual = true;
        sForm.nombre.value = s.nombre;
        sForm.slug.value = s.slug;
        sForm.slug.disabled = true;
        sForm.emoji.value = s.emoji;
        sForm.color.value = /^#[0-9a-f]{6}$/i.test(s.color) ? s.color : '#ffb7c5';
        sForm.orden.value = String(s.orden);
        sForm.descripcion.value = s.descripcion;
      });
      li.append(btn);
      ul.append(li);
    }
  }

  $('[data-s-nueva]').addEventListener('click', () => {
    editandoSeccion = null;
    slugSeccionManual = false;
    sForm.slug.disabled = false;
    sForm.nombre.value = '';
    sForm.slug.value = '';
    sForm.emoji.value = '✨';
    sForm.color.value = '#ffb7c5';
    sForm.orden.value = '10';
    sForm.descripcion.value = '';
  });

  $('[data-s-guardar]').addEventListener('click', async () => {
    const nombre = sForm.nombre.value.trim();
    const slug = sForm.slug.value.trim();
    if (!nombre) return say('La sección necesita un nombre.', true);
    if (!SLUG_RE.test(slug)) return say('Slug no válido: usa minúsculas, números y guiones.', true);
    if (!editandoSeccion && secciones.some((s) => s.slug === slug)) {
      return say('Ya existe una sección con ese slug.', true);
    }
    const contenido: Seccion = {
      nombre,
      emoji: sForm.emoji.value.trim() || '✨',
      color: sForm.color.value || '#ffb7c5',
      orden: Number(sForm.orden.value) || 100,
      descripcion: sForm.descripcion.value.trim(),
    };
    try {
      say('Publicando sección…');
      await commit(
        [
          {
            path: `src/content/secciones/${slug}.json`,
            contenido: JSON.stringify(contenido, null, 2) + '\n',
          },
        ],
        `admin: ${editandoSeccion ? 'editar' : 'crear'} sección ${slug}`
      );
      say(`✅ Sección "${nombre}" publicada. La web se actualiza en 1-2 min.`);
      // GitHub tarda un instante en listar el archivo recién creado
      await new Promise((r) => setTimeout(r, 1500));
      await refrescar();
    } catch (err) {
      say(`No se pudo publicar: ${(err as Error).message}`, true);
    }
  });

  /* ---------- Fichas ---------- */

  const fForm = {
    seccion: $<HTMLSelectElement>('[data-f-seccion]'),
    titulo: $<HTMLInputElement>('[data-f-titulo]'),
    slug: $<HTMLInputElement>('[data-f-slug]'),
    descripcion: $<HTMLInputElement>('[data-f-descripcion]'),
    tipos: $<HTMLInputElement>('[data-f-tipos]'),
    etiquetas: $<HTMLInputElement>('[data-f-etiquetas]'),
    orden: $<HTMLInputElement>('[data-f-orden]'),
    cuerpo: $<HTMLTextAreaElement>('[data-f-cuerpo]'),
    geo: $<HTMLInputElement>('[data-f-geo]'),
    anim: $<HTMLInputElement>('[data-f-anim]'),
    normal: $<HTMLInputElement>('[data-f-normal]'),
    shiny: $<HTMLInputElement>('[data-f-shiny]'),
    actual: $<HTMLElement>('[data-f-modelo-actual]'),
    borrar: $<HTMLButtonElement>('[data-f-borrar]'),
  };
  let slugFichaManual = false;
  let fichaCargada: Ficha | null = null;
  fForm.slug.addEventListener('input', () => (slugFichaManual = true));
  fForm.titulo.addEventListener('input', () => {
    if (!slugFichaManual && !editandoFicha) fForm.slug.value = slugify(fForm.titulo.value);
  });

  function renderFichas() {
    const list = $('[data-fichas]');
    list.replaceChildren();
    const sorted = [...fichas].sort((a, b) => a.slug.localeCompare(b.slug));
    for (const f of sorted) {
      const { data } = parseFicha(f.raw);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className =
        'flex w-full items-center gap-2 rounded-2xl px-3 py-2 text-left text-sm hover:bg-surface2';
      const title = document.createElement('span');
      title.className = 'truncate font-bold';
      title.textContent = String(data.titulo ?? f.slug);
      const sec = document.createElement('span');
      sec.className = 'ml-auto shrink-0 font-mono text-xs text-muted';
      sec.textContent = String(data.seccion ?? '');
      btn.append(title, sec);
      btn.addEventListener('click', () => cargarFicha(f));
      list.append(btn);
    }
    if (!fichas.length) {
      const p = document.createElement('p');
      p.className = 'text-sm text-muted';
      p.textContent = 'Aún no hay fichas.';
      list.append(p);
    }
  }

  function renderSelectSecciones(valor?: string) {
    fForm.seccion.replaceChildren();
    for (const s of secciones) {
      const opt = document.createElement('option');
      opt.value = s.slug;
      opt.textContent = `${s.emoji} ${s.nombre}`;
      fForm.seccion.append(opt);
    }
    if (valor) fForm.seccion.value = valor;
  }

  function limpiarFicha() {
    editandoFicha = null;
    fichaCargada = null;
    slugFichaManual = false;
    fForm.titulo.value = '';
    fForm.slug.value = '';
    fForm.slug.disabled = false;
    fForm.descripcion.value = '';
    fForm.tipos.value = '';
    fForm.etiquetas.value = '';
    fForm.orden.value = '100';
    fForm.cuerpo.value = '';
    for (const input of [fForm.geo, fForm.anim, fForm.normal, fForm.shiny]) input.value = '';
    fForm.actual.textContent = 'Sin modelo. Sube un .geo.json y una textura PNG para activarlo.';
    fForm.borrar.classList.add('hidden');
    fForm.borrar.classList.remove('inline-flex');
  }

  function cargarFicha(f: { slug: string; raw: string }) {
    const { data, body } = parseFicha(f.raw);
    editandoFicha = f.slug;
    slugFichaManual = true;
    const str = (v: unknown) => (typeof v === 'string' ? v : '');
    const arr = (v: unknown) => (Array.isArray(v) ? v.map(String) : typeof v === 'string' && v ? [v] : []);
    fichaCargada = {
      titulo: str(data.titulo),
      seccion: str(data.seccion),
      descripcion: str(data.descripcion),
      tipos: arr(data.tipos),
      etiquetas: arr(data.etiquetas),
      orden: Number(data.orden) || 100,
      modelo: str(data.modelo) || undefined,
      animacion: str(data.animacion) || undefined,
      textura: str(data.textura) || undefined,
      shiny: str(data.shiny) || undefined,
    };
    fForm.titulo.value = fichaCargada.titulo;
    fForm.slug.value = f.slug;
    fForm.slug.disabled = true;
    fForm.seccion.value = fichaCargada.seccion;
    fForm.descripcion.value = fichaCargada.descripcion;
    fForm.tipos.value = fichaCargada.tipos.join(', ');
    fForm.etiquetas.value = fichaCargada.etiquetas.join(', ');
    fForm.orden.value = String(fichaCargada.orden);
    fForm.cuerpo.value = body;
    for (const input of [fForm.geo, fForm.anim, fForm.normal, fForm.shiny]) input.value = '';
    fForm.actual.textContent = fichaCargada.modelo
      ? `Modelo actual: ${fichaCargada.modelo}. Si no subes archivos nuevos, se conserva.`
      : 'Sin modelo. Sube un .geo.json y una textura PNG para activarlo.';
    fForm.borrar.classList.remove('hidden');
    fForm.borrar.classList.add('inline-flex');
  }

  $('[data-f-nueva]').addEventListener('click', () => {
    limpiarFicha();
    renderSelectSecciones(secciones[0]?.slug);
  });

  fForm.borrar.addEventListener('click', async () => {
    if (!editandoFicha) return;
    if (!confirm(`¿Borrar la ficha "${editandoFicha}" y su modelo?`)) return;
    const slug = editandoFicha;
    const cambios: Cambio[] = [{ path: `src/content/fichas/${slug}.md`, contenido: null }];
    try {
      say('Borrando…');
      const ficha = fichas.find((f) => f.slug === slug);
      const parsed = ficha ? parseFicha(ficha.raw).data : {};
      const modelo = typeof parsed.modelo === 'string' ? parsed.modelo : '';
      const carpeta = modelo.replace(/^\/?models\//, '').split('/').slice(0, -1).join('/');
      if (carpeta) {
        const archivos = await listar(`public/models/${carpeta}`);
        for (const a of archivos) cambios.push({ path: a.path, contenido: null });
      }
      await commit(cambios, `admin: borrar ficha ${slug}`);
      say(`🗑️ Ficha "${slug}" borrada.`);
      limpiarFicha();
      renderSelectSecciones(secciones[0]?.slug);
      await refrescar();
    } catch (err) {
      say(`No se pudo borrar: ${(err as Error).message}`, true);
    }
  });

  $('[data-f-guardar]').addEventListener('click', async () => {
    const titulo = fForm.titulo.value.trim();
    const slug = fForm.slug.value.trim();
    const seccion = fForm.seccion.value;
    if (!titulo) return say('La ficha necesita un título.', true);
    if (!seccion) return say('Elige una sección (o crea una primero).', true);
    if (!editandoFicha && !SLUG_RE.test(slug)) {
      return say('Slug no válido: usa minúsculas, números y guiones.', true);
    }
    if (!editandoFicha && fichas.some((f) => f.slug === slug)) {
      return say('Ya existe una ficha con ese slug.', true);
    }

    const splitList = (v: string) =>
      v
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);

    const cambios: Cambio[] = [];
    const base = editandoFicha ? (fichaCargada ?? ({} as Ficha)) : ({} as Partial<Ficha>);
    const ficha: Ficha = {
      titulo,
      seccion,
      descripcion: fForm.descripcion.value.trim(),
      tipos: splitList(fForm.tipos.value),
      etiquetas: splitList(fForm.etiquetas.value),
      orden: Number(fForm.orden.value) || 100,
      modelo: base.modelo,
      animacion: base.animacion,
      textura: base.textura,
      shiny: base.shiny,
    };

    const geoFile = fForm.geo.files?.[0];
    const animFile = fForm.anim.files?.[0];
    const normalFile = fForm.normal.files?.[0];
    const shinyFile = fForm.shiny.files?.[0];

    const MAX = 5 * 1024 * 1024;
    for (const file of [geoFile, animFile, normalFile, shinyFile]) {
      if (file && file.size > MAX) return say(`${file.name} pesa más de 5 MB.`, true);
    }
    for (const file of [normalFile, shinyFile]) {
      if (file && !file.type.startsWith('image/png') && !file.name.toLowerCase().endsWith('.png')) {
        return say(`${file.name} no es un PNG.`, true);
      }
    }
    if (normalFile && !geoFile && !ficha.modelo) {
      return say('Para añadir un modelo también necesitas el archivo .geo.json.', true);
    }

    const carpeta = `public/models/${seccion}/${slug}`;
    const publico = `/models/${seccion}/${slug}`;

    if (geoFile) {
      let json: any;
      try {
        json = JSON.parse(await geoFile.text());
      } catch {
        return say('El archivo .geo.json no es JSON válido.', true);
      }
      if (!json?.['minecraft:geometry']) {
        return say('El .geo.json no contiene "minecraft:geometry".', true);
      }
      if (!normalFile && !ficha.textura) {
        return say('Falta la textura PNG normal del modelo.', true);
      }
      ficha.modelo = `${publico}/model.geo.json`;
      cambios.push({ path: `${carpeta}/model.geo.json`, contenido: await fileToB64(geoFile), encoding: 'base64' });
    }

    if (animFile) {
      try {
        const json = JSON.parse(await animFile.text());
        if (!json?.animations) throw new Error('sin animations');
      } catch {
        return say('El archivo de animación no tiene "animations".', true);
      }
      ficha.animacion = `${publico}/anim.animation.json`;
      cambios.push({ path: `${carpeta}/anim.animation.json`, contenido: await fileToB64(animFile), encoding: 'base64' });
    }

    if (normalFile) {
      ficha.textura = `${publico}/normal.png`;
      cambios.push({ path: `${carpeta}/normal.png`, contenido: await fileToB64(normalFile), encoding: 'base64' });
    }
    if (shinyFile) {
      ficha.shiny = `${publico}/shiny.png`;
      cambios.push({ path: `${carpeta}/shiny.png`, contenido: await fileToB64(shinyFile), encoding: 'base64' });
    }

    if (ficha.modelo && !ficha.textura) {
      return say('Un modelo necesita su textura PNG normal.', true);
    }
    if (ficha.animacion && !ficha.modelo) {
      return say('No puedes subir animación sin modelo.', true);
    }

    const cuerpo = fForm.cuerpo.value.trimEnd();
    cambios.push({
      path: `src/content/fichas/${slug}.md`,
      contenido: buildFicha(ficha, cuerpo),
    });

    try {
      say('Publicando ficha y archivos…');
      await commit(cambios, `admin: ${editandoFicha ? 'editar' : 'crear'} ficha ${slug}`);
      say(`✅ Ficha "${titulo}" publicada. La web se actualiza en 1-2 min.`);
      await new Promise((r) => setTimeout(r, 1500));
      await refrescar();
      const guardada = fichas.find((f) => f.slug === slug);
      if (guardada) cargarFicha(guardada);
    } catch (err) {
      say(`No se pudo publicar: ${(err as Error).message}`, true);
    }
  });

  /* ---------- Refresco ---------- */

  async function refrescar() {
    try {
      const [secFiles, fichaFiles] = await Promise.all([
        listar('src/content/secciones'),
        listar('src/content/fichas'),
      ]);
      secciones = await Promise.all(
        secFiles
          .filter((f) => f.name.endsWith('.json'))
          .map(async (f) => ({
            slug: f.name.replace(/\.json$/, ''),
            ...(JSON.parse(await leer(f.path)) as Seccion),
          }))
      );
      secciones.sort((a, b) => a.orden - b.orden);
      fichas = await Promise.all(
        fichaFiles
          .filter((f) => f.name.endsWith('.md'))
          .map(async (f) => ({ slug: f.name.replace(/\.md$/, ''), raw: await leer(f.path) }))
      );
      renderSecciones();
      renderFichas();
      if (!editandoFicha) renderSelectSecciones(secciones[0]?.slug);
    } catch (err) {
      say(`No se pudieron cargar los datos: ${(err as Error).message}`, true);
    }
  }

  /* ---------- Arranque ---------- */

  (async () => {
    try {
      const saved = localStorage.getItem(TOKEN_KEY);
      if (!saved) return showGate();
      token = saved;
      await api('');
      await showApp();
    } catch {
      token = '';
      localStorage.removeItem(TOKEN_KEY);
      showGate('El token guardado ya no es válido. Pega uno nuevo.');
    }
  })();
}
