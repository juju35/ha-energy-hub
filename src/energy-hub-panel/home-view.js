// ── A home without solar panels ──
// Its tabs (Overview, Consumption, Budget, Meters), drawn from the `home` section of the snapshot (home_view.py). Costs
// are shown only when a tariff is known; the tariff and EcoWatt bands, water and gas only when their entities exist.
import { EH_AMBER, EH_BLUE, EH_CONSUMER_STYLE, EH_OK, EH_RED, EH_SCARCE, EH_TEAL, EH_VIOLET, ehEsc, ehIcon, ehTicks } from "./colours-helpers.js";
import { ehLookAt, ehMoment } from "./now-view.js";
import { ehAppliances } from "./usages-view.js";
import { ehAllEnergies, ehCurrentMonth, ehThisMonth, ehMeterMore, ehPowerBox, ehReport, ehWaterAlerts, ehYears } from "./energies-view.js";
import { ehInvoices } from "./invoices-view.js";
import { ehStatistics } from "./stats-view.js";
import { ehSimTab, ehSimulator } from "./plan-view.js";
import { ehFlowLink, ehPortraitCard, ehStretchedLink } from "./flow-portrait.js";

const EH_OFFPEAK = EH_TEAL;
const EH_PEAK = EH_AMBER;
const EH_TENSE = '#F2A24A';
const EH_SPENT = '#3C8A42';
const EH_UNMEASURED = '#B4B2A9';
// The consumers of no particular kind are many here: a colour each, instead of the greys of the solar view.
const EH_OTHER_SHADES = ['#378ADD', '#85B7EB', '#C58A2B', '#5B8A9A', '#B06A9B'];
const EH_METER_COLOURS = { electricity: [EH_PEAK, 'flash-outline'], water: [EH_BLUE, 'water-outline'], gas: [EH_VIOLET, 'fire'] };

/** Colour, icon and name of each row of the ranking, and of the consumers of the flow. */
const ehHomeStyles = (p) => {
  const seen = {};
  const out = {
    standby: { color: EH_VIOLET, icon: 'power-sleep', name: p._t('hv.standby') },
    rest: { color: EH_UNMEASURED, icon: 'home-outline', name: p._t('hv.rest') },
    subscription: { color: '#5F5E5A', icon: 'file-document-outline', name: p._t('subscription') },
  };
  for (const c of p._data.consumers || []) {
    const [shades, icon] = EH_CONSUMER_STYLE[c.kind] || EH_CONSUMER_STYLE.other;
    const list = c.kind === 'other' ? EH_OTHER_SHADES : shades;
    const n = (seen[c.kind] = (seen[c.kind] ?? -1) + 1);
    out[c.key] = { color: list[n % list.length], icon, name: c.name };
  }
  return out;
};

const ehDate = (p, iso, opts) => new Date(`${iso}T12:00`).toLocaleDateString(p._locale, opts);
const ehHour = (p, h) => (p._lang === 'fr' ? `${h} h` : `${h}:00`);
const ehDelay = (p, minutes) => (minutes < 60 ? `${minutes} min` : `${p._num(Math.round(minutes / 6) / 10, minutes % 60 && minutes < 600 ? 1 : 0)} h`);
const ehStat = (label, value, sub = '', colour = '') => `<div class="kpi"><div class="k1">${ehEsc(label)}</div><div class="k2">${ehEsc(value)}</div><div class="k3"${colour ? ` style="color:color-mix(in srgb, ${colour} 75%, var(--primary-text-color))"` : ''}>${ehEsc(sub)}</div></div>`;
const ehBar = (name, value, share, colour, extra = '') => `<div class="barrow hbar"><span>${ehEsc(name)}</span><div class="meter"><div style="width:${Math.max(Math.min(share, 1) * 100, 0.5).toFixed(1)}%;background:${colour}"></div></div><span><b>${ehEsc(value)}</b>${extra ? ` <i>${ehEsc(extra)}</i>` : ''}</span></div>`;

