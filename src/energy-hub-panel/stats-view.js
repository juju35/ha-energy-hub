// ── Statistics of the water and the gas ──
// The weeks, months and years of a meter, back to the first day known, with what they are compared to; then its
// averages, its records and its changes. Drawn from the days asked when the Meters tab opens (`energy_hub/meter_days`).
import { EH_AMBER, EH_BLUE, EH_RED, EH_VIOLET, ehEsc, ehInk, ehTicks } from "./colours-helpers.js";
import { ehSigned, ehVolume } from "./energies-view.js";
import { rcOn } from "./in-place-redraw.js";

const EH_MS_DAY = 864e5;
const EH_SPANS = ['week', 'month', 'year'];
// A period is compared, or an average said, when this share of its days is known.
const EH_KNOWN = 0.9;
const EH_RECORD_DAYS = 14;
// One day may miss in a week; none in fewer than five.
const ehEnough = (known, count) => known >= count - (count < 5 ? 0 : Math.max(1, count * (1 - EH_KNOWN)));

// Days are counted since 1970, so that a change of hour never moves one.
const ehDayOf = (iso) => Math.round(Date.parse(`${iso}T00:00Z`) / EH_MS_DAY);
const ehDayAt = (y, m, d) => Math.round(Date.UTC(y, m, d) / EH_MS_DAY);
const ehParts = (n) => {
  const at = new Date(n * EH_MS_DAY);
  return [at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate()];
};
const ehWeekday = (n) => (((n + 3) % 7) + 7) % 7;
const ehSpell = (p, n, opts) => new Date(n * EH_MS_DAY).toLocaleDateString(p._locale, { timeZone: 'UTC', ...opts });
const ehRange = (from, to) => Array.from({ length: Math.max(to - from + 1, 0) }, (_, i) => from + i);
const ehSum = (values) => values.reduce((a, v) => a + v, 0);
const ehMean = (values) => (values.length ? ehSum(values) / values.length : null);

/** A meter's days: what was used and paid on day `n`, the last day read and the last one that is over. */
export const ehSeries = (kind, today) => {
  const first = ehDayOf(kind.first);
  const used = (n) => kind.used[n - first] ?? null;
  const eur = (n) => kind.eur?.[n - first] ?? null;
  let last = first + kind.used.length - 1;
  while (last > first && used(last) == null) last -= 1;
  const known = (days) => days.filter((n) => used(n) != null);
  return { ...kind, first, last, full: Math.min(last, ehDayOf(today) - 1), used, eur, known };
};

/** The same day a year before; null on a 29 February. */
const ehYearBefore = (n) => {
  const [y, m, d] = ehParts(n);
  const same = ehDayAt(y - 1, m, d);
  return ehParts(same)[1] === m ? same : null;
};
const ehMonthBefore = (n) => {
  const [y, m, d] = ehParts(n);
  const same = ehDayAt(y, m - 1, d);
  return ehParts(same)[2] === d ? same : null;
};

/** The change of the days known against the same days before; null when too few of these are known. */
const ehChange = (s, days, before) => {
  const now = s.known(days).filter((n) => n <= s.full);
  const pairs = now.map((n) => [n, before(n)]).filter(([, b]) => b != null && s.used(b) != null);
  if (!pairs.length || !ehEnough(pairs.length, now.length)) return null;
  const past = ehSum(pairs.map(([, b]) => s.used(b)));
  return past ? ehSum(pairs.map(([n]) => s.used(n))) / past - 1 : null;
};

const ehTotal = (s, days, of) => {
  const known = s.known(days);
  const values = known.map(of).filter((v) => v != null);
  return values.length && values.length >= EH_KNOWN * known.length ? ehSum(values) : null;
};

