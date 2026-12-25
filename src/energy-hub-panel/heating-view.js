// ── Heating ──
// The week ahead from the forecast, this winter against the last one at the same weather, what a degree, the wind and
// the sun change, and the tank of a home without town gas. Drawn from `heating` (heating.py).
import { EH_AMBER, EH_OK, EH_RED, EH_VIOLET, ehEsc, ehIcon, ehInk } from "./colours-helpers.js";
import { ehMini, ehSigned, ehStrip } from "./energies-view.js";

const EH_HEAT = { gas: EH_VIOLET, electricity: EH_AMBER, tank: EH_VIOLET };
const EH_WHY = { wind: 'weather-windy', sun: 'white-balance-sunny' };

const ehHeatName = (p, kind) => (kind === 'tank' ? p._t(`ht.${p._data.heating.tank.fuel}`) : p._t(`hv.meter.${kind}`));
const ehLongDate = (p, iso) => {
  const text = new Date(`${iso}T12:00`).toLocaleDateString(p._locale, { day: 'numeric', month: 'long' });
  return p._lang === 'fr' ? text.replace(/^1 /, '1er ') : text;
};

const ehWeek = (p, h) => {
  const title = p._t('ht.week');
  if (!h.week.length) {
    const learning = h.items.find((i) => !i.known);
    const text = !h.forecast ? p._t('ht.no_forecast') : learning ? p._t('learning', { d: learning.days, n: learning.needed }) : p._t('ht.tank_learning');
    return p._box(title, '', `<div class="hint">${ehEsc(text)}</div>`);
  }
  const total = (d) => Object.values(d.kwh).reduce((a, v) => a + v, 0);
  const max = Math.max(...h.week.map(total));
  // Summer: nothing to draw, and that is good news.
  if (max < 0.5) return p._box(title, '', `<div class="k2">${ehEsc(p._t('ht.none'))}</div>`);
  const kinds = Object.keys(h.week[0].kwh);
  const cols = h.week.map((d) => {
    const parts = kinds.map((k) => `<i style="height:${((d.kwh[k] / max) * 96).toFixed(1)}px;background:${EH_HEAT[k]}"></i>`).join('');
    const words = [...kinds.map((k) => `${ehHeatName(p, k)} ${p._kwh(d.kwh[k])}`), d.eur != null ? p._eur(d.eur) : ''].filter(Boolean).join(' · ');
    const why = d.why ? `<span class="why" title="${ehEsc(p._t(`ht.${d.why}`))}">${ehIcon(EH_WHY[d.why], 15)}<em>${ehEsc(p._t(`ht.${d.why}`))}</em></span>` : '<span class="why"></span>';
    return `<div title="${ehEsc(words)}"><b>${ehEsc(p._num(total(d), total(d) < 10 ? 1 : 0))}</b><div class="hbars">${parts}</div><span class="d">${ehEsc(new Date(`${d.day}T12:00`).toLocaleDateString(p._locale, { weekday: 'short' }))}</span><span>${ehEsc(p._num(d.temp, 0))} °C</span>${why}</div>`;
  }).join('');
  const legend = kinds.length > 1 ? `<div class="legend">${kinds.map((k) => `<span class="chip"><span class="sw" style="background:${EH_HEAT[k]}"></span>${ehEsc(ehHeatName(p, k))}</span>`).join('')}</div>` : '';
  const sum = [p._kwh(h.week_kwh), h.week_eur != null ? p._eur(h.week_eur) : ''].filter(Boolean).join(', ');
  // The base is the part no weather changes: hot water and cooking are in the bars too.
  const note = h.items.some((i) => i.base > 0.5) ? `<div class="hint gap">${ehEsc(p._t('ht.with_water'))}</div>` : '';
  return p._box(title, '', `<div class="alltop"><b>${ehEsc(sum)}</b></div>${legend}<div class="hweek">${cols}</div>${note}`);
};

