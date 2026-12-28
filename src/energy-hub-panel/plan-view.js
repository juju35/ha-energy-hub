// ── Ahead: the hours to come, and what if ──
// Planner: the price of the hours ahead, the best moment of each machine, tomorrow and the surplus shared. Simulator
// (Budget, or Finances with panels): panels, a battery or another contract replayed by the server over a year.
import { EH_AMBER, EH_BLUE, EH_OK, EH_RED, EH_SCARCE, EH_TEAL, EH_VIOLET, ehEsc, ehIcon, ehInk, ehTint } from "./colours-helpers.js";
import { ehHousehold } from "./home-view.js";
import { ehSpan } from "./machines-view.js";
import { ehDisplayName, ehIllustration } from "./usages-view.js";
import { rcOn } from "./in-place-redraw.js";
import { ehChartPointer } from "./core.js";

const EH_LEVEL = { cheap: 'var(--pl-low)', normal: 'var(--pl-normal)', dear: EH_RED };
const EH_SUN = '#F2B632';
const EH_HALF_HOUR = 1800000;
const EH_PLAN_BADGES = {
  washing: [EH_BLUE, 'washing-machine'], dryer: [EH_VIOLET, 'tumble-dryer'],
  dishwasher: [EH_TEAL, 'dishwasher'], ev_charger: ['var(--sun)', 'ev-station'],
  water_heater: ['var(--sun)', 'water-boiler'],
};

export const ehClock = (p, iso) => p._time(Date.parse(iso) / 1000);
const ehPlanDay = (p, at) => {
  const zone = p._hass?.config?.time_zone;
  if (!p._planDayFmt || p._planZone !== zone) {
    p._planZone = zone;
    p._planDayFmt = new Intl.DateTimeFormat('en-CA', { timeZone: zone });
  }
  return p._planDayFmt.format(new Date(at));
};
const ehPlanClock = (p, ms) => p._time(ms / 1000).replace(/ h 00$/, ' h');
const ehWhen = (p, iso) => {
  const tomorrow = ehPlanDay(p, iso) !== ehPlanDay(p, p._data.generated);
  return p._t(tomorrow ? 'pl.tomorrow_at' : 'pl.today_at', { v: ehPlanClock(p, Date.parse(iso)) });
};
const ehMachineName = (p, m) => m.name ? ehDisplayName(p, m.name) : p._t(`us.kind.${m.kind}`);
const ehPlanPrice = (p, price) => p._data.currency === 'EUR' ? `${p._num(price * 100, 2)} c€/kWh` : `${p._eur(price, 4)}/kWh`;

/** Use the tariff transition, not the first cheap forecast slot: a window may already be open. */
const ehPlanHero = (p, plan) => {
  const tariff = ehHousehold(p)?.tariff;
  const bands = tariff?.bands || [];
  const off = bands.filter(b => b.off);
  const peak = bands.filter(b => !b.off);
  const fixed = a => a.length && a[0].price != null && a.every(b => b.price === a[0].price);
  const simple = plan.source === 'contract' && fixed(peak) && fixed(off) &&
    (off.length === 1 || (off.length === 2 && off[0].start === 0 && off[1].end === 1440));
  const now = Date.parse(p._data.generated);
  let title, hours, caption, rates = '';
  if (simple) {
    title = p._t('hv.offpeak');
    const time = minute => p._hm(minute % 1440).replace(/ h 00$/, ' h');
    hours = `${time(off.at(-1).start)} – ${time(off[0].end)}`;
    const next = tariff.off ? tariff.next : tariff.next_off;
    const minutes = Math.ceil((Date.parse(next?.at) - now) / 60000);
    const remaining = minutes > 0 ? ehSpan(p, minutes) : '';
    caption = tariff.off ? p._t('pl.now') : '';
    if (remaining) caption = p._t(tariff.off ? 'hv.peak_in' : 'hv.offpeak_in', { v: remaining });
    const rate = (key, price) => `<div><span class="hint">${ehEsc(p._t(key))}</span><b>${ehEsc(ehPlanPrice(p, price))}</b></div>`;
    rates = `<div class="pl-rates">${rate('hv.offpeak', off[0].price)}${rate('hv.peak', peak[0].price)}</div>`;
  } else {
    // Keep missing half hours out of the cheapest contiguous window.
    const pick = plan.slots.reduce((a, s, i) => s[1] < plan.slots[a][1] ? i : a, 0);
    const [stamp, price] = plan.slots[pick];
    let end = pick;
    while (plan.slots[end + 1]?.[1] === price && Date.parse(plan.slots[end + 1][0]) - Date.parse(plan.slots[end][0]) === EH_HALF_HOUR) end++;
    const until = Date.parse(plan.slots[end][0]) + EH_HALF_HOUR;
    const flat = plan.slots.every(s => s[1] === price);
    title = p._t(flat ? 'role.tariff_price' : 'nw.cheap');
    hours = flat ? ehPlanPrice(p, price) : `${ehPlanClock(p, Date.parse(stamp))} – ${ehPlanClock(p, until)}`;
    caption = flat ? p._t('pl.ahead') : `${p._t(ehPlanDay(p, now) === ehPlanDay(p, stamp) ? 'periods.today' : 'hv.tomorrow')} · ${ehPlanPrice(p, price)}`;
  }
  return `<section class="box pl-hero"><div class="ui-feature"><div>
    <h3><span class="pa sm" style="${ehTint('var(--positive)')}">${ehIcon('timer-sand', 15)}</span>${ehEsc(title)}</h3>
    <strong>${ehEsc(hours)}</strong><div class="hint">${ehEsc(caption)}</div>
    </div>${ehIllustration(p, 'planner')}</div>${rates}</section>`;
};

