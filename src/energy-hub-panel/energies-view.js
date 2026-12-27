// ── Every energy together ──
// Electricity, water and gas side by side: what the meters say (Meters), the month against the budget, this year
// against the last one and the report of the month that ended (Budget). Drawn from `utilities` and `months`.
import { EH_AMBER, EH_BLUE, EH_OK, EH_RED, EH_VIOLET, ehEsc, ehIcon, ehInk, ehTicks, ehTint } from "./colours-helpers.js";
import { rcOn } from "./in-place-redraw.js";

const EH_ENERGY = { electricity: [EH_AMBER, 'flash-outline'], water: [EH_BLUE, 'water-outline'], gas: [EH_VIOLET, 'fire'], tank: [EH_VIOLET, 'propane-tank-outline'] };
const ehUnits = (p) => ({ ...Object.fromEntries((p._data.utilities?.items || []).map((i) => [i.kind, i.unit])), tank: p._data.heating?.tank?.unit });
const EH_ENERGIES = Object.keys(EH_ENERGY);

export const ehSigned = (p, share) => {
  if (share == null) return '–';
  // What rounds to 0 % has no sign.
  const sign = Math.round(Math.abs(share) * 100) === 0 ? '' : share > 0 ? '+' : '−';
  return `${sign}${p._pct(Math.abs(share))}`;
};
const ehGap = (now, before) => (now != null && before ? now / before - 1 : null);
export const ehMini = (label, value) => `<div class="kpi"><div class="k1">${ehEsc(label)}</div><div class="k2 small">${ehEsc(value)}</div></div>`;
export const ehStrip = (width, colour) => `<div class="meter thin"><div style="width:${Math.min(Math.max(width, 0) * 100, 100).toFixed(1)}%;background:${colour}"></div></div>`;
/** The name of the month going on; the dates of the bill's when it does not start on the 1st. */
export const ehCurrentMonth = (p) => {
  const b = p._data.billing;
  if (!b) return ehMonthName(p, p._data.generated.slice(0, 7));
  const day = (d) => new Date(`${d}T12:00`).toLocaleDateString(p._locale, { day: 'numeric', month: 'short' });
  return `${day(b.first)} – ${day(b.last)}`;
};
/** "This month", or its name when the rest of the panel follows the bill's: the production and its losses do not. */
export const ehCalendarMonth = (p) => (p._data.billing ? ehMonthName(p, p._data.generated.slice(0, 7)) : p._t('this_month'));
/** "This month", or the dates of the bill's. */
export const ehThisMonth = (p) => (p._data.billing ? ehCurrentMonth(p) : p._t('this_month'));
const ehMonthName = (p, month, opts = { month: 'long' }) => new Date(`${month}-15T12:00`).toLocaleDateString(p._locale, opts);
export const ehVolume = (p, v, unit) => (v == null ? '–' : unit === 'm³' && Math.abs(v) < 1 ? `${p._num(v * 1000, 0)} L` : `${p._num(v, v < 10 ? 1 : 0)} ${unit}`);
const ehItem = (p, kind) => (p._data.utilities?.items || []).find((i) => i.kind === kind);

// ---------- Meters
const ehCompared = (p, item) => {
  const tiles = [];
  if (item.per_person != null) tiles.push(ehMini(p._t('mt.per_person'), p._t('mt.litres_day', { v: p._num(item.per_person, 0) })));
  if (item.last_month) tiles.push(ehMini(p._t('mt.last_month'), ehSigned(p, ehGap(item.month, item.last_month))));
  if (item.last_year) tiles.push(ehMini(p._t('mt.last_year'), ehSigned(p, ehGap(item.month, item.last_year))));
  return tiles.length ? `<div class="kpis n${Math.max(tiles.length, 2)}">${tiles.join('')}</div>` : '';
};

