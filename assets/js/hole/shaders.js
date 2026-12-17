// 黑洞的全部着色器。单位：史瓦西半径 rs = 1，光速 c = 1。
//
// 光子轨道是平面曲线，所以不在三维里步进，而是在轨道平面内积分 Binet 方程
//     u″(φ) = −u + 3/2·u²        u = 1/r
// 每像素平均二十几步、每步约四十次乘加；圆盘、文字平面、无穷远的交点都在步内用三次 Hermite
// 插值精确求出，所以任何分辨率下边缘都是锐利的。
//
// 平时这里不画字：字全是普通网页文字，着色器够不着，也就不会被弯。
// 画布是透明的，透明度 = 挡在前面的东西有多厚（影子和紧贴着它的一圈全挡，盘按遮光算），垫在下面的字由此被真实地遮住。
// 只有拖着黑洞的时候，首屏的名字才交给这里：挂在黑洞背后的平面上，按拖开多远被引力弯过去。

export const VERT = `#version 300 es
void main(){
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(p * 2. - 1., 0., 1.);
}`;

export const SCENE = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2DArray;
out vec4 o;

uniform vec2  uRes;
uniform vec2  uJit;
uniform vec3  uCam;      // 相机位置（圆盘在 z = 0）
uniform mat3  uBasis;    // 右、上、前
uniform float uTan;      // tan(fov/2)，竖直方向
uniform vec2  uOff;      // 黑洞在屏幕上的位置（NDC）
uniform float uTime;
uniform float uPlane;    // 相机到文字平面的距离
uniform vec4  uDisk;     // 内半径、外半径、亮度、不透明度
uniform vec4  uLook;     // 多普勒强度、辉光、星空亮度、色温(K)
uniform float uFlow;     // 湍流交叉淡化的周期

uniform int   uQuadN;    // 拖着黑洞时才有：名字的每一段
uniform vec4  uQuad[8];  // 中心 xy、半尺寸 wh（NDC）
uniform vec4  uQuadS[8]; // 图层、亮度、色温(K)、不透明度
uniform float uBend;     // 字被引力弯到几成
uniform vec2  uSpark;    // 坍缩闪光：强度、张角。它在黑洞正背后，所以会被透镜成环

uniform int   uSpotN;
uniform vec4  uSpot[12]; // 半径、角度、亮度、弧长

uniform sampler2D uNoise;
uniform sampler2D uHeat;
uniform sampler2DArray uType;

const float PI = 3.14159265359;
const float H  = 0.13;
const float CH = 0.99156189;   // cos(H)
const float SH = 0.12963414;   // sin(H)
const int   N  = 84;
const float SPIN = -1.;       // 圆盘自转方向

float hermite(float t, float a, float ma, float b, float mb){
  float t2 = t*t, t3 = t2*t;
  return (2.*t3-3.*t2+1.)*a + (t3-2.*t2+t)*ma + (3.*t2-2.*t3)*b + (t3-t2)*mb;
}
float hermiteD(float t, float a, float ma, float b, float mb){
  float t2 = t*t;
  return (6.*t2-6.*t)*(a-b) + (3.*t2-4.*t+1.)*ma + (3.*t2-2.*t)*mb;
}

// 黑体颜色：查表，最大分量归一化
vec3 heat(float T){
  return texture(uHeat, vec2(clamp(log2(T/800.)/5., .002, .998), .5)).rgb;
}

float hash(vec3 p){
  p = fract(p*vec3(.1031,.1030,.0973));
  p += dot(p, p.yxz+33.33);
  return fract((p.x+p.y)*p.z);
}
vec3 hash3(vec3 p){
  p = fract(p*vec3(.1031,.1030,.0973));
  p += dot(p, p.yxz+33.33);
  return fract((p.xxy+p.yxx)*p.zyx);
}

