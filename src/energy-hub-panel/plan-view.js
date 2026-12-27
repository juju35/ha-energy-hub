// ── Ahead: the hours to come, and what if ──
// Planner: the price of the hours ahead, the best moment of each machine, tomorrow and the surplus shared. Simulator
// (Budget, or Finances with panels): panels, a battery or another contract replayed by the server over a year.
import { EH_AMBER, EH_BLUE, EH_OK, EH_RED, EH_SCARCE, EH_TEAL, ehEsc, ehInk, ehTicks } from "./colours-helpers.js";
import { rcOn } from "./in-place-redraw.js";

const EH_LEVEL = { cheap: EH_TEAL, normal: '#A8A59B', dear: '#B5482F' };
const EH_SUN = '#F2B632';
const EH_HOUR = 3600000;

const ehClock = (p, iso) => p._time(Date.parse(iso) / 1000);
/** "Tonight 22:00", "tomorrow 11:00": the day is said when it is not today. */
const ehWhen = (p, iso) => {
  const at = new Date(iso);
  const now = new Date(p._data.generated);
  const days = Math.round((new Date(at).setHours(0, 0, 0, 0) - new Date(now).setHours(0, 0, 0, 0)) / (24 * EH_HOUR));
  if (!days && at - now < 45 * 60000) return p._t('pl.now');
  return p._t(days ? 'pl.tomorrow_at' : 'pl.today_at', { v: ehClock(p, iso) });
};
const ehMachineName = (p, m) => m.name || p._t(`us.kind.${m.kind}`);

const ehHoursAhead = (p, plan) => {
  const slots = plan.slots;
  const narrow = p._isNarrow();
  const W = narrow ? 360 : 680;
  const x0 = 38;
  const w = (W - 4 - x0) / slots.length;
  const top = Math.max(...slots.map((s) => s[1]), 0.01) * 1.05;
  const most = Math.max(...slots.map((s) => s[2]), 0);
  // The surplus stands above the prices, on a scale of its own.
  const sunny = most > 0.02;
  const base = sunny ? 172 : 132;
  const Y = (v) => base - (Math.max(v, 0) / top) * 116;
  const tense = slots.some((s) => s[3]);
  let o = ehTicks(top * 100).filter((v) => v > 0 && v <= top * 100).map((v) => `<path d="M${x0} ${Y(v / 100).toFixed(1)}H${W - 4}" stroke="var(--divider-color)" stroke-width=".5"/><text class="svgt" x="${x0 - 5}" y="${(Y(v / 100) + 3).toFixed(1)}" text-anchor="end">${ehEsc(p._num(v, v % 1 ? 1 : 0))}</text>`).join('');
  slots.forEach(([at, price, sun, hard], i) => {
    const x = x0 + i * w;
    const minute = new Date(at).getMinutes();
    const words = [`${ehClock(p, at)}`, `${p._eur(price, 4)}/kWh`, sun > 0.02 ? `${p._t('pl.surplus')} ${p._num(sun * 2, 1)} kW` : '', hard ? p._t('pl.tense') : ''].filter(Boolean).join(' · ');
    o += `<g><title>${ehEsc(words)}</title><rect x="${(x + 0.5).toFixed(1)}" y="${Y(price).toFixed(1)}" width="${Math.max(w - 1, 1).toFixed(1)}" height="${(base - Y(price)).toFixed(1)}" rx="1.5" fill="${EH_LEVEL[plan.levels[i]] || EH_LEVEL.normal}"/>`;
    if (sunny && sun > 0.02) o += `<rect x="${(x + 0.5).toFixed(1)}" y="${(48 - (sun / most) * 42).toFixed(1)}" width="${Math.max(w - 1, 1).toFixed(1)}" height="${((sun / most) * 42).toFixed(1)}" rx="1.5" fill="${EH_SUN}"/>`;
    if (tense) o += `<rect x="${(x + 0.5).toFixed(1)}" y="${base + 5}" width="${Math.max(w - 1, 1).toFixed(1)}" height="5" rx="2" fill="${hard ? EH_RED : `color-mix(in srgb, ${EH_TEAL} 25%, var(--card-background-color))`}"/>`;
    o += '</g>';
    const hour = new Date(at).getHours();
    if (!minute && hour % (narrow ? 6 : 3) === 0) o += `<text class="svgt" x="${x.toFixed(1)}" y="${base + 22}" text-anchor="middle">${ehEsc(ehClock(p, at))}</text>`;
  });
  const chip = (colour, text) => `<span class="chip"><span class="sw" style="background:${colour}"></span>${ehEsc(text)}</span>`;
  const used = new Set(plan.levels);
  const legend = [...Object.keys(EH_LEVEL).filter((k) => used.has(k)).map((k) => chip(EH_LEVEL[k], p._t(`pl.level.${k}`))), sunny ? chip(EH_SUN, p._t('pl.surplus')) : '', tense ? chip(EH_RED, p._t('pl.tense')) : ''].join('');
  return p._box(p._t('pl.ahead'), p._t('pl.cents', { c: p._data.currency === 'EUR' ? 'c€' : p._data.currency }), `<div class="legend">${legend}</div><svg class="curve${narrow ? ' narrow' : ''}" viewBox="0 0 ${W} ${base + 27}" role="img" aria-label="${ehEsc(p._t('pl.ahead'))}">${o}</svg>`);
};

