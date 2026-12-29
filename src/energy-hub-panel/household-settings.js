// ── Household settings ──
// Settings > Tariffs: the prices of the water and the gas, the budgets and the meters found, saved from here unless
// configuration.yaml says them; Settings > Alerts: a switch per alert. Only administrators may change them.
import { EH_OK, EH_RED, EH_REST, ehEsc, ehIcon, ehPill, ehTint } from "./colours-helpers.js";
import { ehContractName } from "./contracts-view.js";
import { rcOn } from "./in-place-redraw.js";

const EH_BUDGETS = ['electricity', 'gas', 'water', 'tank', 'total'];

const ehTiers = (s) => s.contracts?.water?.tiers || [];
/** The figures in use, as the form shows them: the subscriptions by month, the YAML has them by year. */
const ehHomeValues = (s) => {
  const water = s.contracts?.water || {};
  const gas = s.contracts?.gas || {};
  const month = (v) => (v == null ? null : Math.round((v / 12) * 100) / 100);
  const contracts = Object.entries(s.power_contracts || {}).flatMap(([kind, c]) => [[`contracts.${kind}.sub`, month(c.subscription)], [`contracts.${kind}.instalment`, c.instalment]]);
  return {
    'water.sub': month(water.subscription), 'water.low': ehTiers(s)[0]?.price, 'water.limit': ehTiers(s)[0]?.up_to, 'water.price': water.price, occupants: s.occupants,
    'gas.sub': month(gas.subscription), 'gas.price': gas.price_kwh ?? gas.price, 'gas.heat': gas.kwh_per_m3,
    'budget.electricity': s.budget, 'budget.water': s.budgets?.water, 'budget.gas': s.budgets?.gas, 'budget.tank': s.budgets?.tank, 'budget.total': s.budgets?.total, billing_start_day: s.billing_start_day,
    ...Object.fromEntries(contracts), 'contracts.year_start.month': s.contract_year_start?.[0], 'contracts.year_start.day': s.contract_year_start?.[1],
  };
};
const ehHomeField = (p, key) => p._homeDraft?.[key] ?? (ehHomeValues(p._settings || {})[key] ?? '');
/** A typed number, a comma for its decimals or not; null when empty, an error said to the user when it is not one. */
const ehTyped = (p, key) => {
  const text = String(ehHomeField(p, key)).trim().replace(/\s/g, '').replace(',', '.');
  if (!text) return null;
  const v = Number(text);
  if (!Number.isFinite(v) || v < 0) throw new Error(p._t('hs.not_number', { v: ehHomeField(p, key) }));
  return v;
};

/** The contracts typed; the day their year starts on only when it is not the one that goes without saying. */
const ehContractsMessage = (p, locked, num) => {
  const s = p._settings;
  const out = {};
  for (const kind of s.contract_kinds || []) {
    if (locked.has(`contracts.${kind}`)) continue;
    const [sub, instalment] = [num(`contracts.${kind}.sub`), num(`contracts.${kind}.instalment`)];
    const terms = { ...(sub ? { subscription: Math.round(sub * 12 * 100) / 100 } : {}), ...(instalment ? { instalment } : {}) };
    if (Object.keys(terms).length) out[kind] = terms;
  }
  if (locked.has('contracts.year_start')) return out;
  const [month, day] = [num('contracts.year_start.month') ?? 1, num('contracts.year_start.day') ?? 1];
  if (!Number.isInteger(month) || !Number.isInteger(day) || month < 1 || month > 12 || day < 1 || day > 28) throw new Error(p._t('ct.range'));
  const two = (v) => String(v).padStart(2, '0');
  return month === 1 && day === (s.billing_start_day ?? 1) ? out : { ...out, year_start: `${two(month)}-${two(day)}` };
};

