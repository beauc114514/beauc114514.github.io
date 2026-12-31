import { VERT, SCENE, NOISE, TAA, DOWN, UP, FINAL } from './shaders.js';

const BLOOM_LEVELS = 6;

// ---------- 黑体色表：普朗克定律 → CIE XYZ → 线性 sRGB ----------
function blackbodyLUT(n = 256) {
  const lobe = (l, m, a, b) => Math.exp(-0.5 * ((l - m) / (l < m ? a : b)) ** 2);
  const out = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    const T = 800 * 2 ** (5 * (i + 0.5) / n);
    let X = 0, Y = 0, Z = 0;
    for (let l = 380; l <= 780; l += 5) {
      const B = 1 / (l ** 5 * (Math.exp(1.4387769e7 / (l * T)) - 1)) * 1e15;
      X += B * (1.056 * lobe(l, 599.8, 37.9, 31.0) + 0.362 * lobe(l, 442.0, 16.0, 26.7) - 0.065 * lobe(l, 501.1, 20.4, 26.2));
      Y += B * (0.821 * lobe(l, 568.8, 46.9, 40.5) + 0.286 * lobe(l, 530.9, 16.3, 31.1));
      Z += B * (1.217 * lobe(l, 437.0, 11.8, 36.0) + 0.681 * lobe(l, 459.0, 26.0, 13.8));
    }
    let r = 3.2406 * X - 1.5372 * Y - 0.4986 * Z;
    let g = -0.9689 * X + 1.8758 * Y + 0.0415 * Z;
    let b = 0.0557 * X - 0.2040 * Y + 1.0570 * Z;
    r = Math.max(r, 0); g = Math.max(g, 0); b = Math.max(b, 0);
    const m = Math.max(r, g, b);
    out.set([r / m, g / m, b / m, 1], i * 4);
  }
  return out;
}

const halton = (i, b) => { let f = 1, r = 0; while (i > 0) { f /= b; r += f * (i % b); i = Math.floor(i / b); } return r; };

export class HoleRenderer {
  constructor(canvas, { typeSize = Math.min(screen.width, screen.height) < 600 ? [1024, 512] : [2048, 1024] } = {}) {
    this.canvas = canvas;
    const gl = canvas.getContext('webgl2', {
      alpha: true, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance',
    });
    if (!gl) throw new Error('WebGL2 unavailable');
    if (!gl.getExtension('EXT_color_buffer_float') && !gl.getExtension('EXT_color_buffer_half_float')) {
      throw new Error('float render targets unavailable');
    }
    this.gl = gl;
    this.aniso = gl.getExtension('EXT_texture_filter_anisotropic');
    this.par = gl.getExtension('KHR_parallel_shader_compile');
    this.timer = gl.getExtension('EXT_disjoint_timer_query_webgl2');
    this.vao = gl.createVertexArray();
    gl.bindVertexArray(this.vao);
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.disable(gl.DITHER);

    this.typeSize = typeSize;
    this.typeLayers = 0;
    this.frameNo = 0;
    this.w = this.h = 0;
    this.fresh = true;

    this.progs = {};
    this._start('scene', SCENE); this._start('noise', NOISE); this._start('taa', TAA);
    this._start('down', DOWN); this._start('up', UP); this._start('final', FINAL);
  }

  // 编译放到后台线程；所有程序就绪后 resolve
  async ready() {
    const gl = this.gl;
    if (this.par) {
      const pending = () => Object.values(this.progs).some(p => !gl.getProgramParameter(p.prog, this.par.COMPLETION_STATUS_KHR));
      while (pending()) await new Promise(r => setTimeout(r, 16));
    }
    for (const [name, p] of Object.entries(this.progs)) {
      if (!gl.getProgramParameter(p.prog, gl.LINK_STATUS)) {
        throw new Error(`${name}: ${gl.getShaderInfoLog(p.fs) || gl.getProgramInfoLog(p.prog)}`);
      }
      p.u = {};
      const n = gl.getProgramParameter(p.prog, gl.ACTIVE_UNIFORMS);
      for (let i = 0; i < n; i++) {
        const a = gl.getActiveUniform(p.prog, i), key = a.name.replace(/\[0\]$/, '');
        p.u[key] = gl.getUniformLocation(p.prog, a.name);
      }
    }
    this._initTextures();
    return this;
  }

  _start(name, src) {
    const gl = this.gl, prog = gl.createProgram();
    const mk = (type, s) => { const sh = gl.createShader(type); gl.shaderSource(sh, s); gl.compileShader(sh); gl.attachShader(prog, sh); return sh; };
    mk(gl.VERTEX_SHADER, VERT);
    const fs = mk(gl.FRAGMENT_SHADER, src);
    gl.linkProgram(prog);
    this.progs[name] = { prog, fs };
  }

  _tex(w, h, internal, { filter = this.gl.LINEAR, wrap = this.gl.CLAMP_TO_EDGE, levels = 1 } = {}) {
    const gl = this.gl, t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texStorage2D(gl.TEXTURE_2D, levels, internal, w, h);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, levels > 1 ? gl.LINEAR_MIPMAP_LINEAR : filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
    return t;
  }