const ehBestMoments = (p, plan) => {
  const start = Date.parse(plan.slots[0][0]);
  const span = Date.parse(plan.slots[plan.slots.length - 1][0]) + EH_HOUR / 2 - start;
  const rows = plan.machines.filter((m) => m.best.start).map((m) => {
    const from = (Date.parse(m.best.start) - start) / span;
    const width = (m.minutes * 60000) / span;
    const colour = m.best.solar_kwh >= m.kwh / 2 ? EH_SUN : EH_TEAL;
    const used = `${m.minutes < 90 ? `${m.minutes} min` : `${p._num(m.minutes / 60, 1)} h`} · ${p._kwh(m.kwh)}`;
    return `<div class="best"><div><div class="a1">${ehEsc(ehMachineName(p, m))}</div><div class="t3">${ehEsc(used)}</div></div><div class="track"><i style="left:${(from * 100).toFixed(1)}%;width:${Math.max(width * 100, 1.5).toFixed(1)}%;background:${colour}"></i></div><b>${ehEsc(ehWhen(p, m.best.start))}</b><div class="num"><b>${ehEsc(p._eur(m.best.cost))}</b>${m.best.saving >= 0.01 ? `<div class="t3" style="color:${ehInk(EH_OK)}">${ehEsc(p._t('pl.less', { v: p._eur(m.best.saving) }))}</div>` : ''}</div></div>`;
  }).join('');
  const guessed = plan.machines.some((m) => !m.name) ? `<div class="hint">${ehEsc(p._t('pl.usual'))}</div>` : '';
  return rows ? p._box(p._t('pl.best'), p._t('pl.than_now'), `${rows}${guessed}`) : '';
};

const ehTomorrow = (p, plan) => {
  const colour = ((p._data.home ?? p._data.household)?.tariff?.tomorrow || {});
  const lines = [];
  if (EH_SCARCE.includes(colour.color)) lines.push(`<div class="t3" style="color:${ehInk(EH_RED)}">${ehEsc(p._t('pl.dear_day', { v: p._eur(colour.price, 4) }))}</div>`);
  if (plan.tomorrow) {
    lines.push(`<div class="k2">${ehEsc(p._t('pl.sun', { v: p._kwh(plan.tomorrow.pv_kwh) }))}</div>`);
    if (plan.tomorrow.surplus_kwh) lines.push(`<div class="t3">${ehEsc(p._t('pl.spare', { v: p._kwh(plan.tomorrow.surplus_kwh) }))}</div>`);
  }
  return lines.length ? p._box(p._t('hv.tomorrow'), '', lines.join('')) : '';
};

const ehSharing = (p, plan) => {
  const s = plan.sharing;
  if (!s) return '';
  const rows = s.devices.map((d, i) => {
    const state = d.state === 'waiting' && s.kw != null ? p._t('pl.waits', { v: p._kw(Math.max(d.kw - s.kw, 0)) }) : p._t(`pl.${d.state}`);
    return `<div class="event"><span class="k1">${i + 1}</span><div class="tt"><div class="a1">${ehEsc(d.name)}</div><div class="t3">${ehEsc(p._kw(d.kw))}</div></div><span class="t3" style="color:${d.state === 'running' ? ehInk(EH_OK) : d.state === 'missing' ? ehInk(EH_RED) : 'inherit'}">${ehEsc(state)}</span></div>`;
  }).join('');
  return p._box(p._t('pl.sharing'), s.kw != null ? p._t('pl.available', { v: p._kw(s.kw) }) : '', rows);
};

