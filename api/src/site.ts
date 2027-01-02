// The public website, the course and the web app share this Worker's address with the API (ADR-026, ADR-043).
import type { Env } from './env.ts';

/** Addresses inside the web app. Its own router shows the right page. */
const APP = /^\/(signin|open|start|invite|new|my-plan|admin|e\/.*)$/;

/** Pages of the website, made by site/build.mjs. */
const PAGES = /^\/(plans|privacy|terms|refunds|delete-account)$/;

/** Letters and emoji that the phone app in the browser doesn't bring along. Asked for by us, so that Google never sees who reads what (ADR-051). */
const FONT = /^\/app\/fonts\/([a-z0-9]+\/v\d+\/[\w.-]+\.(?:woff2|ttf|otf))$/;

/** "no-transform" keeps Cloudflare from adding its script that counts visitors. The privacy policy says there is none. */
const UNCHANGED = 'public, max-age=0, must-revalidate, no-transform';

/** Files are found by their exact address; this is for all others. */
export async function page(request: Request, assets: NonNullable<Env['ASSETS']>): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname;
  const file = async (name: string) => {
    const found = await assets.fetch(new Request(new URL(name, url.origin), { method: request.method }));
    const answer = new Response(found.body, found);
    answer.headers.set('Cache-Control', UNCHANGED);
    return answer;
  };
  if (path === '/') return file('/index.html');
  if (path === '/learn') return Response.redirect(`${url.origin}/learn/`, 301);
  if (path === '/learn/') return file('/learn/index.html');
  if (path === '/app') return Response.redirect(`${url.origin}/app/`, 301);
  if (path === '/app/') return file('/app/index.html');
  const font = FONT.exec(path)?.[1];
  if (font) {
    const found = await fetch(`https://fonts.gstatic.com/s/${font}`, { cf: { cacheEverything: true, cacheTtl: 31_536_000 } });
    if (!found.ok) return new Response(null, { status: found.status === 404 ? 404 : 502 });
    return new Response(found.body, { headers: { 'Content-Type': `font/${path.split('.').pop()}`, 'Cache-Control': 'public, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff' } });
  }
  if (PAGES.test(path)) return file(`${path}.html`);
  if (APP.test(path)) return file('/app.html');
  const missing = await file('/404.html');
  return new Response(missing.body, { status: 404, headers: missing.headers });
}
