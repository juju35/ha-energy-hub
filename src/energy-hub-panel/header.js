// ── Header ──
// The illustrated header and the tabs: what the pill says, what the scene shows, and the bar it folds into.
import { EH_HOME_TABS, EH_TABS } from "./core.js";
import { EH_RED, EH_SCARCE, ehEsc, ehIcon } from "./colours-helpers.js";
import { ehSceneDrawing, ehSceneSky } from "./scene.js";
import { ehHouseholdScene } from "./scene-tabs.js";
import { ehDayShown } from "./home-view.js";

// The colour of a state: on the white face of a light theme, on the navy face of a dark one.
const EH_STATE = {
  green: ['#1f8a4c', '#5fd694'], amber: ['#a8640a', '#ffc05c'], red: ['#c62f2f', '#ff8b85'],
  orange: ['#b85400', '#ffac5e'], teal: ['#0f7f5c', '#5fd6b0'], grey: ['#55616f', '#c3cee0'],
};
const EH_LED = { off: '#1fa862', peak: '#f2a516', red: '#e03b3b', none: '#8b9a2b' };

/** The modules (tabs that can be turned off) by group: the household ones only for a home without solar panels. */
const EH_MODULE_GROUPS = [
  { key: 'solar', icon: 'solar-power-variant', modules: ['production', 'batteries', 'losses', 'finances'] },
  { key: 'home', icon: 'home-lightning-bolt-outline', modules: ['meters', 'consumption', 'budget', 'heating', 'planner', 'usages'] },
];
const ehModuleGroups = (d) => {
  // Nothing measures the heating: no tab to offer.
  const has = (key) => key !== 'heating' || d.heating;
  if (!d.home) return EH_MODULE_GROUPS.map((g) => ({ ...g, modules: g.modules.filter(has) }));
  const modules = EH_HOME_TABS.slice(1, -1).map(([key]) => key).filter((key) => has(key) && (key !== 'batteries' || d.batteries.items.length));
  return [{ ...EH_MODULE_GROUPS[1], modules }];
};

/** The modules turned on, in the order of their tabs: the household's choice, else what was detected. */
const ehModulesOn = (d) => {
  const groups = ehModuleGroups(d);
  if (Array.isArray(d.panel_modules)) {
    const chosen = d.panel_modules.filter((key) => groups.some((g) => g.modules.includes(key)));
    // Nothing of a choice made for the other view (panels added or removed since) applies here: what was detected.
    if (chosen.length || !d.panel_modules.length) return chosen;
  }
  const found = d.home ? groups[0].modules : [...EH_MODULE_GROUPS[0].modules, ...(d.utility_meters ? ['meters'] : []), ...(d.heating ? ['heating'] : []), 'planner', 'usages'];
  // The Planner needs a price for the hours ahead.
  return found.filter((key) => key !== 'planner' || d.planner?.slots.length);
};

/** What Settings > Modules shows: the groups and their modules in the order of the tabs, those turned off last. */
export const ehModuleLayout = (d) => {
  const on = ehModulesOn(d);
  const rank = (key) => (on.includes(key) ? on.indexOf(key) : on.length);
  return ehModuleGroups(d)
    .map((g) => ({ ...g, modules: [...g.modules].sort((a, b) => rank(a) - rank(b)).map((key) => ({ key, on: on.includes(key) })) }))
    .sort((a, b) => rank(a.modules[0].key) - rank(b.modules[0].key));
};
/** The choice a layout stands for: the modules turned on, group by group. */
export const ehModuleChoice = (layout) => layout.flatMap((g) => g.modules.filter((m) => m.on).map((m) => m.key));

const EH_TAB_ICONS = Object.fromEntries([...EH_HOME_TABS, ...EH_TABS]);
/** The journal of the uses is for administrators: the others have no tab for it, and the server refuses them. */
export const ehTabs = (d, admin = false) => ['overview', ...ehModuleChoice(ehModuleLayout(d)), 'settings'].filter((key) => admin || key !== 'usages').map((key) => [key, EH_TAB_ICONS[key]]);

export const ehAlertsTab = (d) => ehTabs(d).some(([key]) => key === 'losses') ? 'losses' : 'settings';

/** The hour of a level of EcoWatt that ends the tense stretch going on now, or null. */
const ehTenseEnd = (p, home) => {
  const e = home.ecowatt;
  if (!e || (e.now || 0) < 2) return null;
  let h = Math.floor(p._minute(Date.parse(p._data.generated)/1000)/60);
  while (h < 24 && (e.hours[h] || 0) >= 2) h += 1;
  return h;
};