const ehForecast = (p, item) => {
  if (item.projected == null) return '';
  const used = item.kwh?.projected != null ? p._kwh(item.kwh.projected) : ehVolume(p, item.projected, item.unit);
  return `<div class="split top"><span>${ehEsc(p._t('mt.forecast', { m: ehCurrentMonth(p), v: used }))}</span><b>${item.projected_eur != null ? ehEsc(p._eur(item.projected_eur)) : ''}</b></div>`;
};

const ehWaterHours = (p, hours) => {
  const max = Math.max(...hours.map((h) => h || 0), 0.001);
  const now = new Date(p._data.generated).getHours();
  const label = (i) => (p._lang === 'fr' ? `${(now + 1 + i) % 24} h` : `${(now + 1 + i) % 24}:00`);
  const bars = hours.map((h, i) => `<i style="height:${(((h || 0) / max) * 100).toFixed(0)}%;background:${EH_BLUE}" title="${ehEsc(`${label(i)} · ${h == null ? '–' : ehVolume(p, h, 'm³')}`)}"></i>`).join('');
  return `<div class="hint gap">${ehEsc(p._t('mt.hours_24'))}</div><div class="nights hours">${bars}</div><div class="split hint"><span>${label(0)}</span><span>${label(12)}</span><span>${label(23)}</span></div>`;
};

const ehGasWeather = (p, item) => {
  const h = item.heating;
  if (!h) return '';
  // The temperatures seen, by steps of 5 °C, up to where the heating stops.
  const seen = h.points.map(([t]) => t);
  const low = Math.floor(Math.min(...seen, h.from_c - 5) / 5) * 5;
  const high = Math.ceil(Math.max(...seen, h.from_c + 2) / 5) * 5;
  const X = (t) => 20 + ((t - low) / (high - low)) * 296;
  const top = Math.max(...h.points.map(([, v]) => v), h.base + h.per_degree * Math.max(h.from_c - low, 0)) * 1.05;
  const Y = (v) => 104 - (v / top) * 96;
  const line = (t) => `${X(t).toFixed(1)} ${Y(h.base + h.per_degree * Math.max(h.from_c - t, 0)).toFixed(1)}`;
  const dots = h.points.map(([t, v], i) => {
    const recent = i >= h.points.length - h.recent;
    return `<circle cx="${X(t).toFixed(1)}" cy="${Y(v).toFixed(1)}" r="${recent ? 3.6 : 2.6}" fill="${recent ? EH_AMBER : EH_VIOLET}" fill-opacity="${recent ? 1 : 0.45}"/>`;
  }).join('');
  const degrees = Array.from({ length: (high - low) / 5 + 1 }, (_, i) => low + i * 5).map((t) => `<text class="svgt" x="${X(t).toFixed(1)}" y="117" text-anchor="middle">${t} °C</text>`).join('');
  const share = h.share != null ? `<div class="hint gap">${ehEsc(p._t('mt.gas_split'))}</div><div class="stack"><span style="width:${(h.share * 100).toFixed(0)}%;background:${EH_VIOLET}">${ehEsc(p._t('mt.heating', { v: p._pct(h.share) }))}</span><span class="rest">${ehEsc(p._t('mt.hot_water'))}</span></div>` : '';
  const drift = item.drift != null && Math.abs(item.drift) >= 0.05 ? `<span style="color:${ehInk(item.drift > 0 ? EH_AMBER : EH_OK)}">${ehEsc(p._t('mt.drift', { v: ehSigned(p, item.drift) }))}</span>` : '';
  return `${share}<div class="split hint"><span>${ehEsc(p._t('mt.by_temperature'))}</span>${drift}</div><svg class="weather" viewBox="0 0 340 120" role="img" aria-label="${ehEsc(p._t('mt.by_temperature'))}"><path d="M20 104H316" stroke="var(--divider-color)"/><path d="M${line(low)}L${line(h.from_c)}L${line(high)}" fill="none" stroke="${EH_VIOLET}" stroke-width="2"/>${dots}${degrees}</svg>`;
};

