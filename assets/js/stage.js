import { HoleRenderer } from './hole/renderer.js';
import { getShot } from './shots.js';
import { Governor } from './governor.js';
import { Wordmark } from './wordmark.js';

const RAD = Math.PI / 180;
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const mix = (a, b, t) => a + (b - a) * t;
const smooth = t => { t = clamp(t); return t * t * t * (t * (6 * t - 15) + 10); };
const easeIn = t => clamp(t) ** 3;
const damp = (a, b, k, dt) => b + (a - b) * Math.exp(-k * dt);
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const comb = (a, b, x, y) => a.map((v, i) => v * x + b[i] * y);

const HALO = 4.45;          // 吸积盘透镜环的视半径（rs），用来让黑洞正好填满它顶替的那个字母
const FLOW = 40;            // 盘面湍流的交叉淡化周期
const FLIGHT = 1.6;         // 换一个地点，镜头飞多少秒
const NARROW = matchMedia('(max-width: 860px) and (min-height: 561px), (max-aspect-ratio: 4/5)');      // 和 site.css 里窄屏那一段是同一个条件
const SPEED = 2.6;          // 动画时间流速
const SEED = .001;          // 开场时黑洞的质量，小到看不见
const PLANE = 8;            // 拖黑洞时，名字挂在黑洞背后多远（rs）：越远，字弯得越狠
const root = document.documentElement;

// 插值用的内部坐标：距离和视场走对数，别的走线性
const enc = s => ({ ...s, r: Math.log(s.r - 1), tan: Math.log(s.tan) });
const KEYS = ['r', 'inc', 'az', 'roll', 'look', 'x', 'y', 'tan', 'gain', 'sky', 'dim'];

// 带阻尼的弹簧
class Spring {
  constructor(v = 0, k = 60, c = 9) { this.v = v; this.d = 0; this.k = k; this.c = c; this.to = v; }
  step(dt) {
    for (let i = 0; i < 3; i++) { const h = dt / 3; this.d += ((this.to - this.v) * this.k - this.d * this.c) * h; this.v += this.d * h; }
    return this.v;
  }
}

export class Stage {
  static async create(canvas, { still = false } = {}) {
    return new Stage(canvas, await new HoleRenderer(canvas).ready(), still);
  }

  constructor(canvas, renderer, still) {
    this.canvas = canvas;
    this.R = renderer;
    this.still = still;                    // 减弱动态效果：只在变化时画一帧
    root.classList.toggle('still', still);

    this.time = 20;
    this.last = 0;
    this.input = performance.now();
    this.cur = null;
    this.mass = 1;
    this.ptr = { x: 0, y: 0, sx: 0, sy: 0 };
    this.drag = { on: false, x: new Spring(), y: new Spring() };
    this.flight = null;                    // 正从上一个地点飞过来
    this.bound = null;                     // 新页面还没换上来时，先朝它的镜头飞
    this.sink = null;                      // 名字正在掠过去或者退回来
    this.intro = null;
    this.goal = enc(getShot('far')); this.spots = [];
    this.name = null; this.fall = 0;
    this.listeners = new Set();
    this.maxDpr = matchMedia('(pointer: coarse)').matches ? 1.75 : 2;
    this.min = clamp(.6 / Math.min(devicePixelRatio || 1, this.maxDpr), .3, .6);   // 再糊就不好看了，宁可不动
    this.scale = this.min;
    this.fine = { k: 0, n: 16, at: 0, scale: 1 };   // 静止模式：停下来之后用几帧把画面补清

    this._resize();
    addEventListener('resize', () => { this._resize(); this.measure(); this.poke(); }, { passive: true });
    new ResizeObserver(() => { if (this.name) { this.measure(); this.poke(); } }).observe(document.getElementById('main'));      // 字体到了，名字会挪位置
    addEventListener('scroll', () => this.poke(), { passive: true });
    if (!still && matchMedia('(hover: hover)').matches) {
      addEventListener('pointermove', e => {
        this.ptr.x = e.clientX / innerWidth * 2 - 1; this.ptr.y = 1 - e.clientY / innerHeight * 2;
      }, { passive: true });
      document.documentElement.addEventListener('pointerleave', () => { this.ptr.x = this.ptr.y = 0; });
    }
    // 显卡掉线（休眠唤醒、驱动重启）：先退回静态版，等它回来再接着演
    canvas.addEventListener('webglcontextlost', e => {
      e.preventDefault(); this.dead = true;
      root.classList.replace('gl', 'no-gl');
      this.flight = this.sink = null; this.skipIntro();      // 开场在等动画走完，别让它干等
      this.name?.rest();
    });
    canvas.addEventListener('webglcontextrestored', async () => {
      try { this.R = await new HoleRenderer(canvas).ready(); } catch { return; }
      this.dead = false; this.cur = null; this.last = performance.now();
      root.classList.replace('no-gl', 'gl');
      this._resize(); this.measure(); this._frame(.001, scrollY); this.poke();
      cancelAnimationFrame(this.raf); this.raf = requestAnimationFrame(this._tick);
    });

    for (const ev of ['scroll', 'pointermove', 'pointerdown', 'keydown']) addEventListener(ev, () => { this.input = performance.now(); }, { passive: true });

    this._tick = this._tick.bind(this);
  }

