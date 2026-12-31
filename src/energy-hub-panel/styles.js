// ── Styles and registration ──────────────────────────────────────────────────
import { energyHubPanelPhoneWatch } from "./phone.js";
import { EH_AMBER, EH_BLUE, EH_OK, EH_RED, EH_TEAL, EH_VIOLET, ehPill } from "./colours-helpers.js";
import { EnergyHubPanel } from "./panel.js";
import { ENERGY_HUB_PANEL_VERSION } from "./core.js";

export const EH_CSS = `
:host{display:block;height:100%;background:transparent;color:var(--primary-text-color);font-family:var(--paper-font-body1_-_font-family,Roboto,sans-serif)}
.scroll{height:100%;overflow-y:auto;overflow-x:hidden}
.ic{flex-shrink:0;display:block}
.banner{position:sticky;top:0;z-index:3;height:90px;overflow:hidden;transition:height .2s,margin-bottom .2s;background:linear-gradient(var(--sky),var(--sky2));container-type:inline-size;--txt:#16263a;--sub:#435468;--face:#fff;--btn:rgba(255,255,255,.86);--ground:#7fae4a;--turf:#a5cf6c}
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
.tabpill:focus-visible{outline:2px solid var(--primary-color,#03a9f4);outline-offset:2px}
.tabpill svg{width:20px;height:20px;flex:none}
.tabpill.on{color:var(--primary-color,#03a9f4);border:1.5px solid var(--primary-color,#03a9f4)}
.dot{position:absolute;top:2px;right:2px;width:7px;height:7px;border-radius:4px;background:${EH_RED}}
.dot.inline{position:static;display:inline-block;margin-left:4px;vertical-align:6px}
.banner.collapsed{height:52px;margin-bottom:38px;background:var(--card-background-color);--txt:var(--primary-text-color);--btn:transparent}
.banner.collapsed .scene{opacity:0}
.banner.collapsed .bar{height:49px}
.banner.collapsed .badge{width:32px;height:32px;box-shadow:none;background:color-mix(in srgb, var(--state) 14%, var(--card-background-color))}
.banner.collapsed .pill.state{background:color-mix(in srgb, var(--state) 12%, var(--card-background-color))}
.banner.collapsed .sub{display:none}
.banner.collapsed .title{font-size:14px}
.banner.collapsed .tabpills{display:flex}
.banner.collapsed .round:not(.menu){margin-left:0}
.banner.collapsed::before{height:3px}
/* The shadows fill what shows above the tabs while the banner unfolds. */
.tabs{display:flex;gap:4px;padding:0 12px;border-bottom:1px solid var(--divider-color);background:var(--primary-background-color);box-shadow:0 -33px 0 var(--primary-background-color),0 -66px 0 var(--primary-background-color);overflow-x:auto}
.tab{border:0;background:none;padding:12px 14px;font:inherit;font-size:14px;font-weight:500;color:var(--secondary-text-color);cursor:pointer;white-space:nowrap;border-bottom:2px solid transparent}
.tab:hover,.tab:focus-visible{color:var(--primary-text-color)}
.tab.on{color:var(--primary-text-color);border-bottom-color:var(--primary-color,#03a9f4)}
/* The sub-tabs of a tab, as in System Hub: pills with their icon over its cards, on one line that scrolls on a phone. */
.subtabs{position:relative;display:flex;align-items:center;gap:8px;overflow-x:auto;scrollbar-width:none}
.subtabs::-webkit-scrollbar{display:none}
.subtab{box-sizing:border-box;flex:none;display:inline-flex;align-items:center;gap:6px;min-height:34px;padding:0 14px;border:1px solid var(--divider-color);border-radius:17px;background:var(--card-background-color);color:var(--primary-text-color);font:inherit;font-size:13px;font-weight:500;white-space:nowrap;cursor:pointer}
.subtab svg{color:var(--positive)}
.subtab:hover{border-color:color-mix(in srgb, var(--primary-color,#03a9f4) 45%, transparent)}
.subtab.on{border-color:color-mix(in srgb, var(--primary-color,#03a9f4) 45%, transparent);background:color-mix(in srgb, var(--primary-color,#03a9f4) 13%, var(--card-background-color))}
.subbar{display:flex;align-items:center;gap:8px}
.subbar .subtabs{flex:1;min-width:0}
.subbar .refresh-inline{flex:none}
main{padding:12px 16px 32px;max-width:1100px;margin:0 auto;display:flex;flex-direction:column;gap:12px}
.flow{width:100%;max-width:760px;margin:0 auto;display:block}
.flow.wide{max-width:1118px}
.flow-portrait{display:none;position:relative}
.fp-lines{position:absolute;inset:0;width:100%;height:100%;pointer-events:none}
.fp-card{position:absolute;box-sizing:border-box;display:flex;flex-direction:column;justify-content:center;gap:3px;padding:7px 9px;background:var(--card-background-color);border:1px solid var(--divider-color);border-radius:10px;min-width:0}
.fp-head{display:flex;align-items:center;gap:6px;min-width:0}
.fp-head .pa{width:26px;height:26px}
.fp-name{font-size:12px;color:var(--secondary-text-color);line-height:1.2;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.fp-value{font-size:18px;font-weight:500;line-height:1.2;white-space:nowrap}
.fp-meta{font-size:11px;line-height:1.25;color:var(--secondary-text-color)}
.fp-io{white-space:nowrap;margin-right:6px}
.fp-in::before{content:"↳ "}
.csun{margin-left:4px;white-space:nowrap;color:color-mix(in srgb,var(--success-color,#43a047) 75%,var(--primary-text-color))}.csun svg{display:inline-block;vertical-align:-1px;margin-right:2px}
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
.readout.today{box-sizing:border-box;min-height:60px;align-content:flex-start}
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

export const EH_UI_CSS = `
.scroll{
  --surface:var(--card-background-color,#fff);--soft:var(--secondary-background-color);--ink:var(--primary-text-color);
  --muted:var(--secondary-text-color);--edge:var(--divider-color);--lift:var(--ha-card-box-shadow,none);
  --action:color-mix(in srgb,var(--primary-color,#1267c9) 70%,var(--ink));--positive:#008164;--sun:#ed951c;
  color:var(--ink);font-variant-numeric:tabular-nums;container:hub / inline-size;
}
:host(.contrast-dark) .scroll,.scroll:has(.banner.dark){
  --positive:#5ce0bd;--sun:#ffb443;
}
.banner .title,.box h3,.k2,.t2,.mod .a1,.a1,.best b,.mvals b,.alltop>b,.moment .num b{font-weight:650}
.banner:not(.collapsed) .title{font-size:23px;letter-spacing:-.55px}
.banner .round{box-shadow:0 2px 7px #122e4b14}
.tabs{scrollbar-width:thin;scrollbar-color:var(--edge) transparent}
main{max-width:1260px;padding-top:16px;gap:12px;font-size:14px;line-height:1.35}
main>*:not(svg),.ui-side>*,.ui-pair>*,.ui-duo>*,.ui-roofs>*,.grid2>*,.kpis>*,.grid4>*{min-width:0}
.box,.ringrow,main>.grid4>.tile,main>.kpis,.ui-side>.kpis,.ui-side>.grid4>.tile,.modbar{
  background:var(--surface);border:1px solid color-mix(in srgb,var(--edge) 75%,transparent);border-radius:17px;box-shadow:var(--lift)
}
.box,.ringrow{padding:16px 18px}.box h3{font-size:16px;letter-spacing:-.35px}.hd{margin-bottom:12px}
.hint,.k1,.k3,.tile .t1,.tile .t3{font-size:12px;line-height:1.35}
.k2,.tile .t2{font-size:20px;letter-spacing:-.45px;overflow-wrap:anywhere}
.tile,.kpi{padding:12px;border-radius:12px}.tile .tt,.kpi,.ui-load b,.ui-feature h3,.best>div,.mvals>div{overflow-wrap:anywhere}
.pa:not(.node .pa,.fp-card .pa),.modhead i{border-radius:11px}
.kpis,.grid4,.grid3{gap:10px}
main>.kpis,.ui-side>.kpis,.instrument .mvals{gap:1px;overflow:hidden;background:var(--edge)}
main>.kpis>.kpi,.ui-side>.kpis>.kpi,.instrument .mvals>div{background:var(--surface);border-radius:0;padding:13px 15px}
.k2{font-size:23px;margin:2px 0}.k1{font-weight:500}
.ui-pair,.ui-duo,.ui-roofs,.ui-side{display:grid;gap:12px;grid-template-columns:minmax(0,1fr);align-content:start}
.ui-pair,.ui-duo,.ui-roofs,.meters{align-items:start}
.ui-side>.kpis,.ui-side>.grid4,.ui-side>.look{grid-template-columns:repeat(2,minmax(0,1fr))}
.ui-side>.look{grid-template-columns:1fr}
.ui-side>.kpis>.kpi{padding:10px 14px}
.ui-side .allbar,[data-view=budget] .allbar{height:14px}
.ui-side .mrow3{grid-template-columns:10px 1fr auto auto;gap:7px;padding:3px 0}
.ui-side .mrow3 .hint:empty{display:none}
.ui-side .mrow3 b{font-weight:650}
.ui-chart{position:relative}.ui-chart>.box{padding-bottom:45px}
.ui-chart-mode{position:absolute;bottom:9px;right:14px;border:none;border-radius:10px;background:var(--soft);color:var(--action);padding:8px 11px;font-size:12px;cursor:pointer;display:flex;align-items:center;gap:6px}
.ui-chart .legend{margin-top:10px}.ui-hours{width:100%;display:block}
.ui-hours .svgt{font-size:10px}.ui-hours .sbar{cursor:pointer}
.ui-hours .sbar[aria-pressed=false]>rect:first-of-type{fill:transparent}
.ui-hours .sbar:is(:hover,:focus-visible,[aria-pressed=true])>rect:first-of-type{fill:var(--edge)}
.bt-dashboard .box{container:pack / inline-size}
.bt-hero h3,.bt-info{display:flex;align-items:center;gap:8px;overflow-wrap:anywhere}
.bt-dashboard .pa,.bt-modules .pa{width:30px;height:30px;border-radius:10px}
.bt-hero .ui-status.bt-out{background:color-mix(in srgb,var(--action) 10%,var(--surface));color:var(--action)}
.ui-pack{display:flex;gap:clamp(16px,7cqw,42px);justify-content:center;align-items:center;margin:10px 0 15px}
.ui-pack strong{display:block;font-size:clamp(25px,8cqw,33px);letter-spacing:-.7px;margin:3px 0}
.ui-pack .bigbatt{width:clamp(63px,20cqw,85px);flex-shrink:0;filter:drop-shadow(0 3px 3px #162c471a)}
.bt-hero .kpis,.bt-health .kpis{gap:0}.bt-hero .kpis{border-top:1px solid var(--edge);padding-top:12px}
.bt-dashboard .kpi{padding:0 12px;background:none;border-radius:0;border-left:1px solid var(--edge)}
.bt-dashboard .kpi:first-child{padding-left:0;border:none}.bt-dashboard .kpi:last-child{padding-right:0}
.bt-dashboard .kpi .k2{font-size:clamp(16px,4.7cqw,21px);margin-top:3px;letter-spacing:-.35px}
.bt-dashboard .k3:empty{display:none}.bt-health .split{margin:14px 0 7px;align-items:baseline}
.bt-health .meter.thin,.bt-health .meter.thin div{height:7px}.bt-health .meter.thin{background:var(--edge)}
.bt-info{padding:10px 12px;margin-top:12px;background:color-mix(in srgb,var(--positive) 10%,var(--surface));border-radius:11px;font-size:13px}
.bt-info svg{color:var(--positive)}.bt-info b{margin-left:auto;text-align:right}
.bt-day .hd{margin-bottom:10px}.bt-day .seg button.on{color:var(--positive);background:color-mix(in srgb,var(--positive) 11%,var(--surface))}
.bt-totals{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin-bottom:10px}
.bt-totals>div{background:var(--soft);border-radius:11px;color:var(--muted);padding:10px 12px;font-size:12px}
.bt-totals .sw{margin-right:6px;width:8px;height:8px}.bt-totals b{display:block;font-size:17px;color:var(--ink);margin-top:3px}
.bt-graph{display:block;width:100%;max-width:505px;margin:3px auto 7px;touch-action:pan-y;cursor:crosshair}
.bt-graph .svgt{font-size:10px}.bt-graph:focus-visible{outline:2px solid var(--action);border-radius:8px}
.bt-read{display:block;padding:9px 5px;text-align:center;background:var(--soft);font-size:13px;border-radius:10px;font-weight:600}
.bt-modules>details+details,.bt-modules>*+*{border-top:1px solid var(--edge)}
.bt-modules details[data-ui-open] summary,.bt-modules .bt-row{display:flex;align-items:center;gap:10px;padding:12px 0;list-style:none;color:var(--ink);font-weight:400;font-size:14px}
.bt-modules summary::-webkit-details-marker{display:none}
.bt-modules summary:after{content:'';border:solid var(--muted);border-width:0 1.5px 1.5px 0;transform:rotate(45deg);width:6px;height:6px;margin:-4px 3px 0 0;flex-shrink:0}
.bt-modules details[open] summary:after{transform:rotate(225deg);margin-top:4px}
.bt-label,.bt-right{display:grid;gap:4px;overflow-wrap:anywhere;min-width:0}
.bt-right{text-align:right;margin-left:auto;white-space:nowrap;flex-shrink:0}
.bt-label span,.bt-right span{font-size:12px;color:var(--muted)}.bt-modules b{font-weight:650}
.bt-limits{display:flex;gap:5px 14px;flex-wrap:wrap;background:var(--soft);border-radius:10px;padding:10px;margin-bottom:10px}
.bt-limits .t3{color:var(--muted);font-size:12px}.bt-modules+.bt-info{background:var(--soft);margin-top:2px}
.bt-modules+.bt-info svg{color:var(--action)}.bt-extra .hint{margin-top:8px}
.bt-extra{padding:3px 15px;background:var(--surface);border:1px solid var(--edge);border-radius:14px;box-shadow:var(--lift)}
.bt-extra[open]{padding-bottom:13px}.bt-extra .grid4{grid-template-columns:repeat(2,minmax(0,1fr))}
.bt-extra .tile{background:var(--soft)}.bt-extra .t2{font-size:16px}
@container pack (width < 380px){
  .bt-hero .kpis .kpi{padding-inline:7px}.bt-hero .k1,.bt-dashboard .hint{font-size:11px}
  .bt-info{font-size:12px;gap:6px;padding:9px}.bt-read{font-size:12px}
  .bt-day .seg button{padding-inline:7px;font-size:12px}.bt-day .hd h3{font-size:15px}
  .bt-modules details[data-ui-open] summary,.bt-modules .bt-row{gap:8px;font-size:13px}
  .bt-label span,.bt-right span{font-size:11px}.bt-hero .hd{gap:4px}.bt-hero h3{font-size:15px}
}
[data-view=batteries] .ui-side>.box:has(.mini.m) .mini.m{margin-block:12px}
[data-view=batteries] .ui-side .split{margin:12px 0 6px}
[data-view=batteries] .ui-side .grid-auto{grid-template-columns:repeat(auto-fit,minmax(min(100%,210px),1fr))}
.ui-side .grid-auto .tile{flex-direction:row;align-items:center}
.ui-side .grid-auto .tile svg{flex-shrink:0}
.ui-side .mini:not(.m) .svgt{font-size:10px}
.instrument .index small{font-size:16px}
.instrument .kpis:has(.kpi:only-child){display:block}
.instrument .kpi:only-child{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:7px 10px}
.instrument .kpi:only-child .k2{font-size:16px;margin-left:auto}
.instrument .kpi:only-child .k3:empty{display:none}
.ui-duo .barrow.hbar{grid-template-columns:minmax(90px,31%) minmax(0,1fr) auto;font-size:13px;margin:13px 0}
.ui-duo .barrow.hbar span:first-child{overflow-wrap:anywhere}
.ui-duo .hbar .meter,.ui-duo .hbar .meter div{height:8px}
/* Planner: tariff window, half-hour prices, then appliance-by-appliance comparisons. */
main[data-view=planner]{--pl-low:#159c7a;--pl-normal:#a7b6c8}
:host(.contrast-dark) main[data-view=planner],.scroll:has(.banner.dark) main[data-view=planner]{--pl-low:#4ccfb0;--pl-normal:#586e88}
.pl-layout{display:grid;grid-template-columns:minmax(0,1fr);gap:12px}
@container hub (width >= 790px){
  .pl-layout{grid-template-columns:minmax(0,1.08fr) minmax(0,1fr)}
}
[data-view=planner] .box{container:plan / inline-size;min-width:0;overflow-wrap:anywhere}
.pl-layout>.ui-side{min-width:0}
.box.pl-hero{background:radial-gradient(ellipse at 70% 36%,color-mix(in srgb,var(--pl-low) 10%,transparent),transparent 58%),var(--surface)}
.pl-hero .ui-feature{margin:0 0 16px}
.pl-hero .ui-feature h3{display:flex;align-items:center;gap:8px;font-size:15px}
.pl-hero .ui-feature strong{font-size:clamp(24px,6.6cqw,34px);line-height:1.15;margin:7px 0}
.pl-hero .ui-feature .ui-art{width:43%;max-width:224px}
.pl-rates{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));border-top:1px solid var(--edge);padding-top:13px}
.pl-rates>div+div{padding-left:16px;border-left:1px solid var(--edge)}
.pl-rates b{display:block;font-size:clamp(16px,4cqw,20px);letter-spacing:-.4px;margin-top:3px}
.pl-chart{display:block;width:100%;height:clamp(90px,23cqw,150px);touch-action:pan-y;cursor:crosshair;outline-offset:4px}
.pl-chart.sunny{height:clamp(123px,30cqw,186px)}
.pl-chart:focus-visible,.pl-list summary:focus-visible{outline:2px solid var(--action);border-radius:8px}
.pl-chart .picked .pl-bar{stroke:var(--ink);stroke-width:1.7px;vector-effect:non-scaling-stroke}
.pl-axis{position:relative;margin:5px 0 10px;height:16px;color:var(--muted);font-size:12px}
.pl-axis span{position:absolute;transform:translateX(-50%);white-space:nowrap}
.pl-axis+.legend{margin:8px 0 12px;gap:6px 15px}
.pl-axis+.legend .sw{border-radius:50%;height:8px;width:8px}
.pl-read{display:block;border-radius:11px;background:var(--soft);padding:10px;font-size:13px;font-weight:600;text-align:center}
.pl-read:first-letter{text-transform:uppercase}
.pl-best{display:flex;flex-direction:column}
.pl-best .hd{margin-bottom:10px}
.pl-badge,.pl-time,.pl-save{font-size:12px;font-weight:600;color:var(--positive)}
.pl-badge{display:flex;align-items:center;gap:6px;padding:5px 9px;border-radius:16px;background:color-mix(in srgb,var(--positive) 10%,var(--surface))}
.pl-badge:before{content:'';width:7px;height:7px;background:currentColor;border-radius:50%}
.pl-list{margin-top:7px;display:flex;flex-direction:column;flex:1}
/* Rows of their own height: sharing the height left, they moved when one opened. */
.pl-list details{display:flex;flex-direction:column;flex:none}
.pl-list details+details{border-top:1px solid var(--edge)}
.pl-list details[data-ui-open] summary{list-style:none;display:grid;grid-template-columns:auto minmax(0,1fr) auto auto;gap:10px;align-items:center;padding:15px 0;color:var(--ink);font-size:14px}
.pl-list summary::-webkit-details-marker{display:none}
.pl-list summary>.ic{color:var(--muted)}
.pl-list summary:hover>.ic{color:var(--action)}
.pl-list details[open] summary>.ic{transform:rotate(90deg)}
.pl-name,.pl-cost{display:grid;gap:3px;min-width:0}
.pl-cost{text-align:right;white-space:nowrap;font-size:16px}
.pl-list b{font-weight:650}
.pl-warning{font-size:12px;color:color-mix(in srgb,${EH_RED} 72%,var(--ink))}
.pl-more{background:var(--soft);border-radius:12px;padding:12px;font-size:13px;margin:0 0 10px}
.pl-more .track{height:7px;background:var(--edge);margin:9px 0}
.pl-more .split span{color:var(--muted)}
.pl-tip{display:flex;align-items:center;gap:9px;margin-top:10px;padding:12px;border-radius:12px;background:color-mix(in srgb,var(--positive) 10%,var(--surface));font-size:13px}
.pl-tip span{flex:1;min-width:0}.pl-tip>.ic,.pl-tip>b{color:var(--positive)}.pl-tip>b{white-space:nowrap}
@container plan (width < 380px){
  .pl-hero .ui-feature .ui-art{width:39%}.pl-hero .ui-feature h3{font-size:14px;gap:6px}
  .pl-hero .ui-feature strong{font-size:23px}
  .pl-rates>div+div{padding-left:10px}
  .pl-list details[data-ui-open] summary{gap:7px;padding:13px 0;font-size:13px}
  .pl-cost{font-size:15px}.pl-axis{font-size:11px}.pl-read,.pl-tip,.pl-more{font-size:12px;padding:9px}
  .pl-best .hd{gap:5px}.pl-best .hd h3{font-size:14px}.pl-badge{font-size:11px;padding:5px 7px}
}
@container plan (width < 310px){
  .pl-hero .ui-feature .ui-art{width:35%}.pl-rates b{font-size:15px}
  .pl-list .pa{width:30px;height:30px}.pl-list details[data-ui-open] summary{gap:5px}
  .pl-axis{font-size:10px}.pl-save{font-size:11px}
}
.us-layout{display:grid;grid-template-columns:minmax(0,1fr);align-items:start;gap:12px}
.us-layout>.ui-side{min-width:0}
@container hub (width >= 810px){.us-layout{grid-template-columns:minmax(0,1.12fr) minmax(0,1fr)}}
[data-view=usages] .box{container:usage / inline-size;overflow-wrap:anywhere}
[data-view=usages] .us-hero{background:radial-gradient(ellipse at 68% 48%,color-mix(in srgb,var(--sun) 9%,transparent),transparent 58%),var(--surface)}
.us-hero .ui-feature strong{font-size:clamp(21px,5.6cqw,29px);line-height:1.12;margin:7px 0}
.us-hero .ui-feature .ui-art{width:39%;max-width:205px}
.us-hero .lane{grid-template-columns:minmax(0,27%) minmax(0,1fr);gap:8px;margin:6px 0}
.us-hero .lane:not(.hours)>div{height:24px;overflow:hidden;border-radius:6px;background:repeating-linear-gradient(90deg,var(--soft) 0 calc(12.5% - 1px),var(--surface) calc(12.5% - 1px) 12.5%)}
.us-hero .lane button{position:absolute;border:0;border-radius:5px;inset-block:0;cursor:pointer;padding:0;min-width:4px}
.us-hero .lane button:is(:hover,:focus-visible){outline:2px solid var(--ink);outline-offset:-2px}
.us-hero .lane.hours{margin-bottom:0}
.us-date{display:flex;align-items:center;gap:10px;font-size:12px;font-weight:600;color:var(--muted);margin:14px 0 2px}
.us-date:first-letter{text-transform:uppercase}
.us-date:after{content:'';flex:1;height:1px;background:var(--edge)}
.us-record{padding:12px 0;font-size:14px;scroll-margin:80px}
.us-record+.us-record{border-top:1px solid var(--edge)}
.us-record:last-child{padding-bottom:0}
.us-record:focus{outline:2px solid var(--action);outline-offset:4px;border-radius:10px;background:var(--soft)}
.us-head{display:grid;grid-template-columns:auto minmax(0,1fr) auto auto;gap:9px;align-items:center}
.us-head .hint{margin-top:3px}.us-head b,.us-metrics b,.us-layout .event.use b{font-weight:650}
.us-head strong,.us-layout .event.use b{white-space:nowrap;font-size:16px;letter-spacing:-.3px}
.us-layout .pa{width:34px;height:34px;border-radius:11px}
.us-head .copy.bare{height:34px;width:34px;display:grid;place-items:center;padding:0;color:var(--muted);background:var(--soft)}
.us-head .copy.bare:hover{color:var(--error-color,#c7424b)}
.us-metrics{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(88px,100%),1fr));margin-top:10px;padding:10px 0;background:var(--soft);border-radius:12px;row-gap:6px}
.us-metrics>div{padding-inline:12px}.us-metrics>div+div{border-left:1px solid var(--edge)}
.us-metrics b{display:block;margin-top:3px;font-size:15px}
.us-record>.hint{margin-top:7px}
.us-layout .event.use{padding:13px 0;gap:10px}.us-layout .event.use:last-child{padding-bottom:0}
.us-layout .event.use .tt{min-width:0}.us-layout .event.use .t3{margin-top:3px}
.us-layout .event.use:first-of-type{border-top:0}
.us-layout .hint,.us-private .hint{line-height:1.45}
.us-local{display:flex;align-items:center;gap:5px;padding:5px 9px;border-radius:13px;color:var(--positive);background:color-mix(in srgb,var(--positive) 10%,var(--surface));font-size:12px;font-weight:600}
.us-local:before{content:'';width:7px;height:7px;background:currentColor;border-radius:50%}
.us-private details,.us-detection details{margin-top:10px;border-top:1px solid var(--edge)}
[data-view=usages] details[data-ui-open] summary{font-weight:550;line-height:1.4;padding-bottom:2px}
[data-view=usages] details[open] summary{margin-bottom:8px}
.us-detection details .hint+.hint{margin-top:8px;padding:10px;border-radius:10px;background:var(--soft)}
[data-view=usages] .answers>*{box-sizing:border-box;max-width:100%;white-space:normal}
[data-view=usages] .atwork{grid-template-columns:minmax(0,1fr) minmax(0,2fr)}
[data-view=usages] .atwork .big{font-size:clamp(21px,4cqw,29px);font-weight:650;color:var(--positive)}
[data-view=usages] .cycle{background:linear-gradient(transparent,color-mix(in srgb,var(--positive) 7%,transparent));border-radius:8px}
[data-view=usages] .mcrow{padding-block:14px;gap:8px}
[data-view=usages] .mcrow .ename{font-size:15px;font-weight:650}
[data-view=usages] .mcrow .cell{padding:9px 7px;background:var(--soft);border-radius:10px;text-align:center}
[data-view=usages] .mcrow .cell b{display:block;font-weight:650;margin-top:4px}
@container usage (width < 620px){
  [data-view=usages] .atwork{grid-template-columns:minmax(0,1fr);gap:10px}
  [data-view=usages] .mcrow{grid-template-columns:repeat(4,minmax(0,1fr));gap:5px}
  [data-view=usages] .mcrow .ename{grid-column:1/-1;margin-bottom:4px}
}
@container usage (width < 395px){
  .us-hero .ui-feature .ui-art{width:35%}
  .us-hero .lane{font-size:11px;gap:5px;grid-template-columns:minmax(0,30%) minmax(0,1fr)}
  .us-hero .lane>span{white-space:normal}
  .us-head{gap:6px}.us-head strong,.us-layout .event.use b{font-size:15px}
  .us-metrics>div{padding-inline:7px}.us-metrics b{font-size:14px}
  .us-layout .load{grid-template-columns:minmax(0,1fr) auto auto;gap:5px}
  .us-layout .load .lane{grid-template-columns:minmax(0,1fr);gap:4px}
  [data-view=usages] .mcrow .cell{padding:7px 3px}
  [data-view=usages] .mcrow .cell b{font-size:13px}
  [data-view=usages] .mcrow .cell .k1{font-size:11px}
}
@container usage (width < 320px){
  [data-view=usages] .mcrow{grid-template-columns:repeat(2,minmax(0,1fr))}
  .us-metrics{grid-template-columns:repeat(auto-fit,minmax(76px,1fr))}
  .us-metrics .hint{font-size:11px}
}
.co-layout{display:grid;grid-template-columns:minmax(0,1fr);gap:12px;align-items:start}
.co-layout>*{min-width:0}.co-layout .box{container:co / inline-size}
.co-layout .co-hero{background:radial-gradient(ellipse at 74% 42%,color-mix(in srgb,var(--action) 8%,transparent),transparent 58%),var(--surface)}
.co-layout .co-hero .ui-feature{border-bottom:1px solid var(--edge);padding-bottom:14px}
.co-layout .co-hero .ui-art{width:39%;max-width:205px}
.co-layout .co-hero strong{font-size:clamp(28px,7cqw,35px)}
.co-hero h3,.co-name,.co-insight{display:flex;align-items:center;gap:8px}
.co-layout .pa{width:27px;height:27px;border-radius:9px}
.co-hero .kpis.n3{gap:0;grid-template-columns:1.13fr 1.06fr .81fr}
.co-hero .kpis.n3 .kpi{padding:0 10px 0 0;background:none;border-radius:0;box-shadow:none}
.co-hero .kpis.n3 .kpi+.kpi{border-left:1px solid var(--edge);padding-left:12px}
.co-hero .kpis.n3 .kpi:last-child{padding-right:0}
.co-hero .kpis.n3 .k2{font-size:clamp(15px,4.6cqw,21px);letter-spacing:-.4px}
.co-hero .k3:empty{display:none}
.co-heat{gap:3px;grid-template-columns:34px repeat(24,minmax(0,1fr))}
.co-heat button,.co-heat i.none{border-radius:4px;height:clamp(21px,5.1cqw,26px);padding:0;min-width:0}
.co-heat button{cursor:pointer;border:none;background:color-mix(in srgb,var(--sun) var(--level),var(--surface));touch-action:manipulation}
.co-heat button:is(:hover,[aria-pressed=true]){box-shadow:inset 0 0 0 2px var(--ink)}
.co-heat button:focus-visible{outline:2px solid var(--action);outline-offset:1px;z-index:1}
.co-scale,.co-cursor,.co-cursor [role=status],.co-dates,.co-rest,.co-devices{display:flex;align-items:center;justify-content:space-between;gap:6px}
.co-scale{justify-content:flex-end;color:var(--muted);font-size:11px;margin:6px 0 10px}
.co-scale i{width:25%;height:6px;background:linear-gradient(90deg,color-mix(in srgb,var(--sun) 10%,var(--surface)),var(--sun));border-radius:6px}
.co-cursor{background:var(--soft);border-radius:11px;padding:3px}
.co-cursor button{background:none;color:var(--action);border:0;font-size:22px;line-height:1;padding:0;width:36px;height:36px;cursor:pointer;flex:none}
.co-cursor button:disabled{opacity:.35;cursor:default}
.co-cursor [role=status]{flex:1;justify-content:space-around;flex-wrap:wrap;font-size:13px;gap:2px 6px}
.co-cursor b{font-weight:650}
.co-layout .co-standby .hd{margin-bottom:14px}
.co-standby strong,.co-insight b{color:color-mix(in srgb,${EH_VIOLET} 65%,var(--ink))}
.co-rest,.co-devices{font-size:13px;margin:8px 0}
.co-devices{justify-content:flex-start;gap:6px 13px;flex-wrap:wrap;font-size:12px;color:var(--muted)}
.co-devices b{color:var(--ink);font-weight:600;white-space:nowrap}
.co-devices span,.co-name{overflow-wrap:anywhere;min-width:0}
.co-standby .co-rise{color:var(--ink);padding:8px;border-radius:8px;background:color-mix(in srgb,var(--sun) 14%,var(--surface))}
.co-standby details[data-ui-open] summary{padding-bottom:0}
.co-standby .nights{height:82px;margin-top:12px;border-color:var(--edge)}
.co-dates{font-size:11px;color:var(--muted);margin:0 0 10px}
.co-ranking{display:flex;flex-direction:column}
.co-ranking .hd{margin-bottom:4px}
.co-ranking select{font:inherit;font-size:13px;color:var(--ink);background:var(--soft);border:1px solid var(--edge);border-radius:10px;padding:7px;min-height:36px;cursor:pointer;max-width:100%}
.mc-parts{width:100%;border-collapse:collapse;margin:12px 0 4px;font-size:13px;border-top:1px solid var(--edge)}
.mc-parts th,.mc-parts td{padding:8px 4px;text-align:right;vertical-align:top}
.mc-parts td{white-space:nowrap}
.mc-parts td .hint{white-space:normal}
.mc-parts th:first-child{text-align:left}
.mc-parts thead th{font-weight:500;font-size:12px;color:var(--muted)}
.mc-parts tbody th{font-weight:600}
.mc-parts tbody tr{border-top:1px solid var(--edge)}
.mc-parts .hint{font-weight:400}
.co-list{display:flex;flex-direction:column;justify-content:flex-start}
.co-item{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:5px 10px;font-size:14px;padding:10px 0}
.co-name b{font-weight:550}
.co-ranking.sun .co-line{margin-right:96px}
.co-share{white-space:nowrap}
.co-inside{margin:0 0 6px 13px;padding-left:20px;border-left:2px solid}
.co-inside .co-item{font-size:13px;padding:6px 0}
.co-open{all:unset;display:inline-grid;place-items:center;flex:none;width:32px;height:32px;margin:-4px 0;border-radius:50%;cursor:pointer;color:var(--muted)}
.co-open:hover{background:var(--soft)}
.co-open:focus-visible{outline:2px solid var(--action)}
.co-open.on svg{transform:rotate(90deg)}
.co-value{display:flex;flex-wrap:wrap;justify-content:flex-end;align-items:baseline;gap:2px 7px;white-space:nowrap}
.co-value b{font-weight:650}
.co-share,.co-value span{color:var(--muted);font-size:12px}
.co-line{height:7px;background:var(--edge);border-radius:6px}
.co-line i{display:block;height:100%;border-radius:inherit}
.co-item .co-line{grid-column:1/-1;grid-row:2;margin-right:56px}
.co-share{grid-column:2;grid-row:2;text-align:right}
.co-insight{margin-top:10px;border-radius:12px;padding:12px;color:var(--ink);background:color-mix(in srgb,${EH_VIOLET} 11%,var(--surface));font-size:13px;overflow-wrap:anywhere}
.co-insight svg{color:${EH_VIOLET};flex:none}
@container hub (width >= 810px){
  .co-layout{grid-template-columns:1.1fr 1fr}
  .co-ranking:has(.co-item:nth-child(6)){align-self:stretch}
  .co-layout:has(details[open]) .co-ranking{align-self:start}
}
@container co (width < 400px){
  .co-heat{gap:2px;grid-template-columns:29px repeat(24,minmax(0,1fr));font-size:11px}
  .co-heat button,.co-heat i.none{border-radius:3px}
  .co-hero .kpis.n3 .kpi+.kpi{padding-left:7px}.co-hero .kpis.n3 .kpi{padding-right:4px}
  .co-hero .kpis.n3 .k1,.co-dates{font-size:11px}
  .co-layout .co-hero h3{font-size:14px;gap:5px}
  .co-cursor [role=status]{font-size:12px;flex-direction:column}
  .co-item{font-size:13px;gap:5px;padding:9px 0}
  .co-value{flex-direction:column;align-items:flex-end}
  .co-rest,.co-insight{font-size:12px}
  .co-ranking select{font-size:12px;padding:6px}
}
@container co (width < 305px){
  .co-hero .kpis.n3 .k2{font-size:14px}.co-hero .kpis.n3 .k1{font-size:10px}
  .co-heat{gap:1px;row-gap:3px}
  .co-layout .co-hero .ui-art{width:30%}
  .co-layout .co-standby h3,.co-layout .co-ranking h3{font-size:14px}
}
.fn-layout{display:grid;grid-template-columns:minmax(0,1fr);gap:12px;--gain-fill:#26bd9f}
:host(.contrast-dark) .fn-layout,.scroll:has(.banner.dark) .fn-layout{--gain-fill:#00836f}
@container hub (width >= 810px){.fn-layout{grid-template-columns:repeat(2,minmax(0,1fr))}}
.fn-layout .box.fn-hero{background:radial-gradient(ellipse at 74% 48%,color-mix(in srgb,var(--positive) 10%,transparent),transparent 61%),var(--surface)}
.fn-period.seg{display:flex;padding:4px;background:var(--soft);border-radius:13px;width:100%;box-sizing:border-box;gap:3px;margin:0}
.fn-period.seg button{flex:1;padding:7px;min-height:34px;background:transparent;color:var(--muted)}
.fn-period.seg button.on{background:var(--surface);box-shadow:0 2px 6px #152d4921;color:var(--ink)}
.fn-hero .ui-feature{padding:0 0 16px;margin:0;border-bottom:1px solid var(--edge)}
.fn-hero .ui-feature strong{font-size:clamp(28px,3cqw,36px);color:var(--positive)}
.fn-hero .ui-feature .ui-art{width:42%;max-width:200px}
.fn-hero .kpis{margin:12px 0 0;gap:0}
.fn-hero .kpis .kpi{padding:0 10px 0 0;background:none;border:0;border-radius:0;box-shadow:none}
.fn-hero .kpis .kpi+.kpi{border-left:1px solid var(--edge);padding-left:16px}
.fn-layout .cal{border:none;cursor:pointer;min-width:0;min-height:42px;padding:4px 5px;text-align:left;color:var(--ink);font-family:inherit;border-radius:7px}
.fn-layout .cal b{font-weight:650;font-size:12px}
.fn-layout .cal:is(:hover,[aria-pressed=true]){box-shadow:inset 0 0 0 2px var(--ink)}
.fn-layout .cal:focus-visible{outline:2px solid var(--action);outline-offset:1px}
.fn-layout .calscale{background:linear-gradient(90deg,color-mix(in srgb,var(--gain-fill) 11%,var(--surface)),color-mix(in srgb,var(--gain-fill) 76%,var(--surface)));height:6px}
.fn-layout .legend{justify-content:center;margin:10px 0}
.fn-read,.fn-layout .verdict,[data-view=finances] .sim .alltop{background:color-mix(in srgb,var(--positive) 10%,var(--surface));padding:10px 12px;border-radius:11px;font-size:13px;margin:10px 0}
.fn-read{display:flex;align-items:center;gap:8px;margin:10px 0 0}
.fn-read b{color:var(--positive);white-space:nowrap;font-size:14px}
.fn-read.loss b{color:var(--ink)}.fn-read>:last-child{margin-left:auto}
.fn-layout .billrow{border:0;padding:0;margin:14px 0 10px}
.fn-layout .billrow .barrow{grid-template-columns:1fr auto;gap:5px;font-size:13px;margin:12px 0}
.fn-layout .billrow .barrow span:last-child{font-weight:650;font-size:15px}
.fn-layout .billrow .meter{grid-row:2;grid-column:1/-1}
.fn-layout .billrow .meter,.fn-layout .billrow .meter div,[data-view=finances] .sim .meter{height:8px;border-radius:6px}
.fn-layout .billrow .meter div{background:#93a5b9!important}
.fn-layout .billrow .barrow+.barrow .meter div{background:#009c80!important}
.fn-offer{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:5px 10px;padding:11px 0;font-size:13px;border-bottom:1px solid var(--edge);overflow-wrap:anywhere}
.fn-offer b{font-weight:650}.fn-offer>div:nth-child(2){text-align:right;white-space:nowrap}
.fn-offer.current b{color:var(--positive)}
.fn-prices{grid-column:1/-1;display:flex;flex-wrap:wrap;justify-content:space-between;color:var(--muted);gap:5px;font-size:12px}
/* The first offers, under the line that opens them all: that line stays where it was pressed. */
.fn-all[open]+.fn-top{display:none}
.fn-layout details.fn-note{background:color-mix(in srgb,var(--sun) 11%,var(--surface));border-radius:12px;padding:3px 14px}
.fn-layout details.fn-note summary{color:var(--ink)}.fn-note .hint{padding-bottom:10px}
[data-view=finances] .simform .simrow{background:var(--soft);border-radius:12px;padding:12px;gap:10px}
[data-view=finances] .simform input[type=range],[data-view=finances] .slider input{accent-color:var(--positive)}
[data-view=finances] .simrow b{color:var(--positive);font-weight:650}
.fn-roi .ringrow>svg{justify-self:center}.fn-roi .ringrow circle+circle{stroke:var(--positive)}
@container hub (width < 450px){
  .fn-layout .cal{padding:4px 2px;min-height:40px}.fn-layout .cal b{font-size:clamp(9px,2.88cqw,12px)}
  .fn-layout .calgrid{gap:2px}.fn-read{padding:9px;font-size:12px}
  .fn-read b{font-size:13px}.fn-hero .ui-feature .ui-art{width:36%}
  [data-view=finances] .sim{grid-template-columns:minmax(0,1fr)}
}
.ui-feature{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:12px}
.ui-feature:last-child{margin:0}.ui-feature>div{min-width:0;overflow-wrap:anywhere}
.ui-feature strong{display:block;font-size:clamp(22px,2.3cqw,31px);letter-spacing:-.7px;margin:4px 0}
.ui-feature .ui-art{width:35%;max-width:180px;flex:none}
.ui-art{display:block;filter:drop-shadow(0 3px 3px #142f5321)}
.ui-unit{font-size:.68em;font-weight:550;letter-spacing:0}
.ui-side>.kpis .k1{display:flex;align-items:center;gap:6px;color:var(--ink);font-weight:550;hyphens:auto}
.ui-side>.kpis .k1 .pa{width:24px;height:24px;border-radius:8px}
.ui-status,.ui-mode{border:0;display:inline-flex;align-items:center;gap:6px;border-radius:20px;font-family:inherit}
.ui-status{font-size:12px;font-weight:600;background:color-mix(in srgb,var(--positive) 11%,transparent);color:var(--positive);padding:5px 10px;margin-left:auto}
.ui-status:before{content:'';height:7px;width:7px;border-radius:50%;background:currentColor;box-shadow:0 0 0 3px color-mix(in srgb,currentColor 16%,transparent)}
.ui-mode{background:var(--soft);color:var(--action);padding:8px;cursor:pointer}
.ui-diagram{background:radial-gradient(ellipse at center,var(--soft),transparent 74%),var(--surface);overflow:hidden}
.ui-diagram .hd{margin-bottom:4px}
.ui-flow{position:relative;isolation:isolate;width:100%;height:clamp(225px,25cqw,320px);margin:0 auto 8px;max-width:760px;text-align:center;container:flow / inline-size}
.ui-flow:before{content:'';position:absolute;inset:0;background:radial-gradient(var(--edge) .9px,transparent 1.3px) center/14px 14px;z-index:-1}
.ui-flow>svg{position:absolute;inset:0;width:100%;height:100%;z-index:-1}
.ui-pulse{stroke-dasharray:7 10;animation:travel 1.6s linear infinite}
@keyframes travel{to{stroke-dashoffset:-51}}
.ui-fval{position:absolute;transform:translate(-50%,-50%);display:flex;align-items:center;gap:3px;white-space:nowrap;background:var(--surface);border:1px solid var(--edge);border-radius:10px;padding:1px 7px;font-size:11.5px;font-weight:500;line-height:1.35;color:var(--ink);box-shadow:0 1px 3px rgba(0,0,0,.06);pointer-events:none;z-index:1}
.ui-fval-pv-home{left:50%;top:32.5%}
.ui-fval-pv-batt{left:20.5%;top:24%}
.ui-fval-batt{left:33%;top:47%}
.ui-fval-grid{left:67%;top:47%}
.no-pv :is(.ui-fval-batt,.ui-fval-grid){top:31%}
.ui-node,.ui-house{position:absolute;display:flex;flex-direction:column;align-items:center;gap:5px;box-sizing:border-box}
.ui-node{background:var(--surface);border:1px solid var(--edge);border-radius:15px;padding:10px 4px;box-shadow:var(--lift);min-width:22%;max-width:29%;overflow-wrap:anywhere}
.ui-node .t1,.ui-house{font-size:13px;font-weight:500}
.ui-node strong,.ui-load strong{font-size:20px;letter-spacing:-.6px}
.ui-node .t3:not(:empty){margin-top:5px}
.ui-pv{top:0;left:50%;transform:translateX(-50%);flex-direction:row;gap:10px;justify-content:center;max-width:60%;padding:8px 18px;min-width:30%;text-align:left}
.ui-grid,.ui-storage{top:58%;transform:translateY(-50%)}.ui-storage{left:4%}.ui-grid{right:4%}
.ui-house{left:50%;top:58%;transform:translate(-50%,-34%);width:35%;max-width:210px;gap:0}
.ui-flow.no-pv{height:clamp(171px,19cqw,243px)}.no-pv :is(.ui-grid,.ui-storage,.ui-house){top:44.7%}
.ui-house .ui-art{width:100%;margin-bottom:1px}.ui-house strong{font-size:clamp(23px,5cqw,32px);letter-spacing:-1px}
@container flow (width < 490px){.ui-fval{font-size:10px;padding:1px 4px;gap:2px}.ui-fval-pv-home{top:32%}.ui-fval-batt{left:36.5%;top:44%}.ui-fval-grid{left:63.5%;top:44%}.no-pv :is(.ui-fval-batt,.ui-fval-grid){top:23%}.ui-node{min-width:28%;padding:8px 3px}.ui-storage{left:0}.ui-grid{right:0}.ui-pv{padding:7px 14px}.ui-node .t1{font-size:12px}.ui-node strong{font-size:18px}}
@container flow (width < 315px){.ui-fval{font-size:9px;padding:1px 3px}.ui-node strong{font-size:16px}.ui-house strong{font-size:19px}.ui-node .pa{width:28px;height:28px}}
.ui-load{display:flex;align-items:center;gap:10px;padding:12px 0;border-top:1px solid var(--edge)}
.ui-load:last-child{padding-bottom:0}.ui-load>div:nth-child(2){flex:1;min-width:0}.ui-reading{text-align:right}
.ui-load .meter{margin-top:6px;height:6px}.ui-load .strip{margin-top:6px}
details[data-ui-open] summary{font-size:13px;color:var(--action);cursor:pointer;padding:9px 0}
.pv-today,.pv-chart,.pv-roofs{container:solar / inline-size}
.pv-today .ui-feature h3{display:flex;align-items:center;gap:7px}
.pv-today .ui-feature h3:before{content:'';width:10px;height:10px;border-radius:50%;background:var(--sun);box-shadow:0 0 0 4px color-mix(in srgb,var(--sun) 18%,transparent);margin:0 3px}
.pv-today .ui-feature strong{font-size:clamp(24px,7cqw,33px)}.pv-today .ui-art{width:39%;max-width:205px}
.pv-today .kpis,.pv-chart .kpis{border-top:1px solid var(--edge);margin-top:13px;padding-top:12px}
.ui-roofs .kpis{gap:0}.ui-roofs .kpi{padding:0 10px;border-left:1px solid var(--edge);border-radius:0;background:none}
.ui-roofs .kpi:first-child{padding-left:0;border-left:0}.ui-roofs .kpi:last-child{padding-right:0}
.ui-roofs .k2{font-size:clamp(15px,4.7cqw,20px);margin:2px 0;letter-spacing:-.3px}.ui-roofs .k3:empty{display:none}
.pv-profile{display:block;width:100%;touch-action:pan-y;cursor:crosshair;outline-offset:3px}
.pv-profile:focus-visible{outline:2px solid var(--action);border-radius:8px}.pv-profile .svgt{font-size:10px}
.pv-pointer circle{stroke:var(--surface);stroke-width:1.6}
.pv-legend,.pv-legend span,.pv-name,.pv-ref{display:flex;align-items:center;gap:7px}
.pv-legend{color:var(--muted);font-size:12px;gap:12px;flex-wrap:wrap}
.pv-legend span:before{content:'';width:14px;border-top:3px solid var(--sun)}
.pv-legend span+span:before{border-top:2px dashed var(--muted)}
.pv-read,.pv-ref{background:var(--soft);border-radius:10px;padding:9px 10px;font-size:13px;font-weight:550;line-height:1.45}
.pv-read{display:flex;flex-wrap:wrap;justify-content:space-evenly;gap:3px 8px;margin-top:8px;text-align:center}
.pv-read span{white-space:nowrap}.pv-read span:first-child{color:var(--muted)}
.pv-ref{margin-top:10px;text-wrap:balance}.pv-ref svg{color:var(--sun)}
.pv-array{padding:10px 0 6px;border-top:1px solid var(--edge)}
.pv-name{margin:0 0 9px}.pv-name .pa{width:28px;height:28px;border-radius:9px}.pv-name b{overflow-wrap:anywhere}
.pv-name .hint{margin-left:auto}.pv-array details[data-ui-open] summary{font-size:12px;padding:6px 0}
.pv-roofs .legend{margin:4px 0;gap:6px 14px}
.ui-matrix{display:grid;grid-template-columns:repeat(var(--cols),minmax(0,1fr));gap:5px;padding:3px;margin:2px -3px 6px}
.ui-panel{grid-area:var(--cell);display:grid;grid-template-columns:minmax(0,1fr);justify-items:center;gap:3px;border-radius:8px;border:0;padding:7px 1px;cursor:pointer;font:inherit;min-width:0;min-height:44px}
.ui-panel.low{background:#bc3636;color:white}.ui-panel.mid{background:linear-gradient(145deg,#ffd794,#f7b348);color:#4d2a04}
.ui-panel.high{background:linear-gradient(145deg,#b96c08,#975000);color:white}.ui-panel.na{background:var(--soft);color:var(--muted)}
.ui-panel span{max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:11px}.ui-panel b{font-size:14px;line-height:1.2}
.ui-panel small{font-size:10px;margin-left:1px}.ui-panel[aria-pressed=true]{outline:2px solid var(--action);outline-offset:1px}
.pv-roofs .ui-panel:hover{filter:brightness(1.07)}.pv-roofs .ui-panel:focus-visible{outline-offset:1px}
.pv-roofs .ui-detail{color:var(--ink);font-weight:550;overflow-wrap:anywhere}
.pv-wrap{grid-template-columns:repeat(auto-fit,minmax(46px,1fr))}.pv-wrap .ui-panel{grid-area:auto}
@container solar (width < 455px){
  .pv-many{grid-template-columns:repeat(auto-fit,minmax(46px,1fr))}.pv-many .ui-panel{grid-area:auto}
  .pv-read,.pv-ref{font-size:12px;padding:8px}.pv-legend{font-size:11px;gap:9px}
}
@container solar (width < 360px){
  .ui-roofs .kpi{padding-inline:7px}.ui-roofs .k1,.ui-roofs .k3{font-size:11px}
  .ui-panel span{font-size:10px}.ui-panel b{font-size:13px}.pv-today .ui-feature h3{font-size:14px}
  .pv-chart .hd{gap:5px;margin-bottom:6px}.pv-chart .hd h3{font-size:14px}
  .pv-legend span{gap:4px}.pv-legend span:before{width:9px}.pv-roofs .legend .chip{font-size:11px}
}
.ui-detail{display:block;font-size:13px;color:var(--muted)}.ui-detail:not(:empty){margin:6px 0}
.battrow .tile,.ringrow .tile{background:var(--soft)}.ringrow>svg{justify-self:center}
.bbwrap{padding:8px;border-radius:14px;background:linear-gradient(var(--soft),transparent)}
.bcard,.alert{border-radius:13px}.bcard.on{border-color:var(--positive)}.slider input{accent-color:var(--positive)}
.instrument .index{background:linear-gradient(115deg,#263a4d,#172938);box-shadow:inset 0 2px 6px #05122144;letter-spacing:3px}
.instrument .mvals>div{padding:2px 8px}.instrument .mvals>div:first-child{padding-left:0}.instrument .mvals>div:last-child{padding-right:0}
.mvals b{font-size:17px}.instrument .hd>.gap{margin:0}.instrument .hd>.hint{font-size:11px}
.nights.mdays{height:60px;border-bottom-color:var(--edge);gap:4px}
.nights.mdays i{border-radius:5px 5px 0 0;opacity:.56}.nights.mdays i:last-child{opacity:1}
.stats .sbar{cursor:pointer}.sbar:focus-visible{outline:2px solid var(--action)}
.seg{flex-wrap:wrap;gap:4px}.seg button,.copy{border-radius:10px;min-height:34px;padding:6px 10px;background:var(--soft);border:1px solid transparent;color:var(--muted);font-size:13px;font-weight:500}
.seg button.on,.seg button[data-stat-sync],.copy.on{color:var(--action);background:color-mix(in srgb,var(--action) 11%,var(--surface));border-color:transparent;font-weight:650}
.seg button[data-stat-sync]{display:inline-flex;align-items:center;gap:6px}
.modbar{padding:9px 12px;gap:6px}
.readout{border-radius:12px;padding:10px}.legend{gap:7px 13px}.chip{line-height:1.4}.heat i{border-radius:4px}
.scroll button:focus-visible,summary:focus-visible{outline:2px solid var(--action);outline-offset:-2px}
@container hub (width >= 940px){
  .ui-pair:not(.ui-expanded){grid-template-columns:minmax(0,1.66fr) minmax(345px,1fr)}
  .ui-duo:has(> :nth-child(2)),.ui-roofs:has(>.ui-side:last-child:not(:empty)){grid-template-columns:repeat(2,minmax(0,1fr))}
  .ui-expanded>.ui-side{grid-template-columns:repeat(auto-fit,minmax(340px,1fr))}
}
@container hub (width < 700px){
  main{padding:12px calc(12px + var(--ph-r,0px)) 28px calc(12px + var(--ph-l,0px));gap:10px}.ui-pair,.ui-side,.ui-duo,.ui-roofs{gap:10px}
  .moment{display:grid;grid-template-columns:auto minmax(0,1fr) auto;padding:10px;gap:8px}
  .moment .a1{font-size:13px}.moment .num{margin:0;text-align:right}.moment .num b{font-size:14px}.moment .num:nth-child(4){grid-column:2/-1}
  .ui-side .mini.m .svgt{font-size:16px}
  .ui-side>.kpis .k1{font-size:clamp(10px,2.95cqw,12px);gap:4px}
  .ui-side>.kpis>.kpi{padding:10px}
  .ui-side>.kpis .k1 .pa{width:21px;height:21px}
  .tabs{scrollbar-width:none}
  .box,.ringrow{padding:13px 14px}.box h3{font-size:15px}
  .grid4,.kpis{grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}.grid2,.meters{grid-template-columns:minmax(0,1fr)}
  .tile,.kpi,main>.kpis>.kpi,.ui-side>.kpis>.kpi{padding:10px}.tile{gap:7px}
  .tile .t2,.kpis.n3 .k2{font-size:17px}.tile .pa{width:29px;height:29px}.k2{font-size:21px}
  .ringrow .grid2{grid-template-columns:repeat(2,minmax(0,1fr))}
  .seg button{padding:6px 8px;font-size:12px}
  .instrument .mvals b{font-size:16px}.instrument .hd>.hint{margin-left:auto}
  .banner:not(.collapsed) .title{font-size:20px}
  .banner .titles{max-width:49%}
  /* Tall, the scene is under the title: it has the whole width, and a second line would leave the banner by the top. */
  :host([ph-tall]) .banner:not(.collapsed) .titles{max-width:none}
  :host([ph-tall]) .banner:not(.collapsed) .title{flex-wrap:nowrap}
  .banner:not(.collapsed) .fade{width:56%;display:block}
}
/* No room left for it before the bell; the folded banner leaves it out too. */
@container hub (width < 360px){:host([ph-tall]) .pill.demo{display:none}}
@container hub (width < 390px){
  main{padding-inline:calc(8px + var(--ph-l,0px)) calc(8px + var(--ph-r,0px))}.box{padding:12px 10px}.tile{align-items:flex-start;flex-direction:column}
  .mvals b,.kpis.n3 .k2{font-size:15px}.kpis.n3{gap:4px}.kpis.n3 .kpi{padding:6px}
  .ui-diagram .hd{gap:5px}.ui-status{font-size:11px;padding:5px 7px}
}
/* Solar overview. On phones the hourly chart follows the four daily values. */
.ov-layout,.ov-top,.ov-side,.ov-bottom{display:grid;grid-template-columns:minmax(0,1fr);gap:12px;min-width:0;align-items:start}
.ov-layout{overflow-wrap:anywhere;--ov-columns:minmax(0,1.66fr) minmax(350px,1fr)}
.ov-layout .ui-diagram{min-width:0}
.ov-layout .ui-flow{height:clamp(225px,25cqw,285px);margin-bottom:5px}
.ov-layout .ui-house .ui-art{max-height:116px}
.ov-layout .ui-pv .t3{margin-top:0}
.ov-layout .ui-grid,.ov-layout .ui-storage{max-width:27%;min-width:23%}
.ov-layout .ui-storage .soc{min-width:46px;margin:5px auto 0}
.ov-layout .ui-load .pa{width:34px;height:34px}
.ov-active{width:100%;text-align:start;background:none;border:0;border-top:1px solid var(--edge);font:inherit;color:var(--ink);box-sizing:border-box}
button.ov-active{cursor:pointer}
.ov-feed{display:block;width:12px;height:26px;margin:0 auto 4px}
.ov-loads{container-type:inline-size}
.ov-loads>button{display:flex;margin:6px auto 0}
.ov-loads>div{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:5px}
@container (max-width:635px){.ov-loads>div{grid-template-columns:repeat(3,minmax(0,1fr))}}
@container (max-width:475px){.ov-loads>div{grid-template-columns:repeat(2,minmax(0,1fr))}}
@container (max-width:293px){.ov-loads>div{grid-template-columns:1fr}}
.ov-loads .ov-active{display:grid;grid-template-columns:17px minmax(0,1fr);gap:1px 4px;padding:2px 6px;border:1px solid var(--edge);border-radius:9px;background:var(--soft);font-size:12px;line-height:15px;min-width:0;min-height:48px}
.ov-loads .ov-active .pa{width:17px;height:17px;padding:0}
.ov-loads .ov-active b{font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ov-loads .ov-values{grid-column:1/-1;display:flex;align-items:baseline;justify-content:space-between;gap:3px;flex-wrap:wrap}
.ov-loads .ov-active strong{font-size:15px;line-height:16px;color:var(--muted)}
.ov-loads .ov-active .hint{margin:0;font-size:11px;line-height:13px;white-space:nowrap}
.ov-loads .ov-active.is-running{background:color-mix(in srgb,var(--success-color,#43a047) 10%,var(--surface));border-color:color-mix(in srgb,var(--success-color,#43a047) 48%,var(--edge))}
.ov-loads .is-running strong{color:var(--ink)}
.ov-loads .is-running strong::before{content:"";display:inline-block;width:7px;height:7px;margin-right:5px;border-radius:50%;background:var(--success-color,#43a047);vertical-align:middle}
.ov-loads button.ov-active:hover{border-color:var(--action)}
.ov-active strong,.ov-layout .ui-reading{white-space:nowrap}
.ov-card:hover>.ov-go{color:var(--action)}
.ov-side{align-content:start}
.box.ov-stats{padding:0;overflow:hidden}
.ov-stats .kpis{grid-template-columns:repeat(2,minmax(0,1fr));gap:1px;background:var(--edge)}
.ov-stats .kpi{background:var(--surface);border-radius:0;padding:12px 14px}
.ov-stats .k2{font-size:clamp(23px,2.4cqw,28px);line-height:1.2;margin:5px 0 3px}
.ov-stats .k1{display:flex;align-items:center;gap:6px;color:var(--ink);font-weight:550;font-size:12px;line-height:1.3}
.ov-stats .k1 .pa{width:24px;height:24px;border-radius:8px}
.ov-card{position:relative;min-width:0}
.ov-card:has(.ov-go) .hd{padding-inline-end:26px}
.ov-go{position:absolute;inset:0;display:flex;align-items:start;justify-content:flex-end;color:var(--muted);background:none;border:0;border-radius:17px;padding:18px 14px;cursor:pointer;width:100%;height:100%}
.ov-card:has(.ov-go:hover)>.box{border-color:color-mix(in srgb,var(--action) 45%,var(--edge))}
.ov-card details{position:relative;z-index:1}
.ov-card .hd{margin-bottom:8px}
.ov-card .ui-load{min-width:0}
.ov-card .ui-reading{font-size:14px}
.ov-card .ui-reading .hint{margin-top:2px}
.ov-budget .mrow3{grid-template-columns:10px minmax(0,1fr) auto auto;gap:7px;padding:3px 0}
.ov-budget .mrow3 .hint:empty{display:none}
.ov-budget .mrow3 b{font-weight:650}
.ov-budget .alltop{margin-bottom:5px}
.ov-budget .alltop>b{font-size:27px}
.ov-budget .alltop .right b{font-size:14px}
.ov-budget .allbar{height:14px}
.ov-budget .allbar>span+span{border-left:2px solid var(--surface);box-sizing:border-box}
.ov-budget .allbar .ahead{background:repeating-linear-gradient(130deg,var(--soft) 0 5px,var(--edge) 5px 8px)}
.ov-layout .ui-chart{min-width:0;container:ov-chart / inline-size}
.ov-layout .ui-chart:not(:has(.ui-chart-mode))>.box{padding-bottom:14px}
.ov-hours .hd{margin-bottom:6px}
.ov-hours .legend{margin:0 0 4px}
.ov-hours .legend .hint{margin-inline-start:auto}
.ov-hours .sw{border-radius:50%;width:9px;height:9px}
.ov-hours .ui-detail:not(:empty){border-radius:10px;padding:9px;background:var(--soft);font-weight:550;text-align:center;color:var(--ink)}
.ov-hours .sbar:focus-visible>rect:first-of-type{stroke:var(--action);stroke-width:1}
.ov-layout .ui-chart-mode{min-height:34px;bottom:8px}
@container ov-chart (width >= 500px){
  .ov-hours .ui-hours{max-height:260px}
  .ov-hours .svgt{font-size:8px}
}
@container hub (width >= 900px){
  .ov-layout:not(.ov-detailed) :is(.ov-top,.ov-bottom:has(>:nth-child(2))){grid-template-columns:var(--ov-columns)}
  .ov-layout:not(.ov-detailed) .ov-top .ui-diagram{display:flex;flex-direction:column;align-self:stretch}
  .ov-layout .ui-flow{margin-block:auto;flex:1 0 auto;max-height:335px}
  .ov-detailed .ov-stats .kpis{grid-template-columns:repeat(3,minmax(0,1fr))}
}
@container hub (width < 900px){
  .ov-top,.ov-side,.ov-bottom{display:contents}
  .ov-layout{gap:10px}
  .ov-budget{order:1}.ov-consumption{order:2}
  .ov-layout .ui-flow{height:clamp(225px,42cqw,285px)}
  .ov-layout .ui-chart .ov-hours .ui-hours{max-height:258px}
}
@container flow (width < 490px){
  .ov-layout .ui-pv .t3{display:none}
  .ov-layout .ui-storage,.ov-layout .ui-grid{min-width:28%;max-width:30%}
  .ov-layout .ui-node .t3{font-size:11px}
}
@container hub (width < 550px){
  .ov-stats .kpi{padding:11px 9px}
  .ov-stats .k1{font-size:11.5px;gap:5px}
  .ov-stats .k1 .pa{width:21px;height:21px}
  .ov-card .ui-load{font-size:13px;gap:8px}
  .ov-go{padding:15px 11px}
  .ov-layout .ui-chart .hd{gap:6px}
  .ov-layout .ui-chart-mode{font-size:11.5px}
  .ov-hours .svgt{font-size:11px}
}
@container hub (width < 375px){
  .ov-stats .k1{font-size:10px;gap:3px}.ov-stats .k3{font-size:11px}
  .ov-stats .k2{font-size:20px}
  .ov-layout .ui-chart h3{font-size:14px}
  .ov-card .ui-reading{font-size:13px}
}
/* Settings: keep the module order from the draft, including when the two groups swap. */
[data-view=settings]{overflow-wrap:anywhere;--st-blue:#2d81e7}
:host(.contrast-dark) [data-view=settings],.scroll:has(.banner.dark) [data-view=settings]{--st-blue:#59a6ff}
.modgrid{align-items:stretch;grid-template-columns:minmax(0,1fr)}
.st-column,.st-page,.st-readonly{display:flex;flex-direction:column;gap:12px;min-width:0}
.st-column>.modgroup{display:flex;flex-direction:column;flex:1}
.modhead{gap:8px;margin-bottom:6px}
.modhead i{width:34px;height:34px}
.modhead .grip{width:32px;height:32px;background:var(--soft);color:var(--action)}
.modhead .grip+.grip{margin-inline-start:-4px}
.modgrid .mod{flex:1 0 auto;padding-block:13px;gap:9px}
.modgrid .mod .a1,.st-page .check .a1{font-size:14px}
.modgrid .mod .t3,.st-page .check .t3{font-size:12px;margin-top:3px;line-height:1.35}
.modgrid .grip:not(.none):hover:not(:disabled){background:var(--soft);color:var(--action)}
.mod.off .tt,.st-alerts .check.off .tt{opacity:1;color:var(--muted)}
.st-summary .hd{margin-bottom:9px}
.st-count{font-size:12px;color:var(--muted);font-weight:550}
.st-summary .hint{font-size:13px;line-height:1.5}
.st-more button[data-modules=auto]{display:flex;justify-content:space-between;width:100%;border:0;background:none;border-radius:0;padding:0;color:var(--action)}
.st-more button+[role=status]{margin-top:8px}
.box.modbar{position:sticky;bottom:8px;z-index:2;border-color:var(--st-blue);box-shadow:0 3px 18px #122e4b21}
[data-view=settings] .switch{width:42px;height:24px;border-radius:16px;background:color-mix(in srgb,var(--muted) 40%,var(--surface))}
[data-view=settings] .switch:before{content:'';position:absolute;inset:-9px 0}
[data-view=settings] .switch:after{width:20px;height:20px}
[data-view=settings] .switch[aria-checked=true]{background:var(--st-blue)}
[data-view=settings] .switch[aria-checked=true]:after{inset-inline-start:20px}
[data-view=settings] .switch:focus-visible{outline-offset:3px}
[data-view=settings] .refresh-inline{color:var(--action)}
[data-view=settings] .copy{color:var(--action);justify-content:center;min-height:36px}
[data-view=settings] .copy:not(:disabled):hover,[data-view=settings] .copy[data-sub]:hover{border-color:var(--action);background:var(--soft)}
[data-view=settings] :is(.copy.on,.hsgrid .copy,[data-action^=save-]){background:var(--action);color:var(--surface);font-weight:600}
[data-view=settings] :is(.copy.on,.hsgrid .copy,[data-action^=save-]):not(:disabled):hover{background:color-mix(in srgb,var(--action) 85%,var(--ink))}
.st-page .box,.st-page .qname,.st-page .qbar,.st-page .qaxis,.st-page .qval{min-width:0}
.st-page .check,.st-page .qrow,.st-page .sugg{padding-block:11px}
.st-page .check:last-child{padding-bottom:3px}
.st-page .roles{color:var(--ink)}
.st-page .roles td{font-size:13px;padding:9px 4px;white-space:normal}
.st-page .roles td:last-child{text-align:end;font-weight:550}
.st-page .roles td:first-child,.st-page .roles code{color:var(--muted);font-weight:400}
.st-page code{font-size:12px}
.st-readonly{border:none;margin:0;padding:0}
.st-page .entin{border-radius:9px;background:var(--soft);min-height:36px;font-size:13px;box-sizing:border-box}
.st-page .entin:focus{outline-color:var(--action)}
.st-page .entin:disabled{opacity:1;color:var(--muted);cursor:default;border-style:dashed}
.st-page .entin::placeholder{color:var(--muted);opacity:.85}
.st-roles+.st-roles{border-top:1px solid var(--edge)}
.st-roles[data-ui-open] summary{display:flex;align-items:center;gap:10px;list-style:none;padding:12px 0;color:var(--ink);font-size:14px;font-weight:600;cursor:pointer}
.st-roles summary::-webkit-details-marker{display:none}
.st-roles summary .hint{margin-inline-start:auto;font-weight:400}
.st-roles summary .ic{color:var(--action)}
.st-roles[open] summary .ic{transform:rotate(90deg)}
.st-roles .entrow{grid-template-columns:minmax(135px,22%) minmax(0,1fr) 100px;padding:6px 0 10px;align-items:start}
.st-roles small{display:block;font-size:11px;font-weight:500;margin-top:2px}
.st-ok{color:var(--positive)}.st-watch{color:color-mix(in srgb,var(--sun) 65%,var(--ink))}
.st-sources .uhint{font-size:11px;margin-top:2px}
.st-sources .rolehead,.st-sources .subhead{background:var(--soft);padding:8px 10px;border-radius:9px;color:var(--action);font-weight:600}
.st-sources .qval b{display:inline-block;padding:3px 8px;border-radius:10px;margin-bottom:2px;white-space:nowrap}
.st-sources .qbar{height:17px}
.st-sources .urow{border:1px solid var(--edge);border-radius:12px;margin-top:8px;padding:10px}
.st-sources .ugrid{grid-template-columns:repeat(3,minmax(0,1fr))}
.st-sources .detunit{background:var(--soft);border:0;padding-inline-start:10px;max-width:100%;box-sizing:border-box}
.st-sources .detunit .copy{padding:6px;min-height:30px}
.st-installation .ringrow .box{border:0;box-shadow:none;padding:0}
.st-installation .ringrow .tile{align-items:center}
.st-installation .ringrow circle+circle{stroke:var(--positive)}
.st-installation .schema{background:linear-gradient(180deg,var(--soft),var(--surface));border-radius:14px}
.st-installation .schema .node:focus-visible rect{stroke:var(--action);stroke-width:2.5}
.st-installation .nodedetail{border-left:3px solid var(--st-blue)}
.st-tariffs .hsgrid{grid-template-columns:repeat(auto-fit,minmax(min(100%,290px),1fr));align-items:stretch}
.st-tariffs .hsgrid>.box{display:flex;flex-direction:column}
.st-tariffs .hsrow{min-height:48px}
.st-tariffs .hsin em{font-size:12px;width:32px;white-space:nowrap}
.st-tariffs .hsgrid .entbar{margin-top:auto;padding-top:10px}
.st-alerts .check{display:grid;grid-template-columns:auto minmax(0,1fr) auto auto}
.st-alerts .check .switch{grid-column:4;grid-row:1}
.st-alerts .check .status{grid-column:3}
.st-yaml pre{padding:16px;background:#102139;color:#deedff;line-height:1.65;tab-size:2;border-radius:12px;overflow-wrap:normal}
.st-yaml pre:focus-visible{outline:2px solid var(--action);outline-offset:2px}
.st-yaml pre code{color:inherit;font-size:13px}
@container hub (width >= 760px){
  .modgrid:has(.st-column:nth-child(2)>.modgroup),.st-tariffs,.st-installation{display:grid;grid-template-columns:repeat(2,minmax(0,1fr))}
  .st-tariffs .hsgrid:has(>:nth-child(4)){grid-template-columns:repeat(2,minmax(0,1fr))}
  .st-tariffs>.hsgrid,.st-tariffs>.hint,.st-installation>.ringrow,.st-installation>.box:has(.schema){grid-column:1/-1}
  .st-installation>.ringrow{grid-template-columns:160px minmax(0,1fr);gap:22px}
  .st-installation>.ringrow .box{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));column-gap:18px}
  .st-installation>.ringrow .check:nth-child(2){border:0}
}
@container hub (width < 760px){
  .st-column,.modgrid,.st-page,.st-readonly{gap:10px}
  .modgrid .mod{padding-block:10px;gap:6px}
  .modgrid .mod .a1,.st-page .check .a1,.st-roles[data-ui-open] summary{font-size:13px}
  .modgrid .mod .t3,.st-page .check .t3{font-size:11.5px}
  .st-summary .hint{font-size:12px}
  .st-roles .entrow{grid-template-columns:minmax(0,1fr) auto;gap:5px}
  .st-roles .ein{grid-row:2;grid-column:1/-1}
  .st-sources .ugrid .ufield:has([type=text]){grid-column:1/-1}
  .st-installation>.ringrow{grid-template-columns:minmax(0,1fr)}
  .st-installation .ringrow .tile{flex-direction:row;gap:14px;padding:6px}
  .st-installation .ringrow .tile svg{width:64px;height:64px}
  .st-page .roles td{font-size:12px}
}
@container hub (width < 520px){
  .box.modgroup{padding:12px}
  .modhead{gap:6px}.modhead i{width:30px;height:30px}
  .modhead .grip{width:30px;height:30px}
  .modgrid .mod .grip{width:30px}
  .st-alerts .check{grid-template-columns:auto minmax(0,1fr) auto;gap:5px 8px}
  .st-alerts .check .switch{grid-column:3}
  .st-alerts .check .status{grid-column:2;grid-row:2;justify-self:start}
  .st-page :is(.sugg,.ringrow .check){display:grid;grid-template-columns:auto minmax(0,1fr);gap:6px}
  .st-page :is(.sugg,.ringrow .check) .copy{grid-column:2;justify-self:start}
  .st-yaml pre{padding:12px}.st-yaml pre code{font-size:12px}
}
@media(max-width:600px){
  .st-sources .pgrid.ehead{display:grid;align-items:end}
  .st-sources .pgrid.ehead>span:first-child{display:none}
  .st-sources .pgrid{gap:5px}
}
/* Meters: the dial, its history and the supplier controls stay together. */
.mc-grid,.mc-cards{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}
.mc-grid{grid-template-columns:minmax(0,1.35fr) minmax(0,1fr);align-items:center;gap:22px}
.mc-grid .hd{margin-bottom:8px}.mc-grid .kpis{grid-template-columns:repeat(4,minmax(0,1fr));gap:0}
.mc-grid .kpi{padding:0 10px;background:none;border-radius:0;border-left:1px solid var(--edge)}
.mc-grid .kpi:first-child{padding-left:0;border:none}.mc-grid .kpi:last-child{padding-right:0}
.mc-grid .k2{font-size:17px;margin:2px 0}.mc-grid .k3{font-size:11px}
.mc-gauge{display:flex;align-items:center;gap:12px;font-size:12px;color:var(--muted);margin-top:8px}
.mc-gauge .meter{flex:1;background:var(--edge)}.mc-gauge .meter,.mc-gauge .meter div{height:6px}
.mc-rate{padding:15px 18px 12px;background:var(--soft);border-radius:13px;font-size:13px;font-weight:600;text-align:center}
.mc-bands,.mc-clock{display:flex;position:relative;justify-content:space-between}
.mc-bands{margin-top:5px}.mc-bands button{cursor:pointer;min-width:0;height:35px;background:none;border:0;padding:0 1px}
.mc-bands button:before{display:block;content:'';background:var(--sun);height:12px;border-radius:4px;opacity:.7}
.mc-bands button.low:before{background:#19ae9b}.mc-bands button:is(:hover,[aria-pressed=true]):before{opacity:1}
.mc-bands:after{content:'';position:absolute;left:var(--at);top:6px;bottom:6px;width:3px;background:var(--ink);box-shadow:0 0 0 2px var(--surface);border-radius:4px;pointer-events:none}
.mc-clock{font-size:11px;color:var(--muted);font-weight:500}
.mc-cards{align-items:start}.mc-cards .instrument{min-width:0;container:instrument / inline-size}
.mc-cards .instrument:only-child{grid-column:1/-1;width:min(100%,760px);box-sizing:border-box;justify-self:center}
.mc-cards .hd{min-height:34px;margin-bottom:10px}.mc-cards .pa,.mc-grid .pa{border-radius:11px}
.mc-cards .index{position:relative;overflow:hidden;font-size:clamp(23px,7cqw,31px);padding:11px 6px;font-weight:600;letter-spacing:.11em;line-height:1.28}
.mc-cards .mc-water .index{background:linear-gradient(112deg,#183d66,#0c2442)}
.mc-cards .mc-gas .index{background:linear-gradient(112deg,#453568,#211e39)}
.mc-cards .index:before{content:'';position:absolute;inset:0;background:linear-gradient(116deg,#ffffff0a 26%,transparent 26%,transparent 82%,#ffffff07 82%);pointer-events:none}
.mc-cards .index small{font-weight:500;letter-spacing:.04em;color:#d4e5f6}
.mc-cards .mvals{grid-template-columns:repeat(auto-fit,minmax(28%,1fr))}
.mc-cards .mvals>div{display:flex;flex-direction:column;justify-content:space-between;gap:3px}
.mc-cards .mvals b{font-size:clamp(14px,4.4cqw,19px);letter-spacing:-.3px}
.mc-history{margin-top:14px;padding-top:12px;border-top:1px solid var(--edge)}
.mc-history .stools{justify-content:space-between;align-items:center;margin:0 0 6px;gap:5px}
.mc-history .stools .seg:last-child:not(:only-child) button{width:clamp(39px,12cqw,48px);padding-inline:3px}
.mc-history .snav{display:flex;align-items:center;justify-content:center;min-height:34px;gap:5px;position:relative;padding-inline:36px;flex-wrap:nowrap}
.mc-history .snav b{font-size:13px;font-weight:600;text-align:center;min-width:0;flex:0 1 158px;padding:0}
.mc-history .snav button{font-size:21px;padding:0;width:34px;flex-shrink:0}
.mc-history .snav button:is([data-stat-step="0"],[data-mc-step="0"]){position:absolute;right:0;font-size:17px}
.mc-rolling{position:absolute;left:0;display:grid;place-items:center;width:34px;height:34px;background:var(--soft);border-radius:10px;color:var(--muted)}
.mc-rolling select{position:absolute;inset:0;width:100%;height:100%;opacity:0;cursor:pointer}
.mc-rolling:focus-within{outline:2px solid var(--action)}.mc-rolling.on{color:var(--ink);background:color-mix(in srgb,var(--sun) 20%,var(--surface))}
.mc-electricity .seg button.on{color:color-mix(in srgb,var(--sun) 46%,var(--ink));background:color-mix(in srgb,var(--sun) 16%,var(--surface))}
.mc-total{display:flex;align-items:baseline;gap:3px 10px;flex-wrap:wrap;font-size:13px;color:var(--muted);margin:4px 0 0}
.mc-total strong{font-size:23px;letter-spacing:-.6px;color:var(--ink)}.mc-change{margin-left:auto;font-size:12px}
.mc-value{font-size:11px;font-weight:650;paint-order:stroke;stroke:var(--surface);stroke-width:3px;stroke-linejoin:round}
.mc-history .curve .svgt{font-size:10px}.mc-history .legend{margin:6px 0 8px;gap:4px 12px}
.mc-history .chip{font-size:12px}.mc-history .sbar:focus-visible{outline-offset:-1px}
/* Opening the details of a meter made the browser follow the next card and throw the page a screen down. */
.mc-cards{overflow-anchor:none}
.mc-audit{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:5px 3px;padding:10px 12px;background:var(--soft);border-radius:11px;font-size:13px;text-align:right}
.mc-audit>:nth-child(4n+1){text-align:left}.mc-audit>:nth-child(5){text-transform:capitalize}.mc-audit>:nth-child(-n+4){font-size:12px;color:var(--muted)}
.mc-electricity>.box{box-shadow:none;background:var(--soft);border:none;margin-top:12px;padding:12px;border-radius:12px}
.mc-electricity>.box .hd{min-height:0;margin-bottom:6px}.mc-electricity>.box h3{font-size:14px}
.mc-cards details{border-top:1px solid var(--edge);margin-top:10px}
.mc-cards details summary{padding-bottom:0;font-weight:600}.mc-cards details[open] summary{padding-bottom:10px}
.mc-cards details .meters{grid-template-columns:1fr;margin-top:12px;gap:8px}
.mc-cards details .box{box-shadow:none;padding:12px;border-radius:12px}.mc-cards details h3{font-size:14px}
@container hub (width < 1040px){
  .mc-grid{grid-template-columns:1fr;gap:6px}.mc-rate{padding:9px 14px}
}
@container hub (width < 800px){
  .mc-cards{grid-template-columns:1fr}.mc-grid .kpi{padding-inline:7px}
  .mc-cards .mc-water{order:-1}
}
@container hub (width < 535px){
  .mc-grid .kpis{grid-template-columns:repeat(3,minmax(0,1fr))}
  .mc-grid .kpi:nth-child(3){display:none}.mc-grid .kpi:nth-child(4){grid-column:3}
  .mc-grid .k2{font-size:15px}.mc-grid .k3,.mc-grid .k1{font-size:11px}.mc-grid .k1{min-height:2.7em}
  .mc-rate{font-size:12px;padding:8px}.mc-grid .hd{margin-bottom:7px}
}
@container instrument (width < 450px){
  .mc-history .seg button{padding:5px 8px;font-size:12px}
  .mc-change{font-size:11px}.mc-total{gap:2px 6px}.mc-total strong{font-size:21px}
  .mc-cards .mvals .k1{font-size:11px}.mc-audit{font-size:12px;padding:9px}
}
@container instrument (width < 340px){
  .mc-history .seg button{padding:5px 6px}.mc-cards .mvals>div{padding-inline:5px}
  .mc-history .seg{gap:2px}.mc-history .snav b{padding:0}.mc-cards .hd{gap:4px}
  .mc-cards h3{font-size:15px}.mc-audit>:nth-child(-n+4){font-size:11px}
}
/* Budget: period costs and supplier documents are independent. */
.bd-overview,.bd-layout{display:grid;grid-template-columns:minmax(0,1fr);gap:12px}
.bd-layout>.ui-side{min-width:0}
@container hub (width >= 790px){
  .bd-layout{grid-template-columns:repeat(2,minmax(0,1fr))}
  .bd-layout:not(:has(.bd-schedule))>.ui-side:has(> :nth-child(2)){align-content:stretch}
}
[data-view=budget] .box{min-width:0;container:budget / inline-size;overflow-wrap:anywhere}
.box.bd-hero{background:radial-gradient(ellipse at 68% 39%,color-mix(in srgb,var(--sun) 11%,transparent),transparent 57%),var(--surface)}
.bd-hero .ui-feature{margin:0 0 16px}
.bd-hero .ui-feature strong,.bd-amount strong,.bd-plan>strong,.bd-bill>strong{display:block;font-size:clamp(26px,7cqw,34px);line-height:1.15;letter-spacing:-.9px;margin:6px 0}
.bd-hero .ui-feature .ui-art{width:39%;max-width:210px}
.bd-hero .ui-feature h3{display:flex;align-items:center;gap:8px}
.bd-hero .ui-feature h3:before{content:'';flex:none;width:9px;height:9px;background:var(--sun);border-radius:50%;box-shadow:0 0 0 4px color-mix(in srgb,var(--sun) 15%,transparent);margin-left:4px}
.bd-hero .allbar{margin-bottom:4px;background:var(--edge)}
.bd-hero .allbar>span+span{border-left:2px solid var(--surface);box-sizing:border-box}
.bd-hero .allbar .ahead{background:repeating-linear-gradient(130deg,var(--soft) 0 5px,var(--edge) 5px 8px)}
.bd-energy{display:grid;grid-template-columns:auto minmax(0,1fr) auto;align-items:center;gap:6px 11px;padding:13px 0}
.bd-energy:last-child{padding-bottom:0}.bd-energy+.bd-energy{border-top:1px solid var(--edge)}
.bd-energy .hint{margin-top:3px}.bd-energy strong{font-size:17px;letter-spacing:-.3px}
.bd-limit{grid-column:2/-1}.bd-limit .meter.thin{height:5px}
.bd-status{display:inline-flex;align-items:center;gap:6px;border-radius:16px;padding:5px 9px;color:var(--positive);background:color-mix(in srgb,currentColor 10%,var(--surface));font-size:12px;font-weight:600}
.bd-status:before{content:'';border-radius:50%;width:7px;height:7px;flex:none;background:currentColor}
.bd-status.over{color:color-mix(in srgb,#df3949 75%,var(--ink))}
.bd-hero .bd-status,.bd-electric .bd-status{margin-top:8px}
.bd-plan>strong,.bd-bill>strong{font-size:clamp(25px,6cqw,30px)}
.bd-steps{display:flex;gap:4px;margin:16px 0 8px}
.bd-steps i{flex:1;background:var(--edge);height:8px;border-radius:5px}
.bd-steps .paid{background:var(--positive)}.bd-steps .unconfirmed{background:var(--sun)}
.bd-count{display:flex;justify-content:space-between;gap:6px;flex-wrap:wrap;font-size:12px;color:var(--muted)}
.bd-count b{color:var(--ink);font-size:13px;white-space:nowrap}
.bd-toggle{display:flex;align-items:center;justify-content:space-between;gap:6px;width:100%;margin-top:12px;padding:12px 0 2px;background:transparent;border:0;border-top:1px solid var(--edge);color:var(--action);font:inherit;font-weight:600;font-size:13px;cursor:pointer}
.bd-toggle[aria-expanded=true] svg{transform:rotate(90deg)}
.bd-schedule{margin-top:10px}.bd-schedule>.hint{margin-bottom:8px;color:var(--ink)}
.bd-plan .bd-schedule .mrow3{grid-template-columns:10px minmax(0,1fr) auto minmax(22%,auto);padding:8px 0;border-top:1px solid var(--edge)}
.bd-volumes{display:grid;grid-auto-flow:column;grid-auto-columns:1fr;margin:15px 0 12px;border-top:1px solid var(--edge);padding-top:13px}
.bd-volumes>div+div{border-left:1px solid var(--edge);padding-left:16px}
.bd-volumes b{display:block;font-size:17px;margin-top:3px}
.bd-bill .split{align-items:baseline;margin-top:7px;color:var(--muted)}
.bd-bill .split b{max-width:59%;text-align:right;color:var(--ink);font-weight:600}
.bd-years{display:flex;flex-direction:column;justify-content:space-between;gap:14px}
.bd-years .hd{margin:0}.bd-year>div:first-child{display:flex;gap:9px;align-items:baseline;margin-bottom:7px}
.bd-year b:last-child{margin-left:auto;white-space:nowrap}.bd-year .meter.thin{height:8px}
.bd-changes{display:grid;gap:5px;padding:10px;background:var(--soft);border-radius:12px}
.bd-change{display:flex;gap:5px;flex-wrap:wrap;font-size:12px;align-items:baseline}
.bd-change .split{flex:1;margin:0;font-size:12px}.bd-change .split span{color:var(--muted)}.bd-change .split span:before{content:'· '}
.bd-admin{margin-top:-4px}
.bd-electric>.box{display:flex;flex-direction:column;justify-content:center}
.bd-electric .hd{margin-bottom:8px}.bd-electric .hd .hint:first-letter{text-transform:uppercase}
.bd-amount{display:flex;align-items:baseline;gap:8px}
.bd-dial{position:relative;width:min(100%,210px);margin:auto}
.bd-dial svg{display:block;width:100%}.bd-dial .bd-amount{position:absolute;inset:auto 10% 2%;display:block;text-align:center}
.bd-dial .bd-amount strong{font-size:24px;margin:0 0 3px}.bd-share{text-align:center;margin-top:4px}
.bd-values{display:grid;grid-auto-flow:column;grid-auto-columns:minmax(0,1fr);margin-top:12px;border-radius:12px;background:var(--soft);padding:10px 0}
.bd-values .kpi{padding:0 10px;background:none;border-radius:0}.bd-values .kpi+.kpi{border-left:1px solid var(--edge)}
.bd-values .k2{font-size:18px}.bd-values .k3:empty{display:none}
.bd-electric details[data-ui-open] summary{padding-bottom:0}
.bd-key{display:flex;flex-wrap:wrap;gap:6px 14px}
.bd-key span{display:inline-flex;align-items:center;gap:5px}
.bd-key span:before{content:'';width:19px;border-top:2px dashed var(--sun)}.bd-key .bd-cap:before{border-color:#e24b4a}
.bd-plot{max-width:890px;margin:0 auto;width:100%}
.bd-plot .curve{cursor:crosshair;touch-action:pan-y;outline-offset:3px}
.bd-plot .curve:focus-visible{outline:2px solid var(--action);border-radius:8px}
.bd-plot [data-bd-x]:not(.selected){visibility:hidden}
.bd-plot output{display:block;margin-top:10px;border-radius:10px;padding:9px 12px;background:var(--soft);font-size:13px;font-weight:600;text-align:center}
.bd-plot output:first-letter{text-transform:uppercase}
/* Contracts, in Budget and in Finances */
.ct-bar{display:flex;flex-wrap:wrap;align-items:center;gap:10px 14px;font-size:13px}
.ct-total{display:flex;flex-wrap:wrap;gap:6px 16px;margin-left:auto}
.ct-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,290px),1fr));gap:12px;align-items:start}
.ct-card{display:grid;gap:11px;min-width:0}.ct-card .status,.ct-bar .status{font-size:12px;font-weight:600}
.ct-head{display:flex;flex-wrap:wrap;align-items:center;gap:8px 10px}.ct-head h3{flex:1;min-width:0}
.ct-figures{display:grid;grid-template-columns:repeat(auto-fit,minmax(84px,1fr));gap:8px 14px}
.ct-figures .kpi{padding:0;background:none;border:0;border-radius:0;box-shadow:none}
.ct-strip{position:relative;height:8px;border-radius:5px;background:var(--soft);margin:3px 0}
.ct-strip span{display:block;height:100%;border-radius:5px}
.ct-strip em{position:absolute;top:-4px;width:2px;height:16px;border-radius:2px;background:var(--ink)}
.ct-year{display:block;width:100%}
.ct-key::before{content:'';display:inline-block;width:18px;margin-right:7px;vertical-align:middle;border-top:1.5px dashed var(--ink)}
.ct-card .split{align-items:center;gap:10px}
.ct-uses{display:grid;gap:5px;border-top:1px solid var(--edge);padding-top:10px}
.ct-uses .barrow.hbar{grid-template-columns:minmax(0,38%) minmax(0,1fr) auto}
.ct-uses .hbar .meter,.ct-uses .hbar .meter div{height:7px}
[data-view=budget] .barrow.hbar{grid-template-columns:minmax(0,32%) minmax(0,1fr) auto}
[data-view=budget] .hbar .meter,[data-view=budget] .hbar .meter div{height:8px}
[data-view=budget] .simform .simrow{padding:10px;background:var(--soft);border-radius:11px}
[data-view=budget] .simrow input[type=range]{accent-color:var(--sun)}
[data-view=budget] .simrow span{flex-wrap:wrap;gap:6px}
[data-view=budget] .verdict{margin-bottom:9px}
[data-view=budget] .fn-all{margin-top:5px}
@container hub (width < 790px){
  .bd-overview,.bd-layout{gap:10px}.bd-electric.monthrow,[data-view=budget] .sim{grid-template-columns:minmax(0,1fr)}
}
@container budget (width < 365px){
  .bd-hero .ui-feature .ui-art{width:34%}.bd-hero .ui-feature h3{font-size:14px}
  .bd-energy{gap:6px 8px}.bd-bill .split{font-size:12px}
  .bd-volumes>div+div{padding-left:10px}.bd-count{font-size:11px}
  .bd-plan .bd-schedule .mrow3{grid-template-columns:8px minmax(0,1fr) auto minmax(18%,auto);font-size:12px;gap:5px}
  .bd-values .kpi{padding-inline:7px}.bd-plot output{font-size:12px;padding-inline:6px}
}
@media(prefers-reduced-motion:reduce){.ui-pulse{animation:none}.banner,.banner .bar{transition:none}}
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
