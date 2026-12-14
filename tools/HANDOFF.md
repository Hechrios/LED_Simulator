# HANDOFF · 会话交接

> 用途：把上一个会话的完整上下文交接给新会话。
> 新会话第一句可以直接说：**「读 tools/HANDOFF.md，接着做」**。

最后更新：2026-11-15 15:10

---

## 0. 一句话现状

公交/地铁 **LED 前屏模拟器**已完成两轮需求（v1 基础 + v2 大改），代码全部就位，
**但从未在浏览器里跑过验证** —— 卡在 DSH 命令执行器：**所有命令 exit 0、无 stdout、无副作用**
（`exit 3` 也是 0，写文件也不落地），即 §6 的老故障。

2026-11-15 15:07 新会话查明：**DSH 已经不在 `D:\Code\Dsh` 了，现在装在 `D:\Software\Dsh`**，
`D:\Code\Dsh` 整个目录已不存在。而 `tools/fix-runner.mjs` 里写死的正是旧路径 ——
15:00 那次「补丁在、代码对、却仍失效」的结论建立在**读错的安装**上。详见 §6c。

2026-11-15 15:18 补丁补到了**正确**的安装上、重启后逐行确认第 1380 行已是
`ELECTRON_RUN_AS_NODE:  "1"` —— **命令仍然不执行**。执行器这条路到此为止，不再抢救。

**工作方式（2026-11-15 15:50 与用户确认，之后一直按这个来）**：
DSH 会话内**只做纯文件操作**（读代码、改代码、写文档）；所有命令由用户在 DSH 外的
PowerShell 里跑，把输出贴回会话。不要再试图修执行器。

**下一步（按顺序）**：
1. 用户跑 `node tools/check.mjs`（已加 §5/§6 两节：JS↔HTML 的 id 契约、各模块全局符号），贴回输出；
2. 用户跑 `node tools/serve.mjs` → 打开 http://127.0.0.1:4173/ ，按 §5 人工清单逐项确认；
3. 或先双击 `tools/arabic-test.html`（不需要 node），贴回 16 项断言结果；
4. 把问题贴回来 → 会话内改代码 → 重复 1–3。

> 执行器坏着的时候仍然能做的验证：双击 `tools/arabic-test.html`（纯逻辑断言，不依赖字体和 server）。

## 1. 项目位置

> 根目录 `README.md` 是**给使用者**的说明；本文档是**给下一个会话**的交接，
> 两者受众不同，改功能时两边都要顺手更新。

```
D:\Hech\公交地铁\LED模拟器\Self\
├── index.html          入口（双击可跑，纯静态零构建）
├── README.md           给使用者看的说明：功能 / 运行方式 / 快捷键 / 实现要点 / 限制
├── css/style.css       Ark UI · endfield · complex，双主题
├── fonts/              三份 Unifont OTF（大陆/台湾/日本字形）
├── js/
│   ├── fonts.js        三套字形加载与状态检测
│   ├── font16.js       16×16 字模栅格化（glyph / strip / 基线）
│   ├── text.js         双向分段 + 阿拉伯文连写 + 排成列
│   ├── led.js          LED 点阵渲染（圆点、熄灭网格、DPR、位移）
│   └── app.js          状态机、动画循环、控件、站点列表、主题
└── tools/              仅工程用：check / serve / glyph-inspect / shape-test / asar-* / fix-runner / 本文档
```

## 2. 需求贴合度（用户原始 13 条 + 第二轮 6 条）

| 需求 | 实现 | 状态 |
|---|---|---|
| 汉字 16×16、字间 1 像素、旧宋体 | 改为 Unifont（按 16px 网格设计），逐字 16/8 列 + 1 列间隔 | ✅ 代码完成 |
| 屏宽可调，默认 8 字 | 4–24 字，每字 17 列，8 字 = 136×16 | ✅ |
| 滚动方向 ← / → | 分段按钮 | ✅ |
| 文字颜色，默认红 | 7 预设（含 #C1D8AC）+ 取色器 | ✅ |
| 滚动 / 跳跃 + 可调间隔 | rise 280 / hold（间隔−440）/ fall 160 | ✅ |
| 文字宽度 ≤ 屏宽 → 默认跳跃 | `effMode()` 自动判定，手动可锁 | ✅ |
| 文本输入框 | 右栏 01 | ✅ |
| 交互全在右侧 + Ark UI endfield / complex | 三栏：舞台 \| 屏幕控制 \| 内容与站点 | ✅ |
| 全屏 + 回退按钮 | CSS 覆盖层，ESC 可退 | ✅ |
| 站点列表 + 每站滚动/跳跃 | 上行/下行两组独立 | ✅ |
| 上行/下行一键切换 | 分段按钮 | ✅ |
| 下一动画 | `N` 键同效，空列表则重播 | ✅ |
| 非运行文件进 tools/ | 已分离 | ✅ |
| 参考视频 | **未能查看**（无 ffmpeg，二进制读不了） | ⚠️ 需要用户提供截图 |
| Unifont 三字形切换 | 已接线，状态行显示实际文件 | ✅ |
| 阿拉伯文 RTL + 连字 | 自研 shaper（U+FE70–FEFF + lam-alef） | ⚠️ 逻辑待断言验证 |
| 主题色 #C1D8AC + 日夜间 | 令牌化，日间用深色信号 #4c6b3a | ✅ |
| 滚动速度过慢 | 上限 480 px/s，默认 120，单位改为真屏幕像素 | ✅ |