  on(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  start() { this._calibrate(); this.last = performance.now(); this.raf = requestAnimationFrame(this._tick); }

  // 开演前先实测，直接定下这台机器能承受的清晰度。显卡闲着时处在低频，头一两帧不作数，要连跑几帧等它醒过来
  _calibrate() {
    const gl = this.R.gl, px = new Uint8Array(4);
    const frame = () => { const t = performance.now(); this._frame(.001, scrollY); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); return performance.now() - t; };
    const probe = scale => {
      this._resize(scale);
      let best = Infinity, sum = 0;
      for (let i = 0; i < 7 && sum < 260 && best > 12; i++) { const ms = frame(); sum += ms; best = Math.min(best, ms); }
      return best;
    };
    this._resize(this.min); frame();                                   // 第一次画要现编译着色器，先用小图垫掉
    let s = 1, ms = probe(1);
    for (let i = 0; i < 2 && (ms > 16 || (s < 1 && ms < 9.5)); i++) {
      const next = clamp(s * Math.sqrt(12 / ms), this.min, 1);
      if (Math.abs(next - s) < .02) break;
      ms = probe(s = next);
    }
    this.scale = s;
    if (ms > 30 && !this.still) { this.still = true; root.classList.add('still'); this.measure(); }      // 最低清晰度都跑不顺（软件渲染之类）：改成只在滚动时画，停下来补清
    const full = ms / s ** 2;
    this.fine.scale = clamp(Math.sqrt(700 / full), s, 1);
    this.fine.n = Math.round(clamp(1600 / (full * this.fine.scale ** 2), 1, 16));
    this.gov = new Governor(s, this.min);
    this.poke(); this._resize();
  }
  poke() { if (this.still) this.dirty = 2; }

  // ---------------------------------------------------------------- 页面 → 舞台

  // 每次换页调用：读取这一页的镜头（[data-shot]）、首页的名字、[data-spot] 作品
  async setPage() {
    const el = document.querySelector('.wordmark');
    this.name = el && new Wordmark(el);
    if (el) { const c = getComputedStyle(el); await document.fonts.load(`${c.fontWeight} 100px ${c.fontFamily}`, el.textContent).catch(() => {}); }
    this.spots = [...document.querySelectorAll('[data-spot]')].slice(0, 12).map((el, i) => ({
      el, r: 4.1 + (i * 1.618 % 1) * 4.2, a: i * 2.4 + 2.2, hot: 0, to: 0,
    }));
    this.bound = null;                     // 新页面的字到了：镜头改按它实际的版面去对
    this.measure();
    this.poke();
  }

  measure() {
    const box = this.canvas.getBoundingClientRect();
    this.vw = box.width; this.vh = box.height;
    this.tall = NARROW.matches;
    this.name?.measure();
    const name = document.querySelector('[data-shot]')?.dataset.shot || 'far';
    let s = getShot(name, this.tall);
    if (name === 'home') s = this._wordmarkShot(s);
    this.goal = enc(s);
  }

  // 让黑洞落在那个字母上，光环正好填满它那一格
  _wordmarkShot(s) {
    if (!this.name) return s;
    const H = this.name.home, tan = this.tall ? .62 : .46;
    return { ...s, tan, r: HALO / (H.ring / this.vh * tan), x: H.x / this.vw * 2 - 1, y: 1 - H.y / this.vh * 2 };
  }

