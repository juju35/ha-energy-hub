// ── Uses ──
// What the energy was used for. The journal is not in the snapshot everybody receives: the panel asks for it, and
// only administrators get it. The machines at work, on the Overview, come from the snapshot.
import { EH_AMBER, EH_BLUE, EH_OK, EH_TEAL, EH_VIOLET, ehEsc, ehIcon, ehPill, ehTint } from "./colours-helpers.js";
import { ehStrip } from "./energies-view.js";
import { ehSurplusTiles } from "./now-view.js";
import { ehBindMachines, ehMachines, ehUsesNav } from "./machines-view.js";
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
const ehMidnight = (p) => new Date(p._data.generated).setHours(0, 0, 0, 0) / 1000;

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
  const rows = [['kwh', 'electricity', EH_AMBER], ['litres', 'water', EH_BLUE], ['gas_kwh', 'gas', EH_VIOLET]]
    .map(([key, name, colour]) => [name, colour, u.events.filter((e) => e[key] != null && !(key === 'litres' && e.key)).map((e) => [e.start, e.end])])
    .filter(([, , spans]) => spans.length);
  if (!rows.length) return '';
  const count = u.events.filter((e) => e.start >= start).length;
  return p._box(p._t('periods.today'), p._t('us.found', { n: count }), `${rows.map(([name, colour, spans]) => ehLane(p._t(`hv.meter.${name}`), colour, spans, start)).join('')}${EH_LANE_HOURS}`);
};

const ehUseName = (p, e) => (e.name && e.kind !== 'meal' ? e.name : p._t(`us.kind.${e.kind}`));

const ehJournalRow = (p, e) => {
  const [colour, icon] = ehUse(e.kind);
  const kwh = (e.kwh || 0) + (e.gas_kwh || 0);
  const used = [ehMinutes(p, (e.end - e.start) / 60), e.litres ? `${p._num(e.litres, 0)} L` : '', kwh ? p._kwh(kwh) : ''].filter(Boolean).join(' · ');
  const why = [e.kind === 'meal' ? e.name : '', e.steam ? p._t('us.steam') : '', e.maybe ? p._t('us.unsure') : ''].filter(Boolean).join(' · ');
  return `<div class="event use"><span class="k1">${ehEsc(p._time(e.start))}</span><span class="pa sm" style="${ehTint(colour)}">${ehIcon(icon, 15)}</span><div class="tt"><div class="a1">${ehEsc(ehUseName(p, e))}</div><div class="t3">${ehEsc([used, why].filter(Boolean).join(' · '))}</div></div><b>${e.eur != null ? ehEsc(p._eur(e.eur)) : ''}</b><button class="copy bare" data-use-delete="${e.id}" aria-label="${ehEsc(p._t('us.delete'))}" title="${ehEsc(p._t('us.delete'))}">${ehIcon('trash-can-outline', 16)}</button></div>`;
};

const ehJournal = (p, u) => {
  const days = new Map();
  for (const e of u.events) {
    const day = new Date(e.start * 1000).toLocaleDateString(p._locale, { weekday: 'long', day: 'numeric', month: 'long' });
    if (!days.has(day)) days.set(day, []);
    days.get(day).push(ehJournalRow(p, e));
  }
  const list = [...days].map(([day, rows]) => `<div class="hint day">${ehEsc(day)}</div>${rows.join('')}`).join('') || `<div class="hint">${ehEsc(p._t('us.empty'))}</div>`;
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
  const checked = c ? `<div class="hint">${ehEsc(p._t('us.checked', { a: c.found, b: c.runs, v: p._pct(c.gap ?? 0) }))}</div>` : '';
  const body = named.length ? `${named.join('')}<div class="load">${EH_LANE_HOURS}<span></span><b></b></div>` : `<div class="hint">${ehEsc(p._t('us.learning'))}</div>`;
  return p._box(p._t('us.no_plug'), p._t('us.estimates'), `${body}<div class="hint">${ehEsc(p._t('us.limits'))}</div>${checked}${quality}`);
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
  return p._box(p._t('us.title'), '', `<div class="t3">${ehEsc(p._t('us.privacy'))}</div>${u.humidity ? '' : `<div class="t3">${ehEsc(p._t('us.no_humidity'))}</div>`}<div class="answers"><button class="copy ${u.enabled ? '' : 'on'}" data-use-switch="${u.enabled ? '' : 'on'}">${ehEsc(p._t(u.enabled ? 'us.turn_off' : 'us.turn_on'))}</button>${clear}</div>`);
};

export const ehUsages = (p) => {
  const u = p._usages;
  if (p._usagesError) return p._box(p._t('us.title'), '', `<div class="hint">${ehEsc(p._usagesError)}</div>`);
  if (!u) return `<div class="empty">${ehEsc(p._t('loading'))}</div>`;
  if (!u.enabled && !u.events.length && !u.older) return ehSwitchBox(p, u);
  const asked = [...u.pending.map((e) => ehPending(p, e)), ...u.loads.filter((x) => !x.name).slice(0, 2).map((x) => ehToName(p, x))];
  const nav = ehUsesNav(p, u);
  if (nav && p._usesView === 'machines') return `${nav}${ehMachines(p, u)}`;
  return `${nav}${ehToday(p, u)}<div class="uses"><div class="asked">${asked.join('')}${ehMonthUses(p, u)}</div><div>${ehJournal(p, u)}</div></div>${ehExplained(p, u)}${ehLoads(p, u)}${ehSwitchBox(p, u)}`;
};

/** Asks for the journal: `older` adds the week before the days shown. */
export const ehLoadUsages = async (p, before = null) => {
  if (!p._hass?.user?.is_admin) return;
  try {
    const got = await p._hass.callWS({ type: 'energy_hub/usages', days: before ? 7 : p._usagesDays || 2, ...(before ? { before } : {}) });
    if (before && p._usages) {
      p._usages = { ...p._usages, events: [...p._usages.events, ...got.events], older: got.older, since: got.since };
      p._usagesDays = Math.min(Math.ceil((Date.now() / 1000 - got.since) / EH_DAY), 366);
    } else p._usages = got;
    p._usagesError = null;
  } catch (err) {
    p._usagesError = err?.message || String(err);
  }
  if (p._tab === 'usages') p._softRender();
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
