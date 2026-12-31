// 在场 Present：一本能翻的样册。点「换成我的照片」，它就变成访客自己的那一本。
// 这一页不向任何地方发请求。访客选的照片、写的名字和字，只在这台设备上被读、缩小、排进页面。
(() => {
'use strict';
const PRICE = 68;      // 预计售价，元 / 本。改成 0，页面上就没有价格
const NOTIFY = '';     // 「开放印制时通知我」点开的地址（一张收联系方式的表单）。空着就不显示这个按钮

const root = document.documentElement;
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;

// ———————————————————————————————————————— 进场
// 先做这一段：后面哪里出了错，字也都已经在了
root.classList.add('js');
{
  const groups = ['.head', '.lines', '.unbox li', '.top', '.viewer', '.card', '.shelf', '.steps', '.after', '.spec', '.faq', '.end .say'];
  const items = $$(groups.join(','));
  for (const e of items) { e.dataset.in = ''; const sibs = [...e.parentElement.children].filter(x => 'in' in x.dataset && !x.hidden); e.style.setProperty('--d', Math.max(0, Math.min(sibs.indexOf(e), 5))); }
  $$('.copy').forEach((c, i) => c.style.setProperty('--i', i));
  const all = [...items, $('.copies')];
  if (!('IntersectionObserver' in window) || still) all.forEach(e => e.classList.add('in'));
  else {
    const io = new IntersectionObserver(es => es.forEach(e => {
      if (!e.isIntersecting) return;
      const t = e.target, row = t.matches('.unbox li, .card') ? [...t.parentElement.children] : [t];   // 一排横着滑的：第一个露出来，整排一起显。手机上后面几个在屏幕外面，等不到
      row.forEach(x => { x.classList.add('in'); io.unobserve(x); });
    }), { rootMargin: '0px 0px -8% 0px' });
    all.forEach(e => io.observe(e));
  }
  addEventListener('error', () => all.forEach(e => e.classList.add('in')));
}

// 横着滑的那几排，图是懒加载的；但浏览器只看它离屏幕上下有多远，左右在屏幕外面的要等滑过去才开始读。
// 所以快滚到的时候，把这一排的图一次读完
const warm = (box, then) => {
  const go = () => { $$('img[loading="lazy"]', box).forEach(i => { i.loading = 'eager'; }); then?.(); };
  if (!('IntersectionObserver' in window)) return go();
  const io = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) { io.disconnect(); go(); } }, { rootMargin: '150% 0px' });
  io.observe(box);
};
$$('.unbox, .cards').forEach(e => warm(e));

// ———————————————————————————————————————— 数字和日期，都写成汉字
const D = '〇一二三四五六七八九';
const cn = n => n < 10 ? '零一二三四五六七八九'[n] : n < 20 ? '十' + (n % 10 ? D[n % 10] : '') : n < 100 ? D[n / 10 | 0] + '十' + (n % 10 ? D[n % 10] : '') : String(n);
const cnYear = y => [...String(y)].map(d => D[d]).join('');
const md = d => `${cn(d.getMonth() + 1)}月${cn(d.getDate())}日`;
const sameDay = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
const clock = d => {
  const h = d.getHours();
  if (h === 0) return '零点';
  return (h < 5 ? '凌晨' : h < 8 ? '清晨' : h < 12 ? '上午' : h < 13 ? '中午' : h < 17 ? '下午' : h < 19 ? '傍晚' : h < 23 ? '晚上' : '夜里') + (h % 12 === 2 ? '两' : cn(h % 12 || 12)) + '点';
};
const p2 = n => String(n).padStart(2, '0');
function spanDots(a, b) {          // 封面上：2026.10.02 — 04
  const s = `${a.getFullYear()}.${p2(a.getMonth() + 1)}.${p2(a.getDate())}`;
  if (sameDay(a, b)) return s;
  if (a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth()) return `${s} — ${p2(b.getDate())}`;
  return `${s} — ${a.getFullYear() === b.getFullYear() ? '' : b.getFullYear() + '.'}${p2(b.getMonth() + 1)}.${p2(b.getDate())}`;
}
function spanCn(a, b) {            // 版权页上：二〇二六年十月二日至四日
  const s = `${cnYear(a.getFullYear())}年${md(a)}`;
  if (sameDay(a, b)) return s;
  if (a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth()) return `${s}至${cn(b.getDate())}日`;
  return `${s}至${a.getFullYear() === b.getFullYear() ? '' : cnYear(b.getFullYear()) + '年'}${md(b)}`;
}