/** One week, month or year, `back` periods before the one of the last reading: its days, its bars, its comparison. */
export const ehStatPeriod = (s, span, back) => {
  const [y, m] = ehParts(s.last);
  let from;
  let to;
  if (span === 'week') {
    from = s.last - ehWeekday(s.last) - 7 * back;
    to = from + 6;
  } else if (span === 'month') [from, to] = [ehDayAt(y, m - back, 1), ehDayAt(y, m - back + 1, 0)];
  else [from, to] = [ehDayAt(y - back, 0, 1), ehDayAt(y - back, 11, 31)];
  const days = ehRange(from, to);
  // A month is compared with the one of a year before, or else with the month before.
  const ways = { week: [['week', (n) => n - 7]], month: [['year', ehYearBefore], ['month', ehMonthBefore]], year: [['year', ehYearBefore]] }[span];
  const found = ways.map(([key, before]) => ({ key, before, change: ehChange(s, days, before) })).find((w) => w.change != null) || null;
  const bar = (part, at) => {
    const past = found ? part.map(found.before).filter((n) => n != null) : [];
    const known = s.known(part);
    // A month of the year before counts when it is whole; a day when it was read.
    const whole = past.length && s.known(past).length >= EH_KNOWN * past.length;
    const missing = part.some((n) => n >= s.first && n <= s.last && s.used(n) == null);
    return {
      at,
      used: ehTotal(s, part, s.used),
      eur: ehTotal(s, part, s.eur),
      past: whole ? ehTotal(s, past, s.used) : null,
      pastEur: whole ? ehTotal(s, past, s.eur) : null,
      missing: missing && !known.length,
      partial: known.length > 0 && (known.length < part.length || part[part.length - 1] > s.full),
    };
  };
  const bars = span === 'year' ? Array.from({ length: 12 }, (_, i) => bar(ehRange(ehDayAt(y - back, i, 1), ehDayAt(y - back, i + 1, 0)), ehDayAt(y - back, i, 1))) : days.map((n) => bar([n], n));
  return { span, back, from, to, bars, ref: found?.key ?? null, change: found?.change ?? null, used: ehTotal(s, days, s.used), eur: ehTotal(s, days, s.eur), older: from > s.first };
};

/** The averages, the records and the changes, over the year of the last reading like the supplier's own. */
export const ehMeterStats = (s) => {
  const [y] = ehParts(s.last);
  const year = s.known(ehRange(Math.max(ehDayAt(y, 0, 1), s.first), s.full));
  const enough = year.length >= EH_RECORD_DAYS;
  const mean = (days) => ehMean(days.map(s.used));
  const recent = (count) => {
    const days = s.known(ehRange(s.full - count + 1, s.full));
    return ehEnough(days.length, count) ? mean(days) : null;
  };
  const months = ehStatPeriod(s, 'year', 0).bars.filter((b) => b.used != null && !b.partial);
  const best = (list, value, sign) => list.reduce((a, b) => (a == null || (value(b) - value(a)) * sign > 0 ? b : a), null);
  const record = (list, value, at, sign) => {
    const found = best(list, value, sign);
    return found == null ? null : { at: at(found), used: value(found) };
  };
  const day = (sign) => (enough ? record(year, s.used, (n) => n, sign) : null);
  const month = (sign) => (months.length > 1 ? record(months, (b) => b.used, (b) => b.at, sign) : null);
  const weekdays = Array.from({ length: 7 }, (_, i) => mean(year.filter((n) => ehWeekday(n) === i)));
  return {
    recent: [7, 30, 90].map((n) => [n, recent(n)]),
    year: enough ? mean(year) : null,
    month: ehMean(months.map((b) => b.used)),
    workdays: enough ? mean(year.filter((n) => ehWeekday(n) < 5)) : null,
    weekend: enough ? mean(year.filter((n) => ehWeekday(n) > 4)) : null,
    weekdays: enough && weekdays.every((v) => v != null) ? weekdays : null,
    records: { max_day: day(1), min_day: day(-1), max_month: month(1), min_month: month(-1) },
    changes: [['day', 'day', ehChange(s, [s.full], (n) => n - 1)], ...EH_SPANS.map((span) => { const w = ehStatPeriod(s, span, 0); return [span, w.ref, w.change]; })],
    so_far: ehTotal(s, year, s.used),
    so_far_eur: ehTotal(s, year, s.eur),
  };
};

const ehStatState = (p) => (p._stats ??= { span: 'week', back: { week: 0, month: 0, year: 0 }, eur: false, kind: null, day: null, answer: null, error: null, key: null });

