// The view of a home without solar panels and the illustrated header, rendered to strings from the demo snapshots.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

process.env.TZ = 'Europe/Paris';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const source = read('../custom_components/energy_hub/frontend/energy-hub-panel.js');
const fixtures = { home: JSON.parse(read('./fixtures/demo-home.json')), solar: JSON.parse(read('./fixtures/demo.json')) };
const usages = JSON.parse(read('./fixtures/demo-usages.json'));
const bills = JSON.parse(read('./fixtures/demo-invoices.json'));
const meterDays = JSON.parse(read('./fixtures/demo-meters.json'));
const simulation = JSON.parse(read('./fixtures/demo-simulation.json'));

const context = {
  HTMLElement: class {
    attachShadow() {
      const scroll = { scrollTop: 0, addEventListener() {}, scrollTo() {} };
      this.shadowRoot = { innerHTML: '', querySelector: (q) => (q === '.scroll' ? scroll : null), querySelectorAll: () => [] };
      return this.shadowRoot;
    }
  },
  customElements: { get: () => true, define() {} },
  location: { search: '', href: 'http://ha.local/energy-hub' },
  history: { replaceState() {} },
  URL, URLSearchParams, console, Date, Intl, setTimeout,
};
vm.createContext(context);
vm.runInContext(`${source}\nthis.e = { EH_I18N, EH_ICONS, EH_HOME_TABS, EH_TABS, EnergyHubPanel, ehHeaderState, ehModuleChoice, ehModuleLayout, ehSceneModel, ehSceneDrawing, ehTabs, ehCsv, ehPayback, ehHomeMessage, ehSeries, ehStatPeriod, ehMeterStats, ehLoadStats, ehPickBar, ehLoadInvoices, ehSyncMeter };`, context);
const E = context.e;
const I18N = new URL('../custom_components/energy_hub/frontend/i18n/', import.meta.url);
for (const f of readdirSync(I18N)) E.EH_I18N[f.slice(0, -5)] = JSON.parse(readFileSync(new URL(f, I18N), 'utf8'));

function panel(which, change = () => {}, lang = 'en') {
  const p = new E.EnergyHubPanel();
  p._hass = { locale: { language: lang }, themes: { darkMode: false } };
  p._data = structuredClone(fixtures[which].snapshot);
  p._settings = fixtures[which].settings;
  change(p._data);
  return p;
}
const render = (p, tab) => {
  p._tab = tab;
  p._render();
  return p.shadowRoot.innerHTML;
};
const clean = (html, where) => {
  for (const bad of ['undefined', 'NaN', '[object Object]', 'Infinity']) assert.ok(!html.includes(bad), `${where}: ${bad}`);
  assert.doesNotMatch(html, />(hv|tabs)\.\w+/, where);
};

test('every tab of the view without solar renders in every language, for every period', () => {
  for (const lang of Object.keys(E.EH_I18N)) {
    const p = panel('home', undefined, lang);
    for (const [tab] of E.EH_HOME_TABS) clean(render(p, tab), `${lang} ${tab}`);
  }
  const p = panel('home');
  for (const period of ['today', '7d', '30d', '12m']) {
    p._period = period;
    clean(render(p, 'overview'), period);
  }
  for (const [, icon] of E.EH_HOME_TABS) assert.ok(E.EH_ICONS[icon], icon);
});

