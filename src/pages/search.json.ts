import type { APIRoute } from 'astro';
import { getCollection } from 'astro:content';
import { url } from '../lib/site';

export const GET: APIRoute = async () => {
  const [fichas, secciones] = await Promise.all([
    getCollection('fichas'),
    getCollection('secciones'),
  ]);
  const nombreSeccion = new Map(secciones.map((s) => [s.id, s.data.nombre]));

  const items = fichas.map((ficha) => ({
    t: ficha.data.titulo,
    d: ficha.data.descripcion,
    s: nombreSeccion.get(ficha.data.seccion) ?? ficha.data.seccion,
    u: url(`/${ficha.data.seccion}/${ficha.id}`),
    k: [...ficha.data.tipos, ...ficha.data.etiquetas].join(' '),
  }));

  return new Response(JSON.stringify(items), {
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
};