const ehStatChart = (p, s, w, st) => {
  const narrow = p._isNarrow();
  const W = narrow ? 360 : 720;
  const [x0, H] = [36, 170];
  const money = st.eur && s.eur != null;
  const [now, past] = money ? ['eur', 'pastEur'] : ['used', 'past'];
  const highest = Math.max(...w.bars.flatMap((b) => [b[now] || 0, b[past] || 0]));
  const limited = !money && w.back === 0 && w.span !== 'year' && s.limit != null && s.limit <= 2 * highest;
  // Small volumes are read in litres.
  const litres = !money && s.unit === 'm³' && highest < 1;
  const top = Math.max(highest, limited ? s.limit : 0, litres ? 0.01 : 0.1) * 1.1;
  const Y = (v) => H - (v / top) * (H - 14);
  const slot = (W - x0 - 4) / w.bars.length;
  const X = (i) => x0 + slot * (i + 0.5);
  const width = Math.min(slot * 0.68, 46);
  const amount = (v) => (money ? p._eur(v) : ehVolume(p, v, s.unit));
  const name = (b) => ehSpell(p, b.at, w.span === 'year' ? { month: 'long', year: 'numeric' } : { weekday: 'long', day: 'numeric', month: 'long' });
  const factor = litres ? 1000 : 1;
  const ticks = ehTicks(top * factor).filter((v) => v <= top * factor);
  const digits = ticks[1] < 1 ? (ticks[1] < 0.1 ? 2 : 1) : 0;
  const axis = ticks.map((v) => `<path d="M${x0} ${Y(v / factor).toFixed(1)}H${W - 4}" stroke="var(--divider-color)" stroke-width=".6"/><text class="svgt" x="${x0 - 5}" y="${(Y(v / factor) + 3).toFixed(1)}" text-anchor="end">${p._num(v, digits)}</text>`).join('');
  const colour = s.kind === 'gas' ? EH_VIOLET : EH_BLUE;
  const shapes = w.bars.map((b, i) => {
    const x = (X(i) - width / 2).toFixed(1);
    if (b.missing) return `<rect x="${x}" y="${H - 16}" width="${width.toFixed(1)}" height="16" rx="2" fill="none" stroke="${EH_AMBER}" stroke-dasharray="3 2"><title>${ehEsc(`${name(b)} · ${p._t('st.missing')}`)}</title></rect>`;
    const v = b[now];
    if (v == null) return '';
    const over = limited && v > s.limit;
    const words = [name(b), amount(v), b.partial ? p._t('st.partial') : ''].filter(Boolean).join(' · ');
    const picked = st.day === b.at;
    const height = Math.max((v / top) * (H - 14), 1.5);
    const label = w.span === 'week' ? `<text class="svgt" x="${X(i).toFixed(1)}" y="${(H - height - 4).toFixed(1)}" text-anchor="middle">${ehEsc(money ? p._num(v, 2) : p._num(v * factor, litres ? 0 : 2))}</text>` : '';
    return `<g class="sbar" data-stat-bar="${b.at}" tabindex="0" role="button" aria-label="${ehEsc(words)}"${w.span === 'year' ? '' : ` aria-pressed="${picked}"`}><title>${ehEsc(words)}</title><rect x="${(x0 + slot * i).toFixed(1)}" y="0" width="${slot.toFixed(1)}" height="${H}" fill="transparent"/><rect class="b" x="${x}" y="${(H - height).toFixed(1)}" width="${width.toFixed(1)}" height="${height.toFixed(1)}" rx="2" fill="${over ? EH_RED : colour}" fill-opacity="${b.partial ? 0.5 : 1}"${picked ? ' stroke="var(--primary-text-color)" stroke-width="1.5"' : ''}/>${label}</g>`;
  }).join('');
  const names = w.bars.map((b, i) => {
    const day = ehParts(b.at)[2];
    if (w.span === 'month' && day !== 1 && day % 5) return '';
    const text = w.span === 'month' ? String(day) : ehSpell(p, b.at, w.span === 'week' ? { weekday: 'short' } : { month: narrow ? 'narrow' : 'short' });
    return `<text class="svgt" x="${X(i).toFixed(1)}" y="${H + 14}" text-anchor="middle">${ehEsc(text)}</text>`;
  }).join('');
  let before = '';
  w.bars.forEach((b, i) => { if (b[past] != null) before += `${i && w.bars[i - 1][past] != null ? 'L' : 'M'}${X(i).toFixed(1)} ${Y(b[past]).toFixed(1)}`; });
  const mean = ehMean(w.bars.filter((b) => b[now] != null && !b.partial).map((b) => b[now]));
  const level = (v, stroke) => `<path d="M${x0} ${Y(v).toFixed(1)}H${W - 4}" stroke="${stroke}" stroke-width="1.4" stroke-dasharray="6 4" fill="none"/>`;
  const quiet = 'var(--secondary-text-color)';
  const chip = (stroke, text) => `<span class="chip"><svg width="18" height="4" aria-hidden="true"><path d="M0 2H18" stroke="${stroke}" stroke-width="2" stroke-dasharray="5 3"/></svg>${ehEsc(text)}</span>`;
  const legend = [before ? chip(quiet, p._t(`st.ref_${w.ref}`)) : '', limited ? chip(EH_RED, p._t('st.limit', { v: ehVolume(p, s.limit, s.unit) })) : '', mean != null ? (before ? `<span class="chip">${ehEsc(p._t('st.average', { v: amount(mean) }))}</span>` : chip(quiet, p._t('st.average', { v: amount(mean) }))) : ''].join('');
  return `<svg class="curve stat${narrow ? ' narrow' : ''}" viewBox="0 0 ${W} ${H + 20}" role="group" aria-label="${ehEsc(p._t('st.title'))}">${axis}${shapes}${before ? `<path d="${before}" fill="none" stroke="${quiet}" stroke-width="1.6" stroke-dasharray="4 4" pointer-events="none"/>` : mean != null ? level(mean, quiet) : ''}${limited ? level(s.limit, EH_RED) : ''}${names}</svg><div class="legend">${legend}</div>`;
};

