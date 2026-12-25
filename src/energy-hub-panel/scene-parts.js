// ── Header scene: the drawings ──
// Each function returns SVG markup. The ground is at y = 83 of a 780 × 90 scene; the elements of a tab are drawn from
// their own origin, feet on y = 0. The ids of the gradients start with `ehs-` (defined by EH_SCENE_DEFS).
const ehStops = (id, a, b, dir = 'x2="0" y2="1"') => `<linearGradient id="ehs-${id}" ${dir}><stop stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient>`;

export const EH_SCENE_DEFS = [
  ['tree', '#a8cf3f', '#6fae28'], ['gable', '#3f6790', '#48607f'], ['wall', '#375a80', '#405874'], ['roof', '#ff6a2a', '#f6461a'],
  ['pv', '#1f63dc', '#1450bd'], ['chimney', '#8f8f8f', '#b9b9b9', 'x2="1" y2="0"'], ['glass', '#fff0a0', '#ffd94a'], ['door', '#17d0b4', '#0bb79c'],
  ['hill', '#cfe3a8', '#a9cf7c'], ['meadow', '#b2d685', '#8cbf5a'], ['cloud', '#fff', '#dbe8f4'], ['grey', '#f6f8fa', '#b4c0cb'],
  ['pig', '#ffc0cd', '#ee96ab'], ['tank', '#fff', '#cfd8e0', 'x2="1" y2="0"'],
].map((s) => ehStops(...s)).join('')
  + '<radialGradient id="ehs-glow"><stop stop-color="#ffd65a" stop-opacity=".65"/><stop offset="1" stop-color="#ffd65a" stop-opacity="0"/></radialGradient>';

export const ehAt = (s, x, y, k = 1) => `<g transform="translate(${x} ${y}) scale(${k})">${s}</g>`;
const ehN = (v) => Number(v.toFixed(1));

// The house and the tree of the other ha-* panels.
const EH_PV_ROOF = [756, 948].map((x) => `<path d="M${x} 197h62l60 103h-62ZM${x + 64} 197h62l60 103h-62Z" fill="url(#ehs-pv)" stroke="#cfe0ff" stroke-width="5"/><path d="M${x + 30} 249h127" stroke="#cfe0ff" stroke-width="4"/>`).join('');
const ehHouseWindow = (x, w, pane) => `<rect x="${x}" y="412" width="${w}" height="138" rx="4" fill="#a5680f"/>${[x + 12, x + w - 12 - pane].map((px) => `<rect x="${px}" y="423" width="${pane}" height="118" fill="url(#ehs-glass)"/><path d="M${px + 13} 536l${pane - 20} -96" stroke="#fff" stroke-width="9" opacity=".4"/>`).join('')}<path d="M${x + 12} 482h${w - 24}" stroke="#a5680f" stroke-width="5"/>`;
export const ehHouse = (solar) => `<g transform="translate(-414 -690)"><path d="M445 350L638 190L820 350V690H445Z" fill="url(#ehs-gable)"/><path d="M820 345H1285V690H820Z" fill="url(#ehs-wall)"/><path d="M820 345H1285V372H820Z" fill="#0c1f38" opacity=".25"/><path d="M638 160H1085L1312 345V356H832Z" fill="url(#ehs-roof)"/><path d="M830 342H1312V357H830Z" fill="#dd3a10"/><path d="M414 345L638 163L834 340V357H820L638 197L446 357H414Z" fill="url(#ehs-roof)"/><path d="M416 344L638 164L832 341" stroke="#ff9a4a" stroke-width="6" fill="none"/><path d="M676 82H772V190H730L676 160Z" fill="url(#ehs-chimney)"/><rect x="661" y="45" width="126" height="38" rx="7" fill="#a6a6a6"/><path d="M728 45V188" stroke="#fff" stroke-width="3" opacity=".4"/>${solar ? EH_PV_ROOF : ''}<circle cx="638" cy="286" r="25" fill="#17304f" stroke="#5a7796" stroke-width="4"/>${ehHouseWindow(531, 210, 85)}${ehHouseWindow(1057, 178, 69)}<path d="M880 414H1010V668H880Z" fill="#1b3350"/><rect x="882" y="420" width="112" height="250" fill="url(#ehs-door)"/><rect x="917" y="465" width="42" height="44" fill="#ffe680"/><circle cx="894" cy="556" r="8" fill="#e6c25a"/><rect x="855" y="669" width="177" height="21" rx="3" fill="#8593a3"/></g>`;
export const EH_TREE = '<g transform="translate(-264 -690)"><ellipse cx="253" cy="280" rx="205" ry="182" fill="url(#ehs-tree)" stroke="#c0e05a" stroke-width="6"/><path d="M264 262V690M264 365L196 314M268 395L334 350" stroke="#6e4027" stroke-linecap="round" stroke-width="18"/><path d="M250 420L247 690H282L279 420Z" fill="#6e4027"/></g>';

