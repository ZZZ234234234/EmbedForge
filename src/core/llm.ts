import type { LlmConfig } from './types.js';

/** 多模态内容块：文本或图片（OpenAI vision 兼容格式） */
export type ContentPart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string; detail?: 'low' | 'high' | 'auto' } };

/** 模型发起的工具调用请求 */
export interface ToolCallRequest {
  id: string;
  type: 'function';
  function: { name: string; arguments: string };
}

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string | ContentPart[];
  /** assistant 消息携带的工具调用请求（agent 循环使用） */
  tool_calls?: ToolCallRequest[];
  /** role=tool 时对应被响应的 tool_call id */
  tool_call_id?: string;
  /** role=tool 时工具名（部分服务端校验用） */
  name?: string;
}

export interface ChatOptions {
  temperature?: number;
  maxTokens?: number;
  /** 期望输出 JSON 对象（自动附加 JSON 约束提示并尝试解析） */
  jsonMode?: boolean;
  /** 上下文窗口（token），用于估算请求占用；不传则用模型配置值 */
  contextTokens?: number;
}

/** OpenAI function calling 的工具定义 */
export interface ToolDefinition {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

/** 带工具调用的响应 */
export interface ChatWithToolsResult {
  content: string | null;
  toolCalls: ToolCallRequest[];
}

export class LlmError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message);
    this.name = 'LlmError';
  }
}

/** OpenAI 兼容 Chat Completions 客户端 */
export class LlmClient {
  /**
   * 外部取消信号：Web 端浏览器断开、用户点「停止」时置为 aborted，
   * 之后所有请求立即以「生成已取消」失败，不再继续烧 token。
   */
  signal?: AbortSignal;

  constructor(private readonly cfg: LlmConfig) {}

  /** 模型上下文窗口（token）；未配置时为默认值，供记忆与审查按预算裁剪 */
  get contextTokens(): number {
    return this.cfg.contextTokens && this.cfg.contextTokens > 0
      ? this.cfg.contextTokens
      : 128_000;
  }

  /** 哪些失败值得重试：429 / 5xx / 网络错误 / 超时；4xx 参数错误与主动取消不重试 */
  private isRetryable(err: LlmError): boolean {
    if (/已取消/.test(err.message)) return false;
    if (err.status === undefined) return true; // 网络错误 / 超时
    return err.status === 429 || err.status >= 500;
  }

  private async post(body: Record<string, unknown>): Promise<Record<string, unknown>> {
    const maxRetries = this.cfg.maxRetries ?? 2;
    const baseDelay = this.cfg.retryDelayMs ?? 800;
    let attempt = 0;
    for (;;) {
      try {
        return await this.postOnce(body);
      } catch (err) {
        if (!(err instanceof LlmError) || !this.isRetryable(err) || attempt >= maxRetries) throw err;
        attempt++;
        const delay = Math.min(baseDelay * 2 ** (attempt - 1), 8000) + Math.floor(Math.random() * 200);
        console.warn(`[llm] 请求失败（${err.message.slice(0, 80)}），${delay}ms 后第 ${attempt}/${maxRetries} 次重试`);
        await new Promise<void>((resolve, reject) => {
          const timer = setTimeout(resolve, delay);
          this.signal?.addEventListener(
            'abort',
            () => {
              clearTimeout(timer);
              reject(new LlmError('生成已取消'));
            },
            { once: true },
          );
        });
      }
    }
  }

  private async postOnce(body: Record<string, unknown>): Promise<Record<string, unknown>> {
    const { baseURL, apiKey, timeoutMs = 120_000 } = this.cfg;
    const url = baseURL.replace(/\/+$/, '') + '/chat/completions';

    if (this.signal?.aborted) throw new LlmError('生成已取消');
    const controller = new AbortController();
    const onAbort = () => controller.abort();
    this.signal?.addEventListener('abort', onAbort, { once: true });
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        throw new LlmError(`LLM 请求失败 (${res.status}): ${text.slice(0, 300)}`, res.status);
      }
      return (await res.json()) as Record<string, unknown>;
    } catch (err) {
      if (err instanceof LlmError) throw err;
      if (this.signal?.aborted) throw new LlmError('生成已取消');
      if (err instanceof Error && err.name === 'AbortError') {
        throw new LlmError(`LLM 请求超时（${timeoutMs}ms）`);
      }
      throw new LlmError(`LLM 请求失败: ${(err as Error).message}`);
    } finally {
      clearTimeout(timer);
      this.signal?.removeEventListener('abort', onAbort);
    }
  }

  async chat(messages: ChatMessage[], opts: ChatOptions = {}): Promise<string> {
    const body: Record<string, unknown> = {
      model: this.cfg.model,
      messages,
      temperature: opts.temperature ?? 0.4,
      stream: false,
    };
    if (opts.maxTokens) body.max_tokens = opts.maxTokens;
    if (opts.jsonMode) body.response_format = { type: 'json_object' };

    const data = await this.post(body);
    const content = (
      (data.choices as { message?: { content?: string } }[] | undefined)?.[0]?.message?.content
    );
    if (content == null) throw new LlmError('LLM 返回内容为空');
    return content;
  }

  /** 带工具定义的对话：返回文本与模型请求的工具调用 */
  async chatWithTools(
    messages: ChatMessage[],
    tools: ToolDefinition[],
    opts: ChatOptions = {},
  ): Promise<ChatWithToolsResult> {
    const body: Record<string, unknown> = {
      model: this.cfg.model,
      messages,
      temperature: opts.temperature ?? 0.2,
      stream: false,
      tools,
      tool_choice: 'auto',
    };
    if (opts.maxTokens) body.max_tokens = opts.maxTokens;

    let data: Record<string, unknown>;
    try {
      data = await this.post(body);
    } catch (err) {
      const msg = (err as Error).message;
      if (err instanceof LlmError && /\(400\)|404|tools|function/i.test(msg)) {
        throw new LlmError(
          `当前模型/端点可能不支持 function calling：${msg}\n提示：请换用支持工具调用的模型（如 deepseek-chat、gpt-4o），或使用 generate 命令`,
          err.status,
        );
      }
      throw err;
    }

    const message = (
      data.choices as
        | { message?: { content?: string; tool_calls?: ToolCallRequest[] } }[]
        | undefined
    )?.[0]?.message;
    return {
      content: message?.content ?? null,
      toolCalls: Array.isArray(message?.tool_calls) ? message!.tool_calls! : [],
    };
  }

  /** 请求 JSON 输出；若解析失败返回 null */
  async chatJson<T>(messages: ChatMessage[], opts: ChatOptions = {}): Promise<T | null> {
    const raw = await this.chat(messages, { ...opts, jsonMode: true });
    try {
      // 兼容模型在 JSON 外层包裹 ```json ... ``` 的情况
      const cleaned = raw.trim().replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
      return JSON.parse(cleaned) as T;
    } catch {
      return null;
    }
  }
}
