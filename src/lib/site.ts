export const BASE = import.meta.env.BASE_URL.replace(/\/$/, '');

/** Ruta interna con el base de GitHub Pages ya aplicado. */
export function url(path = '/') {
  return `${BASE}${path.startsWith('/') ? path : `/${path}`}`;
}

/** Colores pastel por tipo de Pokémon (clave en español, sin acentos). */
export const TIPOS: Record<string, string> = {
  normal: '#e3dcc9',
  fuego: '#ffb59e',
  agua: '#a9d6f5',
  planta: '#b7e4a8',
  electrico: '#ffe08a',
  hielo: '#bde9e8',
  lucha: '#f3b0a3',
  veneno: '#d9b3ea',
  tierra: '#e6cfa5',
  volador: '#c9d9f2',
  psiquico: '#ffb3cf',
  bicho: '#cfe3a0',
  roca: '#d9c8a3',
  fantasma: '#c3b4e0',
  dragon: '#b9b9f2',
  siniestro: '#c2b0ae',
  acero: '#cfd6e0',
  hada: '#ffc2e2',
};

export function colorTipo(tipo: string) {
  const key = tipo
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  return TIPOS[key] ?? 'var(--c-surface2)';
}

/** Nombres legibles para las animaciones de Bedrock. */
export const ANIMACIONES: Record<string, string> = {
  ground_idle: 'Idle',
  battle_idle: 'Combate',
  ground_walk: 'Caminar',
  cry: 'Grito',
  sleep: 'Dormir',
  blink: 'Parpadeo',
  physical: 'Ataque',
  faint: 'Debilitarse',
  swim: 'Nadar',
  fly: 'Volar',
  float: 'Flotar',
  water_idle: 'Idle (agua)',
  air_idle: 'Idle (aire)',
};

export function nombreAnimacion(name: string) {
  return ANIMACIONES[name] ?? name.replace(/[_.]/g, ' ');
}
