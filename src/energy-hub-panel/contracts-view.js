// ── The electricity contracts ──
// Budget and Finances > Contracts: each contract against its instalments, over the month or the contract year, and
// where its money goes (contracts.py). Shown once a contract is described, in Settings > Tariffs or in YAML.
import { EH_AMBER, EH_BLUE, EH_OK, EH_VIOLET, ehEsc, ehIcon, ehInk, ehPill, ehTint } from "./colours-helpers.js";
import { ehStat } from "./home-view.js";
import { rcOn } from "./in-place-redraw.js";

const EH_CONTRACTS = {
  home: ['home', EH_OK, 'home-outline'],
  after_home: ['after_meter', EH_BLUE, 'flash-outline'],
  separate: ['ct.separate', EH_VIOLET, 'meter-electric-outline'],
  export: ['export', EH_AMBER, 'solar-power-variant'],
};
export const ehContractName = (p, kind) => p._t(EH_CONTRACTS[kind][0]);

/** The pill of the row of views; nothing without a contract. */
export const ehContractsTab = (p, view) => (p._data.contracts ? [['budget', 'contracts', 'file-document-outline', p._t('ct.title'), view === 'contracts']] : []);

/** What comes back, or what is still to pay (below zero). */
const ehSettled = (p, balance) => {
  if (balance == null) return '';
  const owed = Math.round(balance) < 0;
  return `<span class="status" style="${ehPill(owed ? EH_AMBER : EH_OK)}">${ehEsc(p._t(owed ? 'ct.to_pay' : 'ct.to_get', { v: p._eur(Math.abs(balance), 0) }))}</span>`;
};

/** What the month is heading to, held against the instalment: more is good for what is sold only. */
const ehAgainst = (p, item) => {
  const m = item.month;
  const eur = m.expected ?? m.eur;
  // On the instalment, to the euro: neither above nor below.
  if (item.instalment == null || eur == null || !Math.round(eur - item.instalment)) return '';
  const more = eur > item.instalment;
  const good = more === (item.kind === 'export');
  return `<span class="status" style="${ehPill(good ? EH_OK : EH_AMBER)}">${ehEsc(p._t(more ? 'ct.above' : 'ct.below', { v: p._eur(Math.abs(eur - item.instalment), 0) }))}</span>`;
};

const ehPaidStrip = (used, paid, colour) => {
  if (!paid) return '';
  const max = Math.max(used, paid) * 1.02;
  const at = (v) => `${((Math.max(v, 0) / max) * 100).toFixed(1)}%`;
  return `<div class="ct-strip"><span style="width:${at(used)};background:${colour}"></span><em style="left:${at(paid)}"></em></div>`;
};

/** The twelve months of the contract, and the line of the instalment. */
const ehContractYear = (p, item, colour, names) => {
  const { instalment, months } = item;
  const top = Math.max(...months.map(([, eur]) => eur || 0), instalment || 0, 1) * 1.05;
  const bars = months.map(([day, eur], i) => {
    const h = (Math.max(eur || 0, 0) / top) * 92;
    const bar = eur == null ? '' : `<rect x="${i * 25 + 4}" y="${(94 - Math.max(h, 1)).toFixed(1)}" width="17" height="${Math.max(h, 1).toFixed(1)}" rx="3" fill="${colour}"${day === item.month.first ? '' : ' opacity=".6"'}><title>${ehEsc(`${names(day)[0]} · ${p._eur(eur)}`)}</title></rect>`;
    return `${bar}<text class="svgt" x="${i * 25 + 12.5}" y="108" text-anchor="middle">${ehEsc(names(day)[1])}</text>`;
  }).join('');
  const y = instalment != null ? (94 - (instalment / top) * 92).toFixed(1) : null;
  const line = y == null ? '' : `<path d="M0 ${y}H300" stroke="var(--ink)" stroke-width="1.4" stroke-dasharray="5 4"/>`;
  const key = y == null ? '' : `<div class="ct-key hint">${ehEsc(`${p._t('ct.instalment')} ${p._eur(instalment, 0)}`)}</div>`;
  return `${key}<svg class="ct-year" viewBox="0 0 300 112" role="img" aria-label="${ehEsc(`${ehContractName(p, item.kind)}, ${p._t('ct.year')}`)}">${bars}${line}</svg>`;
};