// Clouds: three shapes, with volume and a flat base; grey when the sky is overcast.
const EH_CLOUD = [
  ['M8 30C1 30 -1 22 6 20C5 13 14 10 18 14C20 5 33 3 37 11C43 6 53 9 53 17C61 16 65 23 61 27C60 29 57 30 54 30Z', 'M14 30C10 25 17 20 23 23C26 15 38 15 41 22C47 19 54 22 54 27C58 27 58 30 54 30Z'],
  ['M7 26C0 26 0 19 7 18C9 11 18 11 21 15C26 8 38 9 40 16C46 13 52 16 52 20C59 20 60 26 54 26Z', 'M12 26C10 22 16 19 21 21C25 16 35 17 38 21C44 19 48 22 48 26Z'],
  ['M10 34C1 34 -1 25 7 23C5 15 15 11 20 16C20 6 32 0 40 7C46 1 58 4 59 13C67 10 75 15 74 22C83 22 85 32 76 34Z', 'M17 34C12 28 20 23 27 26C30 17 43 17 47 24C54 20 63 23 64 29C70 28 73 34 68 34Z'],
];
const EH_CLOUDS = {
  grey: [[296, 3, 0.95, 2, 0.95], [372, 13, 0.7, 1, 0.8], [425, -4, 1.15, 2, 1], [556, 1, 0.85, 0, 0.95], [604, 14, 0.62, 1, 0.8], [690, 2, 0.8, 0, 0.9]],
  solar: [[168, 9, 0.62, 0, 0.95], [352, 17, 0.5, 1, 0.9], [398, 3, 0.42, 1, 0.75], [598, 1, 0.62, 0, 0.95], [700, 12, 0.5, 1, 0.85]],
  home: [[170, 5, 0.7, 2, 0.95], [262, 3, 0.42, 1, 0.75], [410, 2, 0.62, 0, 0.95], [588, 3, 0.6, 2, 0.95], [702, 10, 0.5, 1, 0.85]],
};
export const ehClouds = (kind) => EH_CLOUDS[kind].map(([x, y, k, n, o]) => {
  const [body, inner] = EH_CLOUD[n];
  const grey = kind === 'grey';
  return `<g opacity="${o}">${ehAt(`<path d="${body}" fill="url(#ehs-${grey ? 'grey' : 'cloud'})"/><path d="${inner}" fill="${grey ? '#aebac5' : '#b9d3ea'}" opacity=".39"/>`, x, y, k)}</g>`;
}).join('');

