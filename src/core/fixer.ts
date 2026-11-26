import { readFileSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, relative } from 'node:path';
import type { LlmClient } from './llm.js';
import type { FixAttempt, GeneratedFileResult, ProgressHandler, ProjectPlan, VerifyResult } from './types.js';
import { extractErrors, verifyProject } from './verify.js';

/** 编译失败后最多自动修复几轮 */
export const MAX_FIX_ROUNDS = 2;
/** 送入修复提示的单个文件上限（字符） */
const MAX_FILE_CHARS = 24 * 1024;
/** 送入修复提示的文件总上限（字符） */
const MAX_TOTAL_CHARS = 80 * 1024;

const FIX_SYSTEM_PROMPT = `你是一名有 10 年以上 ARM/MCU 量产项目经验的资深嵌入式软件工程师。刚生成的工程在本地交叉编译失败，请根据编译器错误输出修复源码。

修复规则：
1. 严格按错误信息定位（文件:行:列、符号名、类型），只改确有必要的文件，输出修复后的**完整文件内容**（不是补丁或片段）。
2. 不改变功能与对外接口；不要重写无关代码；不要删除用户业务逻辑。
3. 常见原因：缺少 #include / include 路径错误、函数声明与定义不一致、HAL 版本 API 差异、变量未声明或类型不匹配、头文件 include guard 冲突、链接脚本未包含新文件、Makefile/CMake 源文件清单遗漏。
4. 若错误来自不应修改的文件（Drivers/、CMSIS、启动文件、链接脚本），不要修改它们，而是调整**应用层代码**去适配（例如补 #include "main.h"、改用当前 HAL 版本存在的函数、修正 extern 声明）。
5. 修复后代码要能通过严格技术评审：返回值检查、超时、ISR 安全、无魔数。

严格输出以下 JSON（不要输出任何多余文字）：
{
  "fixedFiles": [{"path": "相对工程根目录的文件路径", "content": "修复后的完整文件内容"}]
}`;

/** 把路径规整为相对工程根目录的正斜杠形式，便于与 plan.files 比对 */
function normalizeRel(p: string): string {
  let s = p.replace(/\\/g, '/').trim();
  while (s.startsWith('./')) s = s.slice(2);
  while (s.startsWith('../')) s = s.slice(3);
  return s.replace(/\/{2,}/g, '/');
}

/**
 * 从编译器输出中解析出报错的源文件路径（去重、按出现顺序）。
 *
 * 兼容三种常见形态：
 * - make 在工程根目录编译：`Core/Src/app.c:31:9: error: ...`
 * - make 在 build/ 子目录编译：`../Core/Src/app.c:31:9: error: ...`
 * - CMake 用绝对路径：`/home/x/proj/Core/Src/app.c:31:9: error: ...`
 */
export function extractFailingFiles(output: string, projectDir?: string): string[] {
  const re = /((?:[A-Za-z]:[\\/]|\/|\.\.?\/)?[\w.\-\/\\]+?\.(?:c|h|cpp|hpp|cc|cxx|s|S)):\d+(?::\d+)?:\s*(?:fatal error|error)/g;
  const found: string[] = [];
  const root = projectDir ? projectDir.replace(/\\/g, '/').replace(/\/+$/, '') : '';
  let m: RegExpExecArray | null;
  while ((m = re.exec(output))) {
    let p = m[1].replace(/\\/g, '/');
    if (root && p.startsWith(root + '/')) p = p.slice(root.length + 1);
    p = normalizeRel(p);
    if (p && !found.includes(p)) found.push(p);
  }
  return found;
}

/** 清洗模型输出：去除代码围栏 */
function stripFence(raw: string): string {
  const t = raw.trim();
  const m = t.match(/^```[a-zA-Z0-9-]*\n([\s\S]*?)\n```$/);
  return (m ? m[1] : t).trimEnd() + '\n';
}