## 2b. 第三轮需求（2026-11-15 16:20）

| 需求 | 实现 | 状态 |
|---|---|---|
| 维吾尔文连字错乱 | `JOIN` 扩到整个阿拉伯区段 + Forms-A 表现形；无表外默认双连 | ✅ 待实测 |
| 站点列表每项独立左 / 右滚动 | 行内 `← / →` 按钮 → `station.dir`，播放时写入 `state.dir` | ✅ |
| 站点拖拽排序 | 整行 `draggable` + `dragover/drop` → `moveStation()`，同步 `playIndex` | ✅ |
| 跳跃模式只保留进入动画 | 删掉 `fall` 阶段，停留结束直接消失 | ✅ |
| 滚动速度上限提高 | 480 → **900** px/s（`index.html` 的 `#speed-range`） | ✅ |
| 一键导入对向站点 | 「导入对向」按钮，追加复制（不清空当前列表） | ✅ |
| 线路导出 / 导入 | JSON 文件，「导出线路」/「导入线路」，含 mode 与 dir | ✅ |

## 2c. 第四轮（2026-11-15 16:32）

| 需求 | 实现 | 状态 |
|---|---|---|
| 维吾尔文连字仍有问题 | 根因：0649/06D5 的连写形 Unicode 里没有。改为「连写不留间距」+ `DERIVED`/`keepMainStroke()` 类推补全缺位字形 | ⚠ 待实测 |
| 默认预设 500 px/s / 2000 ms / 黄色 | `state.speed` / `state.jumpHold` / `state.color` + `index.html` 的初值 | ✅ |
| 阿拉伯字母自动左→右滚动 | `rebuild()` 里按 `layout.rtl` 自动置 `state.dir='right'`，`state.dirLocked` 保护手动选择 | ✅ |

**`tools/shape-test.html` 的用法**（定位字形问题的唯一可靠手段）：
它会打印「连写轨迹（输入码位 → 输出码位）」和「字形覆盖表」——
**红框 = 当前 Unifont 里没有这个码位**，浏览器会换成别的字体来画，点阵就会花。
如果红框里出现 `U+FBxx`，说明 Presentation Forms-A 缺字，正确做法是回落到基础字母，
而不是继续换码位猜。
⚠ 页面里显式覆盖了 `html, body { height:auto; overflow:auto !important }` —— **别删**。
`css/style.css` 是给 `index.html` 的应用布局写的（`html,body{height:100%}` + `body{overflow:hidden}`），
任何复用它的独立页面不覆盖这两条，就会被锁成一屏高、拖不到底部。

## 2d. 第五轮（2026-11-15 17:30）

| 需求 | 实现 | 状态 |
|---|---|---|
| 双击站点文本改名 | 行内换成 `<input>`，Enter/失焦保存、Esc 取消；单击播放延迟 200ms 以区分双击 | ✅ |
| 滚动时句尾完全离开后句首才进入 | `anim.gap` 由 `panelCols*0.55` 改为 **`panelCols()`** | ✅ |
| 两个拉丁/希腊/西里尔/阿拉伯字母算一个汉字 | `countChars()` 改为按「汉字当量」统计（半角 0.5，`Math.ceil` 显示） | ✅ |

## 2e. 第六轮（2026-11-15 17:45）

| 需求 | 实现 | 状态 |
|---|---|---|
| 预设文本改成「下一站：八楼」 | `DEFAULT_TEXT` | ✅ |
| 自动播放：每 10s 一条，上行播完转下行 | `#autoplay` 按钮 + `P` 键；`startAuto / stopAuto / autoStep` | ✅ |
| 倒置按钮；对向导入自动倒置 | `#station-reverse` → `reverseList()`；`copyOppositeList()` 按编组倒序复制 | ✅ |
| 同站编组（倒置不改组内顺序） | `station.link`（与下一站同组）+ `splitGroups()` | ✅ |
| Android / iOS 适配 | `viewport-fit=cover`、`100dvh`、`hover:none` 常显操作按钮、680px 断点、输入框 16px 防聚焦缩放、safe-area | ✅ |

## 2f. 第七轮（2026-11-15 18:00）

| 需求 | 实现 | 状态 |
|---|---|---|
| 播放间隔可手动改 | `state.autoSec` + `#auto-range`（2–60 s），改完立即重排定时器 | ✅ |
| 多选 / 全选 + 批量删除、批量倒置 | `station.picked` + `#pick-all` 工具条；`deletePicked()` / `reversePicked()` | ✅ |
| 点「停止轮播」之后还在播（bug） | `stopAuto()` 改为无条件清定时器；`startAuto()` 先清干净；`autoStep` 自停后不再建定时器 | ✅ 已修 |
| 站点复制（插入在本站之后） | 行内「复制」按钮 → `list.splice(at + 1, 0, …)` | ✅ |
| 改名改用列表上方输入框，按钮变「修改」 | `editingId` + `paintEditButton()`；双击名字进入修改态，Esc 取消 | ✅ |