const ehHomeState = (p, d) => {
  const H = d.home;
  const t = H.tariff;
  const live = d.live.grid_kw ?? d.live.load_kw;
  const soc = d.batteries.fleet?.soc;
  const [label, shown] = ehDayShown(p, H);
  const cost = t.known ? p._eur(shown.eur) : p._kwh(shown.kwh);
  const today = shown === H.today ? p._t('hv.cost_today', { v: cost }) : `${label} · ${cost}`;
  // A meter known by its statistics gives no power: what its last day cost stands in.
  const unread = live == null && !!H.published;
  const kw = unread ? cost : p._kw(live);
  const colour = t.color ? p._t(`hv.day.${t.color}`) : '';
  const forecast = H.month?.projected != null ? p._t('hv.month_forecast', { v: p._eur(H.month.projected, 0) }) : '';
  const period = t.off == null ? '' : p._t(t.off ? 'hv.offpeak' : 'hv.peak');
  const short = t.off == null ? kw : p._t(t.off ? 'hv.offpeak_short' : 'hv.peak_short');
  const base = {
    colour: t.off == null ? 'grey' : t.off ? 'green' : 'amber',
    led: t.off == null ? EH_LED.none : t.off ? EH_LED.off : EH_LED.peak,
    pill: period && unread ? period : period ? `${period} · ${kw}` : kw,
    short,
    sub: [today, colour, soc != null ? p._t('battery_pill', { v: p._pct(soc / 100) }) : '', forecast || (H.standby ? p._t('hv.standby_sub', { v: p._w(H.standby.w) }) : '')],
    brief: shown === H.today ? [cost, colour] : [today],
  };
  const end = ehTenseEnd(p, H);
  if (end != null) return { ...base, hot: true, colour: 'orange', pill: p._t('hv.tense_until', { v: p._hm(end * 60) }), short: p._t('hv.tense_short') };
  if (EH_SCARCE.includes(t.color) && t.off === false) {
    const until = t.next ? p._t('hv.price_until', { p: p._eur(t.price, 4), v: p._time(Date.parse(t.next.at) / 1000) }) : '';
    return { ...base, colour: 'red', led: EH_LED.red, pill: `${colour} · ${period}`, short: colour, sub: [today, until, forecast], brief: [today] };
  }
  if (soc != null && Math.abs(d.live.battery_kw || 0) > 0.05) {
    const doing = p._t(d.live.battery_kw > 0 ? 'charging' : 'discharging');
    return { ...base, pill: [period, `${p._t('battery')} · ${doing}`].filter(Boolean).join(' · '), short: p._pct(soc / 100) };
  }
  return base;
};

const ehSolarState = (p, d) => {
  const L = d.live;
  const soc = d.batteries.fleet?.soc;
  const producing = (L.pv_kw || 0) >= 0.02;
  const kwp = p._t('kwp', { v: p._num(d.kwp, 1) });
  if (producing) {
    const cloudy = L.expected_kw > 0.3 && L.pv_kw / L.expected_kw < 0.5;
    const own = p._t('hv.self_consumed', { v: p._pct(d.today.self_consumption) });
    const sub = soc != null ? p._t('subline_day', { sc: p._pct(d.today.self_consumption), soc: p._pct(soc / 100) }) : own;
    return { producing, cloudy, colour: cloudy ? 'amber' : 'green', pill: p._t('producing', { v: p._kw(L.pv_kw) }), short: p._kw(L.pv_kw), sub: [sub, kwp], brief: [own] };
  }
  const load = p._t('hv.home_load', { v: p._kw(L.load_kw) });
  if (soc == null) return { producing, colour: 'grey', pill: p._t('night'), short: p._t('night'), sub: [load, kwp], brief: [load] };
  const aut = d.batteries.autonomy_h != null ? `${p._num(d.batteries.autonomy_h, 0)} h` : '–';
  return { producing, colour: 'teal', pill: p._t('battery_pill', { v: p._pct(soc / 100) }), short: p._pct(soc / 100), sub: [p._t('subline_night', { load: p._kw(L.load_kw), aut }), kwp], brief: [p._t('hv.autonomy', { v: aut })] };
};

/** What the header says and shows now. */
export const ehHeaderState = (p) => {
  const d = p._data;
  const state = d.home ? ehHomeState(p, d) : ehSolarState(p, d);
  if (d.alerts.some((a) => a.severity === 'error')) Object.assign(state, { alert: true, colour: 'red', pill: p._t('alert_pill', { n: d.alerts.length }), short: String(d.alerts.length) });
  return state;
};

