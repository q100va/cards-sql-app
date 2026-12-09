import { Router } from 'express';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const router = Router();
const require = createRequire(import.meta.url);
const specification = fileURLToPath(new URL('../../docs/api/openapi.json', import.meta.url));
const loopback = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
const assets = new Set(['swagger-ui.css', 'swagger-ui-bundle.js']);

router.use((req, res, next) => {
  if (process.env.NODE_ENV !== 'development' || process.env.OPENAPI_UI_ENABLED !== 'true' ||
      req.headers.host !== 'localhost:8080' || !loopback.has(req.socket.remoteAddress)) {
    return res.status(404).end();
  }
  res.set('Cache-Control', 'no-store');
  res.set('X-Content-Type-Options', 'nosniff');
  res.set('Content-Security-Policy', "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'");
  return next();
});

router.get('/', (_req, res) => res.type('html').send(`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>CARDS API</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="stylesheet" href="/api-docs/assets/swagger-ui.css"></head>
<body><div id="swagger-ui"></div>
<script src="/api-docs/assets/swagger-ui-bundle.js"></script>
<script src="/api-docs/swagger-initializer.js"></script></body></html>`));

router.get('/openapi.json', (_req, res) => res.sendFile(specification));

router.get('/swagger-initializer.js', (_req, res) => res.type('js').send(`
SwaggerUIBundle({
  url: '/api-docs/openapi.json',
  dom_id: '#swagger-ui',
  validatorUrl: null,
  persistAuthorization: false,
  requestInterceptor(request) {
    if (new URL(request.url, window.location.origin).origin !== window.location.origin) {
      throw new Error('Only the local CARDS API is available here.');
    }
    return request;
  },
});`));

router.get('/assets/:name', (req, res) => {
  if (!assets.has(req.params.name)) return res.status(404).end();
  const directory = dirname(require.resolve('swagger-ui-dist/package.json'));
  return res.sendFile(join(directory, req.params.name));
});

export default router;
