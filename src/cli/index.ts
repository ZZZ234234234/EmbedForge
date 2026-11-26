#!/usr/bin/env node
import { Command } from 'commander';
import {
  runEmbedForge,
  runAgentTask,
  SessionStore,
  loadAttachmentFromPath,
  loadAllSkills,
  installSkill,
  removeSkill,
  checkSkills,
  projectSkillsDir,
  skillSourceLabel,
  userSkillsDir,
  openFolder,
} from '../index.js';
import { LlmClient } from '../core/llm.js';
import { PLATFORM_LIST } from '../core/templates.js';
import type { LlmConfig } from '../core/types.js';
import { startWebServer } from '../web/server.js';

const PROVIDER_PRESETS: Record<string, { baseURL: string; model: string }> = {
  deepseek: { baseURL: 'https://api.deepseek.com/v1', model: 'deepseek-chat' },
  openai: { baseURL: 'https://api.openai.com/v1', model: 'gpt-4o-mini' },
  openrouter: { baseURL: 'https://openrouter.ai/api/v1', model: 'openai/gpt-4o-mini' },
  ollama: { baseURL: 'http://localhost:11434/v1', model: 'qwen2.5:7b' },
};

/** commander 可重复选项收集器 */
function collect(value: string, previous: string[]): string[] {
  return previous.concat([value]);
}

const program = new Command();

program
  .name('embedforge')
  .description('嵌入式 AI 开发 Agent：描述需求，生成完整工程文件；支持技能知识库与 Agent 文件工具')
  .version('0.10.0');

program
  .command('generate')
  .description('根据需求生成嵌入式工程（可带附件、可续接会话，AI 生成后自动做资深工程师审查）')
  .argument('<requirement>', '开发需求描述，例如 "STM32F103 读取 DHT11 温湿度，OLED 显示"')
  .option('-o, --out <dir>', '输出目录（默认 ./generated）')
  .option('-p, --platform <id>', '强制指定平台：stm32 | esp32 | arduino | pico | avr | micropython | zephyr | generic-c')
  .option('--build-system <name>', '构建系统：make | cmake | keil | platformio（仅 STM32 支持切换，其余平台骨架已自带构建文件）')
  .option('--context-tokens <n>', '模型上下文窗口（token），决定会话记忆能带多少轮历史（默认 128000）')
  .option('--verify', '写出工程后尝试本地编译验证（需已安装对应工具链，失败不影响生成）')
  .option('--verify-timeout <ms>', '编译验证超时毫秒数（默认 300000）')
  .option('--max-fix-rounds <n>', '编译失败后自动修复的最大轮数（默认 2，0 关闭）', '2')
  .option('--progress', '实时回显各阶段进度（规划/生成/审查/编译/修复）', false)
