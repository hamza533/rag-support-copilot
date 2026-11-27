/**
 * Widget styles, scoped to the shadow root. `:host{all:initial !important}` cuts off every
 * inherited or host-page property (important declarations from the inner shadow context win
 * over the page's, even `!important` ones). Custom properties are not reset by `all`, so a
 * host page can restyle the widget by setting the --rsc-* variables on #rsc-widget-host.
 *
 * Look and tokens follow the Stitch design (docs/ui/README.md): primary #4F46E5,
 * secondary #0F172A, tertiary #059669, neutral #64748B, Inter body text.
 */
export const CSS = `
:host{all:initial!important;
--rsc-accent:#4F46E5;--rsc-accent-hover:#4338CA;--rsc-accent-soft:#EEF2FF;--rsc-accent-fg:#fff;
--rsc-bg:#fff;--rsc-fg:#0F172A;--rsc-muted:#64748B;--rsc-border:#E2E8F0;--rsc-surface:#F8FAFC;
--rsc-ok:#059669;--rsc-radius:16px;--rsc-z:2147483000;
--rsc-font:Inter,system-ui,-apple-system,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif}
*,*::before,*::after{box-sizing:border-box}
.root{font:14px/1.55 var(--rsc-font);color:var(--rsc-fg);-webkit-font-smoothing:antialiased;text-align:left;direction:ltr}
[hidden]{display:none!important}
button,input,textarea{font:inherit;color:inherit;margin:0}
button{cursor:pointer}
:focus{outline:none}
:focus-visible{outline:2px solid var(--rsc-accent);outline-offset:2px}
svg{width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round;flex:none}
.launcher{position:fixed;right:20px;bottom:20px;z-index:var(--rsc-z);width:56px;height:56px;padding:0;border:0;border-radius:50%;
background:var(--rsc-accent);color:var(--rsc-accent-fg);display:flex;align-items:center;justify-content:center;box-shadow:0 8px 28px rgba(79,70,229,.35)}
.launcher svg{width:24px;height:24px}
.launcher:hover{background:var(--rsc-accent-hover)}
.dot{position:absolute;right:3px;top:3px;width:12px;height:12px;border-radius:50%;background:var(--rsc-ok);border:2px solid #fff}
.open .i-chat,.root:not(.open) .launcher .i-x,.open .dot,.open .ask-pill{display:none}
.ask-pill{position:fixed;right:84px;bottom:32px;z-index:var(--rsc-z);padding:6px 12px;border-radius:999px;background:var(--rsc-bg);
color:var(--rsc-fg);font-size:12.5px;font-weight:600;border:1px solid var(--rsc-border);box-shadow:0 4px 16px rgba(15,23,42,.1);pointer-events:none}
.panel{position:fixed;right:20px;bottom:88px;z-index:var(--rsc-z);width:380px;height:600px;max-width:calc(100vw - 40px);max-height:calc(100vh - 108px);
display:flex;flex-direction:column;overflow:hidden;background:var(--rsc-bg);color:var(--rsc-fg);border:1px solid var(--rsc-border);
border-radius:var(--rsc-radius);box-shadow:0 24px 64px rgba(15,23,42,.18)}
.head{display:flex;align-items:center;gap:10px;padding:12px 8px 12px 14px;border-bottom:1px solid var(--rsc-border)}
.logo{width:36px;height:36px;border-radius:10px;background:var(--rsc-accent);color:#fff;display:flex;align-items:center;justify-content:center}
.logo svg{width:18px;height:18px}
.head-t{flex:1;min-width:0}
.title-row{display:flex;align-items:center;gap:6px;min-width:0}
.title{min-width:0;font-weight:700;font-size:15px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.pill{flex:none;font-size:10.5px;font-weight:600;padding:1px 7px;border-radius:999px;background:var(--rsc-accent-soft);color:var(--rsc-accent)}
.status{display:flex;align-items:center;gap:5px;font-size:11.5px;color:var(--rsc-muted)}
.status i{width:7px;height:7px;border-radius:50%;background:var(--rsc-ok)}
.x{width:34px;height:34px;padding:0;border:0;border-radius:8px;background:none;color:var(--rsc-muted);display:flex;align-items:center;justify-content:center}
.x:hover{background:var(--rsc-surface);color:var(--rsc-fg)}
.waking{padding:8px 14px;font-size:12.5px;background:#FFFBEB;color:#92400E;border-bottom:1px solid #FDE68A}
.strip{padding:6px 14px;font-size:12px;color:var(--rsc-muted);background:var(--rsc-surface);border-bottom:1px solid var(--rsc-border)}
.msgs{flex:1;overflow-y:auto;overscroll-behavior:contain;padding:16px 14px;display:flex;flex-direction:column;gap:12px;background:var(--rsc-bg)}
.msg{max-width:90%;padding:10px 13px;border-radius:14px;overflow-wrap:anywhere}
.user{align-self:flex-end;white-space:pre-wrap;background:var(--rsc-accent);color:var(--rsc-accent-fg);border-bottom-right-radius:4px}
.bot{align-self:flex-start;background:var(--rsc-surface);border:1px solid var(--rsc-border);border-bottom-left-radius:4px}
.bot.err{background:#FEF2F2;border-color:#FECACA;color:#991B1B}
.streaming{white-space:pre-wrap}
.body p,.body ul,.body ol,.body pre{margin:0 0 8px}
.body>:last-child{margin-bottom:0}
.body ul,.body ol{padding-left:20px}
.body li+li{margin-top:2px}
code{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:.88em;background:var(--rsc-accent-soft);color:#3730A3;padding:1px 5px;border-radius:5px}
pre{padding:10px 12px;overflow-x:auto;background:#0F172A;color:#F8FAFC;border-radius:10px}
pre code{background:none;padding:0;color:inherit;white-space:pre;font-size:12.5px}
a{color:var(--rsc-accent);text-decoration:none}
a:hover{text-decoration:underline;text-underline-offset:2px}
.cite{font-size:10.5px;line-height:1;vertical-align:2px;margin:0 1px}
.cite a,.cite>span{display:inline-block;min-width:17px;padding:1px 4px;text-align:center;border-radius:5px;font-weight:700;
border:1px solid #C7D2FE;background:#fff;color:var(--rsc-accent);text-decoration:none}
.sources{margin-top:10px;padding-top:10px;border-top:1px solid var(--rsc-border);font-size:13px}
.sources-h{display:flex;align-items:center;gap:6px;font-size:10.5px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:var(--rsc-ok);margin-bottom:6px}
.sources-h::before{content:"";width:12px;height:12px;border-radius:50%;background:var(--rsc-ok);
-webkit-mask:radial-gradient(circle,transparent 3px,#000 3.5px);mask:radial-gradient(circle,transparent 3px,#000 3.5px)}
.sources ol{margin:0;padding:0;list-style:none;display:flex;flex-direction:column;gap:6px}
.src{display:flex;gap:8px;padding:8px 10px;border:1px solid var(--rsc-border);border-radius:10px;background:var(--rsc-bg)}
.src-n{flex:none;width:22px;height:22px;border-radius:6px;background:var(--rsc-accent-soft);color:var(--rsc-accent);font-size:11px;font-weight:700;
display:flex;align-items:center;justify-content:center}
.src-b{min-width:0;display:flex;flex-direction:column}
.src-t{font-weight:600;color:var(--rsc-fg);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
a.src-t::after{content:" ↗";color:var(--rsc-muted);font-weight:400}
.meta{display:block;font-size:11.5px;color:var(--rsc-muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.quote{display:block;margin-top:2px;font-size:12px;font-style:italic;color:var(--rsc-muted);quotes:"\\201C" "\\201D";
display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.note{margin-top:6px;font-size:12px;color:#991B1B}
.actions{display:flex;align-items:center;gap:4px;margin-top:8px;font-size:12px;color:var(--rsc-muted)}
.thumb{height:28px;min-width:28px;padding:0 6px;border:0;border-radius:999px;background:none;color:var(--rsc-muted);display:flex;align-items:center;justify-content:center;gap:4px}
.thumb svg{width:15px;height:15px}
.helpful{background:var(--rsc-accent-soft);color:var(--rsc-accent);font-weight:600;padding:0 10px}
.down svg{transform:rotate(180deg)}
.thumb:hover{background:#E0E7FF;color:var(--rsc-accent)}
.thumb[aria-pressed=true]{color:#fff;background:var(--rsc-accent)}
.usage{margin-top:4px;font-size:11px;color:var(--rsc-muted)}
.typing{display:inline-flex;gap:4px;padding:4px 0}
.typing i{width:6px;height:6px;border-radius:50%;background:var(--rsc-muted);animation:rsc-b 1s infinite ease-in-out}
.typing i:nth-child(2){animation-delay:.15s}.typing i:nth-child(3){animation-delay:.3s}
@keyframes rsc-b{0%,80%,100%{opacity:.3}40%{opacity:1}}
.composer{display:flex;align-items:flex-end;gap:8px;margin:10px 12px 6px;padding:6px 6px 6px 12px;border:1px solid var(--rsc-border);border-radius:14px;background:var(--rsc-bg)}
.composer:focus-within{border-color:var(--rsc-accent);box-shadow:0 0 0 3px rgba(79,70,229,.12)}
/* the composer ring above shows focus; a second outline on the textarea inside it is noise */
.input:focus-visible{outline:none}
.input{flex:1;resize:none;min-height:34px;max-height:120px;padding:7px 0;border:0;background:none;line-height:1.4}
.send{flex:none;width:36px;height:36px;padding:0;border:0;border-radius:10px;background:var(--rsc-accent);color:#fff;display:flex;align-items:center;justify-content:center}
.send svg{width:17px;height:17px}
.send:hover{background:var(--rsc-accent-hover)}
.send:disabled{opacity:.55;cursor:default}
.lead input,.lead textarea{width:100%;display:block;padding:8px 10px;border:1px solid var(--rsc-border);border-radius:8px;background:var(--rsc-bg);line-height:1.4}
.lead input:focus,.lead textarea:focus{border-color:var(--rsc-accent)}
.btn{height:36px;padding:0 16px;border:0;border-radius:8px;background:var(--rsc-accent);color:var(--rsc-accent-fg);font-weight:600}
.btn:hover{background:var(--rsc-accent-hover)}
.btn:disabled{opacity:.55;cursor:default}
.foot{padding:0 12px 10px;font-size:11px;color:var(--rsc-muted);text-align:center}
.lead{align-self:stretch;display:flex;flex-direction:column;gap:8px;padding:14px;border:1px solid var(--rsc-border);border-radius:14px;background:var(--rsc-bg);
box-shadow:0 2px 8px rgba(15,23,42,.05)}
.lead p{margin:0;font-weight:600}
.lead label{display:flex;flex-direction:column;gap:4px;font-size:12px;font-weight:500;color:var(--rsc-muted)}
.lead textarea{resize:vertical;min-height:60px}
.lead .btn{align-self:flex-start}
.lead-err{font-size:12px;color:#B91C1C}
.lead-err:empty{display:none}
.ok{font-weight:500;color:#065F46;background:#ECFDF5;border-color:#A7F3D0}
.hp{position:absolute!important;left:-10000px;top:auto;width:1px;height:1px;overflow:hidden}
@media (max-width:480px){
.panel{inset:0;width:100%;height:100%;max-width:none;max-height:none;border:0;border-radius:0}
.open .launcher,.ask-pill{display:none}}
@media (prefers-reduced-motion:reduce){.typing i{animation:none}}
`;
