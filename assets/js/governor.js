// 按真实帧率调内部分辨率。
// 慢了就降；顺畅时试着往上升，升错了立刻退回，下次多等一倍再试。
// 有的屏幕、或省电模式，本来就只给 30 帧：降了也不见快，说明不怪显卡，把清晰度还回去。
const WINDOW = 40;

export class Governor {
  constructor(scale = 1, min = .34) {
    this.scale = scale; this.min = min; this.fps = 60;
    this.buf = [];
    this.base = 1000 / 60;                 // 这块屏幕的正常帧间隔
    this.wait = 8; this.hold = 2;          // 以「窗口」计：隔多久才再试一次往上升
    this.gain = 1.3;                       // 没碰过壁之前大步走
    this.raised = null;                    // 刚升过：记着升之前是多少
    this.drop = null; this.futile = 0;
  }
  reset() { this.buf.length = 0; }         // 省电、开场、换页时的帧不算数

  // 喂一帧的间隔（毫秒），返回应该用的分辨率比例
  step(raw) {
    if (raw > 200) { this.reset(); return this.scale; }
    this.buf.push(raw);
    if (this.buf.length < WINDOW) return this.scale;
    const a = this.buf.sort((x, y) => x - y).slice(0, WINDOW - 3);        // 去掉最慢的三帧：偶尔卡一下不算
    const ms = a.reduce((x, y) => x + y, 0) / a.length;
    this.buf = []; this.fps = 1000 / ms;
    this.base = Math.max(1000 / 60, Math.min(this.base, ms));
    const fast = this.base * 1.055, slow = this.base * 1.15;

    if (this.raised && ms > fast) {        // 升过头了
      this.scale = this.raised.from; this.raised = null;
      this.wait = Math.min(this.wait * 2, 256); this.hold = this.wait; this.gain = 1.12;
    } else if (ms > slow) {
      if (this.drop && ms > this.drop.ms * .93) this.futile++; else this.futile = 0;
      this.drop = { from: this.drop?.from ?? this.scale, ms };
      if (this.futile >= 2 || (this.scale <= this.min && this.futile)) {  // 降了没用
        this.scale = this.drop.from; this.base = ms; this.drop = null; this.futile = 0;
      } else this.scale = Math.max(this.min, this.scale * Math.min(.95, Math.max(.7, Math.sqrt(15.5 / this.base * (1000 / 60) / ms))));
      this.raised = null; this.hold = this.wait;
    } else if (ms <= fast) {
      if (this.raised && ++this.raised.n > 3) { this.raised = null; if (this.scale >= 1) this.wait = 8; }
      this.drop = null; this.futile = 0;
      if (!this.raised && --this.hold < 0 && this.scale < 1) {
        this.raised = { from: this.scale, n: 0 };
        this.scale = Math.min(1, this.scale * this.gain); this.hold = 1;
      }
    }
    return this.scale;
  }
}