.option('--provider <name>', `API 服务商预设：${Object.keys(PROVIDER_PRESETS).join(' | ')}（默认 deepseek）`)
  .option('--base-url <url>', 'OpenAI 兼容 API 端点（覆盖预设）')
  .option('--model <model>', '模型名（覆盖预设；图片识别需用多模态模型如 gpt-4o/qwen-vl）')
  .option('--api-key <key>', 'API Key（也可用环境变量 EMBEDFORGE_API_KEY）')
  .option('--attach <path>', '附件（数据手册/代码/原理图图片），可重复指定多次', collect, [])
  .option('--session <id>', '续接已有会话 id（保留上下文记忆）；新开会话请省略此参数，不要传空串')
  .option('--skill <name>', '技能白名单（仅使用这些技能），可重复指定；不传则自动匹配全部', collect, [])
  .option('--no-skills', '禁用所有专家技能（小项目省 token）')
  .option('--no-review', '跳过生成后的 AI 代码审查（默认开启审查并自动修复问题）')
  .option('--skeleton-only', '不调用 LLM，仅生成平台骨架工程（离线可用）')
  .action(async (requirement: string, opts: Record<string, unknown>) => {
    try {
      const llm = resolveLlm(opts as Record<string, string>);
      const attachPaths = (opts.attach as string[]) ?? [];
      const attachments = attachPaths.map((p) => loadAttachmentFromPath(p));
      // 防护：`--session ""` 会让 commander 把紧随其后的选项（如 --out）当成它的值吞掉。
      // 空的 session 值视同未指定，并提示用户改用省略参数的方式新开会话。
      const rawSession = opts.session as string | undefined;
      if (rawSession !== undefined && !rawSession.trim()) {
        console.warn('提示：--session 传空串会吞掉紧随其后的选项；新开会话请直接省略 --session。');
      }
      const sessionId = rawSession && rawSession.trim() ? rawSession : undefined;
      const showProgress = Boolean(opts.progress);
      const { plan, result, skeletonOnly, session, skillsUsed, review, outDir, verify } = await runEmbedForge(
        requirement,
        llm,
        {
          outDir: (opts.out as string) || './generated',
          platform: (opts.platform as string) || undefined,
          buildSystem: (opts.buildSystem as string) || undefined,
          contextTokens: opts.contextTokens ? Number(opts.contextTokens) : undefined,
          verify: Boolean(opts.verify),
          verifyTimeoutMs: opts.verifyTimeout ? Number(opts.verifyTimeout) : undefined,
          maxFixRounds: opts.maxFixRounds !== undefined ? Number(opts.maxFixRounds) : undefined,
          skeletonOnly: Boolean(opts.skeletonOnly),
          attachments,
          sessionId,
          skills: (opts.skill as string[]) ?? [],
          noSkills: Boolean(opts.noSkills),
          noReview: Boolean(opts.noReview),
          onProgress: showProgress ? printProgress : undefined,
        },
      );
      printResult(plan, result, skeletonOnly, session.id, attachments.length, skillsUsed, review, verify);
      openFolder(outDir);
    } catch (err) {
      console.error(`\n✖ ${(err as Error).message}`);
      process.exitCode = 1;
    }
  });

program
  .command('agent')
  .description('Agent 模式：让 AI 直接在已有工程目录里干活（浏览/读文件/改文件，可迭代修改现有项目）')
  .argument('<task>', '任务描述，例如 "阅读这个工程，把 LED 改成 PWM 呼吸灯并补上按键长按调节亮度"')
  .option('-d, --dir <path>', '工程目录（默认当前目录）', '.')
  .option('--allow-shell', '允许执行 shell 命令（如 make/pio run 编译验证）', false)
  .option('--max-steps <n>', '最大工具调用轮数（默认 24）')
  .option('--skill <name>', '强制注入的技能，可重复指定多次', collect, [])
  .option('--provider <name>', `API 服务商预设：${Object.keys(PROVIDER_PRESETS).join(' | ')}（默认 deepseek）`)
  .option('--base-url <url>', 'OpenAI 兼容 API 端点（覆盖预设）')
  .option('--model <model>', '模型名（需支持 function calling，如 deepseek-chat、gpt-4o）')
  .option('--api-key <key>', 'API Key（也可用环境变量 EMBEDFORGE_API_KEY）')
  .action(async (task: string, opts: Record<string, unknown>) => {
    try {
      const llmConfig = resolveLlm(opts as Record<string, string>);
      const maxSteps = opts.maxSteps ? Number(opts.maxSteps) : undefined;
      console.log(`\n⚙ Agent 启动：${llmConfig.model} @ ${llmConfig.baseURL}`);
      console.log(`  工程目录：${opts.dir}${opts.allowShell ? '（允许 shell 命令）' : ''}\n`);
      const result = await runAgentTask(new LlmClient(llmConfig), task, opts.dir as string, {
        allowShell: Boolean(opts.allowShell),
        maxSteps,
        skills: loadAllSkills(),
        forceSkills: (opts.skill as string[]) ?? [],
      });
      console.log(`\n✔ Agent 完成（${result.steps.length} 次工具调用，耗时 ${result.elapsedMs}ms）`);
      if (result.filesChanged.length) {
        console.log('  修改的文件：');
        for (const f of result.filesChanged) console.log(`    - ${f}`);
      }
      console.log(`\n${result.report}`);
      if (result.skillsUsed.length) console.log(`\n  使用技能：${result.skillsUsed.join(', ')}`);
      if (result.skillsSaved.length) {
        console.log(`  沉淀技能：${result.skillsSaved.join(', ')}（已写入 ${projectSkillsDir(opts.dir as string)}，本工程内 generate/agent 会自动加载）`);
      }
      if (result.truncated) {
        console.log('\n⚠ 已达最大步数，任务未完全结束，可再次运行继续。');
        process.exitCode = 2;
      }
    } catch (err) {
      console.error(`\n✖ ${(err as Error).message}`);
      process.exitCode = 1;
    }
  });

