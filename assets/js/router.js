// 站内跳转不刷新：黑洞一直在，页面只是在它面前换了一段文字。
// 任何一步失败都退回浏览器的普通跳转。
const root = document.documentElement;

export function initRouter({ stage, enter, still }) {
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
    if (!el) { scrollTo(0, 0); return; }
    // 落点比区块顶部再往下一点，正好是镜头到位、标题在画面里的位置
    const extra = el.matches('.block') ? innerHeight * .16 : el.matches('.signal') ? innerHeight * 1.2 : 0;
    scrollTo({ top: el.getBoundingClientRect().top + scrollY + extra, behavior: smooth && !still ? 'smooth' : 'auto' });
  };

  history.scrollRestoration = 'manual';
  let here = location.pathname, busy = null, saving;
  // 换页途中地址已经变了、画面还是旧的，这时不能记，否则会把旧位置写进新页面
  const remember = () => { if (!busy && location.pathname === here) history.replaceState({ ...history.state, y: scrollY }, ''); };
  addEventListener('scroll', () => { clearTimeout(saving); saving = setTimeout(remember, 150); }, { passive: true });
  async function go(url, { push = true, y = null } = {}) {
    const token = busy = {};
    const page = load(url);
    root.classList.add('diving');
    stage?.canvas && root.classList.remove('intro');
    let doc;
    try { [doc] = await Promise.all([page, stage ? stage.dive() : 0]); }
    catch { reopen(url); return; }
    if (busy !== token) return;
    if (doc.documentElement.dataset.v !== root.dataset.v) { reopen(url); return; }      // 网站刚更新过：旧脚本接不住新页面，整页重开
    clearTimeout(saving);
    if (push) history.pushState({ y: 0 }, '', url);
    here = url.pathname;
    document.title = doc.title;
    root.dataset.page = doc.documentElement.dataset.page;
    document.getElementById('main').replaceChildren(...document.importNode(doc.getElementById('main'), true).childNodes);   // 克隆：缓存还要留给下一次
    await enter();
    if (y != null) scrollTo(0, y); else jump(url.hash, false);
    dispatchEvent(new Event('arrive'));
    stage?.surface();
    root.classList.remove('diving');
    busy = null;
    document.getElementById('main').focus({ preventScroll: true });
  }

  // 整页跳走之后又按后退：浏览器可能把这一页原样端回来，还停在换页途中的黑屏上
  addEventListener('pageshow', e => { if (e.persisted && busy) { busy = null; root.classList.remove('diving'); stage?.surface(); } });

  document.addEventListener('click', e => {
    if (e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const u = internal(e.target.closest('a')); if (!u) return;
    e.preventDefault();
    if (u.pathname === here) { history.pushState({ y: scrollY }, '', u); jump(u.hash, true); } else go(u);
  });
  document.addEventListener('pointerover', e => { const u = internal(e.target.closest?.('a')); if (u && u.pathname !== here) load(u).catch(() => {}); }, { passive: true });
  addEventListener('popstate', e => {
    if (location.pathname !== here) go(new URL(location.href), { push: false, y: e.state?.y ?? 0 });
    else if (e.state?.y != null) scrollTo(0, e.state.y); else jump(location.hash, false);
  });

  if (history.state?.y) scrollTo(0, history.state.y); else if (location.hash) jump(location.hash, false);
  dispatchEvent(new Event('arrive'));
}

export const visit = url => { const a = document.createElement('a'); a.href = url; if (a.origin !== location.origin) { a.target = '_blank'; a.rel = 'noopener'; } document.body.append(a); a.click(); a.remove(); };