const ehWinter = (p, item) => {
  const name = ehHeatName(p, item.kind);
  if (!item.known) return p._box(name, '', `<div class="hint">${ehEsc(p._t(item.days < item.needed ? 'learning' : 'ht.unrelated', { d: item.days, n: item.needed }))}</div>`);
  const colour = EH_HEAT[item.kind];
  const s = item.season;
  let body = `<div class="hint">${ehEsc(p._t('ht.no_winter'))}</div>`;
  if (s) {
    const top = Math.max(1 + s.used, 1 + s.weather, 1);
    const row = (label, v, shade) => `<div class="split"><span>${ehEsc(label)}</span><b>${ehEsc(ehSigned(p, v))}</b></div>${ehStrip((1 + v) / top, shade)}`;
    const milder = Math.round(Math.abs(s.weather) * 100) === 0 ? 'ht.weather_same' : s.weather < 0 ? 'ht.weather_milder' : 'ht.weather_colder';
    const even = Math.round(Math.abs(s.same_weather) * 100) === 0;
    const verdict = even ? p._t('ht.same') : p._t(s.same_weather < 0 ? 'ht.less' : 'ht.more', { v: p._pct(Math.abs(s.same_weather)) });
    const tone = even ? 'inherit' : ehInk(s.same_weather < 0 ? EH_OK : EH_AMBER);
    body = `<div class="hint">${ehEsc(p._t('ht.since', { d: ehLongDate(p, s.since) }))}</div>${row(p._t('ht.used'), s.used, colour)}${row(p._t(milder), s.weather, `color-mix(in srgb, ${colour} 50%, var(--card-background-color))`)}<div class="same-w" style="color:${tone}">${ehEsc(verdict)}</div>`;
  }
  const drift = item.drift != null && Math.abs(item.drift) >= 0.05 ? `<div class="t3" style="color:${ehInk(item.drift > 0 ? EH_AMBER : EH_OK)}">${ehEsc(p._t('mt.drift', { v: ehSigned(p, item.drift) }))}</div>` : '';
  const kwh = (v) => `${v > 0 ? '+' : '−'}${p._num(Math.abs(v), 1)} kWh`;
  const e = item.effects;
  const tiles = [ehMini(p._t('ht.degree'), p._t('ht.a_day', { v: kwh(e.degree) })), e.wind ? ehMini(p._t('ht.windy_day'), kwh(e.wind)) : '', e.sun ? ehMini(p._t('ht.sunny_day'), kwh(e.sun)) : ''].filter(Boolean);
  return p._box(name, '', `${body}${drift}<div class="kpis n${tiles.length === 3 ? 3 : 2} top">${tiles.join('')}</div>`);
};

const ehTank = (p, t) => {
  const amount = (v) => `${p._num(v, 0)} ${t.unit}`;
  const title = p._t('ht.tank');
  if (t.level == null) return p._box(title, p._t(`ht.${t.fuel}`), `<div class="hint">${ehEsc(p._t('no_data'))}</div>`);
  const inside = 126;
  const Y = (share) => 138 - Math.min(Math.max(share, 0), 1) * inside;
  const low = t.level <= t.reserve;
  const shape = `<svg class="tank" width="92" height="126" viewBox="0 0 110 150" role="img" aria-label="${ehEsc(p._pct(t.share))}"><defs><clipPath id="eh-tank"><rect x="8" y="12" width="94" height="126" rx="14"/></clipPath></defs><rect x="6" y="10" width="98" height="130" rx="16" fill="var(--secondary-background-color)" stroke="var(--secondary-text-color)" stroke-width="2"/><rect x="8" y="${Y(t.share).toFixed(1)}" width="94" height="${(138 - Y(t.share)).toFixed(1)}" fill="${EH_HEAT.tank}" clip-path="url(#eh-tank)"/><path d="M8 ${Y(t.reserve / t.capacity).toFixed(1)}H32" stroke="${EH_RED}" stroke-width="3"/></svg>`;
  const when = t.learning ? p._t('ht.tank_learning') : t.empty_on ? p._t('ht.empty', { d: ehLongDate(p, t.empty_on) }) : p._t('ht.lasts');
  const order = low ? p._t('ht.order_now', { v: amount(t.reserve) }) : t.order_before ? p._t('ht.order', { d: ehLongDate(p, t.order_before), v: amount(t.reserve) }) : '';
  const month = t.used_30 != null ? `${p._t('ht.used_30')} ${amount(t.used_30)}${t.eur_30 != null ? `, ${p._eur(t.eur_30, 0)}` : ''}` : '';
  return p._box(title, p._t(`ht.${t.fuel}`), `<div class="tankrow">${shape}<div><div class="big">${ehEsc(amount(t.level))}</div><div class="t3">${ehEsc(p._t('ht.of', { a: p._pct(t.share), b: amount(t.capacity) }))}</div><div class="a1 top">${ehEsc(when)}</div><div class="t3">${ehEsc(month)}</div></div></div>${order ? `<div class="split top" style="color:${low ? ehInk(EH_RED) : 'inherit'}">${ehEsc(order)}</div>` : ''}`);
};

export const ehHeating = (p) => {
  const h = p._data.heating;
  const boxes = [...h.items.map((i) => ehWinter(p, i)), ...(h.tank ? [ehTank(p, h.tank)] : [])];
  return `${ehWeek(p, h)}<div class="${boxes.length > 1 ? 'grid2 winters' : 'winters'}">${boxes.join('')}</div>${p._alertTiles(['tank', 'heating_drift'])}`;
};
