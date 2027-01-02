// ── Uses ──
// What the energy was used for. The journal is not in the snapshot everybody receives: the panel asks for it, and
// only administrators get it. The machines at work, on the Overview, come from the snapshot.
import { EH_AMBER, EH_BLUE, EH_OK, EH_TEAL, EH_VIOLET, ehEsc, ehIcon, ehPill, ehTint, EH_CONSUMER_STYLE, ehTicks } from "./colours-helpers.js";
import { ehStrip } from "./energies-view.js";
import { ehSurplusTiles } from "./now-view.js";
import { ehBindMachines, ehMachines, ehSpan, ehUsesNav } from "./machines-view.js";
import { EH_ICONS, ehChartPointer } from "./core.js";
import { EH_OTHER_SHADES, ehHour } from "./home-view.js";
import { ehSceneModel, ehHeaderState } from "./header.js";
import { ehAt, EH_TREE, ehBush, ehHouse, ehTabElement, EH_SCENE_DEFS } from "./scene-parts.js";
import { ehHouseholdElement } from "./scene-tabs.js";
import { ehMoneyElement } from "./scene-money.js";
import { rcOn } from "./in-place-redraw.js";

const EH_USES = {
  shower: [EH_BLUE, 'shower-head'], bath: [EH_BLUE, 'bathtub-outline'], garden: [EH_TEAL, 'sprinkler-variant'],
  toilet: [EH_BLUE, 'toilet'], tap: [EH_BLUE, 'faucet-variant'], other: [EH_BLUE, 'water-outline'], mixed: [EH_BLUE, 'water-outline'],
  meal: [EH_AMBER, 'silverware-fork-knife'], cooking: [EH_AMBER, 'stove'], washing: [EH_VIOLET, 'washing-machine'],
  dryer: [EH_VIOLET, 'tumble-dryer'], dishwasher: [EH_TEAL, 'dishwasher'], appliance: [EH_VIOLET, 'washing-machine'],
};
const ehUse = (kind) => EH_USES[kind] || EH_USES.other;
const EH_ANSWERS = ['shower', 'bath', 'garden', 'appliance', 'mixed', 'other'];
const EH_DAY = 86400;

const ehMinutes = (p, minutes) => (minutes < 90 ? `${Math.max(Math.round(minutes), 1)} min` : `${p._num(minutes / 60, 1)} h`);
const ehMidnight = (p) => p._dayAt(0);

/** The machines at work and the laundry waiting, on the Overview; nothing when there are none. */
export const ehAppliances = (p) => {
  const now = Date.parse(p._data.generated) / 1000;
  const tiles = (p._data.appliances || []).map((a) => {
    const [colour, icon] = ehUse(a.kind);
    const line = a.running
      ? a.minutes_left ? p._t('us.left', { v: ehMinutes(p, a.minutes_left), at: p._time(now + a.minutes_left * 60) }) : p._t('us.since', { v: ehMinutes(p, (now - a.started) / 60) })
      : p._t('us.laundry');
    // How far it is, once its usual length is known.
    const done = a.running && a.minutes_left ? (now - a.started) / (now - a.started + a.minutes_left * 60) : null;
    const strip = done != null ? ehStrip(done, colour) : '';
    const title = a.running && a.eur != null ? `${p._t('us.running')} · ${p._eur(a.eur)}` : p._t(a.running ? 'us.running' : 'us.finished');
    return p._tile(icon, colour, a.name, ehEsc(title), `${ehEsc(line)}${strip}`, a.running ? null : EH_AMBER);
  });
  tiles.push(...ehSurplusTiles(p));
  return tiles.length ? p._box(p._t('us.now'), '', `<div class="grid-auto">${tiles.join('')}</div>`) : '';
};

/** A machine takes water now and then over its cycle: it is not on the line of the water.
 * A line per day or per appliance: what ran, over the 24 hours from `start`. */
const ehLane = (label, colour, spans, start) => {
  const bars = spans.filter(([a, b]) => b > start && a < start + EH_DAY).map(([a, b]) => {
    const left = Math.max((a - start) / EH_DAY, 0);
    return `<i style="left:${(left * 100).toFixed(2)}%;width:${Math.max((Math.min((b - start) / EH_DAY, 1) - left) * 100, 0.6).toFixed(2)}%;background:${colour}"></i>`;
  });
  return `<div class="lane"><span>${ehEsc(label)}</span><div>${bars.join('')}</div></div>`;
};
const EH_LANE_HOURS = '<div class="lane hours"><span></span><div><b>0</b><b>6</b><b>12</b><b>18</b><b>24</b></div></div>';