/** What a Save sends: only the box saved, and never what the YAML holds. */
export const ehHomeMessage = (p, box) => {
  const s = p._settings;
  const locked = new Set(s.locked || []);
  const num = (key) => ehTyped(p, key);
  if (box === 'budget') {
    const budget = {};
    for (const kind of EH_BUDGETS) {
      const v = locked.has(`budget.${kind}`) ? null : num(`budget.${kind}`);
      if (v) budget[kind] = v;
    }
    if (locked.has('billing_start_day')) return { budget };
    const day = num('billing_start_day') ?? 1;
    if (!Number.isInteger(day) || day < 1 || day > 28) throw new Error(p._t('hs.bill_range'));
    return day === (s.billing_start_day ?? 1) ? { budget } : { budget, billing_start_day: day };
  }
  if (box === 'contracts') return { contracts: ehContractsMessage(p, locked, num) };
  const yearly = (v) => (v ? { subscription: Math.round(v * 12 * 100) / 100 } : {});
  const price = num(`${box}.price`);
  const sub = num(`${box}.sub`);
  if (box === 'gas') {
    const heat = num('gas.heat');
    if (price == null && (sub || heat)) throw new Error(p._t('hs.price_needed'));
    if (price == null) return { gas: null };
    return { gas: s.gas_unit === 'kWh' ? { price, ...yearly(sub) } : { price_kwh: price, ...(heat ? { kwh_per_m3: heat } : {}), ...yearly(sub) } };
  }
  const out = {};
  if (!locked.has('occupants')) out.occupants = num('occupants') || null;
  if (locked.has('water')) return out;
  const [low, limit] = [num('water.low'), num('water.limit')];
  if ((low == null) !== (limit == null)) throw new Error(p._t('hs.tier_needs'));
  if (price == null && (sub || low != null)) throw new Error(p._t('hs.price_needed'));
  out.water = price == null ? null : { price, ...yearly(sub), ...(limit ? { tiers: [{ up_to: limit, price: low }] } : {}) };
  return out;
};

const ehForm = (p, box, title, fields) => {
  const s = p._settings;
  const admin = p._hass?.user?.is_admin;
  const locked = new Set(s.locked || []);
  const held = (key) => key.split('.').some((_, i, parts) => locked.has(parts.slice(0, i + 1).join('.')));
  const all = fields.every(([key]) => held(key));
  const rows = fields.map(([key, label, unit, hint]) => {
    const off = !admin || held(key);
    const value = ehHomeField(p, key);
    const shown = typeof value === 'number' ? String(value).replace('.', (1.5).toLocaleString(p._locale).includes(',') ? ',' : '.') : value;
    return `<label class="hsrow"><span>${ehEsc(label)}${held(key) && !all ? ' <span class="pill small">YAML</span>' : ''}</span><span class="hsin"><input class="entin" inputmode="decimal" data-home="${key}" value="${ehEsc(shown)}" placeholder="${ehEsc(hint || '')}"${off ? ' disabled' : ''}><em>${ehEsc(unit)}</em></span></label>`;
  }).join('');
  const save = admin && fields.some(([key]) => !held(key)) ? `<div class="entbar"><button class="copy" data-home-save="${box}">${ehEsc(p._t('entities_save'))}</button></div>` : '';
  return p._box(title, all ? 'YAML' : '', `${rows}${save}`);
};

export const ehHouseholdSettings = (p) => {
  const s = p._settings;
  if (!s?.meters) return '';
  const euro = p._data.currency === 'EUR' ? '€' : p._data.currency;
  const has = (kind) => s.meters.some((m) => m.kind === kind) || s.contracts?.[kind];
  const found = (kind) => (s.found_prices?.[kind] != null ? p._num(s.found_prices[kind], 2) : '');
  const kwh = s.gas_unit === 'kWh';
  const perM3 = !kwh && s.contracts?.gas?.price != null;
  const boxes = [];
  if (has('water')) {
    boxes.push(ehForm(p, 'water', p._t('hs.water'), [
      ['water.sub', p._t('hs.sub'), euro], ['water.low', p._t('hs.low'), euro], ['water.limit', p._t('hs.limit'), 'm³'],
      ['water.price', p._t('hs.beyond'), euro, found('water')], ['occupants', p._t('hs.people'), ''],
    ]));
  }
  if (has('gas')) {
    boxes.push(ehForm(p, 'gas', p._t('hs.gas'), [
      ['gas.sub', p._t('hs.sub'), euro], ['gas.price', p._t(perM3 ? 'hs.per_m3' : 'hs.per_kwh'), euro, kwh ? found('gas') : ''],
      ...(kwh ? [] : [['gas.heat', p._t('hs.heat'), 'kWh', '11,2'.replace(',', (1.5).toLocaleString(p._locale)[1])]]),
    ]));
  }
  const kinds = EH_BUDGETS.filter((k) => k === 'electricity' || k === 'total' || (k === 'tank' ? s.tank : has(k)));
  // The electricity alone: its budget is the whole one.
  const listed = kinds.length === 2 ? ['electricity'] : kinds;
  boxes.push(ehForm(p, 'budget', p._t('hs.budgets'), listed.map((k) => [`budget.${k}`, p._t(k === 'total' ? 'hs.total' : `hv.meter.${k}`), euro]).concat([['billing_start_day', p._t('hs.bill_day'), '']])));
  if (s.contract_kinds) {
    boxes.push(ehForm(p, 'contracts', p._t('ct.electricity'), [
      ...s.contract_kinds.flatMap((kind) => {
        const name = ehContractName(p, kind);
        return [[`contracts.${kind}.sub`, `${name} · ${p._t('hs.sub')}`, euro], [`contracts.${kind}.instalment`, `${name} · ${p._t('ct.per_month')}`, euro]];
      }),
      ['contracts.year_start.day', p._t('ct.first_day'), ''], ['contracts.year_start.month', p._t('ct.first_month'), ''],
    ]));
  }
  const meters = s.meters.map((m) => `<div class="hsrow"><b>${ehEsc(m.name)}</b><span class="hint">${ehEsc(`${p._t(`hv.meter.${m.kind}`)} · ${p._t(`hs.${m.how}`)}`)}</span></div>`).join('');
  const hint = (s.locked || []).length ? `<div class="hint">${ehEsc(p._t('hs.yaml'))}</div>` : '';
  return `<div class="hsgrid">${boxes.join('')}${meters ? p._box(p._t('hs.meters'), '', meters) : ''}</div>${hint}`;
};

