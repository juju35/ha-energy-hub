// ── Now ──
// The top of the Overview, with panels or without: whether it is a good moment to run something, what runs, what to
// look at and where the month stands.
import { EH_AMBER, EH_OK, EH_TEAL, ehEsc, ehIcon, ehInk } from "./colours-helpers.js";
import { ehMonthBar, ehMonthRows, ehSigned } from "./energies-view.js";

// Enough of a surplus for a washing machine through its cycle.
const EH_SPARE_KW = 0.8;

/** A good moment, or what to wait for; nothing when the price never changes and there is no surplus. */
export const ehMoment = (p, advice) => {
  const o = p._data.outlook;
  const spare = o.surplus >= EH_SPARE_KW;
  const good = spare || o.price_level === 'cheap';
  if (!good && !advice) return '';
  const next = o.next_offpeak && !o.offpeak ? `<div class="num"><div class="k1">${ehEsc(p._t('nw.next'))}</div><b>${ehEsc(p._time(Date.parse(o.next_offpeak) / 1000))}</b></div>` : '';
  const price = o.price != null ? `<div class="num"><div class="k1">${ehEsc(p._t('nw.price'))}</div><b>${ehEsc(p._eur(o.price, 4))}</b></div>` : '';
  const text = good
    ? `<div class="a1">${ehEsc(p._t('nw.good'))}</div><div class="t3">${ehEsc(spare ? p._t('nw.spare', { v: p._kw(o.surplus) }) : p._t('nw.cheap'))}</div>${advice ? `<div class="t3">${ehEsc(advice)}</div>` : ''}`
    : `<div class="t2">${ehEsc(advice)}</div>`;
  const colour = good ? EH_OK : EH_AMBER;
  return `<div class="moment" style="background:color-mix(in srgb, ${colour} 12%, var(--card-background-color));border-color:color-mix(in srgb, ${colour} 40%, transparent)"><span style="color:${ehInk(colour)}">${ehIcon('lightbulb-on-outline', 22)}</span><div class="tt">${text}</div>${price}${next}</div>`;
};

/** The devices the surplus runs, beside the machines at work. */
export const ehSurplusTiles = (p) => (p._data.planner?.sharing?.devices || []).filter((d) => d.state === 'running')
  .map((d) => p._tile('white-balance-sunny', EH_TEAL, d.name, ehEsc(p._kw(d.kw)), ehEsc(p._t('nw.on_surplus'))));

/** What to look at, and the month of all the energies. */
export const ehLookAt = (p) => {
  const alerts = p._alertTiles();
  const total = p._data.utilities?.total;
  let month = '';
  if (total) {
    const rows = ehMonthRows(p);
    const lines = rows.map((r) => `<div class="mrow3"><span class="sw" style="background:${r.colour}"></span><span>${ehEsc(p._t(`hv.meter.${r.kind}`))}</span><b>${ehEsc(p._eur(r.eur, 0))}</b><span class="hint">${r.year && r.projected_eur != null ? ehEsc(p._t('mt.on_a_year', { v: ehSigned(p, r.projected_eur / r.year - 1) })) : ''}</span></div>`).join('');
    const name = new Date(p._data.generated).toLocaleString(p._locale, { month: 'long' });
    month = p._box(name.charAt(0).toUpperCase() + name.slice(1), '', `<div class="alltop"><b>${ehEsc(p._eur(total.eur, 0))}</b>${total.budget ? `<span class="hint">${ehEsc(p._t('nw.of', { v: p._eur(total.budget, 0) }))}</span>` : ''}${total.projected_eur != null ? `<span class="right"><b${total.over > 0 ? ` style="color:${ehInk(EH_AMBER)}"` : ''}>${ehEsc(p._t('mt.expected_v', { v: p._eur(total.projected_eur, 0) }))}</b></span>` : ''}</div>${ehMonthBar(p, rows)}${lines}`);
  }
  const look = alerts ? p._box(p._t('nw.look'), '', alerts) : '';
  return look && month ? `<div class="grid2 look">${look}${month}</div>` : `${look}${month}`;
};
