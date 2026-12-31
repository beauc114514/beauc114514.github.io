// 镜头表。每个地点一个镜头，名字和 _data/stations.yml 里的 id 相同；页面上写 data-shot="<名字>"。
// 换页就是镜头从一个飞到另一个，全是数字，改了就能看到效果。
//
//   r     到黑洞中心的距离，单位 rs（史瓦西半径）；1 就是视界
//   inc   相机高出吸积盘的角度      az   绕盘方位角
//   roll  画面滚转                  look 视线：0 朝黑洞，90 切向，180 背对黑洞看外面
//   x, y  光轴在屏幕上的位置，-1…1（look = 0 时就是黑洞的位置）
//   tan   视场，越大越广
//   gain  盘亮度   sky 星空亮度   dim 整体亮度
//
// 地点页的字在左边那一栏，所以构图都把左边留暗：要么黑洞放右边，要么干脆让影子盖住左边。

const BASE = { r: 26, inc: 7, az: 0, roll: 22, look: 0, x: 0, y: 0, tan: .46, gain: 2, sky: 1, dim: 1 };

export const SHOTS = {
  // 首页：x / y / r 由页面上那个 Q 的实际位置和大小决定
  home:    { inc: 7, roll: 22 },
  // 吸积盘：斜着看整个盘，黑洞在右
  works:   { r: 16, inc: 17, az: 50, roll: 18, x: .54, y: .05, tan: .52, gain: 1.5 },
  // 影子：近到影子盖住左边和下边，字就写在影子里；盘最亮的那一段从右边斜着划过去
  writing: { r: 2.7, inc: 11, az: 150, roll: 9, look: 30, x: -.43, y: .3, tan: .84, gain: 1.1 },
  // 视界边上回头看：整个宇宙缩成一枚硬币
  about:   { r: 1.045, inc: 38, az: 200, roll: 0, look: 180, x: .42, y: .1, tan: .78, gain: 2.1, sky: .9 },
  // 文章页：黑洞退到左下角，从屏幕边上露出大半个，不和标题、目录抢地方
  far:     { r: 58, inc: 10, az: 20, roll: 24, x: -.72, y: -.86, tan: .42, gain: 1.7, sky: .5 },
  // 404
  lost:    { r: 12, inc: 9, az: 0, roll: 16, x: 0, y: -.20, tan: .44, gain: 1.2 },
};

// 竖屏：黑洞在上面四成，字在下面
const TALL = {
  works:   { x: .16, y: .5, tan: .84 },
  writing: { x: .3, y: .1, tan: 1.1 },
  about:   { x: 0, y: .5, tan: 1.05 },
  far:     { x: .46, y: .76, tan: .62 },
};

export const getShot = (name, tall = false) => ({ ...BASE, ...(SHOTS[name] || SHOTS.far), ...(tall ? TALL[name] : null) });

// 深度计上每一站的刻度：镜头在那一站离中心多远
export const depthOf = name => (SHOTS[name]?.r ?? BASE.r);