// ---------- live flow: grid → home → what draws the most (and the battery there is)
const ehHomeFlow = (p) => {
  const d = p._data;
  const H = d.home;
  const t = H.tariff;
  const styles = ehHomeStyles(p);
  const load = d.live.load_kw ?? d.live.grid_kw ?? 0;
  const grid = d.live.grid_kw ?? load;
  const fleet = d.batteries.fleet;
  const batt = d.live.battery_kw || 0;
  const measured = (d.consumers || []).filter((c) => c.kw > 0.005);
  const left = Math.max(load - measured.reduce((a, c) => a + c.kw, 0), 0);
  const standby = Math.min((H.standby?.rest_w || 0) / 1000, left);
  const rows = [...measured.map((c) => ({ key: c.key, kw: c.kw, kwh: c.kwh })), { key: 'standby', kw: standby }].filter((r) => r.kw > 0.005).sort((a, b) => b.kw - a.kw);
  // Four nodes at most: the fourth gathers what does not fit.
  const shown = rows.slice(0, rows.length > 4 || left - standby > 0.005 ? 3 : 4);
  const rest = Math.max(load - shown.reduce((a, r) => a + r.kw, 0), 0);
  if (rest > 0.005) shown.push({ key: 'rest', kw: rest });
  const today = H.ranking.today;
  const kwhOf = (key) => today.find((r) => r.key === key)?.kwh;
  const sub = (r) => {
    const kwh = r.key === 'rest' ? null : (r.kwh ?? kwhOf(r.key));
    return kwh != null ? `${p._kwh(kwh)} ${p._t('today')}` : '';
  };
  const gridName = `${p._t('grid')}${t.price != null ? ` · ${p._eur(t.price, 4)}/kWh` : ''}`;
  const turn = t.next ? p._t(t.next.off ? 'hv.offpeak_in' : 'hv.peak_in', { v: ehDelay(p, t.next.minutes) }) : '';
  const gridValue = `${p._num(Math.abs(grid) * 1000, 0)} ${H.unit}`;
  const gridSub = turn || p._t('hv.of_kva', { v: H.kva });
  const homeSub = [`${p._kwh(H.today.kwh)} ${p._t('today')}`, H.eur_per_hour != null ? p._t('hv.per_hour', { v: p._eur(H.eur_per_hour) }) : ''].filter(Boolean).join(' · ');
  const gridColour = t.off == null ? EH_BLUE : t.off ? EH_OFFPEAK : EH_PEAK;
  const level = p._pct(fleet?.soc != null ? fleet.soc / 100 : null);
  const battState = p._t(batt > 0.05 ? 'charging' : batt < -0.05 ? 'discharging' : 'idle');

  // Wide drawing
  const node = (x, y, w, icon, c, label, value, line, small) => `<foreignObject x="${x}" y="${y}" width="${w}" height="${small ? 58 : 64}"><div xmlns="http://www.w3.org/1999/xhtml" class="node ${small ? 'cnode' : ''}" title="${ehEsc(label)}"><div class="pa" style="background:color-mix(in srgb, ${c} 18%, transparent);color:${c}">${ehIcon(icon, small ? 15 : 18)}</div><div class="tt"><div class="t1">${ehEsc(label)}</div><div class="t2">${ehEsc(value)}</div>${line ? `<div class="t3 ckwh">${ehEsc(line)}</div>` : ''}</div></div></foreignObject>`;
  const gx = fleet ? 10 : 100;
  const hx = fleet ? 245 : 370;
  const mid = hx + 105;
  let o = `<svg class="flow" viewBox="0 0 680 ${shown.length ? 172 : 84}" role="img" aria-label="${ehEsc(p._t('energy_flow'))}">`;
  o += ehFlowLink(`M${gx + 190} 40 L${hx} 40`, grid, gridColour, grid < 0);
  if (fleet) o += ehFlowLink(`M${hx + 210} 40 L490 40`, batt, EH_TEAL, batt < 0);
  const mw = 156;
  const step = mw + 12;
  const start = 340 - (shown.length * step - 12) / 2;
  shown.forEach((r, i) => {
    const cx = start + i * step + mw / 2;
    o += ehFlowLink(`M${mid} 72 C${mid} 96 ${cx} 84 ${cx} 108`, r.kw, styles[r.key].color);
  });
  o += node(gx, 8, 190, 'transmission-tower', gridColour, gridName, gridValue, gridSub);
  o += node(hx, 8, 210, 'home-lightning-bolt-outline', EH_OK, p._t('home'), p._kw(load), homeSub);
  if (fleet) o += node(490, 8, 180, 'battery-charging', EH_TEAL, `${p._t('battery')} · ${battState}`, level, p._kw(batt));
  shown.forEach((r, i) => {
    o += node(start + i * step, 108, mw, styles[r.key].icon, styles[r.key].color, styles[r.key].name, p._kw2(r.kw), sub(r), true);
  });
  o += '</svg>';

  // Portrait: the grid, the home, then the consumers two per row
  const width = 360;
  const fit = p._portraitWidth ? width / p._portraitWidth : 1;
  const cx = width / 2;
  const boxes = [];
  let lines = ehStretchedLink(`M${cx} 90 L${cx} 124`, grid, gridColour, grid < 0, fit);
  const top = { x: 60, y: 4, w: 240, h: 86 };
  boxes.push(ehPortraitCard(width, top, 'transmission-tower', gridColour, gridName, gridValue, `<div class="fp-meta">${ehEsc(gridSub)}</div>`));
  const home = { ...top, y: 124 };
  boxes.push(ehPortraitCard(width, home, 'home-lightning-bolt-outline', EH_OK, p._t('home'), p._kw(load), `<div class="fp-meta">${ehEsc(homeSub)}</div>`));
  const all = [...shown.map((r) => ({ ...styles[r.key], kw: r.kw, value: p._kw2(r.kw), line: sub(r) })), ...(fleet ? [{ color: EH_TEAL, icon: 'battery-charging', name: `${p._t('battery')} · ${battState}`, kw: Math.abs(batt), back: batt < 0, value: level, line: p._kw(batt) }] : [])];
  all.forEach((r, i) => {
    const box = { x: i % 2 ? 189 : 0, y: 246 + Math.floor(i / 2) * 104, w: 171, h: 90 };
    const x = i % 2 ? cx + 4 : cx - 4;
    // The first row hangs from the home; the next ones go down the gap between the two columns.
    const y = i < 2 ? 246 : box.y + 45;
    const edge = i % 2 ? box.x : box.x + box.w;
    lines += ehStretchedLink(i < 2 ? `M${x} 210 C${x} 230 ${box.x + box.w / 2} 226 ${box.x + box.w / 2} 246` : `M${x} 210 C${x} ${y - 40} ${x} ${y} ${edge} ${y}`, r.kw, r.color, !!r.back, fit);
    boxes.push(ehPortraitCard(width, box, r.icon, r.color, r.name, r.value, `<div class="fp-meta">${ehEsc(r.line)}</div>`));
  });
  const height = 246 + Math.ceil(all.length / 2) * 104;
  return `${o}<div class="flow-portrait" style="height:${height}px"><svg class="fp-lines" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" aria-hidden="true">${lines}</svg>${boxes.join('')}</div>`;
};