// 星空。fw 是这个像素在天球上的张角，星点始终画成约一个像素，透镜再强也不糊、不闪。
vec3 stars(vec3 d, float fw){
  vec3 a = abs(d), c = vec3(0.);
  vec2 uv; float face;
  if (a.x >= a.y && a.x >= a.z) { uv = d.yz/a.x; face = d.x > 0. ? 0. : 1.; }
  else if (a.y >= a.z)          { uv = d.xz/a.y; face = d.y > 0. ? 2. : 3.; }
  else                          { uv = d.xy/a.z; face = d.z > 0. ? 4. : 5.; }
  for (int L = 0; L < 2; L++) {
    float n = L == 0 ? 24. : 58.;
    float px = fw*n;
    float fade = 1. - smoothstep(.12, .5, px);
    if (fade <= 0.) continue;
    vec2 g = uv*n, id = floor(g), f = g - id;
    vec3 h = hash3(vec3(id, face + float(L)*7.));
    vec2 q = f - (.18 + .64*h.xy);
    float m = hash(vec3(id.yx + 17., face + float(L)*3.));
    float mag = pow(m, L == 0 ? 10. : 22.) * (L == 0 ? 5.5 : 2.4);
    float s = max(px*.62, .006);
    float I = exp(-dot(q,q)/(2.*s*s)) * min(1., .05/(s*1.4+.02));
    c += fade * mag * I * mix(vec3(1.), heat(mix(3000., 15000., h.z*h.z)), .62);
  }
  return c;
}

// 圆盘密度。x：发光丝，y：遮光
vec2 plasma(float th, float r, vec2 gx, vec2 gy, float rin, float rout){
  float s  = th/(2.*PI);
  float om = sqrt(.5/(r*r*r));
  vec2 acc = vec2(0.);
  for (int i = 0; i < 2; i++) {
    float ph  = fract(uTime/uFlow + .5*float(i));
    float wgt = 1. - abs(2.*ph - 1.);
    // 较差自转会把花纹越卷越紧；两层错开半个周期交叉淡化，永远停在好看的剪切量上
    float rot = SPIN*om*(ph + .35)*uFlow/(2.*PI);
    float S = s - rot + .37*float(i);
    float lr = log2(r), kr = 1./(r*.693);
    vec2 warp = textureGrad(uNoise, vec2(S, lr*.55), gx*vec2(1.,.55*kr), gy*vec2(1.,.55*kr)).ba - .5;
    float R = r + warp.x*1.1;
    vec2 ka = vec2(1.,.15), kb = vec2(2.,.47), kc = vec2(4.,1.45), kd = vec2(7.,4.3);
    float a  = textureGrad(uNoise, vec2(S, R)*ka + vec2(warp.y*.10, 0.), gx*ka, gy*ka).r;
    float b  = textureGrad(uNoise, vec2(S, R)*kb + .31, gx*kb, gy*kb).r;
    float c  = textureGrad(uNoise, vec2(S, R)*kc + .73, gx*kc, gy*kc).r;
    float e  = textureGrad(uNoise, vec2(S, R)*kd + .17, gx*kd, gy*kd).g;
    float big  = smoothstep(.22, .70, a*.75 + warp.x*.5 + .12); // 大尺度团块与空隙
    float fil  = a*.40 + b*.34 + c*.26;
    float body = smoothstep(.34, .72, fil)*mix(.35, 1., big);
    float lane = smoothstep(.38, .58, b*.5 + c*.5);             // 暗尘带
    float thread = pow(smoothstep(.40, .84, c*.62 + e*.38), 2.6); // 细亮丝
    acc += wgt*vec2(body*mix(.16, 1., lane)*(.45 + .9*e) + thread*body*2.6, mix(.25, 1., lane)*body);
  }
  return acc;
}