/** 把工程内相对路径安全解析为绝对路径（拒绝越出工程目录） */
function safeResolve(projectDir: string, rel: string): string | null {
  const r = normalizeRel(rel);
  if (!r || isAbsolute(r) || /^[a-zA-Z]:\//.test(r)) return null;
  const abs = join(projectDir, r);
  const back = relative(projectDir, abs);
  if (back.startsWith('..') || isAbsolute(back)) return null;
  return abs;
}

export interface FixOptions {
  /** 最多修复轮数（默认 2；传 0 关闭自动修复，只做一次编译） */
  maxRounds?: number;
  /** 每次编译的超时（毫秒） */
  timeoutMs?: number;
  onProgress?: ProgressHandler;
}

/** 请求 LLM 修复指定文件；返回解析成功的修复列表（失败返回空数组） */
async function requestFix(
  client: LlmClient,
  plan: ProjectPlan,
  dumps: { path: string; content: string }[],
  errors: string[],
): Promise<{ path: string; content: string }[]> {
  const planBrief = [
    `平台: ${plan.platform}　芯片: ${plan.target}　构建: ${plan.buildSystem}`,
    `模块: ${plan.modules.join('、')}`,
  ].join('\n');

  const user = [
    `【工程规划】\n${planBrief}`,
    `\n【编译器错误输出（截取）】\n\`\`\`text\n${errors.join('\n')}\n\`\`\``,
    `\n【待修复的源文件（当前内容）】\n${dumps.map((d) => `===== ${d.path} =====\n${d.content}`).join('\n\n')}`,
    `\n请修复使工程能通过编译。只输出 JSON。`,
  ].join('\n');

  try {
    const parsed = await client.chatJson<{ fixedFiles?: { path?: string; content?: string }[] }>(
      [
        { role: 'system', content: FIX_SYSTEM_PROMPT },
        { role: 'user', content: user },
      ],
      { temperature: 0.1, maxTokens: 8000 },
    );
    return (parsed?.fixedFiles ?? [])
      .filter((f) => f && typeof f.path === 'string' && typeof f.content === 'string' && f.content.trim())
      .map((f) => ({ path: normalizeRel(f.path!), content: stripFence(f.content!) }));
  } catch {
    return [];
  }
}

/**
 * 编译验证 + 失败自动修复闭环。
 *
 * 流程：编译 → 若失败，解析报错文件 → 把错误与源码交给 LLM 修复 → 写盘 → 重新编译，
 * 最多 maxRounds 轮。只允许修改 plan.files 中的应用层文件，厂商库与构建脚本不会被改动。
 * 工具链缺失时直接返回（attempted=false），不触发修复。
 */
export async function verifyAndFix(
  client: LlmClient,
  projectDir: string,
  plan: ProjectPlan,
  /** 工程文件列表；修复成功的文件内容会就地更新，便于后续快照/README 引用 */
  files: GeneratedFileResult[],
  opts: FixOptions = {},
): Promise<VerifyResult> {
  const timeoutMs = opts.timeoutMs;
  const onProgress = opts.onProgress;
  const maxRounds = opts.maxRounds ?? MAX_FIX_ROUNDS;

  const started = Date.now();
  onProgress?.({ stage: 'verifying', status: 'start', label: '编译验证', detail: plan.buildSystem });
  let verify = verifyProject(projectDir, plan.buildSystem, { timeoutMs });
  onProgress?.({
    stage: 'verifying',
    status: !verify.attempted ? 'skip' : verify.ok ? 'ok' : 'error',
    label: !verify.attempted ? '编译验证跳过' : verify.ok ? '编译验证通过' : '编译验证失败',
    detail: verify.ok
      ? verify.artifactSize != null
        ? `${verify.command} · 产物 ${verify.artifactSize} 字节`
        : verify.command
      : verify.reason ?? extractErrors(verify.output, 1)[0],
    elapsedMs: Date.now() - started,
  });

  if (!verify.attempted || verify.ok || maxRounds <= 0) return verify;

  // 只允许改 AI 应用层文件；Drivers/ 启动文件/链接脚本/构建脚本一律不动
  const fixable = new Set(plan.files.map(normalizeRel));
  const attempts: FixAttempt[] = [];

  for (let round = 1; round <= maxRounds; round++) {
    const errors = extractErrors(verify.output, 12);
    let targets = extractFailingFiles(verify.output, projectDir).filter((f) => fixable.has(f));
    // 链接错误等无法定位到文件时，退回全部应用层文件（按预算截断）
    if (!targets.length) targets = [...fixable];

    // 从磁盘读取当前内容（writeProject 已落盘；上一轮修复也已写回）
    const dumps: { path: string; content: string }[] = [];
    let total = 0;
    for (const rel of targets) {
      const abs = safeResolve(projectDir, rel);
      if (!abs) continue;
      let content: string;
      try {
        content = readFileSync(abs, 'utf8');
      } catch {
        continue;
      }
      if (content.length > MAX_FILE_CHARS) content = content.slice(0, MAX_FILE_CHARS) + '\n…（截断）';
      if (total + content.length > MAX_TOTAL_CHARS) break;
      total += content.length;
      dumps.push({ path: rel, content });
    }
    if (!dumps.length) break;

    onProgress?.({
      stage: 'fixing',
      status: 'start',
      label: `自动修复 · 第 ${round}/${maxRounds} 轮`,
      detail: `${dumps.length} 个文件 · ${errors[0] ?? '编译错误'}`,
      current: round,
      total: maxRounds,
    });

    const fixStarted = Date.now();
    const fixed = (await requestFix(client, plan, dumps, errors)).filter((f) => fixable.has(f.path));
    if (!fixed.length) {
      attempts.push({ round, errors, changedFiles: [], ok: false });
      onProgress?.({
        stage: 'fixing', status: 'error', label: `第 ${round} 轮修复未产生有效改动`,
        detail: '模型未返回可用的修复文件', current: round, total: maxRounds, elapsedMs: Date.now() - fixStarted,
      });
      break;
    }

    // 写回磁盘，并同步更新内存中的文件列表（供快照与 README 使用）
    for (const f of fixed) {
      const abs = safeResolve(projectDir, f.path);
      if (!abs) continue;
      try {
        writeFileSync(abs, f.content, 'utf8');
      } catch {
        continue;
      }
      const target = files.find((x) => x.path === f.path && x.status === 'ok');
      if (target) target.content = f.content;
    }

    verify = verifyProject(projectDir, plan.buildSystem, { timeoutMs });
    const attempt: FixAttempt = { round, errors, changedFiles: fixed.map((f) => f.path), ok: verify.ok };
    attempts.push(attempt);

    onProgress?.({
      stage: 'fixing',
      status: verify.ok ? 'ok' : 'error',
      label: verify.ok ? `第 ${round} 轮修复后编译通过` : `第 ${round} 轮修复后仍失败`,
      detail: `修改 ${fixed.map((f) => f.path).join(', ')}` + (verify.ok ? '' : ` · ${extractErrors(verify.output, 1)[0] ?? ''}`),
      current: round,
      total: maxRounds,
      elapsedMs: Date.now() - fixStarted,
    });
    if (verify.ok) break;
  }

  verify.fixAttempts = attempts;
  return verify;
}
