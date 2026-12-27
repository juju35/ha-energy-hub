// ── Header scene ──
// The illustrated header: the sky, the hills, the house (its solar panels, its battery or its Linky), the pylon and what
// flows on its wire, and one element for the tab shown. On a dark theme the same scene is dimmed, windows and dots lit.
import { EH_SCENE_DEFS, EH_TREE, ehAt, ehBattery, ehBatteryLevel, ehBush, ehClouds, ehHedge, ehHouse, ehLamp, ehLinky, ehLongere, ehPylon, ehTabElement, ehTurbine, ehVillage } from "./scene-parts.js";
import { ehHouseholdElement, ehHouseholdLight, ehSmoke } from "./scene-tabs.js";
import { ehMoneyElement } from "./scene-money.js";

/** The sky's two colours: top, bottom. */
export const ehSceneSky = (m) => {
  if (m.dark) return ['#0e1a38', '#30487a'];
  if (m.hot) return ['#d9dcec', '#fde0bf'];
  if (m.cloudy) return ['#cfd8e0', '#eef1f2'];
  return m.solar ? ['#bfe0f7', '#fdf1d3'] : ['#cfe1f5', '#fbeedd'];
};

const ehQuad = ([a, b, c], t) => [0, 1].map((i) => (1 - t) ** 2 * a[i] + 2 * t * (1 - t) * b[i] + t * t * c[i]);

/**
 * m: dark, still (no animation), solar, producing, cloudy, sun (0-1 along its arc), alert, soc (null: no battery), charging,
 * discharging, flow (-1 sold, 0, 1 bought), hot (tense grid), led (the Linky's light), and for the tabs: tab, levels,
 * kinds, meters, costs, shading, soiling, and heating, planner, uses (see ehHouseholdScene).
 */