⚠ 站点行改成**两行布局**：第一行（勾选 / 序号 / 名字 / 删除），第二行（模式、方向、编组、复制、拖动把手）。
原因是一行里塞 9 个控件会把站名挤到 70px 左右。

## 2g. 第八轮（2026-11-15 18:50）

| 需求 | 实现 | 状态 |
|---|---|---|
| 全屏时自动转横屏 | `enterFs()` 请求原生全屏 + `screen.orientation.lock('landscape')`；`exitFs()` 解锁；`fullscreenchange` 同步 CSS 状态；`orientationchange` 重新 `fit()` | ✅ |

## 2h. 第九轮（2026-11-15 19:00）

| 需求 | 实现 | 状态 |
|---|---|---|
| 「上一动画」按钮 | `#prev-anim` + `previousAnimation()` + `B` 键；`playIndex = -1` 时回绕到最后一站 | ✅ |
| 手机全屏里的前后小按钮 | `#fs-prev` / `#fs-next`（`.fs-nav`），只在 `body.fs-mode` 且 ≤1080px 或触屏时显示 | ✅ |

## 2i. 第十轮（2026-11-16 12:45）

| 需求 | 实现 | 状态 |
|---|---|---|
| 滚动刚启动时句头从对应最左 / 最右侧开始 | 新增 `scrollPhase()`：向左滚把句头摆到**最右列**（`total - (panelCols()-1)`），向右滚摆在**最左列**（0）；`restart()` 的滚动分支用它设 `offsetX` | ✅ |

## 2j. 第十一轮（2026-12-13 22:50）

| 需求 | 实现 | 状态 |
|---|---|---|
| 全屏时滚动屏尽量占满屏幕 | `fit()` 全屏分支改为从 `.stage__field` 可视区**逐级扣掉** field / bezel / window 的内边距与边框（`boxChrome()`），剩余全给点阵；CSS 去掉 `.device` 的 `max-width: 1600px`、缩小各级 padding、全屏隐藏装饰板与脚注；`setSize()` 倍率上限 26 → 64 并加 8 M 像素预算 | ✅ |

## 3. 关键超参数（改这些地方）

`js/font16.js`
- `SS = 4` 超采样；`THRESHOLD = 0.30` 灰度阈值
- `recomputeMetrics()`：基线取 `fontBoundingBoxAscent`，夹在 `32..56`（设备像素）
- `setFineOffset(n)`：±6 点阵像素的基线微调（调试用，`tools/glyph-inspect.html` 有滑杆）

`js/led.js`
- `insetFor(S)`：圆点内缩 `S*0.13`（点亮与熄灭共用，必须一致）
- 熄灭点：中性灰 `#8fa2a8` @ alpha 0.24
- `setSize` 有 `ready` 守卫，尺寸没变不重建画布

`js/app.js`
- `state.speed = 500`（px/s，真实屏幕像素，已除以 `screen.scale`）；滑杆上限在 `index.html` 里，现为 **900**
- `state.jumpHold = 2000`（完整周期 = `jumpRise` 280 升起 + 停留；**没有落下动画**，
  停留结束直接消失、再从下方升起）
- `state.color = '#ffe11a'`（默认黄色）
- `state.dirLocked`：用户手动点过方向后置 true，`rebuild()` 不再按 RTL 自动改方向；
  输入框改动会把它复位，让「阿拉伯文自动左→右滚」重新生效
- `state.autoSec = 10`：自动播放间隔（秒），滑杆 `#auto-range` 范围 2–60
- `station.dir = 'left' | 'right'`：每站独立的滚动方向，播放时写入 `state.dir`
- `anim.gap = panelCols()`（**必须是整屏宽**：循环里的空白小于屏宽时，屏幕会同时看到上一句的尾巴和下一句的头）
- `panelCols() = chars * 17`
- `state.shiftX = 0` —— **跳跃模式横向微调（点）**。运行时按 `[` / `]` 每次挪 1 点；
  按 `D` 开关对齐标尺（青色竖线 = 文字左右留白边界，黄色 = 画布中线），
  footer 显示 `L=左留白 R=右留白 W=文字宽 P=屏宽`。
  用来判断「偏了几格」到底是 `startX` 算错（L≠R）还是字模墨迹不在字框里（L=R 但肉眼偏）。

## 4. 两轮静态审查已修的 bug（别改回去）