const ehByMeter = (p, item) => {
  if (!item.by_meter.length) return '';
  const total = item.by_meter.reduce((a, m) => a + m.used, 0) || 1;
  return `<div class="top">${item.by_meter.map((m) => `<div class="mrow"><span>${ehEsc(m.name)}</span>${ehStrip(m.used / total, EH_ENERGY[item.kind][0])}<b>${ehEsc(ehVolume(p, m.used, item.unit))}</b></div>`).join('')}</div>`;
};

/** What goes under a meter's figures: the hours of the water, the weather's part in the gas, the comparisons. */
export const ehMeterMore = (p, kind) => {
  const item = ehItem(p, kind);
  if (!item) return '';
  const own = kind === 'water' ? (item.hours ? ehWaterHours(p, item.hours) : '') : ehGasWeather(p, item);
  return `${own}${ehCompared(p, item)}${ehForecast(p, item)}${ehByMeter(p, item)}`;
};

/** Whether the subscribed power fits the peaks of the last year. */
export const ehPowerBox = (p) => {
  const w = p._data.utilities?.power;
  if (!w) return '';
  const title = p._t('mt.power');
  if (!w.verdict) return p._box(title, `${w.kva} kVA`, `<div class="hint">${ehEsc(p._t('learning', { d: w.days, n: w.needed }))}</div>`);
  const text = p._t(`mt.power_${w.verdict}`, { kva: w.kva, a: w.advised, v: w.saving ? p._t('mt.saves', { v: p._eur(w.saving, 0) }) : '' });
  const colour = w.verdict === 'tight' ? EH_RED : EH_OK;
  return p._box(title, `${w.kva} kVA`, `<div class="mrow wide"><span>${ehEsc(p._t('mt.peak', { v: p._num(w.peak, 1) }))}</span>${ehStrip(w.peak / w.kva, colour)}<b>${ehEsc(p._pct(w.peak / w.kva))}</b></div><div class="t3" style="color:${ehInk(colour)}">${ehEsc(text)}</div>`);
};

export const ehWaterAlerts = (p) => p._alertTiles(['leak', 'refill', 'long_flow', 'unusual_water', 'unusual_gas', 'suspected_leak', 'high_use', 'away_use', 'late_reading', 'heating_drift']);

// ---------- Budget: the month, all energies
const ehLastYear = (p, kind) => {
  // The months ended are the calendar's: nothing to hold against a bill that starts another day.
  if (p._data.billing) return null;
  const month = p._data.generated.slice(0, 7);
  const row = (p._data.months?.rows || []).find((r) => r.m === `${Number(month.slice(0, 4)) - 1}${month.slice(4)}`);
  return kind ? row?.[kind]?.[1] : row?.eur;
};

const ehMonthTop = (total) => Math.max(total.projected_eur || 0, total.budget || 0, total.eur, 1) * 1.04;

/** The month of each energy whose cost is known, the dearest first. */
export const ehMonthRows = (p) => {
  const month = (p._data.home ?? p._data.household)?.month;
  const { items, tank } = p._data.utilities;
  return [
    ...(month ? [{ kind: 'electricity', eur: month.spent, projected_eur: month.projected, budget: month.budget }] : []),
    ...[...items, ...(tank ? [tank] : [])].filter((i) => i.eur != null),
  ].sort((a, b) => b.eur - a.eur).map((r) => ({ ...r, colour: EH_ENERGY[r.kind][0], year: ehLastYear(p, r.kind) }));
};

/** The month as one bar: what is spent by energy, what is expected, the line of the budget. */
export const ehMonthBar = (p, rows) => {
  const total = p._data.utilities.total;
  const max = ehMonthTop(total);
  const parts = rows.map((r) => `<span style="width:${((r.eur / max) * 100).toFixed(1)}%;background:${r.colour}" title="${ehEsc(`${p._t(`hv.meter.${r.kind}`)} ${p._eur(r.eur)}`)}"></span>`).join('');
  const ahead = total.projected_eur > total.eur ? `<span class="ahead" style="width:${(((total.projected_eur - total.eur) / max) * 100).toFixed(1)}%"></span>` : '';
  const mark = total.budget ? `<em style="left:${((total.budget / max) * 100).toFixed(1)}%" title="${ehEsc(p._t('hv.budget_line', { v: p._eur(total.budget, 0) }))}"></em>` : '';
  return `<div class="allbar">${parts}${ahead}${mark}</div>`;
};

