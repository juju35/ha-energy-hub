// ── Colours and helpers ──────────────────────────────────────────────────────
import { EH_ICONS } from "./core.js";

export const EH_AMBER = '#BA7517';
export const EH_GREEN = '#3B6D11';
export const EH_TEAL = '#1D9E75';
export const EH_BLUE = '#378ADD';
export const EH_RED = '#E24B4A';
// The day kinds that cost the most, 22 a year: Tempo's red days and the EJP ones.
export const EH_SCARCE = ['red', 'ejp'];
export const EH_VIOLET = '#7F77DD';
// Status colours of the ha-* cards that follow the theme: green OK, grey at rest.
export const EH_OK = 'var(--success-color, #43a047)';
export const EH_REST = 'var(--secondary-text-color)';
// A round badge tinted from its colour (translucent background, icon in the colour), readable on a light or a dark
// theme; and a status text in that colour, mixed with the text colour so it keeps its contrast on both.
export const ehInk = (c) => `color-mix(in srgb, ${c} 75%, var(--primary-text-color))`;
export const ehTint = (c) => `background:color-mix(in srgb, ${c} 18%, transparent);color:${c}`;
export const ehPill = (c) => `background:color-mix(in srgb, ${c} 16%, transparent);color:${ehInk(c)}`;
// Large consumers: a colour and an icon per kind; a second consumer of the same kind takes the next shade.
export const EH_CONSUMER_STYLE = {
  ev_charger: [['#D4537E', '#993556', '#ED93B1'], 'ev-station'],
  heat_pump: [['#D85A30', '#993C1D', '#F0997B'], 'heat-pump-outline'],
  heating: [['#B5482F', '#7E2F1D', '#E08A74'], 'radiator'],
  climate: [['#185FA5', '#0C447C', '#85B7EB'], 'air-conditioner'],
  water_heater: [['#639922', '#27500A', '#97C459'], 'water-boiler'],
  other: [['#888780', '#5F5E5A', '#B4B2A9'], 'power-plug-outline'],
};

export function ehEsc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

// Round axis ticks under ``max``: steps of 1, 2 or 5 × 10^n, about five of them
export function ehTicks(max) {
  const raw = max / 5;
  const mag = 10 ** Math.floor(Math.log10(raw || 1));
  const step = [1, 2, 5, 10].map((k) => k * mag).find((k) => k >= raw) || mag;
  const out = [];
  for (let v = 0; v <= max + 1e-9; v += step) out.push(Math.round(v * 1000) / 1000);
  return out;
}

export function ehIcon(name, size = 18) {
  const path = EH_ICONS[name] || EH_ICONS['information-outline'];
  return `<svg class="ic" width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="${path}"/></svg>`;
}

/** The sub-tabs of a tab, first in the page: `[attribute, value, icon, label, shown]` each, as pills. */
export const ehSubtabs = (label, items, more = '') => `<nav class="subtabs" aria-label="${ehEsc(label)}">${items.map(([attribute, value, icon, text, on]) =>
  `<button class="subtab${on ? ' on' : ''}" data-${attribute}="${value}"${on ? ' aria-current="page"' : ''}>${ehIcon(icon, 16)}${ehEsc(text)}</button>`).join('')}${more}</nav>`;
