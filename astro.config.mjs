import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  site: 'https://inselse.github.io',
  base: '/pichidex',
  vite: { plugins: [tailwindcss()] },
  integrations: [sitemap()],
  build: { format: 'directory' },
});
