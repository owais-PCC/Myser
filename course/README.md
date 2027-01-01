# The Myserly course

The course people read on the Myserly website, and AI assistants read as text. Everything in `dist/myserly-course` is a finished static folder.

- `lessons/*.md`: the text. `{{shot name | caption}}`, `{{phones a, b | caption}}` and `{{diagram name | caption}}` place a picture. `:::practice` and `:::note` make a box. A numbered list right after a picture explains the numbers on it, so keep both in the same order.
- `diagrams.mjs`: the drawings.
- `seed.mjs`, `shoot.cjs`: fill a local server with made-up books, and take every screenshot, with its numbers, into `shots/`.
- `check-practice.mjs`: does every exercise on a local server and compares with the printed answers.

## After a screen or a rule changes

1. Start the API (8787), the website (5173) and, for the phone pictures, a web build of the app (9000).
2. `npm install`, `npm run seed`, then `npm run shots`. One part only: `npm run shots web-bank`. The bank pictures need fresh data, so seed again before taking them.
3. `npm run check`, then `npm run build`. The build stops on a broken link, a page that is too wide for a phone, or a missing picture, and makes the PDF.

`SITE=https://example.com/learn/ npm run build` sets the web address used for search engines and AI assistants. `api/scripts/deploy.mjs` does this, and puts the course online under `/learn/` of the website (ADR-043).