const ehHoursAhead = (p, plan) => {
  const slots = plan.slots;
  const now = Date.parse(p._data.generated);
  // Match planning.slot_start: the first minute still belongs to the opening slot.
  const first = Math.min(Date.parse(slots[0][0]), Math.ceil(Math.floor(now / 60000) / 30) * EH_HALF_HOUR);
  const times = slots.map(s => Date.parse(s[0]));
  const count = Math.max(48, 1 + Math.round((times.at(-1) - first) / EH_HALF_HOUR));
  const width = count * 10;
  const prices = slots.map(s => s[1]);
  const top = Math.max(...prices, 0), bottom = Math.min(...prices, 0);
  const most = Math.max(...slots.map((s) => s[2]), 0);
  const sunny = most > 0.02;
  const base = sunny ? 150 : 112;
  const Y = v => base - (v - bottom) / (top - bottom || 1) * 104;
  const tense = slots.some((s) => s[3]);
  const contract = plan.source === 'contract' && plan.levels.includes('cheap');
  const level = key => p._t(contract && key !== 'dear' ? (key === 'cheap' ? 'hv.offpeak' : 'hv.peak') : `pl.level.${key}`);
  const saved = times.indexOf(p._planTime);
  const initial = saved >= 0 ? saved : Math.max(0, plan.levels.indexOf('cheap'));
  const labels = slots.map(([at, price, sun, hard]) => [
    `${ehWhen(p, at)} – ${ehPlanClock(p, Date.parse(at) + EH_HALF_HOUR)}`, ehPlanPrice(p, price),
    sun > 0.02 && `${p._t('pl.surplus')} ${p._num(sun * 2, 1)} kW`, hard && p._t('pl.tense'),
  ].filter(Boolean).join(' · '));
  const bars = slots.map(([, price, sun, hard], i) => {
    const x = (times[i] - first) / EH_HALF_HOUR * 10;
    const h = Math.max(2, Math.abs(Y(price) - Y(0)));
    const y = price < 0 ? Y(0) : Y(0) - h;
    const sunH = sunny ? sun / most * 32 : 0;
    return `<g transform="translate(${x} 0)" data-at="${times[i]}" data-read="${ehEsc(labels[i])}" class="${i === initial ? 'picked' : ''}">
      <rect class="pl-bar" x="1" y="${y.toFixed(2)}" width="8" height="${h.toFixed(2)}" rx="2" fill="${EH_LEVEL[plan.levels[i]] || EH_LEVEL.normal}"/>
      ${sunH && sun > 0.02 ? `<rect x="1" y="${(36 - sunH).toFixed(2)}" width="8" height="${sunH.toFixed(2)}" rx="2" fill="${EH_SUN}"/>` : ''}
      ${hard ? `<rect x="1" y="${base + 4}" width="8" height="5" rx="2" fill="${EH_RED}"/>` : ''}</g>`;
  }).join('');
  const ticks = [];
  for (let i = 0; i < count; i++) {
    const at = first + i * EH_HALF_HOUR;
    if (p._minute(at / 1000) % 240 === 0) ticks.push(`<span style="left:${Math.min(95, Math.max(5, i / count * 100))}%">${ehEsc(ehPlanClock(p, at))}</span>`);
  }
  const chip = (colour, text) => `<span class="chip"><span class="sw" style="background:${colour}"></span>${ehEsc(text)}</span>`;
  const used = new Set(plan.levels);
  const legend = [...Object.keys(EH_LEVEL).filter(k => used.has(k)).map(k => chip(EH_LEVEL[k], level(k))), sunny ? chip(EH_SUN, p._t('pl.surplus')) : '', tense ? chip(EH_RED, p._t('pl.tense')) : ''].join('');
  const title = p._t('pl.ahead');
  const units = p._data.currency === 'EUR' ? 'c€/kWh' : `${p._data.currency || ''}/kWh`;
  const graph = `<svg class="pl-chart${sunny ? ' sunny' : ''}" viewBox="0 0 ${width} ${base + (tense ? 11 : 2)}" preserveAspectRatio="none"
    role="slider" tabindex="0" aria-label="${ehEsc(title)}" aria-valuemin="0" aria-valuemax="${slots.length - 1}" aria-valuenow="${initial}" aria-valuetext="${ehEsc(labels[initial])}">
    <path d="M0 ${Y(0)}H${width}" stroke="var(--edge)"/>${bars}</svg>`;
  return p._box(title, units, `${graph}<div class="pl-axis">${ticks.join('')}</div><div class="legend">${legend}</div><output class="pl-read">${ehEsc(labels[initial])}</output>`);
};

