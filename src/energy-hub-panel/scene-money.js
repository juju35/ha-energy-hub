// ── Header scene: Finances, Budget and Settings ──
// The elements of these three tabs, in the 192 px of `ehTabElement` with their feet on y = 0.
import { ehArray, ehAt, ehRow } from "./scene-parts.js";

const ehTenth = (v) => Number(v.toFixed(1));

// ---- Finances: what the panels bring in, in stacks that grow
const ehCoins = (x, n) => Array.from({ length: n }, (_v, j) => `<path d="M${x} ${ehTenth(-3 - j * 4.3)}v3.2q9 4 18 0v-3.2z" fill="#e0a020"/><ellipse cx="${x + 9}" cy="${ehTenth(-3.3 - j * 4.3)}" rx="9" ry="2.6" fill="#ffd350" stroke="#c98a12" stroke-width=".7"/>`).join('');
const EH_EURO = '<circle r="9" fill="#ffd350" stroke="#c98a12" stroke-width="1.4"/><circle r="6.5" fill="none" stroke="#e9b02c"/><path d="M3.4 -3.3A4.3 4.3 0 1 0 3.4 3.3M-5 -1.2H1M-5 1.2H1" stroke="#a96f08" stroke-width="1.4" fill="none"/>';
const ehFinancesElement = () => `${ehArray(4)}<path d="M62 -22q8 -8 15 -6" stroke="#22a06f" stroke-width="2" stroke-dasharray="3.5 3" fill="none"/>${[2, 4, 6, 8, 11].map((n, i) => ehCoins(82 + i * 21, n)).join('')}<path d="M84 -22L108 -32L130 -40L152 -48L176 -60" stroke="#22a06f" stroke-width="2.6" fill="none" stroke-linejoin="round" stroke-linecap="round"/><path d="M181 -63l-3.2 8.2l-5.4 -6.4z" fill="#22a06f"/>${ehAt(EH_EURO, 68, -46, 0.8)}`;

// ---- Budget: a jar per energy there is
const EH_JARS = {
  electricity: ['#e08a1e', '<path d="M2 -9L-6 2H-.5L-2.5 9L6 -2.5H.8Z" fill="#f2a516"/>'],
  water: ['#2f8ae0', '<path d="M0 -9Q7 -1 5 4A5.6 5.6 0 0 1 -5 4Q-7 -1 0 -9Z" fill="#2f8ae0"/><path d="M-2.6 3.4q.6 2.4 2.8 2.8" stroke="#fff" stroke-width="1.2" fill="none" stroke-linecap="round"/>'],
  gas: ['#7d63d8', '<path d="M0 -9Q8 -2 5.4 4.6Q3.4 8 0 8Q-3.6 8 -5.4 4.6Q-6.8 0 -3 -4Q-2.4 -1.6 -1 -1.6Q.8 -4.6 0 -9Z" fill="#8a6fe0"/><path d="M0 -1Q3.6 3 2 5.6Q0 7.4 -2 5.6Q-3.2 3 0 -1Z" fill="#d9ccff"/>'],
};
const EH_JAR_SHAPE = 'M2 -40Q2 -44 6 -44H38Q42 -44 42 -40V-6Q42 -1 37 -1H7Q2 -1 2 -6Z';
/** `share`: how full, 0 to 1. */
const ehJar = (kind, share) => {
  const [colour, icon] = EH_JARS[kind];
  let coins = '';
  for (let row = 0; row < Math.max(1, Math.round(share * 7)); row++) {
    for (let k = 0; k < 4; k++) coins += `<ellipse cx="${6 + k * 10 + (row % 2 ? 4 : 0)}" cy="${-6 - row * 5}" rx="7" ry="3" fill="${(row + k) % 3 ? '#ffd350' : '#ffdf7d'}" stroke="#c98a12" stroke-width=".7"/>`;
  }
  return `<clipPath id="ehs-jar-${kind}"><path d="${EH_JAR_SHAPE}"/></clipPath><path d="${EH_JAR_SHAPE}" fill="#eaf4fa"/><g clip-path="url(#ehs-jar-${kind})">${coins}</g><path d="${EH_JAR_SHAPE}" fill="none" stroke="#8fa9ba" stroke-width="1.5"/><path d="M6.5 -38V-10" stroke="#fff" stroke-width="2.4" stroke-linecap="round" opacity=".85"/><rect x="4" y="-51" width="36" height="7.5" rx="2.4" fill="${colour}"/><path d="M4 -46.4h36" stroke="#000" stroke-opacity=".18"/><path d="M15 -51.4v1.4h14v-1.4" stroke="#fff" stroke-opacity=".7" stroke-width="1.4" fill="none"/><rect x="10.5" y="-34" width="23" height="21" rx="4" fill="#fff" stroke="#c9d5de" stroke-width=".9"/>${ehAt(icon, 22, -23.5, 0.88)}`;
};
/** `costs`: what each energy cost this month, null when unknown; the dearest fills its jar. */
const ehBudgetElement = ({ costs }) => {
  const kinds = Object.keys(EH_JARS).filter((kind) => kind in costs);
  const most = Math.max(0, ...kinds.map((kind) => costs[kind] || 0));
  const share = (kind) => (costs[kind] == null || !most ? 0.5 : costs[kind] / most);
  return ehRow((kinds.length ? kinds : ['electricity']).map((kind) => [ehJar(kind, share(kind)), 44]), 22);
};