1. `measureText` 单位错（`/SS` 缺失）→ 半角字符被当成 16 列，ASCII 宽度翻倍
2. `strip()` 同样的单位错 + 240 列裁剪
3. 阿拉伯文被 canvas bidi 二次反转 → 改为**逐字按累计步进绘制**
4. 中性字符（空格/标点）归属错误 → 归前一段
5. 模式高亮/滑杆跟 `effMode()` 而非 `state.mode`
6. 首屏不吃字体 → `load()` 先发起，`.then` 里 `setFamily → refresh → rebuild`
7. 熄灭点与点亮错位 → 统一 `insetFor`
8. `.led-glass` 的 `mix-blend-mode: screen` 让暗角失效 → 改 `normal`
9. 标尺假刻度 → 由 `panelCols()` 实时生成
10. 删除站点未修正 `playIndex`
11. **跳跃模式按「字框宽」居中 → 整行固定偏 1 个点**。`layout()` 现在额外返回
    `inkLeft` / `inkWidth`（去掉左右空列后的真实墨迹范围），`centeredStart()` 用墨迹居中。
    **不要改回用 `width` 居中** —— 纯中文时 `136 − W` 恒为偶数、取整误差为 0，
    那一格偏差只可能来自字模墨迹不在字框正中（半角字符最明显）。
    （2026-11-15 16:04 用户实测确认是 1 个点，不是 2 个点）
12. **阿拉伯连写只覆盖了阿拉伯语字母 → 维吾尔文断链**。`JOIN` 表已扩到整个
    U+0620–U+06FF，并补齐 Presentation Forms-A（FB50–FBFF）的表现形；
    `jointType()` 对表外字母默认按双连处理（只有数字/标点才断开）。
    **没有表现形的字母（ە ۆ ۈ）也必须维持 `prevJoins`**，别改回 `prevJoins = false`，
    否则后面的字母会误判成词首形、整串散开。
13. **跳跃模式原先有落下动画 → 改为只有进入动画**：`anim.phase` 不再有 `fall`，
    `holdMs = jumpHold - jumpRise`，停留结束直接把 `offsetY` 设回 16 重新升起。
14. **ى U+0649 / ە U+06D5 的连写形在 Unicode 里根本不存在** —— 0649 只编码了孤立形 FEEF
    和词尾形 FEF0（阿拉伯语里它只出现在词尾），词首/词中形没有码位；06D5 一个形都没有。
    **换码位是修不好的**（试过三轮）。现在两条一起用：
    · `shapeArabic()` 返回 `joinToNext`，`layout()` 对要连的一对**不插字间距**（共用基线笔画）；
    · 缺位字形走 `DERIVED` + 合成函数，两种合成方式：
      **`strip`（借形去点）**：借指定字母的同位形，栅格化后保留**最大连通分量**，孤点消失；
      **`stroke`（叠加连接笔画）**：本字形 + 从 و 词尾形取的「词尾形减孤立形」差值。
      当前映射（2026-11-15 17:10 用户指定）：
      ى U+0649 四种形按 ي U+064A 重绘（FEF1/FEF2/FEF3/FEF4）；
      ە U+06D5 按 ة U+0629 重绘（FE93 孤立 / FE94 词尾）；
      ۇ U+06C7 / ۈ U+06C8 / ۆ U+06C6 只补**词尾形**（R 连，叠连接笔画）。
    ⚠ 两个坑，都踩过：
      1) 连通分量必须用 **8 邻域**。Unifont 笔画只有 1 点宽，斜向台阶在 4 邻域下算断开，
         一个字会被切成几段、只留最大一块 → 屏幕上一片碎渣（2026-11-15 17:11 事故）。
         另外留了保底：最大块 < 总墨迹 35% 时原样返回，宁可不删点。
      2) `DERIVED` 判断必须在 `!FORMS[c]` **之前** —— ە/ۇ/ۈ/ۆ 都没有 FORMS 条目，
         放后面会被「基础字形」分支截胡，等于白配。
15. **滚动周期里的空白必须 ≥ 一个屏宽**（`anim.gap = panelCols()`）。小于屏宽时，
    屏幕窗口会同时框住「上一句的尾巴」和「下一句的头」，观感就是文字粘在一起。
16. **字数统计按「汉字当量」**：`countChars()` 对半角（ASCII / 希腊 / 西里尔 / 阿拉伯）
    每个记 0.5，显示时 `Math.ceil`。别改回「一个码位算一个字」。
17. **站点单击播放延迟 200ms**：为了和双击改名区分，单击不是立即触发。
    改这个延迟时注意别把它去掉，否则双击会先触发两次播放。
18. **编组是「与下一站同组」的布尔量**（`station.link`），不是组 id。倒置和「导入对向」
    都走 `splitGroups()`，以**连续块**为单位反转，组内顺序必须保持。
    ⚠ 别把 `reverseList()` 改成整表 `reverse()`。
19. **自动播放在一侧播完时切到另一侧**（`autoStep()`）；只有单侧有站点才原地循环；
    两侧都空必须 `stopAuto()`，否则定时器会空转。
20. **移动端两条硬约束**：`@media (hover: none)` 下所有靠 hover 显形的按钮必须常显；
    输入框字号必须 ≥16px，否则 iOS 聚焦时会把整页放大。
21. **停止自动播放必须无条件 `clearInterval`**。以前 `stopAuto()` 先判 `autoOn` 再清定时器，
    标志一旦被别处复位就清不掉 —— 表现就是「点了停止还在播」。
    另外 `startAuto()` 里 `autoStep()` 可能把自己停掉（两侧都空），**这时不能再建定时器**。
