<p align="center">
  <img src="public/icon/128.png" width="80" height="80" alt="FormPilot">
</p>

<h1 align="center">FormPilot</h1>

<p align="center">
  一键填写网页表单，常用资料保存在本机
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-green.svg" alt="License: MIT"></a>
  <a href="https://github.com/rockbenben/365opensource"><img src="https://img.shields.io/badge/365%20%E5%BC%80%E6%BA%90%E8%AE%A1%E5%88%92-%23008-1f6feb" alt="365 开源计划 #008"></a>
</p>

<p align="center">
  报名、登记、求职，常用的答案只需填一次。
</p>

<p align="center">
  <a href="https://chromewebstore.google.com/detail/formpilot/hhmmkjhbonceogplepkeildfepmcjaah"><b>Chrome 应用商店</b></a> &middot;
  <a href="#安装">安装</a> &middot;
  <a href="#能帮你什么">功能</a> &middot;
  <a href="#怎么用">使用</a> &middot;
  <a href="README.md">English</a>
</p>

---

## 你遇到的痛点

报名活动要留手机号，开票要填公司抬头，申请职位又要输入邮箱。换个网站，同样的问题还得再答一遍。

FormPilot 可以记住你填过的答案，也可以用你保存的资料填写新表单。

## 能帮你什么

**按需填写。** 保存姓名、联系方式和常用答案，再用「预览并填写」选择要填的字段。求职时还可以从 PDF 或 Word 简历中提取教育、工作和项目经历。

**跨站复用。** 比如在一份报名表上记住「餐饮要求」，下次遇到相同的问题就可以复用。选项的内部编码不同时，FormPilot 还可以按显示的文字匹配。

**多值字段 + ▾ 切换选择器。** 有个人手机也有工作手机？有个人邮箱也有校园邮箱？FormPilot 都记着。字段旁边会出现一个小 `▾`，点开随时切换。它还会记住你在哪里用的哪个（Workday 用工作邮箱，拉勾用个人邮箱），下次自动按习惯来。

**草稿保存与恢复。** 长表单填到一半被打断？`💾 → 保存草稿`。明天回来，一键恢复。按 URL 存，保留 30 天。

**能对付奇葩控件。** 中文招聘站特别爱用自定义的 radio 库（jqradio、iCheck、Select2、问卷星）。FormPilot 像真人一样点可见的那个按钮，而不是只把隐藏 input 填了。题组标题（「性别」「民族」）即使站点没把 `<label for>` 连好也能识别。

**敏感字段默认跳过。** 身份证、验证码、密码、银行卡默认不碰。要保存也可以，在设置里按站点开启。

## 安装

