// ── A home without solar panels ──
// Its tabs (Overview, Consumption, Budget, Meters), drawn from the `home` section of the snapshot (home_view.py). Costs
// are shown only when a tariff is known; the tariff and EcoWatt bands, water and gas only when their entities exist.
import { EH_AMBER, EH_BLUE, EH_OK, EH_RED, EH_SCARCE, EH_TEAL, EH_VIOLET, ehEsc, ehIcon, ehSubtabs, ehTicks, ehTint } from "./colours-helpers.js";
import { ehLookAt, ehMoment } from "./now-view.js";
import { rcOn } from "./in-place-redraw.js";
import { ehAppliances, ehConsumerBadge, ehDisplayName, ehMeasure, ehIllustration } from "./usages-view.js";
import { ehAllEnergies, ehBudgetChart, ehBudgetStatus, ehCurrentMonth, ehThisMonth, ehMeterMore, ehPowerBox, ehReport, ehWaterAlerts, ehYears, ehMonthName, ehStrip } from "./energies-view.js";
import { ehInvoices } from "./invoices-view.js";
import { ehStatistics, ehParts, ehDayOf, ehTotal, ehRange, ehDayAt, ehCalendarWindow, ehMeterControls, ehSpell, ehSum, ehStatChart, ehSync, ehPublishedSeries, ehStatTiles } from "./stats-view.js";
import { ehSimTab, ehSimulator, ehClock } from "./plan-view.js";
import { ehContracts, ehContractsTab } from "./contracts-view.js";
import { ehFlowLink, ehPortraitCard, ehStretchedLink } from "./flow-portrait.js";

const EH_OFFPEAK = EH_TEAL;
const EH_PEAK = EH_AMBER;
const EH_TENSE = '#F2A24A';
const EH_SPENT = 'var(--sun)';
const EH_UNMEASURED = '#B4B2A9';
// The consumers of no particular kind are many here: a colour each, instead of the greys of the solar view.
export const EH_OTHER_SHADES = ['#378ADD', '#85B7EB', '#C58A2B', '#5B8A9A', '#B06A9B'];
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
    const [shades, icon] = ehConsumerBadge(p,c);
    const n = (seen[c.kind] = (seen[c.kind] ?? -1) + 1);
    out[c.key] = { color: shades[n % shades.length], icon, name: ehDisplayName(p, c.name) };
  }
  return out;
};

const ehDate = (p, iso, opts) => new Date(`${iso}T12:00`).toLocaleDateString(p._locale, opts);
export const ehHour = (p, h) => (p._lang === 'fr' ? `${h} h` : `${h}:00`);
const ehDelay = (p, minutes) => (minutes < 60 ? `${minutes} min` : `${p._num(Math.round(minutes / 6) / 10, minutes % 60 && minutes < 600 ? 1 : 0)} h`);
export const ehStat = (label, value, sub = '', colour = '') => `<div class="kpi"><div class="k1">${ehEsc(label)}</div><div class="k2">${ehEsc(value)}</div><div class="k3"${colour ? ` style="color:color-mix(in srgb, ${colour} 75%, var(--primary-text-color))"` : ''}>${ehEsc(sub)}</div></div>`;
// A price of one's own and no contract: the power assumed for the EDF offers says nothing of this home (#174).
const ehNoContract = (H) => !!H.own_price && H.kva_assumed;
const ehOfKva = (p, H) => (ehNoContract(H) ? '' : p._t('hv.of_kva', { v: H.kva }));
const ehBar = (name, value, share, colour, extra = '') => `<div class="barrow hbar"><span>${ehEsc(name)}</span><div class="meter"><div style="width:${Math.max(Math.min(share, 1) * 100, 0.5).toFixed(1)}%;background:${colour}"></div></div><span><b>${ehEsc(value)}</b>${extra ? ` <i>${ehEsc(extra)}</i>` : ''}</span></div>`;

