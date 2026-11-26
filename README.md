<div align="center">

# EmbedForge · 嵌入式 AI 开发 Agent

**Describe your requirement. Get a complete embedded engineering project.**

**描述需求，AI 自动生成完整嵌入式工程文件。**

[![License](https://img.shields.io/badge/license-MIT-b8ed78?style=flat-square)](LICENSE)
[![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Node](https://img.shields.io/badge/Node-%3E%3D18-339933?style=flat-square&logo=nodedotjs&logoColor=white)](https://nodejs.org/)
[![CI](https://github.com/ZZZ234234234/EmbedForge/actions/workflows/ci.yml/badge.svg)](https://github.com/ZZZ234234234/EmbedForge/actions/workflows/ci.yml)

</div>

EmbedForge 是一个**嵌入式 AI 开发 Agent**：接入任意 OpenAI 兼容的 LLM API（DeepSeek / OpenAI / Ollama / OpenRouter…），你用一句话描述开发需求，它会自动完成 **需求解析 → 工程规划 → 代码生成 → 工程组装**，输出一个可直接编译的嵌入式工程目录。

**简体中文** · [English](#english)

---

## ✨ 特性

- **一句话生成工程**：`embedforge generate "STM32F103 读取 DHT11 温湿度，OLED 显示"`
- **上传附件 + 多模态**：可带入数据手册、已有代码（文本）和原理图、引脚图（图片）；图片按 vision 多模态发送，AI 直接"看懂"接线图
- **技能知识库（Skills）**：内置 11 个资深工程师领域知识模块（GPIO/时钟、UART、I2C/SPI、DHT11、SSD1306、消抖与中断安全、ADC/PWM、ESP32 WiFi、FreeRTOS、低功耗、代码审查清单），生成时按需求自动匹配注入；Agent 模式下模型可自行 `list_skills` / `read_skill` 按需检索读取，并能用 `save_skill` 把本轮踩过的坑沉淀为工程技能（`<工程>/.embedforge/skills`，下次自动加载）；支持 `embedforge skills add/remove/check` 管理自定义技能
- **Agent 文件工具模式**：`embedforge agent` 让 AI 以工具调用方式直接浏览/读取/修改已有工程目录（list_files / read_file / write_file，可选 `--allow-shell` 编译验证），适合在现有项目上迭代
- **资深工程师代码审查**：生成后自动按"编译性 → 硬件正确性 → 中断安全 → 鲁棒性 → 工程规范"五维审查，发现问题自动回写修复，审查记录写入工程 README（`--no-review` 可关闭）
- **上下文记忆**：会话本地持久化，可在同一工程上多轮迭代（先建工程，再说"把 LED 改成 PWM 呼吸灯"），自动保持工程名、平台与引脚一致
- **Agent 式多步流程**：LLM 先解析需求输出结构化规划（平台 / 芯片 / 功能模块 / 引脚分配 / 文件清单），再逐个生成源码文件
- **内置 8 个平台模板**：STM32 (HAL+GCC) / ESP32 (ESP-IDF) / Arduino (PlatformIO) / 树莓派 Pico (Pico SDK) / AVR (avr-gcc) / MicroPython / Zephyr RTOS / 通用裸机 C
- **本地优先**：支持 Ollama 等本地模型，代码与数据不出本机
- **离线骨架模式**：`--skeleton-only` 无需 API Key，直接生成可扩展的工程骨架；STM32 骨架自带默认 `app.c/app.h`（PC13 心跳灯），离线也能直接 `make` 编出固件
- **双入口**：命令行 CLI + 本地 Web 界面（`embedforge web`）
- **OpenAI 兼容**：任意 `baseURL` + `model` + `apiKey` 即可接入
- **实时进度（SSE）**：Web 界面生成时逐阶段显示「规划 → 逐文件生成 → 审查 → 编译 → 修复」实时进度，不再白屏等待 1~3 分钟；CLI 用 `--progress` 同步回显
- **随时可停 + 自动重试**：Web 生成中可点「停止」或直接关页面，后台立即取消本轮、不再继续请求模型；LLM 请求遇到 429 / 5xx / 网络抖动 / 超时自动退避重试（默认 2 次），一次抖动不再让几分钟的生成整体失败
- **编译验证**：`--verify` 在写出工程后自动调用本地工具链真实编译一次，把结论与错误行写进工程 README；工具链缺失时明确跳过，不误判为代码问题
- **编译失败自动修复闭环**：`--verify` 编译失败时自动解析报错文件 → 把错误与源码交给 LLM 修复 → 写盘 → 重新编译，最多 `--max-fix-rounds`（默认 2）轮；只允许修改应用层文件，HAL/CMSIS/启动文件/链接脚本/构建脚本一律不动，每轮改动记录写进 README
- **长上下文会话**：会话记忆按模型上下文窗口（默认 128k，可 `--context-tokens` 调到 1M）动态装载，不再固定 10 轮；同时保留最近一次源码快照供迭代参照
- **会话绑定工程目录**：续接会话且未指定 `--out` 时自动写回该会话上次的工程目录，多轮迭代始终落在同一工程；Web 端每个会话独立目录，多个工程互不覆盖
- **CI 真实出固件**：每次推送都在 GitHub Actions 里用 `arm-none-eabi-gcc` 把离线骨架工程编译成 `.elf/.bin`，模板可编译性不靠口说

## 🚀 快速开始

```bash
# 安装依赖并构建
npm install
npm run build

# 查看支持的命令
node dist/cli/index.js --help

# 列出支持的平台
node dist/cli/index.js platforms
```

### 生成一个工程（需要 API Key）

```bash
# 方式一：命令行参数
node dist/cli/index.js generate "STM32F103C8T6 读取 DHT11 温湿度，I2C OLED 显示，串口打印" \
  --provider deepseek \
  --api-key sk-xxxx \
  --out ./my-project

# 方式二：环境变量
export EMBEDFORGE_API_KEY=sk-xxxx
export EMBEDFORGE_BASE_URL=https://api.deepseek.com/v1
export EMBEDFORGE_MODEL=deepseek-chat
node dist/cli/index.js generate "ESP32 做一个 WiFi 温湿度服务器"
```

### 离线骨架模式（无 API Key）

```bash
# 平台可省略：按需求里的关键词自动推断（STM32F103C8T6 → stm32），识别不出再退回 generic-c
node dist/cli/index.js generate "STM32F103C8T6 心跳灯，PC13 每 500ms 翻转" --skeleton-only --out ./blink-demo
node dist/cli/index.js generate "DHT11 温湿度监测" --platform stm32 --skeleton-only --out ./dht11-demo
```

骨架工程自带完整启动文件、链接脚本与构建文件，可直接编译（STM32 骨架含 `app.c/app.h` 默认实现，AI 生成时会整体重写）。

### Agent 模式：在已有工程上干活（v0.4.0）

```bash
# 让 AI 直接阅读并修改现有工程（自动浏览文件、读源码、改代码）
node dist/cli/index.js agent "阅读这个工程，把 LED 改成 PWM 呼吸灯" --dir ./my-project

# 允许 AI 运行编译命令自我验证（make / pio run）
node dist/cli/index.js agent "给工程加按键长按功能并编译验证" --dir . --allow-shell
```

Agent 模式下模型除了文件工具，还有三个技能工具：`list_skills`（检索技能库）、`read_skill`（按需读取某个技能，可只读某一节）、`save_skill`（把本轮发现的可复用经验写成工程技能，写入 `<工程>/.embedforge/skills/`，不能覆盖内置技能）。与需求直接相关的技能仍会整段预加载，其余技能只给索引，由模型按需读取——避免把 11 个技能全塞进上下文。

### 技能知识库（Skills）

```bash
node dist/cli/index.js skills list          # 查看内置 + 用户 + 工程技能
node dist/cli/index.js skills show dht11    # 查看技能内容
node dist/cli/index.js skills add ./my-skill.md   # 安装自定义技能（Markdown + front-matter）
node dist/cli/index.js skills remove my-skill     # 删除用户技能
node dist/cli/index.js skills check        # 体检：覆盖关系、缺描述/触发词、正文过短或过大
```

技能优先级：工程本地（`<工程>/.embedforge/skills`）> 用户全局（`~/.embedforge/skills`）> 内置，同名高优先级覆盖。

生成时按需求关键词自动匹配注入，也可强制指定：

```bash
node dist/cli/index.js generate "STM32 DHT11 温湿度采集" --skill sensor-dht11
```

### Web 界面

```bash
node dist/cli/index.js web --port 7788
# 浏览器打开 http://127.0.0.1:7788
```

界面是「文章流」式的对话：每一轮生成渲染为一张文章卡——顶部是作者栏（EmbedForge Agent · 第几轮 · 状态 · 时间），正文是规划摘要，下方是目录式的步骤条（规划 / 生成 / 编译验证 / 自动修复，点开看明细）。生成过程中卡片内通过 SSE 实时逐行推进：正在规划哪个工程、正在写哪个文件、审查发现了几个问题、编译是否通过、第几轮自动修复——而不是提交后对着空白页面等。左侧是本地会话与工程文件树（点文件即打开代码预览），右侧配置模型 / 附件 / 技能，底部是终端日志。没有 API Key 时勾选「离线骨架模式」即可走通完整流程。

生成中按钮会变成「停止」：点一下（或直接关掉页面）后台立即取消本轮，未开始的文件不再生成、不再继续请求模型。**每个会话对应一个独立的工程目录**（`generated/<需求关键词>-<时间戳>`，目录名只用 ASCII），续接会话迭代时写回同一目录，多个工程不会互相覆盖；「生成完成后打开工程目录」可在配置里关掉。历史会话悬停可删除（只删对话记忆，不动已生成的工程）。

### 编译验证与失败自动修复（v0.10.0）

```bash
# 写出工程后用本地工具链真实编译；失败则自动交给 AI 修复并重编，最多 2 轮
node dist/cli/index.js generate "STM32F103 DHT11 温湿度 + OLED" --verify --progress

# 只要编译结果、不要自动修复（--max-fix-rounds 0）
node dist/cli/index.js generate "ESP32 WiFi 温湿度上报" --verify --max-fix-rounds 0
```

修复闭环的边界：只根据编译器输出定位 `plan.files` 里的**应用层**文件送修；`Drivers/`、CMSIS、启动文件、链接脚本、Makefile/CMake 一律不改，模型若想改这些文件会被直接丢弃。每轮「改了哪些文件、重编结果、首要错误」都写进工程 README 的「编译验证」一节。

## 📂 示例工程（Examples）

[`examples/`](examples) 提供了三个完整的生成结果样例，可直接对照查看「一句话需求 → 完整工程」的产出：

- **Arduino**：LED 闪烁 + 按键消抖切换频率（PlatformIO）
- **STM32**：DHT11 单总线 + 软件 I2C 驱动 SSD1306 OLED + 串口（HAL + GCC）
- **MicroPython**：DHT11 + OLED 温湿度站，异常自动重试（无需交叉编译）

## 🧩 支持的平台

| 平台 ID | 名称 | 构建系统 |
| --- | --- | --- |
| `stm32` | STM32 (HAL, GCC) | Makefile + arm-none-eabi-gcc |
| `esp32` | ESP32 (ESP-IDF) | CMake + idf.py |
| `arduino` | Arduino (PlatformIO) | platformio.ini + pio |
| `pico` | 树莓派 Pico / RP2040 / RP2350 | Pico SDK + CMake |
| `avr` | AVR / ATmega 裸机 | avr-gcc + Makefile + avrdude |
| `micropython` | MicroPython（无需交叉编译） | 脚本直传（mpremote / Thonny） |
| `zephyr` | Zephyr RTOS | west + CMake |
| `generic-c` | 通用裸机 C | Makefile |

## 🔧 接入任意 API

EmbedForge 使用 **OpenAI Chat Completions 兼容协议**，只需三个参数：

| 参数 | 说明 | 示例 |
| --- | --- | --- |
| `--provider` | 服务商预设 | `deepseek` / `openai` / `openrouter` / `ollama` |
| `--base-url` | API 端点 | `https://api.deepseek.com/v1` |
| `--model` | 模型名 | `deepseek-chat` / `gpt-4o-mini` / `qwen2.5:7b` |

> API Key 可通过 `--api-key` 或环境变量 `EMBEDFORGE_API_KEY` 提供，**不会写入任何文件**。

## 📎 附件与上下文记忆

### 上传文件 / 图片（CLI）

`--attach` 可重复指定，文本类（`.c/.h/.py/.md/.txt/.ini/.json/…`）直接读入上下文，图片类（`.png/.jpg/.webp/.gif`）按多模态发送：

```bash
embedforge generate "按这份数据手册和原理图生成驱动" \
  --attach ./datasheet.md --attach ./schematic.png \
  --provider openai --model gpt-4o-mini
```

> 图片识别需要**多模态（视觉）模型**，如 `gpt-4o`、`qwen-vl`、`llava`；纯文本模型（如 deepseek-chat）无法读图，但文本附件照常生效。

### 多轮记忆（在同一工程上迭代）

每次生成会返回一个**会话 id**，用 `--session` 续接即可让 AI 记住之前的需求、工程结构和引脚约定：

```bash
# 第一轮，返回会话 id：s-xxxx（工程写到 ./generated 或 --out 指定目录）
embedforge generate "STM32 点灯" --session ""
# 第二轮：在原工程基础上迭代——不带 --out 也会自动写回第一轮的工程目录
embedforge generate "再加一个按键中断控制亮度" --session s-xxxx
# 查看本地所有会话（含各自的工程目录）
embedforge sessions
# 删除某个会话（只删对话记忆，工程文件不动）
embedforge sessions --delete s-xxxx
```

会话保存在本地 `.embedforge/sessions/`，不上传云端；历史轮次全量保留，按模型上下文预算装载进提示词。

### Web 界面上传

`embedforge web` 打开后，可直接多选文件/图片、查看缩略图、移除附件；页面顶部显示当前会话与轮次，点「开启新会话」清空上下文。

## 🧠 工作原理

```text
用户需求
   │
   ▼
┌──────────────┐   LLM 结构化输出   ┌──────────────────┐
│  需求解析     │ ─────────────────▶ │  工程规划 (JSON)  │
│  planProject │                    │ 平台/芯片/引脚/文件│
└──────────────┘                    └────────┬─────────┘
                                             ▼
┌─────────────────────────────────────────────────────┐
│  工程生成 generateProject                           │
│  ├─ 模板骨架：Makefile / platformio.ini / 链接脚本… │
│  └─ AI 源码：main.c / 驱动 / 头文件（并发生成）      │
└──────────────────────┬──────────────────────────────┘
                       ▼
┌─────────────────────────────────────────────────────┐
│  资深工程师代码审查 reviewGeneratedProject            │
│  五维审查（编译性/硬件/中断/鲁棒性/规范）→ 自动修复   │
└──────────────────────┬──────────────────────────────┘
                       ▼
┌─────────────────────────────────────────────────────┐
│  工程组装 writeProject                               │
│  写入磁盘 + 生成工程 README（引脚表/构建说明/审查记录）│
└──────────────────────┬──────────────────────────────┘
                       ▼  （--verify）
┌─────────────────────────────────────────────────────┐
│  编译验证 + 自动修复闭环 verifyAndFix                │
│  本地真实编译 → 失败则解析报错文件 → LLM 修复 → 重编  │
│  （最多 N 轮，只改应用层文件；结论与改动写回 README） │
└─────────────────────────────────────────────────────┘
```

> Skills 知识模块在「需求解析」与「代码生成」两个阶段都会按触发词自动匹配注入。
> 以上每个阶段都会通过进度事件（`ProgressEvent`）对外广播：CLI `--progress` 实时回显，Web 端经 SSE 渲染成实时进度卡。

## 📁 生成的工程结构示例（stm32）

```text
my-project/
├── Makefile                    # 骨架（可切换 CMake / Keil / PlatformIO）
├── STM32F103C8Tx_FLASH.ld      # 骨架：链接脚本
├── startup_stm32f103xb.s       # 骨架：启动文件
├── .gitignore                  # 骨架
├── README.md                   # 自动生成（简介/引脚表/构建说明/审查记录/编译结果）
├── Core/
│   ├── Inc/
│   │   ├── main.h              # 骨架：标准框架头
│   │   └── app.h               # AI 生成（骨架自带可编译的默认实现，AI 成功生成时覆盖）
│   └── Src/
│       ├── main.c              # 骨架：HAL_Init / 时钟 / 调用 app_init()、app_loop()
│       └── app.c               # AI 生成：全部业务逻辑
└── Drivers/                    # 骨架：完整 STM32F1 HAL + CMSIS；BSP/ 下按需注入外设驱动
```

## 🗺️ Roadmap

- [x] 8 大平台模板：STM32 / ESP32 / Arduino / Pico / AVR / MicroPython / Zephyr / 通用 C
- [x] 附件上传（文本/代码 + 原理图图片多模态）与本地会话记忆、多轮迭代、长上下文动态装载
- [x] 技能知识库（11 个内置专家技能 + 用户自定义 Markdown 技能，自动匹配注入；Agent 可检索/按需读取/沉淀技能）
- [x] Agent 文件工具模式（`embedforge agent`：浏览/读取/修改已有工程，可选 shell 编译验证）
- [x] 资深工程师代码审查（生成后自动审查并修复，记录写入工程 README）
- [x] STM32 构建系统切换：Makefile / CMake / Keil MDK / PlatformIO
- [x] 编译验证：`--verify` 本地真实编译（make / cmake / platformio），结论写入工程 README
- [x] 编译失败自动修复闭环（解析报错 → LLM 修复 → 重编，最多 2 轮，只改应用层文件）
- [x] Web 端 SSE 实时进度流 + CLI `--progress`，离线骨架模式可走通全流程
- [x] GitHub Actions 用 arm-none-eabi-gcc 真实编译骨架工程出 `.elf/.bin`
- [ ] IAR / STM32CubeIDE (.ioc) 工程模板
- [ ] FreeRTOS / RT-Thread 等 RTOS 选项（框架已由 freertos-rtos 技能覆盖）
- [ ] 工程模板插件机制（用户自定义平台）

## 🛡️ 官方身份、防伪与维权

- 本项目源代码遵循 [MIT License](LICENSE) 开放，但 **EmbedForge** 名称、Logo、作者署名与“官方版本”标识不得被第三方用于冒充官方发布；分发修改版须明确标注为第三方修改，边界详见 [TRADEMARKS.md](TRADEMARKS.md)
- 官方代码仓库：<https://github.com/ZZZ234234234/EmbedForge>，官方安装包仅通过本仓库 GitHub Releases 发布
- 发现删除版权或许可声明、伪造官方安装包、冒充官方发布渠道、盗用作者署名等情况，请保留页面链接、账号信息、截图、文件样本与发现时间后联系作者，作者保留通过平台投诉、侵权通知、下架申请等合法途径维权的权利

## 📮 联系方式

- 作者：爱吃孜然芥末（GitHub：ZZZ234234234），嘉兴大学通信专业学生独立制作，不代表学校官方开发、授权或背书
- 邮箱：<2014546082@qq.com>（使用问题、合作与疑似仿冒线索）

## 📜 License

[MIT](LICENSE) © 2026 ZZZ234234234（爱吃孜然芥末）

---

<a name="english"></a>

## English

**EmbedForge** is an **AI embedded development agent**. It connects to any OpenAI-compatible LLM API — you describe a requirement in one sentence, and it plans, generates, and assembles a complete, buildable embedded engineering project.

- Built-in platform templates: STM32 (HAL + GCC), ESP32 (ESP-IDF), Arduino (PlatformIO), Raspberry Pi Pico (Pico SDK), AVR (avr-gcc), MicroPython, Zephyr RTOS, generic bare-metal C
- Local-first: works with Ollama, data stays on your machine
- Attachments: feed in datasheets / existing code (text) and schematics / pinout images (vision multimodal)
- Session memory: iterate on the same project across turns (`--session <id>`), kept locally; follow-up turns are written back into the session's own project folder
- Offline skeleton mode: no API key needed to scaffold a project (STM32 skeleton ships a compilable default `app.c`/`app.h`)
- CLI + local Web UI (`embedforge web`) with real-time SSE progress (plan → generate → review → build → fix); a run can be stopped mid-way (backend LLM calls are cancelled), and each session gets its own output folder
- Resilient LLM calls: 429 / 5xx / network errors / timeouts are retried with exponential back-off by default
- Any OpenAI-compatible endpoint (`--base-url` / `--model` / `--api-key` or `EMBEDFORGE_API_KEY`)
- `--verify`: real local cross-compile after writing; on failure it parses the compiler errors, asks the LLM to fix only application-layer files, rebuilds (up to 2 rounds), and records everything in the project README
- CI builds a real `.elf/.bin` from the skeleton with `arm-none-eabi-gcc` on every push

**Author:** 爱吃孜然芥末 (GitHub: ZZZ234234234), an independent student project. Contact: 2014546082@qq.com. Brand identity and anti-impersonation terms: see [TRADEMARKS.md](TRADEMARKS.md).

```bash
npm install && npm run build
node dist/cli/index.js generate "ESP32 WiFi temperature sensor with web page" --provider ollama --out ./esp32-sensor
node dist/cli/index.js web
```
