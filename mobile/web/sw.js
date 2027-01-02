// Shows a page of our own when the installed app is opened without a connection. Nothing else is kept (ADR-014, ADR-051).
const OFFLINE = `<!DOCTYPE html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="theme-color" content="#052a22"><title>Myserly</title>
<style>body{margin:0;min-height:100vh;display:grid;place-content:center;justify-items:center;gap:1rem;text-align:center;padding:0 1.5rem;box-sizing:border-box;background:#052a22;color:#fff;font:17px/1.5 system-ui,sans-serif}h1{margin:0;font-size:1.7rem;letter-spacing:-.03em}p{margin:0}a{display:inline-block;margin-top:.5rem;padding:.9rem 1.8rem;border-radius:2rem;background:#fff;color:#0b5a41;font-weight:600;text-decoration:none}</style>
<h1>No connection</h1><p>Myserly needs the internet. Your books are safe.</p><a href="/app/">Try again</a></html>`;
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  if (e.request.mode !== 'navigate') return;
  e.respondWith(fetch(e.request).catch(() => new Response(OFFLINE, { headers: { 'content-type': 'text/html; charset=utf-8' } })));
});
