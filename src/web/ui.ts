/** EmbedForge Web UI v0.10 — 未来感 × 博客风：深空底 + 霓虹玻璃卡片 + 文章流式对话 */
export const UI_HTML = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>EmbedForge — 嵌入式 AI 开发 Agent</title>
<style>
  :root{
    --bg:#070a14; --bg2:#0b1020; --bg3:#121a2e; --bg-hover:#182338;
    --text:#e6eaf2; --muted:#8b94a7; --border:rgba(255,255,255,0.08);
    --accent:#22d3ee; --accent2:#8b5cf6; --green:#34d399; --red:#fb7185;
    --yellow:#fbbf24; --purple:#a78bfa; --orange:#fb923c;
    --glass:rgba(255,255,255,0.03); --glass2:rgba(255,255,255,0.055);
    --mono:'Cascadia Code','JetBrains Mono','Consolas','Monaco',monospace;
    --sans:'Inter','Segoe UI','PingFang SC','Microsoft YaHei',system-ui,sans-serif;
  }
  *{box-sizing:border-box;margin:0;padding:0;}
  body{font-family:var(--sans);background:var(--bg);color:var(--text);height:100vh;display:flex;flex-direction:column;overflow:hidden;font-size:13.5px;line-height:1.6;-webkit-font-smoothing:antialiased;}
  ::selection{background:rgba(34,211,238,0.3);}

  /* ===== 背景特效：网格 + 两团霓虹光晕（纯装饰，不接收事件） ===== */
  .bg-fx{position:fixed;inset:0;z-index:0;pointer-events:none;overflow:hidden;}
  .bg-fx .grid{position:absolute;inset:0;
    background-image:linear-gradient(rgba(255,255,255,0.035) 1px,transparent 1px),linear-gradient(90deg,rgba(255,255,255,0.035) 1px,transparent 1px);
    background-size:44px 44px;
    -webkit-mask-image:radial-gradient(ellipse at 50% 0%,#000 0%,transparent 72%);
    mask-image:radial-gradient(ellipse at 50% 0%,#000 0%,transparent 72%);}
  .bg-fx .glow{position:absolute;border-radius:50%;filter:blur(90px);}
  .bg-fx .g1{width:560px;height:560px;left:-180px;top:-220px;background:radial-gradient(circle,rgba(34,211,238,0.55) 0%,transparent 70%);}
  .bg-fx .g2{width:640px;height:640px;right:-240px;bottom:-280px;background:radial-gradient(circle,rgba(139,92,246,0.5) 0%,transparent 70%);}
  .topbar,.main,.terminal{position:relative;z-index:1;}

  /* ===== 顶栏 ===== */
  .topbar{height:48px;display:flex;align-items:center;padding:0 16px;gap:12px;flex-shrink:0;border-bottom:1px solid var(--border);background:rgba(7,10,20,0.9);}
  .topbar .spacer{flex:1;}
  .logo{display:flex;align-items:center;gap:10px;font-weight:700;font-size:15px;letter-spacing:0.2px;color:var(--text);}
  .logo .logo-mark{display:inline-grid;place-items:center;width:26px;height:26px;border-radius:8px;background:linear-gradient(135deg,var(--accent),var(--accent2));color:#05070d;font-family:var(--mono);font-size:10.5px;font-weight:800;letter-spacing:0.5px;box-shadow:0 0 18px rgba(34,211,238,0.35);}
  .logo .logo-sub{font-weight:400;font-size:11px;color:var(--muted);margin-left:4px;letter-spacing:0.3px;}
  .logo .ver{font-family:var(--mono);font-size:10px;color:var(--accent);border:1px solid rgba(34,211,238,0.35);padding:1px 7px;border-radius:6px;background:rgba(34,211,238,0.08);}
  .topbar .sess-info{font-size:12px;color:var(--muted);}
  .topbar .sess-info .pill{font-family:var(--mono);background:rgba(34,211,238,0.1);color:var(--accent);padding:2px 9px;border-radius:10px;font-size:10.5px;margin:0 4px;}
  .btn-mini{background:var(--glass);border:1px solid var(--border);color:var(--text);padding:5px 12px;border-radius:8px;cursor:pointer;font-size:12px;transition:all .15s ease;}
  .btn-mini:hover{border-color:rgba(34,211,238,0.5);color:var(--accent);box-shadow:0 0 14px rgba(34,211,238,0.15);}
  .icon-btn{background:none;border:none;color:var(--muted);cursor:pointer;padding:4px 6px;border-radius:6px;font-size:14px;line-height:1;}
  .icon-btn:hover{background:var(--bg-hover);color:var(--text);}

  /* ===== 主区域：左项目区 / 中文章流 / 右代码 / 最右配置 ===== */
  .main{flex:1;display:flex;overflow:hidden;min-height:0;}

  /* 左栏：项目工程区 */
  .project-pane{width:250px;display:flex;flex-direction:column;flex-shrink:0;min-width:0;border-right:1px solid var(--border);background:rgba(10,14,28,0.84);}
  .pane-head{display:flex;align-items:center;gap:6px;padding:12px 14px;border-bottom:1px solid var(--border);flex-shrink:0;}
  .pane-head .t,.section-title{font-size:10.5px;font-weight:700;color:var(--muted);text-transform:uppercase;letter-spacing:0.14em;}
  .section-title{margin-bottom:10px;display:flex;align-items:center;gap:8px;}
  .section-title::after{content:'';flex:1;height:1px;background:linear-gradient(90deg,var(--border),transparent);}
  .pane-head .spacer{flex:1;}

  .project-scroll{flex:1;overflow-y:auto;min-height:0;}
  .proj-block{border-bottom:1px solid var(--border);}
  .proj-block-head{display:flex;align-items:center;gap:6px;padding:10px 14px;cursor:pointer;user-select:none;}
  .proj-block-head:hover{background:var(--bg-hover);}
  .proj-block-head .caret{color:var(--muted);font-size:10px;width:10px;flex-shrink:0;}
  .proj-block-head .name{flex:1;font-size:12px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
  .proj-block-head .badge{font-family:var(--mono);background:rgba(34,211,238,0.1);color:var(--accent);padding:1px 7px;border-radius:10px;font-size:10px;flex-shrink:0;}
  .proj-block-body{padding:2px 8px 10px;}
  .proj-block.collapsed .proj-block-body{display:none;}

  .sess-item{position:relative;padding:7px 30px 7px 10px;border-radius:8px;cursor:pointer;font-size:12px;color:var(--muted);white-space:nowrap;line-height:1.5;border:1px solid transparent;transition:all .15s ease;}
  .sess-item:hover{background:var(--bg-hover);color:var(--text);}
  .sess-item.active{background:rgba(34,211,238,0.08);border-color:rgba(34,211,238,0.3);color:var(--text);}
  .sess-item .meta{font-size:10px;color:var(--muted);display:block;font-family:var(--mono);overflow:hidden;text-overflow:ellipsis;}
  .sess-title{display:block;overflow:hidden;text-overflow:ellipsis;}
  .sess-del{position:absolute;right:7px;top:50%;transform:translateY(-50%);width:18px;height:18px;padding:0;border-radius:6px;border:1px solid transparent;background:transparent;color:var(--muted);font-size:15px;line-height:16px;text-align:center;cursor:pointer;opacity:0;transition:all .15s ease;}
  .sess-item:hover .sess-del{opacity:1;}
  .sess-del:hover{background:rgba(243,139,168,0.15);border-color:rgba(243,139,168,0.4);color:var(--red);}

  .tree-empty{padding:14px 12px;color:var(--muted);font-size:11.5px;line-height:1.6;}
  .dir-node{padding:10px 14px 2px;font-size:10.5px;color:var(--muted);font-weight:700;letter-spacing:0.08em;text-transform:uppercase;display:flex;align-items:center;gap:6px;}
  .dir-node .dir-ic{color:var(--accent);font-size:9px;}
  .file-node{display:flex;align-items:center;gap:8px;padding:4px 14px 4px 20px;border-radius:6px;cursor:pointer;font-size:12px;color:var(--muted);transition:all .12s ease;}
  .file-node:hover{background:var(--bg-hover);color:var(--text);}
  .file-node.active{background:rgba(34,211,238,0.08);color:var(--text);}
  .file-node .icon{flex-shrink:0;font-family:var(--mono);font-size:9.5px;font-weight:700;color:var(--accent);background:rgba(34,211,238,0.1);border:1px solid rgba(34,211,238,0.25);border-radius:5px;padding:0 5px;min-width:22px;text-align:center;line-height:16px;}
  .file-node .path{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-family:var(--mono);font-size:11.5px;}
  .file-node .tag{font-size:10px;padding:1px 7px;border-radius:8px;flex-shrink:0;font-family:var(--mono);}
  .file-node .tag.ok{background:rgba(52,211,153,0.12);color:var(--green);}
  .file-node .tag.fail{background:rgba(251,113,133,0.12);color:var(--red);}
  .file-node .tag.tpl{background:rgba(34,211,238,0.12);color:var(--accent);}

  /* 右栏：配置 */
  .sidebar{width:264px;display:flex;flex-direction:column;flex-shrink:0;overflow-y:auto;border-left:1px solid var(--border);background:rgba(10,14,28,0.84);transition:width .15s ease;}
  .sidebar.collapsed{width:0;border-left:none;overflow:hidden;}
  .sidebar .section{padding:14px 16px;border-bottom:1px solid var(--border);}
  .sidebar label{display:block;font-size:11.5px;color:var(--muted);margin:8px 0 4px;}
  .sidebar input,.sidebar select{width:100%;background:var(--bg);border:1px solid var(--border);color:var(--text);padding:7px 10px;border-radius:8px;font-size:12.5px;outline:none;transition:all .15s ease;}
  .sidebar input:focus,.sidebar select:focus{border-color:rgba(34,211,238,0.6);box-shadow:0 0 0 3px rgba(34,211,238,0.12);}
  .sidebar select option{background:var(--bg2);}
  .sidebar input[type=file]{padding:5px;font-size:11px;color:var(--muted);font-family:var(--mono);}
  .sidebar input[type=checkbox]{width:auto;accent-color:var(--accent);}
  .att-list{margin-top:6px;display:flex;flex-direction:column;gap:4px;}
  .att{display:flex;align-items:center;gap:6px;background:var(--glass);border:1px solid var(--border);padding:5px 9px;border-radius:8px;font-size:11.5px;}
  .att .n{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-family:var(--mono);}
  .att .rm{background:none;border:none;color:var(--muted);cursor:pointer;font-size:13px;padding:0 2px;}
  .att .rm:hover{color:var(--red);}
  .hint{font-size:11px;color:var(--muted);margin-top:7px;line-height:1.5;}

  .skills-list{max-height:180px;overflow-y:auto;display:flex;flex-direction:column;gap:2px;margin-top:4px;}
  .skill-item{display:flex;align-items:flex-start;gap:8px;padding:6px 8px;border-radius:8px;cursor:pointer;font-size:11.5px;border:1px solid transparent;}
  .skill-item:hover{background:var(--bg-hover);border-color:var(--border);}
  .skill-item input{margin-top:3px;flex-shrink:0;width:auto;accent-color:var(--accent);}
  .skill-name{color:var(--text);font-weight:600;font-size:11.5px;}
  .skill-src{margin-left:6px;padding:0 5px;border-radius:6px;font-size:9.5px;color:var(--accent);border:1px solid rgba(34,211,238,.35);}
  .skill-desc{color:var(--muted);font-size:10.5px;line-height:1.4;margin-top:1px;}
  .skills-list.disabled .skill-item{opacity:0.35;pointer-events:none;}
  .no-skills-row{display:flex;align-items:center;gap:8px;margin-top:6px;font-size:11.5px;color:var(--text);cursor:pointer;}

  /* ===== 中栏：文章流式对话 ===== */
  .chat-col{flex:1;display:flex;flex-direction:column;min-width:0;}
  .chat-history{flex:1;overflow-y:auto;padding:36px 28px 28px;display:flex;flex-direction:column;gap:28px;}
  .chat-history > *{width:100%;max-width:820px;margin:0 auto;}

  /* 首屏：博客式 hero */
  .welcome{padding:44px 24px 20px;display:flex;flex-direction:column;align-items:center;text-align:center;}
  .hero-badge{font-family:var(--mono);font-size:10.5px;letter-spacing:0.2em;text-transform:uppercase;color:var(--accent);border:1px solid rgba(34,211,238,0.35);padding:4px 12px;border-radius:999px;background:rgba(34,211,238,0.06);}
  .welcome h3{margin-top:22px;font-size:34px;line-height:1.25;font-weight:800;letter-spacing:-0.5px;background:linear-gradient(90deg,#f3f6fb 0%,#9ad8ff 55%,#c4b5fd 100%);-webkit-background-clip:text;background-clip:text;color:transparent;}
  .welcome p{margin-top:14px;font-size:14px;line-height:1.8;color:var(--muted);max-width:560px;}
  .welcome .examples{margin-top:26px;display:flex;flex-wrap:wrap;gap:10px;justify-content:center;}
  .welcome .ex{background:var(--glass);border:1px solid var(--border);padding:8px 16px;border-radius:999px;font-size:12.5px;cursor:pointer;color:var(--text);transition:all .15s ease;}
  .welcome .ex::before{content:'↗ ';color:var(--accent);}
  .welcome .ex:hover{border-color:rgba(34,211,238,0.6);color:var(--accent);box-shadow:0 0 20px rgba(34,211,238,0.15);transform:translateY(-1px);}

  /* 一轮对话 = 一张文章卡；用户需求 = 右侧引用卡 */
  .turn{display:flex;flex-direction:column;gap:6px;}
  .turn.user{align-items:flex-end;}
  .turn.ai{align-items:stretch;}
  .turn .who{font-size:11px;color:var(--muted);padding:0 6px;font-family:var(--mono);letter-spacing:0.05em;}
  .turn.user .bubble{max-width:72%;padding:12px 16px;border-radius:14px 14px 4px 14px;font-size:14px;line-height:1.7;word-break:break-word;background:linear-gradient(135deg,rgba(34,211,238,0.16),rgba(139,92,246,0.16));border:1px solid rgba(34,211,238,0.3);color:var(--text);}
  .turn.ai .bubble{padding:20px 22px;border-radius:16px;background:rgba(11,16,32,0.72);border:1px solid var(--border);box-shadow:0 24px 60px -36px rgba(0,0,0,0.9),inset 0 1px 0 rgba(255,255,255,0.04);font-size:14px;line-height:1.7;word-break:break-word;}
  .turn.ai .bubble .meta{display:flex;align-items:center;gap:10px;flex-wrap:wrap;font-size:12px;color:var(--muted);margin-bottom:12px;padding-bottom:12px;border-bottom:1px solid var(--border);}
  .turn.ai .bubble .meta::before{content:'EF';display:inline-grid;place-items:center;width:26px;height:26px;border-radius:9px;font-family:var(--mono);font-size:10px;font-weight:800;color:#05070d;background:linear-gradient(135deg,var(--accent),var(--accent2));box-shadow:0 0 14px rgba(34,211,238,0.35);}
  .turn.ai .bubble .meta .author{color:var(--text);font-weight:700;letter-spacing:0.2px;}
  .turn.ai .bubble .meta .dot-sep{opacity:0.5;}
  .turn.ai .bubble .meta .time{margin-left:auto;font-family:var(--mono);font-size:11px;}
  .turn.ai .bubble .summary{color:var(--text);font-size:14.5px;line-height:1.8;}
  .tag-ok{color:var(--green);font-weight:600;}
  .tag-fail{color:var(--red);font-weight:600;}

  /* 文章卡内的「目录」：规划 / 生成 / 编译 / 修复步骤 */
  .steps{margin-top:14px;display:flex;flex-direction:column;gap:6px;}
  .step{display:flex;align-items:center;gap:10px;font-size:12.5px;padding:9px 12px;background:var(--glass);border-radius:10px;border:1px solid var(--border);border-left:2px solid rgba(34,211,238,0.5);cursor:pointer;transition:all .15s ease;}
  .step:hover{border-color:rgba(34,211,238,0.5);background:var(--glass2);}
  .step .icon{font-size:13px;flex-shrink:0;color:var(--accent);font-family:var(--mono);}
  .step .label{color:var(--text);font-weight:600;flex-shrink:0;}
  .step .detail{color:var(--muted);flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-family:var(--mono);font-size:11.5px;}
  .step .badge{font-family:var(--mono);background:rgba(139,92,246,0.12);color:#c4b5fd;padding:1px 8px;border-radius:8px;font-size:10.5px;flex-shrink:0;}
  .step .badge.ok{background:rgba(52,211,153,0.12);color:var(--green);}
  .step .badge.fail{background:rgba(251,113,133,0.12);color:var(--red);}
  .step-expand{display:none;font-size:12px;color:var(--muted);padding:8px 12px;background:var(--bg);border-radius:0 0 10px 10px;margin-top:-6px;border:1px solid var(--border);border-top:none;line-height:1.7;font-family:var(--mono);}
  .step-expand.open{display:block;}

  /* 实时进度（SSE 推送）：终端风格行，进行中转圈、完成打勾、失败打叉 */
  .live{margin-top:12px;display:flex;flex-direction:column;gap:6px;}
  .live-row{display:flex;align-items:center;gap:10px;font-size:12.5px;padding:8px 12px;background:rgba(5,7,13,0.6);border-radius:10px;border:1px solid var(--border);font-family:var(--mono);}
  .live-row .spin{display:block;width:12px;height:12px;flex-shrink:0;border:2px solid rgba(255,255,255,0.15);border-top-color:var(--accent);border-radius:50%;animation:spin 0.9s linear infinite;}
  .live-row .dot{width:14px;text-align:center;flex-shrink:0;font-size:12px;color:var(--muted);}
  .live-row.ok .dot{color:var(--green);}
  .live-row.err .dot{color:var(--red);}
  .live-row.skip .dot{color:var(--muted);}
  .live-row .label{color:var(--text);font-weight:600;flex-shrink:0;}
  .live-row .detail{color:var(--muted);flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:11.5px;}
  .live-row .cnt{color:var(--accent);font-size:11px;flex-shrink:0;font-variant-numeric:tabular-nums;}
  .live-row.active{border-color:rgba(34,211,238,0.5);box-shadow:0 0 18px -6px rgba(34,211,238,0.5);}
  .live-row.err{border-color:rgba(251,113,133,0.5);}
  @keyframes spin{to{transform:rotate(360deg);}}
  .live-filebar{display:flex;gap:4px;flex-wrap:wrap;padding:4px 12px 0;}
  .live-filebar span{font-family:var(--mono);font-size:10.5px;padding:1px 8px;border-radius:8px;background:var(--glass);color:var(--muted);border:1px solid transparent;}
  .live-filebar span.ok{color:var(--green);border-color:rgba(52,211,153,0.3);}
  .live-filebar span.err{color:var(--red);border-color:rgba(251,113,133,0.3);}

  .typing{display:flex;gap:5px;padding:12px 16px;}
  .typing span{width:6px;height:6px;border-radius:50%;background:var(--accent);animation:blink 1.2s infinite;box-shadow:0 0 10px var(--accent);}
  .typing span:nth-child(2){animation-delay:0.2s;}
  .typing span:nth-child(3){animation-delay:0.4s;}
  @keyframes blink{0%,60%,100%{opacity:0.25;}30%{opacity:1;}}

  /* 输入区：悬浮玻璃输入框 */
  .chat-input-area{padding:14px 28px 18px;flex-shrink:0;}
  .chat-input-area > *{max-width:820px;margin:0 auto;}
  .chat-input-row{display:flex;gap:10px;align-items:flex-end;padding:10px;background:rgba(11,16,32,0.8);border:1px solid var(--border);border-radius:16px;box-shadow:0 24px 60px -36px rgba(0,0,0,0.9),inset 0 1px 0 rgba(255,255,255,0.04);transition:all .2s ease;}
  .chat-input-row:focus-within{border-color:rgba(34,211,238,0.55);box-shadow:0 0 0 4px rgba(34,211,238,0.1),0 24px 60px -36px rgba(0,0,0,0.9);}
  .chat-input-row textarea{flex:1;background:transparent;border:none;color:var(--text);padding:8px 8px;font-size:14px;font-family:inherit;resize:none;outline:none;min-height:44px;max-height:140px;line-height:1.6;}
  .send-btn{background:linear-gradient(135deg,var(--accent),var(--accent2));color:#05070d;border:none;padding:10px 22px;border-radius:12px;cursor:pointer;font-size:13.5px;font-weight:700;flex-shrink:0;box-shadow:0 8px 24px -8px rgba(34,211,238,0.6);transition:all .15s ease;}
  .send-btn:hover{filter:brightness(1.1);transform:translateY(-1px);}
  .send-btn:disabled{opacity:0.5;cursor:not-allowed;transform:none;filter:none;}
  .send-btn.stop{background:linear-gradient(135deg,#f97171,#e11d74);color:#fff;box-shadow:0 8px 24px -8px rgba(243,139,168,0.7);}
  .input-hint{font-size:11px;color:var(--muted);margin-top:8px;padding:0 10px;}

  /* ===== 代码预览面板 ===== */
  .code-col{width:520px;min-width:280px;display:flex;flex-direction:column;flex-shrink:0;border-left:1px solid var(--border);background:rgba(8,12,24,0.93);}
  .code-head{display:flex;align-items:center;gap:4px;border-bottom:1px solid var(--border);flex-shrink:0;}
  .code-head .tabs-bar{flex:1;border-bottom:none;background:transparent;}
  .code-head .icon-btn{flex-shrink:0;margin-right:8px;font-size:12px;}
  .tabs-bar{display:flex;align-items:center;border-bottom:1px solid var(--border);overflow-x:auto;flex-shrink:0;min-height:36px;}
  .tab{display:flex;align-items:center;gap:8px;padding:8px 12px;font-size:12px;cursor:pointer;border-right:1px solid var(--border);white-space:nowrap;color:var(--muted);font-family:var(--mono);transition:all .15s ease;}
  .tab:hover{background:var(--bg-hover);color:var(--text);}
  .tab.active{color:var(--text);box-shadow:inset 0 -2px 0 var(--accent);background:rgba(34,211,238,0.06);}
  .tab .close{color:var(--muted);font-size:14px;padding:0 2px;border-radius:4px;}
  .tab .close:hover{color:var(--red);background:rgba(251,113,133,0.12);}
  .code-empty{flex:1;display:flex;align-items:center;justify-content:center;color:var(--muted);font-size:13px;text-align:center;padding:20px;}
  .code-viewer{flex:1;overflow:auto;display:flex;font-family:var(--mono);font-size:12.5px;line-height:1.65;min-height:0;}
  .code-lines{padding:12px 0;color:rgba(139,148,167,0.6);text-align:right;user-select:none;flex-shrink:0;border-right:1px solid var(--border);background:rgba(5,7,13,0.5);}
  .code-lines div{padding:0 10px;min-width:40px;}
  .code-content{padding:12px 16px;white-space:pre;flex:1;color:#dbe2ef;overflow-x:auto;}
  .code-content .kw{color:#c4b5fd;}
  .code-content .type{color:#67e8f9;}
  .code-content .str{color:#86efac;}
  .code-content .num{color:#fcd34d;}
  .code-content .com{color:#6b7280;font-style:italic;}
  .code-content .pre{color:#f9a8d4;}

  /* ===== 底部终端 ===== */
  .terminal{flex-shrink:0;border-top:1px solid var(--border);background:rgba(5,7,13,0.94);transition:height 0.2s;}
  .terminal-header{padding:7px 16px;display:flex;align-items:center;gap:10px;cursor:pointer;font-size:12px;color:var(--muted);border-bottom:1px solid var(--border);}
  .terminal-header:hover{color:var(--text);}
  .terminal-header .title{font-weight:700;color:var(--text);text-transform:uppercase;letter-spacing:0.14em;font-size:10.5px;}
  .terminal-header .title::before{content:'●';color:var(--green);margin-right:8px;font-size:9px;text-shadow:0 0 8px var(--green);}
  .terminal-header .spacer{flex:1;}
  .terminal-header .clear-btn{background:none;border:none;color:var(--muted);cursor:pointer;font-size:11.5px;padding:2px 8px;border-radius:6px;}
  .terminal-header .clear-btn:hover{color:var(--red);background:rgba(251,113,133,0.12);}
  .terminal-body{height:150px;overflow-y:auto;padding:8px 16px;font-family:var(--mono);font-size:11.5px;line-height:1.8;}
  .terminal-body.collapsed{display:none;}
  .term-line{display:flex;gap:10px;align-items:baseline;}
  .term-time{color:rgba(139,148,167,0.7);font-size:10.5px;flex-shrink:0;}
  .term-tag{padding:1px 8px;border-radius:6px;font-size:10px;font-weight:700;flex-shrink:0;letter-spacing:0.06em;}
  .term-tag.info{background:rgba(34,211,238,0.12);color:var(--accent);}
  .term-tag.ok{background:rgba(52,211,153,0.12);color:var(--green);}
  .term-tag.warn{background:rgba(251,191,36,0.12);color:var(--yellow);}
  .term-tag.err{background:rgba(251,113,133,0.12);color:var(--red);}
  .term-msg{color:#c9d2e0;word-break:break-word;}
  .term-msg.muted{color:var(--muted);}

  /* ===== 响应式：对话区始终可读，空间不足时侧栏收缩、代码/配置转浮层 ===== */
  @media (max-width:1500px){
    .project-pane{width:220px;}
    .sidebar{width:244px;}
    .code-col{width:460px;}
  }
  @media (max-width:1320px){
    .project-pane{width:200px;}
    .sidebar{width:232px;}
    .code-col{width:400px;}
  }
  @media (max-width:1180px){
    .main{position:relative;}
    .project-pane{width:190px;}
    .sidebar{width:220px;}
    .code-col{position:absolute;right:0;top:0;bottom:0;width:min(560px,72vw);z-index:30;box-shadow:-8px 0 24px rgba(0,0,0,0.5);}
  }
  @media (max-width:980px){
    .sidebar{position:absolute;right:0;top:0;bottom:0;z-index:40;box-shadow:-8px 0 24px rgba(0,0,0,0.45);}
    .code-col{width:min(520px,80vw);z-index:35;}
    .turn.user .bubble{max-width:90%;}
  }
  @media (max-width:760px){
    .project-pane{position:absolute;left:0;top:0;bottom:0;z-index:45;width:220px;box-shadow:8px 0 24px rgba(0,0,0,0.45);}
    .turn.user .bubble{max-width:94%;}
    .welcome h3{font-size:26px;}
  }

  ::-webkit-scrollbar{width:8px;height:8px;}
  ::-webkit-scrollbar-track{background:transparent;}
  ::-webkit-scrollbar-thumb{background:rgba(255,255,255,0.1);border-radius:8px;}
  ::-webkit-scrollbar-thumb:hover{background:rgba(255,255,255,0.18);}
</style>
</head>
<body>
<div class="bg-fx"><div class="grid"></div><div class="glow g1"></div><div class="glow g2"></div></div>

<!-- 顶栏 -->
<div class="topbar">
  <button class="icon-btn" id="projToggle" title="收起/展开项目区">☰</button>
  <div class="logo"><span class="logo-mark">EF</span>EmbedForge <span class="logo-sub">嵌入式 AI 开发 Agent</span><span class="ver">v0.10</span></div>
  <div class="spacer"></div>
  <div class="sess-info" id="sessLabel">新会话</div>
  <button class="btn-mini" id="newSessBtn">＋ 新会话</button>
  <button class="btn-mini" id="cfgToggle" title="模型与附件配置">⚙ 配置</button>
</div>

<!-- 主区域 -->
<div class="main">

  <!-- 左栏：项目工程区（会话 + 文件树） -->
  <div class="project-pane" id="projectPane">
    <div class="pane-head">
      <span class="t">项目工程</span>
      <span class="spacer"></span>
      <button class="icon-btn" id="refreshSessions" title="刷新本地会话">⟳</button>
    </div>
    <div class="project-scroll">
      <div class="proj-block" id="sessBlock">
        <div class="proj-block-head" data-toggle="sessBlock">
          <span class="caret">▾</span>
          <span class="name">本地会话</span>
          <span class="badge" id="sessCount">0</span>
        </div>
        <div class="proj-block-body">
          <div id="sessList"><div class="tree-empty">暂无历史会话</div></div>
        </div>
      </div>
      <div class="proj-block" id="fileBlock">
        <div class="proj-block-head" data-toggle="fileBlock">
          <span class="caret">▾</span>
          <span class="name">工程文件</span>
          <span class="badge" id="fileCount">—</span>
        </div>
        <div class="proj-block-body">
          <div id="fileTreeBody"><div class="tree-empty">生成后显示工程文件结构</div></div>
        </div>
      </div>
    </div>
  </div>

  <!-- 中栏：文章流式对话 -->
  <div class="chat-col">
    <div class="chat-history" id="chatHistory">
      <div class="welcome">
        <div class="hero-badge">Embedded · AI Agent · Build-Ready</div>
        <h3>描述需求，<br/>得到一个可编译的嵌入式工程</h3>
        <p>EmbedForge 自动完成工程规划、代码生成、五维审查与编译验证。生成后继续说迭代需求，Agent 会记住当前工程。</p>
        <div class="examples">
          <div class="ex" data-ex="STM32F103 读 DHT11 温湿度，I2C OLED 显示，按键切换页面">STM32 DHT11 + OLED + 按键</div>
          <div class="ex" data-ex="ESP32 连接 WiFi，通过 MQTT 上报传感器数据">ESP32 WiFi + MQTT</div>
          <div class="ex" data-ex="Arduino Uno 控制舵机，超声波测距，超过距离报警">Arduino 舵机 + 超声波</div>
        </div>
      </div>
    </div>
    <div class="chat-input-area">
      <div class="chat-input-row">
        <textarea id="reqInput" placeholder="输入需求，Enter 发送，Shift+Enter 换行…"></textarea>
        <button class="send-btn" id="sendBtn">生成</button>
      </div>
      <div class="input-hint">同一会话自动保留上下文记忆；骨架+驱动已模板化，AI 仅生成应用层代码。</div>
    </div>
  </div>

  <!-- 代码预览（点文件后显示） -->
  <div class="code-col" id="codeCol" style="display:none;">
    <div class="code-head">
      <div class="tabs-bar" id="tabsBar"></div>
      <button class="icon-btn" id="closeCodeBtn" title="关闭代码面板">✕</button>
    </div>
    <div class="code-empty" id="codeEmpty">点击左侧文件查看代码内容</div>
    <div class="code-viewer" id="codeViewer" style="display:none;">
      <div class="code-lines" id="codeLines"></div>
      <div class="code-content" id="codeContent"></div>
    </div>
  </div>
  <!-- 最右：配置面板（可折叠） -->
  <div class="sidebar" id="cfgPane">
    <div class="section">
      <div class="section-title">模型配置</div>
      <label>API 端点</label>
      <input id="base" placeholder="https://api.deepseek.com/v1" />
      <label>模型</label>
      <input id="model" placeholder="deepseek-chat" />
      <label>API Key（仅本地）</label>
      <input id="key" type="password" placeholder="sk-..." />
      <label>上下文窗口（token）</label>
      <input id="contextTokens" type="number" min="4000" step="1000" placeholder="128000" />
      <label>平台（留空自动推断）</label>
      <select id="platform">
        <option value="">自动推断</option>
        <option>stm32</option><option>esp32</option><option>arduino</option>
        <option>pico</option><option>avr</option><option>micropython</option>
        <option>zephyr</option><option>generic-c</option>
      </select>
      <label class="no-skills-row"><input type="checkbox" id="verifyChk"> 生成后编译验证（需本地工具链）</label>
      <label class="no-skills-row"><input type="checkbox" id="skeletonChk"> 离线骨架模式（不调模型，无需 API Key，仅生成平台骨架）</label>
      <label class="no-skills-row"><input type="checkbox" id="openChk" checked> 生成完成后打开工程目录（每个会话一个独立目录，续接会话写回同一工程）</label>
      <label>构建系统（STM32 支持四种）</label>
      <select id="buildSystem">
        <option value="make">Makefile (arm-none-eabi-gcc)</option>
        <option value="cmake">CMake</option>
        <option value="keil">Keil MDK (.uvprojx)</option>
        <option value="platformio">PlatformIO</option>
      </select>
    </div>

    <div class="section">
      <div class="section-title">附件</div>
      <input type="file" id="attachInput" multiple accept=".txt,.md,.c,.h,.cpp,.hpp,.py,.ini,.json,.yaml,.yml,.toml,.cfg,.csv,.log,.ioc,.png,.jpg,.jpeg,.webp,.gif" />
      <div class="att-list" id="attList"></div>
      <div class="hint">文本读入上下文；图片按多模态发送（需视觉模型），单张 ≤5MB。</div>
    </div>

    <div class="section">
      <div class="section-title">专家技能</div>
      <label class="no-skills-row"><input type="checkbox" id="noSkills"> 全部禁用（小项目省 token）</label>
      <div class="skills-list" id="skillsList">加载中...</div>
    </div>
  </div>
</div>

<!-- 底部终端 -->
<div class="terminal" id="terminal">
  <div class="terminal-header" id="termHeader">
    <span class="title">终端日志</span>
    <span id="termCount" style="color:var(--muted);font-size:10.5px;">0 条</span>
    <div class="spacer"></div>
    <button class="clear-btn" id="termClear">清空</button>
  </div>
  <div class="terminal-body" id="termBody"></div>
</div>

<script>
function esc(s){ return String(s).replace(/[&<>"']/g, function(c){ return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]; }); }

var state = {
  sessionId: null,
  turns: [],
  latestPlan: null,
  latestResult: null,
  selected: -1,
  attachments: [],
  sending: false,
  abort: null,       // 当前生成的 AbortController；点「停止」时 abort
  openTabs: [],      // 已打开的文件路径
  activeTab: null,   // 当前激活的文件路径
};

var historyEl = document.getElementById('chatHistory');
var reqInput = document.getElementById('reqInput');
var sendBtn = document.getElementById('sendBtn');

/* ===== 终端日志 ===== */
var termBody = document.getElementById('termBody');
var termCount = 0;
function termLog(msg, tag){
  tag = tag || 'info';
  var now = new Date();
  var t = now.toTimeString().slice(0,8);
  var div = document.createElement('div');
  div.className = 'term-line';
  div.innerHTML = '<span class="term-time">'+t+'</span><span class="term-tag '+tag+'">'+tag.toUpperCase()+'</span><span class="term-msg">'+esc(msg)+'</span>';
  termBody.appendChild(div);
  termCount++;
  document.getElementById('termCount').textContent = termCount + ' 条';
  termBody.scrollTop = termBody.scrollHeight;
}
document.getElementById('termHeader').addEventListener('click', function(e){
  if(e.target.id === 'termClear') return;
  termBody.classList.toggle('collapsed');
});
document.getElementById('termClear').addEventListener('click', function(e){
  e.stopPropagation();
  termBody.innerHTML = '';
  termCount = 0;
  document.getElementById('termCount').textContent = '0 条';
});

/* ===== 附件 ===== */
document.getElementById('attachInput').addEventListener('change', function(e){
  var files = Array.prototype.slice.call(e.target.files || []);
  files.forEach(function(f){
    var isImg = /^image\\//.test(f.type);
    var reader = new FileReader();
    reader.onload = function(){
      state.attachments.push({ name:f.name, kind: isImg ? 'image' : 'text', content: reader.result });
      renderAttachments();
      termLog('附件已加载: ' + f.name + ' (' + (isImg?'图片':'文本') + ')', 'info');
    };
    if(isImg) reader.readAsDataURL(f); else reader.readAsText(f);
  });
  e.target.value = '';
});
function renderAttachments(){
  var el = document.getElementById('attList');
  el.innerHTML = '';
  state.attachments.forEach(function(a, i){
    var div = document.createElement('div');
    div.className = 'att';
    div.innerHTML = '<div class="n">'+esc(a.name)+'</div>';
    var rm = document.createElement('button');
    rm.className='rm'; rm.textContent='×';
    rm.addEventListener('click', function(){ state.attachments.splice(i,1); renderAttachments(); });
    div.appendChild(rm);
    el.appendChild(div);
  });
}

/* ===== 专家技能 ===== */
function loadSkills(){
  fetch('/api/skills').then(function(r){ return r.json(); }).then(function(d){
    var list = document.getElementById('skillsList');
    if(!d.skills || !d.skills.length){ list.innerHTML = '<div style="padding:6px;color:var(--muted);font-size:11px;">无可用技能</div>'; return; }
    list.innerHTML = '';
    d.skills.forEach(function(sk){
      var label = document.createElement('label');
      label.className = 'skill-item';
      label.innerHTML = '<input type="checkbox" class="skill-cb" value="'+esc(sk.name)+'" checked>'
        + '<div><span class="skill-name">'+esc(sk.name)+'</span>'
        + (sk.source && sk.source !== 'builtin' ? '<span class="skill-src">'+esc(sk.source === 'project' ? '工程' : '自定义')+'</span>' : '')
        + '<div class="skill-desc">'+esc(sk.description||'')+'</div></div>';
      list.appendChild(label);
    });
  }).catch(function(){ document.getElementById('skillsList').innerHTML = '<div style="padding:6px;color:var(--red);font-size:11px;">加载失败</div>'; });
}
document.getElementById('noSkills').addEventListener('change', function(e){
  var list = document.getElementById('skillsList');
  if(e.target.checked){ list.classList.add('disabled'); termLog('已禁用所有专家技能', 'warn'); }
  else { list.classList.remove('disabled'); termLog('已启用专家技能自动匹配', 'info'); }
});
loadSkills();
function getSelectedSkills(){
  if(document.getElementById('noSkills').checked) return [];
  var cbs = document.querySelectorAll('.skill-cb:checked');
  var arr = [];
  cbs.forEach(function(cb){ arr.push(cb.value); });
  return arr;
}

/* ===== 面板折叠与切换 ===== */
document.getElementById('cfgToggle').addEventListener('click', function(){
  var cfg = document.getElementById('cfgPane');
  var willOpen = cfg.classList.contains('collapsed');
  cfg.classList.toggle('collapsed');
  cfg.dataset.userToggled = '1';
  // 窄屏展开配置时收起代码浮层，保证同一时刻只有一个浮层
  if(willOpen && window.innerWidth <= 1180 && state.openTabs.length){
    state.openTabs = [];
    state.activeTab = null;
    renderTabs();
    renderCode();
  }
});
document.getElementById('projToggle').addEventListener('click', function(){
  var p = document.getElementById('projectPane');
  p.style.display = (p.style.display === 'none') ? 'flex' : 'none';
});

/* 窄屏默认收起配置浮层，避免开屏遮住对话区 */
function applyResponsiveDefaults(){
  var cfg = document.getElementById('cfgPane');
  if(!cfg || cfg.dataset.userToggled) return;
  if(window.innerWidth <= 980) cfg.classList.add('collapsed');
  else cfg.classList.remove('collapsed');
}
/**
 * 窄屏浮层互斥：<=1180 时代码面板与配置面板都是绝对定位浮层，
 * 同时展开会把对话区整个盖住。保证任何时刻至多一个浮层可见。
 */
function enforceSingleOverlay(){
  if(window.innerWidth > 1180) return;
  var cfg = document.getElementById('cfgPane');
  if(!cfg) return;
  if(state.openTabs.length > 0 && !cfg.classList.contains('collapsed')){
    cfg.classList.add('collapsed');
  }
}
function onViewportChange(){
  applyResponsiveDefaults();
  enforceSingleOverlay();
}
window.addEventListener('resize', onViewportChange);
applyResponsiveDefaults();

/* 关闭代码面板（窄屏浮层时尤其需要） */
document.getElementById('closeCodeBtn').addEventListener('click', function(){
  state.openTabs = [];
  state.activeTab = null;
  renderTabs();
  renderCode();
  renderFileTree();
  termLog('已关闭代码面板', 'info');
});

document.addEventListener('click', function(e){
  var head = e.target.closest ? e.target.closest('[data-toggle]') : null;
  if(!head) return;
  var block = document.getElementById(head.getAttribute('data-toggle'));
  if(!block) return;
  block.classList.toggle('collapsed');
  var caret = head.querySelector('.caret');
  if(caret) caret.textContent = block.classList.contains('collapsed') ? '▸' : '▾';
});

/* ===== 本地会话列表 ===== */
/**
 * 加载本地会话列表。
 * 注意：首次在页面刚加载时发出的 fetch 可能拿到空结果（服务端会话目录刚被创建），
 * 因此失败或空结果会按退避重试几次，避免界面一直显示"暂无历史会话"。
 */
var _sessRetry = 0;
function loadSessions(retry){
  retry = retry || 0;
  fetch('/api/sessions', { cache: 'no-store' })
    .then(function(r){
      if(!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    })
    .then(function(d){
      var list = document.getElementById('sessList');
      if(!list) return;
      var arr = (d && d.sessions) || [];
      document.getElementById('sessCount').textContent = arr.length;
      if(!arr.length){
        list.innerHTML = '<div class="tree-empty">暂无历史会话</div>';
        // 首次加载为空时重试一次，排除启动竞态导致的假空
        if(retry < 2){
          setTimeout(function(){ loadSessions(retry + 1); }, 600 * (retry + 1));
        }
        return;
      }
      var html = '';
      arr.forEach(function(s){
        var active = state.sessionId === s.id ? ' active' : '';
        var turns = (s.turns === undefined) ? '' : s.turns + ' 轮';
        var last = s.lastRequirement || s.id;
        var proj = s.projectName ? esc(s.projectName) + ' · ' : '';
        var tip = proj + last + (s.outDir ? '\\n工程目录: ' + s.outDir : '');
        html += '<div class="sess-item'+active+'" data-sid="'+esc(s.id)+'" title="'+esc(tip)+'">'
          + '<span class="sess-title">'+esc(last.length > 26 ? last.slice(0,26) + '…' : last)+'</span>'
          + '<span class="meta">'+proj+esc(s.id)+(turns?' · '+turns:'')+'</span>'
          + '<button class="sess-del" data-del="'+esc(s.id)+'" title="删除会话">×</button></div>';
      });
      list.innerHTML = html;
      list.querySelectorAll('.sess-item').forEach(function(el){
        el.addEventListener('click', function(){ resumeSession(el.getAttribute('data-sid')); });
      });
      list.querySelectorAll('.sess-del').forEach(function(btn){
        btn.addEventListener('click', function(e){
          e.stopPropagation();
          deleteSession(btn.getAttribute('data-del'));
        });
      });
    }).catch(function(err){
      var list = document.getElementById('sessList');
      if(list) list.innerHTML = '<div class="tree-empty">会话列表加载失败：' + esc(err.message) + '</div>';
      if(retry < 2){
        setTimeout(function(){ loadSessions(retry + 1); }, 800 * (retry + 1));
      }
    });
}

/** 续接一个本地会话：拉取历史，恢复对话记录 */
function resumeSession(sid){
  if(state.sending || !sid) return;
  fetch('/api/session?id=' + encodeURIComponent(sid))
    .then(function(r){ return r.json(); })
    .then(function(d){
      if(!d || d.error){ termLog('会话读取失败: ' + ((d&&d.error)||'未知'), 'warn'); return; }
      state.sessionId = sid;
      // 字段名必须与 renderHistory 读取的一致（requirement / planSummary / files），
      // 否则历史气泡会渲染成 undefined
      state.turns = (d.turns || []).map(function(t){
        return { requirement: t.requirement, planSummary: t.planSummary, files: t.files || [], at: t.at };
      });
      state.latestPlan = null;
      // 用上一轮源码快照恢复文件树，续接后仍可浏览历史工程
      state.latestResult = (d.snapshotFiles && d.snapshotFiles.length)
        ? { files: d.snapshotFiles }
        : null;
      state.selected = state.turns.length - 1;
      state.openTabs = [];
      state.activeTab = null;
      if(d.contextTokens){
        document.getElementById('contextTokens').value = d.contextTokens;
      }
      if(d.lastVerify){
        state.latestResult = state.latestResult || { files: [] };
        state.latestResult.verify = d.lastVerify;
      }
      document.getElementById('sessLabel').innerHTML =
        '会话 <span class="pill">'+esc(sid)+'</span> · 第 '+state.turns.length+' 轮';
      renderHistory(); renderFileTree(); renderTabs(); renderCode(); loadSessions();
      termLog('已恢复会话 ' + sid + '（' + state.turns.length + ' 轮历史'
        + (state.latestResult ? '，含 ' + state.latestResult.files.length + ' 个源码快照' : '') + '）', 'ok');
      // 续接后下一轮会写回同一工程目录，先告诉用户它在哪
      if(d.outDir) termLog('工程目录: ' + d.outDir + '（续接迭代将写回此目录）', 'info');
    })
    .catch(function(){ termLog('会话读取失败', 'warn'); });
}
document.getElementById('refreshSessions').addEventListener('click', function(){
  loadSessions();
  termLog('已刷新会话列表', 'info');
});

/* 首屏加载：等 DOM 就绪后再拉会话与技能，避免启动竞态拿到空列表 */
if(document.readyState === 'loading'){
  document.addEventListener('DOMContentLoaded', function(){ loadSessions(); });
} else {
  loadSessions();
}

/* ===== 新会话 ===== */
/** 清空当前会话上下文（新建会话 / 删除当前会话后调用） */
function resetSession(){
  state.sessionId=null; state.turns=[]; state.latestPlan=null; state.latestResult=null;
  state.selected=-1; state.openTabs=[]; state.activeTab=null;
  document.getElementById('sessLabel').textContent='新会话';
  renderFileTree(); renderTabs(); renderCode(); renderHistory(); loadSessions();
}
document.getElementById('newSessBtn').addEventListener('click', function(){
  if(state.sending) return;
  resetSession();
  termLog('已开启新会话', 'info');
});

/** 删除一个历史会话（只删记忆文件；已生成的工程目录保留） */
function deleteSession(sid){
  if(state.sending) return;
  if(!confirm('删除会话「' + sid + '」？\\n只删除对话记忆，已生成的工程文件不受影响。')) return;
  fetch('/api/session?id=' + encodeURIComponent(sid), { method: 'DELETE' })
    .then(function(r){ return r.json().then(function(d){ if(!r.ok) throw new Error((d && d.error) || ('HTTP ' + r.status)); return d; }); })
    .then(function(){
      termLog('已删除会话 ' + sid, 'ok');
      if(state.sessionId === sid) resetSession(); else loadSessions();
    })
    .catch(function(err){ termLog('删除会话失败: ' + err.message, 'err'); });
}

/* ===== 示例点击 ===== */
document.addEventListener('click', function(e){
  if(e.target.classList.contains('ex')){
    reqInput.value = e.target.getAttribute('data-ex');
    reqInput.focus();
  }
});

/* ===== 发送（SSE 流式：边生成边渲染实时步骤卡） ===== */
var STAGE_ICON = { planning:'◫', generating:'≡', reviewing:'⌖', writing:'▣', verifying:'⚙', fixing:'✚', done:'◉' };
var live = null;  // 当前实时进度卡状态：{ el, rows:{stage:el}, fixingCount, files:{path:el} }

function liveReset(){
  live = { el:null, rows:{}, fixingCount:0, files:{}, genRow:null, fileBar:null };
}
function liveRender(){
  if(!live || !live.el) return;
  var rows = Object.keys(live.rows).map(function(k){ return live.rows[k]; }).filter(Boolean);
  live.el.innerHTML = '';
  rows.forEach(function(r){ live.el.appendChild(r); });
  if(live.fileBar) live.el.appendChild(live.fileBar);
  historyEl.scrollTop = historyEl.scrollHeight;
}
function liveRow(stage, label, status, detail, cnt){
  if(!live) return;
  // fixing 阶段每轮单独一行（第 1 轮、第 2 轮…），其余阶段同一行原地更新
  var key = (stage === 'fixing') ? ('fixing-' + live.fixingCount) : stage;
  var row = live.rows[key];
  if(!row){
    row = document.createElement('div');
    row.className = 'live-row';
    row.innerHTML = '<span class="dot"></span><span class="label"></span><span class="detail"></span><span class="cnt"></span>';
    live.rows[key] = row;
  }
  var icon = STAGE_ICON[stage] || '·';
  var dot = row.querySelector('.dot');
  row.className = 'live-row' + (status==='start' ? ' active' : status==='ok' ? ' ok' : status==='error' ? ' err' : status==='skip' ? ' skip' : '');
  if(status === 'start'){
    if(!dot.querySelector('.spin')){ dot.innerHTML = '<span class="spin"></span>'; }
  } else {
    dot.textContent = status==='ok' ? '✓' : status==='error' ? '✗' : '○';
  }
  row.querySelector('.label').textContent = icon + ' ' + label;
  row.querySelector('.detail').textContent = detail || '';
  row.querySelector('.detail').title = detail || '';
  row.querySelector('.cnt').textContent = cnt || '';
  liveRender();
}
function liveFile(path, status){
  if(!live) return;
  if(!live.fileBar){
    live.fileBar = document.createElement('div');
    live.fileBar.className = 'live-filebar';
  }
  var name = path.split('/').pop();
  var span = live.files[path];
  if(!span){
    span = document.createElement('span');
    span.textContent = name;
    span.title = path;
    live.files[path] = span;
    live.fileBar.appendChild(span);
  }
  span.className = status === 'ok' ? 'ok' : status === 'error' ? 'err' : '';
}
function onProgressEvent(ev){
  termLog(ev.label + (ev.file ? ' · ' + ev.file : '') + (ev.detail ? ' · ' + ev.detail : ''), ev.status === 'error' ? 'err' : ev.status === 'ok' ? 'ok' : 'info');
  if(ev.stage === 'fixing' && ev.status === 'start') live.fixingCount++;
  if(ev.stage === 'generating' && ev.file){
    liveFile(ev.file, ev.status);
    var cnt = (ev.current && ev.total) ? (ev.current + '/' + ev.total) : '';
    // 生成阶段：聚合成一行计数，避免 8 个文件刷 16 行
    liveRow('generating', '生成源码', ev.status === 'start' ? 'start' : (ev.status === 'error' ? 'error' : 'start'), ev.file, cnt);
    return;
  }
  var cnt = (ev.current && ev.total) ? (ev.current + '/' + ev.total) : '';
  liveRow(ev.stage, ev.label, ev.status, ev.detail, cnt);
}

/* 解析 SSE 文本流：按空行分事件，取 event: 与 data: 行 */
function parseSse(buffer, onEvent){
  var idx;
  while((idx = buffer.indexOf('\\n\\n')) >= 0){
    var chunk = buffer.slice(0, idx); buffer = buffer.slice(idx + 2);
    var evName = 'message', data = '';
    chunk.split('\\n').forEach(function(line){
      if(line.indexOf(':') === 0) return;          // 注释/心跳
      if(line.indexOf('event:') === 0) evName = line.slice(6).trim();
      else if(line.indexOf('data:') === 0) data += line.slice(5).trim();
    });
    if(data){ try{ onEvent(evName, JSON.parse(data)); }catch(e){ /* 忽略坏帧 */ } }
  }
  return buffer;
}

/** 文章卡时间栏：HH:MM；无效值返回空串 */
function fmtTime(v){
  if(!v) return '';
  var d = new Date(v);
  if(isNaN(d.getTime())) return '';
  return ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2);
}

/** 用户点「停止」：中断浏览器侧请求；服务端检测到连接断开后取消后台生成 */
function stopGeneration(){
  if(state.abort){ try{ state.abort.abort(); }catch(e){ /* 已中断 */ } }
  termLog('正在停止生成…', 'warn');
}

function send(){
  // 生成中再点一次按钮 = 停止：中断本次请求，服务端随之取消后台生成（不再继续调模型）
  if(state.sending){ stopGeneration(); return; }
  var req = reqInput.value.trim();
  if(!req){ reqInput.focus(); return; }
  state.sending = true;
  state.abort = new AbortController();
  sendBtn.disabled = false;
  sendBtn.classList.add('stop');
  sendBtn.textContent = '停止';
  termLog('收到需求: ' + req, 'info');

  // 先把用户气泡 + 实时进度卡挂上去，再发请求
  var userTurn = document.createElement('div');
  userTurn.className = 'turn user';
  userTurn.innerHTML = '<div class="who">你</div><div class="bubble">'+esc(req)+'</div>';
  historyEl.appendChild(userTurn);
  var aiTurn = document.createElement('div');
  aiTurn.className = 'turn ai';
  aiTurn.innerHTML = '<div class="bubble"><div class="meta"><span class="author">EmbedForge Agent</span><span class="dot-sep">·</span>正在工作…<span class="time">'+fmtTime(Date.now())+'</span></div><div class="live"></div></div>';
  historyEl.appendChild(aiTurn);
  liveReset();
  live.el = aiTurn.querySelector('.live');
  liveRow('planning', '解析需求 · 工程规划', 'start', '连接模型…');
  historyEl.scrollTop = historyEl.scrollHeight;

  fetch('/api/generate/stream', {
    method:'POST',
    headers:{'Content-Type':'application/json'},
    signal: state.abort.signal,
    body: JSON.stringify({
      requirement: req,
      baseURL: document.getElementById('base').value.trim(),
      model: document.getElementById('model').value.trim(),
      apiKey: document.getElementById('key').value.trim(),
      platform: document.getElementById('platform').value,
      buildSystem: document.getElementById('buildSystem').value,
      contextTokens: Number(document.getElementById('contextTokens').value) || undefined,
      verify: document.getElementById('verifyChk').checked,
      skeletonOnly: document.getElementById('skeletonChk').checked,
      openFolder: document.getElementById('openChk').checked,
      attachments: state.attachments,
      sessionId: state.sessionId,
      skills: getSelectedSkills(),
      noSkills: document.getElementById('noSkills').checked
    })
  }).then(function(r){
    if(!r.ok){ return r.text().then(function(t){ throw new Error(t || ('HTTP ' + r.status)); }); }
    if(!r.body){ throw new Error('浏览器不支持流式响应'); }
    var reader = r.body.getReader();
    var decoder = new TextDecoder();
    var buffer = '';
    var finished = false;
    function pump(){
      return reader.read().then(function(res){
        if(res.done){ return; }
        buffer += decoder.decode(res.value, { stream:true });
        buffer = parseSse(buffer, function(name, data){
          if(name === 'progress'){ onProgressEvent(data); }
          else if(name === 'done'){ finished = true; finalize(data); }
          else if(name === 'error'){ throw new Error(data.error || '生成失败'); }
        });
        return pump();
      });
    }
    return pump().then(function(){
      if(!finished){ throw new Error('连接提前结束，未收到结果'); }
    });
  }).catch(function(e){
    var alreadyDone = !state.sending;
    state.sending = false;
    sendBtn.disabled = false;
    sendBtn.classList.remove('stop');
    sendBtn.textContent = '生成';
    // 用户主动停止：不是错误，不弹窗；需求文本留在输入框里，方便改完重发
    if(e && e.name === 'AbortError'){
      if(alreadyDone) return;  // 结果已到达后才断开，忽略
      termLog('已手动停止生成', 'warn');
      if(live && live.el){ liveRow('done', '已停止', 'error', '本轮未写入工程'); }
      return;
    }
    termLog('请求异常: ' + e.message, 'err');
    if(live && live.el){ liveRow('done', '失败：' + e.message, 'error', ''); }
    alert('请求异常：' + e.message);
  });

  function finalize(data){
    state.sending = false;
    sendBtn.disabled = false;
    sendBtn.classList.remove('stop');
    sendBtn.textContent = '生成';
    state.sessionId = data.session.id;
    state.turns = data.session.turns || [];
    state.latestPlan = data.plan;
    state.latestResult = data.result;
    state.selected = state.turns.length - 1;
    document.getElementById('sessLabel').innerHTML = '会话 <span class="pill">'+esc(state.sessionId)+'</span> · 第 '+state.turns.length+' 轮';
    reqInput.value = '';

    var plan = data.plan, result = data.result;
    if(result.failedFiles && result.failedFiles.length){
      result.failedFiles.forEach(function(f){ termLog('文件失败: ' + f.path + ' - ' + (f.error||'未知'), 'err'); });
    }
    if(data.review){
      var rv = data.review;
      if(rv.issues && rv.issues.length){
        termLog('代码审查: 发现 ' + rv.issues.length + ' 个问题，自动修复 ' + (rv.fixedFiles?rv.fixedFiles.length:0) + ' 个文件', 'warn');
      } else {
        termLog('代码审查: 未发现问题', 'ok');
      }
    }
    var v = data.verify;
    if(v && v.attempted){
      if(v.ok){
        termLog('编译验证: ✓ 通过（' + v.command + '，' + (v.elapsedMs/1000).toFixed(1) + 's' + (v.fixAttempts && v.fixAttempts.length ? '，经 ' + v.fixAttempts.length + ' 轮自动修复' : '') + '）', 'ok');
      } else {
        termLog('编译验证: ✗ 失败（' + v.command + '）', 'err');
      }
    } else if(v){
      termLog('编译验证: 未执行（' + (v.reason||'') + '）', 'warn');
    }
    termLog('工程已写入: ' + result.outDir, 'ok');

    renderHistory();
    renderFileTree();
    loadSessions(false);
    if(result.files && result.files.length){
      var firstAi = result.files.find(function(f){ return f.status === 'ok' && f.content && f.path.indexOf('Core/Src/app') >= 0; });
      if(firstAi) openFile(firstAi.path);
    }
  }
}
sendBtn.addEventListener('click', send);
reqInput.addEventListener('keydown', function(e){
  if(e.key === 'Enter' && !e.shiftKey){ e.preventDefault(); send(); }
});

/* ===== 渲染对话历史 ===== */
function renderHistory(showTyping){
  if(state.turns.length === 0 && !showTyping){
    historyEl.innerHTML = '<div class="welcome"><div class="hero-badge">Embedded · AI Agent · Build-Ready</div><h3>描述需求，<br/>得到一个可编译的嵌入式工程</h3><p>EmbedForge 自动完成工程规划、代码生成、五维审查与编译验证。生成后继续说迭代需求，Agent 会记住当前工程。</p><div class="examples"><div class="ex" data-ex="STM32F103 读 DHT11 温湿度，I2C OLED 显示，按键切换页面">STM32 DHT11 + OLED + 按键</div><div class="ex" data-ex="ESP32 连接 WiFi，通过 MQTT 上报传感器数据">ESP32 WiFi + MQTT</div><div class="ex" data-ex="Arduino Uno 控制舵机，超声波测距，超过距离报警">Arduino 舵机 + 超声波</div></div></div>';
    return;
  }
  var html = '';
  state.turns.forEach(function(t, i){
    var when = fmtTime(t.at);
    html += '<div class="turn user"><div class="who">你 · 第 '+(i+1)+' 轮'+(when?' · '+when:'')+'</div>'
      + '<div class="bubble">'+esc(t.requirement)+'</div></div>';
    var failCount = 0;
    if(i === state.turns.length-1 && state.latestResult){
      failCount = state.latestResult.failedFiles ? state.latestResult.failedFiles.length : 0;
    }
    var statusTag = failCount > 0
      ? '<span class="tag-fail">✗ '+failCount+' 个文件失败</span>'
      : '<span class="tag-ok">✓ 生成完成</span>';

    // 工具调用步骤卡片
    var stepsHtml = '';
    if(i === state.turns.length-1 && state.latestPlan && state.latestResult){
      var p = state.latestPlan, r = state.latestResult;
      var drv = (p.drivers && p.drivers.length) ? p.drivers.join(', ') : '无';
      stepsHtml = '<div class="steps">'
        + '<div class="step" onclick="this.nextElementSibling.classList.toggle(\\'open\\')"><span class="icon">◫</span><span class="label">规划</span><span class="detail">'+esc(p.projectName)+' · '+esc(p.platform)+' · '+esc(p.target)+'</span></div>'
        + '<div class="step-expand">简介: '+esc(p.summary)+'<br/>模块: '+esc((p.modules||[]).join(' / '))+'<br/>外设驱动: '+esc(drv)+'<br/>AI 生成文件: '+esc((p.files||[]).join(', '))+'</div>'
        + '<div class="step" onclick="this.nextElementSibling.classList.toggle(\\'open\\')"><span class="icon">≡</span><span class="label">生成</span><span class="detail">模板 '+r.skeletonCount+' + AI '+r.aiGeneratedCount+' 个</span><span class="badge ok">'+r.files.length+' 总文件</span></div>'
        + '<div class="step-expand">骨架模板（不调 LLM）: '+r.skeletonCount+' 个<br/>AI 生成（调 LLM）: '+r.aiGeneratedCount+' 个<br/>失败: '+(r.failedFiles?r.failedFiles.length:0)+' 个</div>';
      if(r.failedFiles && r.failedFiles.length){
        r.failedFiles.forEach(function(f){
          stepsHtml += '<div class="step-expand" style="display:block;border-color:var(--red);color:var(--red);">✗ '+esc(f.path)+': '+esc(f.error||'未知')+'</div>';
        });
      }
      // 编译验证结果
      var v = r.verify;
      if(v){
        if(!v.attempted){
          stepsHtml += '<div class="step"><span class="icon">⚙</span><span class="label">编译验证</span>'
            + '<span class="detail">未执行：'+esc(v.reason||'工具链不可用')+'</span></div>';
        } else if(v.ok){
          var sz = (v.artifactSize!=null) ? ('，产物 '+v.artifactSize+' 字节') : '';
          var fixed = (v.fixAttempts && v.fixAttempts.length) ? ('，经 '+v.fixAttempts.length+' 轮自动修复后通过') : '';
          stepsHtml += '<div class="step"><span class="icon">✓</span><span class="label">编译验证</span>'
            + '<span class="detail">通过（'+esc(v.command)+'，'+(v.elapsedMs/1000).toFixed(1)+'s'+sz+fixed+'）</span>'
            + '<span class="badge ok">PASS</span></div>';
        } else {
          stepsHtml += '<div class="step"><span class="icon">✗</span><span class="label">编译验证</span>'
            + '<span class="detail">失败（'+esc(v.command)+'，退出码 '+v.exitCode+'）</span>'
            + '<span class="badge fail" style="background:rgba(243,139,168,0.15);color:var(--red);">FAIL</span></div>';
          var errLines = String(v.output||'').split(/\\r?\\n/).filter(function(l){
            return /error|错误|undefined reference|No such file|fatal/i.test(l);
          }).slice(0,6);
          if(errLines.length){
            stepsHtml += '<div class="step-expand" style="display:block;border-color:var(--red);color:var(--red);">'
              + errLines.map(function(l){ return esc(l.trim()); }).join('<br/>') + '</div>';
          }
        }
        if(v.fixAttempts && v.fixAttempts.length){
          v.fixAttempts.forEach(function(a){
            stepsHtml += '<div class="step"><span class="icon">✚</span><span class="label">自动修复 · 第 '+a.round+' 轮</span>'
              + '<span class="detail">'+esc(a.changedFiles.length ? a.changedFiles.join(', ') : '无有效改动')+'</span>'
              + '<span class="badge '+(a.ok?'ok':'fail')+'" style="'+(a.ok?'':'background:rgba(243,139,168,0.15);color:var(--red);')+'">'+(a.ok?'PASS':'FAIL')+'</span></div>';
          });
        }
      }
      stepsHtml += '</div>';
    }

    html += '<div class="turn ai"><div class="bubble">'
      + '<div class="meta"><span class="author">EmbedForge Agent</span><span class="dot-sep">·</span>第 '+(i+1)+' 轮 · '+statusTag+(when?'<span class="time">'+when+'</span>':'')+'</div>'
      + '<div class="summary">'+esc(t.planSummary || '(无规划摘要)')+'</div>'
      + stepsHtml
      + '</div></div>';
  });
  if(showTyping){
    html += '<div class="turn ai"><div class="typing"><span></span><span></span><span></span></div></div>';
  }
  historyEl.innerHTML = html;
  historyEl.scrollTop = historyEl.scrollHeight;
}

/* ===== 文件树 ===== */
function renderFileTree(){
  var body = document.getElementById('fileTreeBody');
  var result = state.latestResult;
  if(!result || !result.files || !result.files.length){
    body.innerHTML = '<div style="padding:16px 12px;color:var(--muted);font-size:11.5px;">生成后显示工程文件结构</div>';
    document.getElementById('fileCount').textContent = '—';
    return;
  }
  document.getElementById('fileCount').textContent = result.files.length + ' 个';

  // 按目录分组
  var dirs = {};
  result.files.forEach(function(f){
    var parts = f.path.split('/');
    var dir = parts.length > 1 ? parts.slice(0,-1).join('/') : '(根)';
    if(!dirs[dir]) dirs[dir] = [];
    dirs[dir].push(f);
  });

  var html = '';
  Object.keys(dirs).sort().forEach(function(dir){
    html += '<div class="dir-node"><span class="dir-ic">▸</span>'+esc(dir)+'</div>';
    dirs[dir].forEach(function(f){
      var fext = f.path.split('.').pop().toLowerCase();
      var icon = { c:'C', cpp:'C+', cc:'C+', h:'H', hpp:'H+', md:'MD', txt:'TXT', ioc:'IOC', mk:'MK', ld:'LD', s:'S', cmake:'CM', uvprojx:'UV', json:'{}', yaml:'{}', yml:'{}' }[fext] || (/makefile$/i.test(f.path) ? 'MK' : 'F');
      var tag = f.status === 'ok' ? '<span class="tag ok">OK</span>' : '<span class="tag fail">失败</span>';
      var isActive = state.activeTab === f.path ? ' active' : '';
      var fname = f.path.split('/').pop();
      html += '<div class="file-node'+isActive+'" data-path="'+esc(f.path)+'">'
        + '<span class="icon">'+icon+'</span>'
        + '<span class="path" title="'+esc(f.path)+'">'+esc(fname)+'</span>'
        + tag + '</div>';
    });
  });
  body.innerHTML = html;

  // 绑定点击
  body.querySelectorAll('.file-node').forEach(function(el){
    el.addEventListener('click', function(){
      openFile(el.getAttribute('data-path'));
    });
  });
}

/* ===== 代码预览标签页 ===== */
/** 打开文件：显示代码面板（窄屏为浮层，只允许一个浮层可见） */
function openFile(path){
  var result = state.latestResult;
  if(!result || !result.files){
    termLog('当前没有可预览的工程文件：请先续接一个包含工程快照的会话，或重新生成', 'warn');
    return;
  }
  var f = result.files.find(function(x){ return x.path === path; });
  if(!f) return;
  if(f.status !== 'ok' || !f.content){
    termLog('无法预览: ' + path + ' (生成失败或无内容)', 'warn');
    return;
  }
  if(state.openTabs.indexOf(path) < 0) state.openTabs.push(path);
  state.activeTab = path;
  // 窄屏时代码面板是浮层：自动收起配置浮层，避免两层叠加遮住对话
  if(window.innerWidth <= 1180){
    var cfg = document.getElementById('cfgPane');
    if(cfg && !cfg.classList.contains('collapsed')) cfg.classList.add('collapsed');
  }
  document.getElementById('codeCol').style.display = 'flex';
  renderTabs();
  renderCode();
  renderFileTree();
}

function closeTab(path, e){
  e.stopPropagation();
  var idx = state.openTabs.indexOf(path);
  if(idx >= 0) state.openTabs.splice(idx,1);
  if(state.activeTab === path){
    state.activeTab = state.openTabs.length ? state.openTabs[state.openTabs.length-1] : null;
  }
  renderTabs();
  renderCode();
  renderFileTree();
}

function renderTabs(){
  var bar = document.getElementById('tabsBar');
  if(!state.openTabs.length){
    bar.innerHTML = '';
    return;
  }
  var html = '';
  state.openTabs.forEach(function(path){
    var fname = path.split('/').pop();
    var isActive = state.activeTab === path ? ' active' : '';
    html += '<div class="tab'+isActive+'" data-path="'+esc(path)+'">'
      + '<span>'+esc(fname)+'</span>'
      + '<span class="close" onclick="closeTab(\\''+esc(path)+'\\', event)">×</span>'
      + '</div>';
  });
  bar.innerHTML = html;
  bar.querySelectorAll('.tab').forEach(function(el){
    el.addEventListener('click', function(){
      state.activeTab = el.getAttribute('data-path');
      renderTabs(); renderCode(); renderFileTree();
    });
  });
}

function renderCode(){
  var col = document.getElementById('codeCol');
  var empty = document.getElementById('codeEmpty');
  var viewer = document.getElementById('codeViewer');
  // 没有打开任何标签时整体隐藏代码面板，把宽度让给对话区
  if(!state.openTabs.length){
    col.style.display = 'none';
    return;
  }
  col.style.display = 'flex';
  if(!state.activeTab){
    empty.style.display = 'flex';
    viewer.style.display = 'none';
    return;
  }
  var result = state.latestResult;
  var f = result && result.files ? result.files.find(function(x){ return x.path === state.activeTab; }) : null;
  if(!f || !f.content){
    empty.style.display = 'flex';
    viewer.style.display = 'none';
    return;
  }
  empty.style.display = 'none';
  viewer.style.display = 'flex';

  var lines = f.content.split('\\n');
  var lineHtml = '';
  for(var i=1;i<=lines.length;i++){ lineHtml += '<div>'+i+'</div>'; }
  document.getElementById('codeLines').innerHTML = lineHtml;

  // 简单 C 语法高亮
  var highlighted = highlightC(f.content);
  document.getElementById('codeContent').innerHTML = highlighted;
}

/**
 * C 源码高亮（一次性分词，不链式替换）。
 *
 * 早期实现是对已插入 <span> 的整段文本反复跑正则，后一轮会命中前一轮插入的标签属性，
 * 例如把注释结束符吃成带标签属性的乱码。这里改为先扫描切 token，
 * 再对普通代码片段做关键字替换，注释/字符串内部不再二次处理。
 */
var C_KEYWORDS = ['void','int','char','float','double','unsigned','signed','short','long','uint8_t','uint16_t','uint32_t','uint64_t','int8_t','int16_t','int32_t','size_t','bool','static','const','volatile','extern','inline','struct','union','enum','typedef','return','if','else','for','while','switch','case','default','break','continue','do','goto','sizeof','NULL','true','false'];
var C_TYPES = ['GPIO_InitTypeDef','TIM_HandleTypeDef','I2C_HandleTypeDef','SPI_HandleTypeDef','UART_HandleTypeDef','USART_HandleTypeDef','ADC_HandleTypeDef','DMA_HandleTypeDef','DHT11_HandleTypeDef','SSD1306_HandleTypeDef','Button_HandleTypeDef','LedPwm_HandleTypeDef','GPIO_PinState','HAL_StatusTypeDef','GPIO_TypeDef','IRQn_Type'];

function highlightPlain(seg){
  // 只处理纯代码片段：先转义，再套标签，顺序固定，互不干扰
  var s = esc(seg);
  // 预处理指令（行首 #include / #define ...）
  s = s.replace(/(^\\s*#\\s*\\w+)/gm, '<span class="pre">$1</span>');
  // 数字
  s = s.replace(/\\b(0[xX][0-9a-fA-F]+|\\d+(?:\\.\\d+)?(?:[uUlLfF]+)?)\\b/g, '<span class="num">$1</span>');
  // 类型（先于关键字，避免被关键字规则切开）
  var parts = s.split(/(<span class="(?:pre|num|com|str)">[\\s\\S]*?<\\/span>)/);
  for (var i = 0; i < parts.length; i += 2) {
    var chunk = parts[i];
    if (!chunk) continue;
    C_TYPES.forEach(function(t){
      chunk = chunk.replace(new RegExp('\\\\b' + t + '\\\\b', 'g'), '<span class="type">' + t + '</span>');
    });
    C_KEYWORDS.forEach(function(kw){
      // 跳过已被 type 包住的内容：用占位保护
      chunk = chunk.replace(new RegExp('\\\\b' + kw + '\\\\b', 'g'), '<span class="kw">' + kw + '</span>');
    });
    parts[i] = chunk;
  }
  return parts.join('');
}

function highlightC(code){
  var out = '';
  var i = 0;
  var n = code.length;
  while (i < n) {
    // 块注释
    if (code[i] === '/' && code[i + 1] === '*') {
      var endB = code.indexOf('*/', i + 2);
      endB = (endB < 0) ? n : endB + 2;
      out += '<span class="com">' + esc(code.slice(i, endB)) + '</span>';
      i = endB;
      continue;
    }
    // 行注释
    if (code[i] === '/' && code[i + 1] === '/') {
      var endL = code.indexOf('\\n', i);
      if (endL < 0) endL = n;
      out += '<span class="com">' + esc(code.slice(i, endL)) + '</span>';
      i = endL;
      continue;
    }
    // 字符串 / 字符字面量
    if (code[i] === '"' || code[i] === "'") {
      var q = code[i];
      var j = i + 1;
      while (j < n) {
        if (code[j] === '\\\\') { j += 2; continue; }
        if (code[j] === q) { j++; break; }
        j++;
      }
      out += '<span class="str">' + esc(code.slice(i, j)) + '</span>';
      i = j;
      continue;
    }
    // 普通代码：累积到下一个特殊起点
    var k = i;
    while (k < n) {
      var two = code.substr(k, 2);
      if (two === '/*' || two === '//') break;
      if (code[k] === '"' || code[k] === "'") break;
      k++;
    }
    out += highlightPlain(code.slice(i, k));
    i = k;
  }
  return out;
}

// 暴露给 onclick
window.openFile = openFile;
window.closeTab = closeTab;

termLog('EmbedForge Web Agent 已就绪', 'ok');
termLog('提示: 填写 API Key 后输入需求即可生成工程；生成的文件可在右侧预览', 'info');
</script>
</body>
</html>`;
