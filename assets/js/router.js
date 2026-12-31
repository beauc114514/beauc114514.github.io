// 站内跳转不刷新：黑洞一直在，换页就是镜头从一个地点飞到另一个。
// 任何一步失败都退回浏览器的普通跳转。
const root = document.documentElement;
const wait = ms => new Promise(r => setTimeout(r, ms));

export function initRouter({ stage, enter, still }) {
  const main = document.getElementById('main');
  const cache = new Map();
  const load = url => {
    const k = url.pathname;
    if (!cache.has(k)) cache.set(k, fetch(k, { cache: 'no-cache' }).then(r => { if (!r.ok) throw new Error(r.status); return r.text(); }).then(t => new DOMParser().parseFromString(t, 'text/html')).catch(e => { cache.delete(k); throw e; }));
    return cache.get(k);
  };
  const internal = a => {
    if (!a || a.target || a.hasAttribute('download') || a.origin !== location.origin) return null;
    const u = new URL(a.href);
    return /\.(?!html$)\w+$/.test(u.pathname) ? null : u;
  };
  const reopen = url => url.href === location.href ? location.reload() : location.assign(url);      // 交还给浏览器的普通跳转
  const jump = (hash, smooth) => {
    const el = hash && document.getElementById(decodeURIComponent(hash.slice(1)));
    scrollTo({ top: el ? el.getBoundingClientRect().top + scrollY - innerHeight * .16 : 0, behavior: smooth && !still ? 'smooth' : 'auto' });
  };

  history.scrollRestoration = 'manual';
  let here = location.pathname, busy = null, saving, trips = 0;
  // 换页途中地址已经变了、画面还是旧的，这时不能记，否则会把旧位置写进新页面
  const remember = () => { if (!busy && location.pathname === here) history.replaceState({ ...history.state, y: scrollY }, ''); };
  addEventListener('scroll', () => { clearTimeout(saving); saving = setTimeout(remember, 150); }, { passive: true });

  async function go(url, { push = true, y = null } = {}) {
    const token = busy = {}, trip = ++trips;
    root.classList.add('leaving'); root.classList.remove('intro');
    let doc;
    try { doc = await load(url); }
    catch { reopen(url); return; }
    if (busy !== token) return;
    if (doc.documentElement.dataset.v !== root.dataset.v) { reopen(url); return; }      // 网站刚更新过：旧脚本接不住新页面，整页重开
    // 镜头马上出发。旧页面的字淡掉（在首页的话，名字迎面掠过去）之后，再把新页面的字换上来
    const moving = stage && !stage.still && !stage.dead, name = moving && document.querySelector('.wordmark');
    if (stage) { stage.depart(doc.querySelector('[data-shot]')?.dataset.shot || 'far'); if (name) stage.sinkTo(1, .5); }
    await wait(name ? 470 : moving ? 230 : 0);
    if (busy !== token) return;
    clearTimeout(saving);
    if (push) history.pushState({ y: 0 }, '', url);
    here = url.pathname;
    document.title = doc.title;
    for (const k of ['page', 'at']) root.dataset[k] = doc.documentElement.dataset[k] || '';
    root.classList.add('arriving');
    main.replaceChildren(...document.importNode(doc.getElementById('main'), true).childNodes);   // 克隆：缓存还要留给下一次
    await enter();
    if (busy !== token) return;                                                                  // 途中又点了别处：由那一趟接手
    if (stage && document.querySelector('.wordmark')) stage.sinkTo(0, 1.5);
    if (y != null) scrollTo(0, y); else jump(url.hash, false);
    dispatchEvent(new Event('arrive'));
    root.classList.remove('leaving');
    busy = null;
    main.focus({ preventScroll: true });
    await wait(moving ? 340 : 0);                                                                // 镜头先飞一段，字再浮上来
    if (trip === trips) root.classList.remove('arriving');
  }

  // 整页跳走之后又按后退：浏览器可能把这一页原样端回来，还停在换页途中
  addEventListener('pageshow', e => { if (e.persisted && busy) { busy = null; root.classList.remove('leaving', 'arriving'); } });

  document.addEventListener('click', e => {
    if (e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const u = internal(e.target.closest('a')); if (!u) return;
    e.preventDefault();
    if (u.pathname === here) { if (!busy) { history.pushState({ y: scrollY }, '', u); jump(u.hash, true); } } else go(u);
  });
  document.addEventListener('pointerover', e => { const u = internal(e.target.closest?.('a')); if (u && u.pathname !== here) load(u).catch(() => {}); }, { passive: true });
  addEventListener('popstate', e => {
    if (location.pathname !== here) go(new URL(location.href), { push: false, y: e.state?.y ?? 0 });
    else if (e.state?.y != null) scrollTo(0, e.state.y); else jump(location.hash, false);
  });

  // 几个地点先取回来放着：点下去镜头就能马上出发
  const stops = [...document.querySelectorAll('.go a')].map(a => new URL(a.href));
  (window.requestIdleCallback || setTimeout)(() => stops.forEach(u => { if (u.pathname !== here) load(u).catch(() => {}); }));

  // 往下滚就是往里掉：这一页本身滚不动的时候，滚轮、上下键、上下划都是去相邻的地点
  const step = dir => {
    if (busy || root.classList.contains('intro') || document.querySelector('dialog[open]')) return false;
    const to = stops[stops.findIndex(u => u.pathname === here) + dir];
    if (!to || !stops.some(u => u.pathname === here)) return false;
    go(to); return true;
  };
  const fits = () => root.scrollHeight <= innerHeight + 2;
  let acc = 0, fresh = true, calm;
  addEventListener('wheel', e => {
    if (e.ctrlKey || !fits() || e.target.closest?.('dialog')) return;
    clearTimeout(calm); calm = setTimeout(() => { acc = 0; fresh = true; }, 170);      // 一次滑动只算一步：触控板的惯性滚完了，才认下一次
    if (!fresh) return;
    acc += e.deltaY;
    if (Math.abs(acc) > 70) { fresh = false; step(Math.sign(acc)); }
  }, { passive: true });
  addEventListener('keydown', e => {
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || !fits() || /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName)) return;
    const dir = { ArrowDown: 1, PageDown: 1, ArrowUp: -1, PageUp: -1 }[e.key];
    if (dir && step(dir)) e.preventDefault();
  });
  let from = null;
  addEventListener('touchstart', e => { from = e.touches.length === 1 && fits() && !e.target.closest('[data-hole], dialog') ? e.touches[0] : null; }, { passive: true });
  addEventListener('touchend', e => {
    if (!from) return;
    const t = e.changedTouches[0], dx = t.clientX - from.clientX, dy = t.clientY - from.clientY; from = null;
    if (Math.abs(dy) > 56 && Math.abs(dy) > 1.5 * Math.abs(dx)) step(dy < 0 ? 1 : -1);
  }, { passive: true });

  if (history.state?.y) scrollTo(0, history.state.y); else if (location.hash) jump(location.hash, false);
  dispatchEvent(new Event('arrive'));
}

export const visit = url => { const a = document.createElement('a'); a.href = url; if (a.origin !== location.origin) { a.target = '_blank'; a.rel = 'noopener'; } document.body.append(a); a.click(); a.remove(); };