  // 名字的每一段画进一层纹理，拖黑洞时用。量出来的字号、字距变了才重画；显卡掉线回来是一张新的，也要重画
  _ink() {
    const N = this.name, R = this.R;
    if (R.inked === N.key) return;
    const [TW, TH] = R.typeSize, pen = this.pen ??= document.createElement('canvas');
    if (pen.width !== TW || pen.height !== TH) { pen.width = TW; pen.height = TH; }
    const g = pen.getContext('2d');
    R.holdType(N.runs.length);
    N.runs.forEach(({ ink: t }, i) => {
      g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = '#000'; g.fillRect(0, 0, TW, TH);
      g.setTransform(TW / t.w, 0, 0, TH / t.h, 0, 0);
      g.font = t.font; g.fillStyle = '#fff'; g.textBaseline = 'alphabetic';
      [...t.text].forEach((ch, k) => g.fillText(ch, t.p + t.xs[k], t.base));
      R.setType(i, pen);
    });
    R.inked = N.key;
    pen.width = pen.height = 1;            // 已经传给显卡了，这块大画布先还回去
  }

  _resize(scale = this.scale) {
    const b = this.canvas.getBoundingClientRect(), d = Math.min(devicePixelRatio || 1, this.maxDpr);
    this.vw = b.width; this.vh = b.height;
    this.R.resize(Math.round(b.width * d), Math.round(b.height * d), scale);
  }

  // ---------------------------------------------------------------- 这一页 → 镜头

  _target(sy) {
    const s = { ...(this.bound || this.goal) };
    s.az += clamp(sy / this.vh, 0, 8) * 5;                 // 往下读的时候缓缓绕行
    return s;
  }

  // ---------------------------------------------------------------- 对外动作

  // 开场：Q 坍缩成黑洞
  playIntro() {
    root.classList.remove('tight');                       // 从这里起由 wordmark.js 摆：一开始摆在一起，和刚才一模一样
    if (this.still || !this.name || scrollY > 40) return Promise.resolve();
    this.fall = 0;
    const over = new Promise(done => { this.intro = { t: -.45, done, sp: new Spring(0, 46, 6.2) }; });
    this._frame(.001, 0);                                 // 马上画一帧：画布里还留着校准时的整个黑洞
    return over;
  }
  skipIntro() { if (this.intro) { this.intro.done(); this.intro = null; this.mass = 1; } }
  // 等不及了（滚动、按键）：马上坍缩，界面也马上出来
  hurry() { const I = this.intro; if (!I) return; I.t = Math.max(I.t, .7); if (!I.told) { I.told = true; I.done(); } }

  // 换页：镜头从现在的位置一路飞到新地点。新页面的字还没换上来时就可以出发（depart），换上来之后目标会按新页面再校一次
  depart(name) { this.skipIntro(); this.bound = enc(getShot(name, this.tall)); this.fly(); }
  fly(dur = FLIGHT) {
    if (this.still || this.dead || !this.cur) { this.cur = null; this.poke(); return; }
    this.flight = { from: { ...this.cur }, t: 0, dur };
  }
  // 名字：离开首页时迎面掠过去（to = 1），回到首页时从身后退回原位（to = 0）
  sinkTo(to, dur) {
    if (this.still || this.dead) { this.fall = 0; this.poke(); return; }
    if (to === 0) this.fall = 1;
    this.sink = { from: this.fall, to, t: 0, dur };
  }

  flare(el, on) { const s = this.spots.find(s => s.el === el); if (s) s.to = on ? 1 : 0; this.poke(); }

  grab(x, y) { this.skipIntro(); if (this.name && !this.still) this._ink(); this.drag.on = true; this.drag.ox = x; this.drag.oy = y; this.drag.bx = this.drag.x.v; this.drag.by = this.drag.y.v; }
  pull(x, y) {
    if (!this.drag.on) return;
    this.drag.x.to = this.drag.bx + (x - this.drag.ox) / this.vw * 2;
    this.drag.y.to = this.drag.by - (y - this.drag.oy) / this.vh * 2;
  }
  release() { this.drag.on = false; this.drag.x.to = this.drag.y.to = 0; }

