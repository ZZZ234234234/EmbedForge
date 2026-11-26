import { describe, expect, it, vi } from 'vitest';
import type { LlmClient, ChatMessage } from '../src/core/llm.js';
import { generateProject } from '../src/core/generator.js';
import { PLATFORM_TEMPLATES } from '../src/core/templates.js';
import type { ProgressEvent, ProjectPlan } from '../src/core/types.js';

function makePlan(files: string[]): ProjectPlan {
  return {
    projectName: 'demo-app',
    platform: 'stm32',
    target: 'STM32F103C8T6',
    summary: '测试工程',
    modules: ['app'],
    pinout: [],
    files,
    drivers: [],
    buildSystem: 'make',
  } as ProjectPlan;
}

/** 假 LLM：按「请生成文件：<path>」返回固定内容；对 throwFor 中的路径抛异常模拟生成失败 */
function makeClient(opts: { throwFor?: string[]; calls?: ChatMessage[][] } = {}): LlmClient {
  const throwFor = new Set(opts.throwFor ?? []);
  return {
    chat: vi.fn(async (msgs: ChatMessage[]) => {
      opts.calls?.push(msgs);
      const m = msgs[1].content.match(/请生成文件：(.+)$/);
      const path = m ? m[1].trim() : '?';
      if (throwFor.has(path)) throw new Error(`simulated failure for ${path}`);
      return `// AI version of ${path}\n`;
    }),
    chatJson: vi.fn(),
  } as unknown as LlmClient;
}

function pathsOf(files: { path: string }[]): string[] {
  return files.map((f) => f.path);
}

describe('generateProject · 可覆盖的骨架默认文件（app.c / app.h）', () => {
  it('STM32 模板声明 app.c / app.h 可被 AI 覆盖，且骨架里确实有这两个文件', () => {
    const tpl = PLATFORM_TEMPLATES.stm32;
    expect(tpl.overridable).toEqual(['Core/Src/app.c', 'Core/Inc/app.h']);
    const sk = new Set(tpl.skeleton.map((s) => s.path));
    expect(sk.has('Core/Src/app.c')).toBe(true);
    expect(sk.has('Core/Inc/app.h')).toBe(true);
    // 默认实现必须自洽：app.h 声明、app.c 实现同一对入口
    const header = tpl.skeleton.find((s) => s.path === 'Core/Inc/app.h')!.content;
    const source = tpl.skeleton.find((s) => s.path === 'Core/Src/app.c')!.content;
    expect(header).toContain('void app_init(void);');
    expect(header).toContain('void app_loop(void);');
    expect(source).toContain('void app_init(void)');
    expect(source).toContain('void app_loop(void)');
    expect(source).toContain('#include "app.h"');
    // main.c 只依赖这两个入口
    const main = tpl.skeleton.find((s) => s.path === 'Core/Src/main.c')!.content;
    expect(main).toContain('#include "app.h"');
    expect(main).toContain('app_init();');
    expect(main).toContain('app_loop();');
  });

  it('离线骨架模式（plan.files 为空）：不调 LLM，自带可编译的默认 app.c / app.h', async () => {
    const client = makeClient();
    const r = await generateProject(client, makePlan([]), '', '');
    expect(client.chat).not.toHaveBeenCalled();
    const app = r.files.find((f) => f.path === 'Core/Src/app.c');
    const hdr = r.files.find((f) => f.path === 'Core/Inc/app.h');
    expect(app?.status).toBe('ok');
    expect(hdr?.status).toBe('ok');
    expect(app!.content).toContain('HAL_GPIO_TogglePin');
    expect(r.aiGeneratedCount).toBe(0);
    expect(r.skeletonCount).toBe(r.files.length);
    // 没有重复路径
    expect(new Set(pathsOf(r.files)).size).toBe(r.files.length);
  });

  it('规划里有 app.c / app.h：交给 AI 重写，并用 AI 版本替换骨架默认版（无重复路径）', async () => {
    const calls: ChatMessage[][] = [];
    const client = makeClient({ calls });
    const plan = makePlan(['Core/Src/app.c', 'Core/Inc/app.h', 'Core/Src/led.c']);
    const events: ProgressEvent[] = [];
    const r = await generateProject(client, plan, '', '', (e) => events.push(e));

    expect(client.chat).toHaveBeenCalledTimes(3);
    const generated = calls.map((m) => m[1].content.replace('请生成文件：', '').trim()).sort();
    expect(generated).toEqual(['Core/Inc/app.h', 'Core/Src/app.c', 'Core/Src/led.c']);

    // 每个路径只出现一次，且 app.c 是 AI 版本
    const p = pathsOf(r.files);
    expect(new Set(p).size).toBe(p.length);
    const app = r.files.find((f) => f.path === 'Core/Src/app.c')!;
    expect(app.status).toBe('ok');
    expect(app.content).toContain('AI version of Core/Src/app.c');
    expect(app.content).not.toContain('HAL_GPIO_TogglePin');
    expect(r.files.find((f) => f.path === 'Core/Src/led.c')!.content).toContain('AI version');
    expect(r.aiGeneratedCount).toBe(3);
    expect(r.skeletonCount).toBe(r.files.length - 3);

    // 提示词：app.c 标注为「重写骨架默认实现」，不再重复列为待生成
    const sys = calls[0][0].content;
    expect(sys).toContain('- Core/Src/app.c（骨架里只有占位默认实现，请按需求重写并完整输出）');
    expect(sys).toContain('- Core/Src/led.c（待生成）');
    expect(sys).not.toContain('- Core/Src/app.c（待生成）');
    expect(sys).toContain('- Core/Src/main.c（骨架，已存在）');

    // 进度事件逐文件发射
    expect(events.filter((e) => e.stage === 'generating' && e.status === 'ok').map((e) => e.file).sort()).toEqual(generated);
  });

  it('规划里没有 app.c（如只要 app.h）：骨架默认 app.c 原样保留，提示词仍标「已存在」', async () => {
    const calls: ChatMessage[][] = [];
    const client = makeClient({ calls });
    const r = await generateProject(client, makePlan(['Core/Inc/app.h']), '', '');
    expect(client.chat).toHaveBeenCalledTimes(1);
    expect(r.files.find((f) => f.path === 'Core/Src/app.c')!.content).toContain('HAL_GPIO_TogglePin');
    expect(calls[0][0].content).toContain('- Core/Src/app.c（骨架，已存在）');
    expect(calls[0][0].content).toContain('- Core/Inc/app.h（骨架里只有占位默认实现');
  });

  it('AI 重写 app.c 失败：保留骨架默认版保证能编译，同时记录失败条目', async () => {
    const client = makeClient({ throwFor: ['Core/Src/app.c'] });
    const r = await generateProject(client, makePlan(['Core/Src/app.c', 'Core/Inc/app.h']), '', '');
    const okApp = r.files.find((f) => f.path === 'Core/Src/app.c' && f.status === 'ok');
    const failed = r.files.filter((f) => f.status === 'error');
    expect(okApp?.content).toContain('HAL_GPIO_TogglePin');
    expect(failed.map((f) => f.path)).toEqual(['Core/Src/app.c']);
    expect(failed[0].error).toContain('simulated failure');
    expect(r.aiGeneratedCount).toBe(1);
    // 骨架版 app.c 优先被找到（review / fixer 的 find 都带 status === "ok"）
    expect(r.files.find((f) => f.path === 'Core/Src/app.c')).toBe(okApp);
  });
});