const ehBindPlanChart = (p, graph) => {
  const bars = [...graph.querySelectorAll('[data-at]')];
  const centers = bars.map(bar => bar.transform.baseVal.getItem(0).matrix.e + 5);
  const output = graph.parentElement.querySelector('.pl-read');
  const last = bars.length - 1;
  let index = Number(graph.getAttribute('aria-valuenow'));
  const show = i => {
    bars[index].classList.remove('picked');
    index = Math.min(last, Math.max(0, i));
    const bar = bars[index];
    bar.classList.add('picked');
    p._planTime = Number(bar.dataset.at);
    output.textContent = bar.dataset.read;
    graph.setAttribute('aria-valuenow', index);
    graph.setAttribute('aria-valuetext', bar.dataset.read);
  };
  const pick = e => {
    const box = graph.getBoundingClientRect();
    const x = (e.clientX - box.left) * graph.viewBox.baseVal.width / box.width;
    const next = centers.reduce((best, at, i) => Math.abs(at - x) < Math.abs(centers[best] - x) ? i : best, 0);
    if (next !== index) show(next);
  };
  ehChartPointer(p, graph, pick, () => index, show);
  rcOn(graph, 'keydown', e => {
    const i = { Home: 0, End: last, ArrowLeft: index - 1, ArrowRight: index + 1, ArrowUp: index + 1, ArrowDown: index - 1 }[e.key];
    if (Number.isInteger(i)) { e.preventDefault(); show(i); }
  });
};