// ———————————————————————————————————————— 四本样册
// 一本册子：照片、封面、谁寄的（from）、寄给谁（to）、自己留不留一本（self）、那天谁在场（there，只印在最后一页）。
// 寄给谁和谁在场是两回事：十六个人的生日可以只印一本。
// each 是每一本里不一样的东西：一句话（words 是打的字，ink 是手写的），和一张只印在这一本里的照片（only）
const SELF = '自己';
const shots = list => list.map(([n, r, t, where, hero]) => ({ src: `img/${n}.webp`, r, t: new Date(t), where, hero }));
const only = (n, r = .667) => ({ src: `img/${n}.webp`, r });
const ink = (n, w) => ({ src: `img/${n}.webp`, w });         // w：占页宽的百分之几（_make/images.py 量出来的）
const BOOKS = {
  shan: {
    title: '山里的三天', place: '莫干山', color: 'cang', cover: 'img/cover.webp',
    from: '阿宇', to: ['小周', '阿宁', '大刘', '老陈'], self: true, there: ['阿宇', '小周', '阿宁', '大刘', '老陈'],
    each: {
      小周: { words: '那天早上六点，只有你陪我起来看了日出。', ink: ink('h1', 61), only: only('o1') },
      阿宁: { words: '你拍了我们所有人，所以这次多放了几张你的照片。', ink: ink('h2', 71), only: only('o2') },
      大刘: { words: '打牌那晚你赢了所有人，下次轮到你请。', ink: ink('h3', 59), only: only('o3') },
      老陈: { words: '下次还是你开车，我们负责睡觉。', ink: ink('h4', 39), only: only('o4') },
      自己: { words: '记得常约他们出来。', ink: ink('h5', 48), only: only('o5') },
    },
    photos: shots([
      ['m02', 1.5, '2026-10-02T15:10', '庾村'], ['m15', 1.5, '2026-10-02T15:30', '门廊'], ['m03', .667, '2026-10-02T16:55', '竹林'], ['m14', 1.5, '2026-10-02T17:05', '竹林'], ['m04', .667, '2026-10-02T17:20', '竹林'],
      ['m07', 1.5, '2026-10-02T19:30', '院子', true], ['m12', 1.5, '2026-10-02T23:10', '屋里'],
      ['m11', 1.5, '2026-10-03T06:20', '水库'], ['m09', .667, '2026-10-03T08:05', '屋里'], ['m06', 2.2, '2026-10-03T11:20', '山脊'],
      ['m05', 1.5, '2026-10-03T12:40', '山下'], ['m08', .667, '2026-10-03T21:15', '院子'],
      ['m01', 1.5, '2026-10-04T06:05', '露台'], ['m10', 1.5, '2026-10-04T10:00', '露台'], ['m13', 1.5, '2026-10-04T15:20', '回程'],
    ]),
  },
  zu: {
    title: '合租的最后一晚', place: '北京', color: 'su', cover: 'img/c-zu.webp',
    from: '苗苗', to: ['小武', '老顾', '嘉禾'], self: true, there: ['苗苗', '小武', '老顾', '嘉禾'],
    each: {
      小武: { words: '三年里的灯泡，都是你换的。' },
      老顾: { words: '那只箱子，你坐上去才关得上。' },
      嘉禾: { words: '冰箱上那张便利贴，你带走，别丢了。' },
      自己: { words: '钥匙交了，人没散。' },
    },
    photos: shots([
      ['z1', 1.5, '2026-06-30T17:40', '客厅'], ['z2', .667, '2026-06-30T18:20', '厨房'], ['s1', .8, '2026-06-30T20:10', '客厅'],
      ['z3', 1.5, '2026-06-30T21:30', '阳台', true], ['z4', 1.5, '2026-06-30T23:20', '客厅'],
      ['z5', 1.5, '2026-06-30T23:50', '门口'], ['z6', .667, '2026-07-01T08:10', '窗台'], ['z7', 1.5, '2026-07-01T09:00', '客厅'],
    ]),
  },
  nai: {
    title: '奶奶八十岁', place: '徐州', color: 'zhe', cover: 'img/c-nai.webp',
    from: '朵朵', to: ['奶奶'], self: false,
    there: ['奶奶', '大伯', '大伯母', '爸爸', '妈妈', '小叔', '小婶', '姑姑', '姑父', '堂哥', '嫂子', '表姐', '阿哲', '朵朵', '豆豆', '壮壮'],
    each: { 奶奶: { words: '奶奶，人都到齐了，您数数。', ink: ink('hk', 63) } },
    photos: shots([
      ['n1', 1.5, '2026-02-20T09:20', '厨房'], ['n2', .667, '2026-02-20T10:10', '院子'], ['n3', 1.5, '2026-02-20T11:30', '院子', true],
      ['n4', 1.5, '2026-02-20T12:15', '堂屋'], ['s2', .8, '2026-02-20T12:50', '堂屋'], ['n5', .667, '2026-02-20T14:00', '窗边'],
      ['n6', 1.5, '2026-02-20T15:10', '院子'], ['n7', 1.5, '2026-02-20T17:20', '门口', true],
    ]),
  },
  bi: {
    title: '毕业以后，第十年', place: '哈尔滨', color: 'qing', cover: 'img/c-bi.webp',
    from: '晓东', to: ['老宋', '大鹏', '阿敏', '琪琪', '思远', '小北', '丽丽'], self: true, there: ['晓东', '老宋', '大鹏', '阿敏', '琪琪', '思远', '小北', '丽丽'],
    each: {
      老宋: { words: '火车晚点两个小时，大鹏一直在站台上。' },
      大鹏: { words: '江面上你摔了四次，我们都数着。' },
      阿敏: { words: '你带来的那张老照片，我们又照着找了一遍。' },
      琪琪: { words: '那串冰糖葫芦，算我欠你的。' },
      思远: { words: '铁锅炖是你点的，也是你吃完的。' },
      小北: { words: '十年了，还是你最后一个到。' },
      丽丽: { words: '下一次，去你那儿。' },
      自己: { words: '下一次，别再等三年。' },
    },
    photos: shots([
      ['b1', 1.5, '2026-01-17T13:40', '站台'], ['b2', .667, '2026-01-17T16:50', '街上'], ['b3', 1.5, '2026-01-17T18:30', '饭馆'], ['s3', .8, '2026-01-17T21:40', '校门口'],
      ['b4', 1.5, '2026-01-18T09:50', '江面', true], ['b5', .667, '2026-01-18T13:20', '教学楼'], ['b6', 1.5, '2026-01-18T13:40', '操场'], ['b7', 1.5, '2026-01-18T17:30', '车窗'],
    ]),
  },
};
for (const id in BOOKS) Object.assign(BOOKS[id], { id, tone: 'color', who: 0 });

// 访客自己的那一本，从某一本样册起步，但只借它的照片和封面颜色：照片在选好自己的之前占个位置，不带日期和地点。
// 名字、寄语、书名、独有的照片一个都不带过来，所以不会有样册里的话留在访客的册子里
const lend = b => ({ base: b.id, photos: b.photos.map(({ src, r, hero }) => ({ src, r, hero })), cover: b.cover });
const blank = b => ({ ...lend(b), mine: true, own: false, title: '', place: '', from: '', to: [], self: true, there: [], each: {}, color: b.color, tone: 'color', who: 0 });

const copies = b => [...b.to, ...(b.self ? [SELF] : [])];       // 要印哪几本：寄给谁在前，自己那本排最后
const mineOf = (b, name) => b.each[name] || {};
// 这一本第一页上的字是手写的，就返回那张图；是打的字就没有
const inkOf = m => m.by === 'pen' ? m.pen?.src && { src: m.pen.src, w: PADW } : m.by === 'snap' ? m.snap : m.by === 'type' ? null : m.ink;

// ———————————————————————————————————————— 排版
// 版式只有一种。规则不多：横的照片占满版心，竖的照片居中；隔几张放一张小的，让页面喘口气；
// 每三张竖图里有一张出血；最宽的和最好的那张横图跨页。几张照片分属几天，就在每天开头留一页只写日期。
const A = 200 / 148;                       // 页面的高宽比。下面的数都是百分比：横向按页宽，纵向按页高
const OUT = 11, INN = 9, TOP = 9.5, BOT = 13, TW = 100 - OUT - INN;

function arrange(photos, offset) {
  const days = [];
  for (const p of photos) {
    const last = days[days.length - 1];
    if (last && (!p.t || !last.date || sameDay(last.date, p.t))) last.list.push(p); else days.push({ date: p.t || null, list: [p] });
  }
  const dated = days.length > 1 && days.every(d => d.date);
  let hero = photos.find(p => p.hero);
  if (!hero && photos.length >= 8) {       // 没人指定：从中间那一段里挑最清楚的一张横图
    const mid = photos.slice(photos.length * .3 | 0, Math.ceil(photos.length * .8)).filter(p => p.r > 1.3 && p.r < 1.75);
    hero = mid.sort((a, b) => (b.sharp || 0) - (a.sharp || 0))[0];
  }
  const pages = [];
  pages.pulled = 0;                        // 有几张照片为了垫页被挪到了前面（先后乱了，越少越好）
  const onLeft = () => (pages.length + offset) % 2 === 0;
  // 跨页要从左页起，差一页的时候先不动照片的先后：把前面「一页两张」的拆开，或者把相邻的两张横图并到一页
  const shift = () => {
    for (let j = pages.length - 1; j >= 0 && pages[j].kind !== 'spanR'; j--) {
      const a = pages[j], b = pages[j + 1];
      if (a.kind === 'two') { pages.splice(j, 1, { kind: 'one', p: a.a, size: 'L', high: true }, { kind: 'one', p: a.b, size: 'L', high: false }); return true; }
      if (b && a.kind === 'one' && b.kind === 'one' && a.size !== 'P' && b.size !== 'P') { pages.splice(j, 2, { kind: 'two', a: a.p, b: b.p }); return true; }
    }
    return false;
  };
  const wide = p => p.r >= 1.9, across = p => wide(p) || p.hero || p === hero;
  let k = 0, tall = 0;
  const one = p => p.r < .95 ? { kind: ++tall % 3 === 2 ? 'bleed' : 'one', p, size: 'P' } : { kind: 'one', p, size: k % 4 === 3 ? 'S' : 'L', high: k % 2 === 0 };
  for (const day of days) {
    if (dated) pages.push({ kind: 'day', date: day.date });
    const L = day.list;
    for (let i = 0; i < L.length; i++) {
      const p = L[i], nx = L[i + 1];
      if (across(p)) {
        if (!onLeft() && !shift()) {       // 实在挪不开：拿后面一张先垫上，没有就空一页
          if (nx && !across(nx)) { pages.push(one(nx)); k++; i++; pages.pulled++; } else pages.push({ kind: 'blank' });
        }
        pages.push({ kind: 'spanL', p, full: !wide(p) }, { kind: 'spanR', p, full: !wide(p) });
        continue;
      }
      if (p.r >= .95 && k % 4 === 1 && nx && nx.r >= .95 && !across(nx)) { pages.push({ kind: 'two', a: p, b: nx }); i++; k++; continue; }
      pages.push(one(p)); k++;
    }
  }
  return pages;
}