// ---------- tiles, advice
const ehBudgetGap = (p, m) => {
  if (m?.over == null) return ['', ''];
  return m.over > 0 ? [p._t('hv.over_budget', { v: p._eur(m.over, 0) }), EH_RED] : [p._t('hv.under_budget', { v: p._eur(-m.over, 0) }), EH_OK];
};

const ehHomeTiles = (p) => {
  const H = p._data.home;
  const { today, month, standby, tariff, offer } = H;
  const off = today.off_share != null ? p._t('hv.with_offpeak', { a: p._kwh(today.kwh), b: p._pct(today.off_share) }) : p._kwh(today.kwh);
  const tiles = [tariff.known ? ehStat(p._t('periods.today'), p._eur(today.eur), off) : ehStat(p._t('periods.today'), p._kwh(today.kwh), H.avg_day_kwh != null ? p._t('hv.average', { v: p._kwh(H.avg_day_kwh) }) : '')];
  if (month) {
    const [gap, colour] = ehBudgetGap(p, month);
    tiles.push(ehStat(p._t('hv.month_end'), p._eur(month.projected, 0), month.projected == null ? p._t('hv.month_learning', { n: month.needed }) : gap || p._t('hv.spent_so_far', { v: p._eur(month.spent, 0) }), colour));
  }
  tiles.push(ehStat(p._t('hv.standby'), standby ? p._w(standby.w) : '–', !standby ? p._t('hv.standby_learning') : standby.eur_month != null ? p._t('hv.per_month', { v: p._eur(standby.eur_month, 0) }) : p._t('hv.of_a_day', { v: p._pct(standby.share) })));
  if (tariff.tomorrow) {
    const { color, price } = tariff.tomorrow;
    tiles.push(ehStat(p._t(offer.kind === 'tempo' ? 'hv.tempo_tomorrow' : 'hv.tomorrow'), color ? p._t(`hv.colour.${color}`) : '–', color ? p._t('hv.at_peak', { v: p._eur(price, 4) }) : p._t('hv.not_announced'), EH_SCARCE.includes(color) || color === 'sobriety' ? EH_RED : ''));
  } else if (today.peak_kw != null) {
    tiles.push(ehStat(p._t('hv.max_power'), `${p._num(today.peak_kw, 1)} k${H.unit}`, p._t('hv.of_kva', { v: H.kva })));
  }
  return `<div class="kpis n${tiles.length}">${tiles.join('')}</div>`;
};

const ehAdviceText = (p) => {
  const a = p._data.home.advice;
  if (!a) return '';
  const tense = a.tense ? p._t('hv.advice_tense', { a: ehHour(p, a.tense[0]), b: ehHour(p, a.tense[1] % 24) }) : '';
  const text = a.kind === 'wait' ? `${p._t('hv.advice_wait', { t: p._time(Date.parse(a.at) / 1000), a: p._eur(a.from, 4), b: p._eur(a.to, 4) })} ${tense}` : EH_SCARCE.includes(a.kind) ? p._t(`hv.advice_${a.kind}`, { p: p._eur(a.price, 4) }) : tense;
  return text.trim();
};

// ---------- the day, hour by hour, or the days of a period
const ehSwatch = (c, label, dash = false) => `<span class="chip"><span class="sw"${dash ? ' style="border:1px dashed var(--secondary-text-color);box-sizing:border-box"' : ` style="background:${c}"`}></span>${ehEsc(label)}</span>`;
const ehKwhAxis = (p, max, x0, x1, Y) => ehTicks(max).filter((v) => v > 0 && v <= max).map((v) => `<line x1="${x0}" x2="${x1}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}" stroke="var(--divider-color)" stroke-width=".5"/><text class="svgt" x="${x0 - 5}" y="${(Y(v) + 3).toFixed(1)}" text-anchor="end">${p._num(v, v % 1 ? 1 : 0)}</text>`).join('');

const ehHourOff = (bands, h) => {
  // An hour across two periods takes the one that covers its start: an off-peak range may begin at the half hour.
  const band = bands.find((b) => b.start <= h * 60 && h * 60 < b.end);
  return band ? band.off : null;
};

