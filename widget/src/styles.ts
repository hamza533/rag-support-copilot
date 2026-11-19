/**
 * Widget styles, scoped to the shadow root. `:host{all:initial !important}` cuts off every
 * inherited or host-page property (important declarations from the inner shadow context win
 * over the page's, even `!important` ones). Custom properties are not reset by `all`, so a
 * host page can restyle the widget by setting the --rsc-* variables on #rsc-widget-host.
 */
export const CSS = `
:host{all:initial!important;
--rsc-accent:#4F46E5;--rsc-accent-fg:#fff;--rsc-bg:#fff;--rsc-fg:#111827;--rsc-muted:#6b7280;
--rsc-border:#e5e7eb;--rsc-surface:#f3f4f6;--rsc-radius:12px;--rsc-z:2147483000;
--rsc-font:system-ui,-apple-system,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif}
*,*::before,*::after{box-sizing:border-box}
.root{font:14px/1.5 var(--rsc-font);color:var(--rsc-fg);-webkit-font-smoothing:antialiased;text-align:left;direction:ltr}
[hidden]{display:none!important}
button,input,textarea{font:inherit;color:inherit;margin:0}
button{cursor:pointer}
:focus{outline:none}
:focus-visible{outline:2px solid var(--rsc-accent);outline-offset:2px}
svg{width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round;flex:none}
.launcher{position:fixed;right:20px;bottom:20px;z-index:var(--rsc-z);width:56px;height:56px;padding:0;border:0;border-radius:50%;
background:var(--rsc-accent);color:var(--rsc-accent-fg);display:flex;align-items:center;justify-content:center;box-shadow:0 6px 24px rgba(17,24,39,.24)}
.launcher svg{width:26px;height:26px}
.launcher:hover{filter:brightness(1.08)}
.open .i-chat,.root:not(.open) .launcher .i-x{display:none}
.panel{position:fixed;right:20px;bottom:88px;z-index:var(--rsc-z);width:380px;height:560px;max-width:calc(100vw - 40px);max-height:calc(100vh - 108px);
display:flex;flex-direction:column;overflow:hidden;background:var(--rsc-bg);color:var(--rsc-fg);border:1px solid var(--rsc-border);
border-radius:var(--rsc-radius);box-shadow:0 16px 48px rgba(17,24,39,.2)}
.head{display:flex;align-items:center;gap:8px;padding:10px 8px 10px 16px;border-bottom:1px solid var(--rsc-border)}
.title{flex:1;min-width:0;font-weight:600;font-size:15px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.x{width:36px;height:36px;padding:0;border:0;border-radius:8px;background:none;color:var(--rsc-muted);display:flex;align-items:center;justify-content:center}
.x:hover{background:var(--rsc-surface);color:var(--rsc-fg)}
.waking{padding:8px 16px;font-size:13px;background:#fffbeb;color:#92400e;border-bottom:1px solid #fde68a}
.msgs{flex:1;overflow-y:auto;overscroll-behavior:contain;padding:16px;display:flex;flex-direction:column;gap:12px}
.msg{max-width:88%;padding:8px 12px;border-radius:var(--rsc-radius);overflow-wrap:anywhere}
.user{align-self:flex-end;white-space:pre-wrap;background:var(--rsc-accent);color:var(--rsc-accent-fg);border-bottom-right-radius:4px}
.bot{align-self:flex-start;background:var(--rsc-surface);border-bottom-left-radius:4px}
.bot.err{background:#fef2f2;color:#991b1b}
.streaming{white-space:pre-wrap}
.body p,.body ul,.body ol,.body pre{margin:0 0 8px}
.body>:last-child{margin-bottom:0}
.body ul,.body ol{padding-left:20px}
.body li+li{margin-top:2px}
code{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:.9em;background:rgba(17,24,39,.07);padding:1px 4px;border-radius:4px}
pre{padding:10px 12px;overflow-x:auto;background:#111827;color:#f9fafb;border-radius:8px}
pre code{background:none;padding:0;color:inherit;white-space:pre;font-size:12.5px}
a{color:var(--rsc-accent);text-decoration:underline;text-underline-offset:2px}
.cite{font-size:.72em;line-height:0;margin-left:1px}
.cite a{text-decoration:none;font-weight:600}
.sources{margin-top:8px;padding-top:8px;border-top:1px solid var(--rsc-border);font-size:13px}
.sources-h{font-size:11px;font-weight:600;letter-spacing:.05em;text-transform:uppercase;color:var(--rsc-muted);margin-bottom:2px}
.sources ol{margin:0;padding-left:20px}
.sources li{margin:3px 0}
.meta{display:block;font-size:12px;color:var(--rsc-muted)}
.note{margin-top:6px;font-size:12px;color:#991b1b}
.actions{display:flex;align-items:center;gap:2px;margin-top:6px;font-size:12px;color:var(--rsc-muted)}
.actions>span:first-child{margin-right:4px}
.thumb{width:28px;height:28px;padding:0;border:0;border-radius:6px;background:none;color:var(--rsc-muted);display:flex;align-items:center;justify-content:center}
.thumb svg{width:16px;height:16px}
.down svg{transform:rotate(180deg)}
.thumb:hover{background:rgba(17,24,39,.07);color:var(--rsc-fg)}
.thumb[aria-pressed=true]{color:var(--rsc-accent);background:rgba(79,70,229,.1)}
.usage{margin-top:4px;font-size:11px;color:var(--rsc-muted)}
.typing{display:inline-flex;gap:4px;padding:4px 0}
.typing i{width:6px;height:6px;border-radius:50%;background:var(--rsc-muted);animation:rsc-b 1s infinite ease-in-out}
.typing i:nth-child(2){animation-delay:.15s}.typing i:nth-child(3){animation-delay:.3s}
@keyframes rsc-b{0%,80%,100%{opacity:.3}40%{opacity:1}}
.composer{display:flex;align-items:flex-end;gap:8px;padding:12px 12px 8px;border-top:1px solid var(--rsc-border)}
.input,.lead input,.lead textarea{width:100%;display:block;padding:8px 10px;border:1px solid var(--rsc-border);border-radius:8px;background:var(--rsc-bg);line-height:1.4}
.input{flex:1;resize:none;min-height:38px;max-height:120px}
.input:focus,.lead input:focus,.lead textarea:focus{border-color:var(--rsc-accent)}
.btn{height:38px;padding:0 16px;border:0;border-radius:8px;background:var(--rsc-accent);color:var(--rsc-accent-fg);font-weight:600}
.btn:disabled{opacity:.55;cursor:default}
.foot{padding:0 12px 10px;font-size:11px;color:var(--rsc-muted);text-align:center}
.lead{align-self:stretch;display:flex;flex-direction:column;gap:8px;padding:12px;border:1px solid var(--rsc-border);border-radius:var(--rsc-radius);background:var(--rsc-bg)}
.lead p{margin:0;font-weight:600}
.lead label{display:flex;flex-direction:column;gap:4px;font-size:12px;font-weight:500;color:var(--rsc-muted)}
.lead textarea{resize:vertical;min-height:60px}
.lead .btn{align-self:flex-start}
.lead-err{font-size:12px;color:#b91c1c}
.lead-err:empty{display:none}
.ok{font-weight:500;color:#166534;background:#f0fdf4;border-color:#bbf7d0}
.hp{position:absolute!important;left:-10000px;top:auto;width:1px;height:1px;overflow:hidden}
@media (max-width:480px){
.panel{inset:0;width:100%;height:100%;max-width:none;max-height:none;border:0;border-radius:0}
.open .launcher{display:none}}
@media (prefers-reduced-motion:reduce){.typing i{animation:none}}
`;