22. **改名走列表上方的输入框**（`editingId` + `paintEditButton()`），不是行内输入框。
    提交或取消后必须把 `editingId` 复位，否则下一次「添加」会变成覆盖已有站点。
23. **批量倒置只反转选中站占的位置**（`slots`），未选中的站原地不动；组块仍按 `splitGroups()` 处理。
24. **`.app` 的 `height` 是响应式的命门**。≤1080 时是纵向堆叠、`height: auto`，
    配合 `.rail__body { overflow: visible }` 才正常。
    ⚠ 2026-11-15 18:40 踩过一次：把 `@supports (height: 100dvh) { .app { height: 100dvh } }`
    放在 ≤1080 媒体查询**之后**且不限定宽度，直接把手机布局覆盖成整屏高，
    两栏被压扁、内容互相叠在一起（截图里「屏幕控制」和「内容与站点」完全交错）。
    现在这条已限定 `@media (min-width: 1081px)`，**不要去掉这个限定**。
25. **全屏 = CSS 覆盖层 + 原生全屏（尽力而为）**。`screen.orientation.lock()` 只在**真全屏**
    下有效，所以 `enterFs()` 必须先 `requestFullscreen()` 再锁方向；
    iOS Safari 两者都不支持，此时自动退回纯 CSS 覆盖层。
    ⚠ 别去掉 `requestFullscreen` —— 否则方向锁会静默失效，看起来像「没做这个功能」。
26. **滚动的起始相位由 `scrollPhase()` 决定**，两个方向互为镜像：
    向左滚把句头（周期 0）摆到**第 P-1 列**（`total - (panelCols()-1)`）；
    向右滚把句尾（周期 W-1）摆到**第 0 列**（`w - 1`）。
    ⚠ 右向别返回 0 —— 那样一上来句头就贴在最左列，看着像「已经在那儿了」而不是进入。
    2026-11-16 13:00 正是按用户反馈从 0 改成 `w - 1` 的。
    另外 `#dir-seg` 切换方向后会调 `restart()`，从新的进入端重来，而不是就地反向。
27. **全屏铺满要四处同时成立**，少一处就打不满：
    · CSS 的 `body.fs-mode .device { max-width: none }`（原来卡在 1600px，这是主因）；
    · 各级 padding 全屏缩小（field 10 / bezel 8 / window 8）；
    · 全屏隐藏 `.device__plate` 与 `.device__foot`；
    · `fit()` 全屏分支用 `boxChrome()` **逐级扣除**，不要再写死 `- 44` / `- 260`。
    `setSize()` 倍率上限已从 26 提到 64，并有 8 M 像素预算兜住显存 —— 别只调上限不调预算。
    ⚠ **不要退回「画人造连接横线」** —— 2026-11-15 17:00 用户实测那个做法「很违和」，
    已把 `JOIN_TOP/JOIN_BOTTOM` 与滑杆一起删掉。

## 5. 待验证清单（新会话从这里开始）

```powershell
cd "D:\Hech\公交地铁\LED模拟器\Self"
node tools/check.mjs          # 资源 / JS 语法 / 字体文件 / 脚本顺序
node tools/serve.mjs          # http://127.0.0.1:4173/  （file:// 下字体可能被 CORS 拦）
```

执行器修好之前，可以先双击跑这一页（不需要 node、不需要 server）：

- `tools/arabic-test.html` —— 阿拉伯文连写 / 方向 / 分段的 **16 项断言**，全绿才说明 shaper 逻辑对。
  它只加载 `js/text.js`（走 `LEDText._internals`），不碰字体与 canvas，所以 `file://` 下也能跑。

必须人工确认的点：

- [ ] **跳跃模式是否居中**：按 `D` 看 footer 的 `L=` 与 `R=`（已改成按**墨迹**统计）以及
      `ink=` / `box=` 两个宽度。`L == R` 就算居中对；若仍差 1 点，说明墨迹本身不对称，
      用 `[` / `]` 微调后把 `shift=` 的定值写进 `state.shiftX` 初值，再把调试键撤掉。
      （2026-11-15 16:04 已按墨迹居中重写，待用户复测）
- [ ] **维吾尔文是否还有红框**：开 `tools/shape-test.html`，看第 3 节字形覆盖表和第 1 节点阵预览。
      有红框 = Unifont 缺那个码位的字形（多半是 Presentation Forms-A `U+FBxx`），
      此时正确做法是让 shaper 回落到基础字母，不要再换码位猜。