const skillsCmd = program
  .command('skills')
  .description('管理技能知识库（内置专家知识 + 用户自定义技能 + Agent 在工程内沉淀的技能）');

function printSkillList(skills: ReturnType<typeof loadAllSkills>): void {
  const count = (src: string) => skills.filter((s) => s.source === src).length;
  console.log(`共 ${skills.length} 个技能（内置 ${count('builtin')} / 用户 ${count('user')} / 工程 ${count('project')}）：\n`);
  for (const s of skills) {
    console.log(`  ${s.name.padEnd(26)} [${skillSourceLabel(s.source)}] ${s.description}`);
    console.log(`  ${''.padEnd(26)}   触发词：${s.triggers.join(', ')}`);
  }
}

skillsCmd
  .command('list')
  .alias('ls')
  .description('列出全部可用技能')
  .action(() => {
    const skills = loadAllSkills();
    if (!skills.length) {
      console.log('暂无技能。');
      return;
    }
    printSkillList(skills);
    console.log(`\n用户技能目录：${userSkillsDir()}（放入 .md 文件即可，用 skills add 安装）`);
    console.log(`工程技能目录：${projectSkillsDir(process.cwd())}（Agent 在本工程内沉淀的技能，随工程走）`);
  });

skillsCmd
  .command('show')
  .description('查看技能内容')
  .argument('<name>', '技能名')
  .action((name: string) => {
    const skill = loadAllSkills().find((s) => s.name.toLowerCase() === name.toLowerCase());
    if (!skill) {
      console.error(`未找到技能: ${name}（用 embedforge skills list 查看全部）`);
      process.exitCode = 1;
      return;
    }
    console.log(`# ${skill.name}  [${skillSourceLabel(skill.source)}]`);
    console.log(`${skill.description}\n触发词：${skill.triggers.join(', ')}\n`);
    console.log(skill.content);
  });

skillsCmd
  .command('add')
  .description('安装自定义技能（.md 文件，带 name/description/triggers front-matter）')
  .argument('<file>', 'Markdown 技能文件路径')
  .action((file: string) => {
    try {
      const { name, dir } = installSkill(file);
      console.log(`✔ 技能已安装：${name}\n  位置：${dir}\n  之后 generate/agent 会按触发词自动匹配，也可 --skill ${name} 强制注入`);
    } catch (err) {
      console.error(`✖ ${(err as Error).message}`);
      process.exitCode = 1;
    }
  });

skillsCmd
  .command('remove')
  .alias('rm')
  .description('删除一个用户自定义技能（内置技能不可删）')
  .argument('<name>', '技能名')
  .action((name: string) => {
    try {
      if (removeSkill(name)) {
        console.log(`✔ 已删除用户技能：${name}`);
      } else {
        console.error(`✖ 用户技能目录里没有「${name}」（内置技能不可删除；工程技能直接删 <工程>/.embedforge/skills/ 下的文件）`);
        process.exitCode = 1;
      }
    } catch (err) {
      console.error(`✖ ${(err as Error).message}`);
      process.exitCode = 1;
    }
  });

skillsCmd
  .command('check')
  .description('体检技能库：覆盖关系、缺描述/触发词、正文过短或过大')
  .action(() => {
    const skills = loadAllSkills();
    const issues = checkSkills(skills);
    const errors = issues.filter((i) => i.level === 'error').length;
    const warns = issues.filter((i) => i.level === 'warn').length;
    console.log(`已检查 ${skills.length} 个技能：${errors} 个错误，${warns} 个警告，${issues.length - errors - warns} 条提示。\n`);
    if (!issues.length) {
      console.log('✔ 未发现问题。');
      return;
    }
    for (const i of issues) {
      console.log(`  [${i.level === 'error' ? '错误' : i.level === 'warn' ? '警告' : '提示'}] ${i.name}（${skillSourceLabel(i.source)}）：${i.message}`);
    }
    if (errors) process.exitCode = 1;
  });