export const ehPlanner = (p) => {
  const plan = p._data.planner;
  if (!plan.slots.length) return p._box(p._t('pl.ahead'), '', `<div class="hint">${ehEsc(p._t('hv.no_tariff'))}</div>${p._snip('energy_hub:\n  tariff:\n    contract: hphc\n    kva: 6\n    offpeak: "22:00-06:00"\n')}`);
  const pair = [ehTomorrow(p, plan), ehSharing(p, plan)].filter(Boolean);
  return `${ehHoursAhead(p, plan)}${ehBestMoments(p, plan)}${pair.length > 1 ? `<div class="grid2">${pair.join('')}</div>` : pair.join('')}`;
};

// ---------- Simulator
const EH_GAIN = { direct: EH_SUN, battery: EH_TEAL, sold: EH_BLUE, contract: EH_AMBER };

const ehSimState = (p) => (p._sim ??= { kwp: 3, battery_kwh: 5, offer: null, cost: 9500, answer: null, error: null });

export const ehLoadSimulation = async (p) => {
  const s = ehSimState(p);
  const asked = (s.asked = (s.asked || 0) + 1);
  try {
    const answer = await p._hass.callWS({ type: 'energy_hub/simulate', kwp: s.kwp, battery_kwh: s.battery_kwh, offer: s.offer });
    if (asked !== s.asked) return; // a later question is on its way
    Object.assign(s, { answer, error: null });
  } catch (err) {
    s.error = err?.message || String(err);
  }
  p._softRender();
};

/** The years to pay `cost` back, from the best to the worst of the sun's uncertainty. */
export const ehPayback = (cost, saving) => {
  if (!(saving > 0) || !(cost > 0)) return null;
  const [low, high] = [cost / (saving * 1.15), cost / (saving * 0.85)].map((v) => Math.max(Math.round(v), 1));
  return high > 40 ? null : [low, high];
};

const ehSimMonths = (p, months) => {
  const top = Math.max(...months.map(([, a, b, c]) => a + b + c), 1);
  const bars = months.map(([m, bought, battery, direct]) => {
    const part = (v, colour) => `<i style="height:${((v / top) * 110).toFixed(1)}px;background:${colour}"></i>`;
    const name = new Date(2026, m - 1, 15).toLocaleDateString(p._locale, { month: 'short' });
    const words = `${name} · ${p._t('si.bought')} ${p._kwh(bought)} · ${p._t('si.battery')} ${p._kwh(battery)} · ${p._t('si.direct')} ${p._kwh(direct)}`;
    return `<div title="${ehEsc(words)}">${part(direct, EH_SUN)}${part(battery, EH_TEAL)}${part(bought, EH_AMBER)}<em>${ehEsc(name)}</em></div>`;
  }).join('');
  const chip = (colour, key) => `<span class="chip"><span class="sw" style="background:${colour}"></span>${ehEsc(p._t(`si.${key}`))}</span>`;
  return p._box(p._t('si.months'), '', `<div class="legend">${chip(EH_AMBER, 'bought')}${chip(EH_TEAL, 'battery')}${chip(EH_SUN, 'direct')}</div><div class="simbars">${bars}</div>`);
};

