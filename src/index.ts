import { resolve } from 'node:path';
import { exec } from 'node:child_process';
import {
  SessionStore,
  buildMemoryBrief,
  buildTextContext,
  recordCodeSnapshot,
  recordTurn,
} from './core/context.js';
import { generateProject } from './core/generator.js';
import { LlmClient, LlmError } from './core/llm.js';
import { detectPlatform, detectTarget, normalizeBuildSystem, planProject } from './core/planner.js';
import { reviewGeneratedProject } from './core/reviewer.js';
import {
  buildSkillsContext,
  installSkill,
  loadAllSkills,
  matchSkills,
  parseSkill,
  userSkillsDir,
} from './core/skills.js';
import { PLATFORM_LIST, defaultBuildSystem, detectDrivers, getPlatform } from './core/templates.js';
import type {
  AgentRunResult,
  Attachment,
  GenerateResult,
  LlmConfig,
  PlatformId,
  ProgressHandler,
  ProjectPlan,
  ReviewResult,
  SessionMemory,
} from './core/types.js';
import type { Skill } from './core/skills.js';
import { writeProject } from './core/writer.js';
import { verifyAndFix, extractFailingFiles, MAX_FIX_ROUNDS } from './core/fixer.js';
import type { VerifyResult } from './core/verify.js';
import { runAgentTask } from './core/agent.js';

export * from './core/types.js';
export { LlmClient, LlmError } from './core/llm.js';
export { planProject, fallbackPlan, defaultBuildSystem } from './core/planner.js';
export { generateProject, cleanCode } from './core/generator.js';
export { writeProject } from './core/writer.js';
export { reviewGeneratedProject } from './core/reviewer.js';
export { verifyAndFix, extractFailingFiles, MAX_FIX_ROUNDS } from './core/fixer.js';
export {
  runAgentTask,
  ProjectTools,
  safeJoin,
  AgentError,
} from './core/agent.js';
export {
  loadAllSkills,
  loadProjectSkills,
  projectSkillsDir,
  mergeSkills,
  matchSkills,
  buildSkillsContext,
  buildSkillsIndex,
  searchSkills,
  skillSections,
  installSkill,
  removeSkill,
  saveSkill,
  checkSkills,
  parseSkill,
  userSkillsDir,
  skillSourceLabel,
} from './core/skills.js';
export { PLATFORM_LIST, PLATFORM_TEMPLATES, getPlatform } from './core/templates.js';
export {
  SessionStore,
  loadAttachmentFromPath,
  attachmentFromContent,
  buildUserMessage,
  buildTextContext,
  buildMemoryBrief,
  recordTurn,
} from './core/context.js';

export interface GenerateOptions {
  /** 输出目录（相对当前工作目录） */
  outDir?: string;
  /** 强制指定平台（跳过 LLM 平台推断） */
  platform?: string;
  /** 构建系统：make / cmake / keil / platformio（默认 make，仅 STM32 支持全部四种） */
  buildSystem?: string;
  /** 关闭 LLM：仅生成骨架工程 */
  skeletonOnly?: boolean;
  /** 上传的附件（文本文件 / 图片） */
  attachments?: Attachment[];
  /** 续接已有会话 id（多轮记忆）；不传则新建会话 */
  sessionId?: string;
  /** 会话记忆存储目录 */
  sessionStoreDir?: string;
  /** 技能白名单：仅使用这些技能（按 name）；不传则按需求自动匹配全部内置技能 */
  skills?: string[];
  /** 禁用所有技能（小项目省 token，不传则默认启用自动匹配） */
  noSkills?: boolean;
  /** 关闭资深工程师代码审查（默认开启） */
  noReview?: boolean;
  /** 模型上下文窗口（token）；决定会话记忆能带多少轮历史，默认取模型配置值 */
  contextTokens?: number;
  /** 写出工程后尝试本地编译验证（默认关闭；工具链缺失时自动跳过） */
  verify?: boolean;
  /** 编译验证超时（毫秒，默认 300000） */
  verifyTimeoutMs?: number;
  /** 编译失败后自动修复的最大轮数（默认 2；0 关闭自动修复） */
  maxFixRounds?: number;
  /** 各阶段进度回调（Web 端经 SSE 推送，CLI 端可选回显） */
  onProgress?: ProgressHandler;
  /** 取消信号：abort 后不再发起 LLM 请求、未开始的文件不再排队，本轮以「生成已取消」结束 */
  signal?: AbortSignal;
}

export interface RunResult {
  plan: ProjectPlan;
  result: GenerateResult;
  skeletonOnly: boolean;
  session: SessionMemory;
  /** 本次注入的专家技能 */
  skillsUsed: Skill[];
  /** 代码审查结果（未启用或失败时为 null） */
  review: ReviewResult | null;
  /** 工程输出目录绝对路径 */
  outDir: string;
  /** 编译验证结果（未启用时为 null） */
  verify: VerifyResult | null;
}