export const ehAllEnergies = (p) => {
  const total = p._data.utilities?.total;
  if (!total) return '';
  const rows = ehMonthRows(p);
  const max = ehMonthTop(total);
  const over = total.over == null ? '' : p._t(total.over > 0 ? 'hv.over_budget' : 'hv.under_budget', { v: p._eur(Math.abs(total.over), 0) });
  const name = ehCurrentMonth(p);
  const line = (r) => {
    const cell = (label, v) => `<div class="cell"><div class="k1">${ehEsc(label)}</div><b>${ehEsc(p._eur(v, 0))}</b></div>`;
    const [colour, icon] = EH_ENERGY[r.kind];
    const strip = r.budget ? `${ehStrip(r.eur / r.budget, r.projected_eur > r.budget ? EH_RED : colour)}<div class="t3">${ehEsc(p._t('mt.of_budget', { a: p._pct(r.eur / r.budget), b: p._eur(r.budget, 0) }))}</div>` : `${ehStrip(r.eur / max, colour)}<div class="t3">${ehEsc(p._t('mt.no_budget'))}</div>`;
    return `<div class="erow"><span class="pa sm" style="${ehTint(colour)}">${ehIcon(icon, 15)}</span><span class="ename">${ehEsc(p._t(`hv.meter.${r.kind}`))}</span><div class="bar2">${strip}</div>${cell(p._t('hv.spent'), r.eur)}${cell(p._t('mt.expected'), r.projected_eur)}${cell(p._t('mt.year_ago'), r.year)}</div>`;
  };
  return p._box(p._t('mt.all', { m: name.charAt(0).toUpperCase() + name.slice(1) }), total.budget ? p._t('hv.budget_line', { v: p._eur(total.budget, 0) }) : '', `<div class="alltop"><b>${ehEsc(p._eur(total.eur, 0))}</b><span class="hint">${ehEsc(p._t('hv.spent'))}</span><span class="right">${total.projected_eur != null ? `<b>${ehEsc(p._t('mt.expected_v', { v: p._eur(total.projected_eur, 0) }))}</b>` : ''}${over ? `<span class="t3" style="color:${ehInk(total.over > 0 ? EH_RED : EH_OK)}">${ehEsc(over)}</span>` : ''}</span></div>${ehMonthBar(p, rows)}${rows.map(line).join('')}`);
};