/** The scene's inputs, from the snapshot, the state and the tab shown. */
export const ehSceneModel = (p, state) => {
  const d = p._data;
  const L = d.live;
  const fleet = d.batteries.fleet;
  const now = new Date(d.generated);
  const grid = L.grid_kw || 0;
  const batt = L.battery_kw || 0;
  const meters = d.home?.meters || d.household?.meters || [];
  return {
    dark: p._dark,
    still: typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches,
    solar: !d.home,
    producing: !!state.producing,
    cloudy: !!state.cloudy,
    sun: Math.min(Math.max((now.getHours() * 60 + now.getMinutes() - 360) / 960, 0.08), 0.92),
    alert: !!state.alert && !d.home,
    soc: fleet ? (fleet.soc ?? 0) : null,
    charging: batt > 0.05,
    discharging: batt < -0.05,
    flow: grid < -0.05 ? -1 : grid > 0.05 || (d.home && L.load_kw > 0.05) ? 1 : 0,
    hot: !!state.hot,
    led: state.led,
    tab: p._tab,
    levels: d.batteries.items.map((b) => b.soc),
    kinds: (d.consumers || []).map((c) => (['climate', 'heating'].includes(c.kind) ? 'heat_pump' : c.kind)),
    meters: meters.map((x) => x.kind),
    costs: Object.fromEntries(meters.map((x) => [x.kind, x.month_eur ?? null])),
    shading: Array.isArray(d.trends.shading) && d.trends.shading.length > 0,
    soiling: (d.trends.soiling?.loss || 0) >= 0.03,
    ...ehHouseholdScene(d, now, { share: (v) => p._pct(v), time: (at) => ehEsc(p._time(Date.parse(at) / 1000)) }),
  };
};

/** The scene of the header and the colours that go with it, for its state now. */
export const ehHeaderScene = (p, state) => {
  const scene = ehSceneModel(p, state);
  const [top, bottom] = ehSceneSky(scene);
  return { style: `--state:${EH_STATE[state.colour][p._dark ? 1 : 0]};--sky:${top};--sky2:${bottom}`, drawing: ehSceneDrawing(scene) };
};

export const ehHeader = (p) => {
  const d = p._data;
  const state = ehHeaderState(p);
  const { style, drawing } = ehHeaderScene(p, state);
  const tabs = ehTabs(d, p._hass?.user?.is_admin);
  const alertsTab = ehAlertsTab(d);
  const mark = (key) => key === alertsTab && d.alerts.length;
  const pills = tabs.map(([key, icon]) => `<button class="tabpill ${p._tab === key ? 'on' : ''}" data-tab="${key}" title="${ehEsc(p._t(`tabs.${key}`))}" aria-label="${ehEsc(p._t(`tabs.${key}`))}">${ehIcon(icon, 20)}${mark(key) && p._tab !== key ? '<span class="dot"></span>' : ''}</button>`).join('');
  const join = (parts) => ehEsc(parts.filter(Boolean).join(' · '));
  return `
      <header class="banner ${p._collapsed ? 'collapsed' : ''}${p._dark ? ' dark' : ''}" style="${style}">
        ${drawing}
        <div class="fade"></div>
        <div class="bar">
          <button class="round menu" data-action="menu" aria-label="Menu">${ehIcon('menu', 20)}</button>
          <div class="badge">${ehIcon(d.home ? 'home-lightning-bolt-outline' : 'solar-power-variant', 23)}</div>
          <div class="titles">
            <div class="title"><span class="tname">${ehEsc(p._t('title'))}</span><span class="pill state"><span class="long">${ehEsc(state.pill)}</span><span class="short">${ehEsc(state.short)}</span></span>${d.demo ? `<span class="pill demo">${ehEsc(p._t('demo'))}</span>` : ''}</div>
            <div class="sub"><span class="long">${join(state.sub)}</span><span class="short">${join(state.brief)}</span></div>
          </div>
          <div class="tabpills">${pills}</div>
          <button class="round bell" data-tab="${alertsTab}"${alertsTab === 'settings' ? ' data-alerts' : ''} aria-label="${ehEsc(p._t('alerts_label'))}">${ehIcon('bell-outline', 18)}${d.alerts.length ? `<span class="count" style="background:${EH_RED}">${d.alerts.length}</span>` : ''}</button>
          <button class="round refresh" data-action="refresh" aria-label="Refresh">${ehIcon('refresh', 18)}</button>
        </div>
      </header>
      <nav class="tabs">${tabs.map(([key]) => `<button class="tab ${p._tab === key ? 'on' : ''}" data-tab="${key}">${ehEsc(p._t(`tabs.${key}`))}${mark(key) ? '<span class="dot inline"></span>' : ''}</button>`).join('')}</nav>`;
};
