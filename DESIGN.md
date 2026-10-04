# FormPilot Design Contract

FormPilot 的设计北极星是 **Chrome 自身的界面语言**：自动填充下拉、权限气泡、`chrome://settings`。
它是一个浏览器扩展的原生功能延伸，不是一个悬浮的第三方仪表盘。所有界面都应能被用户误认为
“Chrome 自己弹出来的”。

两套样式层共用同一份 token，各自定义、值必须一致：

- popup / dashboard：Tailwind v4，`lib/ui/page-tokens.css` 定义 `--fp-*`
  （`:root` + `@media (prefers-color-scheme: dark)`），同一文件里的 `@theme inline`
  把它们映射成 `bg-canvas` / `text-ink2` 这类工具类，并给出 `.fp-input`、`.fp-focus`、
  `.fp-caps` 三个共享控件类。
- 注入页面的 Shadow DOM UI：`lib/ui/inject-css.ts` 里的 `INJECT_CSS` 字符串，
  挂在 `.fp-scope` 上，深浅色同样靠 shadow tree 内的 `prefers-color-scheme`。
- 两份文件不能互相 import（一份是 Tailwind 的输入，一份要进 shadow root），
  所以同一个调色板写了两遍。`tests/lib/ui/token-parity.test.ts` 钉住：同名变量
  值必须相等、两侧的变量名单必须对得上；改名要先过这条测试。
- 两侧各有只在一边出现的角色（成对的别名）：页面用 `--fp-canvas` / `--fp-ink2` /
  `--fp-ink3`，注入层用 `--fp-surface` / `--fp-ink-2` / `--fp-ink-3`；
  `--fp-shadow` 只在注入层（页面有 Tailwind 阴影），`--fp-success-bg`、
  `--fp-warn-line`、`--fp-danger-line` 只在页面。
  `canvas` 与 `surface` 在浅色同为 `#ffffff`，深色故意不同：页面底是 Chrome
  设置页的 `#202124`，浮层底是浮在页面之上的 `#2d2d2d`。

## Color roles

| Token（页面 / 注入层） | Light | Dark | 用途 |
|---|---|---|---|
| `--fp-canvas` / `--fp-surface` | `#ffffff` | `#202124` / `#2d2d2d` | 页面底 / 浮层底 |
| `--fp-sunken` | `#f8f9fa` | `#292a2d` | 分组内凹背景、对话框面板 |
| `--fp-fill` | `#f1f3f4` | `#35363a` | 填充式输入框、次级按钮 |
| `--fp-fill-hover` | `#e8eaed` | `#3c4043` | hover/active 行高亮 |
| `--fp-line` | `#dadce0` | `#5f6368` | 边框、分隔线 |
| `--fp-ink` | `#202124` | `#e8eaed` | 主文本 |
| `--fp-ink2` / `--fp-ink-2` | `#5f6368` | `#9aa0a6` | 次文本、图标、占位符 |
| `--fp-ink3` / `--fp-ink-3` | `#70757a` | `#8e918f` | 提示、计数（≥12px 才可用） |
| `--fp-primary` | `#1a73e8` | `#8ab4f8` | 主按钮底色 / 链接 / 焦点环 |
| `--fp-primary-hover` | `#1967d2` | `#a8c7fa` | 主按钮 hover |
| `--fp-on-primary` | `#ffffff` | `#0b1420` | 主按钮文字 |
| `--fp-link` | `#1967d2` | `#8ab4f8` | 链接文字 |
| `--fp-tint` | `#e8f0fe` | `rgba(138,180,248,.16)` | 信息底、选中项 |
| `--fp-success`（+页面 `--fp-success-bg`） | `#188038`（`#e6f4ea`） | `#81c995`（`rgba(129,201,149,.14)`） | 成功 |
| `--fp-warning`（+ `--fp-warn-bg`） | `#b06000`（`#fef7e0`） | `#fdd663`（`rgba(253,214,99,.14)`） | 警告 |
| `--fp-danger`（+ `--fp-danger-bg`） | `#d93025`（`#fce8e6`） | `#f28b82`（`rgba(242,139,130,.14)`） | 危险/删除 |
| `--fp-shadow` | `0 1px 3px rgba(60,64,67,.30), 0 4px 8px 3px rgba(60,64,67,.15)` | `0 1px 3px rgba(0,0,0,.40), 0 4px 8px 3px rgba(0,0,0,.30)` | 浮层投影（注入层） |

