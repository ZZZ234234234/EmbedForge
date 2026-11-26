import { afterEach, describe, expect, it, vi } from 'vitest';
import { LlmClient, LlmError } from '../src/core/llm.js';

const OK_BODY = { choices: [{ message: { content: 'ok' } }] };

type Step = { status: number; body?: unknown; throws?: Error; hang?: boolean };

/** 按顺序返回预设响应的假 fetch（超出序列后重复最后一步）；记录每次调用的 url 与请求体 */
function mockFetch(steps: Step[], onCall?: (init: RequestInit) => void) {
  const calls: { url: string; body: Record<string, unknown> }[] = [];
  let i = 0;
  const fetchMock = vi.fn(async (url: string, init: RequestInit) => {
    calls.push({ url, body: JSON.parse(init.body as string) });
    onCall?.(init);
    const step = steps[Math.min(i, steps.length - 1)];
    i++;
    if (step.throws) throw step.throws;
    if (step.hang) {
      // 模拟长时间无响应的请求：只有外部 abort 才会结束
      return new Promise<Response>((_, reject) => {
        init.signal?.addEventListener('abort', () => {
          const e = new Error('This operation was aborted');
          e.name = 'AbortError';
          reject(e);
        });
      });
    }
    return new Response(JSON.stringify(step.body ?? OK_BODY), { status: step.status });
  });
  vi.stubGlobal('fetch', fetchMock);
  return { calls, fetchMock };
}

function makeClient(extra: Partial<ConstructorParameters<typeof LlmClient>[0]> = {}) {
  return new LlmClient({
    provider: 'test',
    baseURL: 'http://127.0.0.1:9/v1',
    apiKey: 'k',
    model: 'm',
    retryDelayMs: 1,
    maxRetries: 2,
    ...extra,
  });
}

const msgs = [{ role: 'user' as const, content: 'hi' }];

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('LlmClient · 瞬时错误重试', () => {
  it('429 / 5xx 自动重试，恢复后正常返回', async () => {
    const { calls } = mockFetch([{ status: 429, body: { error: 'rate' } }, { status: 503, body: {} }, { status: 200 }]);
    const out = await makeClient().chat(msgs);
    expect(out).toBe('ok');
    expect(calls).toHaveLength(3);
    expect(calls[0].url).toBe('http://127.0.0.1:9/v1/chat/completions');
    expect(calls[0].body.model).toBe('m');
  });

  it('网络错误（fetch 抛异常）也会重试', async () => {
    const { calls } = mockFetch([{ throws: new TypeError('fetch failed') }, { status: 200 }]);
    expect(await makeClient().chat(msgs)).toBe('ok');
    expect(calls).toHaveLength(2);
  });

  it('连续失败超过 maxRetries 后抛出带状态码的错误', async () => {
    const { calls } = mockFetch([{ status: 500 }]);
    await expect(makeClient().chat(msgs)).rejects.toMatchObject({ status: 500 });
    expect(calls).toHaveLength(3); // 1 次 + 2 次重试
  });

  it('maxRetries=0 关闭重试', async () => {
    const { calls } = mockFetch([{ status: 502 }]);
    await expect(makeClient({ maxRetries: 0 }).chat(msgs)).rejects.toBeInstanceOf(LlmError);
    expect(calls).toHaveLength(1);
  });

  it('400 参数错误不重试，只请求一次', async () => {
    const { calls } = mockFetch([{ status: 400, body: { error: 'bad request' } }]);
    await expect(makeClient().chat(msgs)).rejects.toThrow(/\(400\)/);
    expect(calls).toHaveLength(1);
  });
});

describe('LlmClient · 外部取消信号', () => {
  it('信号已触发时不发请求，直接以「生成已取消」失败', async () => {
    const { calls } = mockFetch([{ status: 200 }]);
    const ac = new AbortController();
    ac.abort();
    const client = makeClient();
    client.signal = ac.signal;
    await expect(client.chat(msgs)).rejects.toThrow(/已取消/);
    expect(calls).toHaveLength(0);
  });

  it('请求进行中触发取消 → 立即失败，而不是等到超时', async () => {
    const { calls } = mockFetch([{ hang: true }]);
    const ac = new AbortController();
    const client = makeClient({ timeoutMs: 60_000 });
    client.signal = ac.signal;
    const p = client.chat(msgs);
    setTimeout(() => ac.abort(), 10);
    const started = Date.now();
    await expect(p).rejects.toThrow(/已取消/);
    expect(Date.now() - started).toBeLessThan(5_000);
    expect(calls).toHaveLength(1);
  });

  it('等待重试退避期间触发取消 → 不再发起下一次重试', async () => {
    const { calls } = mockFetch([{ status: 500 }]);
    const ac = new AbortController();
    const client = makeClient({ retryDelayMs: 60_000 });
    client.signal = ac.signal;
    const p = client.chat(msgs);
    setTimeout(() => ac.abort(), 20);
    await expect(p).rejects.toThrow(/已取消/);
    expect(calls).toHaveLength(1);
  });

  it('chatWithTools 同样受取消信号控制', async () => {
    const { calls } = mockFetch([{ status: 200 }]);
    const ac = new AbortController();
    ac.abort();
    const client = makeClient();
    client.signal = ac.signal;
    await expect(client.chatWithTools(msgs, [])).rejects.toThrow(/已取消/);
    expect(calls).toHaveLength(0);
  });
});

describe('LlmClient · 超时', () => {
  it('请求超时按超时错误处理（可重试），不是「已取消」', async () => {
    const { calls } = mockFetch([{ hang: true }]);
    const client = makeClient({ timeoutMs: 30, maxRetries: 1 });
    await expect(client.chat(msgs)).rejects.toThrow(/超时/);
    expect(calls).toHaveLength(2);
  });
});