export const ehPylon = (x, y, k, hot) => ehAt(`${hot ? '<circle cx="-15" cy="-50" r="6" fill="#ff8a1f" opacity=".3"/><circle cx="15" cy="-50" r="6" fill="#ff8a1f" opacity=".3"/>' : ''}<g fill="none" stroke="#6b7684" stroke-width="1.7" stroke-linejoin="round"><path d="M-10 0L-3 -40V-66L0 -72L3 -66V-40L10 0M-8 -12L6 -24L-5 -34L3 -44L-3 -54L3 -62M8 -12L-6 -24L5 -34L-3 -44L3 -54L-3 -62M-8 -12H8M-6 -24H6M-18 -54H18L3 -60M-18 -54L-3 -60M-13 -40H13L3 -45M-13 -40L-3 -45"/></g><path d="M-15 -54v4M15 -54v4M-11 -40v4M11 -40v4" stroke="${hot ? '#ff8a1f' : '#7d8896'}" stroke-width="2.4"/><path d="M-13 0h6M7 0h6" stroke="#8a929d" stroke-width="3"/>`, x, y, k);
export const ehTurbine = (x, y, k, angle, still) => ehAt(`<path d="M-2 0L-1 -58H1L2 0Z" fill="#e3e9ef" stroke="#b7c2cd" stroke-width=".5"/><g transform="translate(0 -58)"><g fill="#fff" stroke="#b7c2cd" stroke-width=".5">${[0, 120, 240].map((a) => `<path d="M-1.4 0Q-3 -12 0 -34Q3 -12 1.4 0Z" transform="rotate(${angle + a})"/>`).join('')}${still ? '' : `<animateTransform attributeName="transform" type="rotate" from="0" to="360" dur="${8 + (angle % 5)}s" repeatCount="indefinite"/>`}</g><circle r="2.4" fill="#cdd6de"/></g>`, x, y, k);
const ehLevel = (soc) => (soc > 25 ? '#22b07d' : '#e2574c');
const EH_BOLT = '<path d="M10.5 -27L6.5 -18H10L8.5 -11L14 -21H10.3L12 -27Z" fill="#fff"/>';
export const ehBattery = (x, soc, charging) => `<g transform="translate(${x} 82)"><rect y="-38" width="20" height="38" rx="3.5" fill="#f3f6f9" stroke="#a9b5c1"/><rect x="4" y="-33" width="12" height="28" rx="2" fill="#2b3947"/>${ehBatteryLevel(soc, charging)}<path d="M2 0h16" stroke="#7c8792" stroke-width="2"/></g>`;
export const ehBatteryLevel = (soc, charging) => {
  const h = (26 * soc) / 100;
  return `<rect x="5" y="${ehN(-6 - h)}" width="10" height="${ehN(h)}" rx="1.2" fill="${ehLevel(soc)}"/>${charging ? EH_BOLT : ''}`;
};
export const ehLinky = (x, led) => `<g transform="translate(${x} 82)"><rect y="-37" width="23" height="37" rx="3" fill="#cfe05a" stroke="#9fb02f"/><rect x="3.5" y="-32" width="16" height="9" rx="1.5" fill="#26331f"/><path d="M6 -27.5h11" stroke="#b9f08a" stroke-width="2.2" stroke-dasharray="2.2 1"/><rect x="3.5" y="-20" width="16" height="6" rx="1" fill="#f7fbe4"/><path d="M5 -17h8" stroke="#8b9a2b"/><circle cx="16.5" cy="-17" r="1.7" fill="${led}"/><circle cx="7.5" cy="-8" r="2.6" fill="#eef4c8"/><circle cx="15.5" cy="-8" r="2.6" fill="#eef4c8"/></g>`;
export const ehLamp = (x, on) => `<g transform="translate(${x} 82)">${on ? '<path d="M11 -45L-3 0H27L15 -45Z" fill="#ffe28a" opacity=".28"/>' : ''}<path d="M0 0V-44Q0 -50 7 -50H10" stroke="#5b6673" stroke-width="2" fill="none"/><path d="M8 -51H18L16 -46H9Z" fill="${on ? '#ffe28a' : '#d4dbe2'}" stroke="#5b6673" stroke-width=".8"/></g>`;
export const ehBush = (x, k) => ehAt('<circle cy="-5" r="6" fill="#6fae3c"/><circle cx="8" cy="-7" r="8" fill="#83c04a"/><circle cx="17" cy="-4" r="6" fill="#62a033"/>', x, 83, k);