### Fill-status vocabulary (product-owned, shared everywhere)

四个结果只有一个名字来源：`lib/ui/field-status.ts`。它的 `STATUS_HEX` 是给
canvas/内联样式用的字面值，两份 CSS 里的 `--fp-filled` / `--fp-uncertain` /
`--fp-empty` / `--fp-unrecognized` 必须与它逐字相等
（`tests/lib/ui/status-palette.test.ts` 钉住，并禁止 `entrypoints/content.ts`
里再出现任何 `#hex`）。

| 状态 | Light | Dark | 页面高亮 | 结果气泡 | popup |
|---|---|---|---|---|---|
| `filled` | `#188038` | `#81c995` | 绿环 | ✓ | 计数条绿段 |
| `uncertain` | `#b06000` | `#fdd663` | 琥珀环 | 待确认 | 琥珀段 |
| `empty` | `#1a73e8` | `#8ab4f8` | 蓝环 | 资料里没有 | 蓝段 |
| `unrecognized` | `#d93025` | `#f28b82` | 不上环 | 不列出 | — |

`unrecognized` 是「这本来就是页面上的别的输入」，不上色环、不进列表——它和
`empty` 抢注意力时，用户就找不到真正要补的字段。

## Typography

- Stack: `"Segoe UI Variable Text", "Segoe UI", system-ui, -apple-system, Roboto,
  "Microsoft YaHei UI", "PingFang SC", sans-serif` — 与 Chrome 界面同族。
- 注入浮层基准 13px；次级说明 12px；行高 1.4–1.5。数字一律 tabular-nums。
- 页面（popup/dashboard）走 Tailwind 的字号梯子，实测在用只有五档：
  `text-xs` 12px（标签、说明、列表行）、`text-sm` 14px（正文与输入 `.fp-input`）、
  `text-base` 16px（品牌名）、`text-lg` 18px（唯一一处：settings 的 H2）、
  `text-xl` 20px（`PageHeading` 的节标题）。再加 `.fp-caps` 11px 大写小标签
  （CJK 下自动取消 letter-spacing）。
- 不做展示级大字号：Chrome 的 UI 里没有 hero text。
- 界面可见文字一律走 i18n 键，18 语等键（`tests/lib/i18n/key-parity.test.ts`）；
  计数串按语言分档（`|||` 分隔，`t()` 按插进去的那个数选档）。

## Shape & elevation

- 浮层（工具条、菜单、气泡）：`border-radius: 8px`，1px `--fp-line` 边框（菜单类）
  或无边框（气泡类），阴影 `--fp-shadow`。
- 文本按钮：pill（`border-radius: 999px`），透明底 + `--fp-primary` 文字，hover 上 `--fp-tint`。
- 主按钮：pill，`--fp-primary` 底。
- 图标按钮：28×28 圆形命中区，hover `--fp-fill`。
- 填充式输入框：`.fp-input` = `--fp-fill` 底、8px 圆角、透明边框。
  focus 用 `outline: 2px solid var(--fp-primary)`（`outline-offset: 1px`），
  **不换 border**：把 1px 透明边框换成 2px 实边会让框里的文字在打字中途挪一像素。

## Components

- **FloatingToolbar** = Chrome 的浮动 pill（如媒体控制条）：`--fp-surface` 底、
  8px 圆角、阴影；主操作是 pill 主按钮，其余为图标按钮。可拖动，但外观不暗示“窗口”。
  按钮文案在 `填写` / `填写中…` 之间切换时用网格堆叠占位，宽度不跳。
