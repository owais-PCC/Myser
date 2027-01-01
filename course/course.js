// Remembers in this browser which practices are done, and searches the course.
{
  const load = () => { try { return JSON.parse(localStorage.getItem('myserly-course') ?? '{}'); } catch { return {}; } };
  const save = (x) => { try { localStorage.setItem('myserly-course', JSON.stringify(x)); } catch { /* It works without. */ } };
  const state = { done: {}, last: '', ...load() };
  const show = () => document.querySelectorAll('[data-lesson]').forEach((a) => a.classList.toggle('done', Boolean(state.done[a.dataset.lesson])));
  document.querySelectorAll('[data-done]').forEach((box) => {
    box.checked = Boolean(state.done[box.dataset.done]);
    box.addEventListener('change', () => { state.done[box.dataset.done] = box.checked; save(state); show(); });
  });
  show();
  const now = document.querySelector('.menu [aria-current]');
  if (now) {
    const list = now.closest('.menu');
    list.scrollTop = Math.max(0, now.offsetTop - list.offsetTop - list.clientHeight / 2);
    state.last = now.dataset.lesson; save(state); }
  const resume = document.getElementById('resume'), last = state.last && document.querySelector(`[data-lesson="${CSS.escape(state.last)}"]`);
  if (resume && last) { resume.href = last.href; resume.textContent = `Continue with lesson ${last.querySelector('b').textContent}`; resume.hidden = false; }

  const find = document.getElementById('find'), found = document.getElementById('found');
  let all;
  find?.addEventListener('input', async () => {
    const words = find.value.toLowerCase().split(/\s+/).filter((w) => w.length > 1);
    if (!words.length) { found.hidden = true; return; }
    all ??= fetch('search.json').then((r) => r.json()).catch(() => []);
    const list = (await all).map((e) => {
      const head = `${e.h} ${e.l}`.toLowerCase(), text = e.t.toLowerCase();
      if (!words.every((w) => head.includes(w) || text.includes(w))) return null;
      return { e, score: words.reduce((n, w) => n + (head.includes(w) ? 5 : 0) + Math.min(text.split(w).length - 1, 3), 0) };
    }).filter(Boolean).sort((a, b) => b.score - a.score).slice(0, 7);
    found.replaceChildren(...(list.length ? list.map(({ e }) => {
      const a = document.createElement('a'), b = document.createElement('strong'), s = document.createElement('span');
      const hit = e.t.toLowerCase().indexOf(words[0]), at = hit < 40 ? 0 : e.t.indexOf(' ', hit - 40) + 1;
      a.href = e.u; b.textContent = e.h || e.l; s.textContent = (at ? '…' : '') + e.t.slice(at, at + 110) + '…'; a.append(b, s); return a;
    }) : [Object.assign(document.createElement('p'), { textContent: 'Nothing found. Try one simple word.' })]));
    found.hidden = false;
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && found) found.hidden = true; });
  document.addEventListener('click', (e) => { if (found && !e.target.closest('.find')) found.hidden = true; });
}