// ---------- live flow: grid → home → what draws the most (and the battery there is)
export const ehHomeFlow = (p) => {
  const d = p._data;
  const H = d.home;
  const t = H.tariff;
  const styles = ehHomeStyles(p);
  // A meter known by its statistics tells nothing of now: only the measured devices do.
  const known = !H.published || (d.live.load_kw ?? d.live.grid_kw) != null;
  const load = d.live.load_kw ?? d.live.grid_kw ?? (known ? 0 : (d.consumers || []).reduce((a, c) => a + Math.max(c.kw || 0, 0), 0));
  const grid = d.live.grid_kw ?? load;
  const fleet = d.batteries.fleet;
  const batt = d.live.battery_kw || 0;
  const measured = (d.consumers || []).filter((c) => c.kw > 0.005);
  const left = Math.max(load - measured.reduce((a, c) => a + c.kw, 0), 0);
  const standby = Math.min((H.standby?.rest_w || 0) / 1000, left);
  const rows = [...measured.map((c) => ({ key: c.key, kw: c.kw, kwh: c.kwh })), { key: 'standby', kw: standby }].filter((r) => r.kw > 0.005).sort((a, b) => b.kw - a.kw);
  // Four nodes at most: the fourth gathers what does not fit.
  const shown = rows.slice(0, known && (rows.length > 4 || left - standby > 0.005) ? 3 : 4);
  const rest = Math.max(load - shown.reduce((a, r) => a + r.kw, 0), 0);
  if (known && rest > 0.005) shown.push({ key: 'rest', kw: rest });
  const today = H.ranking.today;
  const kwhOf = (key) => today.find((r) => r.key === key)?.kwh;
  const sub = (r) => {
    const kwh = r.key === 'rest' ? null : (r.kwh ?? kwhOf(r.key));
    return kwh != null ? `${p._kwh(kwh)} ${p._t('today')}` : '';
  };
  const gridName = `${p._t('grid')}${t.price != null ? ` · ${p._eur(t.price, 4)}/kWh` : ''}`;
  const turn = t.next ? p._t(t.next.off ? 'hv.offpeak_in' : 'hv.peak_in', { v: ehDelay(p, t.next.minutes) }) : '';
  const gridValue = known ? `${p._num(Math.abs(grid) * 1000, 0)} ${H.unit}` : '–';
  const homeValue = known ? p._kw(load) : '–';
  const gridSub = turn || ehOfKva(p, H);
  const homeSub = [H.published ? '' : `${p._kwh(H.today.kwh)} ${p._t('today')}`, H.eur_per_hour != null ? p._t('hv.per_hour', { v: p._eur(H.eur_per_hour) }) : ''].filter(Boolean).join(' · ');
  const gridColour = t.off == null ? EH_BLUE : t.off ? EH_OFFPEAK : EH_PEAK;
  const level = p._pct(fleet?.soc != null ? fleet.soc / 100 : null);
  const items = p._data.batteries.items || [];
  const unread = items.length && items.every((b) => b.power_kw == null);
  const battState = unread ? '–' : p._t(batt > 0.05 ? 'charging' : batt < -0.05 ? 'discharging' : 'idle');

  // Wide drawing
  const node = (x, y, w, icon, c, label, value, line, small) => `<foreignObject x="${x}" y="${y}" width="${w}" height="${small ? 58 : 64}"><div xmlns="http://www.w3.org/1999/xhtml" class="node ${small ? 'cnode' : ''}" title="${ehEsc(label)}"><div class="pa" style="background:color-mix(in srgb, ${c} 18%, transparent);color:${c}">${ehIcon(icon, small ? 15 : 18)}</div><div class="tt"><div class="t1">${ehEsc(label)}</div><div class="t2">${ehEsc(value)}</div>${line ? `<div class="t3 ckwh">${ehEsc(line)}</div>` : ''}</div></div></foreignObject>`;
  const gx = fleet ? 10 : 100;
  const hx = fleet ? 245 : 370;
  const mid = hx + 105;
  let o = `<svg class="flow" viewBox="0 0 680 ${shown.length ? 172 : 84}" role="img" aria-label="${ehEsc(p._t('energy_flow'))}">`;
  o += ehFlowLink(`M${gx + 190} 40 L${hx} 40`, known ? grid : 0, gridColour, grid < 0);
  if (fleet) o += ehFlowLink(`M${hx + 210} 40 L490 40`, batt, EH_TEAL, batt < 0);
  const mw = 156;
  const step = mw + 12;
  const start = 340 - (shown.length * step - 12) / 2;
  shown.forEach((r, i) => {
    const cx = start + i * step + mw / 2;
    o += ehFlowLink(`M${mid} 72 C${mid} 96 ${cx} 84 ${cx} 108`, r.kw, styles[r.key].color);
  });
  o += node(gx, 8, 190, 'transmission-tower', gridColour, gridName, gridValue, gridSub);
  o += node(hx, 8, 210, 'home-lightning-bolt-outline', EH_OK, p._t('home'), homeValue, homeSub);
  if (fleet) o += node(490, 8, 180, 'battery-charging', EH_TEAL, `${p._t('battery')} · ${battState}`, level, p._kw(unread ? null : batt));
  shown.forEach((r, i) => {
    o += node(start + i * step, 108, mw, styles[r.key].icon, styles[r.key].color, styles[r.key].name, p._kw(r.kw), sub(r), true);
  });
  o += '</svg>';

  // Portrait: the grid, the home, then the consumers two per row
  const width = 360;
  const fit = p._portraitWidth ? width / p._portraitWidth : 1;
  const cx = width / 2;
  const boxes = [];
  let lines = ehStretchedLink(`M${cx} 90 L${cx} 124`, known ? grid : 0, gridColour, grid < 0, fit);
  const top = { x: 60, y: 4, w: 240, h: 86 };
  boxes.push(ehPortraitCard(width, top, 'transmission-tower', gridColour, gridName, gridValue, `<div class="fp-meta">${ehEsc(gridSub)}</div>`));
  const home = { ...top, y: 124 };
  boxes.push(ehPortraitCard(width, home, 'home-lightning-bolt-outline', EH_OK, p._t('home'), homeValue, `<div class="fp-meta">${ehEsc(homeSub)}</div>`));
  const all = [...shown.map((r) => ({ ...styles[r.key], kw: r.kw, value: p._kw(r.kw), line: sub(r) })), ...(fleet ? [{ color: EH_TEAL, icon: 'battery-charging', name: `${p._t('battery')} · ${battState}`, kw: Math.abs(batt), back: batt < 0, value: level, line: p._kw(unread ? null : batt) }] : [])];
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

/** The day the tiles show: today, or the last one its meter published when it is known by statistics only. */
export const ehDayShown = (p, H) => {
  const last = H.today.kwh == null ? H.published : null;
  if (!last?.d) return [p._t('periods.today'), H.today];
  return [p._t('mt.read_on', { d: ehDate(p, last.d, { day: 'numeric', month: 'short' }) }), last];
};

const ehHomeTiles = (p) => {
  const H = p._data.home;
  const { month, standby, tariff, offer } = H;
  const [label, today] = ehDayShown(p, H);
  const off = today.off_share != null ? p._t('hv.with_offpeak', { a: p._kwh(today.kwh), b: p._pct(today.off_share) }) : p._kwh(today.kwh);
  const tiles = [tariff.known ? ehStat(label, p._eur(today.eur), off) : ehStat(label, p._kwh(today.kwh), H.avg_day_kwh != null ? p._t('hv.average', { v: p._kwh(H.avg_day_kwh) }) : '')];
  if (month) {
    const [gap, colour] = ehBudgetGap(p, month);
    tiles.push(ehStat(p._t('hv.month_end'), p._eur(month.projected, 0), month.projected == null ? p._t('hv.month_learning', { n: month.needed }) : gap || p._t('hv.spent_so_far', { v: p._eur(month.spent, 0) }), colour));
  }
  if (standby || !H.published) tiles.push(ehStat(p._t('hv.standby'), standby ? p._w(standby.w) : '–', !standby ? p._t('hv.standby_learning') : standby.eur_month != null ? p._t('hv.per_month', { v: p._eur(standby.eur_month, 0) }) : p._t('hv.of_a_day', { v: p._pct(standby.share) })));
  if (tariff.tomorrow) {
    const { color, price } = tariff.tomorrow;
    tiles.push(ehStat(p._t(offer.kind === 'tempo' ? 'hv.tempo_tomorrow' : 'hv.tomorrow'), color ? p._t(`hv.colour.${color}`) : '–', color ? p._t('hv.at_peak', { v: p._eur(price, 4) }) : p._t('hv.not_announced'), EH_SCARCE.includes(color) || color === 'sobriety' ? EH_RED : ''));
  } else if (today.peak_kw != null) {
    tiles.push(ehStat(p._t('hv.max_power'), `${p._num(today.peak_kw, 1)} k${H.unit}`, ehOfKva(p, H)));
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

export const ehSegments = (p) => `<div class="seg">${['today', '7d', '30d', '12m'].map((k) => `<button class="${p._period === k ? 'on' : ''}" data-period="${k}">${ehEsc(p._t(`periods.${k}`))}</button>`).join('')}</div>`;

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
  // Today stays empty with a meter published late: the week first, until a period is chosen.
  if (H.published && H.today.kwh == null && !p._periodChosen) p._period = '7d';
  const rows = H.ranking[p._period] || H.ranking.today;
  const kwh = rows.reduce((a, r) => a + (r.kwh || 0), 0);
  return `${ehMoment(p, ehAdviceText(p))}${ehAppliances(p)}${p._flowCard(ehHomeFlow)}${ehHomeTiles(p)}${ehLookAt(p)}${ehDaySection(p)}${ehRankingBox(p, p._t('hv.draws'), rows, `${p._t(`periods.${p._period}`)} · ${p._kwh(kwh)}`)}`;
};

// Shared tabs also work alongside the solar overview without changing the type of home.
export const ehHousehold = (p) => p._data.home ?? p._data.household;

// ---------- Consumption
const ehHeatmap = (p) => {
  const heat = ehHousehold(p).heat;
  const title = p._t('hv.hourly');
  const values = heat.flatMap(([,hours])=>hours).filter(Number.isFinite);
  if (!values.length) return p._box(title,'',`<div class="hint">${ehEsc(p._t('no_data'))}</div>`);
  const max = Math.max(...values);
  const date = d=>ehDate(p,d,{day:'numeric',month:'short'});
  const range = heat.length===1 ? date(heat[0][0]) : `${date(heat[0][0])} – ${date(heat.at(-1)[0])}`;
  const today = p._data.generated.slice(0,10);
  const hour = Math.floor(p._minute(Date.parse(p._data.generated)/1000)/60);
  const energy = v=>`${p._num(v,v>0 && v<.01?3:2)} kWh`;
  const hours = [];
  const count = values.length;
  const saved = heat.flatMap(([d,slots])=>slots.map((v,h)=>Number.isFinite(v)?`${d}/${h}`:null)).filter(Boolean).indexOf(p._coSlot);
  const picked = saved<0?count-1:saved;
  const rows = heat.map(([d,slots])=>{
    const day = ehDate(p,d,{weekday:'short'});
    const cells = slots.map((v,h)=>{
      if (!Number.isFinite(v)) return '<i class="none" aria-hidden="true"></i>';
      const time = `${day} ${date(d)} · ${ehHour(p,h)} – ${ehHour(p,h+1)}`;
      const value = energy(v);
      const partial = d===today && h===hour;
      const key = `${d}/${h}`;
      const text = `${time} · ${value}${partial?' · '+p._t('st.partial'):''}`;
      const intensity = Math.round(10+90*(max>0?v/max:0));
      const index = hours.push({key,time,value,partial})-1;
      return `<button data-slot="${index}" aria-label="${ehEsc(text)}" title="${ehEsc(text)}" style="--level:${intensity}%" tabindex="${index===picked?0:-1}"${index===picked?' aria-pressed="true"':''}></button>`;
    });
    return `<span>${ehEsc(day)}</span>${cells.join('')}`;
  });
  p._coHours = hours;
  p._coIndex = picked;
  const now = hours[picked];
  const axis = Array.from({length:24},(_,h)=>`<em>${h%4?'':h}</em>`).join('');
  const legend = `<div class="co-scale"><span>0 kWh</span><i></i><span>${ehEsc(energy(max))}</span></div>`;
  const step = (by,name,sign)=>`<button data-co-step="${by}" aria-label="${ehEsc(p._t(name))}"${hours[picked+by]?'':' disabled'}>${sign}</button>`;
  return p._box(title,range,`<div class="heat co-heat" role="group" aria-label="${ehEsc(title)}">${rows.join('')}<span></span>${axis}</div>
    ${legend}<div class="co-cursor">${step(-1,'st.older','‹')}<div role="status"><span>${ehEsc(now.time)}</span><b>${ehEsc(now.value+(now.partial?` · ${p._t('st.partial')}`:''))}</b></div>${step(1,'st.newer','›')}</div>`);
};

export const ehBindConsumption = (p,root) => {
  for (const el of root.querySelectorAll('[data-co-inside]')) {
    rcOn(el, 'click', () => {
      // Each line on its own: closing another one above would move the page under the finger in Safari.
      const key = el.dataset.coInside;
      p._coInside ??= new Set();
      if (!p._coInside.delete(key)) p._coInside.add(key);
      p._render();
    });
  }
  rcOn(root.querySelector('[data-co-period]'), 'change',e=>{
    p._coPeriod = e.target.value;
    p._render();
    root.querySelector('[data-co-period]')?.focus({preventScroll:true});
  });
  const grid = root.querySelector('.co-heat');
  if (!grid) return;
  const cells = [...grid.querySelectorAll('[data-slot]')];
  const info = root.querySelector('.co-cursor [role=status]');
  const steps = [...root.querySelectorAll('[data-co-step]')];
  const hours = p._coHours;
  let index = p._coIndex;
  const show = (next,focus=false)=>{
    if (!cells[next]) return;
    cells[index].tabIndex = -1;
    cells[index].removeAttribute('aria-pressed');
    index = next;
    const item = hours[index];
    p._coSlot = item.key;
    cells[index].tabIndex = 0;
    cells[index].setAttribute('aria-pressed','true');
    info.firstElementChild.textContent = item.time;
    info.lastElementChild.textContent = item.value+(item.partial?` · ${p._t('st.partial')}`:'');
    for (const step of steps) step.disabled = !cells[index+Number(step.dataset.coStep)];
    if (focus) cells[index].focus({preventScroll:true});
  };
  // One listener for the 168 hours.
  rcOn(grid, 'click',e=>{
    const cell = e.target.closest('[data-slot]');
    if (cell) show(Number(cell.dataset.slot));
  });
  for (const step of steps) rcOn(step, 'click',()=>show(index+Number(step.dataset.coStep)));
  rcOn(grid, 'keydown',e=>{
    const moves = {ArrowLeft:index-1,ArrowRight:index+1,Home:0,End:cells.length-1};
    let next = moves[e.key];
    if (e.key==='ArrowUp' || e.key==='ArrowDown') {
      const slot = hours[index].key.split('/')[1];
      const by = e.key==='ArrowUp'?-1:1;
      next = index+by;
      while (hours[next] && !hours[next].key.endsWith('/'+slot)) next+=by;
    } else if (!Number.isInteger(next)) return;
    e.preventDefault();
    show(next,true);
  });
};

const ehStandbyBoxes = (p) => {
  const s = ehHousehold(p).standby;
  // Never known without a reading of the moment.
  if (!s && ehHousehold(p).published) return '';
  if (!s) return p._box(p._t('hv.standby'), '', `<div class="hint">${ehEsc(p._t('hv.standby_learning'))}</div>`);
  const ratio = s.w>0 ? Math.min(1,s.rest_w/s.w) : null;
  const rows = s.items.map(i=>`<span>${ehEsc(ehDisplayName(p,i.name))} <b>${ehEsc(p._w(i.w))}</b></span>`).join('');
  const top = Math.max(...s.nights.map(([, w]) => w), 1);
  const since = s.rise?.since;
  const bars = s.nights.map(([d, w]) => `<i style="height:${((w / top) * 100).toFixed(1)}%;background:color-mix(in srgb, ${EH_VIOLET} ${since && d >= since ? 100 : 50}%, var(--card-background-color))" title="${ehEsc(`${ehDate(p, d, { day: 'numeric', month: 'short' })} · ${p._w(w)}`)}"></i>`).join('');
  const note = s.rise
    ? `${p._t('hv.standby_higher', { d: ehDate(p, since, { day: 'numeric', month: 'long' }), a: p._w(s.rise.after), b: p._w(s.rise.before) })}${s.rise.name ? ` ${p._t('hv.to_check', { v: s.rise.name })}` : ''}`
    : s.nights.length < 10 ? p._t('learning', { d: s.nights.length, n: 10 }) : p._t('hv.standby_steady');
  const history = s.nights.length ? `<details data-ui-open="co-nights"${p._uiOpen?.has('co-nights')?' open':''}>
    <summary>${ehEsc(p._t('hv.nights'))}</summary><div class="nights">${bars}</div>
    <div class="co-dates">${[s.nights[0],s.nights.at(-1)].map(([d,w])=>`<span>${ehEsc(ehDate(p,d,{day:'numeric',month:'short'}))} · ${ehEsc(p._w(w))}</span>`).join('')}</div>
    <div class="hint">${ehEsc(p._t('hv.standby_hint',{v:p._w(s.w)}))}${s.share!=null?' · '+ehEsc(p._t('hv.of_a_day',{v:p._pct(s.share)})):''}</div></details>` : '';
  return `<section class="box co-standby"><div class="hd"><h3>${ehEsc(p._t('hv.standby'))}</h3><strong>${ehEsc(p._w(s.w))}</strong></div>
    <div class="co-rest"><span>${ehEsc(p._t('hv.unmeasured'))}</span><b>${ehEsc(p._w(s.rest_w))}${ratio==null?'':' · '+p._pct(ratio)}</b></div>
    <div class="co-line"><i style="width:${(ratio??0)*100}%;background:${EH_VIOLET}"></i></div>
    <div class="co-devices">${rows}</div><div class="hint${s.rise?' co-rise':''}">${ehEsc(note)}</div>${history}</section>`;
};

const ehConsumptionRanking = p=>{
  const ranking = ehHousehold(p).ranking;
  const keys = ['today','7d','30d','12m'].filter(k=>Array.isArray(ranking[k]));
  const period = keys.includes(p._coPeriod)?p._coPeriod:keys[0];
  const options = keys.map(k=>`<option value="${k}"${period===k?' selected':''}>${ehEsc(p._t(`periods.${k}`))}</option>`).join('');
  const rows = (ranking[period]||[]).filter(r=>Number.isFinite(r.kwh));
  const styles = ehHomeStyles(p);
  const style = r=>styles[r.key] || {...styles.rest,name:r.name?ehDisplayName(p,r.name):styles.rest.name};
  const max = Math.max(.01,...rows.map(r=>r.kwh));
  const title = p._t('hv.draws');
  // Without anything but the grid, a share of 0 % on each line says nothing.
  const solar = rows.some(r=>r.solar_share > 0);
  const list = rows.map(r=>{
    const {color,icon,name} = style(r);
    const amount = `${p._num(r.kwh,r.kwh<1?2:1)} kWh`;
    const cost = r.eur==null?'':`<span>${ehEsc(p._eur(r.eur))}</span>`;
    const inside = r.inside || [];
    const open = !!p._coInside?.has(r.key);
    const button = inside.length ? `<button class="co-open${open ? ' on' : ''}" data-co-inside="${ehEsc(r.key)}" aria-expanded="${open}" aria-label="${ehEsc(p._t('inside', { name }))}">${ehIcon('chevron-right',18)}</button>` : '';
    const sun = (v, before = '') => v == null ? '' : `${before}<span class="csun" title="${ehEsc(p._t('solar_share', { v: p._pct(v) }))}">${ehIcon('white-balance-sunny',11)}${ehEsc(p._pct(v))}</span>`;
    const bar = (kwh, faint = '') => `<div class="co-line"><i style="width:${Math.min(100,100*kwh/max)}%;background:${color}${faint}"></i></div>`;
    const devices = inside.map(x=>`<div class="co-item"><div class="co-name"><b>${ehEsc(ehDisplayName(p,x.name))}</b></div>
      <div class="co-value"><b>${ehEsc(p._kwh(x.kwh))}</b>${x.eur==null?'':`<span>${ehEsc(p._eur(x.eur))}</span>`}</div>
      ${bar(x.kwh,';opacity:.55')}<span class="co-share">${solar ? sun(x.solar_share) : ''}</span></div>`).join('');
    return `<div class="co-item" data-key="${ehEsc(r.key)}"><div class="co-name"><span class="pa" style="${ehTint(color)}">${ehIcon(icon,16)}</span><b>${ehEsc(name)}</b>${button}</div>
      <div class="co-value"><b>${ehEsc(amount)}</b>${cost}</div>
      ${bar(r.kwh)}
      <span class="co-share">${ehEsc(p._pct(r.share,1))}${solar ? sun(r.solar_share,' · ') : ''}</span></div>${open && devices ? `<div class="co-inside" data-key="in:${ehEsc(r.key)}" style="border-color:${color}">${devices}</div>` : ''}`;
  }).join('');
  const top = rows.filter(r=>r.key!=='rest' && Number.isFinite(r.share)).slice(0,2);
  const insight = top.length===2 ? `<div class="co-insight">${ehIcon('chart-bar',18)}<span>${ehEsc(top.map(r=>style(r).name).join(' + '))} · <b>${p._pct(top[0].share+top[1].share,1)}</b></span></div>`:'';
  return `<section class="box co-ranking${solar ? ' sun' : ''}"><div class="hd"><h3>${ehEsc(title)}</h3>${keys.length?`<select data-co-period aria-label="${ehEsc(title)}">${options}</select>`:''}</div>
    <div class="co-list">${list||`<div class="hint">${ehEsc(p._t('no_data'))}</div>`}</div>${insight}</section>`;
};

export const ehHomeConsumption = (p) => {
  const H = ehHousehold(p);
  const { today } = H;
  const [label, shown] = ehDayShown(p, H);
  const title = `${p._t('role.grid_import_energy')} · ${shown === today ? p._t('today') : label}`;
  const peak = today.peak_at?p._time(Date.parse(today.peak_at)/1000):'';
  const average = ehStat(p._t('hv.average_30'),p._kwh(H.avg_day_kwh),p._t('hv.a_day'));
  const power = ehStat(p._t('hv.max_power'),today.peak_kw!=null?`${p._num(today.peak_kw,1)} k${H.unit}`:'–',peak);
  const contract = ehNoContract(H) ? ehStat(p._t('contract'),'–',p._t('own_price')) : ehStat(p._t('contract'),H.kva!=null?`${p._num(H.kva,H.kva%1?1:0)} kVA`:'–',H.kva_assumed?p._t('assumed'):'');
  return `<div class="co-layout"><div class="ui-side"><section class="box co-hero">
    <div class="ui-feature"><div><h3><span class="pa" style="${ehTint(EH_BLUE)}">${ehIcon('transmission-tower',17)}</span>${ehEsc(title)}</h3>
    <strong>${ehMeasure(p._kwh(shown.kwh))}</strong><div class="hint">${shown.eur!=null?ehEsc(p._eur(shown.eur)):''}</div></div>${ehIllustration(p,'consumption')}</div>
    <div class="kpis n3">${average}${power}${contract}</div></section>
    ${ehHeatmap(p)}${ehStandbyBoxes(p)}</div>${ehConsumptionRanking(p)}</div>`;
};

// ---------- Budget
const ehGauge = (p, m) => {
  const amount = `<div class="bd-amount"><strong>${ehMeasure(p._eur(m.spent, 0))}</strong><span class="hint">${ehEsc(p._t('hv.spent'))}</span></div>`;
  if (!m.budget) return amount;
  const max = Math.max(m.budget, m.projected || 0, m.spent);
  const point = (share, r) => {
    const a = Math.PI * (1 - Math.min(share, 1));
    return `${(170 + r * Math.cos(a)).toFixed(1)} ${(150 - r * Math.sin(a)).toFixed(1)}`;
  };
  const arc = (v, c) => v > 0 ? `<path d="M${point(0, 120)}A120 120 0 0 1 ${point(v / max, 120)}" fill="none" stroke="${c}" stroke-linecap="round" stroke-width="19"/>` : '';
  const mark = `<path d="M${point(m.budget / max, 104)}L${point(m.budget / max, 136)}" stroke="var(--ink)" stroke-width="3"/>`;
  return `<div class="bd-dial"><svg aria-hidden="true" viewBox="30 14 280 150">${arc(max, 'var(--soft)')}${arc(m.projected, 'color-mix(in srgb,var(--sun) 36%,var(--surface))')}${arc(m.spent, m.spent > m.budget ? EH_RED : EH_SPENT)}${mark}</svg>${amount}</div>`;
};

const ehMonthCurve = (p, m) => {
  if (!m.points.length) return `<div class="hint">${ehEsc(p._t('no_data'))}</div>`;
  const narrow = p._isNarrow();
  const W = narrow ? 360 : 640;
  const x0 = 34;
  const max = Math.max(m.budget || 0, m.projected || 0, m.spent, 1) * 1.12;
  const X = (day) => x0 + ((day - 1) / (m.days - 1)) * (W - 12 - x0);
  const Y = (v) => 180 - (v / max) * 165;
  const line = m.points.map(([d, v]) => `${X(d).toFixed(1)} ${Y(v).toFixed(1)}`).join('L');
  const [today, spent] = m.points[m.points.length - 1];
  let o = ehKwhAxis(p, max, x0, W - 12, Y);
  if (m.budget) o += `<path d="M${x0} ${Y(m.budget).toFixed(1)}H${W - 12}" stroke="${EH_RED}" stroke-width="1.3" stroke-dasharray="5 4"/>`;
  o += `<path d="M${line}L${X(today).toFixed(1)} 180L${x0} 180Z" fill="${EH_SPENT}" fill-opacity=".14"/><path d="M${line}" fill="none" stroke="${EH_SPENT}" stroke-width="2.2"/>`;
  if (m.projected != null) o += `<path d="M${X(today).toFixed(1)} ${Y(spent).toFixed(1)}L${X(m.days).toFixed(1)} ${Y(m.projected).toFixed(1)}" stroke="${EH_SPENT}" stroke-width="2.2" stroke-dasharray="6 5"/><circle cx="${X(m.days)}" cy="${Y(m.projected)}" r="4" fill="var(--surface)" stroke="${EH_SPENT}" stroke-width="2"/>`;
  o += `<circle cx="${X(today).toFixed(1)}" cy="${Y(spent).toFixed(1)}" r="4.5" fill="${EH_SPENT}" stroke="var(--card-background-color)" stroke-width="2"/>`;
  // The day of the calendar under each: the bill's month may start on another one than the 1st.
  const first = p._data.billing?.first ?? `${p._data.generated.slice(0, 7)}-01`;
  const date = d => new Date(Date.parse(`${first}T12:00Z`) + (d - 1) * 86400000);
  for (const d of [1, 8, 15, 22, m.days]) o += `<text class="svgt" x="${X(d).toFixed(1)}" y="194" text-anchor="middle">${date(d).getUTCDate()}</text>`;
  const points = m.points.map(([d, v]) => ({
    x: X(d), dots: [[Y(v), EH_SPENT]],
    text: `${date(d).toLocaleDateString(p._locale, { timeZone: 'UTC', day: 'numeric', month: 'long' })} · ${p._t('hv.spent_so_far', { v: p._eur(v) })}`,
  }));
  const initial = points.length - 1;
  if (m.projected != null && today < m.days) points.push({
    x: X(m.days), dots: [[Y(m.projected), EH_SPENT]],
    text: `${date(m.days).toLocaleDateString(p._locale, { timeZone: 'UTC', day: 'numeric', month: 'long' })} · ${p._t('mt.expected_v', { v: p._eur(m.projected) })}`,
  });
  const limit = m.budget ? `<span class="bd-cap">${ehEsc(p._t('hv.budget_line', { v: p._eur(m.budget, 0) }))}</span>` : '';
  const forecast = m.projected != null ? `<span class="bd-projected">${ehEsc(p._t('mt.expected_v', { v: p._eur(m.projected, 0) }))}</span>` : '';
  return `<div class="bd-key hint">${forecast}${limit}</div>${ehBudgetChart(p, 'month', p._t('hv.month_spend'), W, 198, o, points, initial)}`;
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
  const known = { simulator: true, report, contracts: p._data.contracts };
  const view = known[p._budgetView] ? p._budgetView : 'month';
  const nav = ehSubtabs(p._t('tabs.budget'), [
    ['budget', 'month', 'calendar-month', ehThisMonth(p), view === 'month'],
    ...ehContractsTab(p, view),
    ...(report ? [['budget', 'report', 'file-document-outline', p._t('mt.report'), view === 'report']] : []),
    ehSimTab(p, view),
  ]);
  if (view === 'simulator') return `${nav}${ehSimulator(p)}`;
  if (view === 'report') return `${nav}${ehReport(p)}`;
  if (view === 'contracts') return `${nav}${ehContracts(p)}`;
  return nav + ehInvoices(p, ehAllEnergies(p)) + ehElectricityBudget(p);
};

const ehElectricityBudget = (p) => {
  const H = ehHousehold(p);
  const m = H.month;
  if (!m) return `${p._box(p._t('tabs.budget'), '', `<div class="hint">${ehEsc(p._t('hv.no_tariff'))}</div>${p._snip('energy_hub:\n  budget: 120\n  tariff:\n    contract: hphc\n    kva: 6\n    offpeak: "22:00-06:00"\n')}`)}${p._comparator()}`;
  const included = p._t(m.subscription != null ? 'hv.sub_included' : 'hv.sub_unknown');
  const month = ehCurrentMonth(p);
  const right = m.budget ? ehStat(p._t('hv.left_per_day'), p._eur(m.left_per_day)) : H.month_off_share != null ? ehStat(p._t('hv.offpeak_month'), p._pct(H.month_off_share)) : '';
  const snip = m.budget ? '' : `<details data-ui-open="bd-setup"${p._uiOpen?.has('bd-setup') ? ' open' : ''}><summary>${ehEsc(p._t('hv.no_budget'))}</summary>${p._snip('energy_hub:\n  budget: 120\n')}</details>`;
  const title = [p._t('hv.meter.electricity'), p._data.household && p._t('role.grid_import_energy')].filter(Boolean).join(' · ');
  const expected = ehStat(p._t('hv.month_end'), p._eur(m.projected, 0), m.projected == null ? p._t('hv.month_learning', { n: m.needed }) : '');
  const limit = m.budget ? p._t('mt.of_budget', { a: p._pct(m.spent / m.budget), b: p._eur(m.budget, 0) }) : '';
  const card = `${ehGauge(p, m)}${limit ? `<div class="hint bd-share">${ehEsc(limit)}</div>` : ''}<div class="bd-values">${expected}${right}</div>${ehBudgetStatus(p, m.spent, m.projected, m.budget)}${snip}`;
  return `<div class="monthrow bd-electric">${p._box(title, month, card)}${p._box(p._t('hv.month_spend'), included, ehMonthCurve(p, m))}</div>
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

// What the supplier counted beside the sum of the days it published: a day still missing shows as a difference.
const ehMeterAudit = (p, s, official) => {
  if (!official || !s) return '';
  const month = p._data.generated.slice(0,7);
  const [y,m] = ehParts(ehDayOf(`${month}-01`));
  const row = (label, start, value) => {
    if (value == null || start > s.last) return '';
    const sum = ehTotal(s,ehRange(start,s.last),s.used);
    const delta = sum == null ? null : Math.round((sum - value) * 1000);
    const volume = v => v == null ? '–' : p._num(v,3);
    return `<span>${ehEsc(label)}</span><b>${volume(value)}</b><span>${volume(sum)}</span><span>${delta == null ? '–' : `${delta > 0 ? '+' : ''}${p._num(delta,0)} L`}</span>`;
  };
  const rows = row(ehMonthName(p,month,{month:'short'}),ehDayAt(y,m,1),official.month) + row(y,ehDayAt(y,0,1),official.year);
  return rows ? `<div class="mc-audit"><span>m³</span><span>${ehEsc(official.name)}</span><span>${ehEsc(p._t('ui.readings'))}</span><span>${ehEsc(p._t('ui.gap'))}</span>${rows}</div>` : '';
};

const ehElectricHistory = (p, m) => {
  const H = ehHousehold(p);
  const periods = { ...H.periods, '14d': m.days.map(([d,kwh]) => ({d,kwh,eur:H.periods?.['30d']?.find(r => r.d === d)?.eur})) };
  const options = ['7d','14d','30d','12m'].filter(k => periods[k]?.length);
  if (!options.length) return '';
  const key = options.includes(p._mcPeriod) ? p._mcPeriod : null;
  const today = p._data.generated.slice(0,10);
  const now = ehDayOf(today);
  const span = key ? (key==='12m'?'year':key==='7d'?'week':'month') : p._mcSpan || 'week';
  const monthly = span==='year';
  const rows = periods[key || (monthly?'12m':'30d')] || (monthly?[]:periods['14d']);
  const byDay = new Map(rows.map(r=>[ehDayOf(monthly?`${r.d}-01`:r.d),r]));
  const first = Math.min(...byDay.keys());
  const w = ehCalendarWindow(now,span,key?0:p._mcBack || 0);
  if (key) Object.assign(w,{from:first,to:Math.max(...byDay.keys()),rolling:true});
  w.older = !key && w.from>first;
  const dates = key ? [...byDay.keys()] : monthly ? Array.from({length:12},(_,i)=>ehDayAt(ehParts(w.from)[0],i,1)) : ehRange(w.from,w.to);
  const bars = dates.map(at=>{
    const r = byDay.get(at);
    return {at,used:r?.kwh,eur:r?.eur,partial:!!r && today.startsWith(r.d),missing:at>=first && at<=now && r?.kwh==null};
  });
  const canPrice = rows.some(r => r.eur != null);
  const money = !!(canPrice && p._mcMoney);
  const state = { eur: money, day:p._mcDay };
  const label = ehEsc(p._t('ui.rolling'));
  const choices = options.map(k=>`<option value="${k}"${key===k?' selected':''}>${ehEsc(k==='14d'?p._t('ui.days',{n:14}):p._t(`periods.${k}`))}</option>`).join('');
  const menu = `<label class="mc-rolling${key?' on':''}" title="${label}">${ehIcon('calendar-month',17)}<select data-mc-rolling aria-label="${label}"><option disabled value=""${key?'':' selected'}>${label}</option>${choices}</select></label>`;
  const tools = ehMeterControls(p,w,'kWh',canPrice,money,menu);
  const date = b => ehSpell(p,b.at,monthly ? {month:'short',year:'numeric'} : {day:'numeric',month:'short'});
  const sum = what => {
    const known = bars.filter(b => b.used != null);
    return known.length && known.every(b => b[what] != null) ? ehSum(known.map(b => b[what])) : null;
  };
  const energy = v => v == null ? '–' : `${p._num(v,2)} kWh`;
  const cost = v => v == null ? '–' : p._eur(v);
  const selected = bars.find(b => b.at === state.day) || bars.filter(b => b.used != null).at(-1);
  const detail = selected ? `<div class="readout" role="status"><b>${ehEsc(date(selected))}</b><strong>${ehEsc(energy(selected.used))}</strong>${selected.eur == null ? '' : ehEsc(cost(selected.eur))}${selected.partial ? ` · ${ehEsc(p._t('st.partial'))}` : ''}</div>` : '';
  const chart = ehStatChart(p,{kind:'electricity',unit:'kWh',eur:canPrice || null},{span,bars},state);
  // Older days than the ones kept are neither drawn nor missing: the sum is only that of a part of the period.
  const partial = dates[0]<first || bars.some(b=>b.partial || b.missing || (money && b.used!=null && b.eur==null));
  return `<div class="mc-history">${tools}
    <div class="mc-total"><strong>${ehMeasure(money ? cost(sum('eur')) : energy(sum('used')))}</strong>${canPrice ? `<span>${ehEsc(money ? energy(sum('used')) : cost(sum('eur')))}</span>` : ''}${partial?`<span class="mc-change">${ehEsc(p._t('st.partial'))}</span>`:''}</div>
    ${chart}${detail}${canPrice ? `<div class="hint">${ehEsc(p._t('mt.energy_cost'))}</div>` : ''}</div>`;
};

const ehTariffStrip = (p,H) => {
  const t = H.tariff;
  const price = rate => rate == null ? '' : `${p._eur(rate,4)}/kWh`;
  const bands = t.bands || [];
  if (!bands.length || bands.every(b => b.off == null)) return `<div class="hint">${ehEsc(price(t.price) || p._t('hv.no_tariff'))}</div>`;
  const now = p._minute(Date.parse(p._data.generated)/1000);
  const active = bands.findIndex(b => now >= b.start && now < b.end);
  const index = p._mcDate === p._data.generated.slice(0,10) && bands[p._mcBand] ? p._mcBand : active;
  const first = bands[0], last = bands.at(-1);
  const overnight = first !== last && first.off === last.off && first.price === last.price && first.color === last.color;
  const label = b => {
    const wrap = overnight && (b === first || b === last);
    const from = wrap ? last.start : b.start;
    const to = wrap ? first.end : b.end;
    const end = b === last && b === bands[active] && t.next?.minutes > 1440 - now ? ehClock(p,t.next.at) : p._hm(to);
    return [p._t(b.off ? 'hv.offpeak' : 'hv.peak'), `${p._hm(from)} – ${end}`, price(b.price)].filter(Boolean).join(' · ');
  };
  const segments = bands.map((b,i) => `<button class="${b.off ? 'low' : 'high'}" style="flex:${b.end-b.start}" data-mc-band="${i}" aria-label="${ehEsc(label(b))}" title="${ehEsc(label(b))}" aria-pressed="${i === index}"></button>`).join('');
  return `<div class="mc-rate"><div role="status">${ehEsc(bands[index] ? label(bands[index]) : price(t.price))}</div>
    <div class="mc-bands" style="--at:${now / 14.4}%">${segments}</div>
    <div class="mc-clock">${[0,6,12,18,24].map(h => `<span>${ehEsc(ehHour(p,h))}</span>`).join('')}</div></div>`;
};

export const ehBindMeters = (p,root) => {
  const on = (key, run) => {
    for (const el of root.querySelectorAll(`[data-mc-${key}]`)) {
      const value = el.getAttribute(`data-mc-${key}`);
      const pick = () => {
        run(value);
        p._render();
        const escSel = (v) => (globalThis.CSS?.escape ? CSS.escape(v) : String(v).replace(/["\\]/g, '\\$&'));
        root.querySelector(`[data-mc-${key}="${escSel(value)}"]`)?.focus({preventScroll:true});
      };
      rcOn(el, 'click',pick);
      if (key === 'day') rcOn(el, 'keydown', e => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(); }
      });
    }
  };
  rcOn(root.querySelector('[data-mc-rolling]'), 'change',e=>{
    p._mcPeriod = e.target.value;
    p._mcDay = null;
    p._mcBack = 0;
    p._render();
    root.querySelector('[data-mc-rolling]')?.focus({preventScroll:true});
  });
  on('span',v => { p._mcSpan = v; p._mcPeriod = null; p._mcBack = 0; p._mcDay = null; });
  on('step',v => {
    p._mcBack = Number(v) ? Math.max(0,(p._mcBack || 0)+Number(v)) : 0;
    p._mcPeriod = null;
    p._mcDay = null;
  });
  on('unit',v => { p._mcMoney = v === 'eur'; });
  on('day',v => { p._mcDay = Number(v); });
  on('band',v => {
    p._mcBand = p._mcBand === Number(v) ? null : Number(v);
    p._mcDate = p._data.generated.slice(0,10);
  });
};

// Two meters in a row: the home's, the one of the consumers between them, and what is sold (#160). Under its name, the
// price of now; under the cost of the month, the average of its kWh when it is another one (#172).
const ehMeterParts = (p, m) => {
  if (!m.parts?.length) return '';
  const names = { home: ['home_meter', EH_OK], after: ['after_meter', EH_BLUE], export: ['role.grid_export_energy', EH_AMBER] };
  const rows = m.parts.map(x=>{
    const [name,colour] = names[x.key];
    const hint = (text) => `<div class="hint">${ehEsc(text)}</div>`;
    const price = x.price == null ? '' : hint(`${p._eur(x.price,4)}${x.price_to == null ? '' : ` – ${p._eur(x.price_to,4)}`}/kWh`);
    const average = x.average == null ? '' : hint(p._t('st.average', { v: `${p._eur(x.average,4)}/kWh` }));
    return `<tr><th scope="row"><span style="color:${colour}">●</span> ${ehEsc(p._t(name))}${price}</th><td>${ehEsc(p._kwh(x.today))}</td><td>${ehEsc(p._kwh(x.month))}</td><td><b>${x.eur == null ? '–' : ehEsc(p._eur(x.eur))}</b>${average}</td></tr>`;
  }).join('');
  const head = ['mt.by_meter','periods.today','this_month','mt.energy_cost'].map(k=>`<th scope="col">${ehEsc(p._t(k))}</th>`).join('');
  return `<table class="mc-parts"><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table>`;
};

const ehMeterBox = (p, m) => {
  const [colour, icon] = EH_METER_COLOURS[m.kind];
  const electric = m.kind === 'electricity';
  const source = electric ? null : p._stats?.answer?.kinds.find(s => s.kind === m.kind);
  const official = m.supplier;
  const unit = m.unit || '';
  const amount = (v) => (v == null ? '–' : `${p._num(v, official ? 3 : v < 10 ? 2 : 1)} ${unit}`.trim());
  const [whole, decimals] = m.index == null ? ['–', ''] : [String(Math.floor(m.index)).padStart(6, '0').replace(/(\d{3})(\d{3})$/, '$1 $2'), unit === 'kWh' ? '' : `${p._num(m.index % 1, 2)}`.slice(1)];
  const water = m.kind === 'water' && unit === 'm³';
  const daily = v => water && v != null ? `${p._num(v * 1000,0)} L` : amount(v);
  const cell = (label, value) => `<div><div class="k1">${ehEsc(label)}</div><b>${ehEsc(value)}</b></div>`;
  // A supplier's statistics may have no index, and today is not published: the last day that is.
  const index = m.last && m.index == null ? '' : `<div class="index">${whole}<small>${decimals} ${ehEsc(unit)}</small></div>`;
  const last = m.last ? m.last[1] : m.today;
  const day = cell(m.last ? p._t('mt.read_on', { d: ehDate(p, m.last[0], { day: 'numeric', month: 'short' }) }) : p._t('periods.today'),
    daily(last));
  // Keep each button next to its provider when there are multiple contracts.
  const single = source?.sync?.length === 1;
  const button = single ? ehSync(p, source, p._stats, 'button') : '';
  const status = source ? ehSync(p, source, p._stats, single ? 'status' : 'all') : '';
  const cost = official ? official.cost : m.month_eur;
  const costLabel = official ? p._t('ui.estimated_cost') : p._t(electric ? 'mt.energy_cost' : 'hv.month_cost');
  const values = day + cell(official ? p._t('this_month') : ehThisMonth(p),amount(official?.month ?? m.month)) + (cost == null ? '' : cell(costLabel,p._eur(cost)));
  const series = source && ehPublishedSeries(p,source,p._stats.answer.today);
  const history = electric ? ehElectricHistory(p,m) : source ? ehStatistics(p,source) : '';
  const more = ehMeterMore(p,m.kind) + (series ? ehStatTiles(p,series) : '');
  const key = `meter-${m.kind}`;
  const details = more ? `<details data-ui-open="${key}"${p._uiOpen?.has(key) ? ' open' : ''}><summary>${ehEsc(p._t('st.title'))}</summary>${more}</details>` : '';
  const age = m.age == null ? '' : `<span class="hint">${ehEsc(p._t('last_seen', { v: m.age < 60 ? `${Math.round(m.age)} s` : ehDelay(p,Math.round(m.age/60)) }))}</span>`;
  return `<section class="box instrument mc-${m.kind}">
    <div class="hd"><h3 class="mname"><span class="pa" style="${ehTint(colour)}">${ehIcon(icon,19)}</span>${ehEsc(p._t(`hv.meter.${m.kind}`))}${official?.name ? ` · ${ehEsc(official.name)}` : ''}</h3>${button}${age}</div>
    ${index}<div class="mvals">${values}</div>${ehMeterParts(p,m)}${history}${ehMeterAudit(p,series,official)}${status}${details}${electric ? ehPowerBox(p) : ''}</section>`;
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
    out ? '' : ehOfKva(p, H),
  );
  const tiles = `<div class="kpis">${power}${ehStat(p._t('hv.max_power'), today.peak_kw != null ? `${p._num(today.peak_kw, 1)} k${H.unit}` : '–', today.peak_at ? p._time(Date.parse(today.peak_at) / 1000) : '')}${ehStat(p._t('hv.period'), period, t.next ? p._t('hv.until', { v: p._time(Date.parse(t.next.at) / 1000) }) : '')}${ehStat(p._t('contract'), H.offer ? H.offer.name.split(' · ').pop() : '–', ehNoContract(H) ? p._t('own_price') : `${H.kva} kVA${H.kva_assumed ? ` · ${p._t('assumed')}` : ''}`)}</div>`;
  const name = d.layout.meter || p._t('grid');
  const ratio = !out && grid != null && H.kva > 0 && !ehNoContract(H) ? grid / H.kva : null;
  const gauge = ratio == null ? '' : `<div class="mc-gauge">${ehStrip(ratio,ratio >= 1 ? EH_RED : ratio >= .8 ? EH_AMBER : EH_OK)}<b>${H.unit === 'VA' ? '' : '≈ '}${ehEsc(p._pct(ratio))}</b></div>`;
  const age = H.meter_age != null ? p._t('last_seen', { v: H.meter_age < 60 ? `${Math.round(H.meter_age)} s` : ehDelay(p, Math.round(H.meter_age / 60)) }) : '';
  const gridBox = `<section class="box mc-grid"><div><div class="hd"><h3 class="mname"><span class="pa" style="${ehTint(EH_BLUE)}">${ehIcon('transmission-tower',18)}</span>${ehEsc(name)}</h3><span class="hint">${ehEsc(age)}</span></div>${tiles}${gauge}</div>${ehTariffStrip(p,H)}</section>`;
  const load = d.utilities?.items?.length;
  const info = load && (p._stats?.error || !p._stats?.answer) ? `<div class="hint" role="status">${ehEsc(p._stats?.error || p._t('loading'))}</div>` : '';
  return `${ehWaterAlerts(p)}${gridBox}<div class="mc-cards"${load ? ' data-stats' : ''}>${H.meters.map(m => ehMeterBox(p,m)).join('')}</div>${info}${H.meters.some(m => m.kind === 'electricity') ? '' : ehPowerBox(p)}`;
};