void main(){
  vec2 ndc = (gl_FragCoord.xy + uJit)/uRes*2. - 1.;
  float asp = uRes.x/uRes.y;
  vec2 p = ndc - uOff;
  vec3 d = normalize(uBasis[2] + p.x*asp*uTan*uBasis[0] + p.y*uTan*uBasis[1]);

  float r0 = length(uCam);
  vec3  er = uCam/r0;
  float cd = dot(d, er);
  vec3  et = d - cd*er;
  float sd = max(length(et), 1e-5);
  et /= sd;

  // 静止观者的局部角度 → 坐标斜率（含度规因子，贴近视界也成立）
  float u = 1./r0, f0 = 1. - u;
  float w = -u*sqrt(f0)*cd/sd;
  float ib2 = w*w + u*u*f0;              // 1/b²
  float b   = 1./sqrt(ib2);
  float u00 = u;

  // 与圆盘面 z = 0 的交点角
  float pc = atan(-er.z, et.z);
  if (pc <= 0.) pc += PI;

  // 文字平面：cosφ·A + sinφ·B − u·C 由负变正。没有字要画时整段跳过
  bool typing = uQuadN > 0;
  float A = dot(er, uBasis[2]), B = dot(et, uBasis[2]);
  float C = dot(uCam, uBasis[2]) + uPlane;

  float cu[3]; float cw[3]; float cp[3];
  cu[0]=cu[1]=cu[2]=-1.; cw[0]=cw[1]=cw[2]=0.; cp[0]=cp[1]=cp[2]=1e3;
  int nc = 0;

  float phi = 0., c = 1., s = 0.;
  float pl  = A - u*C;
  float pT = 1e3, uT = 0.;
  float pInf = -1.;
  float glow = 0.;
  bool  dead = false;

  for (int i = 0; i < N; i++) {
    // 四阶 Runge–Kutta–Nyström
    float a0 = u*(1.5*u - 1.);
    float u1 = u + H*(.5*w + .125*H*a0);
    float a1 = u1*(1.5*u1 - 1.);
    float u2 = u + H*(w + .5*H*a1);
    float a2 = u2*(1.5*u2 - 1.);
    float un = u + H*(w + H*(a0 + 2.*a1)/6.);
    float wn = w + H*(a0 + 4.*a1 + a2)/6.;
    float cn = c*CH - s*SH, sn = s*CH + c*SH;

    if (nc < 3 && phi + H >= pc) {
      float t = (pc - phi)/H;
      float uc = hermite(t, u, H*w, un, H*wn);
      if (nc == 0) { cu[0]=uc; cw[0]=mix(w,wn,t); cp[0]=pc; }
      else if (nc == 1) { cu[1]=uc; cw[1]=mix(w,wn,t); cp[1]=pc; }
      else { cu[2]=uc; cw[2]=mix(w,wn,t); cp[2]=pc; }
      nc++; pc += PI;
    }

    if (typing) {
      float pn = cn*A + sn*B - un*C;
      if (pT > 1e2 && pl < 0. && pn >= 0.) {
        float t = pl/(pl - pn);
        for (int k = 0; k < 2; k++) {
          float q = phi + t*H, cq = cos(q), sq = sin(q);
          float uq = hermite(t, u, H*w, un, H*wn);
          float F  = cq*A + sq*B - uq*C;
          float dF = H*(cq*B - sq*A) - hermiteD(t, u, H*w, un, H*wn)*C;
          t = clamp(t - F/dF, 0., 1.);
        }
        float uq = hermite(t, u, H*w, un, H*wn);
        if (uq > 1e-5) { pT = phi + t*H; uT = uq; }
      }
      pl = pn;
    }

    // 盘面附近的弥散辉光：沿光线积分一层薄雾
    float um = max(.5*(u + un), 1e-3), zz = abs(.5*(c + cn)*er.z + .5*(s + sn)*et.z)/um;
    float rm = 1./um;
    float ds = H*rm*sqrt(1. + (w*w)/(um*um));
    glow += exp(-zz*2.6 - .42*rm)*min(ds, 1.2)*(1. - smoothstep(.16, .36, um));

    if (un <= 0.) {
      float t = u/(u - un);
      t = clamp(t - hermite(t,u,H*w,un,H*wn)/hermiteD(t,u,H*w,un,H*wn), 0., 1.);
      t = clamp(t - hermite(t,u,H*w,un,H*wn)/hermiteD(t,u,H*w,un,H*wn), 0., 1.);
      pInf = phi + t*H;
      break;
    }
    if (un >= 1.) { dead = true; break; }
    u = un; w = wn; c = cn; s = sn; phi += H;
  }
  if (pInf < 0.) dead = true;

  float qi = dead ? phi : pInf;
  vec3 dir = cos(qi)*er + sin(qi)*et;
  vec3 dirX = dFdx(dir), dirY = dFdy(dir);

  vec3  col = vec3(0.);
  float trn = 1.;

  // 文字
  // 字挂在黑洞背后的平面上，但按「光走直线」去读时是正的：ndc 就是不弯的光会打到的地方。
  // uBend 把真实的弯曲按几成加回来。看得见的程度也在两者之间过渡：
  // 不弯时只有掉进视界的光看不见字，全弯时只有打到平面的光看得见字。
  vec3 type = vec3(0.); float typeA = 0.;
  if (typing) {
    bool hit = pT < 1e2;
    vec2 tp = ndc;
    if (hit) {
      vec3 x = (cos(pT)*er + sin(pT)*et)/uT - uCam;
      tp = vec2(dot(x, uBasis[0])/(uPlane*asp*uTan), dot(x, uBasis[1])/(uPlane*uTan)) + uOff;
    }
    vec2 tr = mix(ndc, tp, uBend), trX = dFdx(tr), trY = dFdy(tr);
    float vr = mix(dead ? 0. : 1., hit ? 1. : 0., uBend);
    for (int i = 0; i < 8; i++) {
      if (i >= uQuadN) break;
      vec4 q = uQuad[i], qs = uQuadS[i];
      vec2 k = 1./(2.*q.zw), uv = (tr - q.xy)*k + .5;
      if (uv.x > 0. && uv.x < 1. && uv.y > 0. && uv.y < 1.) {
        vec2 f = k*vec2(1., -1.);
        float a = textureGrad(uType, vec3(uv.x, 1.-uv.y, qs.x), trX*f, trY*f).r*vr;
        type += a*qs.y*heat(qs.z);
        typeA = max(typeA, a*qs.w);
      }
    }
  }
  bool typed = typeA <= 0.;

  float gcam = 1./sqrt(1. - u00);
  float Nz = cross(er, et).z;
  float rin = uDisk.x, rout = uDisk.y;

  for (int k = 0; k < 3; k++) {
    float uc = cu[k];
    float q  = cp[k] > 1e2 ? 0. : cp[k];
    vec3 rh = cos(q)*er + sin(q)*et;
    float r = uc > .01 ? 1./uc : 100.;
    vec2 P  = r*rh.xy;
    vec2 Px = dFdx(P), Py = dFdy(P);
    if (uc <= .01 || r > rout || r < rin*.82) continue;

    if (!typed && pT < cp[k]) { col += trn*type; trn *= 1. - min(typeA,1.); typed = true; }

    float th = atan(rh.y, rh.x);
    float r2 = r*r;
    vec2 gx = vec2((P.x*Px.y - P.y*Px.x)/r2/(2.*PI), dot(P,Px)/r);
    vec2 gy = vec2((P.x*Py.y - P.y*Py.x)/r2/(2.*PI), dot(P,Py)/r);
    gx = clamp(gx, -2., 2.); gy = clamp(gy, -2., 2.);

    vec3 tv = -sin(q)*er + cos(q)*et;
    float sl = cw[k]/uc;
    float ci = abs(tv.z)/sqrt(1. + sl*sl);

    // 频移：引力红移 × 横向多普勒 × 视向多普勒
    float om = sqrt(.5*uc*uc*uc);
    float g  = sqrt(max(1. - 1.5*uc, .02))*gcam/(1. + SPIN*om*b*Nz);
    g = mix(1., g, uLook.x);
    float gb = g/gcam;                       // 亮度按远处观者算，等于自动曝光

    vec2 pl2 = plasma(th, r, gx, gy, rin, rout);
    float x  = (r - rin)/(rout - rin);
    float in_ = smoothstep(rin*.84, rin*1.12, r);
    float out_ = pow(1. - smoothstep(.12, 1., x + (pl2.y - .5)*.22), 1.6);
    float E  = pow(rin/r, 2.1)*in_*out_;
    float T  = uLook.w*pow(rin/r, 1.05)*pow(gb, 1.9)*sqrt(gcam);

    float tau = uDisk.w*pl2.y*in_*out_*(.45 + .9*rin/r)/max(ci, .07);
    float al  = 1. - exp(-tau*.55);
    float em  = uDisk.z*E*pl2.x*pow(gb, 2.7)*min(1./max(ci,.16), 3.4)*.42;

    for (int j = 0; j < 12; j++) {
      if (j >= uSpotN) break;
      vec4 S = uSpot[j];
      float da = th - S.y; da -= 2.*PI*floor(da/(2.*PI) + .5);
      float arc = da*r;
      float len = arc*SPIN < 0. ? S.w*3.2 : S.w;     // 尾迹拖在后面
      float dr  = (r - S.x)/(.30*S.w + .10);
      em += S.z*exp(-dr*dr - (arc*arc)/(len*len))*pow(gb, 3.)*.9;
    }

    // 第三级像细过一个像素就会断成虚线，所以越细越淡。有多细可以直接算：瞄准距离离临界值 2.598 还差几个像素
    if (k == 2) { float v = smoothstep(.2, .9, abs(b - 2.598076)*sqrt(f0)/r0*uRes.y*.5/uTan); em *= v; al *= v; }

    col += trn*em*heat(T);
    trn *= 1. - al;
  }
  if (!typed) { col += trn*type; trn *= 1. - min(typeA,1.); }

  col += uLook.y*glow*heat(uLook.w*.62)*.5;

  if (!dead) {
    float fw = max(length(dirX), length(dirY));
    float band = 0.;
    // 一条很淡的银河，给透镜一点可以弯的东西
    vec3 gn = normalize(vec3(.32,-.55,.77));
    float gl = dot(dir, gn);
    float lon = atan(dir.y, dir.x)/(2.*PI);
    float neb  = textureLod(uNoise, vec2(lon*2., dir.z*.55), clamp(log2(fw*320.), 1., 8.)).b;
    float neb2 = textureLod(uNoise, vec2(lon*5. + .4, dir.z*1.4), clamp(log2(fw*800.), 1., 8.)).r;
    band = exp(-gl*gl*14.)*smoothstep(.40, .95, neb*.6 + neb2*.5);
    vec3 sky = stars(dir, fw) + band*vec3(.0022,.0025,.0038);
    col += trn*uLook.z*sky;
  }

  if (uSpark.x > 0. && !dead) {
    vec3 q = dir + er;                       // 这根光最后飞向哪里，离黑洞正背后差多少
    col += trn*uSpark.x*exp(-dot(q,q)/(uSpark.y*uSpark.y))*heat(13000.);
  }

  // 影子和光环之间那道缝里，光线弯得太厉害，正后方的东西不可能照直看见：也算挡住。
  // 不然把黑洞拖到字上时，笔画会从缝里露出几块碎片。b 是瞄准距离，2.6 是影子的边，盘的光环从 3.1 左右开始
  float veil = cd < 0. ? 1. - smoothstep(3.3, 4.2, b) : 0.;
  o = vec4(min(col, vec3(60.)), dead ? 1. : max(1. - trn, veil));
}`;

// 平铺噪声：r 丝状 fBm，g 高频，b/a 低频
export const NOISE = `#version 300 es
precision highp float;
out vec4 o;
uniform vec2 uRes;
float h(vec2 p, float s){
  vec3 q = fract(vec3(p.xyx)*vec3(.1031,.1030,.0973) + s*.137);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y)*q.z);
}
float vn(vec2 p, float per, float s){
  vec2 i = floor(p), f = p - i;
  f = f*f*f*(f*(f*6. - 15.) + 10.);
  vec2 a = mod(i, per), b = mod(i + 1., per);
  return mix(mix(h(a,s), h(vec2(b.x,a.y),s), f.x), mix(h(vec2(a.x,b.y),s), h(b,s), f.x), f.y);
}
float fbm(vec2 uv, float per, int oct, float gain, float s){
  float a = .5, v = 0., n = 0.;
  for (int i = 0; i < 8; i++) {
    if (i >= oct) break;
    v += a*vn(uv*per, per, s + float(i)*3.1); n += a; a *= gain; per *= 2.;
  }
  return v/n;
}
void main(){
  vec2 uv = gl_FragCoord.xy/uRes;
  float a = fbm(uv, 6., 6, .58, 1.);
  float rdg = 1. - abs(2.*fbm(uv, 8., 5, .55, 11.) - 1.);
  float r = mix(a, rdg, .45);
  float g = fbm(uv, 24., 4, .62, 23.);
  float b = fbm(uv, 3., 5, .5, 37.);
  float c = fbm(uv, 5., 5, .5, 51.);
  // 拉开对比
  o = clamp((vec4(r, g, b, c) - .5)*vec4(1.5, 1.7, 1.7, 1.7) + .5, 0., 1.);
}`;

// 时间抗锯齿：抖动采样 + 邻域裁剪
export const TAA = `#version 300 es
precision highp float;
out vec4 o;
uniform sampler2D uCur, uPrev;
uniform vec2 uRes;
uniform float uMix, uClip;      // uClip = 0：画面静止，直接累积平均，不裁剪
vec4 enc(vec4 c){ return vec4(c.rgb/(1. + max(c.r, max(c.g, c.b))), c.a); }
vec4 dec(vec4 c){ return vec4(c.rgb/max(1. - max(c.r, max(c.g, c.b)), 1e-3), c.a); }
void main(){
  ivec2 i = ivec2(gl_FragCoord.xy), hi = ivec2(uRes) - 1;
  vec4 c = enc(texelFetch(uCur, i, 0)), m1 = c, m2 = c*c, lo = c, up = c;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    if (x == 0 && y == 0) continue;
    vec4 s = enc(texelFetch(uCur, clamp(i + ivec2(x,y), ivec2(0), hi), 0));
    m1 += s; m2 += s*s; lo = min(lo, s); up = max(up, s);
  }
  m1 /= 9.; m2 /= 9.;
  vec4 sd = sqrt(max(m2 - m1*m1, 0.))*1.25;
  vec4 h = enc(texture(uPrev, gl_FragCoord.xy/uRes));
  h = mix(h, clamp(h, max(lo, m1 - sd), min(up, m1 + sd)), uClip);
  o = dec(mix(h, c, uMix));
}`;

export const DOWN = `#version 300 es
precision highp float;
out vec4 o;
uniform sampler2D uTex;
uniform vec2 uPx;     // 源纹理的像素尺寸
uniform vec2 uRes;
uniform float uFirst;
vec3 s(vec2 uv){ return textureLod(uTex, uv, 0.).rgb; }
float k(vec3 c){ return 1./(1. + uFirst*max(c.r, max(c.g, c.b))); }
void main(){
  vec2 uv = gl_FragCoord.xy/uRes;
  vec3 a = s(uv + uPx*vec2(-1,-1)), b = s(uv + uPx*vec2(1,-1)), c = s(uv + uPx*vec2(-1,1)), d = s(uv + uPx*vec2(1,1));
  vec3 e = s(uv);
  vec3 f = s(uv + uPx*vec2(-2,0)), g = s(uv + uPx*vec2(2,0)), h = s(uv + uPx*vec2(0,-2)), i = s(uv + uPx*vec2(0,2));
  float wa=k(a), wb=k(b), wc=k(c), wd=k(d), we=k(e), wf=k(f), wg=k(g), wh=k(h), wi=k(i);
  vec3  n = (a*wa + b*wb + c*wc + d*wd)*.155 + e*we*.14 + (f*wf + g*wg + h*wh + i*wi)*.06;
  float t = (wa+wb+wc+wd)*.155 + we*.14 + (wf+wg+wh+wi)*.06;
  o = vec4(n/t, 1.);
}`;

export const UP = `#version 300 es
precision highp float;
out vec4 o;
uniform sampler2D uTex;
uniform vec2 uPx, uRes;
uniform float uGain;
void main(){
  vec2 uv = gl_FragCoord.xy/uRes;
  vec3 c = textureLod(uTex, uv, 0.).rgb*4.;
  c += (textureLod(uTex, uv + uPx*vec2(1,0), 0.).rgb + textureLod(uTex, uv - uPx*vec2(1,0), 0.).rgb
      + textureLod(uTex, uv + uPx*vec2(0,1), 0.).rgb + textureLod(uTex, uv - uPx*vec2(0,1), 0.).rgb)*2.;
  c += textureLod(uTex, uv + uPx, 0.).rgb + textureLod(uTex, uv - uPx, 0.).rgb
     + textureLod(uTex, uv + uPx*vec2(1,-1), 0.).rgb + textureLod(uTex, uv + uPx*vec2(-1,1), 0.).rgb;
  o = vec4(c/16.*uGain, 1.);
}`;

export const FINAL = `#version 300 es
precision highp float;
out vec4 o;
uniform sampler2D uTex, uBloom;
uniform vec2 uRes, uSrc;
uniform float uExp, uBloomK, uDim, uTime, uSharp;