- [ ] 维吾尔文（如 `مەن كىتاپخانىغا بارىمەن`）是否整串连写、字母按位置变形，不是孤立字母
- [ ] 站点行内 ← / → 是否只影响该站；拖拽换序后「下一动画」是否按新顺序走
- [ ] 跳跃模式停留结束后是否**直接消失再升起**（不应有落下过程）
- [ ] 导出线路 → 刷新页面 → 导入线路，上行/下行站点、模式、方向是否完整回来
- [ ] 双击站点名能否原地改名（Enter 保存 / Esc 取消）；改名时若该站正在播放，屏上文字要立刻跟着变
- [ ] 滚动模式下，「上一句完全出屏」到「下一句进入」之间应有一段**全黑**，不能同时看到两句
- [ ] 字数统计用汉字当量：`1234` 显示 2、`火车站` 显示 3、`AB火车站` 显示 4
- [ ] 自动播放：开启后应立刻播第一条，之后每 10 秒换一条；**上行最后一条播完要自动切下行**
- [ ] 编组后按「倒置」，组内两站顺序是否保持；「导入对向」是否按倒序复制且编组关系也复制过去
- [ ] 手机 / 平板（或浏览器开设备模拟）：删除按钮是否常显（不用 hover）、输入框聚焦是否不放大页面
- [ ] **手机上两栏必须上下排列、互不重叠**（窄到 360px 也要验一次；这是第 24 条那个回归的验收点）
- [ ] 全屏后是否自动转横屏（Android Chrome 可验；iOS 不支持锁方向，需手动转）
- [ ] 用浏览器原生全屏键 / 手势退出后，页面是否也正确回到非全屏布局
- [ ] 「上一动画」在还没播过（刚打开页面）时，应回绕到**最后一站**，不是第一站
- [ ] 滚动模式刚启动时：向左滚要从**最右侧**进句头；向右滚要从**最左侧**进句尾（句子最右边先出现）
- [ ] 全屏后点阵是否铺满：8 字屏在 1920 宽屏上应接近满宽（左右只剩一圈细外壳），且不溢出被裁
- [ ] 手机全屏里左下 / 右下两个圆形按钮是否出现、能否翻页；桌面全屏下应**不出现**（用 N / B 键）
- [ ] **停止轮播后是否真的不再换条**（第七轮修的 bug，必须复测）
- [ ] 播放间隔滑杆调到 2s，自动播放是否每 2 秒换一条
- [ ] 全选 → 删除所选；只勾中间几站 → 倒置所选，**未选中的站位置应原地不动**
- [ ] 行内「复制」是否插在**本站之后**（不是末尾）
- [ ] 双击站名 → 上方输入框出现名字、按钮变「修改」；Esc 是否恢复成「添加」
- [ ] 字模是否**像素级还原**（基线是否正好；若整体偏 1 格，用 `glyph-inspect.html` 的「基线」滑杆定位后改常量）
- [ ] 半角字符是否 8 列宽（若变 16 列，说明 `/SS` 又丢了）
- [ ] 阿拉伯文 `العربية 123` 是否**从右往左**、且连写正常（不是一个个孤立字母）
- [ ] 跳跃动画：文字从屏下方升起、停留，停留结束**直接消失**再升起，周期 ≈ 设定值（无落下段）
- [ ] 屏宽 24 字时是否不溢出边框
- [ ] 日间/夜间切换后对比度、LED 屏始终黑底
- [ ] 三套字形切换后字模确实变了（大陆/台湾/日本字形差异）

## 6. DSH 命令执行器故障与修复（重要背景）

**症状 v1（2025-11-15）**：所有命令报
`subprocess-local: Windows Job runner exited with exit code 0 before proving its managed range empty`

**症状 v2（2025-11-16，本轮实测）**：同一个病，但宿主不再报错，而是**伪装成成功**：

| 探测 | 结果 |
|---|---|
| `echo ok` | 无输出，`[exit code: 0]` |
| `exit 3` | 无输出，`[exit code: 0]` ← 决定性证据 |
| `definitely-not-a-command-9f3a` | 无输出，`[exit code: 0]`（正常应 127） |
| `Out-File` 到绝对路径 | 文件不存在 |
| `node tools/serve.mjs`（后台） | 立刻 `completed, exit code 0`（服务器不该退） |
| **切到「完全权限」后重跑** | 仍是 `SUBPROCESS_RUNNER_FAILED` ← 说明**不是沙箱授权问题** |
| `grep` / `glob` / `workflow` | 分别 `ripgrep provider failure` / `worker exited (0)` —— 凡是起子进程的全挂，纯 fs 的 read/write 全正常 |

**根因**：`runnerEnvironment()` 只 `delete environment.SYSTEMD_LOG_TARGET`，然后从零拼 env 对象，
**从不设置 `ELECTRON_RUN_AS_NODE`** → `spawn(process.execPath, [runner.js])` 拉起的是
`DeepSeek Harness.exe` 的 GUI 第二实例 → 抢不到单实例锁 → `application.quit()` → exit 0。

**为什么补丁一直没顶住（三轮迭代史）**：

| 版本 | 做法 | 死因 |
|---|---|---|
| v1 | `entries.find(...)` 取第一个 `runner-launch-*.js`，替换 1 处 | 只补了一份，别处仍在用旧代码 |
| v2 | 扫全部 packed 条目，替换全部 `SYSTEMD_LOG_TARGET: "null",`（27 字节，带逗号） | DSH **升级后 asar 被整体替换**，补丁全丢；且新版写法变了 |
| v3 | 双引号 / 单引号两种模式 | 仍是写死字面量，空格数一变就漏 |
| **v4** | **不匹配字面量**：扫到 `SYSTEMD_LOG_TARGET` 后按实际字节解析冒号、空格、引号与 `'null'`，再补空格凑成等长 | （待验证） |

