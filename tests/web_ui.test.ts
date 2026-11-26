import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { UI_HTML } from '../src/web/ui.js';

/**
 * Web 页面脚本是写在模板字符串里的：任何漏写成单反斜杠的 \n 都会让下发到浏览器的 JS 直接 SyntaxError，
 * 整页交互（SSE 解析、发送、会话列表）全部失效，而 tsc 对此毫无感知。
 * 这里把真实下发的脚本抠出来用 node --check 做语法校验。
 */
describe('Web UI', () => {
  it('下发给浏览器的内联脚本能通过 JS 语法检查', () => {
    const m = UI_HTML.match(/<script>([\s\S]*?)<\/script>/);
    expect(m).not.toBeNull();
    const dir = mkdtempSync(join(tmpdir(), 'ef-ui-'));
    const file = join(dir, 'page.js');
    writeFileSync(file, m![1], 'utf8');
    try {
      expect(() => execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' })).not.toThrow();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('JS 依赖的 DOM id 都在页面里（改名会让对应功能静默失效）', () => {
    const ids = [
      'projToggle', 'sessLabel', 'newSessBtn', 'cfgToggle', 'projectPane', 'refreshSessions', 'sessBlock', 'sessCount',
      'sessList', 'fileBlock', 'fileCount', 'fileTreeBody', 'chatHistory', 'reqInput', 'sendBtn', 'codeCol', 'tabsBar',
      'closeCodeBtn', 'codeEmpty', 'codeViewer', 'codeLines', 'codeContent', 'cfgPane', 'base', 'model', 'key',
      'contextTokens', 'platform', 'verifyChk', 'skeletonChk', 'openChk', 'buildSystem', 'attachInput', 'attList',
      'noSkills', 'skillsList', 'terminal', 'termHeader', 'termCount', 'termClear', 'termBody',
    ];
    for (const id of ids) {
      expect(UI_HTML, `缺少 id="${id}"`).toMatch(new RegExp(`id="${id}"`));
    }
  });
});
