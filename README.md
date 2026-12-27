<p align="center"><img src="assets/icon.svg" width="96" alt="Apply-Pilot icon"></p>

# Apply-Pilot

[![ci](https://github.com/YingQiu0871/Apply-Pilot/actions/workflows/ci.yml/badge.svg)](https://github.com/YingQiu0871/Apply-Pilot/actions/workflows/ci.yml)

Apply-Pilot is a local app for people applying to many jobs, internships or PhD positions. It finds postings, tells you which ones fit, keeps every application in one table and reminds you when to follow up. You decide what to apply for, and you send everything yourself.

Apply-Pilot 是一个本地应用，适合同时申请很多工作、实习或博士岗位的人。它帮你找岗位、判断是否合适、把所有申请记在一张表里，并提醒你什么时候该跟进。投什么由你决定，所有内容由你自己发送。

[Install · 安装](#install--安装) · [Quick start · 快速开始](#quick-start--快速开始) · [AI](#ai-agents--ai-助手) · [Automation · 自动运行](#automation--自动运行) · [Privacy · 隐私](PRIVACY.md) · [Changelog · 更新记录](CHANGELOG.md)

## What it does · 功能

| | | |
|---|---|---|
| **Find** | Career sites on 12 systems, job boards, academic feeds, search engines, LinkedIn through your own login. Duplicates and reposts are removed. | **找岗位**：12 种企业招聘系统、招聘网站、学术来源、搜索引擎，以及用你自己的登录状态扫描领英；自动去重 |
| **Judge** | Scores by your own criteria. For PhD positions: topic, funding, eligibility, dates and supervisor. | **判断**：按你的标准打分；博士岗位看课题、资助、申请资格、时间和导师 |
| **Write** | Drafts letters and follow-ups from your confirmed experience, and flags stock phrases and claims you have ruled out. | **写信**：根据你确认过的经历起草求职信和跟进邮件，标出套话和你禁止写的说法 |
| **Track** | One Markdown table, imported from Excel, CSV, JSON, SQLite or Markdown. Replies in your mailbox are matched to applications. | **记录**：一张 Markdown 表，可从 Excel、CSV、JSON、SQLite 或 Markdown 导入；邮箱里的回信会对应到申请 |
| **Repeat** | Runs every day at a set time and emails you a report. The search can run on GitHub or your own server. | **每天运行**：定时运行，把日报发到你的邮箱；搜索可以放在 GitHub 或自己的服务器上 |

**With or without an AI.** Scanning, tracking, follow-up dates and the daily report never need one. With "Rules first", simple cases are handled by fixed rules and the rest goes to the AI you choose: Claude Code, Codex, opencode, DeepSeek, the Claude API, or any OpenAI-compatible service, including local models. "No AI" works by rules only: no scores and no cover letters.

**可以不用 AI。** 扫描、记录、跟进日期和日报都不需要 AI。选「规则优先」时，简单的情况按固定规则处理，其余交给你选的 AI：Claude Code、Codex、opencode、DeepSeek、Claude API，或任何兼容 OpenAI 接口的服务，包括本机模型。选「不用 AI」时只按规则处理，不评分，也不起草求职信。

> **For AI agents / 给 AI agent：** follow [INSTALL_FOR_AI.md](INSTALL_FOR_AI.md) to install and set it up, and [AGENTS.md](AGENTS.md) for the rules. 安装步骤见 [INSTALL_FOR_AI.md](INSTALL_FOR_AI.md)，行为规则见 [AGENTS.md](AGENTS.md)。

## Install · 安装

### Desktop app · 桌面应用

Apply-Pilot is an app with its own window on Windows, macOS and Linux. It needs no separate Node.js. Download it from the [Releases](https://github.com/YingQiu0871/Apply-Pilot/releases) page:

- **Windows:** `Apply-Pilot-VERSION-x64-zh-CN.msi` (中文界面) or `...-en-US.msi`. It needs no administrator rights, and it adds Start-menu and desktop icons and the `apply-pilot` command.
- **macOS:** `Apply-Pilot-VERSION-arm64.dmg` for Apple silicon, `...-x64.dmg` for Intel. The app is not notarized yet: the first time, right-click it and choose Open, or allow it in System Settings → Privacy & Security.
- **Linux:** `Apply-Pilot-VERSION-x86_64.AppImage` (`chmod +x`, then run it) or `.deb`.

On first launch, choose a data folder: a new one or an existing one. Uninstalling keeps it.

Apply-Pilot 是有独立窗口的应用，支持 Windows、macOS 和 Linux，不需要另装 Node.js。请从 [Releases](https://github.com/YingQiu0871/Apply-Pilot/releases) 页面下载：

- **Windows：** `Apply-Pilot-版本号-x64-zh-CN.msi`（中文界面）或 `en-US` 版。不需要管理员权限，安装后会添加开始菜单和桌面图标以及 `apply-pilot` 命令。
- **macOS：** Apple 芯片用 `Apply-Pilot-版本号-arm64.dmg`，Intel 用 `x64.dmg`。应用还没有经过公证：第一次请右键点击并选择“打开”，或在“系统设置 → 隐私与安全性”中允许。
- **Linux：** `Apply-Pilot-版本号-x86_64.AppImage`（先 `chmod +x`，再运行）或 `.deb`。

第一次打开时选择数据目录，可以新建，也可以用已有的。卸载时会保留它。

#### First-time setup · 首次设置

A guide opens on first launch. Every step except the data folder can be skipped and changed later (Settings → Open the setup guide).

第一次打开会进入引导。除数据目录外，每一步都可以跳过，以后再改（设置 → 打开新手引导）。

| Step / 步骤 | What you do | 要做什么 |
|---|---|---|
| 1 | Check the installation and choose where your data is kept | 检查安装，选择数据存放位置 |
| 2 | Choose what you look for: jobs and internships, or PhD positions | 选择侧重点：求职 / 实习，或博士岗位 |
| 3 | Start with an empty tracker, or import your own table (Excel, CSV, JSON, SQLite, Markdown) and say which column is which | 从空表开始，或导入自己的表格并指定各列含义 |
| 4 | Choose how much to use an AI, then choose one and test the connection | 选择使用 AI 的程度，再选择 AI 并测试连接 |
| 5 | Choose your CV file (PDF, Word, text) and check what was read from it | 选择简历文件，核对读出的经历 |
| 6 | Fill in personal details for application forms | 填写个人信息，用于预填申请表 |
| 7 | Enter preferences and exclusions | 填写偏好和排除条件 |
| 8 | Turn on job sources | 开启岗位来源 |
| 9 | Start the first search | 开始第一次搜索 |

The app includes Electron, JSZip and ExcelJS. LinkedIn scanning needs Playwright and is only available in the source install below. 应用内置 Electron、JSZip 和 ExcelJS；领英扫描需要 Playwright，只能用下面的源码安装方式。

### From source (Windows, macOS, Linux) · 源码安装

```bash
git clone https://github.com/YingQiu0871/Apply-Pilot.git
cd Apply-Pilot
npm install
npm link                          # puts `apply-pilot` on your PATH / 之后可以直接用 apply-pilot 命令
npm start                         # opens the panel and the setup guide / 打开面板和新手引导
npm install playwright    # optional: LinkedIn scan / 可选：领英扫描
```

Node 20 or later on Windows, macOS or Linux. Recent npm versions refuse `npm i github:...` by default, so clone the repository.

需要 Node 20 或以上，Windows、macOS、Linux 均可。新版 npm 默认禁止 `npm i github:...`，所以请用 clone 安装。

## Quick start · 快速开始

```bash
export APPLY_PILOT_HOME=~/job-search            # your data folder, keep it private / 你的数据目录，不要公开
apply-pilot init --example pharma-m2-europe     # or / 或：apply-pilot init
# edit ~/job-search/profile.json: facts, rubric, filters, search queries
# 编辑 profile.json：真实经历、评分维度、过滤条件、搜索关键词
apply-pilot ui --open                           # dashboard + control panel / 看板和控制面板 http://localhost:4321
apply-pilot shortcut                            # optional desktop icon / 可选：桌面双击图标
```

On Windows PowerShell, set the folder with `$env:APPLY_PILOT_HOME = "$HOME\job-search"`.

Windows PowerShell 中用 `$env:APPLY_PILOT_HOME = "$HOME\job-search"` 设置数据目录。

### Data folder · 数据目录

Apply-Pilot looks for your data folder in this order:

1. the `APPLY_PILOT_HOME` environment variable;
2. the folder you chose in the panel (Settings → Data folder) or with `apply-pilot home PATH`, saved in a small settings file: `%APPDATA%\Apply-Pilot\settings.json` on Windows, `~/Library/Application Support/Apply-Pilot/settings.json` on macOS, `~/.config/apply-pilot/settings.json` on Linux;
3. `./apply-data` in the current directory.

If the folder holds no data yet, the panel opens a first-run screen to create one or point to an existing one.

数据目录按以下顺序查找：

1. 环境变量 `APPLY_PILOT_HOME`；
2. 在面板（设置 → 数据目录）或用 `apply-pilot home 路径` 选定的目录，保存在一个小的设置文件里：Windows 是 `%APPDATA%\Apply-Pilot\settings.json`，macOS 是 `~/Library/Application Support/Apply-Pilot/settings.json`，Linux 是 `~/.config/apply-pilot/settings.json`；
3. 当前目录下的 `./apply-data`。

如果目录里还没有数据，面板会显示首次设置界面，让你新建或选择已有目录。

```bash
apply-pilot home                                 # show the folder and where it came from / 查看当前数据目录及来源
apply-pilot home ~/job-search --init             # save it as the default, create it if empty / 设为默认，空目录则新建
```

The panel has four pages. Today shows what waits for your decision, the totals, close deadlines and the last week, and starts the daily work. Applications holds the tracker and the follow-ups, Activity the history. Settings holds job sources, AI, your details, mailbox, automation, data and tools (scans, checks, Excel export). The only email it can send is the daily report to your own address; it does not write to employers or submit applications. It listens on 127.0.0.1 and accepts only requests that carry the token of the current run.

面板有四页。「今日工作」列出等你确认的内容、统计数字、临近的截止日期和最近一周的动态，每天的工作也从这里开始。「申请」是申请表和待跟进的申请，「动态」是历史记录。「设置」包括岗位来源、AI、个人资料、邮箱、自动运行、数据和工具（扫描、检查、导出 Excel）。它唯一会发的邮件是发到你自己地址的日报，不会给招聘方发邮件，也不会提交申请。它只监听本机，并且只接受带有本次运行令牌的请求。

### Track and score · 记录与打分

```bash
apply-pilot add --company "Example Lab" --role "M2 internship, lipid nanoparticles" --url https://...
apply-pilot status 1 Applied --note "2026-10-29: submitted with CV + letter"
apply-pilot followups                            # due follow-ups / 该跟进的申请

apply-pilot eval prompt jd.txt > prompt.txt      # your agent answers with JSON / 交给 agent 返回 JSON
apply-pilot eval score answer.json --jd jd.txt
DEEPSEEK_API_KEY=... apply-pilot eval run jd.txt --provider deepseek --add   # or score through an API / 或直接调用模型 API
```

## Commands · 命令一览

| Command / 命令 | What it does | 作用 |
|---|---|---|
| `init`, `doctor` | create and check the data folder | 创建、检查数据目录 |
| `ui`, `shortcut` | live dashboard and control panel; desktop launcher (Windows `.lnk`, macOS `.command`, Linux `.desktop`) | 实时看板和控制面板；桌面双击图标 |
| `agent` | choose and test the AI, set a backup (`--backup`), list the models of an API (`--models`) | 选择并测试 AI，设置备用 AI，列出接口的模型 |
| `sources` | show job sources and test one | 查看岗位来源并测试 |
| `focus job\|phd` | choose jobs and internships, or PhD positions | 选择侧重点：求职 / 实习，或博士岗位 |
| `mail` | mailbox settings and a read-only connection test | 邮箱设置与只读连接测试 |
| `prefill NUM [--next]` | fill an application form from your answers, page by page, dropdowns included; you submit | 用你的答案预填申请表（含下拉框），可逐页填写，由你提交 |
| `today [URL...]`, `review` | scan, evaluate and draft in one run, or evaluate the postings you pass; decide what comes back | 一次完成扫描、评估和起草，或只评估你给出的链接；审核结果 |
| `daily`, `schedule HH:MM\|off` | the whole daily run; run it every day at a set time | 完整的每日流程；每天定时运行 |
| `report [show\|send]` | today's report, printed or emailed to your own address | 今天的日报，显示或发到你自己的邮箱 |
| `cloud init / run / from / pull` | search on GitHub or your own server, and fetch the results | 在 GitHub 或自己的服务器上搜索，再取回结果 |
| `mcp` | let an agent read your applications and hand in evaluations over MCP | 让 agent 通过 MCP 读取申请并提交评估 |
| `import PATH` | read an existing database from a file or folder; preview first, `--write` appends new rows only, `--map "company=Firma,role=Titel"` names your own columns | 从文件或文件夹读取已有数据；先预览，`--write` 只追加新行，`--map` 指定你自己的列名 |
| `add`, `status`, `note`, `list` | the tracker `data/applications.md`, with duplicate detection; the panel does the same from the Applications page | 申请表，自动查重；面板的「申请」页也能新增、改状态、加备注 |
| `followups` | rows due a follow-up, split by email and portal | 该跟进的申请，按邮件 / 招聘系统分组 |
| `eval prompt / score / run` | rubric scoring with hard filters, by your agent or a model API | 按评分表打分，含硬性过滤；agent 或模型 API 均可 |
| `lint` | flags stock phrases, forbidden claims, semicolons, long lists | 检查套话、禁止写的经历、分号、过长的列举 |
| `docx list / build` | fill a Word template paragraph by paragraph, the rest byte-identical | 按段落填 Word 模板，其余部分（照片、样式）不变 |
| `scan portals` | 12 career-site systems: Workday, SuccessFactors, Phenom, Eightfold, SmartRecruiters, Personio, Greenhouse, Lever, Ashby, Teamtailor, Recruitee, Workable | 扫描 12 种企业招聘系统 |
| `scan boards` (academic) | DAAD PhDGermany, jobRxiv, PhDFinder, Institut Pasteur: no key, turn on in the panel | 学术来源：无需 Key，在面板中开启 |
| `scan boards` | JobTech and Euraxess with no key (Euraxess disallows automated reading in robots.txt, so it is off by default); France Travail, Adzuna, Jooble, Careerjet with free keys | 招聘网站和公共就业接口 |
| `scan websearch` | your multilingual queries through Brave, Mojeek or a self-hosted SearXNG | 多语言搜索语句，走搜索引擎 API |
| `scan all` | all three, deduplicated; `--pipeline` appends to `data/pipeline.md` | 三者合一并去重 |
| `linkedin login / scan`, `triage` | LinkedIn jobs and posts with your own logged-in browser profile | 用你自己登录的浏览器扫描领英 |
| `jd`, `keywords` | fetch a full job description; CV keyword coverage | 抓取完整 JD；检查 CV 关键词覆盖 |
| `merge-additions` | merge batch TSV tracker additions | 合并批量评估产生的新增行 |
| `export xlsx` | tracker to a fresh spreadsheet | 导出 Excel |

Run `apply-pilot help` for every option. 全部参数见 `apply-pilot help`。

## Bring your existing data · 导入已有数据

```bash
apply-pilot import ~/Documents/job-search              # macOS / Linux: preview a folder / 预览整个文件夹
apply-pilot import "C:\Users\me\Documents\jobs.xlsx"   # Windows: one workbook / 单个 Excel 文件
apply-pilot import ~/Documents/job-search --write      # append rows not tracked yet / 只追加还没有的行
```

Supported: `applications.md`, other Markdown tables, Excel `.xlsx`, CSV/TSV, JSON and SQLite `.db` (Node 22.5+). Column names are recognised in English, French, German and Chinese, and statuses are mapped to the tracker states. Rows that match a tracked posting (same link, or same company and a similar role) are skipped. Source files are never changed. The panel's Tools page has the same import box.

支持 `applications.md`、其他 Markdown 表格、Excel `.xlsx`、CSV/TSV、JSON 和 SQLite `.db`（需要 Node 22.5+）。列名的中英法德常见写法都能识别（如"公司 / 岗位 / 状态 / 投递日期 / 链接 / 备注"），状态会自动换算。已在申请表里的岗位（链接相同，或公司相同且岗位相近）会跳过，原文件不会被修改。控制面板的「工具」页也有同样的导入框。

## Windows and macOS · Windows 与 macOS

Runs on Windows 10/11, macOS and Linux with Node 20 or later. CI tests all three.

支持 Windows 10/11、macOS 和 Linux（Node 20 以上），CI 在三个系统上测试。

| | Windows | macOS |
|---|---|---|
| Desktop app / 桌面应用 | own window, `.msi` / 独立窗口，`.msi` | own window, `.dmg` / 独立窗口，`.dmg` |
| Desktop launcher / 桌面图标 | `Apply-Pilot.lnk`, no console window / 不弹命令行窗口 | `Apply-Pilot.command` |
| Open data folder / 打开数据文件夹 | Explorer / 资源管理器 | Finder |
| Agent "Open in terminal" / 在终端中打开 | new `cmd` window | new Terminal window / 新的"终端"窗口 |
| Paths / 路径 | `C:\Users\me\...` | `~/...` is expanded / 自动展开 |
| SQLite import / SQLite 导入 | Node 22.5+ | Node 22.5+ |

## AI agents · AI 助手

Choose one in Settings › AI agent and pass the connection test. You can also choose a backup, used when the first one is signed out, over its limit or unavailable.

在面板的「设置 › AI 助手」选择一个并通过连接测试。还可以选一个备用 AI，在首选未登录、额度用完或无法使用时改用它。

| Choice / 选项 | Needs | 需要 |
|---|---|---|
| Claude Code, Codex CLI, opencode, DeepSeek Harness | the program, installed and signed in | 已安装并登录的程序 |
| DeepSeek, Claude API | an API key | API key |
| OpenAI-compatible API | an address and a model name; presets for OpenAI, Gemini, OpenRouter, Mistral, Kimi, Qwen, SiliconFlow, Ollama, LM Studio and others | 地址和模型名；常见服务和本机的 Ollama、LM Studio 有预设 |

| Setting / 使用程度 | By rules | By the AI | 说明 |
|---|---|---|---|
| Rules first (default) / 规则优先（默认） | sorts postings by match, sorts plainly worded rejections and receipts, writes follow-ups from a fixed text | scores postings, writes letters, sorts the remaining mail | 先按规则排序和处理，其余交给 AI |
| All by AI / 全部用 AI | – | everything it can | 评估、归类和起草都由 AI 完成 |
| No AI / 不用 AI | match, deadline and exclusions for each posting; plainly worded mail; follow-ups | – | 不评分，不起草求职信 |

The Today page then:

- scans and evaluates postings; paste links under "Evaluate specific postings" for ones you found yourself;
- drafts cover letters for the best matches, saved as .txt and .docx, and as .pdf if Word or LibreOffice is installed;
- drafts follow-ups, and sorts replies in your mailbox;
- prefills application forms from your answers.

You review every result. In background work the AI has no tools and only returns text; Apply-Pilot reads and writes the files.

「今日工作」页可以：

- 扫描和评估岗位；自己找到的岗位，把链接粘贴到「评估指定岗位」；
- 为高分岗位起草求职信，保存为 .txt 和 .docx，装有 Word 或 LibreOffice 时另存 .pdf；
- 起草跟进邮件，归类邮箱里的回信；
- 用你的答案预填申请表。

所有结果由你确认。后台工作时 AI 没有任何工具，只返回文字，文件由 Apply-Pilot 读写。

Command line / 命令行：`apply-pilot agent NAME --test`, `apply-pilot today [URL]`, `apply-pilot review`.

- [INSTALL_FOR_AI.md](INSTALL_FOR_AI.md): step-by-step setup for an agent / 给 agent 的分步安装指引
- [AGENTS.md](AGENTS.md): rules for every agent / 所有 agent 必须遵守的规则
- [CLAUDE.md](CLAUDE.md), [`skills/apply-pilot`](skills/apply-pilot/SKILL.md): Claude Code
- [docs/harnesses.md](docs/harnesses.md): each agent, and the MCP server / 各种 agent 的接法和 MCP 服务

## Automation · 自动运行

All three are off until you turn them on, in Settings › Automation or from the command line.

三项都默认关闭，可在「设置 › 自动运行」或命令行开启。

**Daily report.** New postings, close deadlines, due follow-ups and what waits for you. It is sent through your own mailbox to one address you enter, after a test message has been sent. "Counts only" leaves out employers and titles.

**每日日报。** 列出新岗位、即将截止的岗位、该跟进的申请和等你确认的内容。日报通过你自己的邮箱发到你填写的一个地址，测试邮件发送成功后才能开启。选「只写数量」时不写单位和岗位名称。

**Run every day.** Uses Task Scheduler on Windows, launchd on macOS and cron on Linux.

**每天定时运行。** Windows 用任务计划程序，macOS 用 launchd，Linux 用 cron。

```bash
apply-pilot schedule 08:00        # every day at 08:00 / 每天 8:00 运行
apply-pilot schedule off
```

**Cloud search.** Career sites, boards and search engines can be read by a private GitHub repository or your own server, so your computer need not be on. Only the sources and search terms go there. Your CV, applications, mailbox and excluded employers stay on your computer. LinkedIn needs your login and is always scanned locally.

**云端搜索。** 企业招聘系统、招聘网站和搜索引擎可以由 GitHub 私有仓库或你自己的服务器读取，电脑不必开着。只上传岗位来源和搜索词，简历、申请记录、邮箱和排除名单留在本机。领英需要登录，始终在本机扫描。

```bash
apply-pilot cloud init ~/job-search-cloud    # writes the files; its README has the next steps / 生成文件，后续步骤见其中的 README
apply-pilot cloud pull                       # fetch the results / 取回结果
```

GitHub does not start scheduled jobs on time; a delay of several hours is possible. For an exact time, use your own server. GitHub 的定时任务不准时，可能晚几个小时；需要准时请用自己的服务器。

## Your profile · 个人配置

`profile.json` holds your settings and experience. It stays in your data folder and is not part of this package. `profile.json` 保存你的设置和经历，放在数据目录里，不属于这个包。

| Key / 字段 | Meaning | 含义 |
|---|---|---|
| `candidate.facts` | your experience; evaluations and letters are based on it | 你的经历，评估和信件以此为依据 |
| `focus` | `job` (jobs and internships) or `phd` (PhD positions): sets the default rubric, what is read from a posting, the kind of letter and the follow-up time | 侧重点：`job` 求职或实习，`phd` 博士岗位；决定默认评分标准、提取哪些信息、信件类型和跟进时间 |
| `scoring.dimensions`, `thresholds` | your rubric, weights in any unit | 评分维度和权重 |
| `filters` | excluded companies and keywords, applied before any score | 排除的公司和关键词，先于打分 |
| `followUp` | when a follow-up becomes due | 何时需要跟进 |
| `writing.bannedPhrases`, `forbiddenClaims` | what letters must not say | 求职信里不能出现的说法 |
| `sources` | career sites, boards, search queries, LinkedIn | 招聘系统、招聘网站、搜索语句、领英 |

See `config/profile.example.json` and `examples/pharma-m2-europe/profile.json`. 参考模板：`config/profile.example.json` 和 `examples/pharma-m2-europe/profile.json`。

## Sources and access · 数据来源原则

Apply-Pilot only uses official APIs, documented public feeds and plain public pages. It does not work around bot protection. For sites that block automated access (currently Indeed and Welcome to the Jungle, for example), use your own browser. For sites that need a sign-in, you can sign in through Settings. Keys are stored in `APPLY_PILOT_HOME/.env` (template: `config/env.example`), never in `profile.json`.

只用官方接口、公开数据源和普通公开网页。不绕过反爬保护。禁止自动访问的网站（例如目前的 Indeed、Welcome to the Jungle），请在自己的浏览器里查看；需要登录的网站，可以在「设置」页登录。各平台的 key 放在 `APPLY_PILOT_HOME/.env`（模板见 `config/env.example`），不写进 `profile.json`。

## Privacy and safety · 隐私与安全

Full policy / 完整隐私策略：[PRIVACY.md](PRIVACY.md).

- The only email Apply-Pilot can send is the daily report, to your own address, if you turn it on. It never writes to employers or submits a form. An agent must show you a draft and get your approval before sending anything.
- The AI is told to use only the experience in `profile.json`. Check every letter before you send it.
- CVs, trackers, emails, browser sessions and API keys are stored in `APPLY_PILOT_HOME`. PRIVACY.md lists what is sent to the services you choose. `apply-pilot init` writes a `.gitignore` there. The package contains no personal data and needs none to run its tests.

- Apply-Pilot 唯一会发的邮件是日报，由你开启，只发到你自己的地址。它不会给招聘方发邮件，也不提交表单。agent 必须先把内容给你看，得到你的同意才能发送或提交。
- AI 按要求只使用 `profile.json` 里的经历，发送前请核对每封信。
- CV、申请表、邮件、浏览器登录状态和 API key 都保存在 `APPLY_PILOT_HOME`，哪些内容会发给你选择的服务见 PRIVACY.md。`apply-pilot init` 会在那里写好 `.gitignore`。这个包不含任何个人数据，测试也不需要个人数据。

## Acknowledgements · 致谢

Apply-Pilot reads and writes the same tracker format as **[career-ops](https://github.com/career-ops-hq/career-ops)** by Santiago Fernández de Valderrama (MIT). Apply-Pilot runs on its own: career-ops is not required, and no career-ops code is included. The public career-site endpoints used by `scan portals` were first documented by career-ops' provider modules, and Apply-Pilot's implementations are written independently. See [NOTICE.md](NOTICE.md).

Apply-Pilot 使用的申请表格式与 Santiago Fernández de Valderrama 的 **[career-ops](https://github.com/career-ops-hq/career-ops)**（MIT）相同。Apply-Pilot 可以独立运行，不需要 career-ops，也不包含它的代码。`scan portals` 用到的招聘系统公开接口最早由 career-ops 的 provider 模块整理，Apply-Pilot 的实现是独立编写的。详见 [NOTICE.md](NOTICE.md)。

## License · 许可

MIT © Yuning Gu