const ehToday = (p, u) => {
  const start = ehMidnight(p);
  const end = p._dayAt(24);
  const events = u.events.filter(e=>e.end>start && e.start<end);
  const count = events.filter(e=>e.start>=start).length;
  const found = p._t('us.found', { n: count });
  const date = new Date(p._data.generated).toLocaleDateString(p._locale,{weekday:'long',day:'numeric',month:'long', timeZone:p._hass?.config?.time_zone});
  // Keep simultaneous appliances distinct. Clip overnight events to the local day.
  const lanes = new Map();
  for (const e of events) {
    const key = e.key || e.kind;
    if (!lanes.has(key)) lanes.set(key,[]);
    lanes.get(key).push(e);
  }
  const rows = [...lanes.values()].map(group=>{
    const name = ehUseName(p,group[0]);
    const bars = group.map(e=>{
      const from = e.start<=start ? 0 : p._minute(e.start);
      const to = e.end>=end ? 1440 : p._minute(e.end);
      const label = `${name} · ${p._time(e.start)} – ${p._time(e.end)}`;
      const width = Math.min(1440-from,Math.max(to-from,9));
      return `<button data-us-event="${e.id}" aria-label="${ehEsc(label)}" title="${ehEsc(label)}" style="left:${from/14.4}%;width:${width/14.4}%;background:${ehUse(e.kind)[0]}"></button>`;
    }).join('');
    return `<div class="lane"><span title="${ehEsc(name)}">${ehEsc(name)}</span><div>${bars}</div></div>`;
  }).join('');
  return `<section class="box us-hero">${ehFeature(p,'usages',p._t('periods.today'),found,date)}${rows?rows+EH_LANE_HOURS:''}</section>`;
};

const ehUseName = (p, e) => (e.name && e.kind !== 'meal' ? e.name : p._t(`us.kind.${e.kind}`));

const ehJournalRow = (p, e) => {
  const [colour, icon] = ehUse(e.kind);
  const metric = (label,value)=>`<div><span class="hint">${ehEsc(label)}</span><b>${ehEsc(value)}</b></div>`;
  const used = [metric(p._t('ui.duration'),ehSpan(p,(e.end-e.start)/60))];
  if (e.kwh!=null) used.push(metric(p._t('hv.meter.electricity'),`${p._num(e.kwh,2)} kWh`));
  if (e.litres!=null) used.push(metric(p._t('hv.meter.water'),`${p._num(e.litres,0)} L`));
  if (e.gas_kwh!=null) used.push(metric(p._t('hv.meter.gas'),`${p._num(e.gas_kwh,2)} kWh`));
  const why = [e.kind === 'meal' ? e.name : '', e.steam ? p._t('us.steam') : '', e.maybe ? p._t('us.unsure') : ''].filter(Boolean).join(' · ');
  const name = ehUseName(p,e);
  const when = `${p._time(e.start)} – ${p._time(e.end)}`;
  return `<article class="us-record" tabindex="-1" data-us-row="${e.id}">
    <div class="us-head"><span class="pa" style="${ehTint(colour)}">${ehIcon(icon,19)}</span>
    <div><b>${ehEsc(name)}</b><div class="hint">${ehEsc(when)}</div></div>
    <strong>${e.eur!=null?ehEsc(p._eur(e.eur)):''}</strong>
    <button class="copy bare" data-use-delete="${e.id}" aria-label="${ehEsc(`${p._t('us.delete')} · ${name} · ${when}`)}" title="${ehEsc(p._t('us.delete'))}">${ehIcon('trash-can-outline',16)}</button></div>
    <div class="us-metrics">${used.join('')}</div>${why?`<div class="hint">${ehEsc(why)}</div>`:''}</article>`;
};

const ehJournal = (p, u) => {
  const days = new Map();
  for (const e of u.events) {
    const day = new Date(e.start * 1000).toLocaleDateString(p._locale, { weekday: 'long', day: 'numeric', month: 'long', timeZone:p._hass?.config?.time_zone });
    if (!days.has(day)) days.set(day, []);
    days.get(day).push(ehJournalRow(p, e));
  }
  const list = [...days].map(([day, rows]) => `<div class="us-date">${ehEsc(day)}</div>${rows.join('')}`).join('') || `<div class="hint">${ehEsc(p._t('us.empty'))}</div>`;
  const older = u.older ? `<button class="copy" data-use-older="${u.since}">${ehEsc(p._t('us.older'))}</button>` : '';
  return p._box(p._t('us.journal'), p._t('us.admins'), `${list}${older}`);
};

const ehPending = (p, e) => {
  const day = new Date(e.start * 1000).toLocaleDateString(p._locale, { weekday: 'long' });
  const [first, second] = e.maybe.map((k) => p._t(`us.kind.${k}`));
  const answers = [...e.maybe, ...EH_ANSWERS.filter((k) => !e.maybe.includes(k))];
  const buttons = answers.map((k) => `<button class="copy" data-use-id="${e.id}" data-use-kind="${k}">${ehEsc(p._t(`us.kind.${k}`))}</button>`).join('');
  return `<section class="box ask"><div class="hint">${ehEsc(p._t('us.confirm', { d: day, t: p._time(e.start) }))}</div><h3>${ehEsc(p._t('us.which', { a: first, b: second }))}</h3><div class="t3">${ehEsc(p._t('us.drawn', { l: p._num(e.litres, 0), v: ehMinutes(p, (e.end - e.start) / 60) }))}</div><div class="answers">${buttons}</div></section>`;
};