  // ---------------------------------------------------------------- 每帧

  _tick(now) {
    if (this.dead) return;
    this.raf = requestAnimationFrame(this._tick);
    const raw = now - this.last, Q = this.fine, idle = !this.flight && (this.calm || now - this.input > 30000);   // 读文章、或半分钟没动静：30 帧，省电
    let fine = 0;
    if (this.still) {
      if (this.dirty) { this.dirty--; Q.k = 0; Q.at = now + 180; this._resize(); }
      else if (Q.k < Q.n && now > Q.at) { fine = ++Q.k; this._resize(Q.scale); }
      else return;
    } else if (idle && raw < 30) return;
    this.last = now;
    const dt = clamp(raw / 1000, .001, .05);
    this._frame(dt, scrollY, fine);
    if (this.still) return;
    if (idle || this.intro || this.flight) { this.gov.reset(); return; }      // 这些帧的快慢不代表显卡
    const s = this.gov.step(raw);
    if (s !== this.scale) { this.scale = s; this._resize(); }
  }

  _frame(dt, sy, fine = 0) {
    const goal = this._target(sy);
    if (!this.cur || this.still) { this.cur = { ...goal }; this.flight = this.sink = null; if (this.still) this.fall = 0; }
    if (this.flight) {                                     // 飞行：缓起缓停，距离和视场在对数里走，所以越靠近黑洞越慢
      const f = this.flight; f.t += dt;
      const k = smooth(f.t / f.dur);
      for (const key of KEYS) this.cur[key] = mix(f.from[key], goal[key], k);
      if (f.t >= f.dur) this.flight = null;
    } else for (const k of KEYS) this.cur[k] = this.still ? goal[k] : damp(this.cur[k], goal[k], k === 'x' || k === 'y' ? 9 : 6.5, dt);
    if (this.sink) {
      const k = this.sink; k.t += dt;
      const u = clamp(k.t / k.dur);
      this.fall = k.to ? mix(k.from, 1, u ** 1.7) : 1 - smooth((u - .3) / .7);      // 退回来的那一趟等镜头先拉远一段，名字才从身后出现
      if (u >= 1) { this.fall = k.to; this.sink = null; }
    }

    const S = { ...this.cur };
    let exposure = 1, disk = 1, rout = 12, opacity = 1.1, spark = [0, 1];

    if (this.calm || this.tall) S.dim *= mix(1, .42, smooth(sy / (this.vh * .8)));      // 往下读的时候黑洞退到暗处
    const eye = { x: (S.x + 1) / 2 * this.vw, y: (1 - S.y) / 2 * this.vh };      // 镜头本来要把黑洞放在哪儿

    // 指针：黑洞有惯性地倾向光标
    const P = this.ptr, hero = this.name ? 1 - this.fall : 0;
    P.sx = damp(P.sx, P.x, 2.4, dt); P.sy = damp(P.sy, P.y, 2.4, dt);
    S.az += P.sx * 5; S.inc += -P.sy * mix(2.2, 3.2, hero);
    const dx = this.drag.x, dy = this.drag.y;
    dx.k = dy.k = this.drag.on ? 150 : 34; dx.c = dy.c = this.drag.on ? 22 : 5.4;
    S.x += (dx.step(dt) + P.sx * .035 * hero); S.y += (dy.step(dt) + P.sy * .05 * hero);
    this.dragV = Math.hypot(dx.d, dy.d);
    // 拖着黑洞时名字交给光线追踪去画，按拖开多远被引力弯过去（pulled）。
    // 刚拖开的那一小段里，画布的字淡入、盖住网页的字（lent），那时还几乎没弯，换的那一下看不出来；松手弹回来时反过来
    const away = Math.hypot(dx.v * this.vw / this.vh, dy.v), pulled = smooth(away / .3), lent = smooth(away / .04);

    // 开场
    let q = null;
    if (this.intro) {
      if (sy > 24) this.hurry();
      const I = this.intro; I.t += dt;
      const t = I.t, b = t - .78, k = easeIn((t - .05) / .73);
      if (b > 0) { I.sp.to = 1; this.mass = Math.max(SEED, I.sp.step(dt)); }
      else { this.mass = SEED; q = { scale: 1 - k, color: `rgb(${[255, 249, 254].map((v, i) => Math.round(mix(v, [184, 203, 255][i], k))).join(' ')})` }; }
      exposure = b > 0 ? 1 + .9 * Math.exp(-b * 6) : 1;
      spark = b > 0 ? [26 * Math.exp(-b * 8), .022 - Math.min(b, .4) * .03] : [26 * k ** 5, .022 * k];      // 黑洞背后的一点闪光，被透镜拉成一圈冲出去的环
      disk = smooth((b - .05) / 1.1); rout = mix(3.2, 12, smooth((b - .05) / 1.5));
      if (b > .75 && !I.told) { I.told = true; I.done(); }
      if (b > 2.4) { this.intro = null; this.mass = 1; }
    }

    const r = 1 + Math.exp(S.r), tan = Math.exp(S.tan), m = this.mass;
    this.r = r;
    const gcam = 1 / Math.sqrt(1 - 1 / r);
    // 越深，外面的世界在你眼里转得越快
    if (!this.still) this.time += dt * SPEED * Math.min(gcam, 3.2) ** .8;

    // —— 相机 ——
    const inc = S.inc * RAD, az = S.az * RAD, roll = S.roll * RAD, look = S.look * RAD;
    const ci = Math.cos(inc), si = Math.sin(inc), ca = Math.cos(az), sa = Math.sin(az);
    const er = [ci * ca, ci * sa, si], F0 = er.map(v => -v), U0 = [-si * ca, -si * sa, ci], X0 = cross(F0, U0);
    const F = comb(F0, U0, Math.cos(look), Math.sin(look)), U1 = comb(F0, U0, -Math.sin(look), Math.cos(look));
    const X = comb(X0, U1, Math.cos(roll), Math.sin(roll)), U = comb(X0, U1, -Math.sin(roll), Math.cos(roll));
    const rm = r / m;

    // —— 名字 ——
    let quads = [];
    if (this.name && !root.classList.contains('tight')) {
      const sin = Math.min(.999, 2.598 * Math.sqrt(1 - 1 / rm) / rm);        // 影子的角半径
      const hole = { x: (S.x + 1) / 2 * this.vw, y: (1 - S.y) / 2 * this.vh, r: sin / Math.sqrt(1 - sin * sin) / tan * this.vh / 2 };
      if (this.still) { hole.y += sy; this.name.draw({ hole, eye: this.name.home, mass: m, fall: 0, q }); }      // 静止模式：名字跟着页面滚走
      else {
        const lens = lent > 1e-3 && !this.flight && this.fall < 1 && this.name.runs.length <= 8 ? lent : 0;
        this.name.draw({ hole, eye, mass: m, fall: this.fall, q, lens });
        if (lens) { this._ink(); quads = this.name.quads(this.vw, this.vh, lens); }
      }
    }

    // —— 作品亮斑：每个作品是盘里一团公转的等离子体 ——
    const spots = this.spots.map(s => {
      s.hot = this.still ? s.to : damp(s.hot, s.to, s.to ? 9 : 3, dt);
      return { r: s.r, a: s.a - Math.sqrt(.5 / s.r ** 3) * this.time, gain: (.2 + 5.6 * s.hot) * disk, len: .9 + .7 * s.hot };
    });

    const moving = Math.min(1, Math.abs(sy - (this.sy ?? sy)) / (this.vh * .02) + this.dragV * .5 + (this.flight ? 1 : 0) + (this.intro ? .6 : 0));
    this.sy = sy;

    this.R.render({
      cam: er.map(v => v * rm), basis: new Float32Array([...X, ...U, ...F]), tan, off: [S.x, S.y],
      time: this.time, plane: Math.max(rm * Math.cos(look), 0) + PLANE / m, quads, bend: pulled,
      rin: 3, rout, gain: S.gain * disk, opacity: opacity * disk, doppler: 1, glow: .05 * disk, sky: S.sky, kelvin: 7600, flow: FLOW,
      spots, spark: [spark[0], spark[1] * tan], exposure, bloom: .042, dim: S.dim, taaMix: fine ? 1 / fine : mix(.13, .62, moving), taaClip: fine ? 0 : 1, taa: !this.still || fine > 0,
    });
    this.listeners.forEach(f => f(this, dt));
  }
}
