// ── Header scene: Heating, Planner and Uses ──
// The elements of these three tabs, in the 192 px of `ehTabElement` with their feet on y = 0, and what lights up in them.
import { EH_APPLIANCES, ehAt, ehRow } from "./scene-parts.js";

const ehPx = (v) => Number(v.toFixed(1));

// ---- Heating: outside, what heats, and the tank at its level
/** Below this mean of the day (°C) the heating is taken as running; below the second one, it is freezing or close. */
const EH_HEATED = 15;
const EH_FROST = 3;

const ehThermometer = (t) => {
  const cold = t < EH_HEATED;
  const h = 4 + (Math.min(Math.max(t, -10), 35) + 10) * 0.7;
  const colour = cold ? '#2f8ae0' : '#e2574c';
  const flakes = [[30, -52, 0.8], [38, -37, 0.55]].map(([x, y, k]) => ehAt('<path d="M0 -6V6M-5.2 -3L5.2 3M-5.2 3L5.2 -3" stroke="#5fa8e6" stroke-width="1.7" stroke-linecap="round"/>', x, y, k)).join('');
  return `<path d="M9 0V-10" stroke="#7b8794" stroke-width="3"/><rect y="-62" width="18" height="54" rx="9" fill="#fff" stroke="#a9b5c1" stroke-width="1.2"/><path d="M9 -52V-20" stroke="#e3e9ef" stroke-width="5" stroke-linecap="round"/><circle cx="9" cy="-17" r="6" fill="${colour}"/><path d="M9 -17V${ehPx(-17 - h)}" stroke="${colour}" stroke-width="5" stroke-linecap="round"/><path d="M14 -50h2M14 -43h2M14 -36h2M14 -29h2" stroke="#8a97a4"/>${t <= EH_FROST ? flakes : ''}`;
};

const ehRadiator = (sections, on) => {
  const w = sections * 11;
  const fins = Array.from({ length: sections }, (_v, i) => `<rect x="${i * 11}" y="-44" width="9.4" height="40" rx="4.4" fill="#f7f4ee" stroke="#b7aea0"/><path d="M${i * 11 + 3} -39v30" stroke="#fff" stroke-width="1.8"/><path d="M${ehPx(i * 11 + 6.7)} -39v30" stroke="#d9d1c4" stroke-width="1.2"/>`).join('');
  const wave = 'q-4 -4 0 -8t0 -8';
  const heat = on ? Array.from({ length: Math.floor(sections / 2.4) }, (_v, i) => `<path d="M${10 + i * 24} -49${wave}m6 16${wave}" />`).join('') : '';
  return `<path d="M-6 -7H4M${w - 4} -7h10v7" stroke="#b9793a" stroke-width="2.6" fill="none"/><rect x="-9" y="-12" width="6" height="8" rx="2" fill="#e2574c"/>${fins}<path d="M5 -4v4M${w - 9} -4v4" stroke="#8d857a" stroke-width="3.4"/><g fill="none" stroke="#ff9a4a" stroke-width="1.8" stroke-linecap="round">${heat}</g>`;
};

const EH_FLAME = '<path d="M21 -34Q31 -25 27 -15Q24 -11 21 -11Q18 -11 15 -15Q12 -21 17 -27Q18 -23 20 -23Q22 -28 21 -34Z" fill="#ff8a1f"/><path d="M21 -25Q26 -19 23.6 -14.4Q21 -11.6 18.6 -14.4Q17 -18 21 -25Z" fill="#ffd75e"/>';
const ehBoiler = (on) => `<path d="M12 -54V-64M30 -54V-64M42 -12H54" stroke="#b9793a" stroke-width="2.6"/><rect y="-54" width="42" height="51" rx="4" fill="#f5f8fa" stroke="#a9b5c1" stroke-width="1.2"/><path d="M4 0v-3M38 0v-3" stroke="#6d7884" stroke-width="4"/><rect x="6" y="-48" width="30" height="8" rx="1.6" fill="#2b3947"/><path d="M9 -44h9" stroke="#7fe3b0" stroke-width="2"/><circle cx="21" cy="-22" r="13" fill="#2a2320" stroke="#8d99a6" stroke-width="2"/>${on ? EH_FLAME : ''}`;