// 整本：扉页 + 照片 +（一个对开，放只印在这一本里的那张）+ 版权页，凑成 4 的倍数（锁线是一帖一帖订的）。
// 两种起法（扉页后面空不空一页）里挑照片先后不乱、空白页少的
function compose(b) {
  const extra = mineOf(b, copies(b)[b.who]).only, tail = extra ? 3 : 1;
  const build = offset => {
    const body = arrange(b.photos, offset);
    const all = [{ kind: 'ded' }, ...(offset ? [{ kind: 'blank' }] : []), ...body];
    all.pulled = body.pulled;
    const spare = () => (4 - (all.length + tail) % 4) % 4;
    // 先别留白。最后一个跨页之后还能动：差得多，就把挨着的横图两张并一页，少印几页；差得少，就把「一页两张」的拆开
    const pairs = []; for (let j = all.length - 2; j > 0 && all[j + 1].kind !== 'spanR'; j--) if ([all[j], all[j + 1]].every(p => p.kind === 'one' && p.size !== 'P')) { pairs.push(j); j--; }
    if (spare() > 1 && pairs.length >= 4 - spare()) pairs.slice(0, 4 - spare()).forEach(j => all.splice(j, 2, { kind: 'two', a: all[j].p, b: all[j + 1].p }));
    for (let j = all.length - 1; j >= 0 && spare() && all[j].kind !== 'spanR'; j--)
      if (all[j].kind === 'two') all.splice(j, 1, { kind: 'one', p: all[j].a, size: 'L', high: true }, { kind: 'one', p: all[j].b, size: 'L', high: false });
    const f = spare(), white = n => Array.from({ length: n }, () => ({ kind: 'blank' }));
    all.push(...white(f % 2),                                       // 那个对开要从左页起
      ...(extra ? [{ kind: 'onlyt' }, { kind: 'one', p: extra, size: extra.r < .95 ? 'P' : 'L', tag: 'onlyp' }] : []),
      ...white(f >> 1), { kind: 'colo' }, ...white(f >> 1));
    return all;
  };
  const cost = a => a.pulled * 10 + a.filter(p => p.kind === 'blank').length;      // 照片的先后比少一页空白要紧
  const a = build(0), c = build(1);
  return cost(c) < cost(a) ? c : a;
}

const img = (src, cls) => { const i = new Image(); i.loading = 'lazy'; i.decoding = 'async'; i.src = src; i.alt = ''; i.draggable = false; if (cls) i.className = cls; return i; };
const caption = p => p.t && p.exact !== false ? `${p.where ? p.where + '　' : ''}${clock(p.t)}` : '';
// 从哪天到哪天。照片里没带拍摄时间就是不知道，册子上不写日期，不拿今天去充数
function range(b) {
  const ts = b.photos.filter(p => p.t && p.exact !== false).map(p => +p.t);
  return ts.length ? [new Date(Math.min(...ts)), new Date(Math.max(...ts))] : null;
}
// 一个分句一个 span：换行的时候尽量断在标点后面
const clauses = s => (s.match(/[^，。；！？、,.;!?]+[，。；！？、,.;!?]*/g) || [s]).map(t => el('span', '', t));
const SHADE = { su: 'light', zhe: 'mid', qing: 'dark', mo: 'dark' };

function pageEl(pg, side, no, b) {
  const e = el('div', `page ${side}${pg.tag ? ' ' + pg.tag : ''}`), typed = b.mine ? 'typed' : '';      // 访客打的字不在切出来的字体里，整段交给系统宋体
  const x0 = side === 'l' ? OUT : INN;
  const put = (p, x, y, w, h) => { const i = img(p.src); i.style.cssText = `left:${x.toFixed(2)}%;top:${y.toFixed(2)}%;width:${w.toFixed(2)}%;height:${h.toFixed(2)}%`; e.append(i); };
  const note = (p, x, y, q) => { const t = [...new Set([caption(p), q ? caption(q) : ''])].filter(Boolean).join('　／　'); if (!t) return; const c = el('p', 'cap', t); c.style.cssText = `left:${x.toFixed(2)}%;top:${y.toFixed(2)}%`; e.append(c); };
  const all = copies(b), name = all[b.who];
  let folio = true;
  if (pg.kind === 'one') {
    const p = pg.p;
    let w, h, x, y;
    // 宽是页宽的百分之几，高是页高的百分之几，两者之间差一个页面的高宽比：h = w / (r·A)
    if (pg.size === 'P') { h = 66; w = Math.min(TW, h * p.r * A); h = w / (p.r * A); x = x0 + (TW - w) / 2; y = TOP + 1.5; }
    else if (pg.size === 'S') { w = 56; h = w / (p.r * A); x = side === 'l' ? OUT : 100 - OUT - w; y = 100 - BOT - h - 7; }
    else { w = TW; h = w / (p.r * A); if (h > 62) { h = 62; w = h * p.r * A; } x = x0 + (TW - w) / 2; y = pg.high ? TOP : (100 - h) / 2 - 5; }
    put(p, x, y, w, h); note(p, x, y + h + 1.7);
  } else if (pg.kind === 'two') {
    let w = TW, ha = w / (pg.a.r * A), hb = w / (pg.b.r * A);
    const gap = 2.4, room = 100 - TOP - BOT - 4;
    if (ha + hb + gap > room) { const s = room / (ha + hb + gap); w *= s; ha *= s; hb *= s; }
    const x = x0 + (TW - w) / 2;
    put(pg.a, x, TOP, w, ha); put(pg.b, x, TOP + ha + gap, w, hb); note(pg.a, x, TOP + ha + gap + hb + 1.7, pg.b);
  } else if (pg.kind === 'bleed') { put(pg.p, 0, 0, 100, 100); folio = false; }
  else if (pg.kind === 'day') {
    const d = el('p', 'day', md(pg.date)); d.append(el('small', '', '星期' + '日一二三四五六'[pg.date.getDay()])); e.append(d);
  } else if (pg.kind === 'ded') {                       // 扉页：给谁、一句话、谁寄的
    e.classList.add('ded');
    const m = mineOf(b, name), hand = inkOf(m), to = el('p', 'to');
    to.append(el('i', '', '给'), name ? el('b', name === SELF ? '' : typed, name) : el('b', 'ghost', '名字'));
    e.append(to);
    if (hand) { const i = img(hand.src, 'ink'); i.style.width = `${hand.w.toFixed(1)}%`; i.alt = m.words || ''; e.append(i); }
    else if (m.words) { const w = el('p', `words ${typed}`); w.append(...clauses(m.words)); e.append(w); }
    if (b.from) e.append(el('p', `from ${typed}`, `${b.from}　寄`));
    folio = false;
  } else if (pg.kind === 'onlyt') {                     // 只印在这一本里的那张：左边一句话，右边照片
    e.classList.add('onlyt'); const w = el('p', 'words'); w.append(...clauses(name === SELF ? '这一张，只留给自己。' : '这一张，只印在你的这一本里。')); e.append(w); folio = false;
  } else if (pg.kind === 'colo') {
    e.classList.add('colo');
    const blk = el('div', 'block'), n = all.length, when = range(b), line = [when && spanCn(...when), b.place].filter(Boolean).join('　'), ed = el('p');
    blk.append(el('b', b.title ? typed : 'ghost', b.title || '书名'));
    if (line) blk.append(el('p', '', line));
    if (b.there.length) blk.append(el('p', typed, '在场　' + b.there.join('　')));
    if (n === 1) ed.append('只印了这', el('span', 'n', '一'), '本');
    else if (n) ed.append('共印', el('span', 'n', n === 2 ? '两' : cn(n)), '本　此为第', el('span', 'n', cn(b.who + 1)), '本');
    blk.append(ed, el('span', 'seal', '在场'));
    e.append(blk, el('p', 'tiny', '在场　制')); folio = false;
  } else if (pg.kind === 'inside') { e.className = 'page inside'; e.style.setProperty('--cv', `var(--${b.color})`); folio = false; }
  else if (pg.kind === 'spanL' || pg.kind === 'spanR') folio = !pg.full;
  else folio = false;
  if (folio) { const f = el('span', 'folio', no); f.lang = 'en'; e.append(f); }
  return e;
}