const ehDayRibbon = (p) => {
  const H = p._data.home;
  const narrow = p._isNarrow();
  const W = narrow ? 360 : 680;
  const x0 = 30;
  const x1 = W - 4;
  const w = (x1 - x0) / 24;
  const X = (minute) => x0 + (minute / 60) * w;
  const bands = H.tariff.bands;
  const tariffRow = bands.some((b) => b.off != null);
  const eco = H.ecowatt?.hourly ? H.ecowatt.hours : null;
  let top = 0;
  let o = '';
  // A band, with its text when it fits.
  const band = (a, b, y, h, fill, ink, texts, title) => {
    const width = X(b) - X(a);
    const text = texts.find((s) => s && s.length * 5 + 8 < width) || '';
    return `<g><title>${ehEsc(title)}</title><rect x="${(X(a) + 0.5).toFixed(1)}" y="${y}" width="${(width - 1).toFixed(1)}" height="${h}" rx="3" fill="color-mix(in srgb, ${fill} 26%, var(--card-background-color))"/>${text ? `<text x="${((X(a) + X(b)) / 2).toFixed(1)}" y="${y + h / 2 + 3}" text-anchor="middle" class="svgt" style="fill:color-mix(in srgb, ${ink} 55%, var(--primary-text-color))">${ehEsc(text)}</text>` : ''}</g>`;
  };
  if (tariffRow) {
    for (const b of bands) {
      const name = p._t(b.off == null ? 'hv.not_announced' : b.off ? 'hv.offpeak_short' : 'hv.peak_short');
      const colour = b.color ? ` (${p._t(`hv.colour.${b.color}`)})` : '';
      const price = p._eur(b.price, 4);
      const c = EH_SCARCE.includes(b.color) && b.off === false ? EH_RED : b.off ? EH_OFFPEAK : EH_PEAK;
      o += band(b.start, b.end, 0, 18, c, c, [`${name} ${price}${colour}`, `${name} ${price}`, price, name], `${p._hm(b.start)} – ${p._hm(b.end)} · ${name} ${price}${colour}`);
    }
    top = 21;
  }
  if (eco) {
    for (let h = 0; h < 24; ) {
      let e = h;
      while (e < 24 && (eco[e] ?? 1) === (eco[h] ?? 1)) e += 1;
      const level = eco[h] ?? 1;
      const label = p._t(`hv.ecowatt.${level >= 3 ? 'cuts' : level === 2 ? 'tense' : 'normal'}`);
      const c = level >= 3 ? EH_RED : level === 2 ? EH_TENSE : EH_OK;
      o += band(h * 60, e * 60, top, 14, c, c, [`EcoWatt · ${label}`, label], `EcoWatt · ${ehHour(p, h)} – ${ehHour(p, e % 24)} · ${label}`);
      h = e;
    }
    top += 17;
  }
  const base = top + 158;
  const hours = H.today.hours;
  const before = H.today.yesterday;
  const max = Math.max(0.5, ...hours.map((v) => v || 0), ...before.map((v) => v || 0)) * 1.08;
  const Y = (v) => base - (v / max) * 142;
  o += ehKwhAxis(p, max, x0, x1, Y);
  const now = new Date(p._data.generated);
  for (let h = 0; h < 24; h++) {
    const x = x0 + h * w + 1.5;
    const width = w - 3;
    const label = `${ehHour(p, h)} – ${ehHour(p, (h + 1) % 24)}`;
    if (h >= now.getHours() && before[h]) o += `<rect x="${x.toFixed(1)}" y="${Y(before[h]).toFixed(1)}" width="${width.toFixed(1)}" height="${(base - Y(before[h])).toFixed(1)}" rx="2" fill="none" stroke="var(--secondary-text-color)" stroke-width=".7" stroke-dasharray="2 2"><title>${ehEsc(`${label} · ${p._t('hv.yesterday')} ${p._num(before[h], 2)} kWh`)}</title></rect>`;
    if (hours[h]) {
      const off = tariffRow ? ehHourOff(bands, h) : null;
      o += `<rect x="${x.toFixed(1)}" y="${Y(hours[h]).toFixed(1)}" width="${width.toFixed(1)}" height="${(base - Y(hours[h])).toFixed(1)}" rx="2" fill="${off == null ? EH_BLUE : off ? EH_OFFPEAK : EH_PEAK}"><title>${ehEsc(`${label} · ${p._num(hours[h], 2)} kWh`)}</title></rect>`;
    }
    if (h % (narrow ? 4 : 2) === 0) o += `<text class="svgt" x="${(x0 + h * w + w / 2).toFixed(1)}" y="${base + 12}" text-anchor="middle">${ehHour(p, h)}</text>`;
  }
  const nx = X(now.getHours() * 60 + now.getMinutes());
  const half = narrow ? 20 : 18;
  const tx = Math.min(Math.max(nx, x0 + half), x1 - half);
  o += `<path d="M${x0} ${base}H${x1}" stroke="var(--secondary-text-color)" stroke-width=".7"/><path d="M${nx.toFixed(1)} ${top + 2}V${base}" stroke="var(--primary-text-color)"/><rect x="${(tx - half).toFixed(1)}" y="${top + 1}" width="${half * 2}" height="13" rx="6.5" fill="var(--primary-text-color)"/><text x="${tx.toFixed(1)}" y="${top + 10.5}" text-anchor="middle" class="svgt" style="fill:var(--card-background-color)">${ehEsc(p._time(now.getTime() / 1000))}</text>`;
  const legend = tariffRow ? ehSwatch(EH_OFFPEAK, p._t('hv.used_offpeak')) + ehSwatch(EH_PEAK, p._t('hv.used_peak')) : ehSwatch(EH_BLUE, p._t('consumption'));
  return `<div class="legend">${legend}${before.some((v) => v) ? ehSwatch('', p._t('hv.yesterday_dotted'), true) : ''}</div><svg class="curve${narrow ? ' narrow' : ''}" viewBox="0 0 ${W} ${base + 16}" role="img" aria-label="${ehEsc(p._t('hv.day_title'))}">${o}</svg>`;
};

const ehPeriodLabel = (p, period, d) => (period === '12m' ? new Date(`${d}-01T12:00`).toLocaleString(p._locale, { month: 'short' }) : ehDate(p, d, period === '7d' ? { weekday: 'short' } : { day: 'numeric' }));

