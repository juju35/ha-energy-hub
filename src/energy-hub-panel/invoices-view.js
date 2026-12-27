// ── Bills of the water ──
// The instalments, the last bill and the price really paid, as the supplier's integration knows them
// (`energy_hub/invoices`): in the Budget tab (Finances with solar panels), for administrators only.
import { EH_AMBER, EH_BLUE, EH_OK, EH_REST, ehEsc } from "./colours-helpers.js";
import { ehSigned, ehStrip } from "./energies-view.js";
import { rcOn } from "./in-place-redraw.js";

const EH_STATUS = { paid: EH_OK, upcoming: EH_BLUE, unconfirmed: EH_AMBER, excluded: EH_REST };

const ehBillDay = (p, iso, opts = { day: 'numeric', month: 'short', year: 'numeric' }) => new Date(`${iso}T12:00`).toLocaleDateString(p._locale, opts);
const ehBillRow = (label, value) => (value ? `<div class="split"><span>${ehEsc(label)}</span><b>${ehEsc(value)}</b></div>` : '');

/** The days up to a payment, in the words of the language ("tomorrow", "in 17 days"). */
const ehInDays = (p, iso) => {
  const days = Math.round((Date.parse(`${iso}T00:00Z`) - Date.parse(`${p._data.generated.slice(0, 10)}T00:00Z`)) / 864e5);
  return new Intl.RelativeTimeFormat(p._locale, { numeric: 'auto' }).format(days, 'day');
};

const ehPlan = (p, b, i, hint) => {
  if (!b.schedule.length && b.next_payment == null) return '';
  const next = b.next_payment != null && b.next_payment_date
    ? `<div class="alltop"><b>${ehEsc(p._eur(b.next_payment))}</b><span class="hint">${ehEsc(p._t('iv.next'))}</span><span class="right"><b>${ehEsc(ehInDays(p, b.next_payment_date))}</b><span class="t3">${ehEsc(ehBillDay(p, b.next_payment_date, { weekday: 'long', day: 'numeric', month: 'long' }))}</span></span></div>`
    : `<div class="hint">${ehEsc(p._t('iv.no_next'))}</div>`;
  const counted = b.schedule.filter(([, , status]) => status !== 'excluded');
  const paid = b.plan_total ? `${ehStrip((b.plan_paid || 0) / b.plan_total, EH_OK)}<div class="split"><span>${ehEsc(p._t('iv.paid', { a: p._eur(b.plan_paid || 0), b: p._eur(b.plan_total) }))}</span><b>${ehEsc(p._pct((b.plan_paid || 0) / b.plan_total))}</b></div>` : '';
  const count = counted.length ? ehBillRow(p._t('iv.confirmed'), `${counted.filter(([, , status]) => status === 'paid').length} / ${counted.length}`) : '';
  const open = p._invoices.open === i;
  const rows = open ? b.schedule.map(([day, amount, status]) => `<div class="mrow3"><span class="sw" style="background:${EH_STATUS[status]}"></span><span>${ehEsc(ehBillDay(p, day))}</span><b>${ehEsc(p._eur(amount))}</b><span class="hint">${ehEsc(p._t(`iv.s_${status}`))}</span></div>`).join('') : '';
  const more = b.schedule.length ? `<div class="seg gap"><button data-schedule="${i}" class="${open ? 'on' : ''}" aria-expanded="${open}">${ehEsc(p._t('iv.schedule'))}</button></div>${rows}` : '';
  return p._box(p._t('iv.plan'), hint, `${next}${paid}${count}${ehBillRow(p._t('iv.left'), b.plan_future != null ? p._eur(b.plan_future) : '')}${more}`);
};

const ehBill = (p, b, hint) => {
  if (b.invoice_date == null && b.billed_volume == null) return '';
  const m3 = (v, d) => (v == null ? '' : `${p._num(v, d)} m³`);
  const price = (v, estimated) => (v == null ? '' : `${p._eur(v)}/m³${estimated ? ` · ${p._t('iv.estimated')}` : ''}`);
  const gap = (v, text) => (v == null ? '' : `${v > 0 ? '+' : ''}${text}`);
  const top = b.invoice_amount != null ? `<div class="alltop"><b>${ehEsc(p._eur(b.invoice_amount))}</b>${b.invoice_date ? `<span class="hint">${ehEsc(p._t('iv.issued', { d: ehBillDay(p, b.invoice_date) }))}</span>` : ''}</div>` : b.invoice_date ? `<div class="hint">${ehEsc(p._t('iv.issued', { d: ehBillDay(p, b.invoice_date) }))}</div>` : '';
  const dates = b.billed_start && b.billed_end ? ` · ${ehBillDay(p, b.billed_start)} – ${ehBillDay(p, b.billed_end)}` : '';
  const paid = b.invoice_price ?? b.estimated_invoice_price;
  // The integration falls back on the price typed there when the last bill gives none.
  const source = b.forecast_price_source;
  const rate = !source || source === 'no_base' ? '' : p._t(`iv.r_${['manual', 'confirmed_bill', 'estimated_bill'].includes(source) ? source : 'fallback'}`);
  return p._box(p._t('iv.bill'), hint, `${top}${ehBillRow(`${p._t('iv.billed')}${dates}`, m3(b.billed_volume, 0))}${ehBillRow(p._t('iv.index'), m3(b.billed_index, 0))}${ehBillRow(p._t('iv.price'), price(paid, b.invoice_price == null))}${ehBillRow(p._t('iv.variable'), price(b.estimated_variable_price, true))}${ehBillRow(p._t('iv.volume_gap'), gap(b.billed_volume_delta, m3(b.billed_volume_delta, 1)))}${ehBillRow(p._t('iv.delta'), gap(b.invoice_delta, p._eur(b.invoice_delta)))}${ehBillRow(p._t('iv.rate'), rate)}${paid == null ? `<div class="hint gap">${ehEsc(p._t('iv.no_price'))}</div>` : ''}`);
};

