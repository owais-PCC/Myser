{{flutter_js}}
{{flutter_build_config}}

// Opens the app, or first shows how to put it on the home screen. Everything comes from our own address (ADR-051).
(() => {
  // Every version has a folder of its own, so the browser may keep its files for good and never mixes two versions.
  const own = new URL('.', document.currentScript.src).pathname;
  const $ = (id) => document.getElementById(id);
  const opening = $('opening'), install = $('install');
  const agent = navigator.userAgent;
  const iphone = /iPhone|iPad|iPod/.test(agent) || (/Macintosh/.test(agent) && navigator.maxTouchPoints > 1);
  const android = /Android/.test(agent);
  const installed = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
  const KEY = 'myserly.app.here';
  const remembered = () => { try { return localStorage.getItem(KEY); } catch { return null; } };

  const fail = () => { $('trouble').hidden = false; $('mark').style.animation = 'none'; };
  $('again').addEventListener('click', () => location.reload());

  function open() {
    install.hidden = true;
    addEventListener('flutter-first-frame', () => {
      opening.classList.add('gone');
      setTimeout(() => opening.remove(), 400);
    }, { once: true });
    const config = { entrypointBaseUrl: own, assetBase: own, canvasKitBaseUrl: `${own}canvaskit/`, fontFallbackBaseUrl: '/app/fonts/' };
    _flutter.loader.load({
      config,
      onEntrypointLoaded: async (engine) => { try { await (await engine.initializeEngine(config)).runApp(); } catch (e) { console.error(e); fail(); } },
    }).catch((e) => { console.error(e); fail(); });
  }
  // The loader doesn't report a file that didn't arrive.
  addEventListener('error', (e) => { if (e.target instanceof HTMLScriptElement) fail(); }, true);

  let offer;
  addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); offer = e; $('add').hidden = false; install.querySelector('[data-for=android]').hidden = true; });
  addEventListener('appinstalled', () => { $('add').hidden = true; $('added').hidden = false; });
  $('add').addEventListener('click', async () => { await offer.prompt(); });
  $('here').addEventListener('click', () => { try { localStorage.setItem(KEY, '1'); } catch { /* asks again next time */ } open(); });

  // Back from Google's page, which kept this one as it was: with a button that is still waiting.
  addEventListener('pageshow', (e) => { if (e.persisted) location.reload(); });

  // An installed app can sleep for days. When it wakes, it takes the newest version.
  let slept = 0;
  document.addEventListener('visibilitychange', async () => {
    if (document.hidden) { slept = Date.now(); return; }
    if (!slept || Date.now() - slept < 6 * 3600_000) return;
    const page = await fetch('/app/', { cache: 'no-store' }).then((r) => (r.ok ? r.text() : ''), () => '');
    if (page.includes('flutter_bootstrap.js') && !page.includes(own)) location.reload();
  });

  // Only says that there is no connection. It keeps no copies, so it can never show an old version.
  navigator.serviceWorker?.register('/app/sw.js', { scope: '/app/', updateViaCache: 'none' }).catch(() => {});

  if ((iphone || android) && !installed && !remembered()) {
    // WhatsApp, Facebook and others open links inside themselves.
    const inside = /FBAN|FBAV|Instagram|WhatsApp|Line\/|; wv\)/.test(agent) || (iphone && !/Safari\//.test(agent));
    for (const part of install.querySelectorAll(`[data-for=${inside ? 'inside' : iphone ? 'iphone' : 'android'}]`)) part.hidden = false;
    install.querySelector('[data-browser]').textContent = iphone ? 'Safari' : 'Chrome';
    install.hidden = false;
  } else open();
})();
