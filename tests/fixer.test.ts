import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// 用脚本化的编译结果替换真实编译：extractErrors 等纯函数保持原样
const verifyQueue: VerifyResult[] = [];
vi.mock('../src/core/verify.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/core/verify.js')>();
  return {
    ...actual,
    verifyProject: vi.fn((): VerifyResult => {
      if (!verifyQueue.length) throw new Error('verifyQueue 为空：测试未提供足够的编译结果');
      return verifyQueue.shift()!;
    }),
  };
});

import type { ChatMessage } from '../src/core/llm.js';
import type { GeneratedFileResult, ProgressEvent, ProjectPlan, VerifyResult } from '../src/core/types.js';
import { extractFailingFiles, MAX_FIX_ROUNDS, verifyAndFix } from '../src/core/fixer.js';
import { verifyProject } from '../src/core/verify.js';

const dirs: string[] = [];
function tmp(): string {
  const d = mkdtempSync(join(tmpdir(), 'ef-fixer-'));
  dirs.push(d);
  return d;
}
beforeEach(() => verifyQueue.splice(0));
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  vi.clearAllMocks();
});

const pass = (output = 'linking...\nDone'): VerifyResult => ({
  attempted: true, ok: true, command: 'make', exitCode: 0, output, elapsedMs: 10, artifactSize: 2048,
});
const fail = (output: string): VerifyResult => ({
  attempted: true, ok: false, command: 'make', exitCode: 2, output, elapsedMs: 10,
});
const skip = (reason: string): VerifyResult => ({
  attempted: false, ok: false, command: 'make', exitCode: null, output: '', elapsedMs: 0, reason,
});

const plan: ProjectPlan = {
  projectName: 'demo',
  platform: 'stm32',
  target: 'STM32F103C8T6',
  buildSystem: 'make',
  modules: ['main'],
  files: ['Core/Src/main.c', 'Core/Src/app.c', 'Core/Inc/app.h'],
} as unknown as ProjectPlan;

/** reply 可为固定值或「每次调用时求值」的函数（模拟每轮不同输出） */
function makeClient(reply: unknown | (() => unknown), calls?: ChatMessage[][]) {
  return {
    chatJson: vi.fn(async (msgs: ChatMessage[]) => {
      calls?.push(msgs);
      const r = typeof reply === 'function' ? (reply as () => unknown)() : reply;
      if (r instanceof Error) throw r;
      return r;
    }),
  } as unknown as import('../src/core/llm.js').LlmClient;
}

/** 在临时目录铺一个最小工程 */
function scaffold(dir: string): GeneratedFileResult[] {
  mkdirSync(join(dir, 'Core', 'Src'), { recursive: true });
  mkdirSync(join(dir, 'Core', 'Inc'), { recursive: true });
  mkdirSync(join(dir, 'Drivers', 'STM32F1xx_HAL_Driver', 'Src'), { recursive: true });
  writeFileSync(join(dir, 'Core', 'Src', 'main.c'), 'int main(void) {\n  app_init();\n}\n');
  writeFileSync(join(dir, 'Core', 'Src', 'app.c'), '#include "app.h"\nvoid app_init(void) {}\n');
  writeFileSync(join(dir, 'Core', 'Inc', 'app.h'), '#pragma once\nvoid app_init(void);\n');
  writeFileSync(join(dir, 'Drivers', 'STM32F1xx_HAL_Driver', 'Src', 'stm32f1xx_hal.c'), '// vendor\n');
  return [
    { path: 'Core/Src/main.c', status: 'ok', content: readFileSync(join(dir, 'Core', 'Src', 'main.c'), 'utf8') },
    { path: 'Core/Src/app.c', status: 'ok', content: readFileSync(join(dir, 'Core', 'Src', 'app.c'), 'utf8') },
    { path: 'Core/Inc/app.h', status: 'ok', content: readFileSync(join(dir, 'Core', 'Inc', 'app.h'), 'utf8') },
  ];
}

describe('extractFailingFiles', () => {
  it('解析 make 在工程根目录的相对路径报错', () => {
    const out = `arm-none-eabi-gcc -c Core/Src/app.c -o build/app.o
Core/Src/app.c:31:9: error: 'foo' undeclared (first use in this function)
Core/Src/main.c:12:1: fatal error: app.h: No such file or directory
make: *** [Makefile:120: build/app.o] Error 1`;
    expect(extractFailingFiles(out)).toEqual(['Core/Src/app.c', 'Core/Src/main.c']);
  });

  it('解析 make 在 build/ 子目录编译时的 ../ 前缀路径', () => {
    const out = `../Core/Src/app.c:31:9: error: 'foo' undeclared (first use in this function)`;
    expect(extractFailingFiles(out)).toEqual(['Core/Src/app.c']);
  });

  it('解析 CMake 的绝对路径并剥掉工程根目录前缀', () => {
    const root = process.platform === 'win32' ? 'C:\\ci\\proj' : '/home/ci/proj';
    const abs = process.platform === 'win32' ? 'C:/ci/proj/Core/Src/app.c' : '/home/ci/proj/Core/Src/app.c';
    const out = `${abs}:31:9: error: expected ';' before 'return'`;
    expect(extractFailingFiles(out, root)).toEqual(['Core/Src/app.c']);
  });

  it('去重、保持出现顺序、忽略 warning 与非错误行', () => {
    const out = `
a.c:1:1: warning: unused variable 'x'
b.c:2:3: error: bad
b.c:9:3: error: bad again
a.c:5:5: error: real error
note: somewhere/else.c:1:1
`;
    expect(extractFailingFiles(out)).toEqual(['b.c', 'a.c']);
  });

  it('无报错文件时返回空数组', () => {
    expect(extractFailingFiles('arm-none-eabi-gcc: error: no such file')).toEqual([]);
  });
});

