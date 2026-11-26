import { exec } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { promisify } from 'node:util';
import type { ChatMessage, LlmClient, ToolDefinition } from './llm.js';
import type { AgentRunResult, AgentStep } from './types.js';
import {
  buildSkillsContext,
  buildSkillsIndex,
  loadProjectSkills,
  matchSkills,
  mergeSkills,
  projectSkillsDir,
  renderSkill,
  saveSkill,
  searchSkills,
  skillSourceLabel,
  validateSkillName,
  type Skill,
} from './skills.js';

const execAsync = promisify(exec);

/** 可读写的文本扩展名（二进制拒绝） */
const EDITABLE_EXTS = new Set([
  '.c', '.h', '.cpp', '.hpp', '.cc', '.cxx', '.s', '.S', '.py', '.txt', '.md', '.markdown',
  '.ini', '.toml', '.cfg', '.conf', '.json', '.yaml', '.yml', '.cmake', '.mk', '.ld', '.ioc',
  '.dts', '.dtsi', '.overlay', '.sh', '.bat', '.csv', '.log', '.rst', '.html', '.css', '.js', '.ts',
]);
/** 只读不可写（潜在敏感/构建产物） */
const READONLY_OK = new Set(['.gitignore', '.gitattributes', 'makefile', 'platformio.ini']);

/** 递归列目录时跳过的目录名 */
const SKIP_DIRS = new Set(['.git', 'node_modules', 'build', 'dist', 'Debug', '.pio', 'managed_components']);

const MAX_FILE_BYTES = 256 * 1024;
const MAX_LIST_ENTRIES = 400;
/** 工具输出的兜底上限（无法估算上下文预算时使用） */
const MAX_TOOL_OUTPUT = 16 * 1024;
const DEFAULT_MAX_STEPS = 24;
/** 由 SkillTools 处理的工具名 */
const SKILL_TOOL_NAMES = new Set(['list_skills', 'read_skill', 'save_skill']);
/** 单个工具输出可占上下文的比例 */
const TOOL_OUTPUT_BUDGET_RATIO = 0.06;

export class AgentError extends Error {}

/**
 * 把工程内相对路径安全地解析为绝对路径，拒绝越出工程目录。
 * 跨平台生效：无论运行在 Windows 还是 POSIX，都识别并拒绝
 * 另一平台的绝对路径（盘符 C:/、UNC //、POSIX 根 /），防止 LLM
 * 传入异平台绝对路径绕过沙箱（例如在 Linux Runner 上传入 `C:\...`）。
 */
export function safeJoin(projectDir: string, relPath: string): string {
  if (!relPath || typeof relPath !== 'string') throw new AgentError('路径不能为空');
  // 统一分隔符：把 Windows 反斜杠规整为 /，使 POSIX 上也能正确识别目录穿越与盘符
  const normalized = relPath.replace(/\\/g, '/').trim();
  const looksAbsolute =
    isAbsolute(normalized) || // 本平台绝对路径（POSIX: /xxx；Windows 已规整后也能识别）
    /^[a-zA-Z]:\//.test(normalized) || // Windows 盘符，如 C:/...（在 POSIX 上本不被视为绝对）
    normalized.startsWith('//'); // Windows UNC（\\server 规整后为 //server）
  if (looksAbsolute) {
    throw new AgentError(`不允许使用绝对路径，请改用相对工程根目录的路径: ${relPath}`);
  }
  const root = resolve(projectDir);
  const abs = resolve(root, normalized);
  if (abs !== root && !abs.startsWith(root + sep)) {
    throw new AgentError(`路径越出工程目录，已拒绝: ${relPath}`);
  }
  return abs;
}

function extOf(path: string): string {
  const base = path.split(/[\\/]/).pop() ?? '';
  const dot = base.lastIndexOf('.');
  return dot > 0 ? base.slice(dot).toLowerCase() : '';
}

/** Agent 可操作文件的工具集（读写均限制在工程目录内） */
export class ProjectTools {
  constructor(
    /** 工程根目录（所有文件操作限制在此目录内） */
    readonly projectDir: string,
    private readonly allowShell: boolean = false,
    /** 工具输出上限（字符）；由调用方按模型上下文预算换算，未传则用兜底值 */
    private readonly toolOutputLimit: number = MAX_TOOL_OUTPUT,
  ) {
    if (!existsSync(projectDir) || !statSync(projectDir).isDirectory()) {
      throw new AgentError(`工程目录不存在: ${projectDir}`);
    }
  }