function coverEl(b) {
  const e = el('div', `page cover ${SHADE[b.color] || ''}`), when = range(b), t = b.title || '书名';
  e.style.setProperty('--cv', `var(--${b.color})`);
  const tip = el('div', 'tip'), pic = img(b.cover); pic.loading = 'eager'; tip.append(pic);
  const ttl = el('p', `ttl ${b.title ? b.mine ? 'typed' : '' : 'ghost'}`, t); ttl.style.setProperty('--k', Math.min(1, 9 / t.length).toFixed(3));      // 书名长了就小一号
  e.append(tip, ttl);
  if (when) { const d = el('p', 'date', spanDots(...when)); d.lang = 'en'; e.append(d); }
  return e;
}

// ———————————————————————————————————————— 翻页。这一页上只有一本册子：看的时候是样册，做的时候是访客自己的
let mode = 'read', book = BOOKS.shan, mine = null;
const cur = () => mode === 'make' ? mine : book;
const sec = $('#book'), studio = $('.studio'), desk = $('.desk'), box = $('.viewer'), track = $('.track');
const pos = $('[data-pos]'), prev = $('[data-prev]'), next = $('[data-next]'), see = $('[data-see]');
const narrow = matchMedia('(max-width: 680px)');
const paged = () => narrow.matches && mode === 'read';          // 手机上看样册，一页停一次；其余时候一个对开停一次
const stops = () => $$(paged() ? '.page' : '.spread', track);
const centre = e => { const r = e.getBoundingClientRect(), t = track.getBoundingClientRect(); return r.left + r.width / 2 - t.left - t.width / 2; };
const nearest = () => { const s = stops(); let best = 0, d = Infinity; s.forEach((e, i) => { const c = Math.abs(centre(e)); if (c < d) { d = c; best = i; } }); return [best, s]; };
const mark = () => { const [i, s] = nearest(); pos.textContent = `${i + 1} / ${s.length}`; prev.disabled = i === 0; next.disabled = i === s.length - 1; };
// 滚到某一页正中。已经在那儿了就不动：带吸附的滚动条，哪怕只往回挪零点几个像素，浏览器也会当成「往回翻一页」
const go = (to, smooth = true) => { const dx = centre(to); if (Math.abs(dx) > 1.5) track.scrollTo({ left: track.scrollLeft + dx, behavior: smooth && !still ? 'smooth' : 'auto' }); };
const turn = dir => { const [i, s] = nearest(); go(s[Math.max(0, Math.min(s.length - 1, i + dir))]); };
const leaf = sel => { const p = $(sel, track); return p && (paged() ? p : p.closest('.spread')); };
// 翻到某一页（'.cover'、'.ded'、'.onlyp'）：改了书名就看封面，改了名字就看扉页
const show = (sel, smooth = true) => requestAnimationFrame(() => { const p = leaf(sel); if (p) go(p, smooth); });
let hot = false;                                                // 快滚到这一本了：里面的图不再等

function render() {
  const b = cur(), all = copies(b), frag = document.createDocumentFragment();
  b.who = Math.max(0, Math.min(b.who, all.length - 1));
  const first = el('div', 'spread single'); first.append(coverEl(b)); frag.append(first);
  const seq = [{ kind: 'inside' }, ...compose(b), { kind: 'inside' }];
  for (let i = 0; i < seq.length; i += 2) {
    const sp = el('div', 'spread'), L = seq[i];
    sp.append(pageEl(L, 'l', i, b), pageEl(seq[i + 1], 'r', i + 1, b));
    if (L.kind === 'spanL') {
      const im = img(L.p.src, 'across');
      if (L.full) im.style.cssText = 'top:0;height:100%';
      else {
        const h = 100 * (296 / 200) / L.p.r, y = (100 - h) / 2 - 3;
        im.style.cssText = `top:${y.toFixed(2)}%;height:${h.toFixed(2)}%`;
        const t = caption(L.p);
        if (t) { const c = el('p', 'cap', t); c.style.cssText = `right:${OUT / 2}%;top:${(y + h + 2).toFixed(2)}%;z-index:2`; sp.append(c); }
      }
      sp.append(im);
    }
    frag.append(sp);
  }
  if (hot) frag.querySelectorAll('img').forEach(i => { i.loading = 'eager'; });
  const keep = track.scrollLeft;
  track.replaceChildren(frag);
  track.scrollLeft = keep;
  box.dataset.tone = b.tone;
  box.classList.toggle('own', !!b.own);
  // 给谁：样册下面一排，表单里一排，同一组名字
  for (const w of $$('[data-who]')) {
    const had = w.contains(document.activeElement);
    w.replaceChildren(...all.map((name, i) => {
      const m = mineOf(b, name), bt = el('button', [b.mine && name !== SELF && 'typed', b.mine && (inkOf(m) || m.words || m.only) && 'done'].filter(Boolean).join(' '), name);
      bt.type = 'button'; bt.setAttribute('aria-pressed', i === b.who);
      bt.onclick = () => { b.who = i; render(); show('.ded'); if (b.mine) each(); };
      return bt;
    }));
    if (had) w.children[b.who]?.focus({ preventScroll: true });
  }
  const name = all[b.who];
  see.hidden = b.mine || !mineOf(b, name).only;
  if (!see.hidden) see.textContent = `有一张照片，只印在${name}这一本里`;
  requestAnimationFrame(mark);
}
prev.onclick = () => turn(-1);
next.onclick = () => turn(1);
see.onclick = () => show('.onlyp');
let ticking = 0;
track.addEventListener('scroll', () => { if (!ticking) ticking = requestAnimationFrame(() => { ticking = 0; mark(); }); }, { passive: true });
track.addEventListener('keydown', e => { const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (d) { e.preventDefault(); turn(d); } });
addEventListener('resize', mark);
// 用鼠标也能拖着翻
track.addEventListener('pointerdown', e => {
  if (e.pointerType !== 'mouse' || e.button) return;
  const x0 = e.clientX, s0 = track.scrollLeft; let moved = false;
  const move = m => { if (!moved && Math.abs(m.clientX - x0) < 4) return; moved = true; track.classList.add('grabbing'); track.scrollLeft = s0 - (m.clientX - x0); };
  const up = () => {
    removeEventListener('pointermove', move); removeEventListener('pointerup', up);
    if (!moved) return;
    const [i, s] = nearest();
    go(s[i]);
    setTimeout(() => track.classList.remove('grabbing'), 420);
  };
  addEventListener('pointermove', move); addEventListener('pointerup', up);
});

