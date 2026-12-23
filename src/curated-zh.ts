/**
 * Hand-written Simplified Chinese for the official catalog and a few of the most
 * installed community plugins. Curated entries win over every machine translation,
 * so the marketplace is useful in Chinese even with no network or translation API.
 *
 * Only plugins whose original name or description is not already Chinese need an entry.
 */
export type CuratedTranslation = { n: string; d: string }

export const CURATED_ZH: Record<string, CuratedTranslation> = {
  // ---- Orca official catalog (46) ----
  'stablyai.orca-midnight-theme': {
    n: 'Orca Midnight 暗色主题',
    d: '安静沉稳的暗色主题，专为长时间编码调校。'
  },
  'stablyai.orca-nord-theme': {
    n: 'Orca Nord 主题',
    d: '灵感来自北极色调的冷色低对比度应用主题。'
  },
  'stablyai.orca-oled-theme': {
    n: 'Orca OLED 纯黑主题',
    d: '为 OLED 屏幕打造的真黑暗色应用主题与终端主题。'
  },
  'stablyai.orca-minimal-icons': {
    n: 'Orca 极简图标',
    d: '紧凑、以单色为主的图标主题，覆盖常见源码文件、C++、汇编与编译后的二进制文件。'
  },
  'stablyai.orca-solarized-terminal': {
    n: 'Solarized 终端配色',
    d: '为 Orca 打包的 Solarized Dark 终端配色。'
  },
  'stablyai.orca-multipass-recipes': {
    n: 'Multipass 虚拟机配方',
    d: '经过审核的一次性 Multipass 工作区启动生命周期配置。'
  },
  'stablyai.orca-excalidraw': {
    n: 'Excalidraw 手绘图',
    d: '在 Orca 中绘制和编辑 Excalidraw 图表、Obsidian .excalidraw.md 笔记，以及 .excalidraw.svg 和 .excalidraw.png 图片。'
  },
  'stablyai.orca-spreadsheet': {
    n: '电子表格查看器',
    d: '在 Orca 编辑器中打开和编辑 Excel 与 OpenDocument 电子表格：单元格、公式、行与列，支持撤销；就地保存 .xlsx、.xlsm 和 .ods 并保留原有格式。'
  },
  'stablyai.orca-gleam': {
    n: 'Gleam 语言支持',
    d: '为 Gleam 文件提供语法高亮、注释切换与括号匹配。'
  },
  'stablyai.orca-prisma': {
    n: 'Prisma 语法高亮',
    d: '针对 .prisma 模式文件的 Prisma 语法高亮：块关键字、模型名、标量类型、属性和内置函数。'
  },
  'stablyai.orca-matlab': {
    n: 'MATLAB 语法高亮',
    d: '为 MATLAB .m 文件提供语法高亮、注释切换与括号匹配。'
  },
  'stablyai.orca-ocaml': {
    n: 'OCaml 语法高亮',
    d: '为 OCaml 实现文件、接口文件和 MLX 文件提供语法高亮。'
  },
  'stablyai.orca-julia': {
    n: 'Julia 语法高亮',
    d: '为 .jl 文件提供完整的 Julia 语法高亮：宏、字符串插值、类型和文档字符串。'
  },
  'stablyai.orca-haskell': {
    n: 'Haskell 语法高亮',
    d: '为 Haskell、Literate Haskell 和 Cabal 文件提供语法高亮。'
  },
  'stablyai.orca-erlang': {
    n: 'Erlang 语法高亮',
    d: '为 Erlang 源文件、头文件和 escript 脚本提供语法高亮、注释切换与括号匹配。'
  },
  'stablyai.orca-jsp': {
    n: 'JSP 语法高亮',
    d: 'JavaServer Pages 语法高亮：脚本片段、表达式、指令，以及 HTML 中的 JSTL 标签和 EL 表达式。'
  },
  'stablyai.orca-dusk-ember': {
    n: 'Dusk & Ember 主题',
    d: '紫罗兰色暗色主题与温暖亮色主题，附带配套终端配色。'
  },
  'stablyai.orca-github-light-theme': {
    n: 'Orca GitHub Light 主题',
    d: '灵感来自 GitHub 默认亮色调色板的清爽白色应用主题，附带配套终端配色。'
  },
  'stablyai.orca-solarized-light-theme': {
    n: 'Orca Solarized Light 主题',
    d: '基于 Ethan Schoonover 的 Solarized Light 调色板的暖米色应用主题，附带配套终端配色。'
  },
  'stablyai.orca-dracula-theme': {
    n: 'Orca Dracula 主题',
    d: '采用 Dracula 鲜明粉、紫、绿色调的暗色应用主题，附带配套终端配色。'
  },
  'stablyai.orca-gruvbox-theme': {
    n: 'Orca Gruvbox 主题',
    d: '复古暖色暗色与亮色应用主题，附带配套 Gruvbox 终端配色。'
  },
  'stablyai.orca-nix': {
    n: 'Nix 语法高亮',
    d: '为 Nix 文件提供语法高亮与编辑器配置。'
  },
  'stablyai.orca-godot': {
    n: 'Godot 语法高亮',
    d: '为 GDScript、Godot 资源文件和着色器提供语法高亮。'
  },
  'stablyai.orca-latex': {
    n: 'LaTeX 语法高亮',
    d: '为 LaTeX 文档和宏包提供语法高亮。'
  },
  'stablyai.orca-vhdl': {
    n: 'VHDL 语法高亮',
    d: '为 VHDL 设计与测试平台文件提供语法高亮。'
  },
  'stablyai.orca-vcl': {
    n: 'VCL 语法高亮',
    d: '为 Varnish 与 Fastly VCL 文件提供语法高亮。'
  },
  'stablyai.orca-qml': {
    n: 'QML 语法高亮',
    d: '为 Qt QML 文件和 qmldir 模块文件提供语法高亮。'
  },
  'stablyai.orca-taxi': {
    n: 'Taxi 工时表语法高亮',
    d: '为 Taxi 工时表（.tks）文件提供语法高亮。'
  },
  'stablyai.orca-http': {
    n: 'HTTP 请求文件',
    d: '为 .http 和 .rest 请求文件提供语法高亮，包括 JSON 请求体。'
  },
  'stablyai.orca-systemd': {
    n: 'systemd 单元文件',
    d: '为 systemd 单元文件和 Podman Quadlet 文件提供语法高亮。'
  },
  'stablyai.orca-docx': {
    n: 'Word 文档查看器',
    d: '在 Orca 中阅读 Word（.docx）文档：页面布局、查找、修订记录、批注、链接和缩放。'
  },
  'stablyai.orca-image-markup': {
    n: '图片标注',
    d: '在 Orca 中标注图片：画笔、荧光笔、箭头、矩形、椭圆、文字、编号步骤和马赛克打码。可将标注保存进图片（内部保留原图，仍可继续编辑），或导出副本。'
  },
  'stablyai.orca-runner': {
    n: 'Orca 跑酷',
    d: '在 Orca 侧栏中游玩的离线无尽跑酷小游戏，主角是一只黑白小虎鲸。'
  },
  'stablyai.orca-catppuccin-theme': {
    n: 'Orca Catppuccin 主题',
    d: '舒缓的柔和粉彩主题：暗色包含 Mocha、Macchiato 和 Frappé，亮色为 Latte，覆盖界面、代码与终端配色。'
  },
  'stablyai.orca-material-icons': {
    n: 'Orca Material 图标主题',
    d: '色彩丰富的 Material 文件图标，覆盖约 450 种文件类型和文件名，并提供亮色主题版本。'
  },
  'stablyai.orca-sqlite-browser': {
    n: 'SQLite 数据库浏览器',
    d: '在编辑器标签页中打开 SQLite 数据库：浏览所有表、视图、索引和触发器，可滚动或筛选数百万行数据。只读。'
  },
  'stablyai.orca-tokyo-night-theme': {
    n: 'Orca Tokyo Night 主题',
    d: '包含 Tokyo Night、Tokyo Night Storm 和 Tokyo Night Light 应用主题，附带配套代码与终端配色。'
  },
  'stablyai.orca-one-dark-pro-theme': {
    n: 'Orca One Dark Pro 主题',
    d: 'Atom 标志性的 One Dark 配色，提供 One Dark Pro、Darker 和 Flat 三种变体，附带配套代码与终端配色。'
  },
  'stablyai.orca-rose-pine-theme': {
    n: 'Orca Rosé Pine 主题',
    d: '自然松木、仿皮草与一丝 Soho 气息：暗色提供 Rosé Pine 和 Moon，亮色为 Dawn。'
  },
  'stablyai.orca-github-vscode-theme': {
    n: 'Orca GitHub 主题',
    d: 'GitHub 官方的 VS Code 主题：Light Default、Dark Default、Dark Dimmed 及高对比度版本。'
  },
  'stablyai.orca-ayu-theme': {
    n: 'Orca Ayu 主题',
    d: '简约、明亮而优雅：包含 Ayu Light、Mirage 和 Dark 应用主题，附带配套代码与终端配色。'
  },
  'stablyai.orca-night-owl-theme': {
    n: 'Orca Night Owl 主题',
    d: 'Sarah Drasner 的 Night Owl 主题，为深夜编码调校，并附带日间使用的 Light Owl 主题。'
  },
  'stablyai.orca-vscode-default-themes': {
    n: 'Orca VS Code 默认主题',
    d: 'VS Code 默认配色的非官方移植：Dark Modern、Light Modern、Dark+ 和 Light+。'
  },
  'stablyai.orca-odin': {
    n: 'Odin 语法高亮',
    d: '为 Odin（.odin）文件提供语法高亮、注释切换与括号匹配。'
  },
  'stablyai.orca-jinja': {
    n: 'Jinja 语法高亮',
    d: '为 Jinja 模板（.j2、.jinja、.jinja2）和 HTML Jinja 模板（.html.j2、.html.jinja、.html.jinja2）提供语法高亮。'
  },
  'stablyai.orca-arkts': {
    n: 'ArkTS 语法高亮',
    d: '为 ArkTS（.ets、.d.ets）文件提供语法高亮、注释切换与括号匹配。'
  },

  // ---- Most installed community plugins ----
  'mswdev.fleet-monitor': {
    n: '机群监控',
    d: 'Orca 系统监控：实时查看本机与所有已配对远程服务器的 CPU 使用率、各核心负载和内存占用（内存、交换分区、内存压力）。相当于把所有机器集中到一个侧栏面板里的活动监视器或任务管理器：性能监控、统计信息和系统资源一目了然。'
  },
  'aamonnaig4.activity-monitor': {
    n: '活动监视器',
    d: '在 Orca 侧栏中实时显示 CPU 各核心、内存、网络、磁盘、GPU 和进程，并带有一条健康状态条，在电脑卡死前发出预警。'
  },
  'brodesigns.skill-usage': {
    n: '技能使用统计',
    d: '按项目查看 Claude Code、Codex 和 Gemini 中哪些技能、MCP 服务器、智能体和插件真正被用到，以及闲置项占用了多少上下文 Token。支持英语、德语和西班牙语。仅本地运行，不上报数据。'
  },
  'cryptosecco.regia': {
    n: 'Regia 控制台',
    d: 'Orca 机器人控制室：谁在等你、队列、团队、汇报关系，以及工作如何流转到拉取请求。可选的状态文件可补充上下文用量。默认只读，除非你为点击的应答选定某个机器人，或确认向机器人发送层级规则。已配对的服务器默认关闭。'
  },
  'satangbudsai.git-control': {
    n: 'Git 控制台',
    d: '内置在 Orca 里的 AI Git 客户端：提交图、提交、带并排冲突解决器的合并、交互式变基、暂存（stash）与工作树；支持 GitHub、GitLab 和 Bitbucket Cloud 的合并请求（批准、后台合并、创建前 AI 审查）以及各分支的流水线（GitHub…'
  },
  'duegin.ensemble': {
    n: 'Ensemble 智能体团队',
    d: '组建智能体团队执行请求：由负责人接单、共享任务板、计划审批、消息与文件认领（团队模式）；把工作拆分给隔离的成员（委派模式）；或在成员间点对点流转任务直到汇报结果（集群模式）。每个角色各自运行…'
  },
  'dohaidang.living-ascii-themes': {
    n: 'ASCII 动态主题',
    d: '24 款动态 ASCII 壁纸，搭配协调的应用配色、终端调色板和文件图标。Orca 1.4.254+ 播放动态视频，旧版本显示静态图。要看到壁纸，请把「背景不透明度」调到 1 以下，并关闭「减少视觉效果」。'
  },
  '1am.agent-deck': {
    n: 'Orca Agent Deck',
    d: '一眼看出 Orca 中哪个智能体需要你。每个窗格对应一个 Stream Deck 按键，显示其状态，按下即可聚焦该窗格。'
  },
  '0xskars.todo-kanso': {
    n: 'Todo Kanso 待办看板',
    d: 'Orca 中的待办清单与看板：支持项目、标签、优先级、Markdown 笔记，还能把任务直接交给你的编程智能体。'
  },
  'faisalmuhammad.json-visualizer': {
    n: 'JSON 可视化',
    d: '在 Orca 中把 JSON、JSONC 和 YAML 作为交互式图形展示在可编辑源码旁边。'
  },
  'faisalmuhammad.monospace-icons': {
    n: '等宽图标',
    d: 'Orca 的等宽风格文件图标，覆盖编程语言、文档、图片、数据文件和配置文件。'
  },
  'thailoc-dev.pptx-viewer': {
    n: '演示文稿查看器',
    d: '在 Orca 中预览 PowerPoint 演示文稿（.pptx、.ppsx、.potx 及启用宏的格式），支持幻灯片缩略图、查找、演讲者备注、缩放和幻灯片导航。'
  },
  'jiangwanyutao.claude-theme': {
    n: 'Orca Claude 主题',
    d: '还原 Claude Code 美学的 Orca 主题：暖炭黑与象牙白画布、午夜与纯白变体、标志性陶土色点缀，包含完整聊天界面配色、终端主题和语义化文件夹图标。'
  },
  'ablause.bot-inbox': {
    n: 'Bot 收件箱',
    d: '把 Orca 机器人等你处理的所有事项集中在一个侧栏面板里，最需要你的排在前面。可以直接在面板中回答机器人的提问、把事项延后到明天或下周、查看它的拉取请求，并在状态栏显示待处理数量。'
  },
  '0xskars.agent-monitor-mimamori': {
    n: '智能体监控 Mimamori',
    d: 'Orca 智能体监控：显示每个会话的状态、内存、CPU、Token 和子智能体，带图表、告警，并可快速关闭过期的会话。'
  },
  'joneszeng.orchestra': {
    n: 'Orchestra 编排面板',
    d: '在本机或已保存的服务器上查看并掌控 Orca 编排运行：实时任务 DAG、工作节点与决策，每次写入发送前都会先预览。'
  },
  'thailoc-dev.dev-toolbox': {
    n: '开发者工具箱',
    d: 'Orca 侧栏中的 49 个离线开发者工具：JWT、证书、Docker run 转 Compose、JSON 对比、TOML、密钥脱敏、LLM Token 计数器、ANSI 日志清理、cron、正则表达式等。'
  }
}