// ---------- this year and the last one
export const ehYears = (p) => {
  const rows = (p._data.months?.rows || []).filter((r) => r.eur != null);
  if (rows.length < 2) return '';
  const current = p._data.generated.slice(0, 7);
  const year = Number(current.slice(0, 4));
  const total = p._data.utilities?.total;
  const month = (p._data.home ?? p._data.household)?.month;
  // The same goes for its forecast, on a curve of calendar months.
  const forecast = p._data.billing ? null : total ? total.projected_eur : month?.projected;
  const of = (y) => rows.filter((r) => r.m.startsWith(`${y}-`)).map((r) => [Number(r.m.slice(5)) - 1, r.m === current && forecast != null ? forecast : r.eur, r.m === current]);
  const [now, before] = [of(year), of(year - 1)];
  const narrow = p._isNarrow();
  const W = narrow ? 360 : 680;
  const x0 = 34;
  const max = Math.max(...[...now, ...before].map(([, v]) => v)) * 1.08;
  const X = (m) => x0 + 14 + (m / 11) * (W - 28 - x0);
  const Y = (v) => 150 - (v / max) * 138;
  const path = (points) => points.map(([m, v], i) => `${i && points[i - 1][0] === m - 1 ? 'L' : 'M'}${X(m).toFixed(1)} ${Y(v).toFixed(1)}`).join('');
  const axis = ehTicks(max).filter((v) => v > 0 && v <= max).map((v) => `<path d="M${x0} ${Y(v).toFixed(1)}H${W - 4}" stroke="var(--divider-color)" stroke-width=".5"/><text class="svgt" x="${x0 - 5}" y="${(Y(v) + 3).toFixed(1)}" text-anchor="end">${p._num(v, 0)}</text>`).join('');
  const dots = (points, colour) => points.map(([m, v, going]) => `<circle cx="${X(m).toFixed(1)}" cy="${Y(v).toFixed(1)}" r="3.4" fill="${going ? 'var(--card-background-color)' : colour}" stroke="${colour}" stroke-width="1.6"><title>${ehEsc(`${ehMonthName(p, `${year}-${String(m + 1).padStart(2, '0')}`)} · ${p._eur(v, 0)}`)}</title></circle>`).join('');
  const names = Array.from({ length: 12 }, (_, m) => (m % (narrow ? 3 : 1) ? '' : `<text class="svgt" x="${X(m).toFixed(1)}" y="166" text-anchor="middle">${ehEsc(new Date(2026, m, 15).toLocaleDateString(p._locale, { month: 'short' }))}</text>`)).join('');
  const legend = `<div class="legend"><span class="chip"><span class="sw" style="background:${EH_AMBER}"></span>${year}</span>${before.length ? `<span class="chip"><span class="sw" style="background:var(--secondary-text-color)"></span>${year - 1}</span>` : ''}<button class="copy" data-csv>${ehEsc(p._t('mt.csv'))}</button></div>`;
  const hint = forecast != null ? p._t('hv.forecast_month', { m: ehMonthName(p, current) }) : '';
  return p._box(p._t('mt.years'), hint, `${legend}<svg class="curve${narrow ? ' narrow' : ''}" viewBox="0 0 ${W} 170" role="img" aria-label="${ehEsc(p._t('mt.years'))}">${axis}<path d="${path(before)}" fill="none" stroke="var(--secondary-text-color)" stroke-width="1.6" stroke-dasharray="4 4"/><path d="${path(now)}" fill="none" stroke="${EH_AMBER}" stroke-width="2.4"/>${dots(before, 'var(--secondary-text-color)')}${dots(now, EH_AMBER)}${names}</svg>`);
};

