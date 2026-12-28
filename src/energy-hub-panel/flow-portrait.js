// ── Energy flow: links, and the portrait layout of narrow screens ────────────
import { EH_AMBER, EH_BLUE, EH_GREEN, EH_TEAL, ehEsc, ehIcon } from "./colours-helpers.js";

// The length of a flow path ("M x y L x y" or "M x y C x1 y1 x2 y2 x y"), the cubic sampled in 16 steps, so the dots
// of a short link keep the spacing and the speed of a long one (#76).
export function ehFlowLength(path) {
  const n = path.match(/-?[\d.]+/g).map(Number);
  if (n.length < 8) return Math.hypot(n[2] - n[0], n[3] - n[1]);
  const at = (t, a, b, c, e) => (1 - t) ** 3 * a + 3 * (1 - t) ** 2 * t * b + 3 * (1 - t) * t * t * c + t ** 3 * e;
  let len = 0;
  for (let i = 1, px = n[0], py = n[1]; i <= 16; i++) {
    const x = at(i / 16, n[0], n[2], n[4], n[6]);
    const y = at(i / 16, n[1], n[3], n[5], n[7]);
    len += Math.hypot(x - px, y - py);
    px = x;
    py = y;
  }
  return len;
}

// One link of the flow: a grey track, and dots in the link's colour moving along it when power flows (`reverse`: from
// the path's end to its start). Dots and duration in proportion to the length, against the 84 px solar → home link: the
// same gap between the dots and the same speed on every link, short or long (#76). `track` adds attributes to the track
// (the portrait's stretched drawing keeps its stroke width with vector-effect).
export function ehFlowLink(path, kw, color, reverse = false, track = '') {
  const w = Math.max(2, Math.min(8, 2 + Math.abs(kw) * 1.4));
  if (Math.abs(kw) < 0.02) return `<path d="${path}" fill="none" stroke="var(--divider-color)" stroke-width="6" stroke-linecap="round"${track}/>`;
  const scale = ehFlowLength(path) / 84;
  const speed = Math.max(1.2, 3 - Math.abs(kw) * 0.4).toFixed(2);
  let dots = '';
  const n = Math.max(1, Math.round(Math.min(5, 2 + Math.round(Math.abs(kw))) * scale));
  const dur = (speed * scale).toFixed(2);
  for (let i = 0; i < n; i++) dots += `<circle r="${(w / 2).toFixed(1)}" fill="${color}"><animateMotion dur="${dur}s" begin="-${((i * dur) / n).toFixed(2)}s" repeatCount="indefinite" path="${path}" keyPoints="${reverse ? '1;0' : '0;1'}" keyTimes="0;1" calcMode="linear"/></circle>`;
  return `<path d="${path}" fill="none" stroke="var(--divider-color)" stroke-width="${w + 3}" stroke-linecap="round"${track}/>${dots}`;
}

// A link of a portrait drawing, stretched to the section's width (x only): each dot is an ellipse whose x radius
// _fitPortrait() narrows by the same factor (`fit`), so it stays round at any width.
export const ehStretchedLink = (path, kw, color, reverse, fit) =>
  ehFlowLink(path, kw, color, reverse, ' vector-effect="non-scaling-stroke"').replace(/<circle r="([\d.]+)"([^>]*)>(.*?)<\/circle>/g, (_m, r, rest, motion) => `<ellipse class="fp-dot" data-r="${r}" rx="${(r * fit).toFixed(2)}" ry="${r}"${rest}>${motion}</ellipse>`);

// A card of a portrait drawing `width` px wide, laid over its links.
export const ehPortraitCard = (width, r, icon, color, name, value, extra) =>
  `<div class="fp-card" style="left:${(r.x / width) * 100}%;top:${r.y}px;width:${(r.w / width) * 100}%;height:${r.h}px"><div class="fp-head"><span class="pa" style="background:color-mix(in srgb, ${color} 18%, transparent);color:${color}">${ehIcon(icon, 16)}</span><span class="fp-name" title="${ehEsc(name)}">${ehEsc(name)}</span></div><div class="fp-value">${ehEsc(value)}</div>${extra}</div>`;

// The day of a large consumer: its energy and the share of it the sun gave (#136); the energy alone without a share.
export const ehConsumerDay = (p, c) =>
  c.solar_share == null ? ehEsc(`${p._kwh(c.kwh || 0)} ${p._t('today')}`) : `${ehEsc(p._kwh(c.kwh || 0))} <span class="csun" title="${ehEsc(p._t('solar_share', { v: p._pct(c.solar_share) }))}">${ehIcon('white-balance-sunny', 11)}${ehEsc(p._pct(c.solar_share))}</span>`;

