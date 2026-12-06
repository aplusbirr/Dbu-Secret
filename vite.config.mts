import fs from 'node:fs';
import path from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The Telegram Mini App (apps/miniapp) is the browser-facing app;
// the root config serves it on port 3000 for the managed preview.

const ZIP_NAME = 'dbu-confessions.zip';

function findZip() {
  const candidates = [
    path.resolve(process.cwd(), ZIP_NAME),
    path.resolve(process.cwd(), '..', ZIP_NAME),
    path.resolve(process.cwd(), '..', '..', ZIP_NAME),
  ];
  return candidates.find((p) => fs.existsSync(p)) ?? null;
}

// Serves the source archive that sits at the repository root, so the app's
// Download button works without keeping a copy inside any project folder.
function downloadArchive() {
  return {
    name: 'download-archive',
    configureServer(server: { middlewares: { use: (fn: unknown) => void } }) {
      server.middlewares.use((req: { url?: string }, res: NodeJS.WritableStream & {
        statusCode: number;
        setHeader: (k: string, v: string) => void;
        end: (body?: string) => void;
      }, next: () => void) => {
        if (req.url?.split('?')[0] !== `/${ZIP_NAME}`) return next();
        const zip = findZip();
        if (!zip) {
          res.statusCode = 404;
          res.end('Not found');
          return;
        }
        res.statusCode = 200;
        res.setHeader('Content-Type', 'application/zip');
        res.setHeader('Content-Disposition', `attachment; filename="${ZIP_NAME}"`);
        res.setHeader('Content-Length', String(fs.statSync(zip).size));
        fs.createReadStream(zip).pipe(res);
      });
    },
    generateBundle(this: { emitFile: (a: Record<string, unknown>) => void }) {
      const zip = findZip();
      if (zip) this.emitFile({ type: 'asset', fileName: ZIP_NAME, source: fs.readFileSync(zip) });
    },
  };
}

export default defineConfig({
  root: 'apps/miniapp',
  plugins: [react(), downloadArchive() as never],
  build: {
    outDir: '../../dist',
    emptyOutDir: true,
  },
  server: {
    host: '0.0.0.0',
    port: 3000,
    strictPort: true,
    allowedHosts: true,
    hmr: process.env.DISABLE_HMR !== 'true',
    proxy: {
      '/api': 'http://localhost:4000',
      '/admin': {
        target: 'http://localhost:5173',
        ws: true,
      },
    },
  },
});