const ehMonthUses = (p, u) => {
  if (!u.month.length) return '';
  const rows = u.month.map((m) => `<div class="event use"><span class="pa sm" style="${ehTint(ehUse(m.kind)[0])}">${ehIcon(ehUse(m.kind)[1], 15)}</span><div class="tt"><div class="a1">${ehEsc(p._t(`us.kind.${m.kind}`))}</div><div class="t3">${ehEsc(p._t('us.times', { n: m.times }))}</div></div><b>${ehEsc(p._eur(m.eur))}</b></div>`);
  return p._box(p._t('us.cost'), p._t('us.on_average'), rows.join(''));
};

// ---------- appliances recognised on the main meter
const ehLoadTitle = (p, x) => x.name || p._t('us.unknown', { w: p._kw(x.kw), v: ehMinutes(p, x.minutes) });

/** The electricity of today by how it is known: plugs, appliances recognised, standby, and what is left. */
const ehExplained = (p, u) => {
  const rows = (p._data.home ?? p._data.household)?.ranking?.today;
  if (!rows?.length || !u.loads.length) return '';
  const total = rows.reduce((a, r) => a + (r.kwh || 0), 0);
  const of = (key) => rows.find((r) => r.key === key)?.kwh || 0;
  const rest = of('rest');
  // An estimate never explains more than what no plug measured.
  const seen = Math.min(u.loads.reduce((a, x) => a + x.kwh_today, 0), rest);
  if (total < 0.1) return '';
  const parts = [['plugs', total - rest - of('standby'), EH_TEAL], ['seen', seen, EH_AMBER], ['standby', of('standby'), '#6F7F8F'], ['unknown', rest - seen, 'color-mix(in srgb, var(--primary-text-color) 20%, transparent)']].filter(([, v]) => v >= 0.01);
  const bar = parts.map(([, v, c]) => `<span style="width:${((v / total) * 100).toFixed(1)}%;background:${c}"></span>`).join('');
  const chips = parts.map(([k, v, c]) => `<span class="chip"><span class="sw" style="background:${c}"></span>${ehEsc(p._t(`us.part.${k}`))} ${ehEsc(p._kwh(v))}</span>`).join('');
  return p._box(p._t('us.explained', { v: p._pct((total - (rest - seen)) / total) }), p._kwh(total), `<div class="allbar">${bar}</div><div class="legend">${chips}</div>`);
};

const ehLoads = (p, u) => {
  const start = ehMidnight(p);
  const named = u.loads.filter((x) => x.name).map((x) => `<div class="load">${ehLane(x.name, EH_AMBER, x.week, start)}<span class="hint">${ehEsc(p._kw(x.kw))}</span><b>${ehEsc(p._kwh(x.kwh_today))}</b></div>`);
  const quality = u.quality ? `<span class="status" style="${ehPill(u.quality === 'good' ? EH_OK : EH_AMBER)}">${ehEsc(p._t(`us.pace.${u.quality}`))}</span>` : '';
  const c = u.check;
  const checkText = c ? p._t('us.checked', { a: c.found, b: c.runs, v: p._pct(c.gap) }) : '';
  const checked = c ? `<div class="hint">${ehEsc(checkText)}</div>` : '';
  const body = named.length ? `${named.join('')}<div class="load">${EH_LANE_HOURS}<span></span><b></b></div>` : `<div class="hint">${ehEsc(p._t('us.learning'))}</div>`;
  return `<section class="box us-detection"><div class="hd"><h3>${ehEsc(p._t('us.no_plug'))}</h3>${quality}</div>${body}
    <details data-ui-open="us-detection"${p._uiOpen?.has('us-detection')?' open':''}><summary>${ehEsc(p._t('us.estimates'))}</summary>
    <div class="hint">${ehEsc(p._t('us.limits'))}</div>${checked}</details></section>`;
};

const ehToName = (p, x) => {
  const start = ehMidnight(p);
  const lanes = Array.from({ length: 7 }, (_, i) => {
    const day = new Date(start * 1000);
    day.setDate(day.getDate() - 6 + i);
    return ehLane(day.toLocaleDateString(p._locale, { weekday: 'short' }), EH_AMBER, x.week, day.getTime() / 1000);
  }).join('');
  const hint = x.entity_name ? `<div class="t3">${ehEsc(p._t('us.follows', { n: x.entity_name }))}</div>` : '';
  const same = x.entity_name ? `<button class="copy on" data-load="${x.id}" data-load-name="${ehEsc(x.entity_name)}" data-load-entity="${ehEsc(x.entity)}">${ehEsc(p._t('us.it_is', { n: x.entity_name }))}</button>` : '';
  return `<section class="box ask"><div class="hint">${ehEsc(p._t('us.to_name', { n: x.times, d: x.days }))}</div><h3>${ehEsc(ehLoadTitle(p, x))}</h3>${lanes}${EH_LANE_HOURS}${hint}<div class="answers">${same}<input class="entin" maxlength="60" data-load-input="${x.id}" placeholder="${ehEsc(p._t('us.name'))}" aria-label="${ehEsc(p._t('us.name'))}"><button class="copy" data-load="${x.id}">${ehEsc(p._t('entities_save'))}</button><button class="copy" data-load="${x.id}" data-load-ignore>${ehEsc(p._t('us.ignore'))}</button></div></section>`;
};