// The flow on a narrow screen (≤ 600 px, #81): solar above the home, battery and grid below it, then the large
// consumers two per row. The SVG draws only the links, stretched to the width; the cards and the power badges are HTML
// laid over it, so their text keeps its size whatever the width. Same links, colours and estimates as the wide drawing.
export function ehFlowPortrait(p, f) {
  const { L, T, fleet, subs, pvHome, pvBattery, homeBattery, grid, battName, battState, full } = f;
  // The devices of a single consumer hang from it: it comes last, right above them (#161). Those of several ones would
  // cross the cards: each names its own instead.
  const parent = subs.length && subs.every((s) => s.parent === subs[0].parent) ? subs[0].parent : null;
  const cons = parent ? [...f.cons.filter((c) => c.key !== parent), ...f.cons.filter((c) => c.key === parent)] : f.cons;
  const width = 360;
  // The x scale of the last width measured (none yet: drawn at 360 px).
  const fit = p._portraitWidth ? width / p._portraitWidth : 1;
  const cx = width / 2;
  const solar = { x: 82, y: 4, w: 196, h: 94 };
  const home = { ...solar, y: 138 };
  const battery = { x: 0, y: 280, w: 166, h: 115 };
  const network = { ...battery, x: width - battery.w };
  const consY = 427;
  const consSize = { w: 171, h: 98 };
  const nextRow = 121;
  const bottom = (r) => r.y + r.h;
  // The devices inside a consumer: a shorter card each, two per row, under all the consumers.
  const subY = consY + (cons.length > 2 ? nextRow : 0) + consSize.h + (parent ? 28 : 12);
  const subRow = 98;
  const height = subs.length ? subY + Math.ceil(subs.length / 2) * subRow - 2 : cons.length ? consY + (cons.length > 2 ? nextRow : 0) + consSize.h + 4 : bottom(network) + 4;
  const pc = (n) => `${(n / width) * 100}%`;
  const link = (path, kw, color, reverse) => ehStretchedLink(path, kw, color, reverse, fit);
  const line = (content) => (content ? `<div class="fp-meta">${content}</div>` : '');
  const card = (...args) => ehPortraitCard(width, ...args);
  // A power badge on a link: the arrow, in the link's colour, points the way the power goes (down: away from the solar
  // or the home; up: towards the home).
  const badge = (x, y, kw, color, from, to) => {
    if (Math.abs(kw) < 0.02) return '';
    const label = `${kw > 0 ? `${from} → ${to}` : `${to} → ${from}`}: ${p._kw(kw)}`;
    return `<span class="fp-badge" role="img" aria-label="${ehEsc(label)}" style="left:${pc(x)};top:${y}px"><span aria-hidden="true" style="color:${color}">${kw > 0 ? '↓' : '↑'}</span>${ehEsc(p._kw(kw))}</span>`;
  };
  const solarName = p._t('solar');
  const homeName = p._t('home');
  const gridName = p._t('grid');
  const kwh = (v) => (v == null ? '' : ehEsc(p._kwh(v)));
  const solarInfo = [kwh(T.pv_kwh), L.peak_share != null ? ehEsc(p._t('of_peak', { v: p._pct(L.peak_share) })) : ''].filter(Boolean).join(' · ');
  const load = L.load_kw || 0;
  const homeInfo = [kwh(T.load_kwh), load > 0 ? ehEsc(p._t('solar_share', { v: p._pct(Math.min(pvHome / load, 1)) })) : ''].filter(Boolean).join(' · ');
  // Bought and sold today: the grid sits below the home, so what is bought goes up to it and what is sold down.
  const gridIo = (arrow, key, v) => `<span class="fp-io" title="${ehEsc(`${p._t(`role.${key}`)} · ${p._kwh(v)} ${p._t('today')}`)}">${arrow} ${ehEsc(p._kwh(v))}</span>`;
  const gridDay = T.import_kwh != null || T.export_kwh != null ? `${gridIo('↑', 'grid_import_energy', T.import_kwh || 0)} ${gridIo('↓', 'grid_export_energy', T.export_kwh || 0)}` : '';
  const gridState = grid < -0.02 ? p._t('exporting') : grid > 0.02 ? p._t('importing') : p._t('idle');
  const gridColour = grid < 0 ? EH_BLUE : p._gridInColour;
  let paths = link(`M${cx} ${bottom(solar)} L${cx} ${home.y}`, pvHome, EH_GREEN);
  let badges = badge(cx, 118, pvHome, EH_GREEN, solarName, homeName);
  let cards =
    card(solar, 'white-balance-sunny', EH_AMBER, solarName, p._kw(L.pv_kw || 0), line(solarInfo)) +
    card(home, 'home-lightning-bolt-outline', 'var(--success-color, #43a047)', homeName, p._kw(load), line(homeInfo));
  if (fleet) {
    paths += link(`M${solar.x} 46 C12 46 15 181 43 ${battery.y}`, pvBattery, EH_GREEN);
    paths += link(`M124 ${bottom(home)} C124 250 111 252 111 ${battery.y}`, homeBattery, EH_TEAL, homeBattery < 0);
    badges += badge(42, 122, pvBattery, EH_GREEN, solarName, battName) + badge(111, 255, homeBattery, EH_TEAL, homeName, battName);
    const soc = fleet.soc != null ? `<div class="soc"><div style="width:${fleet.soc}%"></div></div>` : '';
    cards += card(battery, 'battery-charging', EH_TEAL, battName, p._pct(fleet.soc == null ? null : fleet.soc / 100), line(ehEsc(battState)) + line(full ? ehEsc(full) : '') + soc);
  }
  paths += link(`M236 ${bottom(home)} C236 250 249 252 249 ${network.y}`, grid, gridColour, grid > 0);
  badges += badge(249, 255, -grid, gridColour, homeName, gridName);
  cards += card(network, 'transmission-tower', EH_BLUE, gridName, p._kw(grid), line(ehEsc(gridState)) + line(gridDay));
  if (cons.length) {
    // The consumers hang from a trunk under the home, two per row; a lone last one is centred. The trunk is a plain
    // track, as wide as the links it carries; the dots run on each consumer's branch, in its colour, as in the wide
    // drawing where each consumer has its own link from the home.
    const branchY = (row) => consY + row * nextRow - 20;
    const rowPower = (row) => cons.slice(row * 2).reduce((sum, c) => sum + Math.max(0, c.kw || 0), 0);
    const trunk = (path, kw) => `<path d="${path}" fill="none" stroke="var(--divider-color)" stroke-width="${kw < 0.02 ? 6 : Math.max(2, Math.min(8, 2 + kw * 1.4)) + 3}" stroke-linecap="round" vector-effect="non-scaling-stroke"/>`;
    paths += trunk(`M${cx} ${bottom(home)} L${cx} ${branchY(0)}`, rowPower(0));
    if (cons.length > 2) paths += trunk(`M${cx} ${branchY(0)} L${cx} ${branchY(1)}`, rowPower(1));
    cons.forEach((c, i) => {
      const row = Math.floor(i / 2);
      const single = i % 2 === 0 && i === cons.length - 1;
      const r = { ...consSize, x: single ? (width - consSize.w) / 2 : i % 2 ? width - consSize.w : 0, y: consY + row * nextRow };
      const endX = r.x + r.w / 2;
      paths += link(`M${cx} ${branchY(row)} C${cx} ${r.y - 7} ${endX} ${r.y - 17} ${endX} ${r.y}`, c.kw || 0, c.color);
      cards += card(r, c.icon, c.color, c.name, p._kw(c.kw || 0), line(ehConsumerDay(p, c)));
    });
    if (parent) {
      // From the consumer down between the cards, and to the side of each device.
      const at = cons.length - 1;
      const lone = at % 2 === 0;
      const from = [lone ? cx : at % 2 ? width - consSize.w / 2 : consSize.w / 2, consY + Math.floor(at / 2) * nextRow + consSize.h];
      const left = (row) => subs.slice(row * 2).reduce((sum, c) => sum + Math.max(0, c.kw || 0), 0);
      const tap = (row) => subY + row * subRow + 20;
      paths += trunk(lone ? `M${cx} ${from[1]} L${cx} ${tap(0)}` : `M${from[0]} ${from[1]} C${from[0]} ${from[1] + 14} ${cx} ${from[1] + 8} ${cx} ${tap(0)}`, left(0));
      for (let row = 1; row * 2 < subs.length; row++) paths += trunk(`M${cx} ${tap(row - 1)} L${cx} ${tap(row)}`, left(row));
      subs.forEach((c, i) => {
        const y = tap(Math.floor(i / 2));
        paths += link(`M${cx} ${y} L${i % 2 ? width - consSize.w : consSize.w} ${y + 26}`, c.kw || 0, c.color);
      });
    }
    subs.forEach((c, i) => {
      const r = { x: i % 2 ? width - consSize.w : 0, y: subY + Math.floor(i / 2) * subRow, w: consSize.w, h: subRow - 6 };
      const within = parent ? '' : line(`<span class="fp-in">${ehEsc(cons.find((x) => x.key === c.parent).name)}</span>`);
      cards += card(r, c.icon, c.color, c.name, p._kw(c.kw || 0), line(ehConsumerDay(p, c)) + within);
    });
  }
  return `<section class="flow-portrait" aria-label="${ehEsc(p._t('energy_flow'))}" style="height:${height}px"><svg class="fp-lines" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" aria-hidden="true">${paths}</svg>${cards}${badges}</section>`;
}