/** The day pressed, in words: its use, its cost and the day it is compared to. */
const ehStatDay = (p, s, w, st) => {
  const b = w.span === 'year' ? null : w.bars.find((x) => x.at === st.day);
  if (!b) return '';
  const past = b.past != null ? `<span class="ro">${ehEsc(p._t(`st.ref_${w.ref}`))} <strong>${ehEsc(ehVolume(p, b.past, s.unit))}</strong></span>` : '';
  return `<div class="readout"><b>${ehEsc(ehSpell(p, b.at, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }))}</b><strong>${ehEsc(ehVolume(p, b.used, s.unit))}</strong>${b.eur != null ? `<strong>${ehEsc(p._eur(b.eur))}</strong>` : ''}${past}</div>`;
};

const ehSyncTime = (p, iso) => {
  const at = new Date(iso);
  const time = { hour: '2-digit', minute: '2-digit' };
  return at.toDateString() === new Date().toDateString() ? at.toLocaleTimeString(p._locale, time) : at.toLocaleString(p._locale, { day: 'numeric', month: 'short', ...time });
};

/** When the supplier's integration last asked for the readings and will next, and a button to ask now. They are read
 *  from Home Assistant itself: a user kept from these entities does not see them. */
const ehSync = (p, s, st) => (s.sync || []).map((m) => {
  const state = (key) => {
    const found = p._hass?.states?.[m[key]];
    return found && found.state !== 'unavailable' ? found : null;
  };
  const [last, next, button] = ['last', 'next', 'button'].map(state);
  if (!last && !button) return '';
  const moment = (from, key) => (from && !Number.isNaN(Date.parse(from.state)) ? p._t(key, { d: ehSyncTime(p, from.state) }) : '');
  const { sync_status: status, manual_available_at: again } = last?.attributes || {};
  const wait = again && Date.parse(again) > Date.now();
  const busy = st.syncing === m.button;
  const words = [s.sync.length > 1 ? m.name : '', moment(last, 'st.last_sync'), moment(next, 'st.next_sync'), wait && !busy ? p._t('st.sync_again', { d: ehSyncTime(p, again) }) : ''].filter(Boolean).join(' · ');
  const wrong = st.syncError?.[m.button] || (['reauth', 'failed'].includes(status) ? p._t(`st.sync_${status}`) : '');
  const press = button ? `<div class="seg gap"><button data-stat-sync="${ehEsc(m.button)}" title="${ehEsc(p._t('st.sync_hint'))}"${busy || wait || status === 'reauth' ? ' disabled' : ''}>${ehEsc(p._t(busy ? 'st.syncing' : 'st.sync'))}</button></div>` : '';
  return `<div class="hint gap">${ehEsc(words)}</div>${wrong ? `<div class="hint" style="color:${ehInk(EH_AMBER)}" role="status">${ehEsc(wrong)}</div>` : ''}${press}`;
}).join('');