// The village of the home without solar: a Breton longère, a two-storey house and a gabled house. `win`: window colour.
const ehPane = (win, x, y, w, h, shutter) => `${shutter ? `<path d="M${x - 4} ${y - 0.5}h3.6v${h + 1}h-3.6zM${x + w + 0.4} ${y - 0.5}h3.6v${h + 1}h-3.6z" fill="${shutter}"/>` : ''}<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${win}" stroke="#fff" stroke-width="1.5"/><path d="M${x + w / 2} ${y}v${h}M${x} ${y + h / 2}h${w}" stroke="#fff" stroke-width=".9"/>`;
const ehSlates = (x0, x1, y0, y1, k, c) => [1, 2, 3].map((i) => `<path d="M${ehN(x0 - (k * i) / 4)} ${ehN(y0 + ((y1 - y0) * i) / 4)}H${ehN(x1 + (k * i) / 4)}" stroke="${c}" stroke-width=".9" opacity=".55"/>`).join('');
export const ehLongere = (win) => {
  const corner = [0, 1, 2, 3, 4, 5].map((i) => {
    const w = i % 2 ? 5 : 7;
    const y = -35 + i * 6;
    return `<path d="M10 ${y}h${w}v5h-${w}zM${102 - w} ${y}h${w}v5h-${w}z" fill="#b9b2a6"/>`;
  }).join('');
  const dormers = [28, 70].map((x) => `<path d="M${x - 2} -39V-52L${x + 7} -60L${x + 16} -52V-39Z" fill="#f8f4ea"/><path d="M${x - 5} -50L${x + 7} -62L${x + 19} -50" stroke="#3f4d5e" stroke-width="3" fill="none"/>${ehPane(win, x + 2.5, -51, 9, 10)}`).join('');
  const chimneys = [14, 88].map((x) => `<rect x="${x}" y="-76" width="10" height="20" fill="#b9b2a6"/><rect x="${x - 1.5}" y="-79" width="13" height="4" fill="#968e82"/>`).join('');
  return `${chimneys}<rect x="10" y="-36" width="92" height="36" fill="#f5f1e6"/><path d="M10 -36h92v4h-92z" fill="#2a3644" opacity=".18"/><path d="M4 -35L16 -64H96L108 -35Z" fill="#52647a"/>${ehSlates(16, 96, -64, -35, 12, '#2f3d4d')}${corner}${dormers}${ehPane(win, 22, -25, 13, 14, '#3b7ea8')}${ehPane(win, 77, -25, 13, 14, '#3b7ea8')}<path d="M49 0V-23Q56 -29 63 -23V0Z" fill="#3b7ea8" stroke="#b9b2a6" stroke-width="2"/><rect x="53" y="-21" width="6" height="7" fill="${win}"/>`;
};
const ehGabled = (win) => `<rect x="70" y="-70" width="9" height="24" fill="#a5644c"/><rect x="68.5" y="-73" width="12" height="4" fill="#7f4a37"/><path d="M50 -32H100V0H50Z" fill="#ead9b4"/><path d="M46 -31L52 -56H94L106 -31Z" fill="#b9573a"/>${ehSlates(52, 94, -56, -31, 9, '#853a24')}<path d="M8 0V-34L32 -58L56 -34V0Z" fill="#f4e6c6"/><path d="M2 -29L32 -61L62 -29" stroke="#a04a30" stroke-width="5" fill="none" stroke-linejoin="round"/><path d="M8 -4h48v4h-48z" fill="#b8a27c"/>${ehPane(win, 25, -43, 14, 12, '#7a8f4f')}${ehPane(win, 15, -24, 13, 13, '#7a8f4f')}<rect x="37" y="-23" width="12" height="23" fill="#6d7f46"/><rect x="40" y="-20" width="6" height="7" fill="${win}"/>${ehPane(win, 70, -23, 17, 13, '#7a8f4f')}`;
const ehTown = (win) => `<rect x="22" y="-88" width="9" height="16" fill="#a5644c"/><rect x="20.5" y="-91" width="12" height="4" fill="#7f4a37"/><rect x="16" y="-56" width="60" height="56" fill="#e3d6bd"/><path d="M12 -55L20 -78H72L80 -55Z" fill="#66758a"/>${ehSlates(20, 72, -78, -55, 8, '#414f61')}<path d="M12 -56h68v3h-68zM16 -29h60v2h-60z" fill="#c4b492"/>${[28, 52].map((x) => `<path d="M${x - 2} -56V-68Q${x + 5} -74 ${x + 12} -68V-56Z" fill="#dfe5ec"/>${ehPane(win, x + 1, -67, 8, 9)}`).join('')}${[[24, -49], [56, -49], [24, -22]].map(([x, y]) => ehPane(win, x, y, 11, 14, '#8f4b3c')).join('')}<rect x="55" y="-24" width="13" height="24" fill="#7a3f33"/><rect x="58" y="-21" width="7" height="7" fill="${win}"/><path d="M52 0h19v-2.5h-19z" fill="#a99d86"/>`;
export const ehHedge = (x) => `<g transform="translate(${x} 81) scale(.7)">${[0, 1, 2, 3].map((i) => `<circle cx="${i * 5}" cy="-4" r="4.6" fill="${i % 2 ? '#5f9c39' : '#71b044'}"/>`).join('')}<rect y="-4" x="-3" width="22" height="4" fill="#5f9c39"/></g>`;
const EH_FENCE = `<g fill="#fff" stroke="#c9d1d8" stroke-width=".3">${[0, 1, 2, 3, 4, 5, 6, 7].map((i) => `<path d="M${ehN(327 + i * 3.2)} 81.5v-6l1 -1.2l1 1.2v6z"/>`).join('')}<path d="M327 77h25.6v1h-25.6z"/></g>`;
export const ehVillage = (win) => [[194, 80, 0.05], [261, 79, 0.062], [311, 79, 0.07], [374, 80, 0.05]].map((t) => ehAt(EH_TREE, ...t)).join('') + ehAt(ehLongere(win), 206, 80, 0.52) + ehAt(ehTown(win), 270, 80, 0.5) + ehAt(ehGabled(win), 324, 80, 0.5) + [207, 262, 309].map(ehHedge).join('') + EH_FENCE;