const ehTankArt = (share, label) => {
  const y = ehPx(-5 - 43 * Math.min(Math.max(share, 0), 1));
  return `<path d="M12 0V-6M74 0V-6" stroke="#6d7884" stroke-width="5"/><clipPath id="ehs-tankclip"><rect y="-48" width="86" height="43" rx="21"/></clipPath><rect y="-48" width="86" height="43" rx="21" fill="#e6ecf1"/><g clip-path="url(#ehs-tankclip)"><rect y="${y}" width="86" height="${ehPx(-5 - y)}" fill="#e0a23a"/><path d="M0 ${y}q10.7 -3 21.5 0t21.5 0t21.5 0t21.5 0" stroke="#f6c469" stroke-width="2" fill="none"/></g><rect y="-48" width="86" height="43" rx="21" fill="none" stroke="#97a5b2" stroke-width="1.6"/><path d="M14 -43Q40 -46 70 -43" stroke="#fff" stroke-width="3" opacity=".8" fill="none" stroke-linecap="round"/><path d="M38 -48v-6h10v6" fill="#7b8794"/><text x="43" y="-26" font-size="11" font-weight="500" text-anchor="middle" fill="#2b3947">${label}</text>`;
};

/** [the parts side by side, the gap]; the thermometer only when the day's temperature is known. */
const ehHeatingParts = ({ temp, source, on, tank }) => {
  const parts = temp == null ? [] : [[ehThermometer(temp), temp <= EH_FROST ? 38 : 18]];
  if (source === 'boiler') parts.push([ehBoiler(on), 42]);
  if (source === 'heat_pump') parts.push(EH_APPLIANCES.heat_pump);
  if (tank) parts.push([ehTankArt(tank.share, tank.label), 86]);
  else {
    const sections = source === 'radiators' ? 7 : 5;
    parts.push([ehRadiator(sections, on), sections * 11 + 6]);
  }
  return parts;
};
const EH_HEATING_GAP = 12;

// ---- Planner: a 24-hour clock in the colours of the prices, and the machine that waits for its hour
const EH_CLOCK_LEVEL = { cheap: '#22a06f', normal: '#b3ada0', dear: '#e2574c' };
const ehOnClock = (r, hour) => {
  const a = (hour / 24) * 2 * Math.PI - Math.PI / 2;
  return `${ehPx(r * Math.cos(a))} ${ehPx(r * Math.sin(a))}`;
};
/** `hours`: the level of each half hour of the day, from midnight. */
const ehTariffClock = (hours, now) => {
  const ring = hours.map((level, i) => (level ? `<path d="M${ehOnClock(23.5, i / 2)}A23.5 23.5 0 0 1 ${ehOnClock(23.5, (i + 1.12) / 2)}" stroke="${EH_CLOCK_LEVEL[level]}"/>` : '')).join('');
  return `<path d="M0 0V-8M-9 0H9" stroke="#5b6673" stroke-width="3.4"/><g transform="translate(0 -36)"><circle r="29" fill="#fff" stroke="#5b6673" stroke-width="2.4"/><g fill="none" stroke-width="6">${ring}</g><path d="M0 -17v2.6M17 0h-2.6M0 17v-2.6M-17 0h2.6" stroke="#5b6673" stroke-width="1.5"/><path d="M0 0L${ehOnClock(14, now)}" stroke="#2b3947" stroke-width="3" stroke-linecap="round"/><circle r="2.6" fill="#e08a1e"/></g>`;
};

const EH_DRUM_ON = '<circle cx="20" cy="-19" r="9.6" fill="#8fd0f2"/><path d="M11 -17q4.5 -4 9 0t9 0Q28 -10 20 -9.4Q12 -10 11 -17Z" fill="#2f8ae0"/><circle cx="17" cy="-22" r="1.7" fill="#fff"/><circle cx="23" cy="-24" r="1.2" fill="#fff"/>';
const ehWasher = (on) => `<rect y="-46" width="40" height="44" rx="3.5" fill="#f7f9fb" stroke="#a9b5c1" stroke-width="1.2"/><path d="M0 -36H40" stroke="#d5dde4"/><rect x="4" y="-43" width="11" height="4" rx="1" fill="#dfe6ec"/><circle cx="34" cy="-41" r="2.2" fill="#c3ccd5"/><rect x="18" y="-43.4" width="11" height="4.8" rx="1" fill="#2b3947"/><circle cx="20" cy="-19" r="13" fill="#dfe6ec" stroke="#97a5b2" stroke-width="1.4"/>${on ? EH_DRUM_ON : '<circle cx="20" cy="-19" r="9.6" fill="#5b7285"/><path d="M13 -22q4 -5 10 -4" stroke="#fff" stroke-width="1.6" opacity=".6" fill="none"/>'}<path d="M5 -1h4M31 -1h4" stroke="#6d7884" stroke-width="2.4"/>`;
const EH_DISHWASHER = '<rect y="-46" width="40" height="44" rx="3.5" fill="#eef2f5" stroke="#a9b5c1" stroke-width="1.2"/><path d="M0 -36H40" stroke="#cdd6de"/><rect x="5" y="-43.4" width="14" height="4.8" rx="1" fill="#2b3947"/><circle cx="33" cy="-41" r="1.8" fill="#22b07d"/><path d="M9 -31H31" stroke="#97a5b2" stroke-width="2.6" stroke-linecap="round"/><path d="M5 -1h4M31 -1h4" stroke="#6d7884" stroke-width="2.4"/>';
const ehWaiting = (kind) => ({ washing: [ehWasher(false), 40], dryer: [ehWasher(false), 40], dishwasher: [EH_DISHWASHER, 40] })[kind] || EH_APPLIANCES[kind];