export const ehSimulator = (p) => {
  const s = ehSimState(p);
  const a = s.answer;
  if (s.error) return p._box(p._t('si.title'), '', `<div class="hint">${ehEsc(s.error)}</div>`);
  if (!a) return `<div class="empty">${ehEsc(p._t('loading'))}</div>`;
  if (!a.result) return p._box(p._t('si.title'), '', `<div class="hint">${ehEsc(a.days < a.needed ? p._t(a.solar ? 'si.learning_solar' : 'learning', { d: a.days, n: a.needed }) : p._t('hv.no_tariff'))}</div>`);
  const r = a.result;
  const slide = (key, label, value, max, step) => `<label class="simrow"><span>${ehEsc(label)}<b>${ehEsc(value)}</b></span><input type="range" min="0" max="${max}" step="${step}" value="${s[key]}" data-sim="${key}"></label>`;
  const offers = a.offers.map((o) => `<option value="${ehEsc(o.key)}"${(s.offer || a.current) === o.key ? ' selected' : ''}>${ehEsc(o.key === a.current ? p._t('si.yours', { v: o.name }) : o.name)}</option>`).join('');
  const form = `<section class="box simform"><h3>${ehEsc(p._t('si.if'))}</h3>${slide('kwp', p._t(a.solar ? 'si.more_panels' : 'si.panels'), p._t('kwp', { v: p._num(s.kwp, s.kwp % 1 ? 1 : 0) }), 12, 0.5)}${slide('battery_kwh', p._t(a.solar ? 'si.more_battery' : 'battery'), `${p._num(s.battery_kwh, 0)} kWh`, 20, 1)}<label class="simrow"><span>${ehEsc(p._t('contract'))}</span><select class="entin" data-sim="offer">${offers}</select></label><label class="simrow"><span>${ehEsc(p._t('si.cost'))}</span><input class="entin" type="number" inputmode="numeric" min="0" step="100" value="${s.cost}" data-sim="cost"></label></section>`;
  const built = s.kwp || s.battery_kwh;
  const years = built ? ehPayback(s.cost, r.saving) : null;
  const top = Math.max(r.before, r.after, 1);
  const bar = (label, v, colour) => `<div class="mrow"><span>${ehEsc(label)}</span><div class="meter"><div style="width:${((Math.max(v, 0) / top) * 100).toFixed(1)}%;background:${colour}"></div></div><b>${ehEsc(p._eur(v, 0))}</b></div>`;
  const tiles = [[p._t('tabs.production'), s.kwp ? p._kwh(r.production) : null], [p._t('si.used'), r.used != null ? p._pct(r.used) : null], [p._t('si.autonomy'), built && r.autonomy != null ? p._pct(r.autonomy) : null]].filter(([, v]) => v);
  const gains = r.gains.filter((g) => Math.abs(g.eur) >= 1).map((g) => `<div class="event gain"><span class="sw" style="background:${EH_GAIN[g.kind]}"></span><div class="tt">${ehEsc(p._t(`si.gain.${g.kind}`))}</div><span class="t3">${g.kwh != null ? ehEsc(p._kwh(g.kwh)) : ''}</span><b>${ehEsc(p._eur(g.eur, 0))}</b></div>`).join('');
  const verdict = p._t(r.saving >= 0 ? 'si.save' : 'si.lose', { v: p._eur(Math.abs(r.saving), 0) });
  const back = !built ? '' : `<div class="right"><span class="hint">${ehEsc(p._t('si.payback'))}</span><b>${ehEsc(years ? years[0] === years[1] ? p._t('si.year', { a: years[0] }) : p._t('si.years', { a: years[0], b: years[1] }) : p._t('si.never'))}</b></div>`;
  const notes = [p._t(a.days >= 330 ? 'si.note' : 'si.note_short', { n: a.days }), s.kwp ? p._t('si.note_sun') : '', s.battery_kwh && !s.kwp && !a.solar ? p._t('si.note_battery') : ''].filter(Boolean).join(' ');
  const result = `<section class="box"><div class="alltop"><b style="color:${ehInk(r.saving >= 0 ? EH_OK : EH_RED)}">${ehEsc(verdict)}</b>${back}</div>${bar(p._t('si.today'), r.before, EH_AMBER)}${bar(p._t('si.after'), r.after, EH_TEAL)}${tiles.length ? `<div class="kpis n${Math.max(tiles.length, 2)}">${tiles.map(([k, v]) => `<div class="kpi"><div class="k1">${ehEsc(k)}</div><div class="k2 small">${ehEsc(v)}</div></div>`).join('')}</div>` : ''}${gains ? `<div class="hint gap">${ehEsc(p._t('si.from'))}</div>${gains}` : ''}<div class="hint gap">${ehEsc(notes)}</div></section>`;
  return `<div class="sim">${form}${result}</div>${ehSimMonths(p, r.months)}`;
};

/** The button of the simulator among the views of Budget or Finances. */
export const ehSimTab = (p, view) => `<button class="${view === 'simulator' ? 'on' : ''}" data-budget="simulator">${ehEsc(p._t('si.title'))}</button>`;

export const ehBindPlan = (p, root) => {
  if (root.querySelector('[data-budget="simulator"].on') && !p._sim?.asked) ehLoadSimulation(p);
  for (const el of root.querySelectorAll('[data-sim]')) {
    const key = el.dataset.sim;
    if (el.type === 'range') {
      // The figure follows the thumb; the year is replayed once it is let go.
      rcOn(el, 'input', () => {
        const v = Number(el.value);
        el.previousElementSibling.querySelector('b').textContent = key === 'kwp' ? p._t('kwp', { v: p._num(v, v % 1 ? 1 : 0) }) : `${p._num(v, 0)} kWh`;
      });
    }
    rcOn(el, 'change', () => {
      ehSimState(p)[key] = key === 'offer' ? el.value : Math.max(Number(el.value) || 0, 0);
      if (key === 'cost') p._render();
      else ehLoadSimulation(p);
    });
  }
};