// ── One element per tab ──
// A ground array of 4 × 2 modules; `over`: what lies on it.
const ehArray = (x, over = '') => {
  let modules = '';
  for (const r of [0, 1]) {
    for (const c of [0, 1, 2, 3]) {
      const mx = c * 13.5 - r * 5;
      const my = -40 + r * 13;
      modules += `<path d="M${mx + 9} ${my}h12.3l-4.8 12h-12.3z" fill="url(#ehs-pv)" stroke="#d5e4ff" stroke-width=".9"/><path d="M${mx + 15} ${my}l-4.8 12M${ehN(mx + 6.6)} ${my + 6}h12.3" stroke="#d5e4ff" stroke-width=".45" opacity=".8"/>`;
    }
  }
  return ehAt(`<path d="M8 -14V0M44 -14V0M20 -26V0M54 -26V0" stroke="#7b8794" stroke-width="2.2"/><path d="M8 -4L20 -20M44 -4L54 -20" stroke="#97a3af" stroke-width="1.2"/><path d="M4 0h8M40 0h8M16 0h8M50 0h8" stroke="#6d7884" stroke-width="2.4"/>${modules}<path d="M-1.5 -14.2H51" stroke="#8d99a6" stroke-width="1.6"/>${over}`, x, 0);
};
const ehGleam = (x, y, k, still) => ehAt(`<path d="M0 -6L1.3 -1.3L6 0L1.3 1.3L0 6L-1.3 1.3L-6 0L-1.3 -1.3Z" fill="#fff">${still ? '' : `<animate attributeName="opacity" values="1;.1;1" dur="${2.4 + k}s" repeatCount="indefinite"/>`}</path>`, x, y, k);
const ehFieldElement = (m) => `${ehArray(2)}${ehArray(63)}${ehArray(123)}<g transform="translate(180 0)"><path d="M3 0V-14M13 0V-14" stroke="#7b8794" stroke-width="2"/><rect x="-1" y="-34" width="18" height="21" rx="2.5" fill="#f3f6f9" stroke="#a9b5c1"/><rect x="2.5" y="-30.5" width="11" height="6" rx="1" fill="#2b3947"/><path d="M4 -27.5h5" stroke="#7fe3b0" stroke-width="1.5"/><circle cx="4" cy="-19" r="1.5" fill="${m.producing ? '#22b07d' : '#9aa6b2'}"/><path d="M8 -17v-4M11 -17v-4" stroke="#a9b5c1"/></g><path d="M52 -2H64M116 -2H126M174 -2H183" stroke="#4d5965" stroke-width="1.6"/>${m.producing ? ehGleam(26, -36, 0.8, m.still) + ehGleam(90, -30, 0.6, m.still) + ehGleam(158, -37, 0.75, m.still) : ''}`;

// As many cabinets as batteries (four at most), each at its own level; an unknown level stays empty.
const ehBatteriesElement = (m) => {
  const levels = m.levels.slice(0, 4);
  const step = 46;
  const left = 96 - (levels.length * step - 14) / 2;
  const cabinet = (soc, i) => {
    const x = left + i * step;
    const lit = Math.round(((soc ?? 0) / 100) * 5);
    const cells = [0, 1, 2, 3, 4].map((j) => `<rect x="${ehN(x + 7.7)}" y="${ehN(-14.4 - j * 7.4)}" width="16.6" height="5.8" rx="1" fill="${j < lit || (j === 0 && soc > 0) ? ehLevel(soc) : '#40505f'}"/>`).join('');
    return `<rect x="${x}" y="-52" width="32" height="50" rx="4" fill="#f5f8fa" stroke="#a9b5c1"/><path d="M${x + 27} -49v43" stroke="#dfe6ec" stroke-width="3"/><rect x="${ehN(x + 5.4)}" y="-46" width="21.1" height="39" rx="2.5" fill="#2b3947"/>${cells}<path d="M${x + 3} -1h26" stroke="#7c8792" stroke-width="2.6"/>`;
  };
  const links = levels.slice(1).map((_l, i) => `<path d="M${left + i * step + 32} -30h14" stroke="#e08a1e" stroke-width="2"/>`).join('');
  return `<path d="M${left - 4} -3h${levels.length * step - 6}" stroke="#c3ccd4" stroke-width="4"/>${links}${levels.map(cabinet).join('')}`;
};