const ehPlannerElement = ({ hours, now, machine }) => {
  const art = machine && ehWaiting(machine.kind);
  if (!art) return ehAt(ehTariffClock(hours, now), 96, 0);
  const [svg, w] = art;
  const left = 96 - (58 + 36 + w) / 2;
  const x = left + 94;
  // "10:00 PM" is wider than "22:00".
  const wide = Math.max(machine.at.length * 6.2 + 14, 40);
  const badge = Math.min(x + w - 16, 194 - wide);
  return `${ehAt(ehTariffClock(hours, now), ehPx(left + 29), 0)}<g transform="translate(${ehPx(left + 63)} 0)"><path d="M0 -34C9 -48 18 -50 27 -42" stroke="#22a06f" stroke-width="2" stroke-dasharray="3.5 3" fill="none"/><path d="M30 -39l-7.6 -.6l3.6 -5.6z" fill="#22a06f"/></g>${ehAt(svg, ehPx(x), 0)}<g transform="translate(${ehPx(badge)} -62)"><rect width="${ehPx(wide)}" height="17" rx="8.5" fill="#fff" stroke="#22a06f" stroke-width="1.6"/><text x="${ehPx(wide / 2)}" y="12.4" font-size="11" font-weight="500" text-anchor="middle" fill="#14724e">${machine.at}</text></g>`;
};

// ---- Uses: the house opened. A room is lit when a machine on a metering plug runs in it, which every user already sees
// in the Overview; nothing of the journal shows here, so the bathroom never lights up.
const ehLaundryRoom = (on) => `${ehAt(ehWasher(on), 133, -3, 0.72)}<path d="M165 -34H182M165 -26H182" stroke="#8c6a48" stroke-width="2"/><path d="M167 -35h6v-5h-6zM175 -27h6v-5h-6z" fill="#7fb7e8"/>`;
const EH_KITCHEN = '<g transform="translate(70 -3)"><path d="M0 0V-17H52V0Z" fill="#8c6a48"/><path d="M-1 -18H53" stroke="#5b4630" stroke-width="2.6"/><rect x="18" y="-16" width="17" height="14" rx="1.4" fill="#3a4654"/><rect x="20.5" y="-11" width="12" height="7" rx="1" fill="#1f2833"/><path d="M22 -13.6h9" stroke="#c3ccd5" stroke-width="1.2"/><path d="M20 -20h12v-5h-12z" fill="#97a5b2"/><path d="M32 -23h6" stroke="#5b6673" stroke-width="1.8"/><path d="M15 -39H37L33 -33H19Z" fill="#c3ccd5"/><path d="M4 -38h8v9h-8zM41 -38h8v9h-8z" fill="#a9805a"/></g>';
const EH_BATHROOM = '<path d="M16 -3V-36Q16 -40 21 -40H26V-37" stroke="#7b8794" stroke-width="1.7" fill="none"/><path d="M21 -36.5H31L29 -39.5H23Z" fill="#97a5b2"/><path d="M33 -15H61Q61 -6 54 -6H40Q33 -6 33 -15Z" fill="#fff" stroke="#a9b5c1"/><path d="M38 -6v3M56 -6v3" stroke="#8a97a4" stroke-width="2"/>';
const ehRoom = (x, w, lit) => `<rect x="${x}" y="-43" width="${w}" height="40" fill="${lit ? '#fff0bf' : '#e6e2d8'}"/>`;
const ehUsesElement = ({ kitchen, laundry }) => `${ehRoom(8, 56, false)}${ehRoom(66, 60, kitchen)}${ehRoom(128, 58, laundry)}${EH_BATHROOM}${EH_KITCHEN}${ehLaundryRoom(laundry)}<path d="M65 -42V-3M127 -42V-3" stroke="#4a6a8c" stroke-width="3"/><path d="M6 -42V-2H187V-42" fill="none" stroke="#405874" stroke-width="4.5"/><path d="M1 -42L15 -62H179L192 -42Z" fill="url(#ehs-roof)"/><path d="M0 -42H193" stroke="#dd3a10" stroke-width="3" stroke-linecap="round"/>`;

