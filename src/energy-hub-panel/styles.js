// ── Styles and registration ──────────────────────────────────────────────────
import { energyHubPanelPhoneWatch } from "./phone.js";
import { ENERGY_HUB_PANEL_VERSION } from "./core.js";
import { EH_AMBER, EH_BLUE, EH_OK, EH_RED, EH_TEAL, EH_VIOLET, ehPill } from "./colours-helpers.js";
import { EnergyHubPanel } from "./panel.js";

export const EH_CSS = `
:host{display:block;height:100%;background:transparent;color:var(--primary-text-color);font-family:var(--paper-font-body1_-_font-family,Roboto,sans-serif)}
.scroll{height:100%;overflow-y:auto;overflow-x:hidden}
.ic{flex-shrink:0;display:block}
.banner{position:sticky;top:0;z-index:3;height:90px;overflow:hidden;transition:height .2s;background:linear-gradient(var(--sky),var(--sky2));container-type:inline-size;--txt:#16263a;--sub:#435468;--face:#fff;--btn:rgba(255,255,255,.86);--ground:#7fae4a;--turf:#a5cf6c}
.banner.dark{--txt:#f3f6fb;--sub:#c3cee0;--face:#1c2a4b;--btn:rgba(28,42,75,.82);--ground:#4b662c;--turf:#5f783f}
.banner::before{content:'';position:absolute;left:0;right:0;bottom:0;height:7px;box-sizing:border-box;border-top:1px solid var(--turf);background:var(--ground)}
.banner .scene{position:absolute;right:0;bottom:0;width:780px;height:90px;max-width:none}
.scene svg{position:absolute;inset:0;width:100%;height:100%}
.dim .land{filter:brightness(.58) saturate(.85)}
.dim .el{filter:brightness(1.35) brightness(.58) saturate(.85)}
.banner .fade{display:none;position:absolute;left:0;top:0;bottom:7px;width:420px;background:linear-gradient(90deg,var(--sky) 82%,transparent)}
.banner .bar{position:relative;display:flex;align-items:center;gap:12px;height:83px;padding:0 14px;transition:height .2s}
.banner .badge{width:44px;height:44px;border-radius:50%;display:flex;align-items:center;justify-content:center;flex-shrink:0;background:var(--face);color:var(--state);box-shadow:0 1px 5px rgba(20,40,70,.18)}
.banner .titles{min-width:0}
.banner .title{font-size:19px;font-weight:500;color:var(--txt);display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.banner .sub{font-size:12px;color:var(--sub);margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.pill{font-size:11px;font-weight:400;padding:2px 8px;border-radius:10px;white-space:nowrap}
.pill.state{display:inline-flex;align-items:center;gap:5px;font-weight:500;padding:3px 9px;border-radius:11px;background:var(--face);color:var(--state)}
.pill.state::before{content:'';width:6px;height:6px;border-radius:50%;background:currentColor}
.pill.demo{padding:3px 9px;border-radius:11px;background:var(--face);color:#5147b0}
.dark .pill.demo{color:#b9b3ff}
/* A header too narrow for the text beside the scene: the sky fades over the scene's left part. */
@container (min-width:601px) and (max-width:1040px){.fade{display:block!important}.collapsed .fade{display:none!important}}
.pill.small{background:var(--secondary-background-color);color:var(--secondary-text-color);font-size:10px;padding:1px 6px}
/* Round buttons laid on the illustrated header keep the frosted face of the ha-* panel headers (allowed exception). */
.round{width:36px;height:36px;box-sizing:border-box;border-radius:50%;border:1px solid color-mix(in srgb, var(--txt, #16263a) 12%, transparent);background:var(--btn);color:var(--txt);display:flex;align-items:center;justify-content:center;cursor:pointer;flex-shrink:0;margin-left:auto}
.round.menu{display:none;margin-left:0}
.narrow .round.menu{display:flex}
.tabpills{display:none;gap:6px;margin-left:auto;min-width:0;overflow-x:auto}
/* Folded-bar tab pills: the reference of the ha-* panels (ha-ent-one fold-css, as in ha-system-hub). */
.tabpill{all:unset;position:relative;flex:none;width:48px;height:36px;box-sizing:border-box;border-radius:999px;cursor:pointer;display:grid;place-items:center;color:var(--primary-text-color);border:1px solid var(--divider-color, rgba(0,0,0,.12))}
.tabpill:hover{background:color-mix(in srgb, currentColor 6%, transparent)}
.tabpill:focus-visible{outline:2px solid ${EH_AMBER};outline-offset:2px}
.tabpill svg{width:20px;height:20px;flex:none}
.tabpill.on{color:${EH_AMBER};border:1.5px solid ${EH_AMBER}}
.dot{position:absolute;top:2px;right:2px;width:7px;height:7px;border-radius:4px;background:${EH_RED}}
.dot.inline{position:static;display:inline-block;margin-left:4px;vertical-align:6px}
.banner.collapsed{height:52px;background:var(--card-background-color);--txt:var(--primary-text-color);--btn:transparent}
.banner.collapsed .scene{opacity:0}
.banner.collapsed .bar{height:49px}
.banner.collapsed .badge{width:32px;height:32px;box-shadow:none;background:color-mix(in srgb, var(--state) 14%, var(--card-background-color))}
.banner.collapsed .pill.state{background:color-mix(in srgb, var(--state) 12%, var(--card-background-color))}
.banner.collapsed .sub{display:none}
.banner.collapsed .title{font-size:14px}
.banner.collapsed .tabpills{display:flex}
.banner.collapsed .round:not(.menu){margin-left:0}
.banner.collapsed::before{height:3px}
.tabs{display:flex;gap:18px;padding:0 16px;border-bottom:1px solid var(--divider-color);background:var(--card-background-color);overflow-x:auto}
.tab{border:0;background:none;padding:11px 0;font:inherit;font-size:14px;color:var(--secondary-text-color);cursor:pointer;white-space:nowrap;border-bottom:2px solid transparent}
.tab.on{color:var(--primary-text-color);font-weight:500;border-bottom-color:${EH_AMBER}}
main{padding:12px 16px 32px;max-width:1100px;margin:0 auto;display:flex;flex-direction:column;gap:12px}
.flow{width:100%;max-width:760px;margin:0 auto;display:block}
.flow-portrait{display:none;position:relative}
.fp-lines{position:absolute;inset:0;width:100%;height:100%;pointer-events:none}
.fp-card{position:absolute;box-sizing:border-box;display:flex;flex-direction:column;justify-content:center;gap:3px;padding:7px 9px;background:var(--card-background-color);border:1px solid var(--divider-color);border-radius:10px;min-width:0}
.fp-head{display:flex;align-items:center;gap:6px;min-width:0}
.fp-head .pa{width:26px;height:26px}
.fp-name{font-size:12px;color:var(--secondary-text-color);line-height:1.2;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.fp-value{font-size:18px;font-weight:500;line-height:1.2;white-space:nowrap}
.fp-meta{font-size:11px;line-height:1.25;color:var(--secondary-text-color)}
.fp-io{white-space:nowrap;margin-right:6px}
.fp-badge{position:absolute;transform:translate(-50%,-50%);display:flex;align-items:center;gap:3px;white-space:nowrap;background:var(--card-background-color);border:1px solid var(--divider-color);border-radius:10px;padding:1px 7px;font-size:12px;line-height:1.4;color:var(--secondary-text-color)}
@media (max-width:600px){.flow{display:none}.flow-portrait{display:block}}
@media (prefers-reduced-motion:reduce){.flow-portrait .fp-dot{display:none}}
.node{background:var(--card-background-color);border:1px solid var(--divider-color);border-radius:10px;padding:8px 10px;display:flex;gap:9px;align-items:center;height:100%;box-sizing:border-box}
.node.cnode{padding:4px 8px;gap:7px}
.node.cnode .pa{width:28px;height:28px}
.node.cnode .tt{min-width:0}
.tday{font-size:11px;font-weight:400;color:var(--secondary-text-color);margin-left:6px;white-space:nowrap}
.node.cnode .t1,.home .node .t1,.node .ckwh{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.pa{width:34px;height:34px;border-radius:50%;display:flex;align-items:center;justify-content:center;flex-shrink:0}
.pa.sm{width:24px;height:24px}
.tt{min-width:0;flex:1}
.t1{font-size:11px;color:var(--secondary-text-color);line-height:1.25}
.t2{font-size:16px;font-weight:500;line-height:1.3}
.t3{font-size:11px;line-height:1.25;color:var(--secondary-text-color)}
.soc{height:4px;border-radius:2px;background:var(--divider-color);margin-top:4px}
.soc div{height:4px;border-radius:2px;background:${EH_TEAL}}
.svgt{font-size:12px;fill:var(--secondary-text-color)}
.svgth{font-size:14px;font-weight:500;fill:var(--primary-text-color)}
.svgt.dark,.svgth.dark{fill:#412402}
.kpis{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px}
.kpis.n3{grid-template-columns:repeat(3,minmax(0,1fr))}
.kpis.n2{grid-template-columns:repeat(2,minmax(0,1fr))}
.advice{display:flex;gap:10px;align-items:center;border-radius:10px;padding:10px 12px;font-size:13px;line-height:1.4}
.hbar{grid-template-columns:170px minmax(0,1fr) 150px;font-size:13px;margin:8px 0}
.hbar .meter,.hbar .meter div{height:12px;border-radius:6px}
.hbar b{font-weight:500}
.hbar i{font-style:normal;color:var(--secondary-text-color);font-size:11px}
.heat{display:grid;grid-template-columns:34px repeat(24,minmax(0,1fr));gap:3px;align-items:center;font-size:12px;color:var(--secondary-text-color)}
.heat i{height:20px;border-radius:4px}
.heat i.none{border:1px dashed var(--divider-color);box-sizing:border-box}
.heat em{font-style:normal;font-size:10px;text-align:center}
.nights{display:flex;align-items:flex-end;gap:3px;height:130px;margin:6px 0;border-bottom:1px solid var(--secondary-text-color)}
.nights i{flex:1;min-width:0;border-radius:3px 3px 0 0}
.nights.mdays{height:80px;margin-top:12px}
.monthrow{display:grid;grid-template-columns:minmax(0,360px) minmax(0,1fr);gap:12px}
.monthrow .copy{margin-top:8px}
.gauge{width:100%;max-width:320px;display:block;margin:0 auto 8px}
.gauge .svgt{font-size:12px}
.meters{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:12px}
.mname{display:flex;align-items:center;gap:6px}
.index{margin:4px 0 12px;padding:12px;border-radius:10px;background:#263238;color:#fff;text-align:center;font-size:26px;font-weight:500;letter-spacing:3px;font-variant-numeric:tabular-nums}
.index small{font-size:13px;letter-spacing:0;font-weight:400}
.mvals{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px}
.mvals b{font-size:15px;font-weight:500}
.kpi{background:var(--secondary-background-color);border-radius:10px;padding:9px 11px}
.k1{font-size:12px;color:var(--secondary-text-color)}
.k2{font-size:19px;font-weight:500}
.k3{font-size:11px;color:var(--secondary-text-color)}
.box{background:var(--card-background-color);border:1px solid var(--divider-color);border-radius:12px;padding:10px 12px}
.hd{display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px;flex-wrap:wrap}
.box h3{margin:0;font-size:14px;font-weight:500}
.hint{font-size:11px;color:var(--secondary-text-color)}
.savemsg{color:var(--error-color,#db4437);overflow-wrap:anywhere}
.legend{display:flex;flex-wrap:wrap;gap:6px 12px;margin:2px 0 6px}
.chip{display:inline-flex;align-items:center;gap:6px;font-size:12px;color:var(--secondary-text-color)}
.sw{width:10px;height:10px;border-radius:3px;display:inline-block}
.curvewrap{position:relative}
.curve{width:100%;display:block}
.curve .svgt{font-size:9px}
.curve.narrow .svgt{font-size:10px}
.curve .hit{cursor:crosshair;touch-action:pan-y;outline:none}
.curve .hit:focus-visible{stroke:var(--primary-color,#03a9f4);stroke-width:1.5}
.readout{display:flex;flex-wrap:wrap;align-items:baseline;gap:4px 12px;background:var(--secondary-background-color);border-radius:8px;padding:6px 10px;margin:4px 0;font-size:12px;line-height:1.5;font-variant-numeric:tabular-nums}
.readout b{font-weight:500}
.readout .ro{border-left:2px solid var(--divider-color);padding-left:6px;color:var(--secondary-text-color)}
.readout strong{font-weight:500;color:var(--primary-text-color);white-space:nowrap}
.grid-auto{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:8px}
.grid4{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px}
.grid2{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:12px}
.grid2.tight{gap:8px}
.tile{background:var(--secondary-background-color);border-radius: 10px;padding:9px 10px;display:flex;gap:9px;align-items:center;min-width:0}
.tile.col{flex-direction:column;justify-content:center;text-align:center}
.alert,.bcard{background:var(--secondary-background-color);border:0;border-radius:10px;padding:10px 12px;display:flex;gap:10px;align-items:center;cursor:pointer;font:inherit;color:inherit;text-align:left;width:100%}
.bcard{background:var(--card-background-color);border:1px solid var(--divider-color)}
.bcard.on{border:2px solid ${EH_TEAL};padding:9px 11px}
.a1{font-size:13px;font-weight:500}
.a2{font-size:12px}
.muted{color:var(--secondary-text-color);font-weight:400}
.brand{display:inline-block;font-size:10px;padding:1px 6px;border-radius:8px;background:var(--secondary-background-color);color:var(--secondary-text-color);margin-top:3px}
.roof{width:100%;max-width:640px;margin:0 auto;display:block}
.mini{width:100%;display:block}
.mini .svgt{font-size:8px}
.mini.m .svgt{font-size:11px}
.barrow{display:grid;grid-template-columns:110px minmax(0,1fr) 120px;gap:8px;align-items:center;font-size:12px;margin:6px 0}
.barrow span:last-child{text-align:right}
.meter{height:10px;border-radius:5px;background:var(--secondary-background-color);overflow:hidden}
.meter div{height:10px}
.srow{align-items:start}
.syshead{font-size:11px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;color:var(--secondary-text-color);margin:10px 0 4px;padding:3px 8px;background:var(--card-background-color,#fff);border-left:3px solid var(--amber,#EF9F27)}
.bname{display:flex;flex-direction:column;gap:1px;min-width:0}
.bname b{font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.bname i{font-style:normal;font-size:10px;color:var(--secondary-text-color);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.srow .meter{margin-top:4px}
.sval{font-size:12px;white-space:nowrap;display:flex;flex-direction:column;align-items:flex-end;gap:1px}
.sval i{font-style:normal;font-size:10px}
.stack{display:flex;height:22px;border-radius:6px;overflow:hidden;font-size:11px;color:#fff}
.stack div{display:flex;align-items:center;padding-left:6px;white-space:nowrap;overflow:hidden}
.stack.thin{height:14px}
.seg{display:inline-flex;gap:4px}
.seg button{font:inherit;font-size:12px;padding:2px 9px;border-radius:18px;color:var(--secondary-text-color);cursor:pointer}

.cells{display:grid;gap:3px;margin:4px 0 8px}
.cell{height:34px;border-radius:5px;border:0;font:inherit;font-size:10px;color:var(--primary-text-color);cursor:pointer;padding:0}
.cell.sel{outline:2px solid var(--primary-text-color);outline-offset:1px}
.ringrow{display:grid;grid-template-columns:150px minmax(0,1fr);gap:12px;align-items:center}
.slider{display:flex;align-items:center;gap:8px;font-size:12px;color:var(--secondary-text-color);margin-bottom:6px}
.slider b{font-weight:500;color:var(--primary-text-color)}
.check{display:flex;gap:9px;align-items:center;padding:6px 0;border-top:1px solid var(--divider-color)}
.check:first-child{border-top:0}
.src{padding:8px 0;border-top:1px solid var(--divider-color)}
.src:first-of-type{border-top:0}
.cap{display:inline-flex;align-items:center;gap:3px;font-size:11px;padding:1px 7px;border-radius:8px;margin:3px 4px 0 0}
.cap.provided{${ehPill(EH_OK)}}
.cap.estimated{${ehPill(EH_AMBER)}}
.cap.absent{background:var(--secondary-background-color);color:var(--secondary-text-color)}
.roles{width:100%;border-collapse:collapse;font-size:12px}
.offers{width:100%;border-collapse:collapse;font-size:12px;margin-top:8px}
.offers td{padding:6px 4px;border-top:1px solid var(--divider-color);vertical-align:top}
.offers tr.th td{border-top:0;color:var(--secondary-text-color);font-size:11px}
.offers tr.cur td{background:var(--secondary-background-color)}
.offers .oname{display:flex;align-items:center;gap:4px}
.offers td.num{text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums}
.pill.small.cur{${ehPill(EH_BLUE)}}
.verdict{font-size:13px;padding:8px 10px;border-radius:8px;background:var(--secondary-background-color)}
.verdict.gain{${ehPill(EH_OK)}}
.roles td{padding:5px 4px;border-top:1px solid var(--divider-color);vertical-align:top}
.roles td.age{text-align:right;color:var(--secondary-text-color);white-space:nowrap}
code,pre{font-family:var(--code-font-family,ui-monospace,monospace)}
pre{background:var(--secondary-background-color);border-radius:8px;padding:10px 12px;font-size:12px;overflow-x:auto;margin:6px 0 0}
.copy{font:inherit;font-size:12px;color:var(--primary-text-color);border-radius:18px;padding:3px 10px;cursor:pointer;display:inline-flex;align-items:center;gap:4px}
.empty{padding:40px 16px;text-align:center;color:var(--secondary-text-color)}
.pill .short,.sub .short{display:none}
.banner.collapsed .pill .long{display:none}
.banner.collapsed .pill .short{display:inline}
.banner.collapsed .pill.demo{display:none}
.bell{position:relative}
.bell .count{position:absolute;top:-3px;right:-3px;min-width:16px;height:16px;border-radius:8px;color:#fff;font-size:10px;font-weight:500;display:flex;align-items:center;justify-content:center;padding:0 4px;box-sizing:border-box}
.round.bell{margin-left:auto}
.round.refresh{margin-left:0}
.banner.collapsed .round.bell{margin-left:0}
.refresh-inline{width:32px;height:32px;border:0;display:none;margin-left:auto;--btn:var(--secondary-background-color)}
.hd.sub{margin-bottom:4px}
.grid3{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}
.battrow{display:grid;grid-template-columns:150px minmax(0,1fr);gap:14px;align-items:center}
.bbwrap{display:flex;flex-direction:column;align-items:center;gap:2px;text-align:center}
.bigbatt{width:110px;height:auto}
.cellrow{display:grid;grid-template-columns:70px minmax(0,1fr);gap:8px;align-items:center}
.cellrow .cells{margin:2px 0}
.rowlab{font-size:11px;color:var(--secondary-text-color)}
.cell{position:relative}
.cell.drift{outline:2px solid ${EH_RED};outline-offset:-2px}
.baldot{position:absolute;top:3px;right:3px;width:6px;height:6px;border-radius:3px;background:${EH_VIOLET}}
.baldot.static{position:static;display:inline-block}
.diag{align-self:start;display:flex;gap:8px;align-items:flex-start;font-size:12px;${ehPill(EH_OK)};border-radius:10px;padding:10px}
.diag.bad{${ehPill(EH_RED)}}
.event{display:flex;gap:10px;align-items:center;padding:8px 0;border-top:1px solid var(--divider-color)}
.event:first-child{border-top:0}
.status{font-size:11px;padding:2px 9px;border-radius:10px;white-space:nowrap}
.calgrid{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:3px}
.calh{font-size:10px;color:var(--secondary-text-color);text-align:center}
.cal{border-radius:6px;min-height:34px;padding:3px 4px;display:flex;flex-direction:column;justify-content:space-between;font-size:10px}
.cal b{font-weight:500;font-size:11px;text-align:right}
.cal.today{outline:2px solid var(--primary-text-color);outline-offset:-2px}
.calscale{flex:1;max-width:160px;height:8px;border-radius:4px;background:linear-gradient(90deg,rgba(99,153,34,.12),rgba(99,153,34,.92))}
.billrow{padding:6px 0;border-top:1px solid var(--divider-color)}
.billrow:first-child{border-top:0}
.subtabs{display:flex;gap:18px;flex-wrap:wrap;align-items:center;border-bottom:1px solid var(--divider-color)}
/* Settings > Modules: a card per group, as in System Hub */
.modgrid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,340px),1fr));gap:12px;align-items:start}
.box.modgroup{padding:14px 16px}
.modhead{display:flex;align-items:center;gap:12px;margin-bottom:4px}
.modhead i{width:40px;height:40px;border-radius:50%;display:grid;place-items:center;flex:none;background:color-mix(in srgb, ${EH_AMBER} 16%, transparent);color:${EH_AMBER}}
.modhead h3{flex:1;font-size:16px}
.mod{display:flex;align-items:center;gap:8px;padding:10px 0;background:var(--card-background-color)}
.mod + .mod{border-top:1px solid var(--divider-color)}
.mod.dragged{position:relative;z-index:1;border-radius:8px;box-shadow:0 4px 14px rgba(0,0,0,.25)}
.mod .tt{flex:1;min-width:0}
.mod .a1{font-weight:500}
.mod .cap{margin:0;margin-inline-start:8px;background:var(--secondary-background-color);color:var(--secondary-text-color);font-weight:400}
.mod.off .tt{opacity:.6}
.grip{all:unset;box-sizing:border-box;flex:none;width:36px;height:36px;border-radius:50%;display:grid;place-items:center;color:var(--secondary-text-color);cursor:pointer}
.mod .grip{margin-inline-start:-8px;cursor:grab;touch-action:none}
.grip.none{visibility:hidden}
.grip:disabled{opacity:.35;cursor:default}
.switch{all:unset;box-sizing:border-box;flex:none;position:relative;width:38px;height:22px;border-radius:11px;cursor:pointer;background:color-mix(in srgb, var(--primary-text-color) 26%, transparent);transition:background .15s}
.switch::after{content:'';position:absolute;top:2px;inset-inline-start:2px;width:18px;height:18px;border-radius:50%;background:#fff;box-shadow:0 1px 2px rgba(0,0,0,.3);transition:inset-inline-start .15s}
.switch[aria-checked=true]{background:var(--primary-color,#03a9f4)}
.switch[aria-checked=true]::after{inset-inline-start:18px}
.grip:focus-visible,.switch:focus-visible{outline:2px solid ${EH_AMBER};outline-offset:2px}
@media (prefers-reduced-motion:reduce){.switch,.switch::after{transition:none}}
.modbar{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.modbar span{margin-inline-end:auto;font-size:13px}
/* Sub-tabs follow the main tabs: grey text at rest, no face nor outline; the active one underlined in the accent. */
.subtabs button:not(.round){font:inherit;font-size:13px;padding:6px 0;border:0;border-bottom:2px solid transparent;border-radius:0;background:none;color:var(--secondary-text-color);cursor:pointer;white-space:nowrap}
.subtabs button.on:not(.round){color:var(--primary-text-color);font-weight:500;border-bottom-color:${EH_AMBER}}
.sugg{display:flex;gap:9px;align-items:center;padding:6px 0;border-top:1px solid var(--divider-color)}
.sugg:first-child{border-top:0}
.rolehead{font-size:11px;font-weight:500;color:var(--secondary-text-color);text-transform:uppercase;letter-spacing:.04em;margin:10px 0 2px}
.rolehead:first-child{margin-top:0}
.qrow{display:grid;grid-template-columns:200px minmax(0,1fr) 110px;gap:10px;align-items:center;padding:5px 0;border-top:1px solid var(--divider-color)}
.qrow:first-child{border-top:0}
.qname code{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.qbar{display:grid;grid-template-columns:repeat(96,1fr);gap:1px;height:14px}
.qbar i{display:block;border-radius:1px}
.qval{text-align:right;font-size:12px}
.qrow.axis{border-top:0;padding-top:0}
.qaxis{display:flex;justify-content:space-between;font-size:10px;color:var(--secondary-text-color)}
.schema{width:100%;max-width:760px;display:block;margin:0 auto}
.schema .node{cursor:pointer}
.schema .node:hover rect{stroke-width:2.2}
.schema .node:focus{outline:none}
.nodedetail{margin-top:8px;padding:10px 12px;border-radius:10px;background:var(--secondary-background-color)}
.entrow{display:grid;grid-template-columns:130px minmax(0,1fr) 84px;gap:8px;align-items:center;padding:3px 0}
.entin{font:inherit;font-size:12px;padding:5px 8px;border:1px solid var(--divider-color);border-radius:8px;background:var(--card-background-color);color:var(--primary-text-color);min-width:0}
.entin:focus{outline:2px solid var(--primary-color);outline-offset:-1px}
.entin.bad{border-color:var(--error-color,#db4437)}
.entbar{display:flex;gap:10px;align-items:center;margin-top:10px;flex-wrap:wrap}
@media (max-width:600px){.entrow{grid-template-columns:minmax(0,1fr)}}
.ein{display:flex;flex-direction:column;gap:2px;min-width:0}
.uhint{font-style:normal;font-size:10px;color:var(--secondary-text-color);line-height:1.2}
.pgrid{grid-template-columns:110px minmax(0,1fr) minmax(0,1fr) minmax(0,1fr) 34px}
.ehead{padding:0 0 2px}
.pgrid .copy,.urowhead .copy{justify-content:center;padding:4px 6px}
.subhead{font-size:12px;font-weight:600;margin:12px 0 4px;display:flex;gap:6px;align-items:baseline}
.detstrip{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin:6px 0 2px;font-size:12px}
.detunit{display:inline-flex;align-items:center;gap:2px;padding:1px 4px;border:1px solid var(--divider-color);border-radius:10px}
.detunit button{padding:0 2px;min-height:0}
.urow{border-top:1px solid var(--divider-color);padding:8px 0}
.urowhead{display:grid;grid-template-columns:minmax(0,1fr) 34px;gap:8px;align-items:center}
.uname{font-weight:600}
.ugrid{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:6px 10px;margin-top:6px}
.ufield{display:flex;flex-direction:column;gap:2px;min-width:0}
.ufield>span{font-size:11px;color:var(--secondary-text-color)}
.uchk{display:flex;gap:6px;align-items:center;font-size:12px;grid-column:1/-1}
@media (max-width:600px){.pgrid{grid-template-columns:minmax(0,1fr) minmax(0,1fr) minmax(0,1fr) 34px}.pgrid .a1{grid-column:1/-1}.ehead{display:none}}
/* No filled button (ha-* charter, as ha-cover-card): an outline on a see-through face, the accent on hover, and for the
   active one a stronger outline, the icon in the accent and the text mixed with it; 1 px less padding for the outline. */
.copy,.seg button{box-sizing:border-box;background:transparent;border:1px solid color-mix(in srgb, var(--primary-text-color, #212121) 18%, transparent)}
.copy:not(:disabled):hover,.seg button:not(:disabled):hover{background:color-mix(in srgb, ${EH_AMBER} 8%, transparent);border-color:color-mix(in srgb, ${EH_AMBER} 40%, transparent)}
.seg button.on,.copy.on{border-color:color-mix(in srgb, ${EH_AMBER} 60%, transparent);color:color-mix(in srgb, ${EH_AMBER} 40%, var(--primary-text-color, #212121))}
.seg button.on svg,.copy.on svg{color:${EH_AMBER}}
a.copy{text-decoration:none}
.meter.thin{height:9px;border-radius:5px;background:var(--secondary-background-color);overflow:hidden}
.meter.thin div{height:9px;border-radius:5px}
.k2.small{font-size:15px}
.meters .kpis{margin-top:10px}
.nights.hours{height:64px;margin-top:4px}
.nights.wbars{margin-top:14px}
.wdays{display:flex;gap:3px;font-size:11px;color:var(--secondary-text-color)}.wdays span{flex:1;min-width:0;text-align:center;overflow:hidden}
.stats{display:grid;gap:12px}.stats .legend{margin:6px 0}
.seg button:disabled{opacity:.5;cursor:default}
.seg.gap{margin:10px 0 4px}.byear{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:4px 24px}.byear .hint.gap{margin-top:2px}
.stools{display:flex;flex-wrap:wrap;gap:6px 14px;margin:6px 0 10px}
.snav{align-items:center;flex-wrap:wrap}.snav b{font-size:14px;font-weight:500;padding:0 6px}.snav button:disabled{opacity:.35;cursor:default}
.sbar{cursor:pointer;outline:none}.sbar:hover .b{fill-opacity:.8}.sbar:focus-visible .b{stroke:var(--primary-color,#03a9f4);stroke-width:2}
.hint.gap{margin-top:12px}
.split:not(.hint){font-size:13px}
.split{display:flex;justify-content:space-between;gap:10px;margin-top:6px}
.top{border-top:1px solid var(--divider-color);margin-top:10px;padding-top:9px}
.stack{display:flex;height:26px;border-radius:7px;overflow:hidden;font-size:12px;color:#fff;margin:4px 0 10px}
.stack span{display:flex;align-items:center;padding-left:9px;box-sizing:border-box;white-space:nowrap;overflow:hidden}
.stack .rest{flex:1;background:color-mix(in srgb, ${EH_VIOLET} 22%, var(--card-background-color));color:var(--primary-text-color)}
.weather{width:100%;display:block;margin-top:4px}
.mrow{display:grid;grid-template-columns:90px minmax(0,1fr) 70px;gap:10px;align-items:center;font-size:12px;margin:5px 0}
.mrow.wide{grid-template-columns:170px minmax(0,1fr) 50px}
.mrow b{font-weight:500;text-align:right}
.alltop{display:flex;align-items:baseline;gap:8px;margin-bottom:8px;flex-wrap:wrap}
.alltop>b{font-size:30px;font-weight:500}
.alltop .right{margin-left:auto;text-align:right}
.alltop .right b{display:block;font-size:16px;font-weight:500}
.allbar{position:relative;display:flex;height:30px;border-radius:8px;background:var(--secondary-background-color);margin-bottom:10px;overflow:hidden}
.allbar .ahead{background:repeating-linear-gradient(135deg,color-mix(in srgb, ${EH_AMBER} 30%, var(--card-background-color)) 0 5px,var(--secondary-background-color) 5px 10px)}
.allbar em{position:absolute;top:0;bottom:0;width:3px;background:var(--primary-text-color)}
.erow{display:grid;grid-template-columns:28px 90px minmax(0,1fr) 72px 72px 72px;gap:12px;align-items:center;padding:9px 0;border-top:1px solid var(--divider-color)}
.erow .cell{text-align:right}
.erow b,.ename{font-weight:500;font-size:14px}
.scroll.narrow .erow{grid-template-columns:28px minmax(0,1fr) minmax(0,1fr) minmax(0,1fr)}
.scroll.narrow .erow .ename{grid-column:2/-1}
.scroll.narrow .erow .bar2{grid-column:1/-1}
@media(max-width:700px){.erow{grid-template-columns:28px minmax(0,1fr) minmax(0,1fr) minmax(0,1fr)}.erow .ename{grid-column:2/-1}.erow .bar2{grid-column:1/-1}}
.best{display:grid;grid-template-columns:150px minmax(0,1fr) 130px 100px;gap:14px;align-items:center;padding:9px 0;border-top:1px solid var(--divider-color)}
.best b{font-weight:500;font-size:14px}
.best .num{text-align:right}
.track{position:relative;height:12px;border-radius:6px;background:var(--secondary-background-color);overflow:hidden}
.track i{position:absolute;top:0;bottom:0;border-radius:6px}
.sim{display:grid;grid-template-columns:minmax(0,300px) minmax(0,1fr);gap:12px;align-items:start}
.simform{display:flex;flex-direction:column;gap:16px}
.simrow{display:flex;flex-direction:column;gap:7px;font-size:13px}
.simrow span{display:flex;justify-content:space-between}
.simrow b{font-weight:500;font-size:15px}
.simrow input[type=range]{width:100%;margin:0;accent-color:${EH_AMBER}}
.simrow .entin{width:100%;box-sizing:border-box;min-height:40px}
.event.gain{font-size:13px;align-items:center;padding:7px 0}
.event.gain b{font-weight:500;font-size:14px;min-width:60px;text-align:right}
.event.gain .tt{flex:1}
.sim .kpis{margin-top:10px}
.hweek{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:10px;align-items:end;margin-top:8px}
.hweek>div{display:flex;flex-direction:column;align-items:center;gap:3px;font-size:12px;color:var(--secondary-text-color)}
.hweek b,.hweek .d{font-weight:500;font-size:13px;color:var(--primary-text-color)}
.hbars{width:100%;max-width:70px;border-radius:5px 5px 0 0;overflow:hidden}
.hbars i{display:block}
.hweek .why{display:flex;align-items:center;gap:4px;min-height:17px}.hweek .why em{font-style:normal}
.scroll.narrow .hweek{gap:5px}.scroll.narrow .hweek .why em{display:none}
@media(max-width:700px){.hweek{gap:5px}.hweek .why em{display:none}}
.atwork{display:grid;grid-template-columns:200px minmax(0,1fr);gap:22px;align-items:center}
.atwork .big{font-size:28px;font-weight:500;margin-top:6px}
.cycle{display:block;width:100%;height:134px}
.cycle.small{height:56px;margin-top:8px}
.cycle path{vector-effect:non-scaling-stroke}
.mcrow{display:grid;grid-template-columns:minmax(0,1.6fr) repeat(4,minmax(0,1fr));gap:12px;align-items:center;padding:9px 0;border-top:1px solid var(--divider-color)}
.mcrow:first-of-type{border-top:0}
.mcrow .cell{text-align:right}
.mcrow b{font-weight:500;font-size:14px}
.scroll.narrow .atwork{grid-template-columns:minmax(0,1fr);gap:10px}
.scroll.narrow .mcrow{grid-template-columns:repeat(4,minmax(0,1fr));gap:4px 8px}
.scroll.narrow .mcrow .ename{grid-column:1/-1}
.scroll.narrow .mcrow .cell{text-align:left}
.moment{display:flex;gap:14px;align-items:center;border:1px solid;border-radius:12px;padding:12px 14px}
.moment .tt{flex:1;min-width:0}
.moment .a1{font-size:16px}
.moment .t2{font-size:13px;font-weight:400;white-space:normal}
.moment .num{text-align:right;white-space:nowrap}
.moment .num b{font-size:17px;font-weight:500}
@media(max-width:600px){.moment{flex-wrap:wrap}.moment .tt{flex-basis:calc(100% - 40px)}.moment .num{text-align:left;margin-left:36px}}
.look{align-items:start}
.look .grid-auto{grid-template-columns:minmax(0,1fr)}
.mrow3{display:grid;grid-template-columns:12px minmax(0,1fr) auto 110px;gap:10px;align-items:center;font-size:13px;padding:5px 0}
.mrow3 b{font-weight:500}.mrow3 .hint{text-align:right}
.tile .meter.thin{margin-top:5px;background:color-mix(in srgb, var(--primary-text-color) 12%, transparent)}
.hsgrid{display:grid;grid-template-columns:repeat(auto-fit,minmax(270px,1fr));gap:12px;align-items:start}
.hsrow{display:flex;justify-content:space-between;align-items:center;gap:12px;min-height:44px;border-top:1px solid var(--divider-color);font-size:13px}
.hsrow:first-of-type{border-top:0}
.hsrow b{font-weight:500}
.hsin{display:flex;align-items:center;gap:6px;flex:none}
.hsin em{font-style:normal;width:26px;color:var(--secondary-text-color)}
.hsin .entin{width:84px;box-sizing:border-box;text-align:right;min-height:34px;font-size:13px}
.hsin .entin:disabled{opacity:.7}
.check.off .tt{opacity:.6}
.same-w{font-size:17px;font-weight:500;margin:14px 0 4px}
.winters .meter.thin{margin:4px 0 8px}
.tankrow{display:flex;gap:18px;align-items:center}
.tankrow .big{font-size:28px;font-weight:500}
.simbars{display:grid;grid-template-columns:repeat(12,minmax(0,1fr));gap:8px;align-items:end;margin-top:8px}
.simbars div{display:flex;flex-direction:column;text-align:center}
.simbars i:first-child{border-radius:4px 4px 0 0}
.simbars em{font-style:normal;font-size:11px;color:var(--secondary-text-color);margin-top:4px;overflow:hidden}
.scroll.narrow .sim{grid-template-columns:minmax(0,1fr)}
.scroll.narrow .simbars{gap:3px}
.scroll.narrow .best{grid-template-columns:minmax(0,1fr) auto auto}
.scroll.narrow .best .track{grid-column:1/-1;grid-row:2}
@media(max-width:700px){.sim{grid-template-columns:minmax(0,1fr)}.simbars{gap:3px}.best{grid-template-columns:minmax(0,1fr) auto auto}.best .track{grid-column:1/-1;grid-row:2}}
.lane{display:grid;grid-template-columns:96px minmax(0,1fr);gap:10px;align-items:center;font-size:12px;margin:5px 0}
.lane>span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.lane>div{position:relative;height:14px;border-radius:4px;background:var(--secondary-background-color)}
.lane i{position:absolute;top:0;bottom:0;border-radius:3px}
.lane.hours{margin-top:0}
.lane.hours>div{height:auto;background:none;display:flex;justify-content:space-between}
.lane.hours b{font-weight:400;font-size:11px;color:var(--secondary-text-color)}
.load{display:grid;grid-template-columns:minmax(0,1fr) 60px 70px;gap:10px;align-items:center;font-size:12px}
.load b{font-weight:500;text-align:right}
.uses{display:grid;grid-template-columns:minmax(0,1.7fr) minmax(0,1fr);gap:12px;align-items:start}
.uses>div{display:flex;flex-direction:column;gap:12px;min-width:0}
.uses>.asked{order:1}
.scroll.narrow .uses{grid-template-columns:minmax(0,1fr)}
@media(max-width:700px){.uses{grid-template-columns:minmax(0,1fr)}.uses>.asked{order:0}}
.event.use{align-items:center}
.event.use .tt{flex:1}
.event.use b{font-weight:500}
.hint.day{margin-top:10px}
.copy.bare{border:0;padding:8px}
.copy.danger{color:color-mix(in srgb, ${EH_RED} 75%, var(--primary-text-color))}
.box.ask{border-color:${EH_AMBER}}
.box.ask h3{margin:2px 0 4px}
.answers{display:flex;flex-wrap:wrap;gap:8px;margin-top:10px}
.answers .copy{min-height:36px;padding:0 14px}
@media (max-width:600px){.round.refresh{display:none}.refresh-inline{display:flex}.grid3{grid-template-columns:repeat(2,minmax(0,1fr))}.battrow{grid-template-columns:minmax(0,1fr)}.qrow{grid-template-columns:minmax(0,1fr) 70px}.qrow .qbar{grid-column:1/-1;grid-row:2}.qrow.axis .qaxis{grid-column:1/-1}.cellrow{grid-template-columns:minmax(0,1fr)}
.kpis,.grid4{grid-template-columns:repeat(2,minmax(0,1fr))}.grid2,.ringrow{grid-template-columns:minmax(0,1fr)}.banner .title{font-size:17px}.banner .bar{gap:9px;padding:0 12px}.banner .badge{width:36px;height:36px}.banner .pill .long,.banner .sub .long,.banner.collapsed .tname{display:none}.banner .pill .short,.banner .sub .short{display:inline}.banner:not(.collapsed) .fade{display:block;width:262px}.banner .scene{width:624px;height:72px;right:-87.6px}.banner.collapsed .titles,.banner.collapsed .round.bell{display:none}.collapsed .tabpills{gap:4px}.collapsed .tabpill{width:40px}.meters,.monthrow{grid-template-columns:minmax(0,1fr)}.barrow.hbar{grid-template-columns:104px minmax(0,1fr) auto}.hbar i{display:none}.year{gap:4px}.year span{font-size:9px}.barrow{grid-template-columns:80px minmax(0,1fr) 90px}}
`;

energyHubPanelPhoneWatch(EnergyHubPanel, (panel) => panel._settings?.phone_header);
if (!customElements.get('energy-hub-panel')) {
  // Home Assistant paints the custom panel's wrapper (ha-panel-custom) with the page color, as an inline style:
  // make it transparent, so the page background a theme sets (ha-panel-background) shows behind the panel.
  {
    const connected = EnergyHubPanel.prototype.connectedCallback;
    EnergyHubPanel.prototype.connectedCallback = function (...args) {
      const wrapper = this.parentElement;
      if (wrapper?.localName === "ha-panel-custom") wrapper.style.backgroundColor = "transparent";
      return connected?.apply(this, args);
    };
  }
  customElements.define('energy-hub-panel', EnergyHubPanel);
  console.info(`%c ENERGY-HUB %c v${ENERGY_HUB_PANEL_VERSION} `, 'color:#fff;background:#BA7517;font-weight:700', 'color:#BA7517;background:#fff');
}