float hash(vec2 p){
  vec3 q = fract(vec3(p.xyx)*.1031); q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y)*q.z);
}
// 按通道指数肩部再稍作去饱和：高光自然烧到白，暗部保住余烬的红
vec3 film(vec3 x){
  float L = dot(x, vec3(.2126,.7152,.0722));
  x = mix(x, vec3(L), smoothstep(1.2, 9., L)*.35);
  x = max(x, 0.);
  return 1. - exp(-x*(1.05 + .25*x/(1. + x)));
}
void main(){
  vec2 uv = gl_FragCoord.xy/uRes, px = 1./uSrc;
  vec4 t = texture(uTex, uv);
  vec3 c = t.rgb;
  if (uSharp > 0.) {
    vec3 n = texture(uTex, uv + vec2(px.x,0.)).rgb + texture(uTex, uv - vec2(px.x,0.)).rgb
           + texture(uTex, uv + vec2(0.,px.y)).rgb + texture(uTex, uv - vec2(0.,px.y)).rgb;
    vec3 sh = c + (c - n*.25)*uSharp;
    c = clamp(sh, c*.6, c*1.5 + .02);
  }
  c += textureLod(uBloom, uv, 0.).rgb*uBloomK;
  c = film(c*uExp)*uDim;
  c = pow(c, vec3(1./2.2));
  float n = hash(gl_FragCoord.xy + fract(uTime)*vec2(61.7, 113.1)) + hash(gl_FragCoord.yx + fract(uTime*1.37)*vec2(91.3, 37.9)) - 1.;
  c = clamp(c + n*(1.1/255. + .010*smoothstep(0., .25, c)*(1. - c)), 0., 1.);
  o = vec4(c, max(t.a, max(c.r, max(c.g, c.b))));      // 预乘透明度：光是叠上去的，但颜色不能超过 alpha，否则换色彩空间时会丢
}`;
