import { Stage } from './stage.js';
import { initRouter } from './router.js';
import { initPalette } from './palette.js';
import { initSound } from './sound.js';
import { ignite } from './heat.js';
import { depthOf } from './shots.js';

const root = document.documentElement;
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;

let stage = null, leave = [];

// ---------------------------------------------------------------- 深度计和两只表：dτ/dt = √(1 − rs/r)

const clock = { own: 0, far: 0, at: 0 };
const span = s => {
  s = Math.floor(s);
  const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60;
  return h ? `${h} 小时 ${m} 分` : m ? `${m} 分 ${x} 秒` : `${x} 秒`;
};
// 每一站在深度计上是一格。距离取对数，越靠近视界刻度越细
const rail = $$('.gauge li a').map(a => Math.log(depthOf(a.dataset.at) - 1)), dot = $('.gauge .pos');
const place = r => {
  const d = Math.log(r - 1), n = rail.length - 1;
  for (let i = 0; i < n; i++) if (d > rail[i + 1]) return i + clamp((rail[i] - d) / (rail[i] - rail[i + 1]));
  return n;
};
const digits = r => r.toFixed(r < 2 ? 3 : r < 10 ? 2 : 1);
let shown = 1, was = '';
function tick(st) {
  const now = performance.now(), dt = Math.min(.6, (now - (clock.at || now)) / 1000);   // 切走的时间不算
  clock.at = now;
  const rate = 1 / Math.sqrt(1 - 1 / st.r);
  clock.own += dt; clock.far += dt * rate;
  const y = (place(st.r) + .5).toFixed(3);
  if (y !== was) dot.style.setProperty('--y', was = y);                                  // 亮点每帧都走，才跟得上飞行
  if ((shown += dt) < .1) return;
  shown = 0;
  for (const el of $$('[data-r]')) el.textContent = digits(st.r);
  $('[data-rate]').textContent = rate.toFixed(rate < 10 ? 2 : 1);
  const own = $('[data-own]'); if (own) { own.textContent = span(clock.own); $('[data-far]').textContent = span(clock.far); }
}

// ---------------------------------------------------------------- 每一页都要做的事

async function enter() {
  leave.forEach(f => f()); leave = [];
  for (const a of $$('a[data-at]')) a.dataset.at === root.dataset.at ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current');
  if (!still) for (const h of $$('[data-ignite]')) ignite(h);
  for (const el of $$('[data-rays]')) import('./rays.js').then(m => leave.push(m.rays(el)));
  contents();

  if (!stage) return;

  // 作品：悬停（触屏上是滚到中间）时，盘里对应的那团等离子体耀发
  const works = $$('[data-spot]');
  if (matchMedia('(hover: hover)').matches) {
    for (const w of works) {
      w.onpointerenter = w.onfocus = () => { stage.flare(w, true); sound?.ping(works.indexOf(w)); };
      w.onpointerleave = w.onblur = () => stage.flare(w, false);
    }
  } else if (works.length) {
    const io = new IntersectionObserver(es => es.forEach(e => stage.flare(e.target, e.isIntersecting)), { rootMargin: '-44% 0px -44% 0px' });
    works.forEach(w => io.observe(w)); leave.push(() => io.disconnect());
  }

  // 拖黑洞
  const hole = $('.wordmark [data-hole]');
  if (hole) {
    const hint = $('.drag-hint'); if (hint) hint.hidden = false;
    hole.onpointerdown = e => {
      if (stage.still) return;
      hole.setPointerCapture(e.pointerId); hole.classList.add('held'); stage.grab(e.clientX, e.clientY);
      hole.onpointermove = m => stage.pull(m.clientX, m.clientY);
      hole.onpointerup = hole.onpointercancel = () => { hole.onpointermove = null; hole.classList.remove('held'); stage.release(); };
    };
  }

  for (const el of $$('[data-clock], [data-depth]')) el.hidden = false;
  shown = 1;                                             // 新页面上的读数马上填上

  stage.calm = !!$('.article');                          // 读文章时黑洞安静待着，省电
  await stage.setPage();
}

// 文章有两节以上：标题下面列出来，读到哪节哪节亮
function contents() {
  const toc = $('.toc'), heads = $$('.article .prose h2');
  if (!toc || heads.length < 2) return;
  const links = heads.map((h, i) => {
    h.id ||= 's' + (i + 1);
    const a = document.createElement('a'); a.href = '#' + h.id; a.textContent = h.textContent; return a;
  });
  toc.replaceChildren(...links); toc.hidden = false;
  const mark = () => {
    let at = -1;
    heads.forEach((h, i) => { if (h.getBoundingClientRect().top < innerHeight * .4) at = i; });
    links.forEach((a, i) => a.classList.toggle('on', i === at));
  };
  mark(); addEventListener('scroll', mark, { passive: true });
  leave.push(() => removeEventListener('scroll', mark));
}

// 往下读时收起顶栏，往回滚、或到了底就放出来。顺便记下读了多少、画面该暗几成
let lastY = scrollY;
const sunk = () => {
  const room = root.scrollHeight - innerHeight;
  root.style.setProperty('--sunk', clamp(scrollY / (innerHeight * .5)).toFixed(3));
  root.style.setProperty('--read', room > innerHeight * .5 ? clamp(scrollY / room).toFixed(4) : 0);
};
addEventListener('scroll', () => {
  sunk();
  const y = scrollY, d = y - lastY;
  if (Math.abs(d) < 6) return;
  lastY = y;
  root.toggleAttribute('data-falling', d > 0 && y > innerHeight * .1 && y + innerHeight < root.scrollHeight - 80);
}, { passive: true });
addEventListener('arrive', () => { lastY = scrollY; root.removeAttribute('data-falling'); sunk(); });   // 换页、恢复位置不算「往下读」

// ---------------------------------------------------------------- 启动

let sound = null;

(async () => {
  initPalette();
  try { stage = await Stage.create($('#stage'), { still }); }
  catch (e) { console.info('黑洞没能启动，退回静态版本：', e.message); root.classList.add('no-gl'); root.classList.remove('intro', 'tight'); }
  await enter();
  initRouter({ stage, enter, still });                 // 在开场之前：它会先恢复上次的滚动位置
  if (stage) {
    stage.on(tick);
    stage.start();
    if (stage.still) setInterval(() => tick(stage), 500);                                  // 不重绘时，表也要走
    root.classList.add('gl'); stage.measure();
    $('.gauge').hidden = false;
    if (root.classList.contains('intro')) stage.playIntro().then(() => root.classList.remove('intro')); else root.classList.remove('tight');
    for (const ev of ['keydown', 'wheel', 'touchmove']) addEventListener(ev, () => stage.hurry(), { once: true, passive: true });
    sound = initSound(stage, $('[data-sound]'));
    window.stage = stage;                                                                 // 控制台里可以玩
  }
})();
