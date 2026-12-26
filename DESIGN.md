# FormPilot Design Contract

FormPilot 采用 **Editorial Stationery / Crisp Cobalt（精工文档风）** 视觉语言，呼应扩展图标的蓝白文档识别度：
- 页面工作台（Popup / Dashboard）以柔灰冷调画布（`--fp-sunken`）衬托纯白分组卡片（`--fp-canvas`），主动作使用高对比钴蓝（`--fp-primary`）。
- 注入页面的 Shadow DOM 浮层保留清晰边缘、分层微影与浏览器原生的克制尺度，不侵占宿主表单页面视觉重心。

两套样式层共用同一份 token，各自定义、值必须一致：

- popup / dashboard：Tailwind v4，`lib/ui/page-tokens.css` 定义 `--fp-*`（`:root` + `@media (prefers-color-scheme: dark)`），同一文件里的 `@theme inline` 把它们映射成 `bg-canvas` / `text-ink2` 等工具类，并给出 `.fp-input`、`.fp-card`、`.fp-focus`、`.fp-caps` 四个共享类。
- 注入页面的 Shadow DOM UI：`lib/ui/inject-css.ts` 里的 `INJECT_CSS` 字符串，挂在 `.fp-scope` 上，深浅色同样靠 shadow tree 内的 `prefers-color-scheme`。
- 两份文件不能互相 import，所以同一个调色板写了两遍。`tests/lib/ui/token-parity.test.ts` 钉住：同名变量值必须相等、两侧的变量名单必须对得上。
- 两侧各有只在一边出现的角色（成对的别名）：页面用 `--fp-canvas` / `--fp-ink2` / `--fp-ink3`，注入层用 `--fp-surface` / `--fp-ink-2` / `--fp-ink-3`；`--fp-shadow` 只在注入层，`--fp-success-bg`、`--fp-warn-line`、`--fp-danger-line` 只在页面。`canvas` 与 `surface` 在浅色同为 `#ffffff`，深色故意不同：页面卡片底为 `#181b22`，浮层底为 `#222630`。

## Color roles

| Token（页面 / 注入层） | Light | Dark | 用途 |
|---|---|---|---|
| `--fp-canvas` / `--fp-surface` | `#ffffff` | `#181b22` / `#222630` | 卡片底 / 浮层底 |
| `--fp-sunken` | `#f6f7f9` | `#111318` | 工作台画布、输入框默认底 |
| `--fp-fill` | `#eef1f5` | `#252a35` | 次级按钮、分段控件槽 |
| `--fp-fill-hover` | `#e4e8ef` | `#2e3442` | hover/active 行高亮 |
| `--fp-line` | `#e2e6ed` | `#333a49` | 卡片边框、分隔线 |
| `--fp-ink` | `#111827` | `#f1f5f9` | 主文本 |
| `--fp-ink2` / `--fp-ink-2` | `#4b5563` | `#9ca3af` | 次文本、图标、副标题 |
| `--fp-ink3` / `--fp-ink-3` | `#6b7280` | `#8b93a1` | 提示、占位符、计数 |
| `--fp-primary` | `#2563eb` | `#60a5fa` | 主按钮底色 / 焦点环 |
| `--fp-primary-hover` | `#1d4ed8` | `#93c5fd` | 主按钮 hover |
| `--fp-on-primary` | `#ffffff` | `#0b1220` | 主按钮文字 |
| `--fp-link` | `#1d4ed8` | `#60a5fa` | 链接、选中态强调字 |
| `--fp-tint` | `#eff6ff` | `rgba(96, 165, 250, .15)` | 信息底、导航选中底、新手引导 |
| `--fp-success`（+页面 `--fp-success-bg`） | `#15803d`（`#ecfdf3`） | `#4ade80`（`rgba(74, 222, 128, .13)`） | 成功 / 已填 |
| `--fp-warning`（+ `--fp-warn-bg`） | `#b45309`（`#fffbeb`） | `#fbbf24`（`rgba(251, 191, 36, .14)`） | 警告 / 待确认 |
| `--fp-danger`（+ `--fp-danger-bg`） | `#dc2626`（`#fef2f2`） | `#f87171`（`rgba(248, 113, 113, .14)`） | 危险 / 删除 |
| `--fp-shadow` | `0 0 0 1px rgba(15,23,42,.08), 0 4px 14px rgba(15,23,42,.12), 0 1px 3px rgba(15,23,42,.06)` | `0 0 0 1px rgba(255,255,255,.10), 0 6px 20px rgba(0,0,0,.45), 0 2px 6px rgba(0,0,0,.30)` | 浮层投影（注入层） |

### Fill-status vocabulary (product-owned, shared everywhere)

四个结果只有一个名字来源：`lib/ui/field-status.ts`。它的 `STATUS_HEX` 是给 canvas/内联样式用的字面值，两份 CSS 里的 `--fp-filled` / `--fp-uncertain` / `--fp-empty` / `--fp-unrecognized` 必须与它逐字相等（`tests/lib/ui/status-palette.test.ts` 钉住，并禁止 `entrypoints/content.ts` 里再出现任何 `#hex`）。

| 状态 | Light | Dark | 页面高亮 | 结果气泡 | popup |
|---|---|---|---|---|---|
| `filled` | `#15803d` | `#4ade80` | 绿环 | ✓ | 计数条绿段 |
| `uncertain` | `#b45309` | `#fbbf24` | 琥珀环 | 待确认 | 琥珀段 |
| `empty` | `#2563eb` | `#60a5fa` | 蓝环 | 资料里没有 | 蓝段 |
| `unrecognized` | `#dc2626` | `#f87171` | 不上环 | 不列出 | — |