  /** 变更记录（write_file 成功的相对路径，去重保序） */
  readonly filesChanged: string[] = [];
  private readonly steps: AgentStep[] = [];

  getStepLog(): AgentStep[] {
    return this.steps;
  }

  private record(tool: string, args: string, ok: boolean, summary: string): void {
    this.recordStep(tool, args, ok, summary);
  }

  /** 记录一步工具调用（供技能工具等外部调用方共用同一份日志） */
  recordStep(tool: string, args: string, ok: boolean, summary: string): void {
    this.steps.push({ tool, args: args.slice(0, 200), ok, summary: summary.slice(0, 400) });
  }

  private checkWritable(abs: string): void {
    const ext = extOf(abs);
    const base = abs.split(/[\\/]/).pop()!.toLowerCase();
    if (EDITABLE_EXTS.has(ext) || READONLY_OK.has(base) || ext === '') {
      return;
    }
    throw new AgentError(`拒绝写入二进制/不认识的文件类型: ${ext || '(无扩展名)'}`);
  }

  /** 工具执行入口；返回给模型的结果文本（截断） */
  execute(name: string, argsJson: string): string {
    let out: string;
    try {
      const args = argsJson ? (JSON.parse(argsJson) as Record<string, unknown>) : {};
      switch (name) {
        case 'list_files':
          out = this.listFiles(String(args.path ?? '.'));
          break;
        case 'read_file':
          out = this.readFile(String(args.path ?? ''));
          break;
        case 'write_file':
          out = this.writeFile(String(args.path ?? ''), String(args.content ?? ''));
          break;
        default:
          out = `未知工具: ${name}`;
      }
    } catch (err) {
      out = `ERROR: ${(err as Error).message}`;
    }
    return out.slice(0, this.toolOutputLimit);
  }

  /** shell 命令执行（仅 --allow-shell 时由循环调用） */
  async executeShell(command: string): Promise<string> {
    try {
      const { stdout, stderr } = await execAsync(command, {
        cwd: this.projectDir,
        timeout: 120_000,
        maxBuffer: 1024 * 1024,
      });
      const out = `exit=0\n${stdout}\n${stderr}`.trim();
      this.record('run_command', command, true, out.slice(0, 400));
      return out.slice(0, this.toolOutputLimit) || '(无输出)';
    } catch (err) {
      const e = err as { stdout?: string; stderr?: string; message: string };
      const out = `ERROR: ${e.message}\n${e.stdout ?? ''}\n${e.stderr ?? ''}`.trim();
      this.record('run_command', command, false, out.slice(0, 400));
      return out.slice(0, this.toolOutputLimit);
    }
  }

  private listFiles(relPath: string): string {
    const root = safeJoin(this.projectDir, relPath);
    if (!statSync(root).isDirectory()) throw new AgentError(`不是目录: ${relPath}`);
    const lines: string[] = [];
    const walk = (dir: string, depth: number): void => {
      if (depth > 6 || lines.length >= MAX_LIST_ENTRIES) return;
      for (const entry of readdirSync(dir).sort()) {
        if (SKIP_DIRS.has(entry)) continue;
        const abs = join(dir, entry);
        const rel = relative(this.projectDir, abs).split(sep).join('/');
        const st = statSync(abs);
        if (st.isDirectory()) {
          lines.push(`${rel}/`);
          walk(abs, depth + 1);
        } else {
          lines.push(`${rel} (${st.size}B)`);
        }
        if (lines.length >= MAX_LIST_ENTRIES) {
          lines.push(`…（超过 ${MAX_LIST_ENTRIES} 项，已截断）`);
          return;
        }
      }
    };
    walk(root, 0);
    const result = lines.join('\n') || '(空目录)';
    this.record('list_files', relPath, true, `${lines.length} 项`);
    return result;
  }