// A shaded panel, a dirty one, a healthy one: each trouble drawn only when it was detected.
const ehLossesElement = (m) => {
  const warn = (x, y) => ehAt('<path d="M0 -8L8.5 6.5H-8.5Z" fill="#e08a1e" stroke="#fff" stroke-width="1.4" stroke-linejoin="round"/><path d="M0 -3v4.5M0 3.8v.4" stroke="#fff" stroke-width="1.7" stroke-linecap="round"/>', x, y);
  const spots = [[14, -34, 6, 3], [28, -22, 8, 3.5], [43, -36, 6, 2.6], [38, -26, 4, 2.4], [12, -19, 7, 3], [54, -37, 4, 2]].map(([x, y, a, b]) => `<ellipse cx="${x}" cy="${y}" rx="${a}" ry="${b}" fill="#8a6a42" opacity=".62"/>`).join('');
  const dirt = `${spots}<path d="M2 -15Q26 -22 46 -15L44 -14H2Z" fill="#8a6a42" opacity=".6"/><path d="M50 -44q3 -4 6 0q-1 3 -3 3t-3 -3M21 -43q2.5 -3.5 5 0q-1 2.5 -2.5 2.5t-2.5 -2.5" fill="#b9853f"/>`;
  const shade = '<path d="M22 -41H63L52 -14H8Q6 -30 22 -41Z" fill="#0d1c33" opacity=".58"/>';
  return `${ehArray(20, m.shading ? shade : '')}${ehArray(82, m.soiling ? dirt : '')}${ehArray(142)}${ehAt(EH_TREE, 4, 0, 0.092)}${m.shading ? warn(56, -50) : ''}${m.soiling ? warn(114, -53) : ''}`;
};

// Piggy bank, coins and a bill going down.
const EH_MONEY = (() => {
  const coins = (x, n) => Array.from({ length: n }, (_v, j) => `<path d="M${x} ${ehN(-3 - j * 4.3)}v3.2q9 4 18 0v-3.2z" fill="#e0a020"/><ellipse cx="${x + 9}" cy="${ehN(-3.3 - j * 4.3)}" rx="9" ry="2.6" fill="#ffd350" stroke="#c98a12" stroke-width=".7"/>`).join('');
  const pig = '<g transform="translate(44 0)"><path d="M10 0V-12H18V0ZM39 0V-12H47V0Z" fill="#e58aa0"/><path d="M59 -27Q66 -30 64 -36Q61 -40 59 -36" stroke="#e58aa0" stroke-width="2.2" fill="none"/><ellipse cx="30" cy="-25" rx="30" ry="19.5" fill="url(#ehs-pig)"/><path d="M8 -38L6 -50L19 -43Z" fill="#e58aa0"/><rect x="-5" y="-30" width="11" height="14" rx="5" fill="#f0a0b3"/><circle cx="-1.5" cy="-24.5" r="1.3" fill="#a84f68"/><circle cx="-1.5" cy="-20.5" r="1.3" fill="#a84f68"/><circle cx="12" cy="-31" r="2.2" fill="#3a2630"/><circle cx="12.7" cy="-31.7" r=".7" fill="#fff"/><path d="M4 -13Q9 -10 14 -13" stroke="#a84f68" stroke-width="1.3" fill="none"/><path d="M24 -43.5Q31 -46 39 -43.5" stroke="#a84f68" stroke-width="2.6" stroke-linecap="round" fill="none"/><path d="M22 -39Q36 -43 47 -34" stroke="#fff" stroke-width="2.4" opacity=".5" fill="none" stroke-linecap="round"/></g>';
  const coin = ehAt('<circle r="9" fill="#ffd350" stroke="#c98a12" stroke-width="1.4"/><circle r="6.5" fill="none" stroke="#e9b02c"/><path d="M3.4 -3.3A4.3 4.3 0 1 0 3.4 3.3M-5 -1.2H1M-5 1.2H1" stroke="#a96f08" stroke-width="1.4" fill="none"/>', 76, -56, 0.85);
  const bars = [[44, '#7fb7e8'], [35, '#6aa9e0'], [28, '#4f98d8'], [20, '#2f8ae0']].map(([h, c], j) => `<rect x="${150 + j * 11}" y="${-h}" width="8" height="${h}" rx="1.5" fill="${c}"/>`).join('');
  return `${coins(0, 5)}${coins(20, 9)}${coins(108, 7)}${coins(127, 3)}${pig}${coin}${bars}`;
})();