2026-11-15 14:46 那次升级后的实测分布（键名命中 5 处，实际写法 3 种）：

```
1860454:  delete environment.SYSTEMD_LOG_TARGET;              ← 无副作用，留着
1860460:  SYSTEMD_LOG_TARGET: "null"                          ← runner 环境构造，双引号**无尾逗号**
1865196:  delete environment.SYSTEMD_LOG_TARGET               ← 单引号风格文件
1865201:  return childEnv({ LC_ALL: 'C', SYSTEMD_LOG_TARGET: 'null' })
1866863:  SYSTEMD_LOG_TARGET: 'null',                         ← 单引号带逗号
```

升级后 `echo ok` 的新症状：exit 0、**无 stdout**，stderr 冒出一组 Chromium 日志
（`Unable to move the cache / Gpu Cache Creation failed`）—— 这正是"又把 GUI 当命令进程拉起来了"的指纹。

**修复**（在 DSH 之外的 PowerShell 里跑；先**完全退出** DSH，否则 asar 被占用写不进去）：

> ⚠ 2026-11-15 15:00 曾下结论「打补丁这条路无效，不要再改 asar」（§6b）。
> **15:07 该结论已被推翻**：那次核对的 asar 在 `D:\Code\Dsh`，而 DSH 现在装在 `D:\Software\Dsh`，
> 旧目录已整个不存在。补丁从未打到真正在运行的那份上。**先看 §6c。**

```powershell
cd "D:\Hech\公交地铁\LED模拟器\Self"
node tools/fix-runner.mjs            # 体检 + 备份 + 全部替换 + 逐字节校验（幂等）
```

## 6b. 2026-11-15 15:00 的最终复核（补丁无效，别再折腾）

用 `tools/runner-probe.ps1` / `runner-probe2.ps1` 在 DSH 外实测：

| 检查 | 结果 | 说明 |
|---|---|---|
| DSH 版本 | 0.2.2-rc.3（exe 246 MB，asar 209 MB） | |
| `ELECTRON_RUN_AS_NODE=1 exe -e "console.log(...)"` | **打印 NODE-OK** | run-as-node **机制本身是好的** |
| 同一条命令**不带**该变量 | exit 0 + `Unable to move the cache / Gpu Cache creation failed` | **这就是 DSH 每次的症状** |
| 补丁是否在 asar | `ELECTRON_RUN_AS_NODE` 22 处、`SYSTEMD_LOG_TARGET` 只剩 2 行 `delete` | **补丁确实写进去了** |
| 源码 | `runnerEnvironment()` 第 1380 行已是 `ELECTRON_RUN_AS_NODE: "1"`，`launchWindowsJob` 也确实把它传给 `spawn` | 代码层面无遗漏 |

**结论**：机制通、补丁在、代码对，但 DSH 派生的子进程仍然走"GUI 第二实例"那条路（exit 0 + 同一条 Chromium 缓存报错）。
说明有东西在 `spawn` 之后拿掉了这个变量，或实际执行的不是这份打包代码。**继续盲改 asar 收益比极低。**

**现在可行的做法**：

1. 命令行相关的事**在 DSH 外的终端里做**（`check.mjs` / `serve.mjs`），DSH 里只做纯文件操作与对话；
2. `node` 用 DSH 自带的：`D:\Code\Dsh\resources\runtime\primary-runtime\dependencies\node\bin\node.exe`；
3. 想还原成干净安装再报 bug：`node tools/fix-runner.mjs --restore`，然后装**新版本**（不要同版本）；
4. `tools/runner-probe.ps1` 与 `runner-probe2.ps1` 保留，换版本后可重跑对比。

没有独立 node 时，用 DSH 自带的 Electron 当 Node（DSH 文档里的官方式子，能读 asar）：

```powershell
cd "D:\Hech\公交地铁\LED模拟器\Self"
$env:ELECTRON_RUN_AS_NODE='1'
& "D:\Code\Dsh\DeepSeek Harness.exe" tools/fix-runner.mjs
```

替换永远是**等长原地替换**（asar 头部与所有偏移不变）：

```
SYSTEMD_LOG_TARGET: "null"   →   ELECTRON_RUN_AS_NODE:  "1"
SYSTEMD_LOG_TARGET: 'null'   →   ELECTRON_RUN_AS_NODE:  '1'
```

**验收**：重启 DSH → 执行 `echo ok`，**有 stdout 才算真的好了**（"没输出也算成功"坑过两轮）。
**回滚**：`node tools/fix-runner.mjs --restore`
**注意**：DSH 每次升级都会覆盖 `app.asar`，升级后必须重跑一次。

辅助工具：
- `tools/asar-probe.mjs` —— 在 asar 里搜关键词并导出命中文件
- `tools/asar-grep.mjs` —— 任意关键词检索
- ⚠ 本会话发现 `read` 工具读不了 app.asar（`Cannot mix BigInt and other types`），
  只能用 `grep` 按行号定位，`ops_read_files` 会报 `OUTPUT_LIMIT`。修复脚本本身用 Node 的 `Buffer` 分片读，不受影响。