const ehBestMoments = (p, plan) => {
  const machines = plan.machines.filter(m => m.best?.start);
  if (!machines.length) return '';
  const common = machines.every(m => m.best.start === machines[0].best.start);
  const start = Date.parse(plan.slots[0][0]);
  const span = Date.parse(plan.slots.at(-1)[0]) + EH_HALF_HOUR - start;
  const title = p._t('pl.best');
  const sharedStart = machines[0].best.start;
  const when = ehWhen(p, sharedStart);
  const badge = common ? `<span class="pl-badge">${ehEsc(when)}</span>` : '';
  const rows = machines.map((m, i) => {
    const b = m.best;
    const [colour, icon] = EH_PLAN_BADGES[m.kind] || [EH_BLUE, 'power-plug-outline'];
    const key = `pl-${m.kind}-${i}`;
    const used = `${ehSpan(p, m.minutes)} · ${p._kwh(m.kwh)}`;
    const saving = b.saving >= .01 ? `<span class="pl-save">${ehEsc(p._t('pl.less', { v: p._eur(b.saving) }))}</span>` : '';
    const from = (Date.parse(b.start) - start) / span * 100;
    const width = m.minutes * 60000 / span * 100;
    const track = `<div class="track" aria-hidden="true"><i style="left:${from}%;width:${width}%;background:${b.solar_kwh >= m.kwh / 2 ? EH_SUN : 'var(--pl-low)'}"></i></div>`;
    const period = b.end ? `${ehWhen(p, b.start)} → ${ehWhen(p, b.end)}` : ehWhen(p, b.start);
    // The first complete window may start later if the supplier left gaps.
    const first = span === plan.slots.length * EH_HALF_HOUR ? ` · ${ehWhen(p, plan.slots[0][0])}` : '';
    const compare = b.cost_now != null ? `<div class="split"><span>${ehEsc(`${p._t('pl.now')}${first}`)}</span><b>${ehEsc(p._eur(b.cost_now))}</b></div>` : '';
    const solar = b.solar_kwh > 0 ? `<div class="split"><span>${ehEsc(p._t('pl.surplus'))}</span><b>${ehEsc(p._kwh(b.solar_kwh))}</b></div>` : '';
    const warning = b.tense ? `<span class="pl-warning">${ehEsc(p._t('pl.tense'))}</span>` : '';
    return `<details data-ui-open="${ehEsc(key)}"${p._uiOpen?.has(key) ? ' open' : ''}>
      <summary><span class="pa" style="${ehTint(colour)}">${ehIcon(icon, 19)}</span>
      <span class="pl-name"><b>${ehEsc(ehMachineName(p, m))}</b><span class="hint">${ehEsc(used)}</span>${common ? '' : `<span class="pl-time">${ehEsc(ehWhen(p, b.start))}</span>`}${warning}</span>
      <span class="pl-cost"><b>${ehEsc(p._eur(b.cost))}</b>${saving}</span>${ehIcon('chevron-right', 16)}</summary>
      <div class="pl-more"><b>${ehEsc(period)}</b>${track}${compare}${solar}</div></details>`;
  }).join('');
  const guessed = machines.some(m => !m.name) ? `<div class="hint">${ehEsc(p._t('pl.usual'))}</div>` : '';
  const best = machines.reduce((a, m) => m.best.saving > a.best.saving ? m : a);
  const saving = p._eur(best.best.saving);
  const tip = best.best.saving >= .01 ? `<div class="pl-tip">${ehIcon('trending-down', 19)}<span>${ehEsc(p._t('pl.best'))} · <b>${ehEsc(ehMachineName(p, best))}</b></span><b>${ehEsc(p._t('pl.less', { v: saving }))}</b></div>` : '';
  const note = p._t('pl.than_now');
  return `<section class="box pl-best"><div class="hd"><h3>${ehEsc(title)}</h3>${badge}</div>
    <div class="hint">${ehEsc(note)}</div><div class="pl-list">${rows}</div>${guessed}${tip}</section>`;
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
  const best = ehBestMoments(p, plan);
  const left = `<div class="ui-side">${ehPlanHero(p, plan)}${ehHoursAhead(p, plan)}</div>`;
  return `${best ? `<div class="pl-layout">${left}${best}</div>` : left}${pair.length > 1 ? `<div class="grid2">${pair.join('')}</div>` : pair.join('')}`;
};

// ---------- Simulator
const EH_GAIN = { direct: EH_SUN, battery: EH_TEAL, sold: EH_BLUE, contract: EH_AMBER };

const ehSimState = (p) => (p._sim ??= { kwp: 3, battery_kwh: 5, offer: null, cost: 9500, answer: null, error: null });

export const ehLoadSimulation = async (p) => {
  const s = ehSimState(p);
  const asked = (s.asked = (s.asked || 0) + 1);
  try {
    const answer = await p._hass.callWS({ type: 'energy_hub/simulate', kwp: s.kwp, battery_kwh: s.battery_kwh, offer: s.offer });
    if (asked !== s.asked || p.isConnected === false) return; // a later question is on its way
    Object.assign(s, { answer, error: null });
  } catch (err) {
    if (asked !== s.asked || p.isConnected === false) return;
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
export const ehSimTab = (p, view) => ['budget', 'simulator', 'calculator-variant-outline', p._t('si.title'), view === 'simulator'];

export const ehBindPlan = (p, root) => {
  const graph = root.querySelector('.pl-chart');
  if (graph) ehBindPlanChart(p, graph);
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
