import { existsSync, mkdirSync, copyFileSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** 技能来源：随包内置 / 用户全局（~/.embedforge/skills）/ 工程本地（<工程>/.embedforge/skills） */
export type SkillSource = 'builtin' | 'user' | 'project';

const SOURCE_LABEL: Record<SkillSource, string> = { builtin: '内置', user: '用户', project: '工程' };

/** 一个技能：资深嵌入式工程师的领域知识模块（Markdown + front-matter） */
export interface Skill {
  /** 唯一标识（front-matter name 或文件名） */
  name: string;
  /** 一句话描述 */
  description: string;
  /** 触发关键词（与需求/规划做匹配，小写） */
  triggers: string[];
  /** Markdown 正文（注入 prompt 的知识内容） */
  content: string;
  source: SkillSource;
  /** 磁盘路径 */
  filePath?: string;
}

/** 技能校验问题 */
export interface SkillIssue {
  name: string;
  source: SkillSource;
  level: 'error' | 'warn' | 'info';
  message: string;
}

/** 技能名规范：小写字母/数字/连字符，2~64 位 */
export const SKILL_NAME_RE = /^[a-z0-9][a-z0-9-]{1,63}$/;
/** 单个技能正文上限（字节），防止 Agent 写入超长内容把后续上下文撑爆 */
export const MAX_SKILL_BYTES = 64 * 1024;
/** 整段注入 prompt 时建议的正文上限（超出会被 check 标记为偏大） */
const INJECT_SOFT_LIMIT = 24 * 1024;

/** 内置技能目录（dist/core → 工程根 skills/；npm 包同理） */
const BUILTIN_SKILLS_DIR = fileURLToPath(new URL('../../skills/', import.meta.url));

/** 用户自定义技能目录（~/.embedforge/skills） */
export function userSkillsDir(): string {
  return join(homedir(), '.embedforge', 'skills');
}

/** 工程本地技能目录（<工程>/.embedforge/skills）：Agent 沉淀的技能默认落在这里，随工程走 */
export function projectSkillsDir(projectDir: string): string {
  return join(projectDir, '.embedforge', 'skills');
}

/** 来源的中文标签 */
export function skillSourceLabel(source: SkillSource): string {
  return SOURCE_LABEL[source] ?? source;
}

/**
 * 解析技能 Markdown：front-matter（--- 包裹的 name/description/triggers）+ 正文。
 * front-matter 缺失时用文件名与首行兜底，保证随手丢进来的 md 也能当技能用。
 */
export function parseSkill(raw: string, source: SkillSource, filePath: string): Skill {
  const fallbackName = filePath.split(/[\\/]/).pop()!.replace(/\.md$/i, '');
  const fm = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  if (!fm) {
    const firstLine = raw.split(/\r?\n/).find((l) => l.trim().startsWith('#'))
      ?? raw.split(/\r?\n/).find((l) => l.trim()) ?? fallbackName;
    return {
      name: fallbackName,
      description: firstLine.replace(/^#+\s*/, '').trim().slice(0, 80),
      triggers: [fallbackName.toLowerCase()],
      content: raw.trim(),
      source,
      filePath,
    };
  }
  const meta: Record<string, string> = {};
  for (const line of fm[1].split(/\r?\n/)) {
    const m = line.match(/^(\w[\w-]*)\s*:\s*(.*)$/);
    if (m) meta[m[1].toLowerCase()] = m[2].trim();
  }
  const triggers = (meta.triggers ?? '')
    .split(/[,，;；]/)
    .map((t) => t.trim().toLowerCase())
    .filter(Boolean);
  return {
    name: meta.name || fallbackName,
    description: meta.description || '',
    triggers: triggers.length ? triggers : [fallbackName.toLowerCase()],
    content: raw.slice(fm[0].length).trim(),
    source,
    filePath,
  };
}

/** 把 name/description/triggers/content 序列化成可落盘的技能 Markdown（与 parseSkill 互逆） */
export function formatSkill(input: { name: string; description: string; triggers: string[]; content: string }): string {
  const oneLine = (s: string) => s.replace(/\s*\r?\n\s*/g, ' ').trim();
  return [
    '---',
    `name: ${input.name}`,
    `description: ${oneLine(input.description)}`,
    `triggers: ${input.triggers.join(', ')}`,
    '---',
    '',
    input.content.trim(),
    '',
  ].join('\n');
}

function loadSkillsFromDir(dir: string, source: SkillSource): Skill[] {
  if (!existsSync(dir)) return [];
  const skills: Skill[] = [];
  for (const f of readdirSync(dir).sort()) {
    if (!f.toLowerCase().endsWith('.md')) continue;
    const filePath = join(dir, f);
    try {
      skills.push(parseSkill(readFileSync(filePath, 'utf8'), source, filePath));
    } catch {
      // 单个技能文件损坏不影响其余技能
    }
  }
  return skills;
}

/** 仅加载某个工程的本地技能 */
export function loadProjectSkills(projectDir: string): Skill[] {
  return loadSkillsFromDir(projectSkillsDir(projectDir), 'project');
}

/** 按优先级合并多层技能：先出现的层优先，同名只保留最高优先级的一份 */
export function mergeSkills(layers: Skill[][]): Skill[] {
  const seen = new Set<string>();
  const out: Skill[] = [];
  for (const layer of layers) {
    for (const s of layer) {
      const key = s.name.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(s);
    }
  }
  return out;
}

/**
 * 加载全部技能：工程本地 > 用户自定义 > 内置（同名时高优先级覆盖）。
 * 未显式传 projectDir 时取当前目录，这样在工程目录里运行 generate 也会带上 Agent 沉淀的技能。
 */
export function loadAllSkills(
  builtinDir = BUILTIN_SKILLS_DIR,
  userDir = userSkillsDir(),
  projectDir: string | null = process.cwd(),
): Skill[] {
  return mergeSkills([
    projectDir ? loadProjectSkills(projectDir) : [],
    loadSkillsFromDir(userDir, 'user'),
    loadSkillsFromDir(builtinDir, 'builtin'),
  ]);
}

/**
 * 按需求/规划匹配技能：统计触发词命中数，返回命中最多的前 limit 个。
 * forceSkills 中的技能无论是否命中都强制带上。
 */
export function matchSkills(
  requirement: string,
  skills: Skill[],
  opts: { planText?: string; limit?: number; forceSkills?: string[] } = {},
): Skill[] {
  const haystack = `${requirement} ${opts.planText ?? ''}`.toLowerCase();
  const scored = skills
    .map((s) => ({
      skill: s,
      score: s.triggers.reduce((n, t) => n + (t && haystack.includes(t) ? 1 : 0), 0),
    }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, opts.limit ?? 4)
    .map((x) => x.skill);

  const picked = [...scored];
  for (const name of opts.forceSkills ?? []) {
    const target = name.toLowerCase();
    const hit = skills.find((s) => s.name.toLowerCase() === target);
    if (hit && !picked.includes(hit)) picked.push(hit);
  }
  return picked;
}

/** 把技能正文按二级标题（## ）切分成节，供 Agent 只读需要的那一节 */
export function skillSections(skill: Pick<Skill, 'content'>): { heading: string; body: string }[] {
  const sections: { heading: string; body: string }[] = [];
  const pre: string[] = [];
  let cur: { heading: string; body: string } | undefined;
  for (const line of skill.content.split(/\r?\n/)) {
    const m = line.match(/^##\s+(.+?)\s*$/);
    if (m) {
      cur = { heading: m[1], body: '' };
      sections.push(cur);
    } else if (cur) {
      cur.body += `${line}\n`;
    } else {
      pre.push(line);
    }
  }
  if (pre.join('').trim()) sections.unshift({ heading: '概述', body: `${pre.join('\n').trim()}\n` });
  return sections.map((s) => ({ heading: s.heading, body: s.body.trim() }));
}

/** 把单个技能渲染成给模型看的文本 */
export function renderSkill(skill: Skill, section?: string): string {
  const head = `# 技能：${skill.name}（${skillSourceLabel(skill.source)}）\n${skill.description}\n`;
  if (!section) return `${head}\n${skill.content}`;
  const secs = skillSections(skill);
  const want = section.trim().toLowerCase();
  const hit = secs.find((s) => s.heading.toLowerCase() === want)
    ?? secs.find((s) => s.heading.toLowerCase().includes(want));
  if (!hit) {
    return `${head}\n未找到章节「${section}」。可用章节：${secs.map((s) => s.heading).join(' / ')}`;
  }
  return `${head}\n## ${hit.heading}\n${hit.body}`;
}

/**
 * 技能检索（供 Agent 的 list_skills 工具使用）：
 * 按名称 / 触发词 / 描述与查询词的命中情况打分，query 为空时按名称顺序返回全部。
 */
export function searchSkills(skills: Skill[], query = '', limit = 20): Skill[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...skills].sort((a, b) => a.name.localeCompare(b.name)).slice(0, limit);
  const tokens = q.match(/[a-z0-9][a-z0-9_-]*|[\u4e00-\u9fa5]+/g) ?? [q];
  return skills
    .map((s) => {
      let score = 0;
      for (const t of tokens) {
        if (s.name.toLowerCase().includes(t)) score += 4;
        if (s.triggers.some((tr) => tr.includes(t) || t.includes(tr))) score += 2;
        if (s.description.toLowerCase().includes(t)) score += 1;
      }
      return { skill: s, score };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || a.skill.name.localeCompare(b.skill.name))
    .slice(0, limit)
    .map((x) => x.skill);
}

/** 把匹配到的技能拼成可注入 system prompt 的知识块 */
export function buildSkillsContext(matched: Skill[]): string {
  if (!matched.length) return '';
  const blocks = matched.map(
    (s) => `### 技能：${s.name}（${skillSourceLabel(s.source)}）\n${s.content}`,
  );
  return `\n\n【专业知识模块 · 生成代码时必须遵循其中的时序参数、电气约束与代码规范；与默认假设冲突时以本模块为准】\n${blocks.join('\n\n')}`;
}

/**
 * 技能库索引（只含名称/来源/描述/触发词，不含正文）：
 * 注入 system prompt 让 Agent 知道有哪些技能可按需读取。
 */
export function buildSkillsIndex(skills: Skill[], opts: { exclude?: string[] } = {}): string {
  const skip = new Set((opts.exclude ?? []).map((n) => n.toLowerCase()));
  const rest = skills.filter((s) => !skip.has(s.name.toLowerCase()));
  if (!rest.length) return '';
  const lines = rest.map(
    (s) => `- ${s.name}［${skillSourceLabel(s.source)}］${s.description}（触发：${s.triggers.slice(0, 6).join(', ')}）`,
  );
  return `\n\n【技能库索引 · 共 ${rest.length} 个未加载的技能】任务涉及以下领域时，动手前先用 read_skill 读取对应技能（可用 section 参数只读某一节），其中的时序参数、电气约束与代码规范必须遵循：\n${lines.join('\n')}`;
}

/** 校验技能名是否合法，返回错误文案（合法返回 null） */
export function validateSkillName(name: string): string | null {
  if (typeof name !== 'string' || !SKILL_NAME_RE.test(name.trim())) {
    return `技能名不合法：${name}（只允许小写字母、数字、连字符，2~64 位，如 stm32-i2c-notes）`;
  }
  return null;
}

/**
 * 写入一个技能文件（Agent 沉淀经验 / CLI 安装共用）。
 * 不校验是否覆盖内置技能——由调用方按场景决定（Agent 工具会拒绝覆盖内置名）。
 */
export function saveSkill(
  input: { name: string; description: string; triggers?: string[]; content: string },
  dir: string,
): { skill: Skill; filePath: string; overwritten: boolean } {
  const err = validateSkillName(input.name);
  if (err) throw new Error(err);
  const name = input.name.trim();
  const content = (input.content ?? '').trim();
  if (!content) throw new Error('技能正文不能为空');
  if (Buffer.byteLength(content, 'utf8') > MAX_SKILL_BYTES) {
    throw new Error(`技能正文超过 ${MAX_SKILL_BYTES / 1024}KB 上限`);
  }
  const triggers = [...new Set((input.triggers ?? [name])
    .map((t) => String(t).trim().toLowerCase().replace(/\s+/g, '-'))
    .filter((t) => t && t.length <= 32))].slice(0, 16);
  if (!triggers.length) triggers.push(name);

  mkdirSync(dir, { recursive: true });
  const filePath = join(dir, `${name}.md`);
  const overwritten = existsSync(filePath);
  writeFileSync(filePath, formatSkill({ name, description: input.description ?? '', triggers, content }), 'utf8');
  // 写完立刻回读解析，保证落盘格式与解析器互逆
  const skill = parseSkill(readFileSync(filePath, 'utf8'), 'user', filePath);
  return { skill, filePath, overwritten };
}

/** 删除一个用户技能（内置技能不可删；返回是否真的删了） */
export function removeSkill(name: string, userDir = userSkillsDir()): boolean {
  const err = validateSkillName(name);
  if (err) throw new Error(err);
  const filePath = join(userDir, `${name}.md`);
  if (!existsSync(filePath)) return false;
  unlinkSync(filePath);
  return true;
}

/** 对技能库做体检：覆盖关系、缺描述/触发词、正文过短或过大 */
export function checkSkills(skills: Skill[]): SkillIssue[] {
  const issues: SkillIssue[] = [];
  const order: Record<SkillSource, number> = { project: 0, user: 1, builtin: 2 };
  const bySource = { project: new Map<string, Skill[]>(), user: new Map<string, Skill[]>(), builtin: new Map<string, Skill[]>() };
  for (const s of skills) {
    const key = s.name.toLowerCase();
    // 来源缺失（手工构造的对象）按用户技能处理，避免体检时直接崩溃
    const src: SkillSource = bySource[s.source] ? s.source : 'user';
    bySource[src].set(key, [...(bySource[src].get(key) ?? []), { ...s, source: src }]);
  }
  for (const [key, list] of bySource.project) {
    if (bySource.user.has(key) || bySource.builtin.has(key)) {
      issues.push({ name: list[0].name, source: 'project', level: 'info', message: '工程技能覆盖了同名的用户/内置技能' });
    }
  }
  for (const [key, list] of bySource.user) {
    if (bySource.builtin.has(key)) {
      issues.push({ name: list[0].name, source: 'user', level: 'info', message: '用户技能覆盖了同名的内置技能' });
    }
  }
  for (const s of skills) {
    const src: SkillSource = bySource[s.source] ? s.source : 'user';
    if (!SKILL_NAME_RE.test(s.name)) {
      issues.push({ name: s.name, source: src, level: 'warn', message: '技能名不规范（建议小写字母/数字/连字符）' });
    }
    if (!s.description.trim()) {
      issues.push({ name: s.name, source: src, level: 'warn', message: '缺少 description，检索与自动匹配会变弱' });
    }
    if (!s.triggers.length || (s.triggers.length === 1 && s.triggers[0] === s.name.toLowerCase())) {
      issues.push({ name: s.name, source: src, level: 'warn', message: '缺少 triggers，只能靠技能名命中' });
    }
    const bytes = Buffer.byteLength(s.content, 'utf8');
    if (bytes < 40) {
      issues.push({ name: s.name, source: src, level: 'error', message: '正文过短，可能文件损坏' });
    } else if (bytes > INJECT_SOFT_LIMIT) {
      issues.push({ name: s.name, source: src, level: 'warn', message: `正文 ${(bytes / 1024).toFixed(1)}KB，整段注入会占用较多上下文` });
    }
  }
  return issues.sort((a, b) => order[a.source] - order[b.source]);
}

/** 安装技能：把一个 .md 文件复制到用户技能目录 */
export function installSkill(srcPath: string, userDir = userSkillsDir()): { name: string; dir: string } {
  if (!srcPath.toLowerCase().endsWith('.md')) {
    throw new Error(`技能文件必须是 .md 格式: ${srcPath}`);
  }
  if (!existsSync(srcPath)) throw new Error(`文件不存在: ${srcPath}`);
  mkdirSync(userDir, { recursive: true });
  const name = srcPath.split(/[\\/]/).pop()!;
  copyFileSync(srcPath, join(userDir, name));
  // 安装后立即解析一次，尽早暴露格式问题
  parseSkill(readFileSync(join(userDir, name), 'utf8'), 'user', join(userDir, name));
  return { name: name.replace(/\.md$/i, ''), dir: userDir };
}
