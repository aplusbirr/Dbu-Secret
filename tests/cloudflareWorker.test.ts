import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import worker from '../workers/cloudflare/index.mjs';

describe('Cloudflare Worker configuration & routing', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('defines root wrangler.jsonc targeting dbu-secret and ./dist assets', () => {
    const raw = readFileSync(path.resolve(process.cwd(), 'wrangler.jsonc'), 'utf8');
    const config = JSON.parse(raw);
    expect(config.name).toBe('dbu-secret');
    expect(config.main).toBe('workers/cloudflare/index.mjs');
    expect(config.assets?.directory).toBe('./dist');
    expect(config.assets?.binding).toBe('ASSETS');
    expect(config.assets?.not_found_handling).toBe('single-page-application');
    expect(config.vars?.API_ORIGIN).toBe('https://dbu-secret-bot.vercel.app');
  });

  it('proxies /api/* and /health to API_ORIGIN and rewrites same-origin Origin header', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ ok: true }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    const req = new Request('https://dbu-secret.example.workers.dev/api/v1/confessions?limit=10', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: 'https://dbu-secret.example.workers.dev',
        referer: 'https://dbu-secret.example.workers.dev/admin',
      },
      body: JSON.stringify({ hello: 'world' }),
    });

    const assetsFetch = vi.fn();
    const res = await worker.fetch(req, {
      API_ORIGIN: 'https://dbu-secret-bot.vercel.app',
      ASSETS: { fetch: assetsFetch },
    });

    expect(res.status).toBe(200);
    expect(assetsFetch).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const [targetUrl, init] = fetchMock.mock.calls[0];
    expect(targetUrl).toBe('https://dbu-secret-bot.vercel.app/api/v1/confessions?limit=10');
    expect(init.method).toBe('POST');
    expect(init.headers.get('origin')).toBe('https://dbu-secret-bot.vercel.app');
    expect(init.headers.get('referer')).toBe('https://dbu-secret-bot.vercel.app/admin');
  });

  it('serves /admin/index.html with frame protection for /admin SPA routes', async () => {
    const assetsFetch = vi.fn(async (req: Request) => new Response(`asset:${new URL(req.url).pathname}`, { status: 200 }));

    const res = await worker.fetch(new Request('https://dbu-secret.example.workers.dev/admin/queue'), {
      ASSETS: { fetch: assetsFetch },
    });

    expect(await res.text()).toBe('asset:/admin/index.html');
    expect(res.headers.get('X-Frame-Options')).toBe('SAMEORIGIN');
    expect(res.headers.get('Content-Security-Policy')).toBe("frame-ancestors 'self'");
    expect(res.headers.get('Permissions-Policy')).toBe('camera=(), microphone=(self), geolocation=()');
  });

  it('passes static /admin/assets/* and miniapp assets straight to ASSETS binding', async () => {
    const assetsFetch = vi.fn(async (req: Request) => new Response(`asset:${new URL(req.url).pathname}`, { status: 200 }));

    const adminAsset = await worker.fetch(
      new Request('https://dbu-secret.example.workers.dev/admin/assets/index-123.js'),
      { ASSETS: { fetch: assetsFetch } },
    );
    expect(await adminAsset.text()).toBe('asset:/admin/assets/index-123.js');

    const rootPage = await worker.fetch(
      new Request('https://dbu-secret.example.workers.dev/explore'),
      { ASSETS: { fetch: assetsFetch } },
    );
    expect(await rootPage.text()).toBe('asset:/explore');
    expect(rootPage.headers.get('X-Frame-Options')).toBeNull();
  });
});
