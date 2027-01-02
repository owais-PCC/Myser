// The public website, the course and the web app share this Worker's address with the API (ADR-026, ADR-043).
import type { Env } from './env.ts';

/** Addresses inside the web app. Its own router shows the right page. */
const APP = /^\/(signin|open|invite|new|my-plan|admin|e\/.*)$/;

/** Pages of the website, made by site/build.mjs. */
const PAGES = /^\/(plans|privacy|terms|refunds|delete-account)$/;

/** Files are found by their exact address; this is for all others. */
export async function page(request: Request, assets: NonNullable<Env['ASSETS']>): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname;
  const file = async (name: string) => assets.fetch(new Request(new URL(name, url.origin), { method: request.method }));
  if (path === '/') return file('/index.html');
  if (path === '/learn') return Response.redirect(`${url.origin}/learn/`, 301);
  if (path === '/learn/') return file('/learn/index.html');
  if (PAGES.test(path)) return file(`${path}.html`);
  if (APP.test(path)) return file('/app.html');
  const missing = await file('/404.html');
  return new Response(missing.body, { status: 404, headers: missing.headers });
}