const ehSwitchBox = (p, u) => {
  const count = u.events.length || u.older || u.loads.length;
  const clear = count ? `<button class="copy danger" data-use-clear>${ehEsc(p._t(p._clearing ? 'us.clear_sure' : 'us.clear'))}</button>` : '';
  return `<section class="box us-private"><div class="hd"><h3>${ehEsc(p._t('us.title'))}</h3><span class="us-local">${ehEsc(p._t('us.admins'))}</span></div>
    <div class="hint">${ehEsc(p._t('us.privacy'))}</div>
    <details data-ui-open="us-manage"${!u.enabled||p._clearing||p._uiOpen?.has('us-manage')?' open':''}><summary>${ehEsc(p._t('tabs.settings'))}</summary>
    ${u.humidity?'':`<div class="hint">${ehEsc(p._t('us.no_humidity'))}</div>`}
    <div class="answers"><button class="copy ${u.enabled ? '' : 'on'}" data-use-switch="${u.enabled ? '' : 'on'}">${ehEsc(p._t(u.enabled ? 'us.turn_off' : 'us.turn_on'))}</button>${clear}</div></details></section>`;
};

export const ehUsages = (p) => {
  const u = p._usages;
  if (p._usagesError) return p._box(p._t('us.title'), '', `<div class="hint">${ehEsc(p._usagesError)}</div>`);
  if (!u) return `<div class="empty">${ehEsc(p._t('loading'))}</div>`;
  if (!u.enabled && !u.events.length && !u.older) return ehSwitchBox(p, u);
  const asked = [...u.pending.map((e) => ehPending(p, e)), ...u.loads.filter((x) => !x.name).slice(0, 2).map((x) => ehToName(p, x))];
  const nav = ehUsesNav(p, u);
  if (nav && p._usesView === 'machines') return `${nav}${ehMachines(p, u)}`;
  return `${nav}<div class="us-layout"><div class="ui-side">${ehToday(p,u)}${asked.join('')}${ehJournal(p,u)}</div>
    <div class="ui-side">${ehMonthUses(p,u)}${ehExplained(p,u)}${ehLoads(p,u)}${ehSwitchBox(p,u)}</div></div>`;
};

/** Asks for the journal: `older` adds the week before the days shown. */
export const ehLoadUsages = async (p, before = null) => {
  if (!p._hass?.user?.is_admin) return;
  if (before && p._usagesLoadingOlder === before) return;
  const req = (p._usagesReq = (p._usagesReq || 0) + 1);
  if (before) p._usagesLoadingOlder = before;
  try {
    const got = await p._hass.callWS({ type: 'energy_hub/usages', days: before ? 7 : p._usagesDays || 2, ...(before ? { before } : {}) });
    if (p.isConnected === false || (!before && req !== p._usagesReq)) return;
    if (before && p._usages) {
      const seen = new Set(p._usages.events.map((e) => e.id));
      const olderEvents = got.events.filter((e) => !seen.has(e.id));
      p._usages = { ...p._usages, events: [...p._usages.events, ...olderEvents], older: got.older, since: got.since };
      p._usagesDays = Math.min(Math.ceil((Date.now() / 1000 - got.since) / EH_DAY), 366);
    } else p._usages = got;
    p._usagesError = null;
  } catch (err) {
    if (p.isConnected === false || req !== p._usagesReq) return;
    p._usagesError = err?.message || String(err);
  } finally {
    if (before && p._usagesLoadingOlder === before) p._usagesLoadingOlder = null;
  }
  if (p.isConnected !== false && p._tab === 'usages') p._softRender();
};

