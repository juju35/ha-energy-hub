// ── Machines ──
// Inside Uses, for administrators: the cycle going on beside the programme it follows, the month of each machine, and
// the programmes to name. Drawn from the journal's answer (`at_work`, `machines`, `programmes`).
import { ehThisMonth } from "./energies-view.js";
import { EH_AMBER, EH_OK, EH_TEAL, ehEsc, ehInk, ehSubtabs } from "./colours-helpers.js";
import { rcOn } from "./in-place-redraw.js";

const EH_CURVE_W = 660;
export const ehSpan = (_p, minutes) => {
  const n = Math.max(1, Math.round(minutes));
  if (n < 60) return `${n} min`;
  return `${Math.floor(n/60)} h${n%60 ? ` ${String(n%60).padStart(2,'0')}` : ''}`;
};
const ehKindName = (p, m) => m.name || p._t(`us.kind.${m.kind}`);

/** A curve of equal parts over `minutes`, as steps, on a scale of `whole` minutes and `top` kW. */
const ehSteps = (curve, minutes, whole, top, base = 128) => {
  if (!curve?.length || !(whole > 0)) return '';
  const w = ((minutes / whole) * EH_CURVE_W) / curve.length;
  return curve.map((kw, i) => `${i ? 'V' : `M0 ${base}V`}${(base - (kw / top) * (base - 10)).toFixed(1)}H${((i + 1) * w).toFixed(1)}`).join('');
};

/** The stretches where the machine heats: more than half its highest power, when that is a heater's. */
const ehHeats = (curve) => {
  const top = Math.max(...curve);
  if (top < 0.8) return [];
  const runs = [];
  curve.forEach((kw, i) => {
    if (kw < top / 2) return;
    const last = runs[runs.length - 1];
    if (last && last[1] === i) last[1] = i + 1;
    else runs.push([i, i + 1]);
  });
  return runs;
};

const ehAtWork = (p, m) => {
  const g = m.programme;
  const now = Date.parse(p._data.generated) / 1000;
  const whole = Math.max(g?.minutes || 0, m.minutes);
  const top = Math.max(...m.curve, ...(g?.curve || []), 0.05) * 1.05;
  const left = g ? Math.max(g.minutes - m.minutes, 1) : null;
  const heats = g ? ehHeats(g.curve).map(([a, b]) => `<rect x="${((a / g.curve.length) * (g.minutes / whole) * EH_CURVE_W).toFixed(1)}" y="4" width="${(((b - a) / g.curve.length) * (g.minutes / whole) * EH_CURVE_W).toFixed(1)}" height="124" fill="${EH_AMBER}" fill-opacity=".12"/>`).join('') : '';
  const learnt = g ? `<path d="${ehSteps(g.curve, g.minutes, whole, top)}" fill="none" stroke="var(--secondary-text-color)" stroke-width="2" stroke-dasharray="6 5"/>` : '';
  const x = whole > 0 ? (m.minutes / whole) * EH_CURVE_W : 0;
  const lastKw = m.curve?.length ? m.curve[m.curve.length - 1] : 0;
  const y = 128 - (lastKw / top) * 118;
  const drawing = `<svg class="cycle" viewBox="-4 0 ${EH_CURVE_W + 12} 134" preserveAspectRatio="none" role="img" aria-label="${ehEsc(p._t('mc.curve'))}">${heats}<path d="M0 128H${EH_CURVE_W}" stroke="var(--divider-color)"/>${learnt}<path d="${ehSteps(m.curve, m.minutes, whole, top)}" fill="none" stroke="${EH_TEAL}" stroke-width="3"/><path d="M${x.toFixed(1)} 4V128" stroke="${EH_TEAL}" stroke-width="1"/><path d="M${(x - 4).toFixed(1)} ${y.toFixed(1)}h8" stroke="${EH_TEAL}" stroke-width="6"/></svg>`;
  const legend = [p._t('mc.now'), g ? p._t('mc.learnt', { n: g.times }) : '', heats ? p._t('mc.heats') : ''].filter(Boolean).join(' ; ');
  const title = g ? (g.name || p._t('mc.unnamed')) : p._t('mc.unknown');
  const big = left != null ? ehSpan(p, left) : p._t('us.since', { v: ehSpan(p, m.minutes) });
  const under = [m.kwh != null ? `${p._num(m.kwh,2)} kWh` : '', left != null ? p._t('mc.over', { t: p._time(now + left * 60) }) : '', g?.eur != null ? p._t('mc.expected', { v: p._eur(g.eur) }) : ''].filter(Boolean).join(' · ');
  return p._box(ehKindName(p, m), '', `<div class="atwork"><div><div style="color:${ehInk(g ? EH_OK : 'var(--secondary-text-color)')}">${ehEsc(title)}</div><div class="big">${ehEsc(big)}</div><div class="t3">${ehEsc(under)}</div></div><div>${drawing}<div class="hint">${ehEsc(legend)}</div></div></div>`);
};

