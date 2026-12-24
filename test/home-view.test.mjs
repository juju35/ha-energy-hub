// The view of a home without solar panels and the illustrated header, rendered to strings from the demo snapshots.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

process.env.TZ = 'Europe/Paris';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const source = read('../custom_components/energy_hub/frontend/energy-hub-panel.js');
const fixtures = { home: JSON.parse(read('./fixtures/demo-home.json')), solar: JSON.parse(read('./fixtures/demo.json')) };

const context = {
  HTMLElement: class {
    attachShadow() {
      const scroll = { scrollTop: 0, addEventListener() {} };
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
vm.runInContext(`${source}\nthis.e = { EH_I18N, EH_ICONS, EH_HOME_TABS, EH_TABS, EnergyHubPanel, ehHeaderState, ehSceneModel, ehSceneDrawing };`, context);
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
  assert.deepEqual(tabs(render(panel('home'), 'overview')), ['overview', 'consumption', 'budget', 'meters', 'settings']);
  const battery = panel('home', (d) => {
    d.batteries = structuredClone(fixtures.solar.snapshot.batteries);
    d.live.battery_kw = 0.5;
  });
  assert.ok(tabs(render(battery, 'overview')).includes('batteries'));
  clean(render(battery, 'overview'), 'battery');
  assert.deepEqual(tabs(render(panel('solar'), 'overview')), ['overview', 'production', 'batteries', 'losses', 'finances', 'settings']);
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
  assert.doesNotMatch(render(p, 'settings'), /data-sub="modules"/);
  p._hass.user = { is_admin: true };
  p._sub = 'modules';
  const form = render(p, 'settings');
  assert.equal(form.match(/data-module="/g).length, 7);
  assert.match(form, /data-module="meters" checked/);
  p._data.panel_modules = [];
  assert.doesNotMatch(render(p, 'meters'), /data-tab="meters"/);
  assert.equal(p._tab, 'overview');
  delete p._data.panel_modules;
  assert.match(render(p, 'overview'), /data-tab="losses"/);
});

const unknown = (d) => {
  Object.assign(d.home.tariff, { known: false, price: null, off: null, color: null, bands: [], next: null, next_off: null, tomorrow: null });
  Object.assign(d.home, { month: null, offer: null, advice: null, ecowatt: null, eur_per_hour: null, savings: [] });
  d.home.today.eur = null;
  d.home.standby.eur_month = null;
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
  // Overview and Settings share the base scene; the four others have their own
  assert.equal(new Set(tabs).size, 5);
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
  for (const k of Object.keys(K)) assert.ok(solar.includes(K[k]), k);
});
