// 大标题逐字点燃：从看不见的冷态，经暗红、橙、黄，烧到白。
// 这里只把字拆开、排上号；怎么烧在 site.css 里（@keyframes ignite），颜色是真实的黑体色。
// 字的形状、位置都不动，变的只有颜色。读屏读整句，眼睛看单字。
export function ignite(h) {
  if (h.dataset.lit) return;
  h.dataset.lit = 1;
  const text = h.textContent.trim();
  const sr = document.createElement('span'); sr.className = 'sr'; sr.textContent = text;
  const box = document.createElement('span'); box.ariaHidden = 'true';
  [...text].forEach((c, i) => { const s = document.createElement('span'); s.textContent = c; s.style.setProperty('--n', i); box.append(s); });
  h.replaceChildren(sr, box);
}
