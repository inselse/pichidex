import { defineCollection, z } from 'astro:content';
import { glob } from 'astro/loaders';

const secciones = defineCollection({
  loader: glob({ pattern: '*.json', base: './src/content/secciones' }),
  schema: z.object({
    nombre: z.string(),
    emoji: z.string().default('✨'),
    color: z.string().default('#FFB7C5'),
    orden: z.number().default(100),
    descripcion: z.string().default(''),
  }),
});

const fichas = defineCollection({
  loader: glob({ pattern: '*.md', base: './src/content/fichas' }),
  schema: z.object({
    titulo: z.string(),
    seccion: z.string(),
    descripcion: z.string().default(''),
    tipos: z.array(z.string()).default([]),
    etiquetas: z.array(z.string()).default([]),
    orden: z.number().default(100),
    modelo: z.string().optional(),
    animacion: z.string().optional(),
    textura: z.string().optional(),
    shiny: z.string().optional(),
  }),
});

export const collections = { secciones, fichas };