const ehStatTiles = (p, s) => {
  const f = ehMeterStats(s);
  const row = (label, value) => `<div class="split"><span>${ehEsc(label)}</span><b>${ehEsc(value)}</b></div>`;
  const volume = (label, v) => (v == null ? '' : row(label, ehVolume(p, v, s.unit)));
  const box = (title, body) => (body ? p._box(p._t(title), '', body) : '');
  let week = '';
  if (f.weekdays) {
    const top = Math.max(...f.weekdays, 0.001);
    // 5 January 1970 was a Monday.
    const day = (i, form) => ehSpell(p, 4 + i, { weekday: form });
    const bars = f.weekdays.map((v, i) => `<i style="height:${((v / top) * 100).toFixed(0)}%;background:${s.kind === 'gas' ? EH_VIOLET : EH_BLUE}" title="${ehEsc(`${day(i, 'long')} · ${ehVolume(p, v, s.unit)}`)}"></i>`).join('');
    week = `<div class="nights hours wbars">${bars}</div><div class="wdays">${f.weekdays.map((_, i) => `<span>${ehEsc(day(i, 'short'))}</span>`).join('')}</div>`;
  }
  const averages = `${f.recent.map(([n, v]) => volume(p._t('st.days', { n }), v)).join('')}${volume(p._t('st.since'), f.year)}${volume(p._t('st.workdays'), f.workdays)}${volume(p._t('st.weekend'), f.weekend)}${week}`;
  const records = Object.entries(f.records).map(([key, r]) => {
    if (!r) return '';
    const when = ehSpell(p, r.at, key.endsWith('day') ? { day: 'numeric', month: 'short' } : { month: 'long' });
    return row(p._t(`st.${key}`), `${ehVolume(p, r.used, s.unit)} · ${when}`);
  }).join('');
  const changes = f.changes.map(([span, ref, v]) => (v == null ? '' : row(`${p._t(`st.${span}`)} · ${p._t(`st.ref_${ref}`)}`, ehSigned(p, v)))).join('');
  const sum = (label, used, eur) => (used == null ? '' : row(label, [ehVolume(p, used, s.unit), eur != null ? p._eur(eur, 0) : ''].filter(Boolean).join(' · ')));
  const year = `${sum(p._t('st.since'), f.so_far, f.so_far_eur)}${sum(p._t('st.expected'), s.year?.[0], s.year?.[1])}${volume(p._t('st.per_month'), f.month)}`;
  return `<div class="meters">${box('st.averages', averages)}${box('st.records', records)}${box('st.changes', changes)}${box('st.year', year)}</div>`;
};

export const ehStatistics = (p) => {
  if (!p._data.utilities?.items.length) return '';
  const st = ehStatState(p);
  const wrap = (body) => `<div class="stats" data-stats>${body}</div>`;
  if (!st.answer) return wrap(p._box(p._t('st.title'), '', `<div class="hint">${ehEsc(st.error || p._t('loading'))}</div>`));
  const { kinds, today } = st.answer;
  if (!kinds.length) return '';
  const chosen = kinds.find((k) => k.kind === st.kind) || kinds[0];
  const s = ehSeries(chosen, today);
  const w = ehStatPeriod(s, st.span, st.back[st.span]);
  const seg = (list, on, attr, text) => `<div class="seg">${list.map((k) => `<button class="${k === on ? 'on' : ''}" data-stat-${attr}="${k}" aria-pressed="${k === on}">${ehEsc(text(k))}</button>`).join('')}</div>`;
  const title = st.span === 'week' ? `${ehSpell(p, w.from, { day: 'numeric', month: 'short' })} – ${ehSpell(p, w.to, { day: 'numeric', month: 'short', year: 'numeric' })}` : ehSpell(p, w.from, st.span === 'month' ? { month: 'long', year: 'numeric' } : { year: 'numeric' });
  const step = (by, label, sign, off) => `<button data-stat-step="${by}" aria-label="${ehEsc(p._t(label))}" title="${ehEsc(p._t(label))}"${off ? ' disabled' : ''}>${sign}</button>`;
  const nav = `<div class="seg snav">${step(1, 'st.older', '‹', !w.older)}<b>${ehEsc(title)}</b>${step(-1, 'st.newer', '›', !w.back)}${w.back ? `<button data-stat-step="0">${ehEsc(p._t('st.now'))}</button>` : ''}</div>`;
  const tools = `<div class="stools">${kinds.length > 1 ? seg(kinds.map((k) => k.kind), s.kind, 'kind', (k) => p._t(`hv.meter.${k}`)) : ''}${seg(EH_SPANS, st.span, 'span', (k) => p._t(`st.${k}`))}${chosen.eur ? seg(['used', 'eur'], st.eur ? 'eur' : 'used', 'unit', (k) => (k === 'eur' ? ehCurrency(p) : s.unit)) : ''}</div>`;
  const change = w.change != null ? `<span class="t3">${ehEsc(`${ehSigned(p, w.change)} · ${p._t(`st.ref_${w.ref}`)}`)}</span>` : '';
  const total = `<div class="alltop"><b>${ehEsc(ehVolume(p, w.used, s.unit))}</b>${w.eur != null ? `<span>${ehEsc(p._eur(w.eur))}</span>` : ''}${change}</div>`;
  const note = s.spread ? `<div class="hint">${ehEsc(p._t('st.spread'))}</div>` : '';
  return wrap(`${p._box(p._t('st.title'), kinds.length > 1 ? '' : p._t(`hv.meter.${s.kind}`), `${tools}${nav}${total}${ehStatChart(p, chosen.eur ? s : { ...s, eur: null }, w, st)}${ehStatDay(p, s, w, st)}${note}${ehSync(p, s, st)}`)}${ehStatTiles(p, s)}`);
};

