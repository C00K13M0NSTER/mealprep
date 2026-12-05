import { cloudflare } from '@cloudflare/vite-plugin';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// Workers AI only exists remotely. Local development therefore runs without it by default
// (the built-in generator takes over) and needs no Cloudflare login. To try Workers AI
// locally, log in with `npx wrangler login` and start with MEALPREP_REMOTE_BINDINGS=1.
const remoteBindings = process.env.MEALPREP_REMOTE_BINDINGS === '1';

export default defineConfig({
  plugins: [react(), tailwindcss(), cloudflare({ remoteBindings })],
});