**[→ 从 Chrome 应用商店安装](https://chromewebstore.google.com/detail/formpilot/hhmmkjhbonceogplepkeildfepmcjaah)** —— 一键安装，自动更新。绝大多数人用这个就够了。

<details>
<summary>或从源码构建</summary>

**前置：** Node.js 20+，Yarn（Classic）

```bash
yarn install
yarn build
```

### 加载到 Chrome

1. 打开 `chrome://extensions`
2. 打开右上角的「开发者模式」
3. 点「加载已解压的扩展程序」，选 `.output/chrome-mv3` 目录
4. 把图标钉在工具栏

装好了。

</details>

## 怎么用

### 第一次

- **已经填过表单**：在该页打开扩展，点 **记住本页**。如果看到 **从当前页同步资料**，也可以将识别出的常用信息写入资料。
- **从空白开始**：点 **添加常用信息**，或用 **自定义字段** 保存发票抬头、座位偏好等答案。
- **已有简历**：选择或拖入 PDF、DOCX 或 DOC 文件。核对提取结果，按需修改、删除或补充，再点 **确认导入**。新资料会自动选中，原资料保留。详见[导入范围与限制](docs/resume-import.md)。

FormPilot 导出的 JSON 备份会直接恢复，不经过文档预览。

### 在网页上填写表单

1. 点扩展图标，选择 **预览并填写**。页面上有悬浮工具栏时，也可以点工具栏里的铅笔图标。
2. 核对建议值和网页已有的内容。已有值、需要核对的建议和网页复选框默认不勾选。可以修改建议，或在没匹配到答案的输入框中补充内容。编辑后会自动勾选该项。
3. 点 **填写** 将勾选项写入网页。取消会丢弃本次修改，确认也不会改写资料库。网页在预览期间发生变化时，按提示重新识别。

熟悉的表单也可以选 **直接填写** 或点工具栏的闪电按钮，跳过预览。这种方式可能覆盖已有值。

填完每个字段会染上颜色，一眼看出哪些可信：

🟢 从资料填的 · 🟡 不太确定，建议核对 · 🔴 识别不出来，你自己填 · 🟣 上次在这个 URL 填过，自动复原 · 🩷 在别的站填过同样的问题，跨站复用 · 🩵 从草稿恢复的

### 保存、记忆、恢复

悬浮工具栏上的 `💾` 按钮有三种模式：

- **📝 保存草稿** — 整页快照。30 天内回到同一 URL，点下徽章，全部复原。
- **↩️ 保存到资料** — 把你手动改过的值推回你的资料，以后任何地方都按新的填。
- **🧠 记住本页** — 学习你的答案。下次回到这个 URL 自动填；在任何**其它站**遇到同样的问题也自动填（比如「民族」出现在一个你从没用过的新站上）。

### 多值字段（手机 / 邮箱 / 或任何你答过不止一种答案的字段）

当一个字段有多个可选答案（个人手机 + 工作手机），旁边会出现 `▾`。点开切换候选值。第一次在某个新域名切到另一个值时，会弹提示「在 workday.com 下记住用这个？」——选「记住」，以后在这个域名下就默认用这个。

所有候选值可以在 **Dashboard → 基本信息**（手机 / 邮箱）和 **Dashboard → 已保存页面 → 表单记录**（其它所有记住的答案）里管理——新增、改名、删除、设为默认。

### 多语言

界面支持 18 种语言 —— English、简体中文、繁體中文、日本語、한국어、Bahasa Indonesia、Español、Português (Brasil)、Italiano、Français、Deutsch、Polski、Русский、Türkçe、Tiếng Việt、العربية、हिन्दी、ไทย —— 与商店上架语言保持一致。在**设置 → 语言**里切换。下拉框里每种语言都用自己的文字书写，所以即使你读不懂当前界面语言也能找到自己的那一项；选阿拉伯语会把界面切成 RTL。

这里有**两套互不相干的 locale**，服务的是不同界面：

| 位置                       | 负责什么                                   | 机制                              |
| -------------------------- | ------------------------------------------ | --------------------------------- |
| `lib/i18n/*.ts`            | 弹窗、仪表盘、工具条里的所有文案           | `t()` 查表，运行时在设置里选      |
| `public/_locales/<code>/`  | 扩展名称、描述、快捷键说明                 | Chrome 的 `__MSG_*__` manifest 本地化 |

两套都是 18 种语言齐全。第二套决定的是你**还没打开弹窗**时 `chrome://extensions` 显示什么 —— 也就是用户安装后第一眼看到的、唯一用他自己语言写的界面。而且 Chrome **不会按 key 逐条回退**：某个 locale 目录存在但缺了 manifest 引用的占位符，整个扩展直接加载失败。`tests/lib/i18n/manifest-locales.test.ts` 把两套集合钉在一起，并复查 Chrome 的 132 字符描述上限（英文已经 131 字符，想再加一句话必须先删一句）。

## 开发

```bash
yarn dev              # HMR 开发模式，扩展自动热加载
yarn test             # 跑单元测试（Vitest）
yarn test:watch
yarn build            # 正式构建到 .output/chrome-mv3
yarn zip              # 打包 .output/formpilot-<version>-chrome.zip
yarn build:elsewhere  # 在系统临时目录构建 + 打包，再复制回 .output/
yarn verify           # 依次跑 typecheck、test、build
```

`build` 和 `zip` 结束后都会跑一遍 `scripts/check-build.mjs`：产物里只要缺了
`manifest.json` 指向的文件，命令就直接失败。这一步是必要的——`wxt build`
哪怕一个 bundle 都没写出来也照样返回 0，唯一的提示只是一行 `WARN`。

为什么会出现这种情况值得知道，因为绕开它只要一条命令。`wxt build` 收尾时会调
`removeEmptyDirs()`，而这个辅助函数判断「目录还有人用」的办法是调 `rmdir`、把
`ENOTEMPTY` 当成「别动它」。如果某个卷把「删除目录」实现成递归删除，那个异常就
永远不会抛出来，构建于是把自己的产物删光。如果你的机器正是这样，用
`yarn build:elsewhere`：它构建到 `os.tmpdir()`，跑闸门，再把结果复制进 `.output/`
—— 删除发生在**构建过程中**，之后把文件写进去是安全的，闸门会在副本上再跑一遍
以证明这一点。

## 工作原理

**四阶段填充级联。** 每个字段按顺序试这几层，哪层先填上就用哪个：

| 阶段                    | 知道什么                                         | 作用范围           |
| ----------------------- | ------------------------------------------------ | ------------------ |
| **1. 平台适配器**       | 针对已知站点的硬编码规则（Moka、Workday 等）     | 每个平台           |
| **2. Heuristic + 资料** | 根据 label / name / placeholder 匹配，到你的资料 | 你的资料数据       |
| **3. 页面记忆**         | 这个 URL 的精确快照                              | 仅此 URL           |
| **4. 跨站表单记录**     | 按问题签名跨站匹配                               | 任何有同样问题的站 |

**数据全在你本机。** 全部存在 `chrome.storage.local`——不上云、不发网络请求、不离开浏览器。扩展只申请 `storage` 和 `activeTab` 两个权限，没有任何 host 权限，所以安装时不会要求"读取你在所有网站上的数据"。

**Shadow DOM 隔离。** 所有在页面里挂的 UI（工具栏、草稿徽章、▾ 选择器）都在 shadow root 里——宿主页的 CSS 影响不到它，它的样式也污染不到宿主页。

**SPA 感知。** `MutationObserver` + URL 轮询抓多页表单。页面切子路由时自动重新扫描。

完整的架构和存储布局见下面 [架构](#架构) 章节。要为新平台加适配器见 [添加平台适配器](#添加平台适配器)。

## 架构

```text
┌─ Popup ─────────────────────────────────────────────────┐
│  活动资料、填充按钮、打开 Dashboard                      │
└──────────────┬──────────────────────────────────────────┘
               │ chrome.tabs.sendMessage
┌─ 内容脚本（每个页面一份） ──────────────────────────────┐
│                                                         │
│  悬浮工具栏：[⚡ 填充] [3/8] [💾 保存]                  │
│                          └─ 草稿 / 保存到资料            │
│                             记住本页                     │
│                                                         │
│  草稿徽章（右上角，有草稿时出现）                        │
│  [恢复] [恢复 + 填] [忽略] [删除]                        │
│                                                         │
│  候选选择器（多值字段旁边的 ▾）                          │
│  挑候选 · pin · 删除 · 打开 Dashboard                    │
│                                                         │
│  级联引擎：适配器 → Heuristic+资料 → 页面记忆            │
│            → 跨站表单记录                                │
│                                                         │
│  用颜色标记每个字段的来源                                │
│  对 jqradio / iCheck / 问卷星 做 widget-proxy 点击       │
│  SPA 切换时自动重新填充                                  │
└──────────────┬──────────────────────────────────────────┘
               │ chrome.runtime.sendMessage
┌─ 后台 Service Worker ───────────────────────────────────┐
│  资料 / 设置 CRUD · 草稿 · 页面记忆                      │
│  跨站表单记录（候选 + pin + 域名偏好）                   │
│  Profile 候选（basic.phone / email 多值）                │
│  写回（把页面值保存回你的资料）                          │
└──────────────┬──────────────────────────────────────────┘
               │ chrome.storage.local
┌─ 存储 ──────────────────────────────────────────────────┐
│  formpilot:resumes            你的资料们                 │
│  formpilot:activeResumeId     当前活动资料               │
│  formpilot:settings           工具栏位置、允许的域名     │
│  formpilot:drafts             按 URL 的草稿（30 天）     │
│  formpilot:pageMemory         按 URL 记住的填充          │
│  formpilot:formEntries        跨站候选列表               │
│  formpilot:fieldDomainPrefs   按 signature 的域名偏好    │
│  formpilot:profileDomainPrefs 每份简历的 Profile 域名偏好│
└─────────────────────────────────────────────────────────┘
```

## 添加平台适配器

如果一个站用的是标准控件库（ATS 平台通常是），你可以给它写快速硬编码规则。在 `lib/engine/adapters/my-platform.ts` 新建文件：

```typescript
import type { PlatformAdapter, FieldMapping, InputType } from "./types";
import { fillElement } from "@/lib/engine/heuristic/fillers";

export const myPlatformAdapter: PlatformAdapter = {
  id: "my-platform",
  matchUrl: /my-platform\.com/i,
  version: "1.0.0",

  scan(doc: Document): FieldMapping[] {
    // 查 form group，取 label，映射到资料路径
  },

  async fill(element: Element, value: string, fieldType: InputType): Promise<boolean> {
    return fillElement(element, value, fieldType);
  },
};
```

注册到 `lib/engine/adapters/registry.ts` 即可，不需要维护域名白名单——工具栏会在简历字段探测识别出申请表单的页面上自动出现，用户也可以在设置里按站点强制开启或关闭。

## 关于 365 开源计划

[365 开源计划](https://github.com/rockbenben/365opensource) 的第 **#008** 个项目——一个人 + AI，一年 300+ 个开源项目。[提交你的需求 →](https://365.aishort.top/) · [Discord](https://discord.gg/PZTQfJ4GjX) · [Telegram](https://t.me/aishort_top)
