import { visit } from './router.js';

export function initPalette() {
  const dlg = document.querySelector('.palette'), input = dlg.querySelector('input'), list = dlg.querySelector('ul');
  const btn = document.querySelector('[data-open-palette]');
  if (!dlg.showModal) return;
  btn.hidden = false;
  btn.querySelector('kbd').textContent = /Mac|iP/.test(navigator.platform) ? '⌘K' : 'Ctrl K';
  let items = null, hits = [], at = 0;

  const score = (q, it) => {
    const s = `${it.t} ${it.d || ''} ${it.g}`.toLowerCase();
    const i = s.indexOf(q); if (i >= 0) return 100 - i;
    let p = -1; for (const c of q) { p = s.indexOf(c, p + 1); if (p < 0) return -1; } return 1;
  };
  const paint = () => {
    const q = input.value.trim().toLowerCase();
    hits = (items || []).map(it => ({ it, n: q ? score(q, it) : 1 })).filter(h => h.n >= 0);
    if (q) hits.sort((a, b) => b.n - a.n);
    at = Math.min(at, Math.max(0, hits.length - 1));
    list.replaceChildren(...hits.map(({ it }, i) => {
      const li = document.createElement('li'); li.role = 'option'; li.ariaSelected = String(i === at);
      for (const k of ['t', 'd', 'g']) { const s = document.createElement('span'); s.className = k; s.textContent = it[k] || ''; li.append(s); }
      li.onpointermove = () => { if (at !== i) { at = i; mark(); } };
      li.onclick = () => run(i);
      return li;
    }));
    if (items && !hits.length) { const li = document.createElement('li'); li.className = 'none'; li.textContent = '没找到。换个词试试。'; list.append(li); }
  };
  const mark = () => [...list.children].forEach((li, i) => { li.ariaSelected = String(i === at); if (i === at) li.scrollIntoView({ block: 'nearest' }); });
  const run = i => { const h = hits[i]; if (h) { dlg.close(); visit(h.it.u); } };
  const open = async () => {
    if (dlg.open) return;
    input.value = ''; at = 0; dlg.showModal(); paint();
    if (!items) { try { items = (await (await fetch(new URL('../../index.json', import.meta.url))).json()).filter(Boolean); } catch { items = []; } paint(); }
  };

  btn.onclick = open;
  input.oninput = () => { at = 0; paint(); };
  dlg.onclick = e => { if (e.target === dlg) dlg.close(); };
  dlg.onkeydown = e => {
    if (e.isComposing) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); at = (at + (e.key === 'ArrowDown' ? 1 : -1) + hits.length) % Math.max(1, hits.length); mark(); }
    if (e.key === 'Enter') { e.preventDefault(); run(at); }
  };
  addEventListener('keydown', e => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); dlg.open ? dlg.close() : open(); }
    if (e.key === '/' && !dlg.open && !/INPUT|TEXTAREA/.test(document.activeElement.tagName)) { e.preventDefault(); open(); }
  });
}