export const ehBindUsages = (p, root) => {
  const send = async (message) => {
    try {
      await p._hass.callWS(message);
      p._usagesError = null;
    } catch (err) {
      p._usagesError = err?.message || String(err);
      p._render();
      return;
    }
    await ehLoadUsages(p);
  };
  const edit = (what) => send({ type: 'energy_hub/edit_usages', ...what });
  const on = (selector, action) => {
    for (const el of root.querySelectorAll(selector)) rcOn(el, 'click', () => action(el));
  };
  ehBindMachines(p, root, edit);
  on('[data-us-event]',el=>{
    const row = root.querySelector(`[data-us-row="${Number(el.dataset.usEvent)}"]`);
    row?.focus({preventScroll:true});
    row?.scrollIntoView({block:'center',behavior:'instant'});
  });
  on('[data-use-kind]', (el) => edit({ correct: { id: Number(el.dataset.useId), kind: el.dataset.useKind } }));
  on('[data-use-delete]', (el) => edit({ delete: Number(el.dataset.useDelete) }));
  on('[data-use-older]', (el) => ehLoadUsages(p, Number(el.dataset.useOlder)));
  on('[data-use-switch]', (el) => send({ type: 'energy_hub/set_usages', enabled: el.dataset.useSwitch === 'on' }));
  on('[data-use-clear]', () => {
    // It cannot be undone: a second press confirms.
    if (p._clearing) edit({ clear: true });
    p._clearing = !p._clearing;
    p._render();
  });
  on('[data-load]', (el) => {
    const id = Number(el.dataset.load);
    if ('loadIgnore' in el.dataset) edit({ load: { id, ignored: true } });
    else if (el.dataset.loadName) edit({ load: { id, name: el.dataset.loadName, entity: el.dataset.loadEntity } });
    else {
      const name = root.querySelector(`[data-load-input="${id}"]`)?.value.trim();
      if (name) edit({ load: { id, name } });
    }
  });
};

