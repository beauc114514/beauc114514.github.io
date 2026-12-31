// 首屏的名字。它就是普通的网页文字，垫在透明的黑洞画布下面，盘和影子从前面经过时会真的挡住笔画。
// 这里只做三件事：平移、等比缩放、换颜色。没有哪一步能让字变形。
// 例外是拖着黑洞的时候：这里的字先藏起来，换成画布里挂在黑洞背后、被引力弯过去的那一份（见 stage.js）。
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const smooth = t => { t = clamp(t); return t * t * (3 - 2 * t); };
const n = v => +v.toFixed(2);

// 交给光线追踪的那一份字怎么画：相对这一段的盒子，字从哪儿起笔、基线在哪、每个字母落在哪。
// 四周多留 p，弯的时候笔画不被切掉。盒子上下各垫了 .2em（见 site.css），字在中间 F 高的那一行
let pen = null;
function ink(el, b) {
  const c = getComputedStyle(el), F = parseFloat(c.fontSize), p = F * .14, node = el.firstChild, text = node.data;
  const font = `${c.fontWeight} ${F}px ${c.fontFamily}`;
  pen ??= document.createElement('canvas').getContext('2d');
  pen.font = font;
  const m = pen.measureText(text), A = m.fontBoundingBoxAscent, D = m.fontBoundingBoxDescent;
  const range = document.createRange(); let at = 0;
  const xs = [...text].map(ch => { range.setStart(node, at); range.setEnd(node, at += ch.length); return range.getBoundingClientRect().left - b.x; });
  const t = { font, text, xs, p, x: -p, y: parseFloat(c.paddingTop) - p, w: b.w + 2 * p, h: F + 2 * p, base: p + (F - A - D) / 2 + A };
  t.key = [font, text, ...[t.w, t.h, t.base, ...xs].map(v => v.toFixed(1))].join();
  return t;
}

export class Wordmark {
  constructor(el) {
    this.el = el;
    this.cell = el.querySelector('[data-hole]');
    this.q = this.cell.firstElementChild;
    this.runs = [...el.querySelectorAll('.run')].map(el => ({ el, was: '' }));
  }

  // 量下每一段的位置。开场时字母挨在一起（.tight），黑洞长出来才被推开，两种都要量
  measure() {
    const html = document.documentElement, tight = html.classList.contains('tight');
    const dy = getComputedStyle(this.el).position === 'fixed' ? 0 : scrollY;
    const box = e => { const b = e.getBoundingClientRect(); return { x: b.left, y: b.top + dy, w: b.width, h: b.height }; };
    this.el.style.display = '';               // 已经穿过去、藏起来的话，先放出来才量得到
    for (const r of this.runs) r.el.style.transform = 'none';
    html.classList.add('tight'); const near = this.runs.map(r => box(r.el));
    html.classList.remove('tight');
    this.runs.forEach((r, i) => { r.box = box(r.el); r.push = [near[i].x - r.box.x, near[i].y - r.box.y]; r.was = ''; r.ink = ink(r.el, r.box); });
    this.key = this.runs.map(r => r.ink.key).join('|');
    const c = box(this.cell);
    this.home = { x: c.x + c.w / 2, y: c.y + c.h / 2, ring: c.h };
    html.classList.toggle('tight', tight);
    if (this.last) this.draw(this.last);      // 滚到一半时字体或图片到了也会重量，马上摆回去，别闪一帧
  }

  // 黑洞不在了（显卡掉线）：放回原位、原大小，让静态版接手
  rest() { this.last = null; this.hide(false); this.measure(); this.el.style.opacity = this.q.style.opacity = this.q.style.transform = ''; }

  hide(on) {
    if (on === !!this.lensed) return;
    this.lensed = on;
    for (const r of this.runs) r.el.style.visibility = on ? 'hidden' : '';
  }

  // hole：黑洞中心和影子半径（像素）。eye：镜头对着哪儿，不算拖拽和鼠标带来的晃动
  // mass：黑洞长到几成，字母跟着被推开几成。fall：往下掉了多少，0 是首屏，1 是已经穿过去
  // q：开场时那个正在坍缩的字母，{ scale, color }。lens：画布上那份弯的字淡入到几成，到 1 时盖严了，这里的才藏起来
  draw(now) {
    const { hole, eye, mass, fall, q, lens = 0 } = this.last = now, E = this.el.style, H = this.home;
    this.hide(lens >= 1);
    E.display = fall < 1 ? '' : 'none';
    if (fall >= 1) return;
    E.opacity = n(1 - smooth((fall - .8) / .2));
    // 名字浮在半路上，往前掉就是迎面穿过它：匀速靠近一个平面，看到的大小是 1 ⁄ 剩下的距离。灭点就是黑洞
    const s = 1 / (1 - .83 * fall), dx = eye.x - H.x, dy = eye.y - H.y, free = 1 - mass;
    const glow = hole.r / s * (1 - smooth(fall / .4));      // 字离开黑洞朝人飞过来，红移跟着褪掉，在有笔画出屏之前就褪干净
    for (const r of this.runs) {
      const ox = H.x - r.box.x, oy = H.y - r.box.y, px = r.push[0] * free, py = r.push[1] * free;
      const v = [ox, oy, dx + px * s, dy + py * s, s * 100, ox + (hole.x - eye.x) / s - px, oy + (hole.y - eye.y) / s - py, glow].map(n);
      if (v.join() === r.was) continue;
      r.was = v.join();
      const S = r.el.style;
      S.transformOrigin = `${v[0]}px ${v[1]}px`;
      S.transform = `translate(${v[2]}px, ${v[3]}px) scale(${v[4] / 100})`;
      // 黑洞离这一段多远。光晕够得着才上渐变，3.1 和 site.css 里 .lit 的最后一个色标是同一个数
      const gap = Math.hypot(Math.max(-v[5], 0, v[5] - r.box.w), Math.max(-v[6], 0, v[6] - r.box.h)), lit = gap < 3.1 * v[7];
      r.el.classList.toggle('lit', lit);
      if (lit) { S.setProperty('--hx', v[5] + 'px'); S.setProperty('--hy', v[6] + 'px'); S.setProperty('--hr', v[7] + 'px'); }
    }
    const Q = this.q.style;
    Q.opacity = q ? 1 : 0;
    if (q) { Q.transform = `scale(${q.scale.toFixed(4)})`; Q.color = q.color; }
  }

  // 交给画布的那几块（NDC：中心、半宽高）。和上面摆网页里的字用同一套平移缩放，弯到 0 时两份严丝合缝。
  // 亮度 2、色温 6100 K 经过画布的色调曲线，正好是网页里的白字 #f6f4f3
  quads(vw, vh, lens) {
    const { eye, mass, fall } = this.last, H = this.home, s = 1 / (1 - .83 * fall), free = 1 - mass, a = lens * (1 - smooth((fall - .8) / .2));
    return this.runs.map((r, i) => {
      const k = r.ink, w = k.w * s, h = k.h * s;
      const x = eye.x + s * (r.box.x + k.x - H.x + r.push[0] * free), y = eye.y + s * (r.box.y + k.y - H.y + r.push[1] * free);
      return { x: (x + w / 2) / vw * 2 - 1, y: 1 - (y + h / 2) / vh * 2, w: w / vw, h: h / vh, layer: i, gain: 2 * a, kelvin: 6100, alpha: a };
    });
  }
}