const DEFAULT_OUT_DIR = './generated';

/** EmbedForge 顶层入口：需求（+附件+记忆+技能）→ 规划 → 生成 → 审查 → 写入 */
export async function runEmbedForge(
  requirement: string,
  llm: LlmConfig,
  opts: GenerateOptions = {},
): Promise<RunResult> {
  const started = Date.now();
  const onProgress = opts.onProgress;
  const emit: ProgressHandler = (ev) => {
    try {
      onProgress?.(ev);
    } catch {
      /* 进度回调异常不影响主流程 */
    }
  };
  const client = new LlmClient(llm);
  if (opts.signal) client.signal = opts.signal;
  const attachments = opts.attachments ?? [];
  const noSkills = !!opts.noSkills;
  const skillWhitelist = opts.skills ?? [];

  emit({ stage: 'planning', status: 'start', label: '解析需求 · 工程规划' });

  // 会话记忆：续接已有会话或新建
  const store = new SessionStore(opts.sessionStoreDir);
  let session = (opts.sessionId && store.load(opts.sessionId)) || store.create();
  // 上下文窗口：CLI 显式指定 > 会话记录 > 模型配置默认值
  if (opts.contextTokens) session.contextTokens = opts.contextTokens;
  const contextTokens = session.contextTokens ?? client.contextTokens;
  const memoryBrief = buildMemoryBrief(session, { contextTokens });
  // 代码生成阶段的额外上下文（文本附件 + 历史；图片只在规划阶段发送）
  const extraContext = buildTextContext(attachments) + memoryBrief;

  const allSkills = loadAllSkills();
  // 技能池过滤：noSkills 清空；白名单则只保留指定技能
  const availableSkills = noSkills
    ? []
    : skillWhitelist.length
      ? allSkills.filter((s) => skillWhitelist.includes(s.name))
      : allSkills;
  const skeletonOnly = !!opts.skeletonOnly;
  const preMatched = skeletonOnly ? [] : matchSkills(requirement, availableSkills, { forceSkills: [] });

  let plan: ProjectPlan;
  const planStarted = Date.now();
  if (skeletonOnly) {
    // 未显式指定平台时按需求关键词推断（与规则回退同一套规则），避免一律落到 generic-c
    const hint = (opts.platform ?? '').trim().toLowerCase();
    const platform = (hint && getPlatform(hint) ? hint : detectPlatform(requirement)) as PlatformId;
    if (!getPlatform(platform)) throw new Error(`不支持的平台: ${platform}`);
    const target = detectTarget(requirement);
    plan = {
      projectName: sanitizeDirName(`${target === '未指定' ? 'embedded' : target}-skeleton`),
      platform,
      target,
      summary: requirement,
      modules: [],
      pinout: [],
      files: [],
      drivers: platform === 'stm32' ? detectDrivers(requirement) : [],
      buildSystem: defaultBuildSystem(platform),
    };
  } else {
    plan = await planProject(client, requirement, opts.platform, {
      attachments,
      memoryBrief,
      skillsBrief: buildSkillsContext(preMatched),
    });
  }
  emit({
    stage: 'planning',
    status: 'ok',
    label: '工程规划完成',
    detail: `${plan.projectName} · ${plan.platform} · ${plan.target} · ${plan.files.length} 个源文件`,
    elapsedMs: Date.now() - planStarted,
  });

  // 规划后再匹配一次（modules/pinout 信息更充分），强制注入的技能始终生效
  const planText = `${plan.summary} ${plan.modules.join(' ')} ${plan.platform}`;
  const matchedSkills = skeletonOnly
    ? []
    : matchSkills(requirement, availableSkills, { planText, forceSkills: [] });
  const skillsContext = buildSkillsContext(matchedSkills);

  // 用户指定构建系统则覆盖；平台不支持该构建系统时回退到平台默认值
  if (opts.buildSystem) {
    plan.buildSystem = normalizeBuildSystem(plan.platform, opts.buildSystem);
  }

  emit({ stage: 'generating', status: 'start', label: '生成源码', detail: `AI 文件 ${plan.files.length} 个` });
  const genStarted = Date.now();
  const generated = await generateProject(client, plan, extraContext, skillsContext, (ev) => emit(ev));
  const aiFailed = generated.files.filter((f) => f.status === 'error').length;
  emit({
    stage: 'generating',
    status: aiFailed ? 'error' : 'ok',
    label: aiFailed ? `源码生成完成（${aiFailed} 个失败）` : '源码生成完成',
    detail: `骨架 ${generated.skeletonCount} · AI ${generated.aiGeneratedCount}${aiFailed ? ` · 失败 ${aiFailed}` : ''}`,
    elapsedMs: Date.now() - genStarted,
  });

  // 资深工程师代码审查：发现问题自动回写修复
  let review: ReviewResult | null = null;
  if (!skeletonOnly && !opts.noReview) {
    const reviewStarted = Date.now();
    emit({ stage: 'reviewing', status: 'start', label: '资深工程师代码审查' });
    review = await reviewGeneratedProject(client, plan, generated.files, buildTextContext(attachments));
    if (review?.fixedFiles.length) {
      for (const fixed of review.fixedFiles) {
        const target = generated.files.find((f) => f.path === fixed.path && f.status === 'ok');
        if (target) target.content = fixed.content;
      }
    }
    emit({
      stage: 'reviewing',
      status: 'ok',
      label: review ? `审查完成 · 发现 ${review.issues.length} 个问题` : '审查跳过',
      detail: review
        ? `高 ${review.issues.filter((i) => i.severity === 'high').length} / 中 ${review.issues.filter((i) => i.severity === 'medium').length} / 低 ${review.issues.filter((i) => i.severity === 'low').length} · 自动修复 ${review.fixedFiles.length} 个文件`
        : '模型未返回有效审查结果',
      elapsedMs: Date.now() - reviewStarted,
    });
  }

  // 输出目录：显式 --out > 续接会话记录的目录（多轮迭代写回同一工程）> 默认 ./generated
  const outDir = resolve(opts.outDir ?? session.outDir ?? DEFAULT_OUT_DIR);

  // 先写盘（编译验证需要真实文件），验证结果之后回填进 README
  emit({ stage: 'writing', status: 'start', label: '写入工程', detail: outDir });
  let written = writeProject(outDir, plan, generated.files, review);

  // 编译验证 + 失败自动修复闭环：确认写出的源码能在本地工具链下真正编过
  // （工具链缺失则跳过，不算失败；修复只改应用层文件，厂商库不动）
  let verify: VerifyResult | null = null;
  if (opts.verify) {
    verify = await verifyAndFix(client, outDir, plan, generated.files, {
      timeoutMs: opts.verifyTimeoutMs,
      maxRounds: skeletonOnly ? 0 : opts.maxFixRounds,
      onProgress: emit,
    });
    if (verify.attempted) {
      // 重写 README，把编译结论（含自动修复记录）写进工程（再次写盘不改动源码，只更新 README）
      written = writeProject(outDir, plan, generated.files, review, verify);
    }
  }
  emit({ stage: 'writing', status: 'ok', label: '工程已写入', detail: written.outDir });

  // 记录本轮到记忆并持久化（含最近一次源码快照，供下一轮迭代时参照真实实现）
  recordTurn(session, requirement, plan, attachments.map((a) => a.name));
  // 快照预算：占上下文的一小部分，避免把整个工程塞进每轮请求
  recordCodeSnapshot(session, generated.files, Math.floor(contextTokens * 0.12) * 3);
  if (verify) session.lastVerify = verify;
  // 记绝对路径：Web/CLI 续接会话时工作目录可能不同，相对路径会写错位置
  session.outDir = outDir;
  session = store.save(session);

  const failedFiles = generated.files.filter((f) => f.status === 'error');
  const result: GenerateResult = {
    projectName: plan.projectName,
    platform: plan.platform,
    target: plan.target,
    outDir: written.outDir,
    files: generated.files,
    skeletonCount: generated.skeletonCount,
    aiGeneratedCount: generated.aiGeneratedCount,
    failedFiles,
    elapsedMs: Date.now() - started,
    review,
    verify,
  };
  emit({
    stage: 'done',
    status: 'ok',
    label: '完成',
    detail: `${plan.projectName} · ${result.files.length} 个文件${verify?.ok ? ' · 编译通过' : ''}`,
    elapsedMs: Date.now() - started,
  });
  return { plan, result, skeletonOnly, session, skillsUsed: matchedSkills, review, outDir, verify };
}

function sanitizeDirName(name: string): string {
  const clean = name.toLowerCase().replace(/[^a-z0-9一-龥-]+/g, '-').replace(/^-+|-+$/g, '');
  return clean || 'embedded-project';
}

/**
 * 跨平台打开文件夹（Windows 资源管理器 / macOS Finder / Linux xdg-open）。
 * 失败时静默忽略（无头环境/CI 不影响主流程）。
 */
export function openFolder(dir: string): void {
  // CI 等无桌面环境：没有可打开的文件管理器，直接跳过（本地使用照常自动弹出）
  if (process.env.CI) return;
  try {
    const cmd =
      process.platform === 'win32'
        ? `explorer "${dir}"`
        : process.platform === 'darwin'
          ? `open "${dir}"`
          : `xdg-open "${dir}"`;
    exec(cmd, () => { /* 忽略结果 */ });
  } catch {
    /* 忽略 */
  }
}
