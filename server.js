const http  = require('http');
const https = require('https');
const url   = require('url');

const PORT = process.env.PORT || 3000;

const server = http.createServer((req, res) => {
  // CORS — allow all origins
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', '*');

  if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }

  const parsed = url.parse(req.url, true);

  // Health check
  if (parsed.pathname === '/') {
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end('Venombs Proxy OK');
    return;
  }

  // /proxy?url=https://example.com
  if (parsed.pathname === '/proxy') {
    const target = parsed.query.url;
    if (!target) {
      res.writeHead(400); res.end('Missing ?url='); return;
    }

    let targetUrl;
    try { targetUrl = new URL(target); } catch(e) {
      res.writeHead(400); res.end('Bad URL'); return;
    }

    const lib = targetUrl.protocol === 'https:' ? https : http;

    const options = {
      hostname: targetUrl.hostname,
      port:     targetUrl.port || (targetUrl.protocol === 'https:' ? 443 : 80),
      path:     targetUrl.pathname + targetUrl.search,
      method:   'GET',
      headers: {
        'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15',
        'Accept': 'text/html,application/xhtml+xml,*/*',
        'Accept-Language': 'ru,en;q=0.9',
        'Accept-Encoding': 'identity',
      }
    };

    const proxyReq = lib.request(options, (proxyRes) => {
      // Follow redirects
      if ([301,302,303,307,308].includes(proxyRes.statusCode)) {
        const location = proxyRes.headers['location'];
        if (location) {
          const newUrl = location.startsWith('http') ? location : targetUrl.origin + location;
          res.writeHead(302, { 'Location': '/proxy?url=' + encodeURIComponent(newUrl) });
          res.end(); return;
        }
      }

      // Forward headers but strip security ones
      const skip = ['x-frame-options','content-security-policy','strict-transport-security','x-content-type-options'];
      const headers = {};
      for (const [k, v] of Object.entries(proxyRes.headers)) {
        if (!skip.includes(k.toLowerCase())) headers[k] = v;
      }
      headers['access-control-allow-origin'] = '*';

      // If HTML — patch links to go through proxy
      const ct = (headers['content-type'] || '').toLowerCase();
      if (ct.includes('text/html')) {
        let body = '';
        proxyRes.setEncoding('utf8');
        proxyRes.on('data', chunk => body += chunk);
        proxyRes.on('end', () => {
          const base = targetUrl.origin;
          // Inject base tag + patch relative links
          const baseTag = `<base href="${base}">`;
          body = body.replace(/<head([^>]*)>/i, `<head$1>${baseTag}`);
          // Strip security meta tags
          body = body.replace(/<meta[^>]*(x-frame-options|content-security-policy)[^>]*>/gi, '');
          headers['content-type'] = 'text/html; charset=utf-8';
          delete headers['content-length'];
          res.writeHead(proxyRes.statusCode, headers);
          res.end(body);
        });
      } else {
        res.writeHead(proxyRes.statusCode, headers);
        proxyRes.pipe(res);
      }
    });

    proxyReq.on('error', (e) => {
      res.writeHead(502); res.end('Proxy error: ' + e.message);
    });
    proxyReq.setTimeout(15000, () => {
      proxyReq.destroy();
      res.writeHead(504); res.end('Timeout');
    });

    proxyReq.end();
    return;
  }

  res.writeHead(404); res.end('Not found');
});

server.listen(PORT, () => console.log('Venombs proxy running on port', PORT));