  _target(w, h) {
    const gl = this.gl, tex = this._tex(w, h, gl.RGBA16F), fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    return { tex, fbo, w, h };
  }

  _initTextures() {
    const gl = this.gl;
    // 黑体
    this.heat = this._tex(256, 1, gl.RGBA16F);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 256, 1, gl.RGBA, gl.FLOAT, blackbodyLUT());

    // 噪声
    const S = 1024, lv = 11;
    this.noise = this._tex(S, S, gl.RGBA8, { wrap: gl.REPEAT, levels: lv });
    if (this.aniso) gl.texParameterf(gl.TEXTURE_2D, this.aniso.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, gl.getParameter(this.aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
    const fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.noise, 0);
    gl.useProgram(this.progs.noise.prog);
    gl.uniform2f(this.progs.noise.u.uRes, S, S);
    gl.viewport(0, 0, S, S);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.deleteFramebuffer(fbo);
    gl.bindTexture(gl.TEXTURE_2D, this.noise);
    gl.generateMipmap(gl.TEXTURE_2D);

    // 文字图层：拖黑洞时名字交给光线追踪去弯，每段一层。平时用不上，先挂一张 1×1 的空图占位（填上数据，Firefox 才不报警）
    this.type = this._typeTex(1, 1, 1);
    gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, 0, 1, 1, 1, gl.RED, gl.UNSIGNED_BYTE, new Uint8Array(1));
  }

  _typeTex(w, h, n) {
    const gl = this.gl, t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, t);
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, Math.floor(Math.log2(Math.max(w, h))) + 1, gl.R8, w, h, n);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    if (this.aniso) gl.texParameterf(gl.TEXTURE_2D_ARRAY, this.aniso.TEXTURE_MAX_ANISOTROPY_EXT, 4);
    return t;
  }

  // 名字分几段就要几层。层数开出来就不能改，不够了整张换掉
  holdType(n) {
    if (n <= this.typeLayers) return;
    this.gl.deleteTexture(this.type);
    this.type = this._typeTex(...this.typeSize, n); this.typeLayers = n;
  }

  // 把一张画好的 2D canvas 放进第 layer 层。缩小用的各级图等每层都放好了，下一帧画之前一起生成
  setType(layer, source) {
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.type);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    const [w, h] = this.typeSize, put = src => gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, layer, w, h, 1, gl.RED, gl.UNSIGNED_BYTE, src);
    if (!this.rawType) { while (gl.getError()); put(source); this.rawType = gl.getError() !== 0; }
    if (this.rawType) {                              // 个别浏览器不支持从 canvas 直传单通道
      const d = source.getContext('2d').getImageData(0, 0, w, h).data, r = new Uint8Array(w * h);
      for (let i = 0; i < r.length; i++) r[i] = d[i * 4];
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); put(r); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    }
    this.typeMips = true;
  }

  // outW/H：画布像素；scale：场景内部分辨率比例
  resize(outW, outH, scale) {
    const gl = this.gl, w = Math.max(2, Math.round(outW * scale)), h = Math.max(2, Math.round(outH * scale));
    if (this.canvas.width !== outW || this.canvas.height !== outH) { this.canvas.width = outW; this.canvas.height = outH; }
    if (w === this.w && h === this.h) return;
    this.w = w; this.h = h;
    const kill = t => { if (t) { gl.deleteTexture(t.tex); gl.deleteFramebuffer(t.fbo); } };
    kill(this.scene); (this.hist || []).forEach(kill); (this.bloom || []).forEach(kill);
    this.scene = this._target(w, h);
    this.hist = [this._target(w, h), this._target(w, h)];
    this.bloom = [];
    let bw = w, bh = h;
    for (let i = 0; i < BLOOM_LEVELS; i++) {
      bw = Math.max(2, bw >> 1); bh = Math.max(2, bh >> 1);
      this.bloom.push(this._target(bw, bh));
    }
    this.fresh = true;
  }

  _bind(unit, tex, target = this.gl.TEXTURE_2D) {
    this.gl.activeTexture(this.gl.TEXTURE0 + unit);
    this.gl.bindTexture(target, tex);
  }
  _draw(target) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, target ? target.fbo : null);
    gl.viewport(0, 0, target ? target.w : this.canvas.width, target ? target.h : this.canvas.height);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  // s：一帧的全部状态，见 stage.js
  render(s) {
    const gl = this.gl, P = this.progs;
    const n = this.frameNo++;

    // —— 场景 ——
    let p = P.scene; gl.useProgram(p.prog);
    gl.uniform2f(p.u.uRes, this.w, this.h);
    const jx = s.taa === false ? 0 : halton(n % 16 + 1, 2) - 0.5, jy = s.taa === false ? 0 : halton(n % 16 + 1, 3) - 0.5;
    gl.uniform2f(p.u.uJit, jx, jy);
    gl.uniform3fv(p.u.uCam, s.cam);
    gl.uniformMatrix3fv(p.u.uBasis, false, s.basis);
    gl.uniform1f(p.u.uTan, s.tan);
    gl.uniform2f(p.u.uOff, s.off[0], s.off[1]);
    gl.uniform1f(p.u.uTime, s.time);
    gl.uniform1f(p.u.uPlane, s.plane);
    gl.uniform4f(p.u.uDisk, s.rin, s.rout, s.gain, s.opacity);
    gl.uniform4f(p.u.uLook, s.doppler, s.glow, s.sky, s.kelvin);
    gl.uniform1f(p.u.uFlow, s.flow);
    const quads = s.quads || [];
    gl.uniform1i(p.u.uQuadN, Math.min(8, quads.length));
    if (quads.length) {
      const a = new Float32Array(32), b = new Float32Array(32);
      quads.slice(0, 8).forEach((q, i) => { a.set([q.x, q.y, q.w, q.h], i * 4); b.set([q.layer, q.gain, q.kelvin, q.alpha], i * 4); });
      gl.uniform4fv(p.u.uQuad, a); gl.uniform4fv(p.u.uQuadS, b);
    }
    gl.uniform1f(p.u.uBend, s.bend || 0);
    gl.uniform2f(p.u.uSpark, s.spark[0], s.spark[1]);
    gl.uniform1i(p.u.uSpotN, Math.min(12, s.spots.length));
    if (s.spots.length) {
      const a = new Float32Array(48);
      s.spots.slice(0, 12).forEach((q, i) => a.set([q.r, q.a, q.gain, q.len], i * 4));
      gl.uniform4fv(p.u.uSpot, a);
    }
    this._bind(0, this.noise); gl.uniform1i(p.u.uNoise, 0);
    this._bind(1, this.heat); gl.uniform1i(p.u.uHeat, 1);
    this._bind(2, this.type, gl.TEXTURE_2D_ARRAY); gl.uniform1i(p.u.uType, 2);
    if (this.typeMips) { gl.generateMipmap(gl.TEXTURE_2D_ARRAY); this.typeMips = false; }
    this._draw(this.scene);

    // —— TAA ——
    let lit = this.scene;
    if (s.taa !== false) {
      const prev = this.hist[n & 1], cur = this.hist[(n + 1) & 1];
      p = P.taa; gl.useProgram(p.prog);
      this._bind(0, this.scene.tex); gl.uniform1i(p.u.uCur, 0);
      this._bind(1, prev.tex); gl.uniform1i(p.u.uPrev, 1);
      gl.uniform2f(p.u.uRes, this.w, this.h);
      gl.uniform1f(p.u.uMix, this.fresh ? 1 : s.taaMix ?? 0.14);
      gl.uniform1f(p.u.uClip, s.taaClip ?? 1);
      this._draw(cur);
      lit = cur;
      this.fresh = false;
    }

    // —— 泛光 ——
    p = P.down; gl.useProgram(p.prog); gl.uniform1i(p.u.uTex, 0);
    let src = lit;
    for (let i = 0; i < BLOOM_LEVELS; i++) {
      const dst = this.bloom[i];
      this._bind(0, src.tex);
      gl.uniform2f(p.u.uPx, 1 / src.w, 1 / src.h);
      gl.uniform2f(p.u.uRes, dst.w, dst.h);
      gl.uniform1f(p.u.uFirst, i === 0 ? 1 : 0);
      this._draw(dst);
      src = dst;
    }
    p = P.up; gl.useProgram(p.prog); gl.uniform1i(p.u.uTex, 0);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
    for (let i = BLOOM_LEVELS - 1; i > 0; i--) {
      const dst = this.bloom[i - 1];
      this._bind(0, this.bloom[i].tex);
      gl.uniform2f(p.u.uPx, 1 / this.bloom[i].w, 1 / this.bloom[i].h);
      gl.uniform2f(p.u.uRes, dst.w, dst.h);
      gl.uniform1f(p.u.uGain, 0.92);
      this._draw(dst);
    }
    gl.disable(gl.BLEND);

    // —— 合成 ——
    p = P.final; gl.useProgram(p.prog);
    this._bind(0, lit.tex); gl.uniform1i(p.u.uTex, 0);
    this._bind(1, this.bloom[0].tex); gl.uniform1i(p.u.uBloom, 1);
    gl.uniform2f(p.u.uRes, this.canvas.width, this.canvas.height);
    gl.uniform2f(p.u.uSrc, this.w, this.h);
    gl.uniform1f(p.u.uExp, s.exposure);
    gl.uniform1f(p.u.uBloomK, s.bloom);
    gl.uniform1f(p.u.uDim, s.dim);
    gl.uniform1f(p.u.uTime, n % 997 / 7);
    gl.uniform1f(p.u.uSharp, this.w < this.canvas.width ? 0.35 : 0.12);
    this._draw(null);
  }
}