  private readFile(relPath: string): string {
    const abs = safeJoin(this.projectDir, relPath);
    if (!existsSync(abs) || !statSync(abs).isFile()) throw new AgentError(`文件不存在: ${relPath}`);
    const ext = extOf(abs);
    const base = abs.split(/[\\/]/).pop()!.toLowerCase();
    if (!EDITABLE_EXTS.has(ext) && !READONLY_OK.has(base) && ext !== '') {
      throw new AgentError(`不支持读取的文件类型: ${ext}（仅文本/代码文件）`);
    }
    const buf = readFileSync(abs);
    let text = buf.subarray(0, Math.max(MAX_FILE_BYTES, this.toolOutputLimit)).toString('utf8');
    if (buf.length > Math.max(MAX_FILE_BYTES, this.toolOutputLimit)) text += '\n…（文件过长，已截断）';
    this.record('read_file', relPath, true, `${buf.length}B`);
    return text || '(空文件)';
  }

  private writeFile(relPath: string, content: string): string {
    const abs = safeJoin(this.projectDir, relPath);
    this.checkWritable(abs);
    if (content.length > MAX_FILE_BYTES * 2) throw new AgentError('写入内容过大');
    mkdirSync(resolve(abs, '..'), { recursive: true });
    writeFileSync(abs, content, 'utf8');
    const rel = relative(this.projectDir, abs).split(sep).join('/');
    if (!this.filesChanged.includes(rel)) this.filesChanged.push(rel);
    this.record('write_file', `${relPath} (${content.length}B)`, true, '已写入');
    return `已写入 ${rel}（${Buffer.byteLength(content, 'utf8')} 字节）`;
  }
}

/**
 * Agent 的技能工具集：让模型自己检索、按需读取知识模块，并把可复用经验沉淀为技能。
 * 技能文件只写入工程内的 .embedforge/skills/，不触碰用户全局技能目录，也不允许覆盖内置技能。
 */
export class SkillTools {
  /** 本次被读取（或预加载）过的技能名 */
  readonly used: string[] = [];
  /** 本次新写入的技能名 */
  readonly saved: string[] = [];

  constructor(
    /** 当前可用技能（调用方已合并好优先级） */
    private skills: Skill[],
    /** 工程根目录：沉淀技能写到 <projectDir>/.embedforge/skills */
    private readonly projectDir: string,
    /** 步骤记录回调（与文件工具共用一份日志） */
    private readonly record: (tool: string, args: string, ok: boolean, summary: string) => void,
  ) {}

  private find(name: string): Skill | undefined {
    const key = name.trim().toLowerCase();
    return this.skills.find((s) => s.name.toLowerCase() === key);
  }

  /** 记录某个技能已被加载（预加载或 read_skill） */
  markUsed(skill: Skill): void {
    if (!this.used.includes(skill.name)) this.used.push(skill.name);
  }

  /** 工具执行入口；返回给模型的结果文本 */
  execute(name: string, argsJson: string, outputLimit: number): string {
    let out: string;
    let ok = true;
    const args = (() => {
      try {
        return argsJson ? (JSON.parse(argsJson) as Record<string, unknown>) : {};
      } catch {
        return {};
      }
    })();
    try {
      switch (name) {
        case 'list_skills':
          out = this.list(String(args.query ?? ''));
          break;
        case 'read_skill':
          out = this.read(String(args.name ?? ''), args.section ? String(args.section) : undefined);
          break;
        case 'save_skill':
          out = this.save(args);
          break;
        default:
          out = `未知工具: ${name}`;
      }
    } catch (err) {
      ok = false;
      out = `ERROR: ${(err as Error).message}`;
    }
    this.record(name, argsJson.slice(0, 200), ok, out.slice(0, 400));
    return out.slice(0, outputLimit);
  }

  private list(query: string): string {
    const hits = searchSkills(this.skills, query);
    if (!hits.length) return `没有匹配「${query}」的技能。`;
    const lines = hits.map(
      (s) => `- ${s.name}［${skillSourceLabel(s.source)}］${s.description || '(无描述)'}（触发：${s.triggers.join(', ')}；${s.content.length} 字）`,
    );
    return `共 ${hits.length} 个技能：\n${lines.join('\n')}`;
  }

  private read(name: string, section?: string): string {
    const skill = this.find(name);
    if (!skill) {
      const near = searchSkills(this.skills, name, 3).map((s) => s.name);
      return `ERROR: 未找到技能「${name}」${near.length ? `，你是不是想找：${near.join(', ')}` : '，用 list_skills 查看可用技能'}`;
    }
    this.markUsed(skill);
    return renderSkill(skill, section);
  }

