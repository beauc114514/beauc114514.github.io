// 随滚动逐字升温：字从看不见的冷态，经暗红、橙、黄，烧到白。颜色是真实的黑体色。
const STOPS = [[900, '#2a0b06'], [1000, '#5c1500'], [1300, '#c43a00'], [1700, '#ff7a14'], [2400, '#ffa141'], [3800, '#ffcf9c'], [6500, '#f6f4f3']];
const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const LUT = Array.from({ length: 49 }, (_, i) => {
  const p = i / 48 * (STOPS.length - 1), k = Math.min(STOPS.length - 2, Math.floor(p)), t = p - k;
  const a = hex(STOPS[k][1]), b = hex(STOPS[k + 1][1]);
  return `rgb(${a.map((v, j) => Math.round(v + (b[j] - v) * t)).join(' ')})`;
});
const clamp = x => Math.min(1, Math.max(0, x));

// wave：同时在升温的字数。at：现在烧到哪儿了，0…1
function heat(p, wave, at) {
  const html = p.innerHTML, chars = [];
  // 读屏读整句，眼睛看单字
  const sr = document.createElement('span'); sr.className = 'sr'; sr.textContent = p.innerText;
  const frag = document.createElement('span'); frag.ariaHidden = 'true';
  for (const n of [...p.childNodes]) {
    if (n.nodeType !== 3) { frag.append(n.cloneNode(true)); continue; }
    for (const c of n.textContent) { const s = document.createElement('span'); s.textContent = c; frag.append(s); chars.push({ s, k: -1 }); }
  }
  p.replaceChildren(sr, frag);
  const draw = () => {
    const head = at(innerHeight) * (chars.length + wave);
    chars.forEach((c, i) => {
      const k = Math.round(clamp((head - i) / wave) * 48);
      if (k !== c.k) { c.k = k; c.s.style.color = LUT[k]; }
    });
  };
  draw();
  addEventListener('scroll', draw, { passive: true }); addEventListener('resize', draw, { passive: true });
  return () => { removeEventListener('scroll', draw); removeEventListener('resize', draw); p.innerHTML = html; };
}

// 一段话：整屏停着，滚多少烧多少
export function heatText(p) {
  const host = p.closest('section');
  return heat(p, 11, vh => {
    const b = host.getBoundingClientRect();
    p.style.opacity = 1 - clamp(((vh - b.bottom) / vh - .1) / .28);      // 读完往上走时淡出：手机上它要从黑洞前面经过
    return clamp((-b.top + vh * .30) / (b.height - vh * 1.15));
  });
}

// 大标题：从屏幕底下升上来的路上烧白，停到位时已经是白的
export function heatTitle(h) {
  return heat(h, 2, vh => clamp((vh - h.getBoundingClientRect().top) / (vh * .34)));
}