- **SaveMenu / CloseMenu / CandidatePicker** = Chrome 自动填充下拉：行高 ~28–32px、
  hover 整行 `--fp-fill-hover`、主行 13px `--fp-ink` + 次行 12px `--fp-ink-2`、
  底部 `border-top` 后跟一条蓝色“管理…”链接行。Esc 关闭并把焦点还给触发按钮，
  ↑/↓ 在 `[role="menuitem"]` 之间走（`lib/ui/menu-keys.ts`）。
- **DraftBadge / ResultBubble / ToolbarToast** = Chrome 权限/保存气泡：标题 13px 加粗、
  正文 12px、右下角 pill 文本按钮组；危险操作只在确认态出现。
  DraftBadge 是「你回来时接着填」的状态公告（`role="status"`）。
- **失败行 / 失败吐司** = 说坏消息的那一行只有一个形状：`text-xs text-danger leading-snug`
  紧跟在触发它的动作下面，右侧带「重试」。成功回执用 `--fp-ink-2`，不抢危险色。
  带下一步的消息（重试、去清理、恢复草稿）**不配计时器**：读不完的人不是没读懂，
  是门关了；只有纯告知类的吐司按 `timeoutMs`（默认 4s）自隐。
- **Dialog**（`components/popup/Dialog.tsx`）= 所有确认/导入对话的唯一壳：
  `role="dialog"` + `aria-modal` + 标题关联 + Tab 圈在里面 + Esc 关闭并把焦点还回触发它。
- **popup / dashboard** = `chrome://settings`：左导航 + 白底分组卡片、填充式字段、
  每个面板都有自己的 `PageHeading`（H1/H2），分组标题用 `.fp-caps`。

## Destructive actions

- 删除/清空必须有明确的确认对话（说清删的是谁、后果可不可逆），
  删除以后要能反悔：数组卡片与自定义字段删除后留一条 Undo 行。
- 危险色 `--fp-danger` 只给真正丢数据的动作；「取消」「知道了」是文本按钮。
- 菜单/气泡里的危险项默认不出现，进确认态才出现（Chrome 自己的权限气泡就这么做）。

## Icons

单色 inline SVG（12/13/14/16/20px，`currentColor`，`--fp-ink-2` 一类中性色），
风格对齐 Material Symbols 的 Chrome 用法；统一出口是 `lib/ui/icons.tsx`。
界面文案里不出现 emoji 图标，也不出现 `+` `→` `←` 这类承担图标职责的字符：
字符箭头在 RTL 下不会镜像（`→` 不是 Bidi_Mirrored），加号会随译文换行错位。
方向性图标靠 `.fp-arrow`（`transform: scaleX(-1)`）翻转。`title`/`aria-label` 不受限。

## States

default / hover / **focus-visible（2px `--fp-primary` outline + offset，禁止裸 `outline:none`）** /
active / disabled（`--fp-ink` 38% 不透明度）/ loading（文字级进度，不遮布局）/
empty / error 都要有。菜单支持 Esc 关闭与上下键遍历。

## Do / Don't

- ✅ 深浅色跟随 `prefers-color-scheme`，与 Chrome 浏览器 UI 一致。
- ✅ 新颜色先问“Chrome 在哪里用过这个”，再落 token；落就两份文件一起落（有测试拦）。
- ❌ 不在组件里写死 hex —— 页面用 `--fp-*`/工具类，注入 UI 用 `.fp-scope` 上的同名变量。
- ❌ 不做深色“赛博”风格；深色只是 Chrome 的深色，不是品牌色。
- ❌ 不给浮层加渐变、发光、彩色阴影。
- ❌ 不用文字/字符代替组件（自绘浮层替掉标准 Tooltip 之类）；能用原生交互就用原生。
- ❌ 不让一个动作只剩一个入口、而那个入口自己会消失：能撤销的状态要在屏上留第二道门。