describe('verifyAndFix', () => {
  it('编译一次通过：不调用 LLM、不产生修复记录', async () => {
    const dir = tmp();
    const files = scaffold(dir);
    verifyQueue.push(pass());
    const client = makeClient({ fixedFiles: [] });
    const events: ProgressEvent[] = [];
    const r = await verifyAndFix(client, dir, plan, files, { onProgress: (e) => events.push(e) });

    expect(r.ok).toBe(true);
    expect(r.fixAttempts).toBeUndefined();
    expect(client.chatJson).not.toHaveBeenCalled();
    expect(verifyProject).toHaveBeenCalledTimes(1);
    expect(events.map((e) => `${e.stage}:${e.status}`)).toEqual(['verifying:start', 'verifying:ok']);
    expect(events[1].detail).toContain('产物 2048');
  });

  it('工具链缺失（attempted=false）：直接返回，不触发修复', async () => {
    const dir = tmp();
    const files = scaffold(dir);
    verifyQueue.push(skip('未找到 make'));
    const client = makeClient({ fixedFiles: [] });
    const events: ProgressEvent[] = [];
    const r = await verifyAndFix(client, dir, plan, files, { onProgress: (e) => events.push(e) });

    expect(r.attempted).toBe(false);
    expect(client.chatJson).not.toHaveBeenCalled();
    expect(events.at(-1)).toMatchObject({ stage: 'verifying', status: 'skip', label: '编译验证跳过', detail: '未找到 make' });
  });

  it('maxRounds=0：失败也只编译一次', async () => {
    const dir = tmp();
    const files = scaffold(dir);
    verifyQueue.push(fail('Core/Src/app.c:3:9: error: boom'));
    const client = makeClient({ fixedFiles: [] });
    const r = await verifyAndFix(client, dir, plan, files, { maxRounds: 0 });
    expect(r.ok).toBe(false);
    expect(client.chatJson).not.toHaveBeenCalled();
    expect(verifyProject).toHaveBeenCalledTimes(1);
  });

  it('首轮失败 → 解析报错文件 → LLM 修复 → 写盘并同步内存 → 重编通过', async () => {
    const dir = tmp();
    const files = scaffold(dir);
    const vendorBefore = readFileSync(join(dir, 'Drivers', 'STM32F1xx_HAL_Driver', 'Src', 'stm32f1xx_hal.c'), 'utf8');
    verifyQueue.push(
      fail("Core/Src/app.c:3:9: error: 'HAL_Delay' undeclared (first use in this function)\nmake: *** Error 1"),
      pass(),
    );
    const calls: ChatMessage[][] = [];
    const fixedContent = '#include "main.h"\n#include "app.h"\nvoid app_init(void) {\n  HAL_Delay(1);\n}\n';
    const client = makeClient(
      { fixedFiles: [{ path: './Core/Src/app.c', content: '```c\n' + fixedContent + '```' }] },
      calls,
    );
    const events: ProgressEvent[] = [];
    const r = await verifyAndFix(client, dir, plan, files, { onProgress: (e) => events.push(e) });

    expect(r.ok).toBe(true);
    expect(r.fixAttempts).toHaveLength(1);
    expect(r.fixAttempts![0]).toMatchObject({ round: 1, changedFiles: ['Core/Src/app.c'], ok: true });
    expect(r.fixAttempts![0].errors[0]).toContain('HAL_Delay');

    // 只送报错文件与错误行给模型
    expect(client.chatJson).toHaveBeenCalledTimes(1);
    const user = calls[0][1].content;
    expect(user).toContain("Core/Src/app.c:3:9: error: 'HAL_Delay' undeclared");
    expect(user).toContain('===== Core/Src/app.c =====');
    expect(user).not.toContain('===== Core/Src/main.c =====');
    expect(calls[0][0]).toMatchObject({ role: 'system' });
    expect(calls[0][0].content).toContain('HAL 版本 API 差异');

    // 磁盘与内存同步更新；代码围栏被剥掉
    expect(readFileSync(join(dir, 'Core', 'Src', 'app.c'), 'utf8')).toBe(fixedContent);
    expect(files.find((f) => f.path === 'Core/Src/app.c')!.content).toBe(fixedContent);

    // 厂商库文件不被触碰
    expect(readFileSync(join(dir, 'Drivers', 'STM32F1xx_HAL_Driver', 'Src', 'stm32f1xx_hal.c'), 'utf8')).toBe(vendorBefore);

    expect(verifyProject).toHaveBeenCalledTimes(2);
    expect(events.map((e) => `${e.stage}:${e.status}`)).toEqual([
      'verifying:start', 'verifying:error', 'fixing:start', 'fixing:ok',
    ]);
    expect(events[2]).toMatchObject({ label: '自动修复 · 第 1/2 轮', current: 1, total: MAX_FIX_ROUNDS });
    expect(events[2].detail).toContain('1 个文件');
    expect(events[3].label).toBe('第 1 轮修复后编译通过');
  });

  it('两轮都修不好：最多尝试 MAX_FIX_ROUNDS 轮后带记录返回失败', async () => {
    const dir = tmp();
    const files = scaffold(dir);
    const err = 'Core/Src/app.c:3:9: error: still broken';
    verifyQueue.push(fail(err), fail(err), fail(err));
    let n = 0;
    const client = makeClient(() => ({ fixedFiles: [{ path: 'Core/Src/app.c', content: `// fix ${++n}\n` }] }));
    const r = await verifyAndFix(client, dir, plan, files);

    expect(r.ok).toBe(false);
    expect(r.fixAttempts).toHaveLength(MAX_FIX_ROUNDS);
    expect(r.fixAttempts!.every((a) => !a.ok)).toBe(true);
    expect(client.chatJson).toHaveBeenCalledTimes(MAX_FIX_ROUNDS);
    expect(verifyProject).toHaveBeenCalledTimes(MAX_FIX_ROUNDS + 1);
    expect(readFileSync(join(dir, 'Core', 'Src', 'app.c'), 'utf8')).toBe(`// fix ${MAX_FIX_ROUNDS}\n`);
  });

  it('模型想改厂商库文件：被过滤、不落盘、不进入 changedFiles', async () => {
    const dir = tmp();
    const files = scaffold(dir);
    const vendor = join(dir, 'Drivers', 'STM32F1xx_HAL_Driver', 'Src', 'stm32f1xx_hal.c');
    const vendorBefore = readFileSync(vendor, 'utf8');
    verifyQueue.push(fail('Core/Src/app.c:3:9: error: boom'));
    const client = makeClient({
      fixedFiles: [
        { path: 'Drivers/STM32F1xx_HAL_Driver/Src/stm32f1xx_hal.c', content: '// hacked\n' },
        { path: '../../../etc/passwd', content: 'pwned' },
      ],
    });
    const events: ProgressEvent[] = [];
    const r = await verifyAndFix(client, dir, plan, files, { onProgress: (e) => events.push(e) });

    expect(readFileSync(vendor, 'utf8')).toBe(vendorBefore);
    expect(r.ok).toBe(false);
    expect(r.fixAttempts).toEqual([{ round: 1, errors: [expect.stringContaining('boom')], changedFiles: [], ok: false }]);
    expect(verifyProject).toHaveBeenCalledTimes(1);
    expect(events.at(-1)).toMatchObject({ stage: 'fixing', status: 'error', label: '第 1 轮修复未产生有效改动' });
  });

  it('模型返回非法 JSON（chatJson 抛异常）：吞掉异常，记录失败轮次，不向上抛', async () => {
    const dir = tmp();
    const files = scaffold(dir);
    verifyQueue.push(fail('Core/Src/app.c:3:9: error: boom'));
    const client = makeClient(new Error('JSON parse failed'));
    const r = await verifyAndFix(client, dir, plan, files);
    expect(r.ok).toBe(false);
    expect(r.fixAttempts).toHaveLength(1);
    expect(r.fixAttempts![0].ok).toBe(false);
  });

  it('链接错误定位不到文件：退回全部应用层文件送修', async () => {
    const dir = tmp();
    const files = scaffold(dir);
    verifyQueue.push(fail("ld: build/app.o: in function `app_init':\nundefined reference to `HAL_Delay'"), pass());
    const calls: ChatMessage[][] = [];
    const client = makeClient({ fixedFiles: [{ path: 'Core/Src/app.c', content: '#include "main.h"\nvoid app_init(void) {}\n' }] }, calls);
    const r = await verifyAndFix(client, dir, plan, files);

    expect(r.ok).toBe(true);
    const user = calls[0][1].content;
    for (const p of plan.files) expect(user).toContain(`===== ${p} =====`);
  });

  it('解析出的报错文件不在 plan.files（如 Drivers 内）：不作为修复目标', async () => {
    const dir = tmp();
    const files = scaffold(dir);
    verifyQueue.push(
      fail('Drivers/STM32F1xx_HAL_Driver/Src/stm32f1xx_hal.c:9:1: error: vendor bug'),
      fail('still bad'),
      fail('still bad'),
    );
    const calls: ChatMessage[][] = [];
    const client = makeClient({ fixedFiles: [{ path: 'Core/Src/main.c', content: '// patched\n' }] }, calls);
    await verifyAndFix(client, dir, plan, files);
    // 目标为空 → 退回全部应用层文件，而非 Drivers
    expect(calls[0][1].content).not.toContain('===== Drivers');
    expect(calls[0][1].content).toContain('===== Core/Src/main.c =====');
  });
});