const ehPeriodBars = (p, period) => {
  const rows = p._data.home.periods[period] || [];
  const narrow = p._isNarrow();
  const W = narrow ? 360 : 680;
  const x0 = 34;
  const step = (W - 4 - x0) / Math.max(rows.length, 1);
  const bw = Math.max(Math.min(step * 0.66, 34), 3);
  const max = Math.max(1, ...rows.map((r) => r.kwh || 0)) * 1.08;
  const Y = (v) => 170 - (v / max) * 155;
  const split = rows.some((r) => r.off != null);
  // What is neither off-peak nor peak for sure: a whole row, or the days of a month whose detail is not known.
  const unknown = split && rows.some((r) => r.unknown || (r.off == null && r.kwh));
  let o = ehKwhAxis(p, max, x0, W - 4, Y);
  rows.forEach((r, i) => {
    const cx = x0 + step * (i + 0.5);
    const off = r.off ?? 0;
    const label = ehPeriodLabel(p, period, r.d);
    const rect = (from, to, c) => (to - from > 0.001 ? `<rect x="${(cx - bw / 2).toFixed(1)}" y="${Y(to).toFixed(1)}" width="${bw.toFixed(1)}" height="${(Y(from) - Y(to)).toFixed(1)}" fill="${c}"/>` : '');
    const parts = [label, p._kwh(r.kwh), r.off != null ? `${p._t('hv.offpeak_short')} ${p._kwh(r.off)}` : '', r.unknown ? `${p._t('hv.used_unknown')} ${p._kwh(r.unknown)}` : '', r.eur != null ? p._eur(r.eur) : ''].filter(Boolean).join(' · ');
    const known = Math.max(off, (r.kwh || 0) - (r.unknown || 0));
    o += `<g><title>${ehEsc(parts)}</title>${rect(0, off, EH_OFFPEAK)}${rect(off, known, r.off == null ? EH_BLUE : EH_PEAK)}${rect(known, r.kwh || 0, EH_BLUE)}</g>`;
    if (i % (period === '30d' ? 5 : 1) === 0) o += `<text class="svgt" x="${cx.toFixed(1)}" y="183" text-anchor="middle">${ehEsc(label)}</text>`;
  });
  const kwh = rows.reduce((a, r) => a + (r.kwh || 0), 0);
  const eur = rows.some((r) => r.eur != null) ? ` · ${p._eur(rows.reduce((a, r) => a + (r.eur || 0), 0), 0)}` : '';
  return `<div class="legend">${split ? ehSwatch(EH_OFFPEAK, p._t('hv.used_offpeak')) + ehSwatch(EH_PEAK, p._t('hv.used_peak')) + (unknown ? ehSwatch(EH_BLUE, p._t('hv.used_unknown')) : '') : ehSwatch(EH_BLUE, p._t('consumption'))}<span class="chip">${ehEsc(`${p._kwh(kwh)}${eur}`)}</span></div><svg class="curve${narrow ? ' narrow' : ''}" viewBox="0 0 ${W} 187" role="img" aria-label="${ehEsc(p._t(`periods.${period}`))}">${o}</svg>`;
};

const ehSegments = (p) => `<div class="seg">${['today', '7d', '30d', '12m'].map((k) => `<button class="${p._period === k ? 'on' : ''}" data-period="${k}">${ehEsc(p._t(`periods.${k}`))}</button>`).join('')}</div>`;

const ehDaySection = (p) => `<section class="box"><div class="hd"><h3>${ehEsc(p._t(p._period === 'today' ? 'hv.day_title' : 'tabs.consumption'))}</h3>${ehSegments(p)}</div>${p._period === 'today' ? ehDayRibbon(p) : ehPeriodBars(p, p._period)}</section>`;

const ehRankingBox = (p, title, rows, hint, by = 'kwh') => {
  const styles = ehHomeStyles(p);
  const list = rows.filter((r) => r[by]);
  const max = Math.max(...list.map((r) => r[by]), 0.01);
  const body = list.map((r) => {
    const s = styles[r.key] || styles.rest;
    return by === 'eur' ? ehBar(s.name, p._eur(r.eur), r.eur / max, s.color) : ehBar(s.name, p._kwh(r.kwh), r.kwh / max, s.color, [p._pct(r.share), r.eur != null ? p._eur(r.eur) : ''].filter(Boolean).join(' · '));
  }).join('');
  return p._box(title, hint, body || `<div class="hint">${ehEsc(p._t('no_data'))}</div>`);
};

export const ehHomeOverview = (p) => {
  const H = p._data.home;
  const rows = H.ranking[p._period] || H.ranking.today;
  const kwh = rows.reduce((a, r) => a + (r.kwh || 0), 0);
  return `${ehMoment(p, ehAdviceText(p))}${ehAppliances(p)}${ehHomeFlow(p)}${ehHomeTiles(p)}${ehLookAt(p)}${ehDaySection(p)}${ehRankingBox(p, p._t('hv.draws'), rows, `${p._t(`periods.${p._period}`)} · ${p._kwh(kwh)}`)}`;
};

// Shared tabs also work alongside the solar overview without changing the type of home.
const ehHousehold = (p) => p._data.home ?? p._data.household;

// ---------- Consumption
const ehHeatmap = (p) => {
  const heat = ehHousehold(p).heat;
  const max = Math.max(0.1, ...heat.flatMap(([, h]) => h.map((v) => v || 0)));
  const cell = (day, h, v) => (v == null ? '<i class="none"></i>' : `<i style="background:color-mix(in srgb, ${EH_PEAK} ${Math.round(8 + (v / max) * 92)}%, var(--card-background-color))" title="${ehEsc(`${day} ${ehHour(p, h)} · ${p._num(v, 2)} kWh`)}"></i>`);
  const rows = heat.map(([d, hours]) => {
    const day = ehDate(p, d, { weekday: 'short' });
    return `<span>${ehEsc(day)}</span>${hours.map((v, h) => cell(day, h, v)).join('')}`;
  });
  return `<div class="heat">${rows.join('')}<span></span>${Array.from({ length: 24 }, (_v, h) => `<em>${h % 3 ? '' : h}</em>`).join('')}</div>`;
};