// ———————————————————————————————————————— 看 ↔ 做，和换一本
const f = k => $(`[data-f="${k}"]`);
const begun = () => mine && (mine.own || mine.title || mine.from || mine.to.length || Object.keys(mine.each).length);
function dress() {                                              // 按现在的状态把这一节摆好
  const making = mode === 'make', say = $('[data-say]');
  sec.dataset.mode = mode; desk.hidden = !making;
  if (making) say.textContent = '试做一本';
  else say.replaceChildren(...$(`[data-card="${book.id}"] [data-story]`).cloneNode(true).childNodes);
  $$('[data-card]').forEach(c => { c.hidden = c.dataset.card === book.id; });
  $('[data-make]').textContent = begun() ? '接着做我的那本' : '换成我的照片';
  render();
  track.scrollTo({ left: 0, behavior: 'auto' });
}
const seen = e => { const r = e.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth; };
const bring = smooth => scrollTo({ top: $('.top').getBoundingClientRect().top + scrollY - (narrow.matches ? 0 : 18), behavior: smooth && !still ? 'smooth' : 'instant' });
// 换状态的时候，让那本书自己移过去、变大或变小（浏览器支持视图过渡的话）；不支持，或者那本书这会儿不在屏幕上，就换好了再滚过去
function morph(from, change) {
  if (still || !document.startViewTransition || !from || !seen(from)) { change(); bring(true); return; }
  let to;
  from.style.viewTransitionName = 'book';
  const t = document.startViewTransition(() => { from.style.viewTransitionName = ''; change(); bring(false); to = $('.spread', track); to.style.viewTransitionName = 'book'; });
  t.finished.finally(() => { if (to) to.style.viewTransitionName = ''; });
}
const hash = h => { try { history.replaceState(null, '', h); } catch { /* 从磁盘打开的时候，有的浏览器不让改 */ } };
const spread = () => { const [i, s] = nearest(); return s[i].closest('.spread'); };
// land：换好以后焦点给谁。要在换的那一刻给，早了那个按钮还没出现
const focus = s => { if (s) $(s).focus({ preventScroll: true }); };
function read(id = book.id, from = spread(), land) {
  if (mode === 'read' && id === book.id) { bring(true); return; }
  morph(from, () => { mode = 'read'; book = BOOKS[id]; book.who = 0; dress(); focus(land); });
  hash('#book');
}
function make(from = spread(), land) {
  if (mode === 'make') { bring(true); return; }
  if (!mine) mine = blank(book);
  else if (!mine.own && mine.base !== book.id) Object.assign(mine, lend(book), mine.picked ? {} : { color: book.color });     // 还没放自己的照片，就跟着换成刚才看的那本
  morph(from, () => { mode = 'make'; dress(); fill(); focus(land); });
  hash('#try');
}
$('[data-make]').onclick = () => make(spread(), '[data-pick]');
$('[data-back]').onclick = () => read(book.id, spread(), '[data-make]');
$$('[data-open]').forEach(bt => { bt.onclick = () => read(bt.dataset.open, $('.mini', bt.closest('.card')), '.track'); });      // 点过的那张卡片会收起来，焦点交给册子，方向键就能翻页
$$('a[href="#try"]').forEach(a => a.addEventListener('click', e => { e.preventDefault(); make(); }));
$$('a[href="#book"]').forEach(a => a.addEventListener('click', e => { e.preventDefault(); read(); }));

// ———————————————————————————————————————— 把访客的照片读进来
// 拍摄时间只认照片自己带的（EXIF）。文件的修改时间多半是下载的时间，写到页面上会是错的，不如不写。
async function shotAt(file) {
  try {
    const v = new DataView(await file.slice(0, 262144).arrayBuffer());
    if (v.getUint16(0) !== 0xFFD8) return null;
    for (let o = 2; o + 4 < v.byteLength;) {
      const m = v.getUint16(o), len = v.getUint16(o + 2);
      if ((m & 0xFF00) !== 0xFF00) break;
      if (m === 0xFFE1 && v.getUint32(o + 4) === 0x45786966) {
        const t = o + 10, le = v.getUint16(t) === 0x4949, u16 = p => v.getUint16(p, le), u32 = p => v.getUint32(p, le);
        const find = (ifd, tag) => { for (let i = 0, n = u16(ifd); i < n; i++) if (u16(ifd + 2 + i * 12) === tag) return ifd + 2 + i * 12; return 0; };
        const str = e => { const n = u32(e + 4), p = n > 4 ? t + u32(e + 8) : e + 8; let s = ''; for (let i = 0; i < n - 1; i++) s += String.fromCharCode(v.getUint8(p + i)); return s; };
        const ifd0 = t + u32(t + 4), sub = find(ifd0, 0x8769);
        const e = (sub && find(t + u32(sub + 8), 0x9003)) || find(ifd0, 0x0132);
        const mm = e && /^(\d{4}):(\d\d):(\d\d) (\d\d):(\d\d):(\d\d)/.exec(str(e));
        return mm && +mm[1] > 1990 ? new Date(+mm[1], mm[2] - 1, +mm[3], +mm[4], +mm[5], +mm[6]) : null;
      }
      o += 2 + len;
    }
  } catch { /* 读不出来就当没有 */ }
  return null;
}

async function decode(file) {
  try { return await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch { /* 换一条路 */ }
  const url = URL.createObjectURL(file);
  try { const i = new Image(); i.src = url; await i.decode(); return i; } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
}

// 一张照片：缩到够印在这一页上的大小，顺手量两样东西——有多清楚、长什么样（用来认出连拍）
async function take(file) {
  const src = await decode(file), w = src.width || src.naturalWidth, h = src.height || src.naturalHeight;
  const s = Math.min(1, 1600 / Math.max(w, h));
  const c = document.createElement('canvas'); c.width = Math.round(w * s); c.height = Math.round(h * s);
  c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
  src.close?.();
  const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', .86));
  const k = 160 / Math.max(w, h), a = document.createElement('canvas'); a.width = Math.max(12, Math.round(w * k)); a.height = Math.max(12, Math.round(h * k));
  const ax = a.getContext('2d', { willReadFrequently: true }); ax.drawImage(c, 0, 0, a.width, a.height);
  const px = ax.getImageData(0, 0, a.width, a.height).data, W = a.width, H = a.height, g = new Float32Array(W * H);
  for (let i = 0; i < g.length; i++) g[i] = px[i * 4] * .299 + px[i * 4 + 1] * .587 + px[i * 4 + 2] * .114;
  let sum = 0, sq = 0, n = 0;                                              // 清晰度：拉普拉斯算子的方差
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const i = y * W + x, v = 4 * g[i] - g[i - 1] - g[i + 1] - g[i - W] - g[i + W]; sum += v; sq += v * v; n++; }
  const sharp = sq / n - (sum / n) ** 2;
  const cell = (cx, cy) => { let t = 0, m = 0; for (let y = cy * H / 8 | 0; y < ((cy + 1) * H / 8 | 0); y++) for (let x = cx * W / 9 | 0; x < ((cx + 1) * W / 9 | 0); x++) { t += g[y * W + x]; m++; } return t / (m || 1); };
  const hash = []; for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) hash.push(cell(x, y) > cell(x + 1, y));    // 差值哈希，64 位
  return { src: URL.createObjectURL(blob), r: w / h, sharp, hash };
}
const apart = (a, b) => a.reduce((n, v, i) => n + (v !== b[i]), 0);

