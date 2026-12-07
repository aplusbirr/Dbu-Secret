const DEFAULT_API_ORIGIN = 'https://dbu-secret-bot.vercel.app';

function withSecurityHeaders(response, pathname) {
  const headers = new Headers(response.headers);
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  headers.set('Permissions-Policy', 'camera=(), microphone=(self), geolocation=()');
  headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  if (pathname === '/admin' || pathname.startsWith('/admin/')) {
    headers.set('X-Frame-Options', 'SAMEORIGIN');
    headers.set('Content-Security-Policy', "frame-ancestors 'self'");
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function isApiPath(pathname) {
  return pathname === '/health' || pathname === '/api' || pathname.startsWith('/api/');
}

function isAdminSpaPath(pathname) {
  if (pathname === '/admin' || pathname === '/admin/') return true;
  if (!pathname.startsWith('/admin/')) return false;
  if (pathname.startsWith('/admin/assets/')) return false;
  const lastSegment = pathname.slice(pathname.lastIndexOf('/') + 1);
  return !lastSegment.includes('.');
}

async function proxyToApi(request, url, env, fetchImpl = fetch) {
  const apiOrigin = (env?.API_ORIGIN || DEFAULT_API_ORIGIN).replace(/\/+$/, '');
  const targetUrl = new URL(`${url.pathname}${url.search}`, apiOrigin);
  const headers = new Headers(request.headers);
  headers.delete('host');

  // Preserve same-origin frontend calls when served from *.workers.dev while keeping third-party origins intact.
  if (headers.get('origin') === url.origin) {
    headers.set('origin', apiOrigin);
  }
  if (headers.has('referer')) {
    try {
      const ref = new URL(headers.get('referer'));
      if (ref.origin === url.origin) {
        headers.set('referer', `${apiOrigin}${ref.pathname}${ref.search}`);
      }
    } catch {
      // Ignore malformed Referer headers.
    }
  }

  const init = {
    method: request.method,
    headers,
    redirect: 'manual',
  };
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    init.body = request.body;
  }

  return fetchImpl(targetUrl.toString(), init);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (isApiPath(url.pathname)) {
      return proxyToApi(request, url, env);
    }

    if (isAdminSpaPath(url.pathname)) {
      const adminUrl = new URL('/admin/index.html', url.origin);
      const assetResponse = await env.ASSETS.fetch(new Request(adminUrl.toString(), request));
      return withSecurityHeaders(assetResponse, url.pathname);
    }

    const assetResponse = await env.ASSETS.fetch(request);
    return withSecurityHeaders(assetResponse, url.pathname);
  },
};
