import { describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runAgentTask, SkillTools } from '../src/core/agent.js';
import { loadAllSkills, projectSkillsDir } from '../src/core/skills.js';
import type { ChatMessage, LlmClient, ToolCallRequest, ToolDefinition } from '../src/core/llm.js';

function makeTempProject(): string {
  const dir = mkdtempSync(join(tmpdir(), 'ef-agent-skills-'));
  mkdirSync(join(dir, 'Core', 'Src'), { recursive: true });
  writeFileSync(join(dir, 'Core', 'Src', 'main.c'), 'int main(void) { return 0; }\n', 'utf8');
  return dir;
}

function call(id: string, name: string, args: Record<string, unknown>): ToolCallRequest {
  return { id, type: 'function', function: { name, arguments: JSON.stringify(args) } };
}

describe('SkillTools', () => {
  const dir = makeTempProject();
  const skills = loadAllSkills(undefined, join(dir, 'no-user-dir'), null);
  const log: { tool: string; ok: boolean }[] = [];
  const tools = new SkillTools(skills, dir, (t, _a, ok) => log.push({ tool: t, ok }));

  it('list_skills 检索并只返回元信息', () => {
    const out = tools.execute('list_skills', JSON.stringify({ query: 'dht11' }), 16_000);
    expect(out).toContain('sensor-dht11');
    expect(out).not.toContain('us');
    expect(tools.execute('list_skills', JSON.stringify({ query: 'zzz-nothing' }), 16_000)).toMatch(/没有匹配/);
  });

  it('read_skill 整篇 / 按节读取，记录 used', () => {
    const full = tools.execute('read_skill', JSON.stringify({ name: 'sensor-dht11' }), 16_000);
    expect(full).toContain('关键时序');
    const part = tools.execute('read_skill', JSON.stringify({ name: 'SENSOR-DHT11', section: '接口设计' }), 16_000);
    expect(part).toContain('## 接口设计建议');
    expect(part).not.toContain('关键时序（数据手册值');
    expect(tools.used).toEqual(['sensor-dht11']);
    expect(tools.execute('read_skill', JSON.stringify({ name: 'dht1' }), 16_000)).toMatch(/ERROR.*sensor-dht11/);
  });

  it('save_skill 写入工程技能目录、拒绝覆盖内置技能与非法名', () => {
    const ok = tools.execute(
      'save_skill',
      JSON.stringify({ name: 'f103-i2c-notes', description: 'F103 I2C 坑', triggers: ['i2c', 'f103'], content: '# 要点\n- 必须开时钟\n' }),
      16_000,
    );
    expect(ok).toMatch(/已保存技能「f103-i2c-notes」/);
    expect(existsSync(join(projectSkillsDir(dir), 'f103-i2c-notes.md'))).toBe(true);
    expect(tools.saved).toEqual(['f103-i2c-notes']);
    // 保存后立即可读
    expect(tools.execute('read_skill', JSON.stringify({ name: 'f103-i2c-notes' }), 16_000)).toContain('必须开时钟');
    // 再存一次 = 更新
    expect(tools.execute('save_skill', JSON.stringify({ name: 'f103-i2c-notes', description: 'v2', triggers: ['i2c'], content: 'v2 正文正文正文' }), 16_000)).toMatch(/已更新/);

    expect(tools.execute('save_skill', JSON.stringify({ name: 'sensor-dht11', description: 'x', triggers: ['a'], content: 'yyyyyyyy' }), 16_000)).toMatch(/ERROR.*内置/);
    expect(tools.execute('save_skill', JSON.stringify({ name: 'Bad Name', description: 'x', triggers: ['a'], content: 'yyyyyyyy' }), 16_000)).toMatch(/ERROR.*技能名不合法/);
    expect(tools.execute('save_skill', JSON.stringify({ name: 'empty-body', description: 'x', triggers: ['a'], content: '' }), 16_000)).toMatch(/ERROR/);
    expect(existsSync(join(projectSkillsDir(dir), 'sensor-dht11.md'))).toBe(false);
    // 用户全局技能目录不应被触碰
    expect(existsSync(join(dir, 'no-user-dir'))).toBe(false);

    for (const l of log) if (l.tool.startsWith('save_skill') && l.tool) expect(typeof l.ok).toBe('boolean');
  });

  it('工程内沉淀的技能会被 loadAllSkills / 下一次 agent 自动加载', () => {
    const all = loadAllSkills(undefined, join(dir, 'no-user-dir'), dir);
    const mine = all.find((s) => s.name === 'f103-i2c-notes');
    expect(mine?.source).toBe('project');
    expect(mine?.content).toContain('v2 正文');
  });

  rmSync(dir, { recursive: true, force: true });
});