const ehCurrency = (p) => new Intl.NumberFormat(p._locale, { style: 'currency', currency: p._data.currency || 'EUR' }).formatToParts(0).find((x) => x.type === 'currency').value;

/** Asks for the days, again each hour and as soon as a new reading is published. */
export const ehLoadStats = async (p) => {
  const st = ehStatState(p);
  const key = `${p._data.generated.slice(0, 13)}|${JSON.stringify((p._data.home ?? p._data.household)?.meters.map((m) => m.last))}`;
  // Refused or not loaded yet: asked again with the next snapshot, not in an hour.
  if (st.key === key || st.failed === p._data.generated) return;
  st.key = key;
  try {
    Object.assign(st, { answer: await p._hass.callWS({ type: 'energy_hub/meter_days' }), error: null, failed: null });
  } catch (err) {
    Object.assign(st, { error: err?.message || String(err), failed: p._data.generated, key: undefined });
  }
  if (p._tab === 'meters') p._softRender();
};

/** Asks the supplier's integration for its latest readings, then reads the days again. */
export const ehSyncMeter = async (p, button) => {
  const st = ehStatState(p);
  if (st.syncing) return;
  Object.assign(st, { syncing: button, syncError: null });
  p._render();
  try {
    await p._hass.callService('button', 'press', { entity_id: button }, undefined, false);
    Object.assign(st, { key: null, failed: null });
  } catch (err) {
    st.syncError = { [button]: err?.message || String(err) };
  }
  st.syncing = null;
  if (st.key === null) await ehLoadStats(p);
  else if (p._tab === 'meters') p._render();
};

/** Opens the day or the month of a bar. */
export const ehPickBar = (p, at) => {
  const st = ehStatState(p);
  if (st.span !== 'year') st.day = st.day === at ? null : at;
  else {
    const kind = st.answer.kinds.find((k) => k.kind === st.kind) || st.answer.kinds[0];
    const [[y, m], [ly, lm]] = [ehParts(at), ehParts(ehSeries(kind, st.answer.today).last)];
    Object.assign(st, { span: 'month', day: null, back: { ...st.back, month: (ly - y) * 12 + lm - m } });
  }
  p._render();
};

export const ehBindStats = (p, root) => {
  if (!root.querySelector('[data-stats]')) return;
  ehLoadStats(p);
  const st = ehStatState(p);
  const on = (attr, action) => {
    for (const el of root.querySelectorAll(`[data-stat-${attr}]`)) {
      const value = el.getAttribute(`data-stat-${attr}`);
      const act = () => {
        action(value);
        // The page was drawn again: the keyboard goes back to the same control.
        root.querySelector(`[data-stat-${attr}="${value}"]`)?.focus?.({ preventScroll: true });
      };
      rcOn(el, 'click', act);
      if (attr === 'bar') rcOn(el, 'keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); act(); } });
    }
  };
  const set = (what) => { Object.assign(st, what); p._render(); };
  on('kind', (kind) => set({ kind, day: null, back: { week: 0, month: 0, year: 0 } }));
  on('span', (span) => set({ span, day: null }));
  on('unit', (unit) => set({ eur: unit === 'eur' }));
  on('step', (by) => set({ day: null, back: { ...st.back, [st.span]: Number(by) ? Math.max(st.back[st.span] + Number(by), 0) : 0 } }));
  on('sync', (button) => ehSyncMeter(p, button));
  on('bar', (at) => ehPickBar(p, Number(at)));
};