const ehStandbyBoxes = (p) => {
  const s = ehHousehold(p).standby;
  if (!s) return p._box(p._t('hv.standby'), '', `<div class="hint">${ehEsc(p._t('hv.standby_learning'))}</div>`);
  const max = Math.max(s.rest_w, ...s.items.map((i) => i.w), 1);
  const rows = s.items.map((i) => ehBar(i.name, p._w(i.w), i.w / max, EH_VIOLET)).join('') + (s.rest_w >= 1 ? ehBar(p._t('hv.unmeasured'), p._w(s.rest_w), s.rest_w / max, EH_UNMEASURED) : '');
  const top = Math.max(...s.nights.map(([, w]) => w), 1);
  const since = s.rise?.since;
  const bars = s.nights.map(([d, w]) => `<i style="height:${((w / top) * 100).toFixed(1)}%;background:color-mix(in srgb, ${EH_VIOLET} ${since && d >= since ? 100 : 50}%, var(--card-background-color))" title="${ehEsc(`${ehDate(p, d, { day: 'numeric', month: 'short' })} · ${p._w(w)}`)}"></i>`).join('');
  const note = s.rise
    ? `${p._t('hv.standby_higher', { d: ehDate(p, since, { day: 'numeric', month: 'long' }), a: p._w(s.rise.after), b: p._w(s.rise.before) })}${s.rise.name ? ` ${p._t('hv.to_check', { v: s.rise.name })}` : ''}`
    : s.nights.length < 10 ? p._t('learning', { d: s.nights.length, n: 10 }) : p._t('hv.standby_steady');
  return `<div class="grid2">${p._box(p._t('hv.standby'), p._t('hv.standby_hint', { v: p._w(s.w) }), rows)}${p._box(p._t('hv.nights'), '', `<div class="nights">${bars}</div><div class="hint">${ehEsc(note)}</div>`)}</div>`;
};

export const ehHomeConsumption = (p) => {
  const H = ehHousehold(p);
  const { today, standby } = H;
  return `<div class="kpis">${ehStat(p._t('periods.today'), p._kwh(today.kwh), today.eur != null ? p._eur(today.eur) : '')}${ehStat(p._t('hv.average_30'), p._kwh(H.avg_day_kwh), p._t('hv.a_day'))}${ehStat(p._t('hv.max_power'), today.peak_kw != null ? `${p._num(today.peak_kw, 1)} k${H.unit}` : '–', today.peak_at ? `${p._time(Date.parse(today.peak_at) / 1000)} · ${p._t('hv.of_kva', { v: H.kva })}` : '')}${ehStat(p._t('hv.standby'), standby ? p._w(standby.w) : '–', standby?.share != null ? p._t('hv.of_a_day', { v: p._pct(standby.share) }) : '')}</div>
    ${ehRankingBox(p, p._t('hv.draws'), H.ranking.today, p._t('today'))}
    ${p._box(p._t('hv.hourly'), p._t('hv.hourly_hint'), ehHeatmap(p))}${ehStandbyBoxes(p)}`;
};

// ---------- Budget
const ehGauge = (p, m) => {
  const max = Math.max(m.budget || 0, m.projected || 0, m.spent, 1) * 1.15;
  const point = (share, r) => {
    const a = Math.PI * (1 - Math.min(share, 1));
    return `${(170 + r * Math.cos(a)).toFixed(1)} ${(150 - r * Math.sin(a)).toFixed(1)}`;
  };
  const arc = (share, c) => (share > 0 ? `<path d="M${point(0, 120)}A120 120 0 0 1 ${point(share, 120)}" fill="none" stroke="${c}" stroke-width="22"/>` : '');
  const mark = m.budget ? `<path d="M${point(m.budget / max, 104)}L${point(m.budget / max, 138)}" stroke="var(--primary-text-color)" stroke-width="3"/>` : '';
  const label = `${p._eur(m.spent, 0)} ${p._t('hv.spent')}${m.projected != null ? `, ${p._eur(m.projected, 0)} ${p._t('hv.month_end')}` : ''}`;
  return `<svg class="gauge" viewBox="0 0 340 172" role="img" aria-label="${ehEsc(label)}">${arc(1, 'var(--secondary-background-color)')}${m.projected != null ? arc(m.projected / max, `color-mix(in srgb, ${EH_SPENT} 35%, var(--card-background-color))`) : ''}${arc(m.spent / max, EH_SPENT)}${mark}<text x="170" y="122" text-anchor="middle" class="svgth" style="font-size:34px">${ehEsc(p._eur(m.spent, 0))}</text><text x="170" y="144" text-anchor="middle" class="svgt">${ehEsc(p._t('hv.spent'))}</text><text x="50" y="168" text-anchor="middle" class="svgt">0</text><text x="290" y="168" text-anchor="middle" class="svgt">${ehEsc(p._eur(max, 0))}</text></svg>`;
};