let urls = [];                                                              // 访客照片的临时地址，用完要还
async function load(files) {
  const stat = $('[data-stat]'), say = (t, busy) => { stat.textContent = t; stat.classList.toggle('busy', !!busy); };
  files = [...files].filter(f => !f.type || f.type.startsWith('image/'));
  if (!files.length) return;
  const over = files.length > 60; if (over) files = files.slice(0, 60);
  const got = []; let bad = 0;
  for (let i = 0; i < files.length; i++) {
    say(`正在看第 ${i + 1} 张，共 ${files.length} 张……`, true);
    try { const p = await take(files[i]); p.t = await shotAt(files[i]); p.i = i; got.push(p); } catch { bad++; }
  }
  if (!got.length) { say('这几张都读不出来。换成 JPG 或 PNG 再试一次。'); return; }
  const timed = got.every(p => p.t);
  for (const p of got) { p.exact = timed; if (!timed) p.t = null; }
  if (timed) got.sort((a, b) => a.t - b.t || a.i - b.i);
  // 连拍：挨着的两张太像，只留清楚的那张
  let same = 0; const kept = [];
  for (const p of got) {
    const q = kept[kept.length - 1];
    if (q && apart(q.hash, p.hash) <= 9) { same++; if (p.sharp > q.sharp) { URL.revokeObjectURL(q.src); kept[kept.length - 1] = p; } else URL.revokeObjectURL(p.src); }
    else kept.push(p);
  }
  // 糊的：比这一批的中位数差得远的
  const med = [...kept].map(p => p.sharp).sort((a, b) => a - b)[kept.length >> 1];
  let soft = 0; const clear = kept.filter(p => { if (kept.length - soft > 6 && p.sharp < med * .22) { soft++; URL.revokeObjectURL(p.src); return false; } return true; });
  // 太多：均匀地抽
  const MAX = 36; let use = clear;
  if (clear.length > MAX) { use = Array.from({ length: MAX }, (_, i) => clear[Math.round(i * (clear.length - 1) / (MAX - 1))]); clear.forEach(p => use.includes(p) || URL.revokeObjectURL(p.src)); }
  urls.forEach(u => URL.revokeObjectURL(u)); urls = use.map(p => p.src);
  const cover = [...use].filter(p => p.r > 1.15).sort((a, b) => b.sharp - a.sharp)[0] || use[0];
  Object.assign(mine, { photos: use, cover: cover.src, own: true });
  const why = [same && `${cn(same)}张太像`, soft && `${cn(soft)}张是糊的`, bad && `${cn(bad)}张读不出来`].filter(Boolean);
  say(`${cn(got.length + bad)}张里用了${cn(use.length)}张${why.length ? '：' + why.join('，') : ''}。${over ? '只看了前六十张。' : ''}${timed ? '' : '照片里没带拍摄时间，就按你选的顺序排了。'}${use.length < 8 ? '不到八张，真要印的话还得再添几张。' : ''}`);
  render(); show('.cover');
}
const pick = (sel, fn) => $(sel).addEventListener('change', e => { const fs = [...e.target.files]; e.target.value = ''; if (fs.length) fn(fs); });
pick('[data-pick]', load);
for (const ev of ['dragenter', 'dragover']) addEventListener(ev, e => { if (e.dataTransfer?.types?.includes('Files')) e.preventDefault(); });
addEventListener('drop', e => { if (e.dataTransfer?.files?.length) { e.preventDefault(); const fs = [...e.dataTransfer.files]; make(); load(fs); } });

// ———————————————————————————————————————— 整本的：书名、封面、颜色、谁在场、谁寄的、寄给谁。改了就翻到看得见的那一页
// 用输入法打字的时候等字上了屏再改，不然册子上会先闪过一串拼音
const typing = (k, fn) => { const i = f(k); i.addEventListener('input', e => { if (!e.isComposing) fn(i.value); }); i.addEventListener('compositionend', () => fn(i.value)); };
const names = s => [...new Set(s.split(/[、,，;；\s]+/).map(x => x.trim().slice(0, 8)).filter(Boolean))].slice(0, 30);
typing('title', v => { mine.title = v.trim(); render(); show('.cover'); });
typing('there', v => { mine.there = names(v); render(); show('.colo'); });
typing('from', v => { mine.from = v.trim(); render(); show('.ded'); });
typing('to', v => {
  const was = mine.to, now = names(v).filter(n => n !== SELF);
  const diff = now.map((n, i) => n === was[i] ? -1 : i).filter(i => i >= 0);
  if (was.length === now.length && diff.length === 1) {          // 只改了其中一个名字（多半是正在一个字一个字地打）：写给这个人的东西跟着走
    const a = was[diff[0]], z = now[diff[0]];
    if (mine.each[a] && !mine.each[z]) { mine.each[z] = mine.each[a]; delete mine.each[a]; }
  }
  mine.to = now;
  if (diff.length) mine.who = diff[0];                           // 翻到正在写的这个人的那一本
  render(); show('.ded'); each(); total();
});
f('self').addEventListener('change', e => { mine.self = e.target.checked; render(); each(); total(); });
$$('input[name="tone"]').forEach(i => i.addEventListener('change', () => { mine.tone = i.value; render(); }));
$$('input[name="cover"]').forEach(i => i.addEventListener('change', () => { mine.color = i.value; mine.picked = true; render(); show('.cover'); }));

// ———————————————————————————————————————— 每一本里不一样的：一句话（打字、手写，或者拍下写在纸上的字），和一张只印在这一本里的照片
const whom = () => copies(mine)[mine.who];
const own = () => { const n = whom(); return mine.each[n] || (mine.each[n] = { by: 'type', words: '' }); };
function each() {                                               // 表单里「给谁」那一块，跟着当前这一本走
  const n = whom(), c = $('.each');
  c.hidden = !n; if (!n) return;
  const m = mineOf(mine, n), by = m.by || 'type';
  c.dataset.by = by; $(`input[name="by"][value="${by}"]`).checked = true;
  f('words').value = m.words || '';
  pad.set(m.pen?.strokes || []);
  $('[data-snapstat]').textContent = m.snap ? '字已经印在第一页上了。' : '深色的笔，白纸，让纸占满画面。';
  const pic = $('[data-onlypic]'); pic.hidden = !m.only; if (m.only) pic.src = m.only.src; else pic.removeAttribute('src');
  $('[data-onlyoff]').hidden = !m.only;
}
$$('input[name="by"]').forEach(i => i.addEventListener('change', () => { own().by = i.value; each(); render(); show('.ded'); }));
typing('words', v => { own().words = v.replace(/\s*\n\s*/g, '').replace(/\s+/g, ' ').trim(); render(); show('.ded'); });      // 那一栏能换行，印出来是一句话
pick('[data-only]', async ([file]) => {
  const m = own();
  try { const p = await take(file); if (m.only) URL.revokeObjectURL(m.only.src); m.only = { src: p.src, r: p.r }; } catch { $('[data-onlytext]').textContent = '这张读不出来，换一张'; return; }
  each(); render(); show('.onlyp');
});
$('[data-onlyoff]').onclick = () => { const m = own(); URL.revokeObjectURL(m.only.src); delete m.only; each(); render(); show('.ded'); };