export const ehSceneDrawing = (m) => {
  const element = ehHouseholdElement(m) || ehMoneyElement(m) || ehTabElement(m);
  const battery = m.soc != null;
  const win = m.dark ? '#6d6a5c' : '#a9cfe6';
  let o = `<defs>${EH_SCENE_DEFS}</defs>`;
  if (m.dark) {
    for (let i = 0; i < 34; i++) o += `<circle cx="${(i * 97 + 31) % 780}" cy="${5 + ((i * 53) % 44)}" r="${i % 3 ? 0.7 : 1.2}" fill="#fff" opacity="${i % 2 ? 0.9 : 0.5}"/>`;
    o += `<g transform="translate(${element ? -185 : 0} 0)"><circle cx="430" cy="20" r="11" fill="#f4efd8"/><circle cx="435.5" cy="16.5" r="9.6" fill="#152347"/></g>`;
  } else if (m.solar) {
    o += '<path d="M300 86Q520 -58 740 86" fill="none" stroke="#e0b65c" stroke-dasharray="2 5" stroke-width="1.3" opacity=".8"/>';
    if (m.producing && !m.cloudy) {
      const [x, y] = ehQuad([[300, 86], [520, -58], [740, 86]], m.sun).map(Math.round);
      o += `<circle cx="${x}" cy="${y}" r="34" fill="url(#ehs-glow)"/><g transform="translate(${x} ${y})"><g stroke="#ffb71e" stroke-width="2.4" stroke-linecap="round">${[0, 45, 90, 135, 180, 225, 270, 315].map((a) => `<path d="M0 -15v-4" transform="rotate(${a})"/>`).join('')}</g><circle r="11" fill="#ffc933"/><path d="M-6.5 -3Q-5 -7.5 0 -8" stroke="#fff3b8" stroke-width="1.8" fill="none" stroke-linecap="round"/></g>`;
    }
  }
  // A picture per layer: Safari ignores a CSS filter on a part of an SVG, and the night dims some of them only.
  const layers = [];
  const layer = (name) => {
    layers.push(`<svg class="${name}" viewBox="0 0 780 90" preserveAspectRatio="xMaxYMax meet">${o}</svg>`);
    o = '';
  };
  layer('sky');
  if (!m.dark) o += ehClouds(m.cloudy ? 'grey' : m.solar ? 'solar' : 'home');
  o += '<path d="M0 86Q120 58 260 66T520 60T780 56V90H0Z" fill="url(#ehs-hill)" opacity=".75"/>';
  o += ehPylon(752, 68, 0.55, m.hot);
  if (m.solar) o += (element ? [[172, 70, 0.6, 12], [212, 72, 0.72, 52]] : [[236, 70, 0.72, 12], [286, 73, 0.82, 52], [330, 68, 0.55, 80]]).map((t) => ehTurbine(...t, m.still)).join('');
  o += '<path d="M0 88Q160 70 330 76T780 72V90H0Z" fill="url(#ehs-meadow)"/>';
  if (element) {
    // One neighbour stays far left; the element takes the place of the others.
    if (!m.solar) o += ehAt(EH_TREE, 132, 80, 0.05) + ehAt(ehLongere(win), 144, 80, 0.5) + ehHedge(197) + ehAt(EH_TREE, 222, 81, 0.058);
    layer('land');
    o += ehAt(element, 268, 83, 0.97);
    layer('el');
  } else {
    if (!m.solar) o += ehVillage(win);
    o += ehAt(EH_TREE, 438, 83, 0.082) + ehAt(EH_TREE, 404, 82, 0.055);
  }
  o += ehAt(ehHouse(m.solar), 474, 82, 0.108);
  if (!m.solar && !element) o += ehLamp(384, m.dark);
  // The battery right of the house, or after the Linky in a home without solar.
  const bx = m.solar ? 580 : 609;
  let start = [572, 54];
  if (!m.solar) {
    o += ehLinky(580, m.led);
    start = [603, 56];
  }
  if (battery) {
    o += ehBattery(bx, m.soc, m.charging);
    start = m.solar ? [600, 54] : [629, 52];
  }
  if (!element && (m.solar || battery)) o += ehBush(424, 0.7);
  o += ehPylon(664, 82, 1.05, m.hot);
  const wire = [start, start[0] > 610 ? [638, 40] : [625, 42], [648, 27]];
  const path = (pts) => `M${pts[0].join(' ')}Q${pts[1].join(' ')} ${pts[2].join(' ')}`;
  o += `<path d="${path(wire)}M680 27Q716 46 744 40M680 27Q720 42 762 40M676 42Q712 54 746 47" fill="none" stroke="#6b7684"/>${ehBush(690, 0.65)}<rect y="83" width="780" height="7" fill="#7fae4a"/><path d="M0 83.5H780" stroke="#a5cf6c"/>`;
  layer('land');
  // What gives light is drawn over the dimmed scene.
  if (m.dark) {
    o += '<g fill="#ffd75e"><circle cx="498" cy="60" r="22" fill="url(#ehs-glow)" opacity=".7"/><circle cx="552" cy="60" r="20" fill="url(#ehs-glow)" opacity=".7"/><path d="M488 53.2h9.2v12.7h-9.2zM498.9 53.2h9.2v12.7h-9.2zM544.7 53.2h7.5v12.7h-7.5zM553.9 53.2h7.5v12.7h-7.5z"/></g>';
    if (element) o += ehAt(ehHouseholdLight(m), 268, 83, 0.97);
    if (battery) o += `<g transform="translate(${bx} 82)">${ehBatteryLevel(m.soc, m.charging)}</g>`;
    if (!m.solar) o += `<circle cx="596.5" cy="65" r="2" fill="${m.led}"/><path d="M586 54.5h11" stroke="#b9f08a" stroke-width="2.2" stroke-dasharray="2.2 1"/>`;
    if (!m.solar && !element) o += '<path d="M217.5 67h6.5v7h-6.5zM246 67h6.5v7h-6.5zM298 55.5h5.5v7h-5.5zM282 69h5.5v7h-5.5zM336.5 58.5h7v6h-7zM359 68.5h8.5v6.5h-8.5z" fill="#ffd75e" opacity=".9"/><circle cx="397" cy="35" r="14" fill="url(#ehs-glow)"/><path d="M392 31H402L400 36H393Z" fill="#ffe28a"/>';
    if (m.hot) o += '<g fill="#ff9a3c"><circle cx="648" cy="29" r="3"/><circle cx="680" cy="29" r="3"/></g>';
  } else if (m.producing && !m.cloudy) {
    o += `<path d="M516 29L520 29L530 40H525ZM537 29H540L550 40H546Z" fill="#fff" opacity=".55">${m.still ? '' : '<animate attributeName="opacity" values=".1;.75;.1" dur="3.2s" repeatCount="indefinite"/>'}</path>`;
  }
  o += ehSmoke(m);
  // Dots along a path: moving from its start to its end, or still at fixed places.
  const dots = (pts, colour, n, r, seconds) => {
    let out = '';
    for (let i = 0; i < n; i++) {
      const [x, y] = ehQuad(pts, (i + 0.5) / n);
      out += m.still
        ? `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r}" fill="${colour}" stroke="#fff" stroke-width=".8"/>`
        : `<circle r="${r}" fill="${colour}" stroke="#fff" stroke-width=".8"><animateMotion dur="${seconds}s" begin="-${((i * seconds) / n).toFixed(2)}s" repeatCount="indefinite" path="${path(pts)}"/></circle>`;
    }
    return out;
  };
  if (m.flow) o += dots(m.flow > 0 ? [...wire].reverse() : wire, m.hot ? '#ffab4a' : m.solar && m.flow > 0 ? '#8fa3b8' : '#2f8ae0', 3, 2.5, 2);
  if (battery && m.solar && m.producing && m.charging) o += dots([[556, 44], [570, 45], [584, 52]], '#f2a516', 2, 2.2, 1.4);
  if (battery && m.solar && m.discharging) o += dots([[582, 64], [572, 64], [560, 64]], '#22b07d', 2, 2.2, 1.2);
  if (m.alert) o += '<circle cx="566" cy="24" r="8" fill="#e03b3b" stroke="#fff" stroke-width="1.5"/><path d="M566 19.5v5M566 27.2v.6" stroke="#fff" stroke-width="2" stroke-linecap="round"/>';
  layer('lit');
  return `<div class="scene${m.dark ? ' dim' : ''}" aria-hidden="true">${layers.join('')}</div>`;
};
