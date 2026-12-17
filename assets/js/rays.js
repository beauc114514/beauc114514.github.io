// 文章里的小实验：一束平行光射向黑洞，拖动其中一根看它的下场。
// 积分的方程和首屏着色器里的一模一样。

function trace(b) {
  const s = Math.sign(b) || 1, q = Math.max(Math.abs(b), 1e-3), h = .02, pts = [];
  let u = 1e-4, w = 1 / q, phi = u * q;
  for (let i = 0; i < 2400; i++) {
    const f = v => v * (1.5 * v - 1);
    const k1 = f(u), k2 = f(u + h / 2 * w + h * h / 8 * k1), k3 = f(u + h * w + h * h / 2 * k2);
    const un = u + h * w + h * h / 6 * (k1 + 2 * k2), wn = w + h / 6 * (k1 + 4 * k2 + k3);
    if (u > 1 / 60) pts.push([Math.cos(Math.PI - phi) / u, s * Math.sin(Math.PI - phi) / u]);
    if (un >= 1) { const t = (1 - u) / (un - u), p = phi + h * t; pts.push([Math.cos(Math.PI - p), s * Math.sin(Math.PI - p)]); return { pts, fell: true, phi: p }; }
    if (un <= 0) return { pts, fell: false, phi: phi + h * u / (u - un) };
    u = un; w = wn; phi += h;
  }
  return { pts, fell: true, phi };
}

export function rays(host) {
  const cv = host.querySelector('canvas'), range = host.querySelector('input'), out = host.querySelector('output'), g = cv.getContext('2d');
  const SPAN = 9.5;                 // 画面半宽（rs）
  const fan = []; for (let b = -6.8; b <= 6.81; b += .4) fan.push({ b, ...trace(b) });
  let b = +range.value, W, H, k, raf = 0, seen = false;

  const path = pts => { g.beginPath(); pts.forEach(([x, y], i) => i ? g.lineTo(W / 2 + x * k, H / 2 - y * k) : g.moveTo(W / 2 + x * k, H / 2 - y * k)); };
  function draw() {
    const d = Math.min(devicePixelRatio || 1, 2), r = cv.getBoundingClientRect();
    W = r.width; H = r.height; k = W / 2 / SPAN;
    if (cv.width !== Math.round(W * d)) { cv.width = Math.round(W * d); cv.height = Math.round(H * d); }
    g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, W, H); g.lineJoin = 'round';
    g.lineWidth = 1;
    for (const f of fan) { path(f.pts); g.strokeStyle = f.fell ? '#ff620055' : '#d6dfff40'; g.stroke(); }
    g.setLineDash([3, 5]); g.beginPath(); g.arc(W / 2, H / 2, 1.5 * k, 0, 7); g.strokeStyle = '#ffb96eaa'; g.stroke(); g.setLineDash([]);
    const t = trace(b); path(t.pts);
    g.lineWidth = 2.5; g.strokeStyle = t.fell ? '#ff8700' : '#ffffff'; g.shadowColor = t.fell ? '#ff6200' : '#b8cbff'; g.shadowBlur = 14; g.stroke(); g.shadowBlur = 0;
    g.beginPath(); g.arc(W / 2, H / 2, k, 0, 7); g.fillStyle = '#000'; g.fill(); g.strokeStyle = '#ffffff55'; g.lineWidth = 1; g.stroke();
    const bend = (t.phi - Math.PI) * 180 / Math.PI;
    out.textContent = t.fell ? `瞄准距离 ${Math.abs(b).toFixed(2)} rs：掉进去了` : bend > 300 ? `瞄准距离 ${Math.abs(b).toFixed(2)} rs：绕了 ${(bend / 360).toFixed(1)} 圈才逃出来` : `瞄准距离 ${Math.abs(b).toFixed(2)} rs：偏折 ${bend.toFixed(0)}°`;
  }
  const ask = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(draw); };
  range.oninput = () => { b = +range.value; ask(); };
  const aim = e => { const r = cv.getBoundingClientRect(); b = Math.max(-6.8, Math.min(6.8, (r.height / 2 - (e.clientY - r.top)) / k)); range.value = b; ask(); };
  cv.onpointerdown = e => { cv.setPointerCapture(e.pointerId); aim(e); cv.onpointermove = aim; };
  cv.onpointerup = cv.onpointercancel = () => { cv.onpointermove = null; };
  const ro = new ResizeObserver(ask); ro.observe(cv);
  draw();
  return () => ro.disconnect();
}