test('the tabs follow the view, and Batteries needs a battery', () => {
  const tabs = (html) => [...html.matchAll(/class="tab [^"]*" data-tab="(\w+)"/g)].map((m) => m[1]);
  assert.deepEqual(tabs(render(panel('home'), 'overview')), ['overview', 'consumption', 'budget', 'meters', 'heating', 'planner', 'settings']);
  const battery = panel('home', (d) => {
    d.batteries = structuredClone(fixtures.solar.snapshot.batteries);
    d.live.battery_kw = 0.5;
  });
  assert.ok(tabs(render(battery, 'overview')).includes('batteries'));
  clean(render(battery, 'overview'), 'battery');
  assert.deepEqual(tabs(render(panel('solar'), 'overview')), ['overview', 'production', 'batteries', 'losses', 'finances', 'heating', 'planner', 'settings']);
  for (const sub of ['sources', 'installation', 'tariffs', 'alerts', 'yaml']) {
    const s = panel('home');
    s._sub = sub;
    clean(render(s, 'settings'), sub);
  }
  // A tab of the other view falls back to the Overview
  const p = panel('home');
  render(p, 'losses');
  assert.equal(p._tab, 'overview');
});

test('solar households can add meters and hide losses without losing alerts', () => {
  const p = panel('solar', (d) => {
    d.panel_modules = ['production', 'meters', 'consumption', 'budget'];
    d.household = structuredClone(fixtures.home.snapshot.home);
  });
  for (const key of p._data.panel_modules) {
    const html = render(p, key);
    assert.equal(p._tab, key);
    clean(html, key);
    assert.match(html, /data-tab="settings" data-alerts/);
    assert.doesNotMatch(html, /data-tab="losses"/);
  }
  p._data.panel_modules = [];
  assert.doesNotMatch(render(p, 'meters'), /data-tab="meters"/);
  assert.equal(p._tab, 'overview');
  delete p._data.panel_modules;
  assert.match(render(p, 'overview'), /data-tab="losses"/);
});

const tabsOf = (d) => E.ehTabs(d).map(([key]) => key).join(' ');
test('the tabs: what was detected, else the choice of the household in its order', () => {
  const { _data: solar } = panel('solar');
  assert.equal(tabsOf(solar), 'overview production batteries losses finances heating planner settings');
  // A water or a gas meter found: Meters by itself
  solar.utility_meters = true;
  assert.equal(tabsOf(solar), 'overview production batteries losses finances meters heating planner settings');
  solar.panel_modules = ['meters', 'losses', 'production'];
  assert.equal(tabsOf(solar), 'overview meters losses production settings');
  const layout = E.ehModuleLayout(solar);
  assert.deepEqual([...layout].map((g) => g.key), ['home', 'solar']);
  assert.deepEqual([...layout[1].modules].map((m) => `${m.key}:${m.on}`), ['losses:true', 'production:true', 'batteries:false', 'finances:false']);
  assert.deepEqual([...E.ehModuleChoice(layout)], solar.panel_modules);
  // Without solar panels: its own tabs only, whatever was chosen before
  const { _data: home } = panel('home', (d) => { d.batteries.items = []; });
  assert.equal(tabsOf(home), 'overview consumption budget meters heating planner settings');
  home.panel_modules = ['production', 'meters'];
  assert.equal(tabsOf(home), 'overview meters settings');
  assert.deepEqual([...E.ehModuleLayout(home)].map((g) => g.key), ['home']);
  // Nothing left of a choice made with panels: the tabs detected, not an empty panel; an empty choice stays empty
  home.panel_modules = ['production', 'losses'];
  assert.equal(tabsOf(home), 'overview consumption budget meters heating planner settings');
  home.panel_modules = [];
  assert.equal(tabsOf(home), 'overview settings');
  delete home.panel_modules;
  for (const [, icon] of [...E.ehTabs(solar), ...E.ehTabs(home)]) assert.ok(E.EH_ICONS[icon], icon);
  for (const icon of ['arrow-up', 'arrow-down', 'drag-horizontal']) assert.ok(E.EH_ICONS[icon], icon);
});

test('Settings > Modules: administrators only, a draft until Save, in every language', async () => {
  const p = panel('solar', (d) => { d.utility_meters = true; });
  const main = (html) => html.slice(html.indexOf('<main'));
  assert.doesNotMatch(render(p, 'settings'), /data-sub="modules"/);
  const calls = [];
  Object.assign(p._hass, { user: { is_admin: true }, callWS: async (msg) => { calls.push(msg); } });
  let html = main(render(p, 'settings'));
  assert.equal(html.match(/role="switch"/g).length, 10);
  assert.match(html, /aria-checked="true" aria-label="Meters"/);
  assert.match(html, /aria-checked="false" aria-label="Budget"/);
  assert.match(html, /Meters<span class="cap">detected/);
  assert.doesNotMatch(html, /data-modules=/);
  // Nothing is sent before Save, and Meters turned off stays detected
  p._editModules((layout) => { layout[1].modules[0].on = false; layout.reverse(); layout[1].modules.reverse(); }, 'none');
  html = main(p.shadowRoot.innerHTML);
  assert.match(html, /Unsaved changes/);
  assert.match(html, /data-modules="discard"[\s\S]*data-modules="save"/);
  assert.equal(calls.length, 0);
  await p._saveModules(E.ehModuleChoice(p._moduleDraft));
  assert.deepEqual(JSON.parse(JSON.stringify(calls)), [{ type: 'energy_hub/set_panel_modules', panel_modules: ['heating', 'planner', 'usages', 'finances', 'losses', 'batteries', 'production'] }]);
  assert.equal(p._moduleDraft, null);
  // A choice saved can be undone; a refusal keeps the draft and says why
  p._data.panel_modules = ['production'];
  assert.match(main(render(p, 'settings')), /data-modules="auto"/);
  p._hass.callWS = async () => { throw new Error('refused <b>'); };
  p._editModules((layout) => { layout[0].modules[1].on = true; }, 'none');
  await p._saveModules(['production']);
  assert.ok(p._moduleDraft);
  assert.match(p.shadowRoot.innerHTML, /refused &lt;b&gt;/);
  // Only the tabs shown have an order: no arrows once a group shows none, no handle for a module turned off
  p._moduleDraft = null;
  html = main(render(p, 'settings'));
  assert.doesNotMatch(html, /data-group=/);
  assert.match(html, /class="grip none" data-grip="budget"/);
  assert.match(html, /class="grip" data-grip="production"/);
  // Drawn again during a drag (the tab left from the keyboard): the drag is over, the next data are drawn
  p._moduleDrag = true;
  p._render();
  assert.equal(p._moduleDrag, false);
  // Left, the page forgets what was not saved
  p._editModules((layout) => { layout[0].modules[1].on = true; }, 'none');
  p._setTab('overview');
  assert.equal(p._moduleDraft, null);
  for (const lang of Object.keys(E.EH_I18N)) {
    const q = panel('solar', undefined, lang);
    q._hass.user = { is_admin: true };
    const out = render(q, 'settings');
    clean(out, lang);
    assert.doesNotMatch(out, />module\.|\{name\}/, lang);
  }
});

test('Meters shows the power fed into the grid, not a negative draw', () => {
  const p = panel('solar', (d) => {
    d.utility_meters = true;
    d.household = { ...structuredClone(fixtures.home.snapshot.home), unit: 'VA' };
    d.live.grid_kw = -3.859;
  });
  assert.match(render(p, 'meters'), /Exporting[\s\S]{0,80}3,859 VA/);
  assert.doesNotMatch(p.shadowRoot.innerHTML, /-3,859/);
  p._data.live.grid_kw = 1.2;
  assert.match(render(p, 'meters'), /Apparent power[\s\S]{0,80}1,200 VA/);
});

const unknown = (d) => {
  Object.assign(d.home.tariff, { known: false, price: null, off: null, color: null, bands: [], next: null, next_off: null, tomorrow: null });
  Object.assign(d.home, { month: null, offer: null, advice: null, ecowatt: null, eur_per_hour: null, savings: [] });
  d.home.today.eur = null;
  d.home.standby.eur_month = null;
  // What the engine sends then: no cost to add up, no budget to go over
  d.alerts = d.alerts.filter((x) => x.kind !== 'budget');
  d.utilities.total = null;
  for (const i of d.utilities.items) i.eur = i.projected_eur = null;
  d.months = { rows: [], report: null };
  for (const rows of Object.values(d.home.ranking)) for (const r of rows) r.eur = null;
  for (const rows of Object.values(d.home.periods)) for (const r of rows) Object.assign(r, { eur: null, off: null });
  for (const m of d.home.meters) m.month_eur = null;
};

test('without a tariff there are kWh, no money and no band', () => {
  const html = render(panel('home', unknown), 'overview');
  clean(html, 'unknown');
  assert.doesNotMatch(html.slice(html.indexOf('<main')), /€/);
  assert.doesNotMatch(html, /EcoWatt/);
  assert.match(render(panel('home', unknown), 'budget'), /No price known/);
  clean(render(panel('home', unknown), 'meters'), 'meters');
});

test('a month whose days are partly unknown shows them apart from peak hours', () => {
  const html = (rows) => {
    const p = panel('home', (d) => { d.home.periods['12m'] = rows; });
    p._period = '12m';
    return render(p, 'overview');
  };
  const whole = { d: '2026-11', kwh: 100, off: 40, eur: 20 };
  assert.doesNotMatch(html([whole]), /Period unknown/);
  const part = html([{ ...whole, unknown: 30 }]);
  assert.match(part, /Period unknown 30/);
  // Three pieces: 40 kWh off-peak, 30 in peak hours, 30 unknown.
  const title = part.indexOf('Period unknown 30');
  const heights = [...part.slice(title, part.indexOf('</g>', title)).matchAll(/height="([\d.]+)"/g)].map((x) => Number(x[1]));
  assert.equal(heights.length, 3);
  assert.ok(Math.abs(heights[0] / heights[1] - 4 / 3) < 0.02 && Math.abs(heights[1] - heights[2]) < 0.2);
  // A month with no day known, beside one that is.
  assert.match(html([whole, { ...whole, d: '2026-12', off: null }]), /Period unknown/);
});

test('nothing read yet: no error', () => {
  const empty = panel('home', (d) => {
    unknown(d);
    Object.assign(d.home, { standby: null, heat: [], meters: [], avg_day_kwh: null });
    d.home.today = { kwh: 0, eur: null, off_share: null, hours: Array(24).fill(null), yesterday: Array(24).fill(null), peak_kw: null, peak_at: null };
    d.home.ranking = { today: [], '7d': [], '30d': [], '12m': [], month: [] };
    d.home.periods = { '7d': [], '30d': [], '12m': [] };
    d.live = {};
  });
  for (const tab of ['overview', 'consumption', 'budget', 'meters']) clean(render(empty, tab), tab);
});

test('header states of a home without solar', () => {
  const state = (change) => E.ehHeaderState(panel('home', change));
  assert.equal(state().colour, 'amber');
  assert.equal(state((d) => { d.home.tariff.off = true; }).colour, 'green');
  assert.equal(state((d) => { d.home.tariff.color = 'red'; }).pill, 'Tempo red · Peak hours');
  assert.equal(state((d) => { d.home.tariff.color = 'ejp'; }).pill, 'EJP day · Peak hours');
  const tense = state((d) => { d.home.ecowatt.now = 2; d.home.ecowatt.hours.fill(2, 14, 20); });
  assert.deepEqual([tense.hot, tense.pill], [true, 'Grid tense until 20:00']);
  assert.equal(state(unknown).colour, 'grey');
});

test('header states of a solar home', () => {
  const state = (change) => E.ehHeaderState(panel('solar', (d) => { d.alerts = []; change?.(d); }));
  assert.equal(state().colour, 'green');
  assert.equal(state((d) => { d.live.pv_kw = 0.5; d.live.expected_kw = 3; }).cloudy, true);
  assert.equal(state((d) => { d.live.pv_kw = 0; }).colour, 'teal');
  assert.equal(state((d) => { d.live.pv_kw = 0; d.batteries = { items: [], fleet: null }; }).pill, 'Night');
  assert.equal(E.ehHeaderState(panel('solar')).colour, 'red');
});

test('the scene changes with the tab and shows only what there is', () => {
  const scene = (which, tab, change) => {
    const p = panel(which, change);
    p._tab = tab;
    return E.ehSceneDrawing(E.ehSceneModel(p, E.ehHeaderState(p)));
  };
  const tabs = E.EH_TABS.map(([tab]) => scene('solar', tab));
  // Every tab has its own
  assert.equal(new Set(tabs).size, E.EH_TABS.length);
  const home = E.EH_HOME_TABS.map(([tab]) => scene('home', tab));
  assert.ok(new Set(home).size >= E.EH_HOME_TABS.length - 1);
  const jars = (change) => [...scene('home', 'budget', change).matchAll(/<clipPath id="ehs-jar-(\w+)"/g)].map((m) => m[1]);
  assert.deepEqual(jars(), ['electricity', 'water', 'gas']);
  assert.deepEqual(jars((d) => { d.home.meters = d.home.meters.filter((m) => m.kind !== 'gas'); }), ['electricity', 'water']);
  assert.deepEqual(jars((d) => { d.home.meters = []; }), ['electricity']);
  assert.doesNotMatch(scene('home', 'budget', (d) => { for (const m of d.home.meters) m.month_eur = null; }), /NaN/);
  const cabinets = (svg) => svg.match(/height="50" rx="4"/g)?.length ?? 0;
  assert.equal(cabinets(scene('solar', 'batteries')), 3);
  const warnings = (svg) => svg.match(/M0 -8L8\.5 6\.5/g)?.length ?? 0;
  assert.equal(warnings(scene('solar', 'losses', (d) => { d.trends.shading = []; d.trends.soiling = {}; })), 0);
  assert.equal(warnings(scene('solar', 'losses', (d) => { d.trends.shading = [{}]; d.trends.soiling = { loss: 0.05 }; })), 2);
  const water = (svg) => svg.includes('#2f7fc1');
  assert.ok(water(scene('home', 'meters')));
  assert.ok(!water(scene('home', 'meters', (d) => { d.home.meters = d.home.meters.filter((m) => m.kind !== 'water'); })));
  // Dots stand still when the system asks for less motion
  assert.match(scene('home', 'overview'), /animateMotion/);
  const p = panel('home');
  assert.doesNotMatch(E.ehSceneDrawing({ ...E.ehSceneModel(p, E.ehHeaderState(p)), still: true }), /<animate/);
});

test('the night dims whole layers of the scene, as Safari ignores a filter on a part of an SVG', () => {
  const scene = (tab, dark) => {
    const p = panel('home');
    p._tab = tab;
    return E.ehSceneDrawing({ ...E.ehSceneModel(p, E.ehHeaderState(p)), dark });
  };
  const layers = (html) => [...html.matchAll(/<svg class="(\w+)"/g)].map((m) => m[1]);
  assert.deepEqual(layers(scene('budget', true)), ['sky', 'land', 'el', 'land', 'lit']);
  assert.deepEqual(layers(scene('overview', true)), ['sky', 'land', 'lit']);
  assert.match(scene('budget', true), /^<div class="scene dim"/);
  assert.match(scene('budget', false), /^<div class="scene"/);
  assert.doesNotMatch(scene('budget', true), /<g class="(dim|el)"/);
});

test('the scenes of Heating, Planner and Uses tell the truth of the home', () => {
  const scene = (tab, change) => {
    const p = panel('home', change);
    p._tab = tab;
    return E.ehSceneDrawing(E.ehSceneModel(p, E.ehHeaderState(p)));
  };
  const has = (svg, ...parts) => parts.map((x) => svg.includes(x));
  const [flame, clip, fan, smoke] = ['#ff8a1f', 'ehs-tankclip', '#3c4956', 'cx="507"'];
  // Gas on a cold day: the boiler burns, the chimney smokes, no tank
  assert.deepEqual(has(scene('heating'), flame, clip, fan, smoke), [true, false, false, true]);
  const tank = (d) => { d.heating.tank = { share: 0.38 }; };
  assert.ok(scene('heating', tank).includes(clip) && scene('heating', tank).includes('38'));
  const mild = (d) => { d.heating.week[0].temp = 19; };
  assert.deepEqual(has(scene('heating', mild), flame, smoke), [false, false]);
  const electric = (d) => { d.heating.items = d.heating.items.filter((i) => i.kind !== 'gas'); };
  assert.deepEqual(has(scene('heating', electric), flame, fan, smoke), [false, true, false]);
  assert.ok(!scene('heating', (d) => { electric(d); d.consumers = []; }).includes(fan));
  // The laundry waits for its hour, unless nothing is worth waiting for
  assert.match(scene('planner'), /22:00|10:00/);
  assert.doesNotMatch(scene('planner', (d) => { d.planner.machines = []; }), /22:00|10:00/);
  // The cooker and the washer show a machine at work; the shower never tells anything
  const lit = (kind) => (scene('usages', (d) => { d.appliances = kind ? [{ kind, running: true }] : []; }).match(/#ffb347|#8fd0f2/g) || []).length;
  assert.deepEqual([lit(), lit('washing'), lit('cooking'), lit('shower')], [0, 1, 1, 0]);
  // One house only, as on the other tabs
  const roofs = (tab) => scene(tab).match(/url\(#ehs-roof\)/g).length;
  assert.equal(roofs('usages'), roofs('budget'));
});

test('a battery whose level is unknown shows a dash, not 0 %', () => {
  const p = panel('home', (d) => {
    d.batteries.fleet = { ...fixtures.solar.snapshot.batteries.fleet, soc: null };
    d.batteries.items = fixtures.solar.snapshot.batteries.items;
  });
  const html = render(p, 'overview');
  assert.match(html, /<div class="t2">–<\/div>/);
  assert.doesNotMatch(html, /<div class="t2">0\s?%<\/div>/);
});

test('the alert rules listed are those that apply, with the missing entities named', () => {
  const rules = (which, change) => {
    const p = panel(which, change);
    p._sub = 'alerts';
    return render(p, 'settings');
  };
  const home = rules('home', (d) => {
    d.alerts = [{ kind: 'stale', severity: 'warning', entities: ['sensor.meter'] }];
  });
  const K = E.EH_I18N.en.alert_kind;
  for (const k of ['clipping', 'string_lagging', 'shading', 'soiling', 'cell_drift', 'battery_exchange']) assert.ok(!home.includes(K[k]), k);
  assert.ok(home.includes(K.stale) && home.includes('<code>sensor.meter</code>'));
  const solar = rules('solar');
  // No water or gas meter in the solar demo, and no tank in either
  const utility = ['leak', 'refill', 'long_flow', 'laundry', 'unusual_water', 'unusual_gas', 'tank', 'appliance_drift'];
  // Raised by a supplier's integration, which the demo homes do not have.
  const supplier = ['suspected_leak', 'high_use', 'away_use', 'late_reading'];
  for (const k of Object.keys(K)) assert.equal(solar.includes(K[k]), ![...utility, ...supplier].includes(k), k);
  for (const k of supplier) assert.ok(!home.includes(K[k]), k);
  const supplied = rules('home', (d) => { d.utilities.items[0].supplier_rules = ['late_reading']; });
  assert.ok(supplied.includes(K.late_reading) && !supplied.includes(K.high_use));
  for (const k of [...utility.filter((k) => !['laundry', 'tank'].includes(k)), 'heating_drift', 'budget', 'standby', 'scarce_day', 'power']) assert.ok(home.includes(K[k]), k);
});

const admin = (which, answer, lang) => {
  const p = panel(which, undefined, lang);
  const calls = [];
  Object.assign(p._hass, { user: { is_admin: true }, callWS: async (msg) => { calls.push(msg); return answer; } });
  p._usages = structuredClone(answer);
  return [p, calls];
};

test('the journal of uses: administrators only, in every language', () => {
  const other = panel('home');
  other._usages = usages;
  const refused = render(other, 'usages');
  assert.equal(other._tab, 'overview');
  assert.doesNotMatch(refused, /data-use-/);
  for (const lang of Object.keys(E.EH_I18N)) {
    for (const which of ['home', 'solar']) {
      const html = render(admin(which, usages, lang)[0], 'usages');
      clean(html, `${lang} ${which}`);
      assert.doesNotMatch(html, />us\.\w+/, lang);
    }
  }
  const html = render(admin('home', usages)[0], 'usages');
  for (const text of ['Shower', 'Washing machine', 'Hob', 'Kettle', 'It is Towel rail', 'administrators only', 'Show older days']) assert.ok(html.includes(text), text);
  assert.match(html, /To confirm, Thursday at \d/);
});

test('the journal turned off only offers to turn it on; names are escaped', () => {
  const off = { ...usages, enabled: false, events: [], loads: [], month: [], pending: [], older: false };
  const html = render(admin('home', off)[0], 'usages');
  assert.match(html, /data-use-switch="on"/);
  assert.doesNotMatch(html, /data-use-clear/);
  const [p] = admin('home', { ...usages, loads: [{ ...usages.loads[0], name: '<img src=x>' }] });
  assert.doesNotMatch(render(p, 'usages'), /<img/);
});

test('machines at work and the laundry waiting, on the overview', () => {
  const p = panel('home', (d) => {
    const now = Date.parse(d.generated) / 1000;
    d.appliances = [
      { key: 'a', name: 'Washer', kind: 'washing', running: true, started: now - 3600, minutes_left: 31, ready: null },
      { key: 'b', name: 'Dryer', kind: 'dryer', running: false, started: null, minutes_left: null, ready: now - 1500 },
    ];
  });
  const html = render(p, 'overview');
  assert.match(html, /31 min left, over at/);
  assert.match(html, /The laundry is still inside/);
  assert.doesNotMatch(render(panel('home'), 'overview'), /Running now/);
});

test('a price of one\'s own shows no subscribed power nobody gave (#174)', () => {
  const own = (more = {}) => (d) => {
    Object.assign(d.home, { offer: null, kva: 6, kva_assumed: true, own_price: true, ...more });
    Object.assign(d.home.tariff, { off: null, next: null, tomorrow: null });
    d.utilities.power = null; // worked out for a known power only
  };
  // With solar panels, the same section comes as `household`
  const solar = (d) => { d.panel_modules = ['meters', 'consumption']; d.household = structuredClone(fixtures.home.snapshot.home); own()({ home: d.household, utilities: (d.utilities = structuredClone(fixtures.home.snapshot.utilities)) }); };
  const body = (html) => html.replace(/<style>.*?<\/style>/gs, '');
  for (const [p, tabs] of [[panel('home', own()), ['overview', 'consumption', 'meters']], [panel('solar', solar), ['consumption', 'meters']]]) {
    for (const tab of tabs) {
      const html = body(render(p, tab));
      clean(html, tab);
      assert.doesNotMatch(html, /6 kVA/, tab);
      if (tab !== 'overview') assert.match(html, /Contract<\/div><div class="k2">–<\/div><div class="k3">Own price, no contract to follow/, tab);
    }
  }
  // A power the user gave stays, and the one by default too as long as no price is given
  assert.match(body(render(panel('home', own({ kva: 9, kva_assumed: false })), 'consumption')), /9 kVA/);
  assert.match(body(render(panel('home', own({ own_price: undefined })), 'consumption')), /6 kVA<\/div><div class="k3">by default/);
});

test('Meters: the hours of the water, the gas by temperature, each meter and the subscribed power', () => {
  const html = render(panel('home'), 'meters');
  for (const text of ['Last 24 hours', 'Heating ', '126 L/day', 'House', 'Garden', '6 kVA would be enough', 'over 2 weeks at the same weather']) assert.ok(html.includes(text), text);
  const leak = panel('home', (d) => { d.alerts = [{ kind: 'refill', severity: 'warning', use: '6 L' }, { kind: 'standby', severity: 'info', before: 90, after: 120 }]; });
  const main = render(leak, 'meters').split('<main')[1];
  assert.match(main, /It takes 6 L again and again/);
  assert.doesNotMatch(main, /Standby use up/);
  // A meter read once a day by a supplier: no hours, no model, nothing broken
  const bare = panel('home', (d) => {
    for (const i of d.utilities.items) Object.assign(i, { hours: null, heating: null, drift: null, by_meter: [], last_year: null, last_month: null, per_person: null, projected: null });
    d.utilities.power = { verdict: null, days: 12, needed: 60, kva: 9 };
  });
  clean(render(bare, 'meters'), 'bare');
});

test('Budget: all energies, this year and the last, and the report', () => {
  const p = panel('home');
  let html = render(p, 'budget');
  for (const text of ['December, all energies', '€306 expected', '€16 over budget', 'This year and the last', 'data-csv']) assert.ok(html.includes(text), text);
  p._budgetView = 'report';
  html = render(p, 'budget');
  for (const text of ['Report of November 2026', '€40 under budget', 'Water heater', 'at the same weather']) assert.ok(html.includes(text), text);
  assert.doesNotMatch(html, /[+−]0%/);
  // The first month of a home: no report, no comparison
  const young = panel('home', (d) => { d.months = { rows: d.months.rows.slice(-1), report: null }; });
  young._budgetView = 'report';
  html = render(young, 'budget');
  clean(html, 'young');
  assert.doesNotMatch(html, /data-budget="report"|This year and the last/);
});

test('the CSV opens in the spreadsheet of the language', () => {
  const [head, first, ...rest] = E.ehCsv(panel('home')).split('\r\n');
  assert.equal(head, 'Month,Electricity (kWh),Electricity (EUR),Water (m³),Water (EUR),Gas (m³),Gas (EUR),Total (EUR)');
  assert.match(first, /^2025-11,647\.4,/);
  assert.equal(rest.length, 13);
  const french = E.ehCsv(panel('home', (d) => { delete d.months.rows[0].gas; }, 'fr')).split('\r\n');
  assert.match(french[0], /^Mois;/);
  assert.match(french[1], /^2025-11;647,4;[\d,]+;[\d,]+;[\d,]+;;;[\d,]+$/);
});

test('Planner: the levels of price, the best moments, the surplus shared', () => {
  let html = render(panel('home'), 'planner');
  clean(html, 'planner');
  for (const text of ['Off-peak hours', 'Peak hours', 'tense grid', 'Washing machine', 'less']) assert.ok(html.includes(text), text);
  assert.doesNotMatch(html, /Surplus shared/);
  html = render(panel('home', (d) => {
    d.planner.source = 'prices';
    d.planner.sharing = { kw: 0.4, devices: [{ name: 'Heater', kw: 1.8, state: 'waiting' }, { name: '<b>Pump', kw: 0.7, state: 'running' }, { name: 'Gone', kw: 1, state: 'missing' }] };
    d.planner.slots.forEach((s, i) => { s[2] = i > 40 ? 0.5 : 0; });
    d.planner.tomorrow = { pv_kwh: 21.4, surplus_kwh: 12 };
    d.home.tariff.tomorrow = { color: 'red', price: 0.73 };
  }), 'planner');
  for (const text of ['cheap', 'normal', 'waits for 1.4 kW more', '&lt;b&gt;Pump', 'entity not found', 'solar surplus', 'of sun expected', 'A day at the high price']) assert.ok(html.includes(text), text);
  // Without a price there is no tab
  assert.ok(!tabsOf(panel('home', (d) => { d.planner.slots = []; })._data).includes('planner'));
  for (const which of ['home', 'solar']) for (const lang of Object.keys(E.EH_I18N)) clean(render(panel(which, undefined, lang), 'planner'), `${lang} ${which}`);
});

test('Simulator: in Budget, and in Finances with panels', () => {
  for (const [which, tab] of [['home', 'budget'], ['solar', 'finances']]) {
    const p = panel(which);
    p._budgetView = 'simulator';
    p._sim = { kwp: 3, battery_kwh: 5, offer: null, cost: 9500, answer: simulation, asked: 1 };
    const html = render(p, tab);
    clean(html, which);
    for (const text of ['less a year', '15 to 21 years', 'Straight from the roof', 'yours', 'count 15 % either way']) assert.ok(html.includes(text), `${which} ${text}`);
  }
  const p = panel('home');
  p._budgetView = 'simulator';
  p._sim = { kwp: 0, battery_kwh: 0, offer: null, cost: 0, asked: 1, answer: { ...simulation, days: 4, result: null } };
  assert.match(render(p, 'budget'), /4[^<]*30/);
  assert.deepEqual([...E.ehPayback(9500, 648)], [13, 17]);
  assert.equal(E.ehPayback(9500, -20), null);
  assert.equal(E.ehPayback(9500, 100), null);
});

test('Heating: the week ahead, two winters, the tank', () => {
  const tank = { fuel: 'oil', unit: 'L', capacity: 2000, reserve: 200, level: 760, share: 0.38, used_30: 210, eur_30: 241.5, learning: false, order_before: '2027-02-09', empty_on: '2027-03-02' };
  let html = render(panel('home'), 'heating');
  clean(html, 'heating');
  for (const text of ['The 7 days ahead', 'At the same weather, you use', '1 °C less outside', 'Day of strong wind', 'Sunny day', 'Gas', 'Electricity']) assert.ok(html.includes(text), text);
  assert.equal((html.match(/class="hbars"/g) || []).length, 7);
  html = render(panel('home', (d) => { d.heating.tank = tank; }), 'heating');
  for (const text of ['760 L', '38 % of 2,000 L', 'Empty around', 'March 2', 'Order before', '200 L']) assert.ok(html.includes(text) || html.includes(text.replace(' %', '%')), text);
  const low = { ...tank, level: 150, share: 0.075 };
  assert.match(render(panel('home', (d) => { d.heating.tank = low; }), 'heating'), /order now/);
  // Nothing to heat in summer, and what is missing is said
  assert.match(render(panel('solar'), 'heating'), /No heating expected this week/);
  assert.match(render(panel('home', (d) => { d.heating.week = []; d.heating.forecast = false; }), 'heating'), /weather entity/);
  const learning = render(panel('home', (d) => { d.heating.week = []; d.heating.items = [{ kind: 'gas', days: 12, needed: 30, known: false }]; }), 'heating');
  assert.match(learning, /12/);
  clean(learning, 'learning');
  assert.ok(!tabsOf(panel('home', (d) => { d.heating = null; })._data).includes('heating'));
  for (const lang of Object.keys(E.EH_I18N)) clean(render(panel('home', (d) => { d.heating.tank = tank; d.alerts = [{ kind: 'tank', severity: 'warning', day: '2027-01-02' }]; }, lang), 'heating'), lang);
});

test('Machines: the cycle beside its programme, the month, the programme to name', async () => {
  const [p, calls] = admin('home', usages);
  p._usesView = 'machines';
  const html = render(p, 'usages');
  clean(html, 'machines');
  for (const text of ['Cotton 40 °C', '31 min', 'expected', 'Per cycle', 'At the low price', 'Which programme was it?', 'data-uses="journal"']) assert.ok(html.includes(text), text);
  assert.match(html, /data-programme="\d+" data-programme-ignore/);
  // Not recognised yet, a name that is not HTML, and an old answer without the machines
  const [other] = admin('home', { ...usages, at_work: [{ ...usages.at_work[0], programme: null }], programmes: [{ ...usages.programmes[0], known: ['<img src=x>'] }] });
  other._usesView = 'machines';
  const text = render(other, 'usages');
  assert.match(text, /not recognised yet/);
  assert.doesNotMatch(text, /<img/);
  const [none] = admin('home', { ...usages, at_work: [], machines: [], programmes: [] });
  none._usesView = 'machines';
  assert.doesNotMatch(render(none, 'usages'), /data-uses/);
  for (const lang of Object.keys(E.EH_I18N)) {
    const [q] = admin('home', usages, lang);
    q._usesView = 'machines';
    clean(render(q, 'usages'), lang);
  }
  assert.ok(Array.isArray(calls));
});

test('Budget: a bill from the 15th shows its dates, not the name of a month (#120)', () => {
  const [p] = admin('home', usages);
  const month = render(p, 'budget');
  assert.match(month, /This month/);
  p._data = { ...p._data, billing: { first: '2026-12-15', last: '2027-01-14' } };
  const bill = render(p, 'budget');
  clean(bill, 'bill');
  assert.match(bill, /Dec 15 – Jan 14/);
  assert.doesNotMatch(bill, /This month/);
  // The days under the curve are the calendar's.
  assert.match(bill, /text-anchor="middle">15<\/text>.*text-anchor="middle">22<\/text>.*text-anchor="middle">29<\/text>/s);
  assert.match(render(p, 'meters'), /Dec 15 – Jan 14/);
});

test('Losses: with a bill from the 15th, the calendar month they are for is named', () => {
  const p = panel('solar');
  assert.match(render(p, 'losses'), /This month/);
  p._data = { ...p._data, billing: { first: '2026-12-15', last: '2027-01-14' } };
  const month = new Date(`${p._data.generated.slice(0, 7)}-15T12:00`).toLocaleDateString('en', { month: 'long' });
  const html = render(p, 'losses');
  assert.doesNotMatch(html, /This month/);
  assert.ok(html.includes(month));
});

test('Uses: the electricity explained and the estimates checked', () => {
  const html = render(admin('home', usages)[0], 'usages');
  for (const text of ['electricity explained', 'recognised without a plug', '27 runs found out of 30']) assert.ok(html.includes(text), text);
  const none = render(admin('home', { ...usages, check: null, loads: [] })[0], 'usages');
  assert.doesNotMatch(none, /electricity explained|runs found/);
});

const settingsOf = (more) => ({ ...fixtures.home.settings, locked: [], contracts: {}, budget: null, budgets: {}, occupants: null, ...more });

test('Settings: prices and budgets saved from the panel, the YAML left alone', () => {
  const form = (more, draft, lang = 'en') => {
    const [p] = admin('home', usages, lang);
    p._settings = settingsOf(more);
    p._homeDraft = draft;
    p._sub = 'tariffs';
    return p;
  };
  const p = form({}, { 'water.sub': '4,58', 'water.low': '3.60', 'water.limit': '120', 'water.price': '4,2', occupants: '2' });
  const html = render(p, 'settings');
  clean(html, 'form');
  assert.match(html, /data-home-save="water"/);
  const same = (a, b) => assert.deepEqual(JSON.parse(JSON.stringify(a)), b);
  same(E.ehHomeMessage(p, 'water'), { occupants: 2, water: { price: 4.2, subscription: 54.96, tiers: [{ up_to: 120, price: 3.6 }] } });
  same(E.ehHomeMessage(form({}, { 'gas.price': '0,081', 'gas.heat': '11,2' }), 'gas'), { gas: { price_kwh: 0.081, kwh_per_m3: 11.2 } });
  same(E.ehHomeMessage(form({ gas_unit: 'kWh' }, { 'gas.price': '0,081' }), 'gas'), { gas: { price: 0.081 } });
  same(E.ehHomeMessage(form({}, {}), 'gas'), { gas: null });
  // Nothing the YAML holds is sent
  same(E.ehHomeMessage(form({ locked: ['water', 'budget.gas'], budgets: { gas: 60 } }, { 'budget.total': '260' }), 'budget'), { budget: { total: 260 } });
  // The bill's first day, with the budgets: only when it changes, and from 1 to 28 (#120)
  same(E.ehHomeMessage(form({}, { billing_start_day: '15' }), 'budget'), { budget: {}, billing_start_day: 15 });
  same(E.ehHomeMessage(form({ billing_start_day: 15 }, { billing_start_day: '' }), 'budget'), { budget: {}, billing_start_day: 1 });
  same(E.ehHomeMessage(form({ billing_start_day: 15, locked: ['billing_start_day'] }, {}), 'budget'), { budget: {} });
  for (const v of ['0', '29', '2,5']) assert.throws(() => E.ehHomeMessage(form({}, { billing_start_day: v }), 'budget'), /1 to 28/);
  same(E.ehHomeMessage(form({ locked: ['water'] }, { occupants: '3' }), 'water'), { occupants: 3 });
  assert.throws(() => E.ehHomeMessage(form({}, { 'water.price': 'abc' }), 'water'), /abc/);
  assert.throws(() => E.ehHomeMessage(form({}, { 'water.sub': '4' }), 'water'), /price/);
  assert.throws(() => E.ehHomeMessage(form({}, { 'water.price': '4', 'water.low': '3' }), 'water'), /limit/);
  for (const lang of Object.keys(E.EH_I18N)) clean(render(form({ tank: true, locked: ['gas'] }, null, lang), 'settings'), lang);
  // Another user reads them without a way to change them
  const reader = panel('home');
  reader._settings = settingsOf({});
  reader._sub = 'tariffs';
  assert.doesNotMatch(render(reader, 'settings'), /data-home-save/);
});

test('Alerts: a switch each for administrators, not under the YAML', () => {
  const [p] = admin('home', usages);
  p._sub = 'alerts';
  p._data.muted = ['standby'];
  assert.match(render(p, 'settings'), /aria-checked="false"[^>]*data-mute="standby"/);
  p._settings = settingsOf({ locked: ['mute_alerts'] });
  const held = render(p, 'settings');
  assert.doesNotMatch(held, /data-mute/);
  assert.ok(held.includes(E.EH_I18N.en.muted));
  const reader = panel('home');
  reader._sub = 'alerts';
  assert.doesNotMatch(render(reader, 'settings'), /data-mute/);
});

test('Overview: the moment, what runs, what to look at and the month', () => {
  let html = render(panel('home'), 'overview');
  for (const text of ['To look at', 'price of the kWh', 'next low price', 'allbar']) assert.ok(html.includes(text), text);
  html = render(panel('solar'), 'overview');
  assert.ok(html.includes('A good moment to run an appliance') && html.includes('of solar surplus'));
  html = render(panel('home', (d) => {
    Object.assign(d.outlook, { price_level: 'cheap', surplus: null });
    d.alerts = [];
    d.appliances = [{ key: 'w', name: '<b>Washer', kind: 'washing', running: true, started: Date.parse(d.generated) / 1000 - 3600, minutes_left: 30, ready: null, eur: 0.21 }];
    d.utilities.tank = { kind: 'tank', used: 90, eur: 108, projected_eur: 180, budget: 150, over: 30 };
  }), 'overview');
  clean(html, 'cheap');
  for (const text of ['The price is at its lowest', '&lt;b&gt;Washer', '€0.21', 'Tank']) assert.ok(html.includes(text), text);
  assert.ok(!html.includes('To look at'));
  // No price, no surplus: nothing to say of the moment
  assert.doesNotMatch(render(panel('home', (d) => { d.home.advice = null; Object.assign(d.outlook, { price_level: 'normal', surplus: null }); }), 'overview'), /class="moment"/);
});

test('Alerts: which heating drifts', () => {
  const drift = (energy) => ({ kind: 'heating_drift', severity: 'warning', ratio: 0.2, energy });
  const [p] = admin('home', usages);
  p._data = { ...p._data, alerts: [drift('gas'), drift('electricity')] };
  const html = p._alertTiles(['heating_drift']);
  assert.match(html, /Heating drifting · Gas/);
  assert.match(html, /Heating drifting · Electricity/);
});

test('a meter the supplier reads shows its last reading, not an empty day and index', () => {
  const water = (d) => d.home.meters.find((m) => m.kind === 'water');
  const late = (d) => Object.assign(water(d), { today: null, index: null, last: ['2026-06-11', 0.3] });
  const box = (html) => html.split('<section class="box instrument mc-water">')[1].split('</section>')[0];
  const shown = box(render(panel('home', late), 'meters'));
  assert.match(shown, /Read on Jun 11<\/div><b>300 L/);
  assert.doesNotMatch(shown, /class="index"|>Today</);
  assert.match(box(render(panel('home'), 'meters')), /class="index".*>Today</s);
  const indexed = (d) => Object.assign(late(d), { index: 412.5 });
  const both = box(render(panel('home', indexed), 'meters'));
  assert.match(both, /class="index"/);
  assert.match(both, /Read on Jun 11/);
  for (const lang of Object.keys(E.EH_I18N)) clean(render(panel('home', late, lang), 'meters'), lang);
});

test("the alerts of the supplier's integration show with the water", () => {
  const said = (d) => {
    d.alerts = [
      { kind: 'suspected_leak', severity: 'warning', energy: 'water', days: 3, usual: '450 L' },
      { kind: 'late_reading', severity: 'info', energy: 'water', name: 'Garden', days: 6 },
    ];
  };
  const html = render(panel('home', said), 'meters');
  assert.match(html, /Leak suspected · Water<.*Days in a row above the usual: 3</);
  assert.match(html, /Reading overdue · Garden<.*Days without a new reading: 6</);
  for (const lang of Object.keys(E.EH_I18N)) clean(render(panel('home', said, lang), 'meters'), lang);
});

// Water of 0.3 m³ a day (0.6 at the weekend) and 1.40 a day from 1 January 2025, the last day read being `last`.
const daily = (last, today, change = () => {}) => {
  const day = (iso) => Date.parse(`${iso}T00:00Z`) / 864e5;
  const first = day('2025-01-01');
  const used = Array.from({ length: day(today) - first + 1 }, (_, i) => (first + i > day(last) ? null : [5, 6].includes((first + i + 3) % 7) ? 0.6 : 0.3));
  const kind = { kind: 'water', unit: 'm³', late: true, first: '2025-01-01', used, eur: used.map((v) => (v == null ? null : 1.4)), limit: null, year: null, spread: false };
  change(kind, (iso) => day(iso) - first);
  return kind;
};
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} ≠ ${b}`);
const iso = (n) => new Date(n * 864e5).toISOString().slice(0, 10);

test('the week, the month and the year follow the last reading and go back to the first one', () => {
  const s = E.ehSeries(daily('2026-12-15', '2026-12-18'), '2026-12-18');
  const week = E.ehStatPeriod(s, 'week', 0);
  assert.deepEqual([iso(week.from), iso(week.to), week.ref], ['2026-12-14', '2026-12-20', 'week']);
  // Two days are read: they are compared with the same two of the week before.
  near(week.used, 0.6);
  near(week.change, 0);
  assert.ok(week.bars.every((b) => !b.missing));
  const month = E.ehStatPeriod(s, 'month', 1);
  assert.deepEqual([iso(month.from), iso(month.to), month.ref, month.bars.length], ['2026-11-01', '2026-11-30', 'year', 30]);
  // 2025 has no year before: its months are compared with the month before, January with nothing.
  assert.equal(E.ehStatPeriod(s, 'month', 13).ref, 'month');
  const january = E.ehStatPeriod(s, 'month', 23);
  assert.deepEqual([iso(january.from), january.ref, january.older], ['2025-01-01', null, false]);
  const year = E.ehStatPeriod(s, 'year', 0);
  assert.deepEqual([year.bars.length, year.ref, year.bars[10].partial, year.bars[11].partial], [12, 'year', false, true]);
  near(year.eur, 349 * 1.4);
});

test('a missing day is told, and too few days to compare with give no change', () => {
  const s = E.ehSeries(daily('2026-12-15', '2026-12-18', (k, at) => { k.used[at('2026-12-09')] = null; k.eur[at('2026-12-09')] = null; }), '2026-12-18');
  const before = E.ehStatPeriod(s, 'week', 1);
  assert.deepEqual([...before.bars.map((b) => b.missing)], [false, false, true, false, false, false, false]);
  assert.equal(E.ehStatPeriod(s, 'month', 0).bars.length, 31);
  const gap = E.ehSeries(daily('2026-12-15', '2026-12-18', (k, at) => k.used.fill(null, at('2026-12-07'), at('2026-12-14'))), '2026-12-18');
  assert.deepEqual([E.ehStatPeriod(gap, 'week', 0).change, E.ehStatPeriod(gap, 'week', 0).ref], [null, null]);
});

test('the 29 February has no day a year before', () => {
  const kind = daily('2028-02-29', '2028-03-01');
  const s = E.ehSeries(kind, '2028-03-01');
  const month = E.ehStatPeriod(s, 'month', 0);
  assert.deepEqual([month.bars.length, month.ref, month.bars[28].past], [29, 'year', null]);
});

test('the averages, records and changes are those of the year', () => {
  const s = E.ehSeries(daily('2026-12-15', '2026-12-18', (k, at) => { k.used[at('2026-07-04')] = 2; k.used[at('2026-03-10')] = 0.1; }), '2026-12-18');
  const f = E.ehMeterStats(s);
  near(f.recent[0][1], (5 * 0.3 + 2 * 0.6) / 7);
  assert.deepEqual([iso(f.records.max_day.at), f.records.max_day.used, iso(f.records.min_day.at)], ['2026-07-04', 2, '2026-03-10']);
  assert.equal(iso(f.records.max_month.at), '2026-07-01');
  assert.ok(f.weekend > f.workdays && f.weekdays.length === 7);
  assert.deepEqual([...f.changes.map(([k, ref]) => `${k} ${ref}`)], ['day day', 'week week', 'month year', 'year year']);
  // The day in progress of a meter read live is in no average.
  const live = E.ehSeries(daily('2026-12-18', '2026-12-18', (k, at) => { k.used[at('2026-12-18')] = 0; }), '2026-12-18');
  assert.equal(iso(live.full), '2026-12-17');
  assert.notEqual(E.ehMeterStats(live).records.min_day.used, 0);
  // Too early in the year for a record.
  const early = E.ehMeterStats(E.ehSeries(daily('2026-01-05', '2026-01-07'), '2026-01-07'));
  assert.deepEqual([early.records.max_day, early.year, early.weekdays], [null, null, null]);
});

test('the statistics show in every language, for each period, in volume and in money', async () => {
  for (const lang of Object.keys(E.EH_I18N)) {
    const p = panel('home', undefined, lang);
    assert.match(render(p, 'meters'), /data-stats/);
    p._hass.callWS = async (msg) => (assert.equal(msg.type, 'energy_hub/meter_days'), structuredClone(meterDays));
    await E.ehLoadStats(p);
    for (const kind of ['water', 'gas']) for (const span of ['week', 'month', 'year']) for (const eur of [false, true]) {
      Object.assign(p._stats, { kind, span, eur });
      const html = render(p, 'meters');
      clean(html, `${lang} ${span}`);
      assert.doesNotMatch(html, />st\.\w+/);
      assert.match(html, /data-stat-bar=/);
    }
  }
});

test('a bar of the year opens its month, a day tells its figures, a day over the limit is red', async () => {
  const p = panel('home');
  const kind = daily('2026-12-15', '2026-12-17', (k) => { k.limit = 0.45; k.year = [130.4, 520]; });
  let asked = 0;
  p._hass.callWS = async () => { asked += 1; return { today: '2026-12-17', kinds: [kind] }; };
  await E.ehLoadStats(p);
  await E.ehLoadStats(p);
  assert.equal(asked, 1);
  p._stats.span = 'year';
  E.ehPickBar(p, Date.parse('2026-10-01T00:00Z') / 864e5);
  assert.deepEqual([p._stats.span, p._stats.back.month], ['month', 2]);
  assert.match(render(p, 'meters'), /October 2026/);
  p._stats.back.month = 0;
  E.ehPickBar(p, Date.parse('2026-12-12T00:00Z') / 864e5);
  const html = render(p, 'meters');
  assert.match(html, /class="readout" role="status"><b>Saturday, December 12, 2026<\/b><strong>600 L<\/strong><strong>€1\.40/);
  assert.match(html, /High use above 450 L/);
  assert.match(html, /fill="#E24B4A"/);
  assert.match(html, /Expected this year<\/span><b>130 m³ · €520/);
  p._stats.back.month = 1;
  assert.doesNotMatch(render(p, 'meters'), /High use above/);
});

test('the bills show in Budget, in every language, to administrators only', async () => {
  for (const lang of Object.keys(E.EH_I18N)) {
    const [p, calls] = admin('home', bills, lang);
    await E.ehLoadInvoices(p);
    await E.ehLoadInvoices(p);
    assert.deepEqual([...calls.map((c) => c.type)], ['energy_hub/invoices']);
    p._invoices.open = 0;
    const html = render(p, 'budget');
    clean(html, lang);
    assert.doesNotMatch(html, />iv\.\w+/);
    assert.equal(html.split('class="mrow3"').length - 1, 10);
  }
  // With solar panels, they are in Finances.
  const [solar] = admin('solar', bills);
  await E.ehLoadInvoices(solar);
  assert.match(render(solar, 'finances'), /Last water bill/);
  const p = panel('home');
  p._invoices = { meters: bills.meters };
  assert.doesNotMatch(render(p, 'budget'), /data-invoices|instalments/);
});

test('the bills say what they know, and nothing of what they do not', async () => {
  const show = async (change) => {
    const answer = structuredClone(bills);
    change(answer.meters[0], answer);
    const [p] = admin('home', answer);
    await E.ehLoadInvoices(p);
    return render(p, 'budget');
  };
  const all = await show(() => {});
  assert.match(all, /in 22 days/);
  assert.match(all, /€294\.00 paid of €420\.00/);
  assert.match(all, /7 \/ 10/);
  assert.match(all, /all included<\/span><b>€4\.23\/m³<\/b>/);
  assert.match(all, /Same periods<\/span><b>\+4\s%/);
  const less = await show((b) => Object.assign(b, { invoice_price: null, estimated_invoice_price: 4.1, forecast_price_source: 'stale', next_payment: null, next_payment_date: null, references: {} }));
  assert.match(less, /€4\.10\/m³ · estimated/);
  assert.match(less, /the last bill gives none/);
  assert.match(less, /No payment ahead/);
  assert.doesNotMatch(less, /Same periods<\/span><b>\+4\s%/);
  // Without instalments nor bills by year, only the last bill.
  const bill = await show((b) => { for (const k of Object.keys(b)) if (/^(next|plan|invoiced|billed_(year|prev|price))/.test(k)) b[k] = null; b.schedule = []; b.invoice_price = null; });
  assert.match(bill, /Last water bill/);
  assert.match(bill, /cannot be worked out/);
  assert.doesNotMatch(bill, /Water instalments|year by year/);
  // No bill at all: nothing shows.
  assert.match(await show((_, answer) => { answer.meters = []; }), /data-invoices hidden><\/div>/);
});

test('the synchronisation: its hours, a button, what went wrong', async () => {
  const [last, next, button] = ['sensor.last', 'sensor.next', 'button.sync'];
  for (const lang of Object.keys(E.EH_I18N)) {
    const p = panel('home', undefined, lang);
    const kind = daily('2026-12-15', '2026-12-17', (k) => { k.sync = [{ name: 'Home', last, next, button }]; });
    let asked = 0;
    const pressed = [];
    p._hass.callWS = async () => { asked += 1; return { today: '2026-12-17', kinds: [kind] }; };
    p._hass.callService = async (...args) => { pressed.push(args.slice(0, 3)); };
    const say = (attributes = {}) => { p._hass.states = { [last]: { state: '2026-12-17T09:05:00+00:00', attributes }, [next]: { state: '2026-12-17T15:05:00+00:00', attributes: {} }, [button]: { state: 'unknown', attributes: {} } }; };
    const show = () => { const html = render(p, 'meters'); clean(html, lang); assert.doesNotMatch(html, />st\.\w+/); return html; };
    await E.ehLoadStats(p);
    // A user kept from the entities sees neither the hours nor the button.
    assert.doesNotMatch(show(), /<button\b[^>]*\bdata-stat-sync=/);
    say();
    assert.match(show(), /data-stat-sync="button\.sync" title="[^"]+">/);
    await E.ehSyncMeter(p, button);
    assert.equal(JSON.stringify(pressed), JSON.stringify([['button', 'press', { entity_id: button }]]));
    assert.equal(asked, 2);
    p._hass.callService = async () => { throw new Error('Wait 20 s'); };
    await E.ehSyncMeter(p, button);
    assert.equal(asked, 2);
    assert.match(show(), /Wait 20 s/);
    p._stats.syncError = null;
    say({ sync_status: 'reauth' });
    assert.match(show(), /data-stat-sync="button\.sync" title="[^"]+" disabled>/);
    say({ sync_status: 'ok', manual_available_at: new Date(Date.now() + 6e4).toISOString() });
    assert.match(show(), / disabled>/);
    if (lang === 'en') {
      assert.match(show(), /Last sync: .*Next sync: .*Possible again: /);
      say({ sync_status: 'failed' });
      assert.match(show(), /The last sync failed\./);
    }
  }
});

test('the statistics and the bills refused while Energy Hub starts are asked again with the next snapshot', async () => {
  for (const [load, state, tab, answer] of [[E.ehLoadStats, '_stats', 'meters', meterDays], [E.ehLoadInvoices, '_invoices', 'budget', bills]]) {
    const p = panel('home');
    let calls = 0;
    let ready = false;
    p._tab = tab;
    p._softRender = () => {};
    p._hass.user = { is_admin: true };
    p._hass.callWS = async () => { calls += 1; if (!ready) throw new Error('Energy Hub is not loaded'); return structuredClone(answer); };
    await load(p);
    await load(p);
    assert.equal(calls, 1, 'once for each snapshot');
    assert.equal(p[state].error, 'Energy Hub is not loaded');
    ready = true;
    p._data.generated = p._data.generated.replace(/:\d\d(?=[.+Z-]|$)/, ':59');
    await load(p);
    await load(p);
    assert.equal(calls, 2);
    assert.equal(p[state].error, null);
  }
});

test('the electric history says nothing of the days before the ones kept', () => {
  const p = panel('home');
  Object.assign(p, { _mcSpan: 'month', _mcBack: 1 });
  const html = render(p, 'meters').split('mc-electricity">')[1].split('</section>')[0];
  assert.doesNotMatch(html, /No reading/);
  assert.match(html, /mc-change">Incomplete/);
  // A day missing among the ones kept still shows.
  const holed = panel('home', (d) => { d.home.periods['30d'].splice(20, 1); });
  holed._mcSpan = 'month';
  assert.match(render(holed, 'meters').split('mc-electricity">')[1].split('</section>')[0], /No reading/);
});

test('the totals of the supplier come from the snapshot, beside the sum of its days', () => {
  const p = panel('home', (d) => { d.home.meters.find((m) => m.kind === 'water').supplier = { name: '<b>Water Co', month: 4.2, year: 98.4, cost: 18.5 }; });
  // Before the days are answered, there is nothing to compare.
  assert.doesNotMatch(render(p, 'meters'), /class="mc-audit"/);
  p._stats = { span: 'week', back: { week: 0, month: 0, year: 0 }, answer: structuredClone(meterDays) };
  const html = render(p, 'meters');
  clean(html, 'meters');
  assert.match(html, /class="mc-audit"/);
  assert.ok(html.includes('&lt;b&gt;Water Co') && !html.includes('<b>Water Co'));
  assert.match(html, /Sum of the readings/);
  assert.match(html, /Estimated cost<\/div><b>€18\.50/);
});

test('the readings of the charts are in the page drawn, not filled in afterwards: its height would change', () => {
  const p = panel('solar', (d) => { d.batteries.items = d.batteries.items.slice(0, 1); });
  assert.match(render(p, 'batteries'), /<output class="bt-read">\d+:\d\d · [^<]+<\/output>/);
  assert.match(render(p, 'batteries'), /class="bt-pointer" transform="translate\([\d.]+ 0\)"/);
  assert.match(render(p, 'production'), /class="pv-pointer" transform="translate\([\d.]+ 0\)"/);
  const home = panel('home');
  const pressed = () => render(home, 'consumption').match(/<button data-slot="\d+"[^>]*tabindex="0" aria-pressed="true"/g);
  assert.equal(pressed().length, 1);
  assert.doesNotMatch(render(home, 'consumption'), /role="status"><span><\/span>/);
  // The hour chosen stays chosen at the next drawing.
  home._coSlot = home._coHours[3].key;
  assert.match(pressed()[0], /data-slot="3"/);
  assert.match(render(home, 'budget'), /class="selected" data-bd-x/);
});

test('the banner folds once the height it loses is scrolled past, and gives that height back below it', () => {
  const p = panel('home');
  let onScroll;
  const scroll = { scrollTop: 0, scrollTo() {}, addEventListener: (_type, run) => { onScroll = run; } };
  p.shadowRoot = { innerHTML: '', activeElement: null, querySelector: (q) => (q === '.scroll' ? scroll : null), querySelectorAll: () => [] };
  render(p, 'planner');
  const at = (top) => { scroll.scrollTop = top; onScroll(); return p._collapsed; };
  assert.deepEqual([30, 46, 47, 40, 39, 38, 45].map(at), [false, false, true, true, true, false, false]);
  p.hasAttribute = (name) => name === 'ph-tall';
  assert.deepEqual([47, 75, 67, 66].map(at), [false, true, true, false]);
  // The page keeps its length: what the folded banner loses is its margin
  const css = p._drawn;
  assert.match(css, /\.banner\{[^}]*height:90px;[^}]*transition:height \.2s,margin-bottom \.2s/);
  assert.match(css, /\.banner\.collapsed\{height:52px;margin-bottom:38px/);
  assert.match(css, /not\(\.collapsed\)\{height:calc\(118px[^}]*\}\s*:host\(\[ph-tall\]\) \.banner\.collapsed\{margin-bottom:66px\}/);
});

test('the sub-tabs are the same row of pills, first in the page, on every view that has some', () => {
  const first = /<main[^>]*>(?:<div class="subbar">)?<nav class="subtabs" aria-label="[^"]+">(.*?)<\/nav>/s;
  const views = [['solar', 'finances', '_budgetView', ['month', 'contracts', 'simulator']], ['home', 'budget', '_budgetView', ['month', 'report', 'simulator']],
    ['home', 'usages', '_usesView', ['journal', 'machines']],
    ['solar', 'settings', '_sub', ['modules', 'sources', 'installation', 'tariffs', 'alerts', 'yaml']]];
  for (const [kind, tab, key, subs] of views) {
    const p = panel(kind);
    p._hass.user = { is_admin: true };
    p._usages = structuredClone(usages);
    for (const sub of subs) {
      p[key] = sub;
      const html = render(p, tab);
      const nav = html.match(first)?.[1];
      assert.ok(nav, `${tab} ${sub}`);
      assert.equal(html.match(/class="subtabs"/g).length, 1, `${tab} ${sub}`);
      assert.equal(nav.match(/class="subtab/g).length, subs.length, `${tab} ${sub}`);
      assert.match(nav, new RegExp(`class="subtab on" data-[a-z]+="${sub}"`));
      assert.equal(nav.match(/<svg/g).length, subs.length);
    }
  }
});

test('the flow without solar: a link per consumer in its colour, and the compact house without a solar node', () => {
  const p = panel('home');
  const wide = render(p, 'overview').split('class="flow-portrait"')[0];
  const cards = wide.match(/class="node cnode"/g).length;
  assert.ok(cards > 1);
  assert.equal(new Set([...wide.matchAll(/d="(M\d+ 72 C[^"]+ 108)"/g)].map((m) => m[1])).size, cards);
  p._settings = { ...p._settings, flow_view: 'compact' };
  const fromSetting = render(p, 'overview');
  assert.match(fromSetting, /class="ui-flow no-pv"/);
  assert.match(fromSetting, /class="ui-house"/);
  p._uiCompact = true;
  const compact = render(p, 'overview');
  assert.match(compact, /class="ui-flow no-pv"/);
  assert.doesNotMatch(compact, /ui-node ui-pv|class="ui-fval ui-fval-pv-(?:home|batt)/);
  assert.match(compact, /class="ui-node ui-grid"/);
  assert.match(compact, /ui-fval-grid"[^>]*aria-label="Grid → Home: 1\.2 kW"><span[^>]*>←<\/span>1\.2 kW/);
  p._data.batteries = { fleet: { soc: 62 }, items: [{ power_kw: -0.65 }] };
  p._data.live.battery_kw = -0.65;
  const withBattery = render(p, 'overview');
  assert.doesNotMatch(withBattery, /class="ui-fval ui-fval-pv-(?:home|batt)/);
  assert.match(withBattery, /ui-fval-batt"[^>]*aria-label="Battery → Home: 650 W"><span[^>]*>→<\/span>650 W/);
});

test('what uses electricity: the solar share, and the devices inside a consumer on a press (#159)', () => {
  const rows = [
    { key: 'kitchen', kind: 'other', name: 'Kitchen', kwh: 4, eur: 0.6, share: 0.8, solar_share: 0.42, inside: [{ name: '<b>Oven</b>', kwh: 1.5, eur: 0.2, solar_share: 0.3 }] },
    { key: 'pump', kind: 'other', name: 'Pump', kwh: 1, eur: 0.2, share: 0.2, solar_share: 0 },
  ];
  const p = panel('home', (d) => { d.home.ranking = { today: rows }; });
  const closed = render(p, 'consumption');
  assert.match(closed, /title="42 % solar"/);
  assert.equal((closed.match(/data-co-inside="/g) || []).length, 1, 'only a consumer with devices opens');
  assert.match(closed, /data-co-inside="kitchen" aria-expanded="false" aria-label="Devices inside Kitchen"/);
  assert.doesNotMatch(closed, /class="co-inside"/);
  p._coInside = new Set(['kitchen']);
  const open = render(p, 'consumption');
  assert.match(open, /aria-expanded="true"/);
  assert.match(open, /class="co-inside".*&lt;b&gt;Oven&lt;\/b&gt;.*1\.5 kWh/s);
  assert.doesNotMatch(open, /<b>Oven/);
  // Keyed: opening a line leaves the ones below as they are.
  assert.deepEqual([...open.matchAll(/class="co-(?:item|inside)" data-key="([^"]+)"/g)].map((m) => m[1]), ['kitchen', 'in:kitchen', 'pump']);
  // Everything from the grid: no share of 0 % on each line.
  for (const r of rows) r.solar_share = 0;
  assert.doesNotMatch(render(p, 'consumption'), /class="csun"/);
});

test('two meters in a row: the electricity by meter, each at its price (#160)', () => {
  assert.doesNotMatch(render(panel('home'), 'meters'), /class="mc-parts"/);
  const p = panel('home', (d) => {
    d.home.meters.find((m) => m.kind === 'electricity').parts = [
      { key: 'home', today: 7.9, month: 271.4, eur: 77.21, price: 0.2845 },
      { key: 'after', today: 4.5, month: 164.9, eur: null, price: null },
      { key: 'export', today: 3.2, month: 96, eur: -7.68, price: 0.08 },
    ];
  });
  const table = render(p, 'meters').match(/<table class="mc-parts">.*?<\/table>/s)[0];
  assert.equal((table.match(/<tr>/g) || []).length, 4);
  assert.match(table, /Home meter.*€0\.2845\/kWh.*271 kWh.*€77\.21/s);
  assert.match(table, /Controllable loads.*165 kWh<\/td><td><b>–/s);
  assert.match(table, /€0\.0800\/kWh/);
  assert.doesNotMatch(table, /undefined|null|NaN|Average/);
});

test('two meters in a row: the price of now, and the average of the month when it is another one (#172)', () => {
  const p = panel('home', (d) => {
    d.home.meters.find((m) => m.kind === 'electricity').parts = [
      { key: 'home', today: 5.1, month: 438, eur: 124.09, price: 0.2845 },
      { key: 'after', today: 20, month: 822, eur: 231.19, price: 0.2181, price_to: 0.24, average: 0.2811 },
    ];
  });
  const table = render(p, 'meters').match(/<table class="mc-parts">.*?<\/table>/s)[0];
  assert.match(table, /Controllable loads<div class="hint">€0\.2181 – €0\.2400\/kWh<\/div><\/th>/);
  assert.match(table, /€231\.19<\/b><div class="hint">Average €0\.2811\/kWh<\/div>/);
  assert.equal(table.match(/Average/g).length, 1);
});

test('Contracts: a card each, over the year or the month, in Finances and in Budget (#186)', () => {
  const contracts = fixtures.solar.snapshot.contracts;
  const p = panel('solar');
  assert.match(render(p, 'finances'), /data-budget="contracts"/);
  p._budgetView = 'contracts';
  let html = render(p, 'finances');
  clean(html, 'year');
  assert.equal(html.match(/class="box ct-card"/g).length, contracts.items.length);
  assert.equal(html.match(/class="ct-year"/g).length, 3);
  for (const text of ['Separate meter', '€31 to receive', 'At the end of the year', 'Instalment €65', 'EV charger']) assert.ok(html.includes(text), text);
  p._contractPeriod = 'month';
  html = render(p, 'finances');
  clean(html, 'month');
  assert.doesNotMatch(html, /class="ct-year"/);
  for (const text of ['€45 below', '€12 above', 'Expected at month end']) assert.ok(html.includes(text), text);
  // The same view in the Budget of a home without solar, in every language
  for (const lang of Object.keys(E.EH_I18N)) {
    for (const period of ['year', 'month']) {
      const home = panel('home', (d) => { d.contracts = structuredClone(contracts); }, lang);
      home._budgetView = 'contracts';
      home._contractPeriod = period;
      clean(render(home, 'budget'), `${lang} ${period}`);
    }
  }
  // Something to pay, days unknown, no instalment, and a name that is not markup
  const [item, , sold] = structuredClone(contracts.items);
  Object.assign(item.year, { balance: -120, expected: null, missing: 12, uses: [{ key: 'x', name: '<img src=x>', eur: 5 }] });
  Object.assign(sold, { instalment: null });
  Object.assign(sold.year, { paid: null, balance: null, expected: null });
  const odd = panel('solar', (d) => { d.contracts = { ...contracts, items: [item, sold], balance: -120, expected: null }; });
  odd._budgetView = 'contracts';
  html = render(odd, 'finances');
  clean(html, 'odd');
  for (const text of ['€120 to pay', 'Days without a reading: 12', 'No instalment set']) assert.ok(html.includes(text), text);
  assert.doesNotMatch(html, /<img src=x>/);
  // Years of their own: the dates on each card
  const apart = panel('solar', (d) => {
    Object.assign(d.contracts, { balance: null, expected: null });
    Object.assign(d.contracts.items[2].year, { first: '2026-04-01', last: '2027-03-31' });
  });
  apart._budgetView = 'contracts';
  html = render(apart, 'finances');
  clean(html, 'apart');
  assert.equal(html.match(/Jan 1, 2026 – Dec 31, 2026/g).length, 2);
  assert.equal(html.match(/Apr 1, 2026 – Mar 31, 2027/g).length, 1);
  assert.doesNotMatch(html, /So far/);
  // None described: no button, and the view falls back on the tab's own
  const none = panel('solar', (d) => { d.contracts = null; });
  none._budgetView = 'contracts';
  html = render(none, 'finances');
  assert.doesNotMatch(html, /data-budget="contracts"|box ct-card/);
  assert.match(html, /class="subtab on" data-budget="month"/);
});

test('Settings: the contracts saved from the panel, a subscription by month and by year in YAML (#186)', () => {
  const form = (more, draft) => {
    const [p] = admin('home', usages);
    p._settings = settingsOf({ contract_kinds: ['home', 'after_home', 'export'], power_contracts: {}, contract_year_start: [1, 1], ...more });
    p._homeDraft = draft;
    p._sub = 'tariffs';
    return p;
  };
  const message = (more, draft) => JSON.parse(JSON.stringify(E.ehHomeMessage(form(more, draft), 'contracts')));
  const html = render(form({ power_contracts: { home: { subscription: 144, instalment: 50 } }, locked: ['contracts.home'] }), 'settings');
  clean(html, 'form');
  assert.match(html, /data-home="contracts\.home\.sub" value="12"[^>]* disabled/);
  assert.doesNotMatch(html, /data-home="contracts\.after_home\.sub"[^>]* disabled/);
  assert.match(html, /data-home-save="contracts"/);
  const typed = { 'contracts.home.sub': '12,50', 'contracts.home.instalment': '50', 'contracts.export.instalment': '25' };
  assert.deepEqual(message({}, typed), { contracts: { home: { subscription: 150, instalment: 50 }, export: { instalment: 25 } } });
  assert.deepEqual(message({ locked: ['contracts.home', 'contracts.year_start'] }, typed), { contracts: { export: { instalment: 25 } } });
  assert.deepEqual(message({}, { 'contracts.year_start.month': '4' }), { contracts: { year_start: '04-01' } });
  assert.deepEqual(message({ billing_start_day: 15, contract_year_start: [1, 15] }, {}), { contracts: {} });
  assert.deepEqual(message({ billing_start_day: 15 }, {}), { contracts: { year_start: '01-01' } });
  for (const wrong of [{ 'contracts.year_start.day': '29' }, { 'contracts.year_start.month': '13' }, { 'contracts.year_start.month': '1.5' }]) assert.throws(() => message({}, wrong), /1 to 28/);
});

test('a meter known by its statistics shows its last day published, never a zero', () => {
  const p = panel('home', (d) => {
    Object.assign(d.live, { grid_kw: null, load_kw: null });
    Object.assign(d.home.today, { kwh: null, eur: null, off_share: null, peak_kw: null, peak_at: null });
    d.home.published = { d: '2026-12-15', kwh: 11.4, eur: 2.35 };
    d.home.periods['7d'].at(-1).kwh = null;
    d.home.periods['7d'].at(-1).eur = null;
    delete d.roles.grid_power;
    delete d.roles.grid_import_energy;
  });
  for (const [tab] of E.EH_HOME_TABS) clean(render(p, tab), tab);
  const overview = render(p, 'overview');
  assert.match(overview, /Read on (15 Dec|Dec 15)/);
  assert.match(overview, /2\.35/);
  assert.doesNotMatch(overview, />0 V?[AW]</);
  // The header too, the short line of a phone included.
  const head = E.ehHeaderState(p, p._data);
  assert.deepEqual([head.pill, ...head.brief, ...head.sub].filter((x) => String(x).includes('–')), []);
  assert.match(render(p, 'consumption'), /Read on (15 Dec|Dec 15)/);
});