// ---- Settings: the electrical panel opened, and the tools
const ehGear = (r, teeth, colour, edge) => `<g fill="${colour}" stroke="${edge}">${Array.from({ length: teeth }, (_v, i) => `<rect x="${ehTenth(-r * 0.17)}" y="${ehTenth(-r * 1.2)}" width="${ehTenth(r * 0.34)}" height="${ehTenth(r * 0.5)}" rx=".8" transform="rotate(${(360 / teeth) * i})"/>`).join('')}<circle r="${r}"/></g><circle r="${ehTenth(r * 0.62)}" fill="none" stroke="${edge}" opacity=".6"/><circle r="${ehTenth(r * 0.36)}" fill="#f5f8fa" stroke="${edge}" stroke-width="1.2"/>`;
const EH_SETTINGS = (() => {
  const breaker = (x, y, on, colour) => `<rect x="${x}" y="${y}" width="8" height="15" rx="1.2" fill="#fdfefe" stroke="#a9b5c1" stroke-width=".8"/><rect x="${x + 2}" y="${on ? y + 2 : y + 7.5}" width="4" height="5.5" rx=".8" fill="${on ? colour : '#8b97a3'}"/>`;
  const breakers = [0, 1, 2, 3, 4].map((i) => breaker(ehTenth(9 + i * 9.6), -49, i !== 3, '#22a06f') + breaker(ehTenth(9 + i * 9.6), -28, i !== 1, i === 4 ? '#f2a516' : '#22a06f')).join('');
  const board = `<path d="M64 -58L86 -62V2L64 -2Z" fill="#dfe6ec" stroke="#a9b5c1" stroke-width="1.2"/><path d="M80 -31v6" stroke="#5b6673" stroke-width="2.4" stroke-linecap="round"/><path d="M75 -52l-5 7h4l-1.6 5l5.4 -7.4h-4z" fill="#f2a516"/><rect y="-60" width="65" height="59" rx="3" fill="#eef2f5" stroke="#97a5b2" stroke-width="1.4"/><path d="M5 -41.5H60M5 -20.5H60" stroke="#c3ccd5" stroke-width="3"/><rect x="5" y="-55" width="55" height="50" rx="2" fill="none" stroke="#cdd6de"/>${breakers}`;
  const driver = '<path d="M0 0V-26" stroke="#aeb9c4" stroke-width="3"/><path d="M-4 -26H4V-44Q4 -48 0 -48Q-4 -48 -4 -44Z" fill="#f2a516"/><path d="M-1 -29v-14" stroke="#c97a10" stroke-width="1.4"/>';
  const wrench = '<path d="M-3 0V-34Q-10 -38 -8 -46Q-7 -50 -3 -52V-44L0 -42L3 -44V-52Q7 -50 8 -46Q10 -38 3 -34V0Q0 3 -3 0Z" fill="#aeb9c4" stroke="#7b8794"/>';
  const toolbox = '<path d="M14 -25V-31Q14 -34 17 -34H33Q36 -34 36 -31V-25" stroke="#8d2c1c" stroke-width="3" fill="none"/><rect y="-26" width="50" height="26" rx="3" fill="#e2492f"/><path d="M0 -15H50" stroke="#a83220" stroke-width="1.6"/><rect y="-26" width="50" height="6" rx="3" fill="#f26a4e"/><rect x="8" y="-18" width="7" height="6" rx="1" fill="#ffd350"/><rect x="35" y="-18" width="7" height="6" rx="1" fill="#ffd350"/>';
  return `${ehAt(board, 4, 0)}<g transform="translate(110 -20) rotate(-16)">${driver}</g><g transform="translate(131 -20) rotate(10)">${wrench}</g>${ehAt(toolbox, 98, 0)}${ehAt(ehGear(13, 8, '#8fa3b8', '#64788d'), 170, -15.6)}`;
})();

/** The element of Finances, Budget or Settings; '' for any other tab. */
export const ehMoneyElement = (m) => {
  if (m.tab === 'finances') return ehFinancesElement();
  if (m.tab === 'budget') return ehBudgetElement(m);
  return m.tab === 'settings' ? EH_SETTINGS : '';
};