/** The months as a spreadsheet opens them: the separators of the language (a comma for decimals asks for semicolons). */
export const ehCsv = (p) => {
  const comma = (1.5).toLocaleString(p._locale).includes(',');
  const units = ehUnits(p);
  const kinds = EH_ENERGIES.filter((k) => p._data.months.rows.some((r) => r[k]));
  const cell = (v) => {
    const text = v == null ? '' : typeof v === 'number' ? (comma ? String(v).replace('.', ',') : String(v)) : String(v);
    return /[",;\n]/.test(text) && !(comma && /^-?\d+,\d+$/.test(text)) ? `"${text.replaceAll('"', '""')}"` : text;
  };
  const currency = p._data.currency || 'EUR';
  const head = [p._t('mt.month'), ...kinds.flatMap((k) => [`${p._t(`hv.meter.${k}`)} (${k === 'electricity' ? 'kWh' : units[k] || ''})`, `${p._t(`hv.meter.${k}`)} (${currency})`]), `${p._t('mt.total')} (${currency})`];
  const lines = p._data.months.rows.map((r) => [r.m, ...kinds.flatMap((k) => r[k] || [null, null]), r.eur]);
  return [head, ...lines].map((line) => line.map(cell).join(comma ? ';' : ',')).join('\r\n');
};

// ---------- the report of the month that ended
export const ehReport = (p) => {
  const r = p._data.months?.report;
  if (!r) return p._box(p._t('mt.report'), '', `<div class="hint">${ehEsc(p._t('mt.no_report'))}</div>`);
  const name = ehMonthName(p, r.m, { month: 'long', year: 'numeric' });
  const over = r.over == null ? '' : `<span class="t3" style="color:${ehInk(r.over > 0 ? EH_RED : EH_OK)}">${ehEsc(p._t(r.over > 0 ? 'hv.over_budget' : 'hv.under_budget', { v: p._eur(Math.abs(r.over), 0) }))}</span>`;
  const change = r.change == null ? '' : `<span class="t3">${ehEsc(p._t('mt.on_a_year', { v: ehSigned(p, r.change) }))}</span>`;
  const units = ehUnits(p);
  const tiles = r.kinds.map((k) => {
    const [colour, icon] = EH_ENERGY[k.kind];
    const used = k.kind === 'electricity' ? p._kwh(k.used) : ehVolume(p, k.used, units[k.kind] || '');
    const amount = k.change != null ? `${used} (${ehSigned(p, k.change)})` : used;
    const notes = [k.eur_change != null ? p._t('mt.on_a_year', { v: ehSigned(p, k.eur_change) }) : '', amount, k.same_weather != null ? p._t('mt.same_weather', { v: ehSigned(p, k.same_weather) }) : ''].filter(Boolean).join(' · ');
    return p._tile(icon, colour, p._t(`hv.meter.${k.kind}`), ehEsc(k.eur != null ? p._eur(k.eur, 0) : used), ehEsc(notes));
  }).join('');
  const shifts = r.shifts.map((s) => `<div class="event"><div class="tt"><div class="a1">${ehEsc(s.name)}</div><div class="t3">${ehEsc(p._kwh(s.kwh))}</div></div><b>${ehEsc(p._eur(s.eur))}</b></div>`).join('') || `<div class="hint">${ehEsc(p._t('mt.no_shift'))}</div>`;
  const s = r.standby;
  let standby = `<div class="hint">${ehEsc(p._t('no_data'))}</div>`;
  if (s) {
    const top = Math.max(...s.nights.map(([, w]) => w), 1);
    const bars = s.nights.map(([d, w]) => `<i style="height:${((w / top) * 100).toFixed(0)}%;background:${s.rise && d >= s.rise.since ? EH_AMBER : 'var(--secondary-text-color)'}" title="${ehEsc(`${d} · ${p._w(w)}`)}"></i>`).join('');
    const note = s.rise ? [p._t('mt.standby_up', { v: p._w(s.rise.w), d: new Date(`${s.rise.since}T12:00`).toLocaleDateString(p._locale, { day: 'numeric', month: 'long' }) }), s.rise.eur_year ? p._t('mt.standby_year', { v: p._eur(s.rise.eur_year, 0) }) : ''].filter(Boolean).join(' ') : p._t('hv.standby_steady');
    standby = `<div class="k2">${ehEsc(p._w(s.w))}</div><div class="nights mdays">${bars}</div><div class="t3">${ehEsc(note)}</div>`;
  }
  return `${p._box(p._t('mt.report_of', { m: name }), '', `<div class="alltop"><b>${ehEsc(p._eur(r.eur, 0))}</b>${over}${change}</div><div class="grid-auto">${tiles}</div>`)}
    <div class="grid2">${p._box(p._t('mt.shifted'), r.shifted_eur != null ? p._eur(r.shifted_eur) : '', shifts)}${p._box(p._t('hv.standby'), '', standby)}</div>`;
};

export const ehBindEnergies = (p, root) => {
  for (const el of root.querySelectorAll('[data-budget]')) {
    rcOn(el, 'click', () => {
      p._budgetView = el.dataset.budget;
      p._render();
    });
  }
  for (const el of root.querySelectorAll('[data-csv]')) {
    rcOn(el, 'click', () => {
      // The mark tells a spreadsheet the accents are in UTF-8.
      const url = URL.createObjectURL(new Blob([`\ufeff${ehCsv(p)}`], { type: 'text/csv;charset=utf-8' }));
      const link = Object.assign(document.createElement('a'), { href: url, download: `energy-hub-${p._data.generated.slice(0, 10)}.csv` });
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
  }
};
