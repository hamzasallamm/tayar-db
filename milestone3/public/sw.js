self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (event) => {
  if (event.request.mode !== 'navigate') return;
  event.respondWith(
    fetch(event.request).catch(() => new Response(
      '<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><body style="margin:0;height:100vh;display:grid;place-items:center;background:#ff5a1f;color:#fff;font:600 18px system-ui;text-align:center"><div><div style="font-size:48px">🛵</div>You are offline.<br>Connect to the internet to use Tayar.</div></body>',
      { headers: { 'Content-Type': 'text/html' } }
    ))
  );
});