// Drawn side by side and centred in the 192 px of the element: [markup, width] of those there are.
export const ehRow = (parts, gap) => {
  const width = parts.reduce((a, [, w]) => a + w + gap, -gap);
  let x = 96 - width / 2;
  return parts.map(([svg, w]) => {
    const out = ehAt(svg, ehN(x), 0);
    x += w + gap;
    return out;
  }).join('');
};

// The large consumers there are: heat pump (or air conditioning), water heater, charger and car.
export const EH_APPLIANCES = {
  heat_pump: ['<path d="M6 0V-4M48 0V-4" stroke="#6d7884" stroke-width="5"/><rect y="-42" width="55" height="39" rx="3" fill="#eef2f5" stroke="#a9b5c1"/><circle cx="21" cy="-22.5" r="16" fill="#3c4956"/><g fill="#93a2b1">' + [0, 72, 144, 216, 288].map((a) => `<path d="M0 0Q3 -9 0 -14Q-8 -11 0 0Z" transform="translate(21 -22.5) rotate(${a})"/>`).join('') + '</g><g fill="none" stroke="#dfe6ec" stroke-width=".8"><circle cx="21" cy="-22.5" r="5"/><circle cx="21" cy="-22.5" r="10"/><path d="M5 -22.5H37M21 -38.5V-6.5"/></g><circle cx="21" cy="-22.5" r="2.6" fill="#dfe6ec"/><path d="M42 -36h9M42 -32h9M42 -28h9M42 -24h9" stroke="#b9c4ce" stroke-width="1.5"/><circle cx="46.5" cy="-10" r="1.8" fill="#22b07d"/>', 55],
  water_heater: ['<path d="M5 0V-6M23 0V-6" stroke="#6d7884" stroke-width="3"/><rect y="-56" width="28" height="51" rx="9" fill="url(#ehs-tank)" stroke="#a9b5c1"/><path d="M0 -44H28M0 -16H28" stroke="#cbd4dc"/><rect x="8.5" y="-38" width="11" height="7" rx="1.2" fill="#2b3947"/><path d="M10.5 -34.5h5" stroke="#ff9a57" stroke-width="1.6"/><circle cx="14" cy="-23" r="3.6" fill="#fff" stroke="#a9b5c1"/><path d="M14 -23l1.8 -1.9" stroke="#d2452f"/><path d="M8 -56V-62M20 -56V-62" stroke="#c9783a" stroke-width="2.4"/>', 28],
  ev_charger: ['<rect y="-36" width="14" height="36" rx="3.5" fill="#3a4654"/><rect x="2.5" y="-32" width="9" height="8" rx="1.2" fill="#7fe3b0"/><path d="M7.5 -31l-2.5 3.6h2.2l-.8 2.4l2.7 -3.5h-2.2z" fill="#1f3b30"/><path d="M14 -18Q24 -17 22 -8Q22 -1 32 -12" stroke="#1f2833" stroke-width="2" fill="none"/><g transform="translate(28 0)"><path d="M0 -7V-15Q1 -19 7 -20L15 -29Q17 -31 21 -31H36Q40 -31 43 -28L51 -20Q61 -19 63 -14V-7Z" fill="#e9eef3" stroke="#aab6c2"/><path d="M15 -20L21 -27.5H28V-20ZM31 -27.5H37Q39 -27.5 41 -25.5L46 -20H31Z" fill="#5f7f9c"/><g fill="#1c1f24"><circle cx="14" cy="-6" r="6"/><circle cx="49" cy="-6" r="6"/></g><g fill="#c3ccd5"><circle cx="14" cy="-6" r="2.6"/><circle cx="49" cy="-6" r="2.6"/></g><path d="M60 -15h3" stroke="#ff6a5c" stroke-width="2"/></g>', 91],
};
const ehConsumersElement = (m) => ehRow(Object.keys(EH_APPLIANCES).filter((k) => m.kinds.includes(k)).map((k) => EH_APPLIANCES[k]), 11);

