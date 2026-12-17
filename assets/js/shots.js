// 镜头预设。_data/sections.yml 里每个区块用 shot: <名字> 选一个。
//
//   r     到黑洞中心的距离，单位 rs（史瓦西半径）；1 就是视界
//   inc   相机高出吸积盘的角度      az   绕盘方位角
//   roll  画面滚转                  look 视线：0 朝黑洞，90 切向，180 背对黑洞看外面
//   x, y  光轴在屏幕上的位置，-1…1（look = 0 时就是黑洞的位置）
//   tan   视场，越大越广
//   gain  盘亮度   sky 星空亮度   dim 整体亮度   under 列表盖上来时，画面压暗到几成
//   to    可选：区块往下滚的过程中，镜头逐渐变成这样
//   over  可选：[a, b]，从第 a 屏到第 b 屏匀速变完。不写就是一进来便开始，平滑地变
//
// 没写 to 的镜头用在列表区块上时，画面会自动跟着标题升上去（见 stage.js 的 measure）

const BASE = { r: 26, inc: 7, az: 0, roll: 22, look: 0, x: 0, y: 0, tan: .46, gain: 2, sky: 1, dim: 1, under: .5 };

export const SHOTS = {
  // 首屏：x / y / r 由页面上那个 Q 的实际位置和大小决定
  wordmark:     { inc: 7, roll: 22 },
  // 远远地斜看整个盘，黑洞在右，左边放字
  orbit:        { r: 20, inc: 21, az: 35, roll: 13, x: .55, y: .04, tan: .44, gain: 1.6 },
  // 镜像：黑洞在左，右边放字
  'orbit-left': { r: 29, inc: 15, az: 80, roll: -20, x: -.50, y: .06, tan: .44, gain: 1.6 },
  // 贴着盘面飞。标题停在黑洞正下方；再往下滚，黑洞和标题一起升上去，谁也不压谁
  skim:         { r: 10.5, inc: 3.4, az: 95, roll: 7, x: 0, y: .36, tan: .60, gain: 1.35, to: { y: 2.2 }, over: [.12, 1.1] },
  // 近到影子占满屏幕下半，列表就放在影子里：底是纯黑的，不用再压暗
  shadow:       { r: 3.9, inc: 11, az: 150, roll: 9, look: 37, x: 0, y: .05, tan: .84, gain: 1.15, under: 1, to: { r: 2.25, look: 20, y: .22, gain: .95 } },
  // 光子球：天空正好剩一半
  photon:       { r: 1.5, inc: 24, az: 180, roll: 10, look: 90, tan: .9, gain: .9, sky: .8 },
  // 视界边上回头看：整个宇宙缩成头顶一枚硬币
  horizon:      { r: 1.022, inc: 38, az: 200, roll: 0, look: 180, x: 0, y: .30, tan: .80, gain: 2.1, sky: .9 },
  // 文章页：黑洞退到右上角，安静待着
  far:          { r: 70, inc: 9, az: 20, roll: 24, x: .66, y: .60, tan: .40, gain: 1.9, sky: .55 },
  // 404
  lost:         { r: 12, inc: 9, az: 0, roll: 16, x: 0, y: -.20, tan: .44, gain: 1.2 },
};

export const getShot = name => ({ ...BASE, ...(SHOTS[name] || SHOTS.orbit) });

// 竖屏没有左右之分：黑洞居中上移，文字走下面
export function portrait(s, name) {
  const t = { ...s };
  if (name === 'orbit' || name === 'orbit-left') { t.x = .30 * Math.sign(s.x); t.y = .56; t.tan = .74; }
  if (name === 'skim') { t.x = .12; t.y = .56; t.tan = .86; t.to = { y: 2.4 }; }
  if (name === 'shadow') { t.tan = 1.15; t.y = .22; t.to = { ...s.to, y: .5 }; }
  if (name === 'horizon') { t.tan = 1.0; t.y = .42; }
  if (name === 'far') { t.x = .46; t.y = .76; t.tan = .62; }
  return t;
}
