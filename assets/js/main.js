import { Stage } from './stage.js';
import { initRouter } from './router.js';
import { initPalette } from './palette.js';
import { initSound } from './sound.js';
import { heatText, heatTitle } from './heat.js';

const root = document.documentElement;
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;

let stage = null, leave = [];

// ---------------------------------------------------------------- 时间膨胀：dτ/dt = √(1 − rs/r)

const clock = { own: 0, far: 0, at: 0 };
const span = s => {
  s = Math.floor(s);
  const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60;
  return h ? `${h} 小时 ${m} 分` : m ? `${m} 分 ${x} 秒` : `${x} 秒`;
};
let shown = 0;
function tick(st) {
  const now = performance.now(), dt = Math.min(.6, (now - (clock.at || now)) / 1000);   // 切走的时间不算
  clock.at = now;
  const rate = 1 / Math.sqrt(1 - 1 / st.r);
  const hello = $('.hello'); if (hello) hello.style.setProperty('--away', Math.min(1, Math.max(0, scrollY / innerHeight)).toFixed(3));
  clock.own += dt; clock.far += dt * rate;
  if ((shown += dt) < .12) return;
  shown = 0;
  const b = $('.dilate b'); if (b) b.textContent = rate.toFixed(2);
  const own = $('[data-own]'); if (own) { own.textContent = span(clock.own); $('[data-far]').textContent = span(clock.far); }
}

// ---------------------------------------------------------------- 每一页都要做的事

async function enter() {
  leave.forEach(f => f()); leave = [];
  if (!still) { for (const p of $$('[data-heat]')) leave.push(heatText(p)); for (const h of $$('[data-ignite]')) leave.push(heatTitle(h)); }

  for (const el of $$('[data-rays]')) import('./rays.js').then(m => leave.push(m.rays(el)));

  const top = $('[data-top]');
  if (top) top.onclick = e => { e.preventDefault(); scrollTo({ top: 0, behavior: still ? 'auto' : 'smooth' }); };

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

  for (const el of $$('[data-clock]')) el.hidden = false;

  // 角落里的时钟：名字、标题、列表从屏幕底边经过时让开，不和它们叠在一起
  const low = new Set(), floor = new IntersectionObserver(es => {
    for (const e of es) e.isIntersecting ? low.add(e.target) : low.delete(e.target);
    root.toggleAttribute('data-covered', low.size > 0);
  }, { rootMargin: '-91% 0px 0px' });
  $$('.wordmark .run, [data-heat], .block h2, [data-list], .last > *').forEach(el => floor.observe(el));
  leave.push(() => { floor.disconnect(); root.removeAttribute('data-covered'); });

  stage.calm = !$('.hero, .lost');
  await stage.setPage();
}

// 往下掉时收起顶栏，往回滚、或到了底就放出来
let lastY = scrollY;
addEventListener('scroll', () => {
  const y = scrollY, d = y - lastY;
  if (Math.abs(d) < 6) return;
  lastY = y;
  root.toggleAttribute('data-falling', d > 0 && y > innerHeight * .1 && y + innerHeight < root.scrollHeight - 80);
}, { passive: true });
addEventListener('arrive', () => { lastY = scrollY; root.removeAttribute('data-falling'); });   // 换页、恢复位置不算「往下掉」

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
    $('.dilate').hidden = false;
    if (root.classList.contains('intro')) stage.playIntro().then(() => root.classList.remove('intro')); else root.classList.remove('tight');
    for (const ev of ['keydown', 'wheel', 'touchmove']) addEventListener(ev, () => stage.hurry(), { once: true, passive: true });
    sound = initSound(stage, $('[data-sound]'));
    window.stage = stage;                                                                 // 控制台里可以玩
  }
})();
