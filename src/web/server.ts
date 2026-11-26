import { createServer as createHttpServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { join } from 'node:path';
import { attachmentFromContent, openFolder, runEmbedForge, type GenerateOptions } from '../index.js';
import { SessionStore } from '../core/context.js';
import { loadAllSkills } from '../core/skills.js';
import type { LlmConfig, ProgressEvent, WebServerConfig } from '../core/types.js';
import { UI_HTML } from './ui.js';

/** 请求体上限：图片 base64 后较大，放宽到 12MB */
const MAX_BODY = 12 * 1024 * 1024;

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (chunk: Buffer) => {
      data += chunk;
      if (data.length > MAX_BODY) {
        reject(new Error('请求体过大（超过 12MB）'));
        req.destroy();
      }
    });
    req.on('end', () => resolve(data));
    req.on('error', reject);
  });
}

function sendJson(res: ServerResponse, status: number, obj: unknown): void {
  const body = JSON.stringify(obj);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(body);
}

interface RawAttachment {
  name?: string;
  kind?: 'text' | 'image';
  content?: string;
}

interface GenerateBody {
  requirement?: string;
  baseURL?: string;
  model?: string;
  apiKey?: string;
  platform?: string;
  buildSystem?: string;
  sessionId?: string;
  contextTokens?: number;
  verify?: boolean;
  maxFixRounds?: number;
  /** 离线骨架模式：不调 LLM，仅生成平台骨架（无 API Key 也能演示全流程） */
  skeletonOnly?: boolean;
  attachments?: RawAttachment[];
  skills?: string[];
  noSkills?: boolean;
  /** 生成完成后是否打开工程目录（默认开启；关闭后只在终端日志里给出路径） */
  openFolder?: boolean;
}

/**
 * Web 端每个会话一个独立工程目录，避免多个工程互相覆盖：
 * 续接已有会话 → 复用该会话上一轮写入的目录（多轮迭代落在同一工程）；
 * 新会话 → ./generated/<需求中的英文关键词>-<时间戳>，目录名只用 ASCII，避免 Windows 下工具链处理中文路径出错。
 */
function resolveWebOutDir(requirement: string, sessionId?: string): string {
  const sid = (sessionId ?? '').trim();
  if (sid && SessionStore.isValidId(sid)) {
    const prev = new SessionStore().load(sid)?.outDir;
    if (prev) return prev;
  }
  const slug = (requirement.match(/[a-zA-Z0-9]+/g) ?? [])
    .slice(0, 3)
    .join('-')
    .toLowerCase()
    .slice(0, 32);
  return join('./generated', `${slug || 'project'}-${Date.now().toString(36)}`);
}

/** 解析 Web 请求体 → LLM 配置 + 生成选项（普通接口与 SSE 接口共用） */
function buildGenerateRequest(body: GenerateBody, defaults: Partial<LlmConfig>): {
  requirement: string;
  llm: LlmConfig;
  opts: GenerateOptions;
  openFolder: boolean;
} {
  const requirement = (body.requirement ?? '').trim();
  if (!requirement) throw new Error('缺少需求描述');
  const attachments = (body.attachments ?? [])
    .filter((a) => a.name && a.content && a.kind)
    .map((a) => attachmentFromContent(a.name!, a.content!, a.kind!));

  const llm: LlmConfig = {
    provider: 'web',
    baseURL: body.baseURL?.trim() || defaults.baseURL || 'http://localhost:11434/v1',
    model: body.model?.trim() || defaults.model || 'qwen2.5:7b',
    apiKey: body.apiKey?.trim() || defaults.apiKey || undefined,
    contextTokens: body.contextTokens && body.contextTokens > 0 ? body.contextTokens : defaults.contextTokens,
  };
  const opts: GenerateOptions = {
    platform: body.platform || undefined,
    buildSystem: body.buildSystem || undefined,
    outDir: resolveWebOutDir(requirement, body.sessionId),
    attachments,
    sessionId: body.sessionId,
    contextTokens: body.contextTokens && body.contextTokens > 0 ? body.contextTokens : undefined,
    verify: Boolean(body.verify),
    maxFixRounds: typeof body.maxFixRounds === 'number' ? body.maxFixRounds : undefined,
    skeletonOnly: Boolean(body.skeletonOnly),
    skills: body.skills,
    noSkills: body.noSkills,
  };
  return { requirement, llm, opts, openFolder: body.openFolder !== false };
}

/** 把流式接口的最终结果整理成与普通接口一致的响应体 */
function buildGenerateResponse(r: Awaited<ReturnType<typeof runEmbedForge>>) {
  return {
    plan: r.plan,
    result: r.result,
    review: r.review,
    verify: r.result.verify ?? null,
    skillsUsed: r.skillsUsed.map((s) => s.name),
    session: { id: r.session.id, turns: r.session.turns },
  };
}