describe('runAgentTask 的技能工具循环', () => {
  it('模型通过 list/read/save 技能工具完成任务，结果里带技能使用记录', async () => {
    const dir = makeTempProject();
    const builtin = loadAllSkills(undefined, join(dir, 'no-user-dir'), null);
    const seen: { tools: string[]; system: string; msgs: ChatMessage[] }[] = [];
    const client = {
      contextTokens: 32_000,
      async chatWithTools(messages: ChatMessage[], tools: ToolDefinition[]) {
        const last = messages[messages.length - 1];
        seen.push({ tools: tools.map((t) => t.function.name), system: String(messages[0].content), msgs: messages });
        if (messages.length === 2) {
          return { content: '', toolCalls: [call('c1', 'list_skills', { query: 'oled' }), call('c2', 'read_skill', { name: 'ssd1306-oled', section: '不存在节' })] };
        }
        if (last.role === 'tool' && (messages.filter((m) => m.role === 'tool').length === 2)) {
          return {
            content: '',
            toolCalls: [call('c3', 'save_skill', { name: 'agent-lesson', description: 'lesson', triggers: ['lesson'], content: '经验正文经验正文经验正文' }), call('c4', 'list_files', { path: '.' })],
          };
        }
        return { content: '完成了', toolCalls: [] };
      },
    } as unknown as LlmClient;

    const result = await runAgentTask(client, '给 SSD1306 OLED 加一个开机 logo', dir, { skills: builtin });
    try {
      // 系统提示：命中的技能整段预加载，其余只给索引；三个技能工具可用
      expect(seen[0].system).toContain('### 技能：ssd1306-oled');
      expect(seen[0].system).toContain('【技能库索引');
      expect(seen[0].system).not.toContain('### 技能：low-power');
      for (const name of ['list_skills', 'read_skill', 'save_skill']) expect(seen[0].tools).toContain(name);
      // 工具结果回到对话：技能工具与文件工具混在同一个 assistant 轮次里也都能响应
      const last = seen[seen.length - 1];
      const toolMsgs = last.msgs.filter((m) => m.role === 'tool');
      expect(toolMsgs.map((m) => m.tool_call_id)).toEqual(['c1', 'c2', 'c3', 'c4']);
      expect(String(toolMsgs[1].content)).toContain('可用章节');
      expect(String(toolMsgs[2].content)).toContain('已保存技能「agent-lesson」');
      expect(String(toolMsgs[3].content)).toContain('main.c');

      expect(result.report).toBe('完成了');
      expect(result.skillsUsed).toEqual(['ssd1306-oled', 'agent-lesson']);
      expect(result.skillsSaved).toEqual(['agent-lesson']);
      expect(result.steps.map((s) => s.tool)).toEqual(['list_skills', 'read_skill', 'save_skill', 'list_files']);
      expect(existsSync(join(dir, '.embedforge', 'skills', 'agent-lesson.md'))).toBe(true);
      expect(readFileSync(join(dir, '.embedforge', 'skills', 'agent-lesson.md'), 'utf8')).toContain('triggers: lesson');
      // 技能文件不算工程代码改动
      expect(result.filesChanged).toEqual([]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('没有技能时系统提示不含技能段，循环照常工作', async () => {
    const dir = makeTempProject();
    const client = {
      contextTokens: 8_000,
      async chatWithTools(messages: ChatMessage[]) {
        if (messages.length === 2) return { content: '', toolCalls: [call('x1', 'list_skills', {})] };
        return { content: 'done', toolCalls: [] };
      },
    } as unknown as LlmClient;
    const result = await runAgentTask(client, '随便看看', dir, { skills: [] });
    try {
      expect(result.report).toBe('done');
      expect(result.skillsUsed).toEqual([]);
      expect(result.skillsSaved).toEqual([]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