const ehMonthCurve = (p, m) => {
  const narrow = p._isNarrow();
  const W = narrow ? 360 : 640;
  const x0 = 34;
  const max = Math.max(m.budget || 0, m.projected || 0, m.spent, 1) * 1.12;
  const X = (day) => x0 + ((day - 1) / (m.days - 1)) * (W - 12 - x0);
  const Y = (v) => 180 - (v / max) * 165;
  const line = m.points.map(([d, v]) => `${X(d).toFixed(1)} ${Y(v).toFixed(1)}`).join('L');
  const [today, spent] = m.points[m.points.length - 1];
  let o = ehKwhAxis(p, max, x0, W - 12, Y);
  if (m.budget) o += `<path d="M${x0} ${Y(m.budget).toFixed(1)}H${W - 12}" stroke="${EH_RED}" stroke-width="1.3" stroke-dasharray="5 4"/><text class="svgt" x="${x0 + 4}" y="${(Y(m.budget) - 4).toFixed(1)}" style="fill:color-mix(in srgb, ${EH_RED} 75%, var(--primary-text-color))">${ehEsc(p._t('hv.budget_line', { v: p._eur(m.budget, 0) }))}</text>`;
  o += `<path d="M${line}L${X(today).toFixed(1)} 180L${x0} 180Z" fill="${EH_SPENT}" fill-opacity=".14"/><path d="M${line}" fill="none" stroke="${EH_SPENT}" stroke-width="2.2"/>`;
  if (m.projected != null) o += `<path d="M${X(today).toFixed(1)} ${Y(spent).toFixed(1)}L${X(m.days).toFixed(1)} ${Y(m.projected).toFixed(1)}" stroke="${EH_SPENT}" stroke-width="2.2" stroke-dasharray="6 5"/><text class="svgth" x="${W - 12}" y="${(Y(m.projected) + 20).toFixed(1)}" text-anchor="end" style="font-size:12px">${ehEsc(p._eur(m.projected, 0))}</text>`;
  o += `<circle cx="${X(today).toFixed(1)}" cy="${Y(spent).toFixed(1)}" r="4.5" fill="${EH_SPENT}" stroke="var(--card-background-color)" stroke-width="2"/>`;
  // The day of the calendar under each: the bill's month may start on another one than the 1st.
  const first = p._data.billing?.first;
  const dayOf = (d) => (first ? new Date(Date.parse(`${first}T12:00Z`) + (d - 1) * 86400000).getUTCDate() : d);
  for (const d of [1, 8, 15, 22, m.days]) o += `<text class="svgt" x="${X(d).toFixed(1)}" y="194" text-anchor="middle">${dayOf(d)}</text>`;
  return `<svg class="curve${narrow ? ' narrow' : ''}" viewBox="0 0 ${W} 198" role="img" aria-label="${ehEsc(p._t('hv.month_spend'))}">${o}</svg>`;
};

const ehSavingsBox = (p) => {
  const rows = ehHousehold(p).savings.filter((s) => s.eur >= 0.01).map((s) => {
    const [title, hint] = p._t(`hv.save.${s.kind}`);
    const fill = (text) => ehEsc(text.replaceAll('{name}', s.name || '').replaceAll('{d}', s.since ? ehDate(p, s.since, { day: 'numeric', month: 'long' }) : ''));
    return `<div class="event"><div class="tt"><div class="a1">${fill(title)}</div><div class="t3">${fill(hint)}</div></div><b style="color:color-mix(in srgb, ${EH_OK} 75%, var(--primary-text-color))">${ehEsc(p._eur(s.eur))}</b></div>`;
  });
  return p._box(p._t('hv.where_save'), p._t('hv.a_month'), rows.join('') || `<div class="hint">${ehEsc(p._t('no_data'))}</div>`);
};

/** The month going on, or the report of the one that ended. */
export const ehHomeBudget = (p) => {
  const report = p._data.months?.report;
  const view = p._budgetView === 'simulator' || (report && p._budgetView === 'report') ? p._budgetView : 'month';
  const button = (key, label) => `<button class="${view === key ? 'on' : ''}" data-budget="${key}">${ehEsc(p._t(label))}</button>`;
  const nav = `<div class="seg"><button class="${view === 'month' ? 'on' : ''}" data-budget="month">${ehEsc(ehThisMonth(p))}</button>${report ? button('report', 'mt.report') : ''}${ehSimTab(p, view)}</div>`;
  if (view === 'simulator') return `${nav}${ehSimulator(p)}`;
  return `${nav}${view === 'report' ? ehReport(p) : `${ehAllEnergies(p)}${ehInvoices(p)}${ehElectricityBudget(p)}`}`;
};

const ehElectricityBudget = (p) => {
  const H = ehHousehold(p);
  const m = H.month;
  if (!m) return `${p._box(p._t('tabs.budget'), '', `<div class="hint">${ehEsc(p._t('hv.no_tariff'))}</div>${p._snip('energy_hub:\n  budget: 120\n  tariff:\n    contract: hphc\n    kva: 6\n    offpeak: "22:00-06:00"\n')}`)}${p._comparator()}`;
  const [gap, colour] = ehBudgetGap(p, m);
  const included = p._t(m.subscription != null ? 'hv.sub_included' : 'hv.sub_unknown');
  const month = ehCurrentMonth(p);
  const right = m.budget ? ehStat(p._t('hv.left_per_day'), p._eur(m.left_per_day), p._t('hv.to_stay', { v: p._eur(m.budget, 0) })) : ehStat(p._t('hv.offpeak_month'), p._pct(H.month_off_share), p._t('hv.no_budget'));
  const snip = m.budget ? '' : p._snip('energy_hub:\n  budget: 120\n');
  return `<div class="monthrow">${p._box(month.charAt(0).toUpperCase() + month.slice(1), m.budget ? p._t('hv.budget_line', { v: p._eur(m.budget, 0) }) : '', `${ehGauge(p, m)}<div class="grid2 tight">${ehStat(p._t('hv.month_end'), p._eur(m.projected, 0), m.projected == null ? p._t('hv.month_learning', { n: m.needed }) : gap, colour)}${right}</div>${snip}`)}${p._box(p._t('hv.month_spend'), included, ehMonthCurve(p, m))}</div>
    <div class="grid2">${ehRankingBox(p, p._t('hv.where_goes'), H.ranking.month, p._eur(m.spent, 0), 'eur')}${ehSavingsBox(p)}</div>
    ${ehYears(p)}${p._comparator()}`;
};