/** SSE：写一条事件（严格按规范 `event:` / `data:` 行，字段名前不能有空格） */
function sseWrite(res: ServerResponse, event: string, data: unknown): void {
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

/** 启动 EmbedForge Web UI（本地服务） */
export function startWebServer(
  cfg: WebServerConfig,
  defaults: Partial<LlmConfig> = {},
): { server: ReturnType<typeof createHttpServer>; url: string } {
  const server = createHttpServer(async (req, res) => {
    try {
      const url = req.url ?? '/';
      if (req.method === 'GET' && (url === '/' || url === '/index.html')) {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(UI_HTML);
        return;
      }
      if (req.method === 'GET' && url === '/api/skills') {
        const skills = loadAllSkills().map((s) => ({ name: s.name, description: s.description, triggers: s.triggers, source: s.source }));
        sendJson(res, 200, { skills });
        return;
      }
      // 本地会话列表：供左栏「项目工程区」展示与续接
      if (req.method === 'GET' && url.startsWith('/api/sessions')) {
        const store = new SessionStore();
        const sessions = store
          .list()
          .map((id) => {
            const m = store.load(id);
            if (!m) return null;
            return {
              id,
              turns: m.turns.length,
              updatedAt: m.updatedAt,
              lastRequirement: m.turns.at(-1)?.requirement ?? '',
              projectName: m.turns.at(-1)?.planSummary?.split(' / ')[0] ?? '',
              outDir: m.outDir ?? null,
            };
          })
          .filter((x): x is NonNullable<typeof x> => x !== null)
          .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
        sendJson(res, 200, { sessions });
        return;
      }
      // 读取单个会话的历史轮次
      if (req.method === 'GET' && url.startsWith('/api/session?')) {
        const id = new URL(url, 'http://localhost').searchParams.get('id') ?? '';
        const store = new SessionStore();
        const m = SessionStore.isValidId(id) ? store.load(id) : null;
        if (!m) {
          sendJson(res, 404, { error: '会话不存在' });
          return;
        }
        sendJson(res, 200, {
          id: m.id,
          turns: m.turns,
          updatedAt: m.updatedAt,
          hasSnapshot: Boolean(m.codeSnapshot?.files.length),
          contextTokens: m.contextTokens,
          lastVerify: m.lastVerify ?? null,
          outDir: m.outDir ?? null,
          // 上一轮源码快照：续接会话后左栏可直接浏览历史工程文件
          snapshotFiles: (m.codeSnapshot?.files ?? []).map((f) => ({
            path: f.path,
            status: 'ok',
            content: f.content,
          })),
        });
        return;
      }
      // 删除会话（只删记忆文件，不动已生成的工程目录）
      if (req.method === 'DELETE' && url.startsWith('/api/session?')) {
        const id = new URL(url, 'http://localhost').searchParams.get('id') ?? '';
        if (!SessionStore.isValidId(id)) {
          sendJson(res, 400, { error: '非法会话 id' });
          return;
        }
        const ok = new SessionStore().delete(id);
        sendJson(res, ok ? 200 : 404, ok ? { ok: true, id } : { error: '会话不存在' });
        return;
      }
      if (req.method === 'POST' && (url === '/api/generate' || url === '/api/generate/stream')) {
        const streaming = url.endsWith('/stream');
        const raw = await readBody(req);
        let requirement: string;
        let llm: LlmConfig;
        let opts: GenerateOptions;
        let openAfter: boolean;
        try {
          ({ requirement, llm, opts, openFolder: openAfter } = buildGenerateRequest(JSON.parse(raw) as GenerateBody, defaults));
        } catch (err) {
          sendJson(res, 400, { error: (err as Error).message });
          return;
        }

        console.log(
          `[generate${streaming ? ' stream' : ''}] baseURL=${llm.baseURL} model=${llm.model} hasKey=${Boolean(llm.apiKey)} platform=${opts.platform || 'auto'} req="${requirement.slice(0, 60)}"`,
        );

        // 客户端中途断开（关页面 / 点「停止」）→ 取消后台生成：不再发起 LLM 请求，未排队的文件不再生成
        const ac = new AbortController();
        opts.signal = ac.signal;
        res.on('close', () => {
          if (!res.writableEnded) ac.abort();
        });

        if (streaming) {
          // SSE 流式接口：各阶段进度实时推送，结束时推一条 done 事件携带完整结果
          res.writeHead(200, {
            'Content-Type': 'text/event-stream; charset=utf-8',
            'Cache-Control': 'no-cache, no-transform',
            Connection: 'keep-alive',
            'X-Accel-Buffering': 'no',
          });
          res.write(': connected\n\n');
          // 注意：Node 新版里 req 的 'close' 在请求体读完后就会触发，不能用它判断客户端断开；
          // 应监听 res 的 close，并用 writableEnded 区分「我们正常 end()」与「客户端中途断开」。
          let closed = false;
          res.on('close', () => {
            if (!res.writableEnded) closed = true;
          });
          const push = (event: string, data: unknown) => {
            if (!closed) sseWrite(res, event, data);
          };
          opts.onProgress = (ev: ProgressEvent) => push('progress', ev);
          try {
            const r = await runEmbedForge(requirement, llm, opts);
            if (openAfter) openFolder(r.outDir);
            if (r.result.failedFiles.length) {
              for (const f of r.result.failedFiles) console.error(`[generate] FAILED ${f.path}: ${f.error ?? 'unknown'}`);
            } else {
              console.log(`[generate] OK ${r.result.aiGeneratedCount} AI files generated`);
            }
            push('done', buildGenerateResponse(r));
          } catch (err) {
            if (ac.signal.aborted) {
              console.log('[generate] 客户端已断开，本轮生成已取消');
            } else {
              console.error(`[generate] ERROR ${(err as Error).message}`);
            }
            push('error', { error: (err as Error).message });
          } finally {
            res.end();
          }
          return;
        }

        const r = await runEmbedForge(requirement, llm, opts);
        if (r.result.failedFiles.length) {
          for (const f of r.result.failedFiles) {
            console.error(`[generate] FAILED ${f.path}: ${f.error ?? 'unknown'}`);
          }
        } else {
          console.log(`[generate] OK ${r.result.aiGeneratedCount} AI files generated`);
        }
        if (openAfter) openFolder(r.outDir);
        sendJson(res, 200, buildGenerateResponse(r));
        return;
      }
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
    } catch (err) {
      sendJson(res, 500, { error: (err as Error).message });
    }
  });

  server.listen(cfg.port, cfg.host);
  return { server, url: `http://${cfg.host}:${cfg.port}` };
}
