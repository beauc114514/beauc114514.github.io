// 全部实时合成，没有音频文件。低音随深度下沉（引力红移），盘的嘶声偏右（那一侧正朝你转过来）。
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));

export function initSound(stage, btn) {
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!btn || !AC) return null;
  btn.hidden = false;
  let ac = null, on = false, N = null;

  function build() {
    ac = new AC();
    const gain = (v, to) => { const g = ac.createGain(); g.gain.value = v; if (to) g.connect(to); return g; };
    const filt = (type, f, q, to) => { const b = ac.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; b.connect(to); return b; };

    const comp = ac.createDynamicsCompressor(); comp.threshold.value = -18; comp.ratio.value = 4; comp.connect(ac.destination);
    const master = gain(0, comp);

    // 混响：4.5 秒指数衰减的噪声脉冲
    const len = ac.sampleRate * 4.5, ir = ac.createBuffer(2, len, ac.sampleRate);
    for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); let lp = 0; for (let i = 0; i < len; i++) { lp += ((Math.random() * 2 - 1) - lp) * .35; d[i] = lp * Math.exp(-i / len * 6.5); } }
    const rev = ac.createConvolver(); rev.buffer = ir; rev.connect(gain(.9, master));

    // 低音：D1–A1–D2 叠置，微失谐
    const low = filt('lowpass', 260, .7, master); low.connect(gain(.35, rev));
    const osc = [[36.71, 'sawtooth', .16, 0], [36.71, 'sawtooth', .14, 7], [55, 'sawtooth', .07, -5], [73.42, 'triangle', .16, 3], [110, 'sine', .05, 0]].map(([f, type, v, d]) => {
      const o = ac.createOscillator(); o.type = type; o.frequency.value = f; o.detune.value = d; o.connect(gain(v, low)); o.start(); return { o, d };
    });

    // 吸积盘：粉噪过带通，声像偏右
    const nb = ac.createBuffer(1, ac.sampleRate * 4, ac.sampleRate), nd = nb.getChannelData(0);
    let a = 0, b = 0, c = 0; for (let i = 0; i < nd.length; i++) { const w = Math.random() * 2 - 1; a = .997 * a + w * .029; b = .985 * b + w * .032; c = .95 * c + w * .048; nd[i] = (a + b + c + w * .05) * .9; }
    const noise = ac.createBufferSource(); noise.buffer = nb; noise.loop = true;
    const pan = ac.createStereoPanner ? ac.createStereoPanner() : gain(1); if (pan.pan) pan.pan.value = .35;
    const hiss = gain(0, pan); pan.connect(master); pan.connect(gain(.25, rev));
    const band = filt('bandpass', 620, .8, hiss); noise.connect(band); noise.start();

    N = { master, low, osc, hiss, band, rev };
  }

  const set = (p, v, t = .25) => p.setTargetAtTime(v, ac.currentTime, t);
  stage.on(st => {
    if (!on || !N) return;
    const depth = clamp((3.2 - Math.log(st.r - 1)) / 7.1), near = Math.exp(-(((Math.log(st.r) - 1.9) / .9) ** 2));
    const pull = clamp(st.dragV * .25), spin = .5 + .5 * Math.sin(st.time * .42);
    N.osc.forEach(({ o, d }) => set(o.detune, d - 900 * depth - 250 * pull));
    set(N.low.frequency, 210 + 620 * near - 110 * depth + 900 * pull);
    set(N.hiss.gain, .03 + .17 * near * (.7 + .3 * spin) + .25 * pull);
    set(N.band.frequency, 420 + 900 * near + 1500 * pull - 260 * depth);
  });

  btn.onclick = async () => {
    if (!ac) build();
    on = !on; btn.setAttribute('aria-pressed', String(on));
    if (on) { await ac.resume(); set(N.master.gain, .55, .9); }
    else { set(N.master.gain, 0, .18); setTimeout(() => { if (!on) ac.suspend(); }, 900); }
  };
  document.addEventListener('visibilitychange', () => { if (ac && on) document.hidden ? ac.suspend() : ac.resume(); });

  const SCALE = [0, 3, 5, 7, 10, 12, 15, 17, 19, 22];
  return {
    // 悬停一个作品：一声带长尾的铃
    ping(i) {
      if (!on) return;
      const f = 293.66 * 2 ** (SCALE[i % SCALE.length] / 12), t = ac.currentTime;
      for (const [k, v, d] of [[1, .11, 1.6], [2.76, .035, .7], [5.4, .012, .35]]) {
        const o = ac.createOscillator(), g = ac.createGain(); o.frequency.value = f * k;
        g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + .006); g.gain.exponentialRampToValueAtTime(1e-4, t + d);
        o.connect(g); g.connect(N.rev); g.connect(N.master); o.start(t); o.stop(t + d + .05);
      }
    },
  };
}