// ---------- Meters
/** The alert rules of the electricity bought, the water and the gas that can apply to this home. */
export const ehHouseholdRules = (d) => {
  const kinds = new Set((d.utilities?.items || []).map((i) => i.kind));
  const priced = d.outlook?.month_cost != null;
  return [
    ...(kinds.has('water') ? ['leak', 'refill', 'long_flow', 'unusual_water'] : []),
    ...(kinds.has('gas') ? ['unusual_gas'] : []),
    ...new Set((d.utilities?.items || []).flatMap((i) => i.supplier_rules)),
    ...(d.heating?.items.length ? ['heating_drift'] : []),
    ...(d.heating?.tank ? ['tank'] : []),
    ...(priced ? ['budget'] : []),
    ...(d.outlook?.standby != null ? ['standby'] : []),
    ...(d.planner?.source === 'contract' ? ['scarce_day'] : []),
    ...(d.utilities?.power ? ['power'] : []),
    ...(d.laundry ? ['laundry'] : []),
    ...(d.cold ? ['appliance_drift'] : []),
  ];
};

const ehMeterBox = (p, m) => {
  const [colour, icon] = EH_METER_COLOURS[m.kind];
  const max = Math.max(...m.days.map(([, v]) => v || 0), 0.001);
  const unit = m.unit || '';
  const amount = (v) => (v == null ? '–' : `${p._num(v, v < 10 ? 2 : 0)} ${unit}`.trim());
  const [whole, decimals] = m.index == null ? ['–', ''] : [String(Math.floor(m.index)).padStart(6, '0').replace(/(\d{3})(\d{3})$/, '$1 $2'), unit === 'kWh' ? '' : `${p._num(m.index % 1, 2)}`.slice(1)];
  const bars = m.days.map(([d, v]) => `<i style="height:${(((v || 0) / max) * 100).toFixed(0)}%;background:${colour}" title="${ehEsc(`${ehDate(p, d, { day: 'numeric', month: 'short' })} · ${amount(v)}`)}"></i>`).join('');
  const cell = (label, value) => `<div><div class="k1">${ehEsc(label)}</div><b>${ehEsc(value)}</b></div>`;
  // A supplier's statistics may have no index, and today is not published: the last day that is.
  const index = m.last && m.index == null ? '' : `<div class="index">${whole}<small>${decimals} ${ehEsc(unit)}</small></div>`;
  const day = m.last ? cell(p._t('mt.read_on', { d: ehDate(p, m.last[0], { day: 'numeric', month: 'short' }) }), amount(m.last[1])) : cell(p._t('periods.today'), amount(m.today));
  return `<section class="box"><div class="hd"><h3 class="mname"><span style="color:${colour}">${ehIcon(icon, 18)}</span>${ehEsc(p._t(`hv.meter.${m.kind}`))}</h3>${m.age != null ? `<span class="hint">${ehEsc(p._t('last_seen', { v: ehDelay(p, Math.max(Math.round(m.age / 60), 1)) }))}</span>` : ''}</div>${index}<div class="mvals">${day}${cell(ehThisMonth(p), amount(m.month))}${m.month_eur != null ? cell(p._t(m.kind === 'electricity' ? 'mt.energy_cost' : 'hv.month_cost'), p._eur(m.month_eur, m.month_eur < 100 ? 2 : 0)) : ''}</div><div class="nights mdays">${bars}</div><div class="hint">${ehEsc(p._t('hv.last_14'))}</div>${ehMeterMore(p, m.kind)}</section>`;
};

export const ehHomeMeters = (p) => {
  const d = p._data;
  const H = ehHousehold(p);
  const t = H.tariff;
  const { today } = H;
  const grid = d.live.grid_kw;
  const period = t.off == null ? '–' : [p._t(t.off ? 'hv.offpeak_short' : 'hv.peak_short'), t.color ? p._t(`hv.colour.${t.color}`) : ''].filter(Boolean).join(', ');
  // Fed into the grid: its power, not a negative draw against the subscription.
  const out = grid != null && Math.round(grid * 1000) < 0;
  const power = ehStat(
    p._t(out ? 'exporting' : H.unit === 'VA' ? 'hv.apparent' : 'power'),
    grid != null ? `${p._num(Math.abs(grid) * 1000, 0)} ${H.unit}` : '–',
    out ? '' : p._t('hv.of_kva', { v: H.kva }),
  );
  const tiles = `<div class="kpis">${power}${ehStat(p._t('hv.max_power'), today.peak_kw != null ? `${p._num(today.peak_kw, 1)} k${H.unit}` : '–', today.peak_at ? p._time(Date.parse(today.peak_at) / 1000) : '')}${ehStat(p._t('hv.period'), period, t.next ? p._t('hv.until', { v: p._time(Date.parse(t.next.at) / 1000) }) : '')}${ehStat(p._t('contract'), H.offer ? H.offer.name.split(' · ').pop() : '–', `${H.kva} kVA${H.kva_assumed ? ` · ${p._t('assumed')}` : ''}`)}</div>`;
  const name = d.layout.meter || p._t('grid');
  return `${ehWaterAlerts(p)}${p._box(name, H.meter_age != null ? p._t('last_seen', { v: H.meter_age < 60 ? `${H.meter_age} s` : ehDelay(p, Math.round(H.meter_age / 60)) }) : '', tiles)}<div class="meters">${H.meters.map((m) => ehMeterBox(p, m)).join('')}</div>${ehStatistics(p)}${ehPowerBox(p)}`;
};