// 手写：写成什么样就印成什么样。坐标都按手写区的宽算，所以屏幕多大都一样
const PADW = 74, PADR = 1.7, NIB = .0082, INK = '#2a2723';      // 印在页面上占页宽的百分之几；手写区的宽高比；笔尖多粗；墨色
const half = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
function draw(g, s, from = 1, live = false) {                   // 一笔：中点连中点的二次曲线，线宽跟着快慢变
  g.strokeStyle = g.fillStyle = INK; g.lineCap = g.lineJoin = 'round';
  if (s.length === 1) { g.beginPath(); g.arc(s[0][0], s[0][1], s[0][2] * .62, 0, 7); g.fill(); return; }
  for (let i = from; i < s.length; i++) {
    const a = s[i - 1], b = s[i], p = i > 1 ? half(s[i - 2], a) : a, q = i === s.length - 1 && !live ? b : half(a, b);
    g.lineWidth = (a[2] + b[2]) / 2; g.beginPath(); g.moveTo(p[0], p[1]); g.quadraticCurveTo(a[0], a[1], q[0], q[1]); g.stroke();
  }
}
const pad = (() => {
  const c = $('[data-pad]'), g = c.getContext('2d'); let list = [], line = null, t0 = 0;
  const paint = () => {
    const w = c.clientWidth; if (!w) return;
    const d = w * Math.min(3, devicePixelRatio || 1); c.width = d; c.height = d / PADR; g.setTransform(d, 0, 0, d, 0, 0);
    list.forEach(s => draw(g, s)); c.parentElement.classList.toggle('wrote', !!list.length);
  };
  const keep = () => {
    const m = own(); let src = '';
    if (list.length) { const o = document.createElement('canvas'), k = o.getContext('2d'); o.width = 1100; o.height = 1100 / PADR; k.scale(1100, 1100); list.forEach(s => draw(k, s)); src = o.toDataURL(); }
    m.by = 'pen'; m.pen = list.length ? { strokes: list, src } : null;
    render(); show('.ded');
  };
  const at = e => { const r = c.getBoundingClientRect(); return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.width]; };
  const press = e => e.pointerType === 'pen' && e.pressure ? .45 + e.pressure * 1.1 : 0;
  c.addEventListener('pointerdown', e => {
    if (e.button) return;
    e.preventDefault(); try { c.setPointerCapture(e.pointerId); } catch { /* 有的旧浏览器不让 */ }
    t0 = e.timeStamp; line = [[...at(e), NIB * (press(e) || 1.05)]]; draw(g, line); c.parentElement.classList.add('wrote');
  });
  c.addEventListener('pointermove', e => {
    if (!line) return;
    for (const m of e.getCoalescedEvents?.().length ? e.getCoalescedEvents() : [e]) {
      const [x, y] = at(m), z = line[line.length - 1], far = Math.hypot(x - z[0], y - z[1]);
      if (far < .0025) continue;
      const v = far / Math.max(1, m.timeStamp - t0); t0 = m.timeStamp;                    // 写得快，线就细一点
      line.push([x, y, z[2] * .65 + NIB * (press(m) || Math.max(.6, 1.25 - v * 260)) * .35]);
      draw(g, line, line.length - 1, true);
    }
  });
  const lift = () => { if (!line) return; list = [...list, line]; line = null; paint(); keep(); };
  c.addEventListener('pointerup', lift); c.addEventListener('pointercancel', lift);
  $('[data-undo]').onclick = () => { if (list.length) { list = list.slice(0, -1); paint(); keep(); } };
  $('[data-wipe]').onclick = () => { if (list.length) { list = []; paint(); keep(); } };
  if ('ResizeObserver' in window) new ResizeObserver(paint).observe(c);
  return { set: s => { list = s; paint(); } };
})();