## Typography

- Stack: `"Segoe UI Variable Text", "Segoe UI", system-ui, -apple-system, Roboto, "Microsoft YaHei UI", "PingFang SC", sans-serif`。
- 注入浮层基准 13px；次级说明 11–12px；行高 1.4–1.5。数字一律 `tabular-nums`。
- 页面（popup / dashboard）走 Tailwind 字号梯子：`text-xs` 12px、`text-sm` 14px、`text-base` 16px、`text-lg` 18px、`text-2xl` 24px（`PageHeading`）。分组小标题使用 `.fp-caps`（CJK 下取消 letter-spacing）或清晰卡片标题（`text-sm font-semibold text-ink`）。
- 界面可见文字一律走 i18n 键，18 语等键（`tests/lib/i18n/key-parity.test.ts`）。

## Shape & elevation

- **页面卡片（`.fp-card`）**：`--fp-canvas` 底、1px `--fp-line` 边框、`12px` 圆角、极轻轮廓阴影。
- **浮层工具条（`.fp-toolbar`）**：全圆角胶囊（`999px`），左端带极简拖拽手柄图标，阴影 `--fp-shadow`。
- **菜单与气泡（`.fp-menu` / `.fp-bubble` / `.fp-toast` / `.fp-picker-panel`）**：`12px` 圆角、阴影 `--fp-shadow`。
- **输入框（`.fp-input`）**：`--fp-sunken` 底、1px `--fp-line` 边框、`8px` 圆角；focus 使用 `outline: 2px solid var(--fp-primary)`（`outline-offset: 1px`），不改变 border 宽度避免文字跳动。

## Components

- **Popup**：以「预览并填写」为主动作，保留「直接填写」。预览显示网页字段、答案来源和已有值，列表单独滚动，底部保留取消和确认操作。点击来源可改配，选择后再显示复用范围。已保存的匹配提供「忘记匹配」操作，失效来源留空提示。首次使用时，已填写的表单优先提供「记住本页」，有可识别的资料时提供同步。空白页展示「添加常用信息」和「自定义字段」。同一入口支持选择或拖入 PDF、Word 和 JSON 备份。
- **Dashboard**：常用信息和自定义字段优先展示，教育、工作等可选区块按需展开。宽屏使用侧边目录，窄屏使用下拉目录。资料编辑自动保存，文档预览独立于自动保存，确认后才创建并选中新资料。预览可展开原文，底部始终保留取消和确认按钮。JSON 备份沿用直接恢复流程。
- **匹配规则**按当前资料展示，网页字段和填写来源并排显示，范围可筛选。全选只包含当前筛选结果，批量删除前列出所选规则。停用规则跳过填写并保留来源诊断。重复和冲突提示基于当前资料全部启用规则，点击可对照关联项。合并和批量修复先展示修改前后的差异，用户可以按组或逐项勾选。合并保留每个表单的匹配范围。最近一次合并或修复可直接撤销。单份备份携带关联规则，全量备份还会包含未关联资料的规则和跨站答案。
- **变更历史**按资料隔离，未关联规则单独记录。宽屏左侧按时间倒序选择版本，右侧并排比较，窄屏改用下拉选择和纵向对照。日期、操作和关键词可组合筛选，按变更前后内容搜索。任选起点与目标版本进行对比，可交换方向。部分恢复始终重新比较当前规则和目标版本，默认不勾选，合并和拆分按组处理，提交前只展示选中项的实际影响。撤销单次操作时保留后续无关修改，涉及同一规则时阻止单独撤销。恢复整个版本前对照当前规则，确认后追加版本。版本可添加备注、标签、收藏及永久保留标记。按筛选结果批量管理时列出涉及的网站、表单字段及来源。清理预览保持行位置稳定，跳过当前版和永久保留版本，只写入历史存储。普通历史最多保留 50 次变更和起始版本，永久保留的版本单独归档。归档快照不与缺失的前一版计算差异。只要资料有标记版本，导出会包含该资料全部已保留历史。
- **Unified Floating Capsule / ResultBubble / CandidatePicker**：废除独立右上角 `DraftBadge` 与 3 项 `SaveMenu`；页面仅留 1 枚状态自适应胶囊（常态为「一键填写 + 预览 + ✕」，有草稿时自动切换为「恢复草稿 + ··· + ✕」，用户输入改动时自动静默保存草稿并浮现单一「记住改动」）；全满无异常时不自动弹出遮挡气泡，仅在存在待核对/待补项时弹出可点击定位清单；点击 `✕` 立即收起并原位展示 3.5 秒「撤销 / 本站不再显示」轻提示。

## Destructive actions

- 删除/清空必须有明确的确认对话（`Dialog`）或内联二次确认（`CandidateListField` / `CandidatePicker` / `DraftBadge`）；数组卡片与已保存页面删除后保留 Undo 撤销条。
- 危险色 `--fp-danger` 只给真正丢数据的动作；取消/知道了是文本按钮。

## Icons & RTL

- 单色 inline SVG（`lib/ui/icons.tsx`），不使用 emoji 图标或承担图标职责的字符箭头（`→`/`←`）。
- 所有布局样式使用逻辑属性（`ms-*`、`me-*`、`ps-*`、`pe-*`、`text-start`、`border-s`、`border-e`、`insetInlineStart`），支持 18 语含阿拉伯语 RTL 自动镜像。