  private save(args: Record<string, unknown>): string {
    const name = String(args.name ?? '');
    const err = validateSkillName(name);
    if (err) throw new AgentError(err);
    const existing = this.find(name);
    if (existing?.source === 'builtin') {
      throw new AgentError(`「${name}」是内置技能，不允许覆盖；请换一个名字`);
    }
    const triggers = Array.isArray(args.triggers)
      ? args.triggers.map((t) => String(t))
      : args.triggers ? String(args.triggers).split(/[,，;；]/) : undefined;
    const { filePath, overwritten } = saveSkill(
      { name, description: String(args.description ?? ''), triggers, content: String(args.content ?? '') },
      projectSkillsDir(this.projectDir),
    );
    const fresh = loadProjectSkills(this.projectDir).find((s) => s.name === name);
    if (!fresh) throw new AgentError(`技能「${name}」写入后无法读取，请检查内容格式`);
    this.skills = mergeSkills([[fresh], this.skills]);
    this.markUsed(fresh);
    if (!this.saved.includes(name)) this.saved.push(name);
    return `已${overwritten ? '更新' : '保存'}技能「${name}」→ ${filePath}\n之后 generate / agent 在本工程内都会自动加载它（embedforge skills add <文件> 可提升为全局技能）`;
  }
}

const TOOL_DEFS: ToolDefinition[] = [
  {
    type: 'function',
    function: {
      name: 'list_files',
      description: '递归列出工程目录中的文件（相对路径 + 大小）。开始工作前先浏览工程结构。',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: '要列出的目录，相对工程根目录，默认 "." ' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'read_file',
      description: '读取工程内的文本/代码文件内容（源码、Makefile、配置等）。',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: '相对工程根目录的文件路径' },
        },
        required: ['path'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'write_file',
      description: '创建或覆盖工程内的文本/代码文件。修改现有文件时必须先 read_file 再 write_file 完整内容。',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: '相对工程根目录的文件路径' },
          content: { type: 'string', description: '完整的文件内容' },
        },
        required: ['path', 'content'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'run_command',
      description: '在工程目录执行 shell 命令（如 make、pio run 编译验证）。仅在启用 --allow-shell 时可用。',
      parameters: {
        type: 'object',
        properties: {
          command: { type: 'string', description: '要执行的命令' },
        },
        required: ['command'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'list_skills',
      description: '按关键词检索技能库（嵌入式领域知识模块：外设驱动、时序、协议、审查清单等）。不传 query 则列出全部。系统提示的「技能库索引」里没有你需要的知识时用它找。',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: '检索词，如 "i2c"、"低功耗"、"oled"；可为空' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'read_skill',
      description: '读取一个技能的正文（其中的时序参数、电气约束与代码规范必须遵循）。内容较长时可只读某一节。同一个技能只读一次，不要重复读取。',
      parameters: {
        type: 'object',
        properties: {
          name: { type: 'string', description: '技能名，如 sensor-dht11' },
          section: { type: 'string', description: '可选：只读该二级标题（## ）对应的章节，如 "关键时序"' },
        },
        required: ['name'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'save_skill',
      description: '把一条可复用的经验沉淀为技能（写入当前工程的 .embedforge/skills，随工程走）。只在用户要求、或本轮发现了非显然且以后还会用到的经验（器件时序坑、编译/链接坑、平台配置）时调用；不要把一次性改动或常识写成技能。不能覆盖内置技能。',
      parameters: {
        type: 'object',
        properties: {
          name: { type: 'string', description: '技能名：小写字母/数字/连字符，如 stm32f103-i2c-notes' },
          description: { type: 'string', description: '一句话说明这个技能解决什么问题' },
          triggers: { type: 'array', items: { type: 'string' }, description: '触发关键词列表（用于自动匹配），如 ["i2c", "stm32f103"]' },
          content: { type: 'string', description: '技能正文（Markdown，含要点、参数、示例代码片段）' },
        },
        required: ['name', 'description', 'triggers', 'content'],
      },
    },
  },
];

function buildAgentSystemPrompt(projectDir: string, skillsContext: string, skillsIndex: string, allowShell: boolean): string {
  return `你是一名资深嵌入式软件工程师（10 年以上 ARM/MCU 开发经验），正在一个真实的工程目录里工作，工程根目录：${projectDir}

你可以调用工具来浏览工程、读取源码、修改文件${allowShell ? '、运行编译命令' : ''}。所有文件操作都被限制在工程目录内。

工作准则：
1. 动手前先 list_files 浏览结构，再 read_file 读相关源码，弄清现有设计（引脚表、驱动分层、命名习惯）后再改。
2. 修改文件时用 write_file 输出完整文件内容（不是片段/补丁）；新文件同样用 write_file。
3. 遵循工程既有代码风格与分层；头文件接口同步更新；交叉引用（main.c 调用的驱动函数）保持一致。
4. 代码要生产级质量：返回值检查、超时、消抖、volatile/ISR 安全、无魔数。
5. 一步一步来：每次只做一小步，看到工具结果再决定下一步。不要在一次回复里重复调用同一工具读同一文件。
6. 完成后，用简洁的中文总结：改了哪些文件、每个文件改了什么、如何验证（编译/烧录/测试步骤）${allowShell ? '' : '。你无法运行编译命令，请在总结中给出验证命令让用户执行'}。
7. 你有一个专家技能库：涉及外设时序、协议、电源、RTOS 等领域问题时，先 read_skill 读取对应技能再动手，技能中的参数与约束优先于你的默认假设；索引里没有的可用 list_skills 检索。${skillsContext}${skillsIndex}`;
}

/** Agent 循环选项 */
export interface AgentOptions {
  /** 是否允许 shell 命令（编译验证），默认关闭 */
  allowShell?: boolean;
  /** 最大工具调用轮数，默认 24 */
  maxSteps?: number;
  /** 可用技能列表（调用方 loadAllSkills 后传入） */
  skills?: Skill[];
  /** 强制注入的技能名 */
  forceSkills?: string[];
  /** 会话历史简述（可迭代既有任务） */
  memoryBrief?: string;
}

/** 运行一次 Agent 任务：LLM + 文件工具循环，直到模型给出最终报告 */
export async function runAgentTask(
  client: LlmClient,
  task: string,
  projectDir: string,
  opts: AgentOptions = {},
): Promise<AgentRunResult> {
  const started = Date.now();
  // 工具输出按模型上下文预算放大：长上下文模型可以一次读入整个大文件
  const toolLimit = Math.max(
    MAX_TOOL_OUTPUT,
    Math.floor(client.contextTokens * TOOL_OUTPUT_BUDGET_RATIO * 3),
  );
  const tools = new ProjectTools(projectDir, opts.allowShell ?? false, toolLimit);

  // 技能来源：工程本地（Agent 沉淀的）优先，其次调用方传入的全局技能（用户 > 内置）
  const allSkills = mergeSkills([loadProjectSkills(projectDir), opts.skills ?? []]);
  const skillTools = new SkillTools(allSkills, projectDir, (t, a, ok, s) => tools.recordStep(t, a, ok, s));

  // 与需求直接相关的技能仍然整段预加载（弱模型也能拿到知识）；其余技能只给索引，由 Agent 按需读取
  const matched: Skill[] = matchSkills(task, allSkills, { forceSkills: opts.forceSkills });
  for (const s of matched) skillTools.markUsed(s);
  const skillsContext = buildSkillsContext(matched);
  const skillsIndex = buildSkillsIndex(allSkills, { exclude: matched.map((s) => s.name) });

  const system = buildAgentSystemPrompt(
    resolve(projectDir),
    skillsContext,
    skillsIndex,
    opts.allowShell ?? false,
  ) + (opts.memoryBrief ?? '');
  const messages: ChatMessage[] = [
    { role: 'system', content: system },
    { role: 'user', content: task },
  ];

  const maxSteps = opts.maxSteps ?? DEFAULT_MAX_STEPS;
  let truncated = false;
  let report = '';

  for (let step = 0; step < maxSteps; step++) {
    // 多步工具调用会让消息数组持续膨胀（每步都追加 assistant + tool 消息），
    // 长上下文模型也不例外：这里按预算裁剪历史，保留 system 与最近若干条，
    // 避免后期请求超出窗口被服务端拒绝。
    const trimmed = trimAgentHistory(messages, client.contextTokens);

    const res = await client.chatWithTools(trimmed, TOOL_DEFS, { maxTokens: 8000 });

    if (!res.toolCalls.length) {
      report = res.content ?? '(模型未给出总结)';
      break;
    }

    messages.push({
      role: 'assistant',
      content: res.content ?? '',
      tool_calls: res.toolCalls,
    });

    for (const tc of res.toolCalls) {
      let result: string;
      if (tc.function.name === 'run_command') {
        const cmd = (() => {
          try {
            return (JSON.parse(tc.function.arguments) as { command?: string }).command ?? '';
          } catch {
            return '';
          }
        })();
        if (!opts.allowShell) {
          result = 'ERROR: shell 命令未启用（需要 --allow-shell）';
        } else {
          result = await tools.executeShell(cmd);
        }
      } else if (SKILL_TOOL_NAMES.has(tc.function.name)) {
        result = skillTools.execute(tc.function.name, tc.function.arguments, toolLimit);
      } else {
        result = tools.execute(tc.function.name, tc.function.arguments);
      }
      messages.push({
        role: 'tool',
        tool_call_id: tc.id,
        name: tc.function.name,
        content: result,
      });
    }
    if (step === maxSteps - 1) truncated = true;
  }

  if (!report && truncated) {
    report = '已达到最大步数限制，任务未完全结束。可再次运行以继续。';
  }

  return {
    report,
    steps: tools.getStepLog(),
    filesChanged: tools.filesChanged,
    /** 本次读取/预加载过的技能名 */
    skillsUsed: [...skillTools.used],
    /** 本次沉淀为新技能的名称 */
    skillsSaved: [...skillTools.saved],
    elapsedMs: Date.now() - started,
    truncated,
  };
}

/**
 * 裁剪 Agent 对话历史，控制请求体积。
 *
 * 多步工具调用会在 messages 里持续追加 assistant(tool_calls) 与 tool(结果) 消息，
 * 一个 24 步的任务能积累几十条、其中 tool 消息可能各含数万字符。
 * 这里按上下文预算保留：system 消息 + 最近的消息对，且保证 tool 消息与其
 * 对应的 assistant tool_call 不被拆散（否则 OpenAI 兼容端点会直接 400）。
 */
export function trimAgentHistory(messages: ChatMessage[], contextTokens: number): ChatMessage[] {
  if (messages.length <= 3) return messages;

  // 预留一半给 system 与模型输出，剩下的给历史
  const budgetChars = Math.floor(contextTokens * 0.5 * 3);
  const cost = (m: ChatMessage): number => {
    const c = m.content;
    const text = typeof c === 'string' ? c : JSON.stringify(c ?? '');
    const calls = m.tool_calls ? JSON.stringify(m.tool_calls).length : 0;
    return text.length + calls;
  };

  const system = messages[0];
  let used = cost(system);
  const kept: ChatMessage[] = [];

  // 从尾部往前收集，遇到预算用尽即停，但至少保留尾部一条
  for (let i = messages.length - 1; i >= 1; i--) {
    const msg = messages[i];
    const c = cost(msg);
    if (used + c > budgetChars && kept.length > 0) break;
    kept.unshift(msg);
    used += c;
  }

  // 边界修正：若 kept 开头是 tool 消息，必须补上其所属的 assistant(tool_calls)，
  // 否则该 tool 消息没有归属，OpenAI 兼容端点会拒绝整个请求。
  // 优先从被裁掉的部分补回来；补不回来才丢弃这条 tool（并连带丢弃其后可能孤悬的同组 tool）。
  while (kept.length && kept[0].role === 'tool') {
    const toolCallId = kept[0].tool_call_id;
    const ownerIdx = messages.findIndex(
      (m) => m.role === 'assistant' && m.tool_calls?.some((tc) => tc.id === toolCallId),
    );
    const owner = ownerIdx >= 0 ? messages[ownerIdx] : undefined;
    // 补回 assistant 后，它声明的**每一个** tool_call 都必须有对应的 tool 响应，
    // 否则被裁掉的那一半会成为悬空调用，端点同样返回 400。
    // 例：assistant 调了 [X, Y]，预算只够留下 tool(Y) —— 这时不能只补 assistant 而丢掉 tool(X)。
    const answered = new Set(kept.filter((m) => m.role === 'tool').map((m) => m.tool_call_id));
    const complete = !!owner && (owner.tool_calls ?? []).every((tc) => answered.has(tc.id));
    if (owner && complete) {
      kept.unshift(owner);
      used += cost(owner);
      break;
    }
    // 找不到归属或归属不完整：丢弃这条孤悬的 tool，继续检查下一条
    kept.shift();
  }

  return [system, ...kept];
}