## 6c. 2026-11-15 15:07 新会话复核：补丁一直打在**已经不存在的目录**上

| 检查 | 结果 |
|---|---|
| `D:\Code\Dsh`（§6 / §6b 和 fix-runner.mjs 全程使用的路径） | **不存在**（`read` → not found） |
| `D:\Software\Dsh` | 存在，是当前安装 |
| 运行时自报的 checkout | `D:\Software\Dsh\resources\app.asar\dsh\` |
| 该安装 `dsh-subprocess-local/lib/runner-launch-CKTiL8M8.js` **第 1380 行** | `SYSTEMD_LOG_TARGET: "null",` ← **未打补丁** |
| 往 `app.asar` 里写文件 | `ENOTDIR` —— asar 是只读封包，**只能等长字节替换** |

**结论**：§6b 那句「机制通、补丁在、代码对，但就是不好使」**不成立** —— 它核对的是旧目录里的 asar。
当前机器上跑的这份是**原封未改**的 0.2.2-rc.3，所以故障照旧。
「补 `ELECTRON_RUN_AS_NODE` 到底有没有用」这个假设，**至今没在正在运行的安装上真正试过**。

**根因链（本次已逐行核对到源码）**：
`spawnRunnerInvocation()` 返回 `[process.execPath, <runner 入口>]`；`process.execPath` 是
`DeepSeek Harness.exe`，而 `runnerEnvironment()` 拼出来的 env 里**只有** `SYSTEMD_LOG_TARGET`
（一个只在 Linux systemd 下有意义的变量），没有 `ELECTRON_RUN_AS_NODE` →
子进程按 GUI 启动 → 抢不到单实例锁 → 立刻 quit → exit 0。
这次的报错 `SUBPROCESS_RUNNER_FAILED` 是**明着失败**，比 §6 里「伪装成 exit 0」的版本好排查，
但都是同一个根因。

**已做的改动**：`tools/fix-runner.mjs` 升到 **v5**，不再写死路径，按
`--asar=` → `DSH_ASAR` → exe 同级 `resources/app.asar` → `D:\Software\Dsh` → `D:\Code\Dsh`
顺序探测，并打印最终选中的 asar（打错安装 = 白改，这一条就是为了防它）。

**2026-11-15 15:18 实测（这是本节最重要的结论）**：v5 已把补丁打进 `D:\Software\Dsh` 的 asar，
重启后逐行确认第 1380 行是 `ELECTRON_RUN_AS_NODE:  "1"`（等长替换，两空格），**然后**：

| 探测 | 结果 |
|---|---|
| `echo ok` | 无 stdout，`exit code 0`，stderr 仍是 `Unable to move the cache / Gpu Cache Creation failed` |
| `pwd > .probe-bash.txt` | 文件不存在（无副作用） |
| `Set-Content .probe-pwsh.txt` | 文件不存在（无副作用） |

→ **补丁确实生效在代码里，但阻止不了 GUI 第二实例。** 结论：这台机器的 Electron 很可能
**关掉了 `RunAsNode` fuse**（该 fuse 关闭后 `ELECTRON_RUN_AS_NODE` 一律被忽略）。
§6b 当年「`ELECTRON_RUN_AS_NODE=1 exe -e` 打印 NODE-OK」测的是 `D:\Code\Dsh` 的 exe，
那是**另一个安装**，不能代表现在这份。

**复现/证伪只需一条命令**（DSH 外）：
```powershell
$env:ELECTRON_RUN_AS_NODE='1'; & "D:\Software\Dsh\DeepSeek Harness.exe" -e "console.log('NODE-OK')"; $env:ELECTRON_RUN_AS_NODE=$null
```
打印 `NODE-OK` = fuse 正常，问题在别处；弹出窗口 / 无输出 = fuse 被关，**这条路彻底死**。

**注意副作用**：打了补丁之后故障从「明着报 SUBPROCESS_RUNNER_FAILED」退化成
「静默 exit 0 + 无副作用」——更难察觉，但工具会**假装成功**。若要回到好排查的状态：
`node tools/fix-runner.mjs --restore`。

## 7. 遗留 / 待确认

1. **Ark-UI skill**：路径 `C:\Users\Hechrios\.opencode\skills\ark-ui-skill\SKILL.md`，已按其
   `endfield` family + `complex` 深度实现；若要更贴近，可再读 `references/recipes.md` 的 endfield 段。
2. **参考视频**：`D:\Document\Video\Captures\frontScreen @ 63 FPS 2026-11-15 12-39-44.mp4`
   始终没能解码。用户给过一张截图（725×240 之外的那张 1105×174），特征：中性灰熄灭点阵、
   圆角方点、黄绿色亮字。若再给截图，可比对点径/间距/外框比例。
3. **`#C1D8AC` 的用途**：目前当作**界面主题色**（信号色），LED 文字默认仍是红色。
   若用户本意是让 LED 默认就用这个绿色，改 `state.color` 默认值 + `index.html` 的 `value`。
4. **竖屏限制**：宽度 <430px 时 136 列屏只能 1 倍缩放，点阵观感丢失。若要支持，需改
   `fit()` 为横向滚动容器或动态缩小屏宽。
