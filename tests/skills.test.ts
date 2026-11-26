import { describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  buildSkillsContext,
  buildSkillsIndex,
  checkSkills,
  installSkill,
  loadAllSkills,
  matchSkills,
  mergeSkills,
  parseSkill,
  removeSkill,
  renderSkill,
  saveSkill,
  searchSkills,
  skillSections,
} from '../src/core/skills.js';

describe('parseSkill', () => {
  it('解析完整 front-matter', () => {
    const raw = `---
name: stm32-gpio
description: GPIO 要点
triggers: stm32, gpio, 时钟
---
# 正文内容
- 要点一`;
    const s = parseSkill(raw, 'builtin', '/x/stm32-gpio.md');
    expect(s.name).toBe('stm32-gpio');
    expect(s.description).toBe('GPIO 要点');
    expect(s.triggers).toEqual(['stm32', 'gpio', '时钟']);
    expect(s.content).toContain('要点一');
    expect(s.source).toBe('builtin');
  });

  it('front-matter 缺失时用文件名与首个标题兜底', () => {
    const s = parseSkill('# UART 调试技巧\n内容', 'user', '/x/uart-tips.md');
    expect(s.name).toBe('uart-tips');
    expect(s.description).toContain('UART 调试技巧');
    expect(s.content).toContain('内容');
  });
});

describe('matchSkills', () => {
  const skills = [
    { name: 'a-dht', triggers: ['dht11', '温湿度'], content: 'A', source: 'builtin' as const },
    { name: 'b-oled', triggers: ['oled'], content: 'B', source: 'builtin' as const },
    { name: 'c-stm32', triggers: ['stm32'], content: 'C', source: 'builtin' as const },
  ];

  it('按触发词命中并按得分排序', () => {
    const m = matchSkills('STM32 读取 DHT11 温湿度 OLED 显示', skills, { limit: 4 });
    const names = m.map((s) => s.name);
    expect(names).toContain('a-dht');
    expect(names).toContain('b-oled');
    expect(names).toContain('c-stm32');
    // dht11 + 温湿度 双命中应排最前
    expect(names[0]).toBe('a-dht');
  });

  it('无命中返回空数组', () => {
    expect(matchSkills('完全无关的需求 xyzzy', skills)).toEqual([]);
  });

  it('forceSkills 强制注入未命中的技能', () => {
    const m = matchSkills('无关需求', skills, { forceSkills: ['c-stm32'] });
    expect(m.map((s) => s.name)).toEqual(['c-stm32']);
  });

  it('limit 限制返回数量', () => {
    expect(matchSkills('stm32 dht11 oled', skills, { limit: 1 })).toHaveLength(1);
  });
});

describe('buildSkillsContext', () => {
  it('空数组返回空字符串', () => {
    expect(buildSkillsContext([])).toBe('');
  });

  it('拼接技能名与内容', () => {
    const ctx = buildSkillsContext([
      { name: 'demo', description: '', triggers: [], content: '知识正文', source: 'builtin' },
    ]);
    expect(ctx).toContain('demo');
    expect(ctx).toContain('知识正文');
  });
});

describe('installSkill', () => {
  it('复制 md 文件到用户技能目录并拒绝非 md', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'ef-skills-'));
    try {
      const src = join(tmp, 'my-skill.md');
      writeFileSync(src, '---\nname: my-skill\n---\n正文', 'utf8');
      const destDir = join(tmp, 'user-skills');
      const { name } = installSkill(src, destDir);
      expect(name).toBe('my-skill');

      const bad = join(tmp, 'not-skill.txt');
      writeFileSync(bad, 'x', 'utf8');
      expect(() => installSkill(bad, destDir)).toThrow(/\.md/);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});