export const ehAlertRow = (p, kind, active, extra) => {
  const muted = new Set(p._data.muted || []).has(kind);
  const name = p._t(`alert_kind.${kind}`);
  const admin = p._hass?.user?.is_admin && !(p._settings?.locked || []).includes('mute_alerts');
  const state = muted ? 'muted' : active ? 'active' : 'inactive';
  const colour = muted ? EH_REST : active ? EH_RED : EH_OK;
  const pill = active || !admin ? `<span class="status" style="${ehPill(active && !muted ? EH_RED : EH_REST)}">${ehEsc(p._t(state))}</span>` : '';
  const toggle = admin ? `<button class="switch" role="switch" aria-checked="${!muted}" aria-label="${ehEsc(name)}" data-mute="${kind}"${p._muting ? ' disabled' : ''}></button>` : '';
  return `<div class="check${muted ? ' off' : ''}"><span class="pa sm" style="${ehTint(colour)}">${ehIcon(muted ? 'close' : active ? 'alert-outline' : 'check', 14)}</span><div class="tt"><div class="a1">${ehEsc(name)}</div><div class="t3">${ehEsc(p._t(`alert_rule.${kind}`))}</div>${extra}</div>${pill}${toggle}</div>`;
};

export const ehBindHousehold = (p, root) => {
  for (const el of root.querySelectorAll('[data-home]')) {
    rcOn(el, 'input', () => {
      p._homeDraft = { ...p._homeDraft, [el.dataset.home]: el.value };
    });
    rcOn(el, 'blur', () => p._deferRender());
  }
  for (const el of root.querySelectorAll('[data-home-save]')) {
    rcOn(el, 'click', () => p._saveSetting(el, async () => p._hass.callWS({ type: 'energy_hub/set_household', ...ehHomeMessage(p, el.dataset.homeSave) }), () => {
      if (!p._homeDraft) return;
      const box = el.dataset.homeSave;
      const next = { ...p._homeDraft };
      for (const k of Object.keys(next)) {
        if (k.startsWith(`${box}.`) || (box === 'water' && k === 'occupants') || (box === 'budget' && k === 'billing_start_day')) {
          delete next[k];
        }
      }
      p._homeDraft = Object.keys(next).length ? next : null;
    }));
  }
  for (const el of root.querySelectorAll('[data-mute]')) {
    rcOn(el, 'click', async () => {
      const muted = new Set(p._data.muted || []);
      if (!muted.delete(el.dataset.mute)) muted.add(el.dataset.mute);
      p._muting = true;
      p._muteError = null;
      p._render();
      try {
        await p._hass.callWS({ type: 'energy_hub/mute_alerts', kinds: [...muted] });
      } catch (err) {
        p._muteError = err?.message || p._t('entities_failed');
      }
      p._muting = false;
      p._render();
    });
  }
};