const ehBillYears = (p, b, hint) => {
  const year = Number(p._data.generated.slice(0, 4));
  const block = (title, now, before, text, change, estimated) => {
    if (now == null && before == null) return '';
    const top = Math.max(now || 0, before || 0) || 1;
    const line = (y, v, colour) => (v == null ? '' : `<div class="mrow"><span>${y}</span>${ehStrip(v / top, colour)}<b>${ehEsc(text(v))}</b></div>`);
    const words = change == null ? '' : ehBillRow(`${p._t('iv.same')}${estimated ? ` · ${p._t('iv.estimated')}` : ''}`, ehSigned(p, change));
    return `<div><div class="hint gap">${ehEsc(p._t(title))}</div>${line(year, now, EH_BLUE)}${line(year - 1, before, EH_REST)}${words}</div>`;
  };
  // Only the periods billed in both years compare; the totals of the years are shown as they are.
  const since = (key) => (b[key] != null && b.references[key] ? b[key] / b.references[key] - 1 : null);
  const guess = (key) => b.estimated.includes(key);
  const blocks = [
    block('iv.invoices', b.invoiced_year, b.invoiced_previous_year, (v) => p._eur(v, 0), since('invoiced_year'), guess('invoiced_year')),
    block('iv.volumes', b.billed_year, b.billed_previous_year, (v) => `${p._num(v, 0)} m³`, since('billed_year'), guess('billed_year')),
    block('iv.prices', b.billed_price_year, b.billed_price_previous_year, (v) => p._eur(v), b.billed_price_change != null ? b.billed_price_change / 100 : null, guess('billed_price_change') || guess('billed_price_year')),
  ].join('');
  return blocks ? p._box(p._t('iv.years'), hint, `<div class="byear">${blocks}</div>`) : '';
};

export const ehInvoices = (p) => {
  if (!p._hass?.user?.is_admin) return '';
  const { meters = [], error } = (p._invoices ??= {});
  if (error) return `<div data-invoices>${p._box(p._t('iv.bill'), '', `<div class="hint">${ehEsc(error)}</div>`)}</div>`;
  const boxes = meters.map((b, i) => {
    const hint = meters.length > 1 ? b.name : '';
    const pair = [ehPlan(p, b, i, hint), ehBill(p, b, hint)].filter(Boolean);
    return `${pair.length > 1 ? `<div class="grid2">${pair.join('')}</div>` : pair.join('')}${ehBillYears(p, b, hint)}`;
  }).join('');
  return `<div class="stats" data-invoices${boxes ? '' : ' hidden'}>${boxes}${boxes ? `<div class="hint">${ehEsc(p._t('iv.admins'))}</div>` : ''}</div>`;
};

/** Asks for the bills, again each hour. */
export const ehLoadInvoices = async (p) => {
  const st = (p._invoices ??= {});
  const key = p._data.generated.slice(0, 13);
  // Not loaded yet: asked again with the next snapshot, not in an hour.
  if (st.key === key || st.failed === p._data.generated) return;
  st.key = key;
  try {
    Object.assign(st, { meters: (await p._hass.callWS({ type: 'energy_hub/invoices' })).meters, error: null, failed: null });
  } catch (err) {
    Object.assign(st, { error: err?.message || String(err), failed: p._data.generated, key: undefined });
  }
  if (p._tab === 'budget' || p._tab === 'finances') p._softRender();
};

export const ehBindInvoices = (p, root) => {
  if (!root.querySelector('[data-invoices]')) return;
  ehLoadInvoices(p);
  for (const el of root.querySelectorAll('[data-schedule]')) {
    rcOn(el, 'click', () => {
      const i = Number(el.dataset.schedule);
      p._invoices.open = p._invoices.open === i ? null : i;
      p._render();
      root.querySelector(`[data-schedule="${i}"]`)?.focus?.({ preventScroll: true });
    });
  }
};