describe('loadAllSkills（内置技能库）', () => {
  it('能加载仓库内置技能', () => {
    const skills = loadAllSkills();
    expect(skills.length).toBeGreaterThanOrEqual(8);
    const names = skills.map((s) => s.name);
    expect(names).toContain('sensor-dht11');
    expect(names).toContain('stm32-gpio-clock');
    expect(names).toContain('code-review-checklist');
    for (const s of skills) {
      expect(s.content.length).toBeGreaterThan(50);
      expect(s.triggers.length).toBeGreaterThan(0);
    }
  });
});

describe('技能库优先级（工程 > 用户 > 内置）', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'ef-skills-prio-'));
  const builtinDir = join(tmp, 'builtin');
  const userDir = join(tmp, 'user');
  const projectDir = join(tmp, 'proj');
  mkdirSync(builtinDir, { recursive: true });
  mkdirSync(userDir, { recursive: true });
  mkdirSync(projectDir, { recursive: true });
  mkdirSync(join(projectDir, '.embedforge', 'skills'), { recursive: true });
  writeFileSync(join(builtinDir, 'demo.md'), '---\nname: demo\ndescription: 内置版\n---\n内置正文内容', 'utf8');
  writeFileSync(join(userDir, 'demo.md'), '---\nname: demo\ndescription: 用户版\n---\n用户正文内容', 'utf8');
  writeFileSync(join(projectDir, '.embedforge', 'skills', 'demo.md'), '---\nname: demo\ndescription: 工程版\n---\n工程正文内容', 'utf8', { flag: 'w' });

  it('工程技能覆盖同名用户/内置技能，且只保留一份', () => {
    const all = loadAllSkills(builtinDir, userDir, projectDir);
    const demo = all.filter((s) => s.name === 'demo');
    expect(demo).toHaveLength(1);
    expect(demo[0].source).toBe('project');
    expect(demo[0].content).toContain('工程正文');
  });

  it('不传工程目录时只加载内置 + 用户', () => {
    const all = loadAllSkills(builtinDir, userDir, null);
    const demo = all.find((s) => s.name === 'demo');
    expect(demo?.source).toBe('user');
  });

  it('mergeSkills 先出现的层优先', () => {
    const a = { name: 'x', description: '', triggers: [], content: 'A', source: 'user' as const };
    const b = { name: 'X', description: '', triggers: [], content: 'B', source: 'builtin' as const };
    expect(mergeSkills([[a], [b]]).map((s) => s.content)).toEqual(['A']);
    expect(mergeSkills([[b], [a]]).map((s) => s.content)).toEqual(['B']);
  });
});

describe('saveSkill / removeSkill', () => {
  it('写入后可被解析回来，再次写入同名即更新', () => {
    const dir = join(mkdtempSync(join(tmpdir(), 'ef-skills-save-')), 'skills');
    const first = saveSkill(
      { name: 'stm32-i2c-notes', description: 'I2C 坑位记录\n换行会被压成空格', triggers: ['I2C', 'stm32', 'i2c'], content: '# 要点\n- 上拉电阻 4.7k\n' },
      dir,
    );
    expect(first.overwritten).toBe(false);
    expect(first.filePath.endsWith('stm32-i2c-notes.md')).toBe(true);
    expect(first.skill.triggers).toEqual(['i2c', 'stm32']);
    expect(first.skill.description).toBe('I2C 坑位记录 换行会被压成空格');
    expect(first.skill.content).toContain('上拉电阻 4.7k');

    const second = saveSkill({ name: 'stm32-i2c-notes', description: 'v2', content: '更新后的正文' }, dir);
    expect(second.overwritten).toBe(true);
    expect(parseSkill(readFileSync(second.filePath, 'utf8'), 'project', second.filePath).content).toContain('更新后的正文');

    expect(() => saveSkill({ name: 'Bad Name', description: '', content: 'x' }, dir)).toThrow(/技能名不合法/);
    expect(() => saveSkill({ name: 'ok-name', description: '', content: '   ' }, dir)).toThrow(/不能为空/);
  });

  it('removeSkill 只删存在的用户技能文件', () => {
    const dir = join(mkdtempSync(join(tmpdir(), 'ef-skills-rm-')), 'user');
    saveSkill({ name: 'temp-skill', description: 'd', content: '正文正文正文正文' }, dir);
    expect(removeSkill('temp-skill', dir)).toBe(true);
    expect(removeSkill('temp-skill', dir)).toBe(false);
    expect(() => removeSkill('../evil', dir)).toThrow(/技能名不合法/);
  });
});