const ehContractUses = (p, uses, colour) => {
  if (!uses?.length) return '';
  const names = { standby: p._t('hv.standby'), rest: p._t('hv.rest'), subscription: p._t('subscription') };
  const max = Math.max(...uses.map((u) => u.eur));
  const rows = uses.map((u) => `<div class="barrow hbar"><span>${ehEsc(u.name ?? names[u.key])}</span><div class="meter"><div style="width:${((u.eur / max) * 100).toFixed(1)}%;background:${colour}"></div></div><span><b>${ehEsc(p._eur(u.eur, 0))}</b></span></div>`).join('');
  return `<div class="ct-uses"><div class="hint">${ehEsc(p._t('hv.where_goes'))}</div>${rows}</div>`;
};

const ehContract = (p, item, yearly, names, dates) => {
  const [, colour, icon] = EH_CONTRACTS[item.kind];
  const sold = item.kind === 'export';
  const part = yearly ? item.year : item.month;
  const paid = yearly ? part.paid : item.instalment;
  const figures = ehStat(p._t(sold ? 'ct.sold' : 'ct.used'), p._eur(part.eur, 0), p._kwh(part.kwh))
    + (paid == null ? '' : ehStat(p._t(yearly ? sold ? 'ct.received' : 'ct.paid' : 'ct.instalment'), p._eur(paid, 0)))
    + (yearly || part.expected == null ? '' : ehStat(p._t('hv.month_end'), p._eur(part.expected, 0)));
  const end = yearly && part.expected != null ? `<div class="split hint"><span>${ehEsc(p._t('ct.at_end'))}</span>${ehSettled(p, part.expected)}</div>` : '';
  const missing = yearly && part.missing ? `<div class="hint">${ehEsc(p._t('ct.missing', { n: part.missing }))}</div>` : '';
  const hint = paid == null ? `<div class="hint">${ehEsc(p._t('ct.none'))}</div>` : '';
  return `<section class="box ct-card"><div class="ct-head"><span class="pa" style="${ehTint(colour)}">${ehIcon(icon)}</span><h3>${ehEsc(ehContractName(p, item.kind))}</h3>${yearly ? ehSettled(p, part.balance) : ehAgainst(p, item)}</div>${dates ? `<div class="hint">${ehEsc(dates(part))}</div>` : ''}
    <div class="ct-figures">${figures}</div>${ehPaidStrip(part.eur, paid, colour)}${yearly ? ehContractYear(p, item, colour, names) : ''}${end}${missing}${hint}${ehContractUses(p, part.uses, ehInk(colour))}</section>`;
};

export const ehContracts = (p) => {
  const C = p._data.contracts;
  const yearly = p._contractPeriod !== 'month';
  const day = (iso, opts) => new Date(`${iso}T12:00`).toLocaleDateString(p._locale, opts);
  const opts = { day: 'numeric', month: 'short', ...(yearly ? { year: 'numeric' } : {}) };
  const dates = (part) => `${day(part.first, opts)} – ${day(part.last, opts)}`;
  const parts = C.items.map((item) => (yearly ? item.year : item.month));
  // Contracts of different years: each card says its own dates.
  const together = parts.every((part) => part.first === parts[0].first);
  // The same twelve months on every card: named once.
  const formats = ['long', 'narrow'].map((month) => new Intl.DateTimeFormat(p._locale, { month }));
  const named = {};
  const names = (iso) => (named[iso.slice(5, 7)] ??= formats.map((f) => f.format(new Date(`${iso}T12:00`))));
  const seg = ['month', 'year'].map((k) => `<button class="${(k === 'year') === yearly ? 'on' : ''}" data-contracts="${k}" aria-pressed="${(k === 'year') === yearly}">${ehEsc(p._t(`ct.${k}`))}</button>`).join('');
  const sum = (key, value) => (value == null ? '' : `<span>${ehEsc(p._t(key))} ${ehSettled(p, value)}</span>`);
  const total = yearly && C.items.length > 1 ? `<div class="ct-total">${sum('ct.so_far', C.balance)}${sum('ct.at_end', C.expected)}</div>` : '';
  return `<div class="ct-bar"><div class="seg">${seg}</div>${together ? `<b>${ehEsc(dates(parts[0]))}</b>` : ''}${total}</div>
    <div class="ct-grid">${C.items.map((item) => ehContract(p, item, yearly, names, together ? null : dates)).join('')}</div>`;
};

export const ehBindContracts = (p, root) => {
  for (const el of root.querySelectorAll('[data-contracts]')) {
    rcOn(el, 'click', () => {
      p._contractPeriod = el.dataset.contracts;
      p._render();
    });
  }
};