/** The element of Heating, Planner or Uses; '' for any other tab, or with nothing to show. */
export const ehHouseholdElement = (m) => {
  if (m.tab === 'heating' && m.heating) return ehRow(ehHeatingParts(m.heating), EH_HEATING_GAP);
  if (m.tab === 'planner' && m.planner) return ehPlannerElement(m.planner);
  if (m.tab === 'usages') return ehUsesElement(m.uses);
  return '';
};

/** What stays bright over the dimmed scene of a dark theme, in the element's own coordinates. */
export const ehHouseholdLight = (m) => {
  if (m.tab === 'heating' && m.heating?.source === 'boiler' && m.heating.on) {
    const parts = ehHeatingParts(m.heating).map(([_svg, w], i, all) => [i === all.length - 2 ? `<circle cx="21" cy="-22" r="26" fill="url(#ehs-glow)" opacity=".6"/>${EH_FLAME}` : '', w]);
    return ehRow(parts, EH_HEATING_GAP);
  }
  if (m.tab !== 'usages') return '';
  const glow = (x, w) => `<rect x="${x - 6}" y="-52" width="${w + 12}" height="58" fill="url(#ehs-glow)" opacity=".5"/><rect x="${x + 1}" y="-39" width="${w - 3}" height="34" fill="#ffe9a8"/>`;
  return `${m.uses.kitchen ? glow(66, 60) + EH_KITCHEN : ''}${m.uses.laundry ? glow(128, 58) + ehLaundryRoom(true) : ''}`;
};

/** The smoke of the house's chimney while a boiler heats. */
export const ehSmoke = (m) => (m.tab === 'heating' && m.heating?.source === 'boiler' && m.heating.on ? `<g fill="${m.dark ? '#9fb0c8' : '#fff'}" opacity=".85"><circle cx="507" cy="8" r="3.2"/><circle cx="502" cy="4" r="4"/><circle cx="495" cy="1.5" r="4.4"/></g>` : '');

const EH_ROOM_KINDS = { kitchen: ['cooking', 'dishwasher'], laundry: ['washing', 'dryer'] };

/** What the three elements draw, from the snapshot. `format`: how to write a share and a time. */
export const ehHouseholdScene = (d, now, format) => {
  const h = d.heating;
  const temp = h?.week[0]?.temp ?? null;
  const burns = h && (h.tank || h.items.some((i) => i.kind === 'gas'));
  const pump = (d.consumers || []).some((c) => c.kind === 'heat_pump');
  const plan = d.planner?.slots.length ? d.planner : null;
  const hours = Array(48).fill(null);
  for (const [i, [at]] of (plan?.slots || []).entries()) {
    const t = new Date(at);
    hours[t.getHours() * 2 + (t.getMinutes() >= 30 ? 1 : 0)] = plan.levels[i];
  }
  // The laundry first: it is what waits best. One whose hour has come waits for nothing.
  const later = (plan?.machines || []).filter((x) => x.best.start && Date.parse(x.best.start) - now > 1800000);
  const first = later.find((x) => EH_ROOM_KINDS.laundry.includes(x.kind)) || later[0];
  const runs = (room) => (d.appliances || []).some((a) => a.running && EH_ROOM_KINDS[room].includes(a.kind));
  return {
    heating: h ? {
      temp,
      source: burns ? 'boiler' : pump ? 'heat_pump' : 'radiators',
      on: temp != null && temp < EH_HEATED,
      tank: h.tank?.share != null ? { share: h.tank.share, label: format.share(h.tank.share) } : null,
    } : null,
    planner: plan ? { hours, now: now.getHours() + now.getMinutes() / 60, machine: first ? { kind: first.kind, at: format.time(first.best.start) } : null } : null,
    uses: { kitchen: runs('kitchen'), laundry: runs('laundry') },
  };
};
