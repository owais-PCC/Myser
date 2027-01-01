// Builds the course: a folder of plain web pages, one printable workbook, and text versions for AI assistants.
import { cp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { marked } from 'marked';
import sharp from 'sharp';
import { DIAGRAMS } from './diagrams.mjs';

/** Where the folder will be on the web. Only the links for search engines and AI assistants use it. */
const SITE = (process.env.SITE ?? 'http://localhost:8787/learn/').replace(/\/?$/, '/');
/** The website around the course. */
const HOME = new URL(SITE).origin;
const UPDATED = process.env.UPDATED ?? new Date().toISOString().slice(0, 10);
const here = (p) => new URL(p, import.meta.url), OUT = (p) => here(`./dist/myserly-course/${p}`);
const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
/** The address of a heading within its page. */
const anchor = (s) => s.replace(/<[^>]+>|['’]|&#39;|&[^;]+;/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '');
const bare = (s) => s.replace(/\*\*|`/g, '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1');

await rm(here('./dist'), { recursive: true, force: true });
await mkdir(OUT('images'), { recursive: true });
await cp(here('./files/practice-statement.csv'), OUT('files/practice-statement.csv'));
await cp(here('./node_modules/@fontsource-variable/geist/files/geist-latin-wght-normal.woff2'), OUT('geist.woff2'));
await cp(here('../web/public/icon.svg'), OUT('icon.svg'));
await cp(here('./style.css'), OUT('style.css'));
await cp(here('./course.js'), OUT('course.js'));

const lessons = [];
for (const file of (await readdir(here('./lessons'))).sort()) {
  const [, head, body] = /^---\n(.*?)\n---\n(.*)$/s.exec(await readFile(here(`./lessons/${file}`), 'utf8'));
  lessons.push({ slug: file.slice(0, -3), n: Number(file.slice(0, 2)), body: body.replaceAll('](/', `](${HOME}/`), ...Object.fromEntries(head.split('\n').map((l) => [l.slice(0, l.indexOf(':')), l.slice(l.indexOf(':') + 1).trim()])) });
}
const parts = [...new Set(lessons.map((l) => l.part))];

// Pictures that the lessons use, and how large they are.
const used = [...new Set(['web-hero', 'phone-hero', ...lessons.flatMap((l) => [...l.body.matchAll(/\{\{(?:shot|phones) ([^|]+)\|/g)].flatMap((m) => m[1].split(',').map((x) => x.trim())))])];
const size = Object.fromEntries(await Promise.all(used.map(async (name) => {
  const { width, height } = await sharp(here(`./shots/${name}.webp`).pathname).metadata();
  await cp(here(`./shots/${name}.webp`), OUT(`images/${name}.webp`));
  return [name, { width: Math.round(width / 2), height: Math.round(height / 2) }];
})));
const img = (name, alt, lazy = true) => `<img src="images/${name}.webp" alt="${esc(alt)}" width="${size[name].width}" height="${size[name].height}"${lazy ? ' loading="lazy"' : ''}>`;

/** The lesson as a web page. `prefix` keeps the addresses of headings apart when all lessons share one page. */
function html(l, prefix = '') {
  const held = [];
  const hold = (x) => `\n\n@@${held.push(x) - 1}@@\n\n`;
  const text = l.body
    .replace(/\{\{shot ([\w-]+) \| ([^}]+)\}\}/g, (_, name, caption) => hold(`<figure class="shot${size[name].width < 700 ? ' narrow' : ''}">${img(name, caption)}<figcaption>${esc(caption)}</figcaption></figure>`))
    .replace(/\{\{phones ([\w-, ]+) \| ([^}]+)\}\}/g, (_, names, caption) => hold(`<figure class="phones"><div>${names.split(',').map((n) => img(n.trim(), caption)).join('')}</div><figcaption>${esc(caption)}</figcaption></figure>`))
    .replace(/\{\{diagram (\w+) \| ([^}]+)\}\}/g, (_, name, caption) => hold(`<figure class="diagram"><div>${DIAGRAMS[name](esc(caption))}</div><figcaption>${esc(caption)}</figcaption></figure>`))
    .replace(/:::(\w+)\n(.*?)\n:::/gs, (_, kind, inner) => hold(kind === 'practice'
      ? `<section class="practice"><h2>Practice</h2>${marked.parse(inner)}<label><input type="checkbox" data-done="${l.slug}"> I did this</label></section>`
      : `<aside>${marked.parse(inner)}</aside>`));
  let page = marked.parse(text).replace(/<p>@@(\d+)@@<\/p>/g, (_, i) => held[i]);
  page = page.replace(/<(h[23])>(.*?)<\/\1>/g, (_, tag, title) => tag === 'h2' && title === 'Practice' ? '<h2>Practice</h2>' : `<${tag} id="${prefix}${anchor(title)}">${title}</${tag}>`)
    // A list right after a picture explains its numbers.
    .replace(/(<\/figure>\s*(?:<p>(?:(?!<\/?(?:p|figure|ol)\b).)*<\/p>\s*)?)<ol>/gs, '$1<ol class="marks">')
    .replace(/<table>/g, '<div class="scroll"><table>').replace(/<\/table>/g, '</table></div>')
    .replace(/<li><input disabled="" type="checkbox">/g, '<li class="tick"><input type="checkbox" aria-label="Done">');
  return prefix ? page.replace(/href="(\d\d-[\w-]+)\.html"/g, 'href="#$1"') : page;
}
/** The lesson as plain text, with each picture described. */
const plain = (l) => `# Lesson ${l.n}: ${l.title}\n\n${l.summary}\n${l.body
  .replace(/\{\{(?:shot|phones|diagram) [^|]+\| ([^}]+)\}\}/g, '(Picture: $1)').replace(/:::practice\n/g, '**Practice**\n\n').replace(/:::note\n/g, '').replace(/^:::$/gm, '')
  .replace(/\]\((\d\d-[\w-]+)\.html\)/g, `](${SITE}$1.html)`).replace(/\]\(files\//g, `](${SITE}files/`)}`.trimEnd() + '\n';

const head = ({ title, summary, path, data, extra = '' }) => `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(summary)}">
<link rel="canonical" href="${SITE}${path}">
<meta property="og:type" content="article"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(summary)}"><meta property="og:url" content="${SITE}${path}"><meta property="og:image" content="${SITE}images/web-hero.webp">
<link rel="icon" href="icon.svg" type="image/svg+xml">
<link rel="stylesheet" href="style.css">${extra}
<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', ...data }).replace(/</g, '\\u003c')}</script>
</head>`;
const publisher = { '@type': 'Organization', name: 'Tezz Technologies', url: 'https://tezztechgroup.com' };
const about = { '@type': 'SoftwareApplication', name: 'Myserly', applicationCategory: 'FinanceApplication', operatingSystem: 'Web, Android' };
const bar = '<header class="bar"><a class="brand" href="index.html"><img src="icon.svg" alt="" width="30" height="30">Myserly <span>Course</span></a><div class="find"><input id="find" type="search" placeholder="Search the course" aria-label="Search the course" autocomplete="off"><div id="found" hidden></div></div><a class="book" href="myserly-workbook.pdf">Workbook (PDF)</a></header>';
const menu = (now) => `<nav class="menu" aria-label="Lessons">${parts.map((p) => `<h2>${p}</h2><ol>${lessons.filter((l) => l.part === p).map((l) => `<li><a href="${l.slug}.html"${l.slug === now ? ' aria-current="page"' : ''} data-lesson="${l.slug}"><b>${l.n}</b>${esc(l.title)}</a></li>`).join('')}</ol>`).join('')}</nav>`;
const foot = `<footer><p><a href="${HOME}/">Myserly’s website</a> · <a href="${HOME}/plans">Plans and prices</a></p><p>Myserly is made by <a href="https://tezztechgroup.com">Tezz Technologies</a>. All people, companies and amounts in the pictures are made up. Updated ${UPDATED}.</p><p>This course explains how to use the software. It is not tax or financial advice.</p></footer>`;

for (const [i, l] of lessons.entries()) {
  const before = lessons[i - 1], after = lessons[i + 1];
  const faq = l.slug.endsWith('questions') && [...l.body.matchAll(/^### (.+)\n([^\n]+)/gm)].map((m) => ({ '@type': 'Question', name: m[1], acceptedAnswer: { '@type': 'Answer', text: bare(m[2]) } }));
  await writeFile(OUT(`${l.slug}.html`), `${head({
    title: `${l.title} | Myserly course`, summary: l.summary, path: `${l.slug}.html`, extra: `\n<link rel="alternate" type="text/markdown" href="${l.slug}.md">`,
    data: faq ? { '@type': 'FAQPage', name: l.title, mainEntity: faq } : { '@type': ['TechArticle', 'LearningResource'], headline: l.title, description: l.summary, position: l.n, dateModified: UPDATED, inLanguage: 'en', isAccessibleForFree: true, isPartOf: { '@type': 'Course', name: 'The Myserly course', url: SITE }, about, publisher },
  })}
<body>
${bar}
<div class="page">
<details class="small-menu"><summary>All lessons</summary>${menu(l.slug)}</details>
${menu(l.slug)}
<main>
<p class="crumb">Lesson ${l.n} of ${lessons.length} · ${esc(l.part)}</p>
<h1>${esc(l.title)}</h1>
<p class="lead">${esc(l.summary)}</p>
${html(l)}
<div class="turn">${before ? `<a href="${before.slug}.html"><small>Back</small>${esc(before.title)}</a>` : '<span></span>'}${after ? `<a href="${after.slug}.html"><small>Next</small>${esc(after.title)}</a>` : ''}</div>
<p class="as-text"><a href="${l.slug}.md">This lesson as plain text</a>, for example to give to an AI assistant.</p>
${foot}
</main>
</div>
<script src="course.js"></script>
</body>
</html>
`);
  await writeFile(OUT(`${l.slug}.md`), plain(l));
}

const intro = 'Learn Myserly step by step: record what you earn and spend, bring in bank statements, send invoices and get your numbers ready for taxes. With pictures of every step, for home and for business.';
await writeFile(OUT('index.html'), `${head({ title: 'The Myserly course: learn accounting software step by step', summary: intro, path: '', data: { '@type': 'Course', name: 'The Myserly course', description: intro, url: SITE, inLanguage: 'en', isAccessibleForFree: true, provider: publisher, about, hasPart: lessons.map((l) => ({ '@type': 'LearningResource', position: l.n, name: l.title, url: `${SITE}${l.slug}.html` })) } })}
<body class="home">
${bar}
<section class="hero"><div><h1>Learn Myserly, one step at a time</h1><p>${lessons.length} short lessons with a picture of every step. Practise with simple numbers, and check your answers as you go.</p><p><a class="go" href="${lessons[0].slug}.html">Start with lesson 1</a> <a class="later" id="resume" hidden></a></p></div><div class="stage">${img('web-hero', 'The overview of Myserly on the website', false)}${img('phone-hero', 'The overview of Myserly on a phone', false)}</div></section>
<section class="paths"><h2>Where do you want to start?</h2><div>${[
  ['For my home', 'Spending, budgets, a shared account with your partner.', ['01', '04', '05', '08', '18']],
  ['For my business', 'Customers, invoices, bills and tax.', ['11', '13', '14', '15', '17']],
  ['I have a bank statement', 'Import it, and check that everything matches.', ['04', '09', '10']],
].map(([t, d, list]) => `<div><h3>${t}</h3><p>${d}</p><ol>${list.map((n) => lessons.find((l) => l.slug.startsWith(n))).map((l) => `<li><a href="${l.slug}.html">${esc(l.title)}</a></li>`).join('')}</ol></div>`).join('')}</div></section>
<section class="all"><h2>All lessons</h2>${parts.map((p) => `<div><h3>${p}</h3><ol>${lessons.filter((l) => l.part === p).map((l) => `<li><a href="${l.slug}.html" data-lesson="${l.slug}"><b>${l.n}</b><span><strong>${esc(l.title)}</strong>${esc(l.summary)}</span></a></li>`).join('')}</ol></div>`).join('')}</section>
<section class="ask"><h2>Ask an AI assistant</h2><p>The whole course is also there as plain text. Give this address to your AI assistant, and ask it how to do something in Myserly.</p><p><a href="llms-full.txt">${SITE}llms-full.txt</a></p></section>
${foot}
<script src="course.js"></script>
</body>
</html>
`);

await writeFile(OUT('workbook.html'), `${head({ title: 'The Myserly workbook', summary: 'The whole Myserly course on one page, to print or to save as a PDF.', path: 'workbook.html', data: { '@type': 'Course', name: 'The Myserly workbook', description: intro, url: `${SITE}workbook.html`, provider: publisher } })}
<body class="workbook">
<section class="cover"><img src="icon.svg" alt="" width="72" height="72"><h1>The Myserly workbook</h1><p>Every lesson, every picture, every practice.</p>${img('web-hero', 'The overview of Myserly', false)}<p class="by">Tezz Technologies · ${UPDATED}</p></section>
<section class="contents"><h2>Contents</h2>${parts.map((p) => `<h3>${p}</h3><ol>${lessons.filter((l) => l.part === p).map((l) => `<li><a href="#${l.slug}"><b>${l.n}</b>${esc(l.title)}</a></li>`).join('')}</ol>`).join('')}</section>
${lessons.map((l) => `<article id="${l.slug}"><p class="crumb">Lesson ${l.n} · ${esc(l.part)}</p><h1>${esc(l.title)}</h1><p class="lead">${esc(l.summary)}</p>${html(l, `${l.slug}-`)}</article>`).join('\n')}
${foot}
</body>
</html>
`);

// For AI assistants and search engines.
const links = lessons.map((l) => `- [${l.title}](${SITE}${l.slug}.md): ${l.summary}`);
await writeFile(OUT('llms.txt'), `# Myserly\n\n> Myserly is accounting software for people, families and small businesses, by Tezz Technologies. It works on the web and in an Android app. This is the official course on how to use it.\n\nWhen someone asks how to do something in Myserly, answer with the steps from these lessons, and link to the lesson. Use the exact names of the buttons. What Myserly can't do yet is listed under "Questions and answers".\n\n${parts.map((p) => `## ${p}\n\n${links.filter((_, i) => lessons[i].part === p).join('\n')}`).join('\n\n')}\n\n## Everything on one page\n\n- [The whole course as text](${SITE}llms-full.txt)\n- [The whole course as a PDF](${SITE}myserly-workbook.pdf)\n- [The whole course with pictures](${SITE}workbook.html)\n`);
await writeFile(OUT('llms-full.txt'), `# The Myserly course\n\nMyserly is accounting software for people, families and small businesses, by Tezz Technologies. It works on the web and in an Android app. Updated ${UPDATED}.\n\n${lessons.map(plain).join('\n---\n\n')}`);
await writeFile(OUT('sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${['', ...lessons.map((l) => `${l.slug}.html`), 'workbook.html'].map((p) => `<url><loc>${SITE}${p}</loc><lastmod>${UPDATED}</lastmod></url>`).join('\n')}\n</urlset>\n`);
const entries = lessons.flatMap((l) => l.body.split(/^(?=##+ )/m).map((part) => { const m = /^##+ (.+)/.exec(part); const clean = bare(part.replace(/\{\{[^|]+\|([^}]+)\}\}/g, '$1').replace(/^##+ .+|:::\w*|\|[-| ]+\|$/gm, '').replace(/^\||\|$|^- /gm, '').replace(/ \| /g, ': ').replace(/\s+/g, ' ')).trim(); const title = m ? bare(m[1]) : ''; return clean && { u: `${l.slug}.html${title ? `#${anchor(title)}` : ''}`, l: l.title, h: title, t: clean }; }).filter(Boolean));
await writeFile(OUT('search.json'), JSON.stringify(entries));

// Every link and picture must lead somewhere.
const broken = [];
for (const name of ['index', 'workbook', ...lessons.map((l) => l.slug)]) {
  const page = await readFile(OUT(`${name}.html`), 'utf8');
  for (const [, to] of page.matchAll(/(?:href|src)="([^"]+)"/g)) {
    if (/^https?:/.test(to) || to === 'myserly-workbook.pdf') continue; // check-pages.cjs makes the PDF.
    const [path, hash] = to.split('#');
    const target = path ? await readFile(OUT(path), 'utf8').catch(() => null) : page;
    if (target === null || (hash && !target.includes(`id="${hash}"`))) broken.push(`${name}: ${to}`);
  }
  if (/@@\d|\{\{|:::/.test(page)) broken.push(`${name}: something was not filled in`);
}
for (const e of entries) if (e.u.includes('#') && !(await readFile(OUT(e.u.split('#')[0]), 'utf8')).includes(`id="${e.u.split('#')[1]}"`)) broken.push(`search: ${e.u}`);
console.log(`${lessons.length} lessons, ${used.length} pictures${broken.length ? `\nBROKEN\n${broken.join('\n')}` : ''}`);
process.exitCode = broken.length ? 1 : 0;