// 拍纸条：把字从纸上提出来。先认出纸：从画面中间最亮、最没有颜色的一格往外长，明暗慢慢变的算同一张纸
// （窗边的纸一头亮一头暗），突然变的（桌面、信封）就是边；中间的洞是字，填上。返回每一格在不在纸上、那里的纸有多亮
const CELL = 16;
function findPaper(d, W, H) {
  const gw = Math.ceil(W / CELL), gh = Math.ceil(H / CELL), G = gw * gh, lum = new Float32Array(G), low = new Float32Array(G), tint = new Float32Array(G);
  for (let i = 0; i < G; i++) {
    const X = i % gw * CELL, Y = (i / gw | 0) * CELL, hi = new Uint32Array(256), lo = new Uint32Array(256); let n = 0;
    for (let y = Y; y < Math.min(H, Y + CELL); y++) for (let x = X; x < Math.min(W, X + CELL); x++) { const k = (y * W + x) * 4; hi[Math.max(d[k], d[k + 1], d[k + 2])]++; lo[Math.min(d[k], d[k + 1], d[k + 2])]++; n++; }
    const top = h => { let v = 255, m = n * .15; while (v > 1 && (m -= h[v]) > 0) v--; return v; };      // 一格里最亮的那一成半是纸，不是字
    lum[i] = top(hi); low[i] = top(lo); tint[i] = 1 - low[i] / lum[i];
  }
  let seed = 0, best = -1e9;
  for (let y = gh * .25 | 0; y < gh * .75; y++) for (let x = gw * .25 | 0; x < gw * .75; x++) { const i = y * gw + x, s = lum[i] * (1 - 2 * tint[i]); if (s > best) { best = s; seed = i; } }
  const near = i => [i % gw ? i - 1 : -1, i % gw < gw - 1 ? i + 1 : -1, i - gw, i + gw].filter(k => k >= 0 && k < G);
  const spread = (from, ok) => { const on = new Uint8Array(G), q = [...from]; q.forEach(i => { on[i] = 1; }); while (q.length) { const c = q.pop(); for (const k of near(c)) if (!on[k] && ok(k, c)) { on[k] = 1; q.push(k); } } return on; };
  const sheet = spread([seed], (k, c) => lum[k] > lum[c] * .86 && lum[k] < lum[c] * 1.17 && Math.abs(tint[k] - tint[c]) < .07 && tint[k] < tint[seed] + .13);
  const rim = []; for (let i = 0; i < G; i++) if (!sheet[i] && (i < gw || i >= G - gw || i % gw === 0 || i % gw === gw - 1)) rim.push(i);
  const out = spread(rim, k => !sheet[k]);                                                                  // 从画面四边走得到的才是外面
  const inside = Uint8Array.from(out, (o, i) => { if (o) return 0; for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) { const X = i % gw + x, Y = (i / gw | 0) + y; if (X >= 0 && X < gw && Y >= 0 && Y < gh && out[Y * gw + X]) return 0; } return 1; });      // 贴着边的那一圈不要
  if (inside.reduce((n, v) => n + v, 0) < G * .05) return null;
  let bg = Float32Array.from(low), w = Float32Array.from(sheet);                                            // 纸色抹匀两遍；字上的格子没有纸色，从旁边补
  for (let pass = 0; pass < 2; pass++) {
    const nb = new Float32Array(G), nw = new Float32Array(G);
    for (let i = 0; i < G; i++) { let s = 0, n = 0; for (let y = -2; y <= 2; y++) for (let x = -2; x <= 2; x++) { const X = i % gw + x, Y = (i / gw | 0) + y; if (X < 0 || X >= gw || Y < 0 || Y >= gh) continue; const k = Y * gw + X; s += bg[k] * w[k]; n += w[k]; } nb[i] = n ? s / n : bg[seed]; nw[i] = n ? 1 : 0; }
    bg = nb; w = nw;
  }
  return { gw, gh, inside, bg };
}
async function liftInk(file) {
  const src = await decode(file), w0 = src.width || src.naturalWidth, h0 = src.height || src.naturalHeight, s = Math.min(1, 1400 / Math.max(w0, h0));
  const c = document.createElement('canvas'), W = c.width = Math.round(w0 * s), H = c.height = Math.round(h0 * s), g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(src, 0, 0, W, H); src.close?.();
  const d = g.getImageData(0, 0, W, H).data, paper = findPaper(d, W, H);
  if (!paper) return null;
  const { gw, gh, inside, bg } = paper, dark = new Float32Array(W * H), hist = new Uint32Array(101); let N = 0;      // 比那里的纸暗多少
  for (let y = 0; y < H; y++) {
    const fy = Math.max(0, Math.min(gh - 1, y / CELL - .5)), y0 = fy | 0, y1 = Math.min(gh - 1, y0 + 1), ty = fy - y0;
    for (let x = 0; x < W; x++) {
      if (!inside[(y / CELL | 0) * gw + (x / CELL | 0)]) continue;
      const fx = Math.max(0, Math.min(gw - 1, x / CELL - .5)), x0 = fx | 0, x1 = Math.min(gw - 1, x0 + 1), tx = fx - x0, i = y * W + x;
      const p = (bg[y0 * gw + x0] * (1 - tx) + bg[y0 * gw + x1] * tx) * (1 - ty) + (bg[y1 * gw + x0] * (1 - tx) + bg[y1 * gw + x1] * tx) * ty;
      const k = Math.max(0, 1 - Math.min(d[i * 4], d[i * 4 + 1], d[i * 4 + 2]) / Math.max(1, p)); dark[i] = k; hist[k * 100 | 0]++; N++;
    }
  }
  let top = 100, m = N * .006; while (top > 0 && (m -= hist[top]) > 0) top--;       // 最深的那千分之六有多深，就是墨有多黑
  if (top < 20) return null;
  const strong = Math.max(.14, top / 100 * .45), weak = strong * .5, seenAt = new Uint8Array(W * H), stack = new Int32Array(W * H), keep = [];
  const off = (x, y) => x < 1 || y < 1 || x >= W - 1 || y >= H - 1 || !inside[(y / CELL | 0) * gw + (x / CELL | 0)];
  for (let i = 0; i < W * H; i++) {
    if (seenAt[i] || dark[i] < weak) continue;
    let n = 0, area = 0, core = 0, edge = 0, xa = W, xb = 0, ya = H, yb = 0; const from = []; stack[n++] = i; seenAt[i] = 1;
    while (n) {
      const q = stack[--n], x = q % W, y = q / W | 0; area++; from.push(q); if (dark[q] >= strong) core++;
      if (x < xa) xa = x; if (x > xb) xb = x; if (y < ya) ya = y; if (y > yb) yb = y;
      for (const [X, Y] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) { if (off(X, Y)) { edge++; continue; } const j = Y * W + X; if (!seenAt[j] && dark[j] >= weak) { seenAt[j] = 1; stack[n++] = j; } }
    }
    const bw = xb - xa + 1, bh = yb - ya + 1, big = Math.max(bw / W, bh / H);
    // 不要的：小点；连到纸边上的（影子）；又长又细的（折痕、横格线）；一整块黑的（纸上贴的照片）
    if (core >= 10 && area >= 18 && edge < 3 && !(big > .35 && area < bw * bh * .06) && !(area > W * H * .012 && area > bw * bh * .4)) keep.push({ from, xa, xb, ya, yb });
  }
  if (keep.length < 2 || keep.reduce((n, k) => n + k.from.length, 0) > N * .3) return null;
  const xa = Math.min(...keep.map(k => k.xa)) - 3, xb = Math.max(...keep.map(k => k.xb)) + 3, ya = Math.min(...keep.map(k => k.ya)) - 3, yb = Math.max(...keep.map(k => k.yb)) + 3, w = xb - xa + 1, h = yb - ya + 1;
  const o = document.createElement('canvas'); o.width = w; o.height = h; const og = o.getContext('2d'), out = og.createImageData(w, h);
  for (const k of keep) for (const q of k.from) {
    const j = (((q / W | 0) - ya) * w + q % W - xa) * 4;
    out.data[j] = 42; out.data[j + 1] = 39; out.data[j + 2] = 35; out.data[j + 3] = Math.min(255, (dark[q] - weak) / (strong * .9) * 255);
  }
  og.putImageData(out, 0, 0);
  // 印多大：一个字大约是页宽的百分之六；再宽不过四分之三页，再高不过四分之一页
  const tall = keep.map(k => k.yb - k.ya + 1).sort((a, b) => a - b)[keep.length * .8 | 0];
  return { src: o.toDataURL(), w: w * Math.min(PADW / w, 34 / h, 6 / tall) };
}
pick('[data-snap]', async ([file]) => {
  const stat = $('[data-snapstat]'), m = own(); stat.textContent = '正在把字提出来……';                // m 先记下来：等的时候可能已经切到另一个人了
  let got = null; try { got = await liftInk(file); } catch { /* 读不出来，和没找到字一样处理 */ }
  if (!got) { stat.textContent = '没找到字。用深色的笔写在白纸上，拍的时候让纸占满画面。'; return; }
  Object.assign(m, { by: 'snap', snap: got }); each(); render(); show('.ded');
});

// ———————————————————————————————————————— 印几本、多少钱
function total() {
  const n = copies(mine).length, t = $('[data-total]');
  t.replaceChildren(n ? `共 ${n} 本` : '还没有写寄给谁。', ...(n && PRICE ? [el('b', '', `¥${n * PRICE}`)] : []));
}
$('[data-price]').textContent = PRICE ? `预计 ¥${PRICE} / 本，含独立包装及寄送。` : '';
if (NOTIFY) Object.assign($('[data-notify]'), { href: NOTIFY, hidden: false });

// 进到「做」的时候，把表单按访客那一本填好
function fill() {
  f('title').value = mine.title; f('title').placeholder = BOOKS[mine.base].title;
  f('there').value = mine.there.join('、'); f('from').value = mine.from; f('to').value = mine.to.join('、'); f('self').checked = mine.self;
  $(`input[name="cover"][value="${mine.color}"]`).checked = true; $(`input[name="tone"][value="${mine.tone}"]`).checked = true;
  each(); total();
}

// 窄屏上册子粘在顶上。打字的时候让它松开；离开输入框以后等一下再粘回去，
// 不然它正好盖住接下来要点的那个选项，那一下就点空了
let stuck;
studio.addEventListener('focusin', e => { if (e.target.matches('input[type="text"], textarea')) { clearTimeout(stuck); studio.classList.add('typing'); } });
studio.addEventListener('focusout', () => { clearTimeout(stuck); stuck = setTimeout(() => studio.classList.remove('typing'), 350); });

render();
warm(box, () => { hot = true; });
if (location.hash === '#try') { mine = blank(book); mode = 'make'; dress(); fill(); requestAnimationFrame(() => bring(false)); }

})();