describe('检索 / 分节 / 索引', () => {
  const skills = [
    { name: 'sensor-dht11', description: 'DHT11 温湿度传感器驱动要点', triggers: ['dht11', '温湿度'], content: '# DHT\n概述行\n## 关键时序\n时序正文 A\n## 必须处理的问题\n问题正文 B', source: 'builtin' as const },
    { name: 'low-power', description: '低功耗设计', triggers: ['低功耗', 'stop'], content: '# LP\n内容', source: 'builtin' as const },
    { name: 'my-notes', description: '', triggers: ['my-notes'], content: 'x'.repeat(60), source: 'project' as const },
  ];

  it('searchSkills 按名称 > 触发词 > 描述打分，空查询返回全部', () => {
    expect(searchSkills(skills, 'dht11').map((s) => s.name)).toEqual(['sensor-dht11']);
    expect(searchSkills(skills, '温湿度 显示屏')[0].name).toBe('sensor-dht11');
    expect(searchSkills(skills, '低功耗')[0].name).toBe('low-power');
    expect(searchSkills(skills, 'zzz-none')).toEqual([]);
    expect(searchSkills(skills)).toHaveLength(3);
  });

  it('skillSections 按二级标题切分，renderSkill 可只读某一节', () => {
    const dht = skills[0];
    expect(skillSections(dht).map((s) => s.heading)).toEqual(['概述', '关键时序', '必须处理的问题']);
    expect(renderSkill(dht, '关键时序')).toContain('时序正文 A');
    expect(renderSkill(dht, '关键时序')).not.toContain('问题正文 B');
    expect(renderSkill(dht, '不存在')).toMatch(/可用章节/);
    expect(renderSkill(dht)).toContain('问题正文 B');
  });

  it('buildSkillsIndex 只含名称/描述/触发词，不含正文，并排除已加载的技能', () => {
    const idx = buildSkillsIndex(skills, { exclude: ['sensor-dht11'] });
    expect(idx).toContain('low-power');
    expect(idx).toContain('my-notes［工程］');
    expect(idx).not.toContain('sensor-dht11');
    expect(idx).not.toContain('x'.repeat(20));
    expect(buildSkillsIndex([])).toBe('');
  });

  it('checkSkills 报出覆盖关系、缺描述/触发词与正文异常', () => {
    const issues = checkSkills([
      ...skills,
      { name: 'sensor-dht11', description: 'd', triggers: ['t'], content: 'y'.repeat(80), source: 'user' },
      { name: 'tiny', description: '', triggers: [], content: 'short', source: 'user' },
      { name: 'no-desc', description: '', triggers: ['nd'], content: 'y'.repeat(80), source: 'user' },
    ]);
    const find = (n: string, lvl: string) => issues.find((i) => i.name === n && i.level === lvl)?.message;
    expect(find('sensor-dht11', 'info')).toMatch(/覆盖/);
    expect(find('tiny', 'error')).toMatch(/过短/);
    expect(find('no-desc', 'warn')).toMatch(/description/);
    // 触发词只有自己名字，等价于没有（my-notes 同时缺 description 与 triggers）
    expect(issues.some((i) => i.name === 'my-notes' && i.message.includes('triggers'))).toBe(true);
    expect(checkSkills([{ name: 'ok-skill', description: 'd', triggers: ['t'], content: 'z'.repeat(100) }])).toEqual([]);
  });
});