// The meters there are, on a stone wall.
const EH_METER_ART = {
  electricity: ['<rect y="-56" width="40" height="50" rx="3.5" fill="#f2f4f6" stroke="#9aa6b2"/><rect x="5" y="-51" width="30" height="24" rx="2" fill="#dce9f2" stroke="#9aa6b2"/><rect x="8" y="-48.5" width="24" height="7" rx="1" fill="#26331f"/><path d="M10 -45h20" stroke="#b9f08a" stroke-width="3" stroke-dasharray="2.8 1"/><ellipse cx="20" cy="-34" rx="11" ry="2.8" fill="#c3ccd5" stroke="#7d8896" stroke-width=".7"/><path d="M27 -35.3v2.6" stroke="#d2342f" stroke-width="2"/><path d="M22 -23L15 -14H20L18 -8L26 -17.5H21Z" fill="#f2a516"/>', 40],
  water: ['<path d="M-4 -14H56" stroke="#4b86b8" stroke-width="8"/><path d="M4 -20v12M48 -20v12" stroke="#2f6797" stroke-width="4.5"/><circle cx="26" cy="-31" r="21" fill="#2f7fc1" stroke="#1f5f98" stroke-width="1.5"/><circle cx="26" cy="-31" r="16" fill="#fff"/><rect x="15.5" y="-39" width="21" height="6.5" rx="1" fill="#20303f"/><path d="M17.5 -35.7h13" stroke="#fff" stroke-width="2.8" stroke-dasharray="2.5 .9"/><path d="M32.5 -35.7h2.5" stroke="#ff6b61" stroke-width="2.8"/><path d="M26 -30.5Q31 -24.5 26 -20Q21 -24.5 26 -30.5Z" fill="#3b9be6"/>', 52],
  gas: ['<path d="M8 -44V-60M36 -44V-60M8 -58H-2M36 -58H48" stroke="#e8b92e" stroke-width="5" fill="none"/><rect y="-47" width="44" height="40" rx="6" fill="#e9edf0" stroke="#9aa6b2"/><path d="M2 -27H42" stroke="#c6cfd7" stroke-width="1.5"/><rect x="8" y="-41" width="28" height="8" rx="1" fill="#20303f"/><path d="M10.5 -37h17" stroke="#fff" stroke-width="3.2" stroke-dasharray="2.8 1"/><path d="M29.5 -37h4" stroke="#ff6b61" stroke-width="3.2" stroke-dasharray="1.8 .6"/><path d="M22 -24Q29 -17.5 26 -12Q22 -8.5 18 -12Q15.5 -16 19 -19Q20 -17 21 -17.5Q22.5 -20 22 -24Z" fill="#f08a24"/>', 44],
};
const EH_WALL = (() => {
  let stones = '<rect y="-26" width="192" height="26" fill="#cfc3ad"/>';
  for (const [r, [y, shift]] of [[-25, 0], [-17, -9], [-9, -3]].entries()) {
    for (let j = 0; j < 11; j++) {
      const x = shift + j * 19;
      if (x < 184) stones += `<rect x="${Math.max(0, x)}" y="${y}" width="${x < 0 || x >= 176 ? 9 : 17}" height="7" rx="1.5" fill="${['#dcd1bc', '#c4b79f', '#d3c7b0'][(j + r) % 3]}"/>`;
    }
  }
  return `${stones}<rect x="-3" y="-30" width="198" height="5" rx="1" fill="#b3a68d"/>`;
})();
const ehMetersElement = (m) => EH_WALL + ehRow(Object.keys(EH_METER_ART).filter((k) => m.meters.includes(k)).map((k) => EH_METER_ART[k]), 18);

/** The element of a tab, or '' when there is nothing to show (the base scene then). */
export const ehTabElement = (m) => {
  if (m.tab === 'production') return ehFieldElement(m);
  if (m.tab === 'batteries') return m.levels.length ? ehBatteriesElement(m) : '';
  if (m.tab === 'losses') return ehLossesElement(m);
  if (m.tab === 'finances' || m.tab === 'budget') return EH_MONEY;
  if (m.tab === 'consumption') return ehConsumersElement(m);
  if (m.tab === 'meters') return m.meters.length ? ehMetersElement(m) : '';
  return '';
};