// Presentation only: keep the original ids for settings, subscriptions and service calls.
export function ehDisplayName(p, name) {
  if (!/^sensor\.[a-z0-9_]+$/.test(name)) return name;
  const friendly = p._hass?.states?.[name]?.attributes?.friendly_name;
  if (friendly && friendly !== name) return friendly;
  const words = name.slice(7).replaceAll('_', ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

// Generic smart plugs can expose an appliance icon in HA. Only use it when the
// panel already has the matching glyph; never put entity-supplied markup in SVG.
export function ehConsumerBadge(p,c) {
  if (c.kind !== 'other' && EH_CONSUMER_STYLE[c.kind]) return EH_CONSUMER_STYLE[c.kind];
  const id = c.entity_id || c.entity || c.name;
  const icon = p._hass?.states?.[id]?.attributes?.icon?.replace?.(/^mdi:/,'');
  if (icon && Object.hasOwn(EH_ICONS,icon)) return [EH_OTHER_SHADES,icon];
  return [EH_OTHER_SHADES,'power-plug-outline'];
}

// Use the very same artwork as the banner. Prefix SVG ids so the small illustration
// still renders when the sticky header is collapsed (notably in Safari).
export function ehIllustration(p, tab) {
  const m = { ...ehSceneModel(p, ehHeaderState(p)), tab, still: true };
  const house = tab === 'overview';
  const art = house
    ? ehAt(EH_TREE, 24, 80, .075) + ehBush(19, .7) + ehAt(EH_TREE, 140, 80, .065) + ehAt(ehHouse(m.solar), 27, 82, .118) + ehBush(138, .8)
    : ehHouseholdElement(m) || ehMoneyElement(m) || ehTabElement(m);
  if (!art) return '';
  const svg = `<svg class="ui-art" viewBox="${house ? '0 0 160 92' : '-5 -76 202 84'}" aria-hidden="true"><defs>${EH_SCENE_DEFS}</defs>${art}</svg>`;
  return svg.replaceAll('ehs-', `ui-${tab}-`);
}

export function ehMeasure(value) {
  return ehEsc(value).replace(/\s+(kWh|kW|W|%|€|m³|L)$/, ' <small class="ui-unit">$1</small>');
}

export function ehFeature(p, tab, title, value, caption) {
  return `<div class="ui-feature"><div><h3>${ehEsc(title)}</h3><strong>${ehMeasure(value)}</strong><div class="hint">${ehEsc(caption)}</div></div>${ehIllustration(p, tab)}</div>`;
}

// A generic plug may be named after the appliance it measures. Keep this visual
// fallback local to the overview; never change the consumer kind used for billing.
function ehOverviewBadge(c) {
  const name = c.name || '';
  if (c.kind === 'heat_pump' || /\b(pompe à chaleur|pac|heat pump)\b/i.test(name)) return [EH_VIOLET, 'heat-pump-outline'];
  if (c.kind === 'water_heater' || /\b(ballon ecs|chauffe[- ]eau|water heater)\b/i.test(name)) return [EH_BLUE, 'water-boiler'];
  if (/lave[- ]vaisselle|dishwasher/i.test(name)) return [EH_TEAL, 'dishwasher'];
  if (/lave[- ]linge|washing machine/i.test(name)) return [EH_BLUE, 'washing-machine'];
  if (/s[eè]che[- ]linge|tumble dryer/i.test(name)) return ['#5985a6', 'tumble-dryer'];
  return [c.color, c.icon];
}

// Values and directions come from _flow(), including a direct PV-to-storage path.
export function ehCompactFlow(p, { L, fleet, pvHome, pvBattery, homeBattery, grid, battName, battState, full, socBar, cons, canOpen }) {
  const node = (key, icon, colour, title, value, caption, extra = '') =>
    `<div class="ui-node ${key}"><span class="pa" style="${ehTint(colour)}">${ehIcon(icon, 21)}</span><div><div class="t1">${ehEsc(title)}</div><strong>${ehMeasure(value)}</strong>${extra}<div class="t3">${ehEsc(caption)}</div></div></div>`;
  const wire = (path, kw, colour) => {
    const mag = Math.abs(kw);
    const active = mag >= .02;
    const paint = active ? colour : 'var(--divider-color)';
    const dur = mag >= 3 ? 0.8 : mag >= 1.5 ? 1.2 : mag >= 0.5 ? 1.7 : 2.3;
    return `<g><title>${ehEsc(p._kw(kw))}</title><path d="${path}" stroke="${paint}" opacity="${active ? .34 : .8}" stroke-width="4" vector-effect="non-scaling-stroke"/>
      ${active ? `<path class="ui-pulse" d="${path}" stroke="${paint}" stroke-width="4" vector-effect="non-scaling-stroke" style="animation-direction:${kw < 0 ? 'reverse' : 'normal'};animation-duration:${dur}s"/>` : ''}</g>`;
  };
  const gridState = grid < -.02 ? 'exporting' : grid > .02 ? 'importing' : 'idle';
  // Freeze positions after first appearance. A standby reading must not remove a row.
  const day = p._data.generated?.slice(0, 10);
  if (!p._loadOrder || p._loadDay !== day) {
    p._loadDay = day;
    p._loadOrder = new Set();
    p._showAllLoads = false;
  }
  const current = new Map(cons.map(c => [c.key, c]));
  const running = c => c.kw >= .02;
  for (const c of cons.filter(c => running(c) || c.kwh >= .05).sort((a,b) => (b.kwh || 0) - (a.kwh || 0))) p._loadOrder.add(c.key);
  const list = [...p._loadOrder].map(key => current.get(key)).filter(Boolean);
  const toggle = list.length > 8 ? `<button type="button" class="ui-mode" data-loads-toggle aria-expanded="${!!p._showAllLoads}">${ehEsc(p._showAllLoads ? p._t('ui.fewer_devices') : p._t('ui.all_devices', { n: list.length }))}</button>` : '';
  const active = list.slice(0, p._showAllLoads ? list.length : 8).map(main => {
    const [colour, icon] = ehOverviewBadge(main);
    const today = p._kwh(main.kwh);
    const tag = canOpen ? 'button' : 'div';
    const power = Number.isFinite(main.kw) ? `${main.power ? '' : '≈ '}${p._w(main.kw * 1000)}` : '—';
    return `<${tag} data-key="${ehEsc(main.key)}" class="ui-load ov-active${running(main) ? ' is-running' : ''}"${canOpen ? ' data-tab="consumption"' : ''}>
      <span class="pa" style="${ehTint(colour)}">${ehIcon(icon, 17)}</span><b title="${ehEsc(main.name)}">${ehEsc(main.name)}</b>
      <span class="ov-values"><strong>${ehMeasure(power)}</strong><span class="hint" title="${ehEsc(p._t('today'))}">${ehEsc(today)}</span></span></${tag}>`;
  }).join('');
  const produced = p._data.today?.pv_kwh;
  const batteryInk = L.battery_kw < -.05 ? EH_BLUE : EH_TEAL;
  const solarName = p._t('solar');
  const homeName = p._t('home');
  const gridName = p._t('grid');
  const badge = (cls, kw, color, arrow, from, to) => {
    if (Math.abs(kw) < .02) return '';
    const val = p._kw(kw);
    const label = `${from} → ${to}: ${val}`;
    return `<span class="ui-fval ${cls}" role="img" title="${ehEsc(label)}" aria-label="${ehEsc(label)}"><span aria-hidden="true" style="color:${color}">${arrow}</span>${ehEsc(val)}</span>`;
  };
  const badges = [
    p._data.home ? '' : badge('ui-fval-pv-home', pvHome, EH_AMBER, '↓', solarName, homeName),
    !p._data.home && fleet ? badge('ui-fval-pv-batt', pvBattery, EH_TEAL, '↙', solarName, battName) : '',
    fleet ? badge('ui-fval-batt', homeBattery, homeBattery < 0 ? EH_BLUE : EH_TEAL, homeBattery < 0 ? '→' : '←', homeBattery < 0 ? battName : homeName, homeBattery < 0 ? homeName : battName) : '',
    badge('ui-fval-grid', grid, EH_BLUE, grid < 0 ? '→' : '←', grid < 0 ? homeName : gridName, grid < 0 ? gridName : homeName),
  ].join('');
  // Without solar, the drawing starts lower: no room is kept for the solar node.
  return `<div class="ui-flow${p._data.home ? ' no-pv' : ''}">
    <svg viewBox="${p._data.home ? '0 54 360 170' : '0 0 360 224'}" preserveAspectRatio="none" fill="none" stroke-linecap="round" aria-hidden="true">
      ${p._data.home ? '' : wire('M180 48 V134', pvHome, EH_AMBER)}
      ${!p._data.home && fleet && pvBattery > 0 ? wire('M156 35 Q47 35 47 120', pvBattery, EH_TEAL) : ''}
      ${fleet ? wire('M175 130 H46', homeBattery, homeBattery < 0 ? EH_BLUE : EH_TEAL) : ''}
      ${wire('M316 130 H184', grid, EH_BLUE)}
    </svg>${badges}
    ${p._data.home ? '' : node('ui-pv','white-balance-sunny',EH_AMBER,solarName,p._kw(L.pv_kw),produced == null ? '' : `${p._kwh(produced)} ${p._t('today')}`)}
    ${fleet ? node('ui-storage','battery-70',batteryInk,battName,fleet.soc == null ? '–' : p._pct(fleet.soc / 100),full || battState,socBar) : ''}
    <div class="ui-house">${ehIllustration(p, 'overview')}<div>${ehEsc(homeName)}</div><strong>${ehMeasure(p._kw(L.load_kw))}</strong></div>
    ${node('ui-grid','transmission-tower',EH_BLUE,gridName,p._kw(L.grid_kw),L.grid_kw == null ? '' : p._t(gridState))}
    </div>${active ? `<svg class="ov-feed" viewBox="0 0 12 26" fill="none" aria-hidden="true">${wire('M6 0 V26', L.load_kw || 0, EH_TEAL)}</svg><div class="ov-loads"><div>${active}</div>${toggle}</div>` : ''}`;
}

// A machine that would read 0 kWh and 0 W is left out. `live`: between two snapshots the rows stay the same, or a
// standby power around 1 W would add and remove its row every few seconds.
export function ehDeviceList(p, live = false) {
  const used = (c) => Math.round((c.kwh || 0) * 10) > 0 || Math.round((c.kw || 0) * 1000) > 0;
  const list = p._consumers()
    .filter((c) => (live && p._machines ? p._machines.has(c.key) : used(c)))
    .sort((a, b) => (b.kwh ?? 0) - (a.kwh ?? 0));
  if (!live) p._machines = new Set(list.map((c) => c.key));
  if (!list.length) return '';
  const max = Math.max(.001, ...list.map(c => c.kwh || 0));
  const lines = list.map(c => {
    const [colour, icon] = ehOverviewBadge(c);
    return `<div class="ui-load"><span class="pa" style="${ehTint(colour)}">${ehIcon(icon, 19)}</span><div><b>${ehEsc(c.name)}</b>${ehStrip((c.kwh || 0) / max, colour)}</div><div class="ui-reading"><b>${ehEsc(p._kwh(c.kwh))}</b><div class="hint">${ehEsc(p._kw(c.kw))}</div></div></div>`;
  });
  return p._box(p._t('ui.day_box'), p._t('periods.today'), lines.join(''));
}

// Keep gaps in the five-minute measurements visible, even on the compact profile.
// The first overnight samples can round to negative zero.
export const ehSolarNumber = (p,v,digits) => p._num(Math.abs(v) < .5 * 10 ** -digits ? 0 : v,digits);
export const ehSolarEnergy = (p,v) => v == null ? '–' : v < 1 ? `${ehSolarNumber(p,v*1000,0)} Wh` : `${p._num(v,2)} kWh`;

const ehSolarReadout = (p, r, forecast) => {
  const parts = [p._time(r.t),`${p._t('production')} ${p._kw(r.pv)}`];
  if (forecast) parts.push(`${p._t('forecast')} ${p._kw(r.exp)}`);
  return parts;
};

export function ehSolarProfile(p,metrics) {
  const all = (p._data.curve || []).filter(r => Number.isFinite(r.t));
  const sun = all.filter(r => r.pv > 0 || r.exp > 0);
  if (!sun.length || all.length < 2) return '';
  // Keep the actual time scale, including gaps. Frame the hours with solar activity.
  const hour = t => Math.floor(p._minute(t)/60);
  const start = Math.max(0,hour(sun[0].t)-1);
  const end = Math.min(24,hour(sun.at(-1).t)+2);
  const first = p._dayAt(start), last = p._dayAt(end);
  const rows = all.filter(r => r.t >= first && r.t <= last);
  if (!rows.length || first >= last) return '';
  const forecast = rows.some(r => Number.isFinite(r.exp));
  const peak = Math.max(.1,...rows.map(r => Math.max(r.pv || 0,r.exp || 0)));
  const ticks = ehTicks(peak);
  const top = Math.ceil(peak / ticks[1]) * ticks[1];
  if (ticks.at(-1) < peak) ticks.push(top);
  const x = t => +(31+(t-first)/(last-first)*315).toFixed(2);
  const y = v => +(140-127*v/top).toFixed(2);
  const axis = ticks.map(v => `<path d="M31 ${y(v)}H346" stroke="var(--edge)"/><text class="svgt" x="26" text-anchor="end" y="${y(v)+3}">${ehEsc(p._num(v,ticks[1]<.1?2:ticks[1]<1?1:0))}</text>`);
  const step = end-start > 16 ? 4 : end-start > 12 ? 3 : end-start > 6 ? 2 : 1;
  for (let h=start;h<=end;h+=step) axis.push(`<text class="svgt" x="${x(p._dayAt(h))}" text-anchor="middle" y="156">${ehEsc(ehHour(p,h))}</text>`);
  const trace = key => {
    let path = '', fill = '', prev = null;
    for (const r of rows) {
      if (!Number.isFinite(r[key])) continue;
      const point = `${x(r.t)} ${y(r[key])}`;
      const gap = !prev || r.t-prev.t>300;
      path += (gap ? 'M' : 'L') + point;
      fill += gap ? `M${x(r.t)} 140L${point}` : `L${point}`;
      prev = r;
      const next = rowsByTime.get(r.t+300);
      if (!Number.isFinite(next?.[key])) fill += `L${x(r.t)} 140Z`;
    }
    return key === 'pv' ? `<path d="${fill}" fill="url(#pv-wash)"/><path d="${path}" stroke="var(--sun)" stroke-width="2" stroke-linejoin="round" fill="none"/>`
      : `<path d="${path}" stroke="var(--muted)" stroke-width="1.6" stroke-dasharray="4 3" fill="none"/>`;
  };
  const rowsByTime = new Map(rows.map(r => [r.t,r]));
  const selected = rows.find(r => r.t === p._solarTime) || rows.reduce((a,b) => (b.pv ?? -1) > (a.pv ?? -1) ? b : a);
  const label = `${p._t('solar')} · kW`;
  p._solarView = {rows,x,y,selected,forecast};
  const dot = (v,r,fill) => `<circle r="${r}" fill="${fill}"${Number.isFinite(v) ? ` cy="${y(v)}"` : ' style="display: none;"'}/>`;
  const svg = `<svg class="pv-profile" viewBox="0 0 366 164" tabindex="0" role="slider" aria-label="${ehEsc(label)}" aria-valuemin="0" aria-valuemax="${rows.length-1}" aria-valuenow="${rows.indexOf(selected)}" aria-valuetext="${ehEsc(ehSolarReadout(p, selected, forecast).join(' · '))}">
    <defs><linearGradient id="pv-wash" x2="0" y2="1"><stop stop-color="var(--sun)" stop-opacity=".42"/><stop offset="1" stop-color="var(--sun)" stop-opacity=".05"/></linearGradient></defs>
    ${axis.join('')}${trace('pv')}${forecast ? trace('exp') : ''}
    <g class="pv-pointer" transform="translate(${x(selected.t)} 0)"><path d="M0 9V140" stroke="var(--muted)" stroke-dasharray="2 3"/>${dot(selected.pv,4,'var(--sun)')}${dot(selected.exp,3,'var(--muted)')}</g></svg>`;
  const legend = `<div class="pv-legend"><span>${ehEsc(p._t('production'))}</span>${forecast ? `<span>${ehEsc(p._t('forecast'))}</span>` : ''}</div>`;
  const values = ehSolarReadout(p, selected, forecast).map(text => `<span>${ehEsc(text)}</span>`).join('');
  return `<section class="box pv-chart"><div class="hd"><h3>${ehEsc(label)}</h3>${legend}</div>${svg}<output class="pv-read">${values}</output>${metrics}</section>`;
}

export function ehBindSolar(p,root) {
  const chart = root.querySelector('.pv-profile');
  if (!chart) return;
  const {rows,x,y,selected,forecast} = p._solarView;
  const pointer = chart.querySelector('.pv-pointer');
  const dots = pointer.querySelectorAll('circle');
  const output = root.querySelector('.pv-read');
  let index = rows.indexOf(selected);
  const show = i => {
    index = Math.max(0,Math.min(rows.length-1,i));
    const r = rows[index];
    p._solarTime = r.t;
    pointer.setAttribute('transform',`translate(${x(r.t)} 0)`);
    [r.pv,r.exp].forEach((value,j) => {
      dots[j].style.display = Number.isFinite(value) ? '' : 'none';
      if (Number.isFinite(value)) dots[j].setAttribute('cy',y(value));
    });
    const parts = ehSolarReadout(p, r, forecast);
    parts.forEach((text, j) => {
      if (output.children[j].textContent !== text) output.children[j].textContent = text;
    });
    chart.setAttribute('aria-valuenow',String(index));
    chart.setAttribute('aria-valuetext',parts.join(' · '));
  };
  const select = e => {
    const rect = chart.getBoundingClientRect();
    const at = (e.clientX-rect.left)*366/rect.width;
    show(rows.reduce((best,r,i) => Math.abs(x(r.t)-at)<Math.abs(x(rows[best].t)-at) ? i : best,0));
  };
  ehChartPointer(p, chart, select, () => index, show, false);
  rcOn(chart, 'keydown',e => {
    const to = {ArrowLeft:index-1,ArrowRight:index+1,ArrowDown:index-1,ArrowUp:index+1,Home:0,End:rows.length-1}[e.key];
    if (to != null) { e.preventDefault(); show(to); }
  });
}