const ehMachinesMonth = (p, rows) => {
  const cell = (label, value, tone = '') => `<div class="cell"${tone}><div class="k1">${ehEsc(label)}</div><b>${ehEsc(value)}</b></div>`;
  const lines = rows.map((m) => {
    // Under a price that never changes there is nothing to shift.
    const cheap = m.priced && (m.cheap || p._data.planner?.levels.some((l) => l !== 'normal')) ? p._t('mc.of', { a: m.cheap, b: m.priced }) : '–';
    return `<div class="mcrow"><div class="ename">${ehEsc(ehKindName(p, m))}<div class="t3">${ehEsc(m.last || '')}</div></div>${cell(p._t('mc.cycles'), String(m.times))}${cell(p._t('mc.each'), p._eur(m.each))}${cell(p._t('mc.total'), p._eur(m.total))}${cell(p._t('mc.cheap'), cheap, m.cheap ? ` style="color:${ehInk(EH_OK)}"` : '')}</div>`;
  }).join('');
  return p._box(ehThisMonth(p), '', lines || `<div class="hint">${ehEsc(p._t('mc.none'))}</div>`);
};

const ehProgrammeAsk = (p, x) => {
  const day = new Date(x.start * 1000).toLocaleDateString(p._locale, { weekday: 'long' });
  const top = Math.max(...x.curve, 0.05) * 1.05;
  const label = p._t(x.known.length ? 'mc.new' : 'us.name');
  const known = x.known.map((name) => `<button class="copy" data-programme="${x.id}" data-programme-name="${ehEsc(name)}">${ehEsc(name)}</button>`).join('');
  return `<section class="box ask"><div class="hint">${ehEsc(p._t('mc.last_on', { m: ehKindName(p, { name: x.machine, kind: x.kind }), d: day, t: p._time(x.start) }))}</div><h3>${ehEsc(p._t('mc.which'))}</h3><div class="t3">${ehEsc(p._t('mc.seen', { n: x.times, v: ehSpan(p, x.minutes), k: p._kwh(x.kwh) }))}</div><svg class="cycle small" viewBox="0 0 ${EH_CURVE_W} 134" preserveAspectRatio="none" aria-hidden="true"><path d="${ehSteps(x.curve, 1, 1, top)}" fill="none" stroke="${EH_TEAL}" stroke-width="3"/></svg><div class="answers">${known}<input class="entin" maxlength="60" data-programme-input="${x.id}" placeholder="${ehEsc(label)}" aria-label="${ehEsc(label)}"><button class="copy" data-programme="${x.id}">${ehEsc(p._t('entities_save'))}</button><button class="copy" data-programme="${x.id}" data-programme-ignore>${ehEsc(p._t('us.ignore'))}</button></div></section>`;
};

export const ehMachines = (p, u) => {
  const asked = (u.programmes || []).slice(0, 2).map((x) => ehProgrammeAsk(p, x));
  return `${(u.at_work || []).map((m) => ehAtWork(p, m)).join('')}${ehMachinesMonth(p, u.machines || [])}${asked.length ? `<div class="grid2">${asked.join('')}</div>` : ''}${p._alertTiles(['laundry', 'appliance_drift'])}`;
};

/** The two views of the Uses: the journal and the machines, once there is one. */
export const ehUsesNav = (p, u) => {
  if (!u.machines?.length && !u.at_work?.length) return '';
  const tab = (key, icon, label) => ['uses', key, icon, p._t(label), (p._usesView || 'journal') === key];
  return ehSubtabs(p._t('tabs.usages'), [tab('journal', 'history', 'us.journal'), tab('machines', 'washing-machine', 'mc.title')]);
};

export const ehBindMachines = (p, root, edit) => {
  for (const el of root.querySelectorAll('[data-uses]')) {
    rcOn(el, 'click', () => {
      p._usesView = el.dataset.uses;
      p._render();
    });
  }
  for (const el of root.querySelectorAll('[data-programme]')) {
    rcOn(el, 'click', () => {
      const id = Number(el.dataset.programme);
      if ('programmeIgnore' in el.dataset) edit({ programme: { id, ignored: true } });
      else {
        const name = el.dataset.programmeName || root.querySelector(`[data-programme-input="${id}"]`)?.value.trim();
        if (name) edit({ programme: { id, name } });
      }
    });
  }
};