program
  .command('platforms')
  .description('列出支持的嵌入式平台')
  .action(() => {
    console.log('支持的平台：');
    for (const p of PLATFORM_LIST) {
      console.log(`  ${p.id.padEnd(11)} ${p.name.padEnd(30)} ${p.description}`);
    }
  });

program
  .command('sessions')
  .description('列出本地保存的会话（上下文记忆）')
  .option('-d, --delete <id>', '删除指定会话（只删对话记忆，已生成的工程文件不动）')
  .action((opts: { delete?: string }) => {
    const store = new SessionStore();
    if (opts.delete) {
      if (!store.delete(opts.delete)) {
        console.error(`会话不存在或 id 非法：${opts.delete}`);
        process.exitCode = 1;
        return;
      }
      console.log(`已删除会话 ${opts.delete}（工程文件未改动）`);
      return;
    }
    const ids = store.list();
    if (!ids.length) {
      console.log('暂无本地会话。');
      return;
    }
    for (const id of ids) {
      const s = store.load(id);
      if (s) {
        console.log(`  ${id}　${s.turns.length} 轮　最近：${s.turns.at(-1)?.requirement ?? '-'}`);
        if (s.outDir) console.log(`      工程目录：${s.outDir}`);
      }
    }
  });

program
  .command('web')
  .description('启动本地 Web 界面')
  .option('--port <port>', '端口（默认 7788）')
  .option('--host <host>', '监听地址（默认 127.0.0.1）')
  .option('--base-url <url>', '默认 API 端点')
  .option('--model <model>', '默认模型')
  .option('--api-key <key>', '默认 API Key')
  .action((opts: Record<string, string>) => {
    const port = Number(opts.port ?? 7788);
    const { url } = startWebServer(
      { port, host: opts.host ?? '127.0.0.1' },
      {
        baseURL: opts.baseUrl ?? process.env.EMBEDFORGE_BASE_URL ?? 'http://localhost:11434/v1',
        model: opts.model ?? process.env.EMBEDFORGE_MODEL ?? 'qwen2.5:7b',
        apiKey: opts.apiKey ?? process.env.EMBEDFORGE_API_KEY,
      },
    );
    console.log(`EmbedForge Web UI 已启动：${url}（Ctrl+C 退出）`);
  });

function resolveLlm(opts: Record<string, string>): LlmConfig {
  const provider = opts.provider ?? process.env.EMBEDFORGE_PROVIDER ?? 'deepseek';
  const preset = PROVIDER_PRESETS[provider];
  if (!preset) throw new Error(`未知 provider: ${provider}（可用：${Object.keys(PROVIDER_PRESETS).join(', ')}）`);
  return {
    provider,
    baseURL: opts.baseUrl ?? process.env.EMBEDFORGE_BASE_URL ?? preset.baseURL,
    model: opts.model ?? process.env.EMBEDFORGE_MODEL ?? preset.model,
    apiKey: opts.apiKey ?? process.env.EMBEDFORGE_API_KEY ?? undefined,
  };
}

const STAGE_ICON: Record<string, string> = {
  planning: '📋', generating: '⌨️ ', reviewing: '🔎', writing: '💾', verifying: '🔧', fixing: '🩹', done: '🎉',
};
const STATUS_ICON: Record<string, string> = { start: '▸', ok: '✓', error: '✗', skip: '○' };

/** CLI 实时进度回显（--progress）：每个阶段一行，带耗时 */
function printProgress(ev: import('../core/types.js').ProgressEvent): void {
  const icon = STATUS_ICON[ev.status] ?? '·';
  const stage = STAGE_ICON[ev.stage] ?? '·';
  const tail = ev.status === 'start' ? '' : ev.elapsedMs != null ? ` (${(ev.elapsedMs / 1000).toFixed(1)}s)` : '';
  const where = ev.file ? ` ${ev.file}` : '';
  const count = ev.total ? ` [${ev.current ?? 0}/${ev.total}]` : '';
  const detail = ev.detail ? ` — ${ev.detail}` : '';
  const color = ev.status === 'error' ? '\x1b[31m' : ev.status === 'ok' ? '\x1b[32m' : '\x1b[36m';
  console.log(`  ${color}${icon} ${stage} ${ev.label}${where}${count}${tail}\x1b[0m${detail.length > 160 ? detail.slice(0, 160) + '…' : detail}`);
}

