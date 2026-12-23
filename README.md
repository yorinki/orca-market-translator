# 插件市场翻译 · Orca Market Translator

> 在 Orca 侧栏里浏览自动翻译成简体中文的插件市场：官方与社区插件的名称、简介自动译为中文，支持中英文搜索、分类筛选、查看详情与一键安装。

[![GitHub release](https://img.shields.io/github/v/release/yorinki/orca-market-translator)](https://github.com/yorinki/orca-market-translator/releases)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

![插件市场翻译面板截图](docs/screenshot.png)

## 为什么是一个独立面板？

Orca 的插件无法改写内置「设置 → 插件」页面的界面，语言包（`languagePacks`）也只能翻译界面文案，不能覆盖目录里的插件名称与简介。因此本插件读取 **Orca 已经拉取的同一份插件市场目录**，在侧栏里用中文重新呈现，并复用本机 Orca 命令行完成安装与更新。

- 目录数据与内置市场一致：官方目录 46 个、社区目录 1400+ 个插件，无需重新配置任何目录源。
- 安装、更新走的仍是 Orca 自己的安装流程与权限确认，不会绕过信任提示。

## 功能

- **自动翻译**：打开面板后，当前页未翻译的插件名称与简介会自动译成简体中文；译文缓存在本机，同一段文字只翻译一次。
- **三种译文来源**：
  1. **内置译文**：官方目录全部 46 个插件，以及二十多个最常安装的社区插件，自带人工撰写的简体中文名称与简介，离线可用。
  2. **中文原文**：目录里已经是中文的名称/简介原样保留，不会再送去翻译。
  3. **机器翻译**：其余插件按设置调用翻译服务（默认是无需配置的免费机翻，可换成大模型）。
- **中英文搜索**：内置译文与已翻译内容可直接用中文搜索，未翻译的插件可用英文名称、ID 或英文简介搜索。
- **筛选与排序**：按官方 / 社区 / 已安装筛选，按「命令和面板、集成、主题、语言、翻译、图标、编辑器、远程/虚拟机、游戏」分类，按热门、名称、最近更新排序。
- **插件详情**：查看名称与简介原文对照、版本、安装量、目录来源、许可证、最低 Orca 版本、源码链接、包含内容（面板、命令、编辑器等）与申请的权限。
- **一键安装 / 更新**：通过本机 Orca 命令行安装或更新；需要运行代码的插件会先列出 Orca 的权限说明，点击「确认并安装」后才继续。
- **免费机翻开箱即用，大模型可选升级**：配置任意 OpenAI 兼容接口后，首次浏览会自动把旧的免费机翻升级为大模型译文，质量更自然、没有每日字符限制。

## 翻译设置

点击面板右上角的齿轮进入「翻译设置」：

| 服务 | 说明 |
| --- | --- |
| 免费机翻（MyMemory） | 默认。无需配置；会把插件名称与简介发送到 MyMemory 公共翻译接口。匿名额度约 5000 字符/天，质量一般。额度用完后面板会提示改用大模型或次日再试。 |
| DeepSeek | 默认接口 `https://api.deepseek.com/v1`，模型 `deepseek-chat`。 |
| 智谱 GLM | 默认接口 `https://open.bigmodel.cn/api/paas/v4`，模型 `glm-4-flash`。 |
| 通义千问（DashScope） | 默认接口 `https://dashscope.aliyuncs.com/compatible-mode/v1`，模型 `qwen-turbo`。 |
| 硅基流动 SiliconFlow | 默认接口 `https://api.siliconflow.cn/v1`，模型 `Qwen/Qwen2.5-7B-Instruct`。 |
| 本地 Ollama（离线） | 默认接口 `http://127.0.0.1:11434/v1`，模型 `qwen2.5:7b`，API Key 可留空。 |
| 自定义 OpenAI 兼容接口 | 自行填写 `/chat/completions` 接口地址、模型名与 API Key。 |

- 每个服务可以单独保存 API Key；密钥存放在 Orca 为本插件提供的加密密钥文件（`secrets:own`）里，不会写入日志，也不会回传给面板，面板只显示是否已保存。
- 「测试连接」会用一段示例插件简介验证接口是否可用，不会保存未确认的配置。
- 「清除翻译缓存」会删除全部机器译文（不影响内置译文与设置），之后浏览时重新翻译。

大模型翻译的提示词要求保留产品名、技术名词、命令与文件扩展名，并统一术语（agent → 智能体、panel → 面板、sidebar → 侧栏、worktree → 工作树、language pack → 语言包等），只翻译当前浏览页里缺失的字段，不重复翻译已缓存的内容。

## 安装

### 从 GitHub 安装

在 Orca 的 **设置 → 插件** 中搜索「插件市场翻译」，或直接安装：

```sh
orca plugin install yorinki/orca-market-translator
```

首次安装会列出插件申请的访问权限并给出 `--approve <fingerprint>` 命令，确认后即可在右侧栏打开「插件市场」。插件只申请两项能力：

- `storage:own`：保存翻译设置与译文缓存
- `secrets:own`：保存翻译服务的 API Key

### 从本地目录安装或开发加载

```sh
# 作为本地插件安装
orca plugin install ./market-translator

# 作为开发插件加载，改文件自动重载
orca plugin dev load ./market-translator
```

## 数据与隐私

worker 只读取本机 Orca 数据目录里已有的文件：

| 文件 | 用途 |
| --- | --- |
| `<Orca 用户数据目录>/plugins-data/marketplaces/snapshots/*.v2.json` | Orca 已拉取的插件市场目录快照（名称、简介、分类、版本、权限等） |
| `<Orca 用户数据目录>/plugins-data/plugin-install-stats.json` | 安装量，用于热门排序与展示 |
| `<Orca 用户数据目录>/plugins/plugins.lock.json` | 已安装插件与版本，用于标记「已安装」「可更新」 |

- 如果目录为空，请先在 Orca 的「设置 → 插件」页面打开一次市场，让 Orca 拉取目录，然后回到面板点击刷新。
- 网络请求只发生在翻译时：仅把**当前浏览页中尚未翻译**的插件名称与简介发送给你在设置里选择的翻译服务（内置译文和中文原文不会发送）。
- 安装/更新时会调用本机 Orca 命令行（`orca plugin install|update`），不经过其它网络服务。
- 译文缓存与设置保存在插件自己的存储中；密钥保存在插件的加密密钥文件中。

## 已知限制

- 内置的「设置 → 插件」页面本身仍是原文；本插件是在侧栏中提供翻译后的市场视图。Orca 目前没有让插件改写内置页面的扩展点，语言包也不能覆盖目录文本。
- 免费机翻有每日额度且为机器直译，质量不如大模型；长段简介在免费机翻下可能略显生硬。配置大模型后会自动升级已缓存的免费译文。
- 安装依赖本机可执行的 Orca 命令行；若找不到命令行，面板会提示改用「设置 → 插件」手动安装。
- 目录快照更新由 Orca 负责（在内置插件页刷新或 Orca 自动刷新）；面板里的「刷新」按钮只重新读取本机已有快照，并按需重新翻译当前页。

## 开发

```sh
# 校验 Manifest / 文件
orca plugin validate .

# 类型检查（需要 TypeScript；Orca 运行时不要求）
tsc -p .

# 运行单元测试（目录解析、翻译引擎、worker 请求、面板交互）
orca plugin test .

# 用固定数据渲染面板场景，检查树结构与属性
orca plugin check .

# 在 Orca 中加载开发目录，改文件自动重载
orca plugin dev load .
orca plugin dev watch .

# 单独截图当前面板
orca plugin shot local.market-translator --panel market --width 900 --out .orca/shots/shot.png
```

目录结构：

- `src/worker.ts`：worker 入口与请求处理器（`market.home` / `list` / `detail` / `translate` / `settings.*` / `install` / `cache.clear`）；返回 `createWorker(deps)` 便于测试注入。
- `src/catalog.ts`：定位 Orca 数据目录，读取市场快照、安装量与安装锁文件，按文件变化自动重载。
- `src/categories.ts`：与 Orca 内置市场一致的分类折叠规则与中文标签。
- `src/curated-zh.ts`：官方插件与热门社区插件的内置中文译文。
- `src/translator.ts` / `src/providers.ts`：翻译调度与缓存（按文本哈希缓存、免费译文可升级）、MyMemory 免费机翻、OpenAI 兼容大模型调用与提示词。
- `src/panel.tsx`：无构建步骤的组件面板（Orca 组件，`ui: "components"`）。
- `src/protocol.ts` / `src/types.ts`：面板与 worker 的请求契约和共享类型。
- `src/*.test.ts(x)`、`src/panel.check.ts`、`src/fixtures.ts`：测试与检查用固定数据。

## 更新日志

### 0.1.0（2026-12-23）

- 首个版本：中文插件市场侧栏面板、自动翻译（内置译文 / 免费机翻 / OpenAI 兼容大模型）、中英文搜索、分类与来源筛选、详情查看、安装与更新（含授权确认）、密钥与缓存管理。

## License

[MIT](LICENSE)