function printResult(
  plan: { projectName: string; platform: string; target: string; summary: string; pinout: { pin: string; signal: string }[]; modules: string[] },
  result: { outDir: string; skeletonCount: number; aiGeneratedCount: number; failedFiles: { path: string; error?: string }[]; elapsedMs: number; review?: { issues: { file: string; severity: string; description: string }[]; fixedFiles: unknown[] } | null },
  skeletonOnly: boolean,
  sessionId: string,
  attachmentCount: number,
  skillsUsed: { name: string }[],
  review: { issues: { file: string; severity: string; description: string }[]; fixedFiles: unknown[] } | null,
  verify?: import('../core/types.js').VerifyResult | null,
): void {
  const mode = skeletonOnly ? '骨架模式（未调用 LLM）' : 'AI 完整生成';
  console.log(`\n✔ 工程已生成：${plan.projectName}（${mode}）`);
  console.log(`  平台：${plan.platform}　目标：${plan.target}`);
  if (plan.modules.length) console.log(`  模块：${plan.modules.join(' / ')}`);
  if (plan.pinout.length) {
    console.log('  引脚：');
    for (const p of plan.pinout) console.log(`    ${p.pin} → ${p.signal}`);
  }
  if (skillsUsed.length) console.log(`  技能：${skillsUsed.map((s) => s.name).join(', ')}`);
  console.log(`  输出目录：${result.outDir}`);
  if (attachmentCount) console.log(`  附件：已带入上下文 ${attachmentCount} 个`);
  console.log(`  文件：骨架 ${result.skeletonCount} 个，AI 生成 ${result.aiGeneratedCount} 个，耗时 ${result.elapsedMs}ms`);
  if (review) {
    const high = review.issues.filter((i) => i.severity === 'high').length;
    const medium = review.issues.filter((i) => i.severity === 'medium').length;
    const low = review.issues.filter((i) => i.severity === 'low').length;
    console.log(`  审查：发现 ${review.issues.length} 个问题（高 ${high} / 中 ${medium} / 低 ${low}），已自动修复 ${review.fixedFiles.length} 个文件`);
    for (const i of review.issues.filter((x) => x.severity !== 'low').slice(0, 5)) {
      console.log(`    [${i.severity}] ${i.file}: ${i.description.slice(0, 80)}`);
    }
    if (review.issues.length > 5) console.log('    …');
  }
  if (verify) {
    if (!verify.attempted) {
      console.log(`  编译验证：未执行（${verify.reason ?? '本地工具链不可用'}）`);
    } else if (verify.ok) {
      const size = verify.artifactSize != null ? `，产物 ${verify.artifactSize} 字节` : '';
      console.log(`  编译验证：✅ 通过（${verify.command}，${(verify.elapsedMs / 1000).toFixed(1)}s${size}）`);
    } else {
      console.log(`  编译验证：❌ 失败（${verify.command}，退出码 ${verify.exitCode}）`);
      for (const e of verify.output.split(/\r?\n/).filter((l) => /error|错误|undefined reference|No such file/i.test(l)).slice(0, 6)) {
        console.log(`    ${e.trim()}`);
      }
    }
    if (verify.fixAttempts?.length) {
      console.log(`  自动修复：${verify.fixAttempts.length} 轮${verify.ok ? '（最终编译通过）' : '（仍未通过）'}`);
      for (const a of verify.fixAttempts) {
        const files = a.changedFiles.length ? a.changedFiles.join(', ') : '无有效改动';
        console.log(`    第 ${a.round} 轮：${files} → ${a.ok ? '✅ 通过' : '❌ 仍失败'}`);
      }
    }
  }
  console.log(`  会话 id：${sessionId}（用 --session ${sessionId} 可在此工程上继续迭代）`);
  if (result.failedFiles.length) {
    console.log(`  警告：${result.failedFiles.length} 个文件生成失败`);
    for (const f of result.failedFiles) console.log(`    - ${f.path}: ${f.error ?? ''}`);
  }
}

program.parse();
