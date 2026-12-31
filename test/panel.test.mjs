// Unit tests for the panel: the panel file is evaluated with stubs and each tab is rendered to a string from the demo
// snapshot (test/fixtures/demo.json, written by the integration's demo plant), no browser needed.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

process.env.TZ = 'Europe/Paris';

const source = readFileSync(new URL('../custom_components/energy_hub/frontend/energy-hub-panel.js', import.meta.url), 'utf8');
const { snapshot, settings } = JSON.parse(readFileSync(new URL('./fixtures/demo.json', import.meta.url), 'utf8'));

class FakeElement {
  attachShadow() {
    this.shadowRoot = { innerHTML: '', querySelector: () => null, querySelectorAll: () => [] };
    return this.shadowRoot;
  }
}

const context = {
  HTMLElement: FakeElement,
  customElements: { get: () => true, define() {} },
  location: { search: '', href: 'http://ha.local/energy-hub' },
  history: { replaceState() {} },
  URL,
  URLSearchParams,
  console,
  Date,
  Intl,
  setTimeout,
};
vm.createContext(context);
vm.runInContext(`${source}\nthis.e = { ehEsc, ehIcon, EH_I18N, EH_ICONS, EH_LANGS, EH_TABS, EnergyHubPanel, ENERGY_HUB_PANEL_VERSION, ehHoldScroll };`, context);
const E = context.e;
// The language files the panel fetches, loaded up front
const I18N_DIR = new URL('../custom_components/energy_hub/frontend/i18n/', import.meta.url);
const FILES = readdirSync(I18N_DIR).filter((f) => f.endsWith('.json'));
for (const f of FILES) E.EH_I18N[f.slice(0, -5)] = JSON.parse(readFileSync(new URL(f, I18N_DIR), 'utf8'));

function panel(lang = 'en', data = snapshot) {
  const p = new E.EnergyHubPanel();
  p._hass = { locale: { language: lang }, themes: { darkMode: false } };
  p._data = structuredClone(data);
  p._settings = settings;
  return p;
}

test('module cards compare live readings without inventing cell data or missing values', () => {
  const p = panel();
  const modules = [
    { name: '<one>', soc: 0, power_kw: -0.125, temperature: 22, min_v: 3.32, max_v: 3.34, spread_mv: 20 },
    { name: 'two', temperature: 24, spread_mv: 10 },
    { name: 'offline', temperature: null, spread_mv: null },
  ];
  const html = p._modules({ modules });
  assert.match(html, /&lt;one&gt;/);
  assert.match(html, /−125 W/);
  assert.match(html, /3\.320 V.*3\.340 V/);
  assert.match(html, /20 mV \(Max\)/);
  assert.match(html, /24\.0 °C \(Max\)/);
  assert.doesNotMatch(html, /10 mV \(Max\)|22\.0 °C \(Max\)|null|NaN|undefined/);
  assert.doesNotMatch(p._modules({ modules: [modules[0], modules[0]] }), /\(Max\)/);
});

test('the version matches the manifest', () => {
  const manifest = JSON.parse(readFileSync(new URL('../custom_components/energy_hub/manifest.json', import.meta.url), 'utf8'));
  assert.equal(E.ENERGY_HUB_PANEL_VERSION, manifest.version);
});

test('ehEsc escapes HTML', () => {
  assert.equal(E.ehEsc('<b a="1">\'&'), '&lt;b a=&quot;1&quot;&gt;&#39;&amp;');
  assert.equal(E.ehEsc(null), '');
});

test('every icon used is embedded', () => {
  const used = new Set([...source.matchAll(/ehIcon\('([a-z0-9-]+)'/g)].map((m) => m[1]));
  for (const [, icon] of E.EH_TABS) used.add(icon);
  for (const name of used) assert.ok(E.EH_ICONS[name], name);
});

function flat(o, prefix = '') {
  return Object.entries(o).flatMap(([k, v]) => (v && typeof v === 'object' && !Array.isArray(v) ? flat(v, `${prefix}${k}.`) : [[`${prefix}${k}`, v]]));
}

test('every language file has the English keys and placeholders', () => {
  assert.deepEqual(FILES.map((f) => f.slice(0, -5)).sort(), [...E.EH_LANGS].sort());
  const en = Object.fromEntries(flat(E.EH_I18N.en));
  const ph = (v) => (Array.isArray(v) ? v.join(' ') : String(v)).match(/\{\w+\}/g)?.sort() ?? [];
  for (const lang of E.EH_LANGS) {
    const other = Object.fromEntries(flat(E.EH_I18N[lang]));
    assert.deepEqual(Object.keys(other).sort(), Object.keys(en).sort(), lang);
    for (const k of Object.keys(en)) {
      assert.deepEqual(ph(other[k]), ph(en[k]), `${lang}.${k}`);
      if (Array.isArray(en[k])) assert.equal(other[k].length, en[k].length, `${lang}.${k}`);
    }
  }
});

test('language of Home Assistant: regional and script variants', () => {
  const p = new E.EnergyHubPanel();
  for (const [ha, lang] of [['fr-FR', 'fr'], ['pt-BR', 'pt'], ['sr-Latn', 'sr-Latn'], ['sr', 'sr'], ['xx', 'en']]) {
    p._hass = { locale: { language: ha } };
    assert.equal(p._lang, lang, ha);
  }
});

test('every tab renders the demo snapshot, in both languages', () => {
  for (const lang of ['en', ...E.EH_LANGS]) {
    const p = panel(lang);
    // The journal of uses and the Planner have their own tests
    for (const [tab] of E.EH_TABS.filter(([key]) => !['usages', 'planner', 'heating'].includes(key))) {
      p._tab = tab;
      const html = p._header() + { overview: p._overview, production: p._production, batteries: p._batteries, losses: p._losses, finances: p._finances, settings: p._settingsTab }[tab].call(p);
      assert.ok(html.length > 1000, `${lang}/${tab}`);
      assert.ok(!/undefined|NaN/.test(html), `${lang}/${tab}: ${html.match(/.{40}(undefined|NaN).{40}/)?.[0]}`);
    }
  }
});

test('the alerts of the demo are worded', () => {
  const html = panel('en')._alertTiles();
  assert.match(html, /Clipping \d+:\d\d – \d+:\d\d/);
  assert.match(html, /String 2 lagging/);
  assert.match(html, /Shading P15/);
});

test('a battery and its cells', () => {
  const p = panel('en');
  p._battery = 'maison';
  const html = p._batteries();
  assert.match(html, /Cells · 48/);
  assert.match(html, /3 modules × 16 cells/);
  assert.match(html, /threshold 50 mV in \d+ days/);
  assert.match(html, /State of health · 3 years/);
  assert.match(html, /baldot/);
  p._cell = 23;
  assert.match(p._batteries(), /Drifts -?\d/);
  p._battery = 'garage';
  assert.match(p._batteries(), /does not report its cells/);
});

test('periods, events, calendar, bill and settings sub-tabs', () => {
  const p = panel('en');
  for (const period of ['7d', '30d', '12m']) {
    p._period = period;
    assert.ok(!/undefined|NaN/.test(p._curve()), period);
  }
  assert.match(p._events(), /Recurring/);
  assert.match(p._events(), /Resolved/);
  assert.match(p._finances(), /Gains calendar/);
  assert.match(p._finances(), /Without solar/);
  for (const sub of ['sources', 'installation', 'tariffs', 'alerts', 'yaml']) {
    p._sub = sub;
    const html = p._settingsTab();
    assert.ok(!/undefined|NaN/.test(html), `${sub}: ${html.match(/.{40}(undefined|NaN).{40}/)?.[0]}`);
  }
  p._sub = 'installation';
  p._node = 'battery:garage';
  assert.match(p._settingsTab(), /AC-coupled/);
  p._sub = 'sources';
  assert.match(p._settingsTab(), /Attach Balcon BMS to the Balcon battery/);
  assert.match(p._settingsTab(), /Data quality · 24 h/);
});

test('the entities form: detected entity as placeholder, chosen ones as value, a typed draft wins', () => {
  const p = panel();
  p._sub = 'sources';
  let html = p._settingsTab();
  assert.match(html, /data-erole="pv_power"/);
  assert.match(html, /placeholder="sensor\.demo_inverter_input_power"/);
  assert.match(html, /added up/);
  p._data.entities.configured = { grid_power: ['sensor.zlinky_power', 'sensor.meter_power'] };
  html = p._settingsTab();
  assert.match(html, /data-erole="grid_power"[^>]*value="sensor\.zlinky_power, sensor\.meter_power"/);
  p._entDraft = { grid_power: 'sensor.typed' };
  assert.match(p._settingsTab(), /data-erole="grid_power"[^>]*value="sensor\.typed"/);
  assert.deepEqual([...p._unknownEntities('sensor.a, sensor.b')], ['sensor.a', 'sensor.b']);
});

test('break-even moves with the price rise', () => {
  const p = panel('en');
  const slow = p._breakEven(0);
  const fast = p._breakEven(8);
  assert.ok(fast.gain20 > slow.gain20);
  assert.match(slow.sub, /in [\d.]+ years/);
});

test('without batteries nor cost the panel still renders', () => {
  const data = structuredClone(snapshot);
  data.batteries = { items: [], fleet: null, autonomy_h: null };
  data.finances = { ...data.finances, net_cost: null, share_paid: null };
  data.alerts = [];
  const p = panel('en', data);
  assert.ok(p._overview().includes('Solar'));
  assert.ok(p._batteries().includes('none'));
  assert.ok(p._finances().includes('installation: cost:'));
});

test('offer comparator, contract and production reference', () => {
  const p = panel('en');
  const html = p._comparator();
  assert.match(html, /Offer comparator/);
  assert.match(html, /Switching to Tarif Bleu · Heures Creuses would save about/);
  assert.match(html, /your contract/);
  assert.ok(!/undefined|NaN/.test(html));
  p._sub = 'tariffs';
  assert.match(p._settingsTab(), /Tarif Bleu · Tempo/);
  assert.match(p._settingsTab(), /sensor\.demo_tarif_actuel_tempo_9kva_ttc/);
  assert.match(p._reference(), /Solar forecast/);
  assert.match(panel('fr')._comparator(), /Comparateur d&#39;offres/);

  const data = structuredClone(snapshot);
  data.finances.comparator = { ...data.finances.comparator, offers: [], days: 3 };
  assert.match(panel('en', data)._comparator(), /needs 14 days of grid readings \(3 so far\)/);
  // Enough days but no offer at that power (8 kVA, #194): nothing to compare.
  data.finances.comparator = { ...data.finances.comparator, days: 30 };
  assert.equal(panel('en', data)._comparator(), '');
  data.finances.comparator = { ...snapshot.finances.comparator, current: null, grid_stale: true, scale: 2, colors: 100 };
  const unknown = panel('en', data)._comparator();
  assert.match(unknown, /Contract unknown/);
  assert.match(unknown, /more than 7 months old/);
  assert.match(unknown, /scaled to a year/);
});

test('large consumers: nodes under the home, stacked in the curves, their tariffs', () => {
  const p = panel('en');
  const flow = p._flow();
  assert.match(flow, /viewBox="0 0 680 312"/);
  // Each node: its power, and on a smaller line the energy drawn today (#54)
  assert.match(flow, /class="node cnode" title="EV charger · 7\.4 kWh today · 0 % solar">.*?<div class="t3 ckwh">7\.4 kWh <span class="csun" title="0 % solar"><svg.*?<\/svg>0 %<\/span><\/div>/);
  assert.match(flow, /class="node cnode" title="Heat pump · 0\.9 kWh today · \d+ % solar">.*?<div class="t3 ckwh">0\.9 kWh <span class="csun"/);
  p._period = 'today';
  const today = p._curve();
  assert.match(today, /<path d="M[^"]+Z" fill="#D4537E" fill-opacity="\.45"\/>/, 'the EV charger is stacked in the day');
  assert.match(today, /<span class="chip"><span style="width:12px;height:10px;border-radius:2px;background:#D4537E;opacity:\.7"><\/span>EV charger<\/span>/);
  p._period = '7d';
  assert.match(p._curve(), /fill="#D4537E" fill-opacity="\.75"/);
  p._sub = 'tariffs';
  const tariffs = p._settingsTab();
  assert.match(tariffs, /Large consumers/);
  assert.match(tariffs, /EV charger<\/td><td>€0\.1848 \/kWh<\/td><td>own meter/);
  assert.match(tariffs, /Heat pump<\/td><td>contract price<\/td><td>main meter/);
  // Without consumers: the flow keeps its height, no node, no box
  const bare = panel('en', { ...snapshot, consumers: [] });
  assert.match(bare._flow(), /viewBox="0 0 680 228"/);
  assert.doesNotMatch(bare._flow(), /cnode/);
  bare._sub = 'tariffs';
  assert.doesNotMatch(bare._settingsTab(), /Large consumers/);
});

test('Settings, Tariffs: a price held by an entity shows its value and the entity, kept in the YAML to copy (#151)', () => {
  const data = structuredClone(snapshot);
  data.consumers[0].price_entity = 'input_number.wallbox_price';
  const p = panel('en', data);
  p._sub = 'tariffs';
  p._settings = { ...p._settings, tariff: { import: 0.32, export: 0.08, import_entity: 'input_number.house_price', export_entity: 'input_number.feed_in' } };
  data.finances.flat_prices = { import: 0.32, export: 0.08 };
  const html = p._settingsTab();
  assert.match(html, /€0\.0800 \/kWh <code>input_number\.feed_in<\/code>/);
  assert.match(html, /EV charger<\/td><td>€0\.1848 \/kWh <code>input_number\.wallbox_price<\/code>/);
  const yaml = p._snips.join('\n');
  assert.match(yaml, /import: input_number\.house_price\n\s+export: input_number\.feed_in/);
  assert.match(yaml, /import_price: input_number\.wallbox_price/);
  // The helper changes: the next snapshot brings its value, the settings are not read again
  p._data.finances.flat_prices = { import: 0.41, export: 0.02 };
  assert.match(p._settingsTab(), /€0\.0200 \/kWh <code>input_number\.feed_in<\/code>/);
  // Under a contract the flat price is hidden, unless that contract has no price for the power subscribed
  assert.doesNotMatch(p._settingsTab(), /<code>input_number\.house_price<\/code>/);
  p._settings.tariff.flat = true;
  assert.match(p._settingsTab(), /€0\.4100 \/kWh <code>input_number\.house_price<\/code>/);
});

test('Overview: a battery whose power is not read is not said idle (#153)', () => {
  const data = structuredClone(snapshot);
  for (const b of data.batteries.items) b.power_kw = null;
  Object.assign(data.live, { battery_kw: 0 });
  data.batteries.fleet.soc = 15;
  const p = panel('en', data);
  assert.doesNotMatch(p._flow(), /Idle/);
  data.batteries.items[0].power_kw = 0;
  assert.match(panel('en', data)._flow(), /Idle/);
});

test('DC / AC layout: two meters in a row, and between them the consumers that come after the home (#154)', () => {
  const plain = panel('en')._schematic();
  assert.doesNotMatch(plain, /Home meter|Grid meter|after_meter|consumer:|after-home/);
  const data = structuredClone(snapshot);
  data.consumers = ['Heat pump', 'Wallbox', 'Air conditioning'].map((name, i) => ({ ...data.consumers[0], key: `c${i}`, name, power: `sensor.c${i}`, import_price: 0.24, solar_after_home: true }));
  const p = panel('en', data);
  // Nothing is drawn out of the picture, and no box covers another, whatever their number
  const all = data.consumers;
  for (const n of [1, 3, 4, 5, 9]) {
    data.consumers = Array.from({ length: n }, (_, i) => ({ ...all[i % 3], key: `c${i}` }));
    const svg = panel('en', data)._schematic();
    for (const key of ['home', 'after_meter', 'meter', ...data.consumers.map((c) => `consumer:${c.key}`)]) assert.ok(svg.includes(`data-node="${key}"`), key);
    assert.match(svg, /€0\.2400\/kWh/);
    for (const name of ['Home meter', 'Controllable loads', 'Grid meter']) assert.ok(svg.includes(`>${name}<`), `${n}: ${name} is not cut`);
    const height = Number(svg.match(/viewBox="0 0 680 (\d+)"/)[1]);
    const boxes = [...svg.matchAll(/<rect x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)"/g)].map((r) => r.slice(1).map(Number));
    boxes.forEach(([x, y, w, h], i) => {
      assert.ok(x >= 0 && x + w <= 680 && y + h <= height, `${n}: box ${i}`);
      for (const [x2, y2, w2, h2] of boxes.slice(i + 1)) assert.ok(x + w <= x2 || x2 + w2 <= x || y + h <= y2 || y2 + h2 <= y, `${n}: box ${i} is covered`);
    });
  }
  data.consumers = all;
  p._node = 'consumer:c1';
  assert.match(p._nodeDetail(), /Wallbox.*sensor\.c1.*solar after the home/s);
  p._node = 'home';
  const home = () => { const svg = p._schematic(); return svg.slice(svg.indexOf('>Home meter<')).match(/>(computed|measured)</)[1]; };
  p._data.roles = { ...p._data.roles, load_power: undefined };
  assert.match(p._nodeDetail(), /Home meter.*not read/s);
  assert.equal(home(), 'computed');
  // A sensor gives the consumption: measured, and not said unread (#165)
  p._data.roles.load_power = 'sensor.load';
  assert.equal(home(), 'measured');
  assert.match(p._nodeDetail(), /sensor\.load/);
  assert.doesNotMatch(p._nodeDetail(), /not read/);
  // The export limit is no limit of the connection: in the details of the grid, not on its box
  p._data.export_limit_kw = 10;
  assert.doesNotMatch(p._schematic(), /10(\.0)? kW</);
  p._node = 'meter';
  assert.match(p._nodeDetail(), /Export limit · 10(\.0)? kW/);
  p._node = 'after_meter';
  assert.match(p._nodeDetail(), /Controllable loads.*less what the home bought/s);
});

test('a power under 1 kW is told in W, on every view alike (#162)', () => {
  const p = panel('en');
  for (const [kw, text] of [[0, '0 W'], [0.0004, '0 W'], [0.096, '96 W'], [-0.42, '420 W'], [0.9994, '999 W'], [0.9996, '1.0 kW'], [1.26, '1.3 kW'], [9.96, '10.0 kW'], [12.4, '12 kW'], [null, '–'], [undefined, '–'], [Number.NaN, '–']]) assert.equal(p._kw(kw), text, String(kw));
  assert.equal(panel('de')._kw(1.26), '1,3 kW');
  Object.assign(p._data.live, { load_kw: 0.4, grid_kw: 0.13, pv_kw: 0, battery_kw: 0 });
  assert.match(p._flow(), />400 W</);
  assert.doesNotMatch(p._flow(), />0\.\d kW(?!h)/);
});

test('DC / AC layout: the price of the home on its meter, when it is known (#165)', () => {
  const data = structuredClone(snapshot);
  data.consumers = [{ ...data.consumers[0], key: 'hp', import_price: 0.2181, solar_after_home: true }];
  data.finances.import_price = 0.2845;
  data.finances.comparator.contract = null;
  const p = panel('en', data);
  p._settings = { ...settings, tariff: { ...settings.tariff, own_price: true } };
  const svg = p._schematic();
  const home = svg.slice(svg.indexOf('data-node="home"'), svg.indexOf('data-node="after_meter"'));
  assert.match(home, />Home meter<.*>(measured|computed)<.*>€0\.2845\/kWh</);
  assert.equal(svg.match(/0\.2845/g).length, 1, 'not on the other meters');
  // The default price is not the user's
  p._settings = settings;
  assert.doesNotMatch(p._schematic(), /0\.2845/);
  // One meter: as before
  assert.doesNotMatch(panel('en')._schematic(), /\/kWh/);
});

test('Tariffs: a price of one\'s own shows no contract to set, no assumed power nor hours (#168)', () => {
  const data = structuredClone(snapshot);
  Object.assign(data.finances.comparator, { contract: null, contract_source: null, kva: 6, kva_assumed: true, offpeak_assumed: true });
  data.roles.tariff_price = 'input_number.house_price';
  data.roles.tariff_color = null;
  const p = panel('en', data);
  p._settings = { ...settings, tariff: { ...settings.tariff, own_price: true } };
  const box = () => { const html = p._setTariffs(); return html.slice(html.indexOf('>Contract</h3>'), html.indexOf('>Tariff</h3>')); };
  assert.ok(box().length > 50, 'the box is found');
  assert.match(box(), /Own price, no contract to follow.*input_number\.house_price/s);
  assert.doesNotMatch(box(), /kVA|22:00|by default|Contract unknown|contract: hphc/);
  // A power the user gave stays
  Object.assign(p._data.finances.comparator, { kva: 35, kva_assumed: false });
  assert.match(box(), /35 kVA/);
  // Without any price, what to do is still said
  p._settings = settings;
  assert.match(box(), /Contract unknown.*22:00-06:00/s);
});

test('the production tab lists every declared string, with its friendly name', () => {
  const names = ['Toit sud', 'Toit nord', 'Garage', 'Balcon', 'Pergola', 'Abri bois'];
  const data = structuredClone(snapshot);
  data.production.strings = names.map((name, i) => ({
    name,
    kw: 2.5 - i * 0.2,
    kwh: 12 - i,
    relative: i === 0 ? 1.19 : 0.9,
    lagging_days: i === 1 ? 6 : 0,
    kwp: 3.2,
    tilt: 30,
    azimuth: 180,
    count_in_total: true,
  }));
  const html = panel('en', data)._production();
  for (const name of names) assert.match(html, new RegExp(`<b>${name}</b>`), `${name} is shown`);
  assert.equal(html.match(/class="barrow srow"/g).length, names.length, 'no cap on the number of strings');
  assert.match(html, /3\.20 kWp/);
  assert.match(html, /30° \/ 180°/);
  assert.match(html, /6 d behind its peers/);
  // An engine that does not send kwp/tilt/azimuth yet still renders, with no meta line
  data.production.strings = [{ name: 'String 1', kw: 1.2, kwh: 3.4 }];
  const legacy = panel('en', data)._production();
  assert.match(legacy, /<b>String 1<\/b>/);
  assert.equal(legacy.match(/<b>String 1<\/b>.*?<\/div>/)[0].includes('kWp'), false);
});

test('without declared strings the box keeps a clean empty state', () => {
  const data = structuredClone(snapshot);
  data.production.strings = [];
  const html = panel('en', data)._production();
  assert.match(html, /No string declared/);
  assert.doesNotMatch(html, /class="barrow srow"/);
});

// Objects built inside the panel come from the vm realm: compare plain JSON copies.
const plain = (v) => JSON.parse(JSON.stringify(v));


test('the install payload: numbers, optional fields, blank rows dropped, nameless rows named', () => {
  const p = panel('en');
  const payload = p._instPayload({
    planes: [{ kwp: '3.2', tilt: '', azimuth: '180' }, { kwp: '', tilt: null, azimuth: '' }],
    strings: [
      { name: ' Toit sud ', kwp: '3.2', tilt: '30', azimuth: '180', power: 'sensor.toit_sud', voltage: '', current: '', count_in_total: true },
      { name: '', kwp: '', tilt: '', power: ' ' },
      { name: 'Garage', kwp: '', voltage: 'sensor.g_v', current: 'sensor.g_i', count_in_total: false },
      { name: '', kwp: '1,5', azimuth: '90' },
    ],
  });
  assert.deepEqual(plain(payload), {
    planes: [{ kwp: 3.2, azimuth: 180 }],
    strings: [
      { name: 'Toit sud', kwp: 3.2, tilt: 30, azimuth: 180, power: 'sensor.toit_sud', count_in_total: true },
      { name: 'Garage', voltage: 'sensor.g_v', current: 'sensor.g_i', count_in_total: false },
      // #46: a row filled in without a name is kept under a default name, a comma decimal is read.
      { name: 'String 4', kwp: 1.5, azimuth: 90 },
    ],
  });
  assert.deepEqual(plain(p._instPayload({ panels: [{ name: '', power: 'sensor.p1' }] })), { panels: [{ name: 'Panel 1', power: 'sensor.p1' }] });
  // An empty list is sent so the backend can remove the key; absent groups are omitted.
  assert.deepEqual(plain(p._instPayload({ strings: [] })), { strings: [] });
});

test('a unit only detected by the profile is never written back as a declaration', () => {
  const p = panel('en');
  const detected = { name: 'Inverter 1', power: 'sensor.fsp_sn_current_active_power', count_in_total: true, declared: false };
  assert.deepEqual(plain(p._instPayload({ strings: [detected] })), { strings: [] });
  detected._edited = true;
  assert.deepEqual(plain(p._instPayload({ strings: [detected] })), {
    strings: [{ name: 'Inverter 1', power: 'sensor.fsp_sn_current_active_power', count_in_total: true }],
  });
});

test('the units the profile detects are shown apart from the rows, and a removal ignores their entities', () => {
  const p = panel('en');
  p._sub = 'sources';
  const detected = [
    { name: 'String 1', power: 'sensor.dc_1', voltage: 'sensor.v_1', current: 'sensor.a_1', declared: false },
    { name: 'String 2', power: 'sensor.dc_2', voltage: 'sensor.v_2', current: 'sensor.a_2', declared: false },
  ];
  p._settings = { ...settings, strings: [], panels: [], detected_strings: detected, detected_panels: [] };
  const html = p._settingsTab();
  assert.match(html, /class="detstrip"/, 'listed apart from the rows');
  assert.ok(html.includes('String 1') && html.includes('String 2'));
  assert.equal(p._instRows('strings').length, 0, 'detected units are not rows of the tab');
  assert.doesNotMatch(html, /<div class="subhead">Strings <span class="t3">2</, 'the row count stays at zero');

  const btn = {
    dataset: { action: 'unit-ignore', ukind: 'strings', udi: '0' },
    disabled: false,
    textContent: '',
    title: '',
    addEventListener: (_type, fn) => {
      btn.fire = fn;
    },
  };
  p._render = () => {};
  p.shadowRoot = {
    activeElement: null,
    querySelector: () => null,
    querySelectorAll: (sel) => (sel === '[data-action="unit-ignore"]' ? [btn] : []),
  };
  p._bind();
  btn.fire({ currentTarget: btn });
  assert.deepEqual(plain(p._instDraft.ignore), ['sensor.dc_1', 'sensor.v_1', 'sensor.a_1']);
  assert.deepEqual(plain(p._instPayload({ strings: [], ignore: p._instDraft.ignore })).ignore, ['sensor.dc_1', 'sensor.v_1', 'sensor.a_1']);
  // Ignored: it leaves the strip, the others stay.
  const after = p._settingsTab();
  assert.ok(!after.includes('String 1') && after.includes('String 2'));
});

test('an unset count_in_total stays unset and is shown as the coordinator counts it', () => {
  const p = panel('en');
  const unset = { name: 'MPPT 1', power: 'sensor.mppt_1', count_in_total: null, _edited: true };
  // Not written: the backend keeps the 1.9.0 behaviour (inside the meter, or in the units' sum without one).
  assert.deepEqual(plain(p._instPayload({ strings: [unset] })), { strings: [{ name: 'MPPT 1', power: 'sensor.mppt_1' }] });
  p._settings = { ...settings, pv_metered: true };
  assert.equal(p._countsInTotal(unset), false, 'not added on top of a pv_power meter');
  p._settings = { ...settings, pv_metered: false };
  assert.equal(p._countsInTotal(unset), true, 'the units are the total without a meter');
  assert.equal(p._countsInTotal({ count_in_total: false }), false);
  p._settings = { ...settings, pv_metered: true };
  assert.equal(p._countsInTotal({ count_in_total: true }), true);
});

test('the azimuth boxes take the 0-360° convention the backend validates', () => {
  const p = panel('en');
  p._sub = 'sources';
  p._settings = { ...settings, planes: [{ kwp: 3, tilt: 30, azimuth: 180 }], strings: [{ name: 'Est', azimuth: 90 }] };
  const html = p._settingsTab();
  assert.doesNotMatch(html, /min="-180"/);
  assert.ok(html.match(/min="0" max="360"/g).length >= 2);
});

test('saving "Panels & strings" sends energy_hub/set_installation', async () => {
  const p = panel('en');
  p._sub = 'sources';
  p._settingsTab();
  p._instRows('strings').length = 0; // the demo settings carry detected rows: start from a clean draft
  p._instRows('strings').push({ name: 'Toit sud', kwp: '3.2', tilt: '30', azimuth: '180', power: 'sensor.toit_sud', voltage: '', current: '', count_in_total: true });
  p._instRows('strings').push({ name: '  ', kwp: '', power: '' });
  const calls = [];
  p._hass.callWS = async (msg) => {
    calls.push(msg);
  };
  p._resubscribe = async () => {};
  p._render = () => {};
  const btn = {
    disabled: false,
    textContent: '',
    title: '',
    addEventListener: (_type, fn) => {
      btn.fire = fn;
    },
  };
  p.shadowRoot = {
    activeElement: null,
    querySelector: () => null,
    querySelectorAll: (sel) => (sel === '[data-action="save-installation"]' ? [btn] : []),
  };
  p._bind();
  btn.fire({ currentTarget: btn });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(calls.length, 1);
  assert.equal(calls[0].type, 'energy_hub/set_installation');
  assert.deepEqual(plain(calls[0].strings), [{ name: 'Toit sud', kwp: 3.2, tilt: 30, azimuth: 180, power: 'sensor.toit_sud', count_in_total: true }]);
  assert.deepEqual(plain(calls[0].panels), []);
  assert.equal(calls[0].planes, undefined, 'the strings box does not resend the planes');
});

test('the settings hold editable orientation and panels/strings boxes', () => {
  const p = panel('en');
  p._sub = 'sources';
  p._settings = { ...settings, planes: [{ kwp: 3.2, tilt: 30, azimuth: 180 }], strings: [{ name: 'Toit sud', kwp: 3.2 }] };
  const html = p._settingsTab();
  assert.match(html, /data-action="save-planes"/);
  assert.match(html, /data-action="plane-add"/);
  assert.match(html, /data-action="save-installation"/);
  assert.match(html, /data-action="unit-add"/);
  assert.match(html, /data-pfield="kwp"[^>]*value="3.2"/);
  assert.match(html, /data-ufield="name"[^>]*value="Toit sud"/);
  assert.match(html, /data-ufield="count_in_total"/);
  assert.doesNotMatch(html, /energy_hub:\n/, 'the read-only YAML snippet is gone');
});

test('typed rows survive a re-render, a fresh settings payload replaces the draft', () => {
  const p = panel('en');
  p._sub = 'sources';
  p._settingsTab();
  p._instRows('strings').push({ name: 'Toit sud', kwp: '3.2', tilt: '30', azimuth: '180', power: 'sensor.x', voltage: '', current: '', count_in_total: false });
  for (let i = 0; i < 3; i += 1) {
    const html = p._settingsTab();
    assert.match(html, /data-ufield="name"[^>]*value="Toit sud"/);
    assert.match(html, /data-ufield="count_in_total"[^>]*data-ui="\d+"(?![^>]*checked)/);
  }
  // A brand new settings payload (after a reload) is the source of truth again
  p._settings = { ...settings, strings: [{ name: 'Neuf', kwp: 1 }] };
  const fresh = p._settingsTab();
  assert.match(fresh, /value="Neuf"/);
  assert.doesNotMatch(fresh, /value="Toit sud"/);
});

test('every entity input of the settings says its unit', () => {
  const p = panel('en');
  assert.equal(p._unitHint('grid_power'), 'values expressed in W');
  assert.equal(p._unitHint('pv_energy'), 'values expressed in kWh');
  assert.equal(p._unitHint('forecast_energy_today'), 'values expressed in kWh');
  assert.equal(p._unitHint('battery_home.soc'), 'values expressed in %');
  assert.equal(p._unitHint('tariff_price'), `values expressed in ${p._data.currency}/kWh`);
  assert.equal(p._unitHint('irradiance'), 'values expressed in W/m²');
  assert.equal(p._unitHint('weather'), '');
  assert.match(p._unitHint('tariff_color'), /colou?r/i);
  p._sub = 'sources';
  const html = p._settingsTab();
  const inputs = html.match(/<input[^>]*data-erole=/g) || [];
  const hints = html.match(/<i class="uhint">/g) || [];
  assert.ok(inputs.length > 8, `the demo form has ${inputs.length} entity inputs`);
  assert.ok(hints.length >= inputs.length - 2, `${hints.length} hints for ${inputs.length} inputs (the weather and EcoWatt entities have no unit)`);
  const fr = panel('fr');
  assert.equal(fr._unitHint('grid_power'), 'valeurs exprimées en W');
});

test('a deferred render waits for a pressed button to be released (#46)', async () => {
  const p = panel('en');
  let renders = 0;
  p._render = () => {
    renders += 1;
  };
  p.shadowRoot = { activeElement: null };
  p._renderLater = true;
  p._pressing = true; // the Save button is down: the input just lost the focus
  p._deferRender();
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(renders, 0, 'the button is not replaced before its click');
  p._pressing = false;
  p._deferRender();
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(renders, 1);
});

test('a failed save shows its reason next to the button, not only in a tooltip (#51)', async () => {
  const p = panel();
  const appended = [];
  const bar = { querySelector: () => appended[0] || null, append: (el) => appended.push(el) };
  const btn = { disabled: false, textContent: '', title: '', parentElement: bar, ownerDocument: { createElement: () => ({ className: '', textContent: '' }) } };
  const reason = "value must be at most 1000 for dictionary value @ data['strings'][0]['kwp']";
  await p._saveSetting(btn, () => Promise.reject(new Error(reason)), () => {});
  assert.equal(btn.textContent, 'Failed');
  assert.equal(btn.disabled, false);
  assert.equal(appended.length, 1);
  assert.equal(appended[0].className, 'hint savemsg');
  assert.equal(appended[0].textContent, reason);
  // A second failure reuses the same line
  await p._saveSetting(btn, () => Promise.reject(new Error('again')), () => {});
  assert.equal(appended.length, 1);
  assert.equal(appended[0].textContent, 'again');
});

const SOLAR_BATT = 'M250 43 C170 43 120 90 120 156';

test('the battery and the grid trade with the home, not with the solar node (#76)', () => {
  const flow = (live) => panel('en', { ...snapshot, live: { ...snapshot.live, ...live } })._flow();
  const motion = (svg, path) => [...svg.matchAll(new RegExp(`path="${path}" keyPoints="([^"]+)"`, 'g'))].map((m) => m[1]);
  // Importing: grid → home; discharging: battery → home (the paths run from the home outwards, played backwards)
  const imp = flow({ grid_kw: 2.1, battery_kw: -0.8, pv_kw: 0.4, load_kw: 3.3 });
  assert.ok(motion(imp, 'M430 187 L470 187').every((k) => k === '1;0') && motion(imp, 'M430 187 L470 187').length);
  assert.ok(motion(imp, 'M250 187 L210 187').every((k) => k === '1;0') && motion(imp, 'M250 187 L210 187').length);
  // Exporting: home → grid; charging without solar surplus: home → battery
  const exp = flow({ grid_kw: -2.0, battery_kw: 1.0, pv_kw: 0.4, load_kw: 0.4 });
  assert.ok(motion(exp, 'M430 187 L470 187').every((k) => k === '0;1') && motion(exp, 'M430 187 L470 187').length);
  assert.ok(motion(exp, 'M250 187 L210 187').every((k) => k === '0;1') && motion(exp, 'M250 187 L210 187').length);
  // No exchange: the grid link is drawn idle, without moving dots nor a power label
  const idle = flow({ grid_kw: 0, battery_kw: 0 });
  assert.match(idle, /<path d="M430 187 L470 187" fill="none" stroke="var\(--divider-color\)" stroke-width="6"/);
  assert.equal(motion(idle, 'M430 187 L470 187').length, 0);
  // Nothing links the solar node to the grid any more, nor the old solar → battery curve
  assert.doesNotMatch(imp, /M285 46|M395 46/);
  // Discharging: the solar → battery link stays idle
  assert.equal(motion(imp, SOLAR_BATT).length, 0);
  // Short links keep the spacing and the speed of the long ones: fewer dots, shorter duration
  const big = flow({ grid_kw: 3, battery_kw: 0, pv_kw: 3, load_kw: 6 });
  const dots = (path) => [...big.matchAll(new RegExp(`dur="([\\d.]+)s"[^>]*path="${path}"`, 'g'))].map((m) => Number(m[1]));
  assert.equal(dots('M340 72 L340 156').length, 5);
  assert.equal(dots('M430 187 L470 187').length, 2);
  assert.ok(Math.abs(dots('M430 187 L470 187')[0] / dots('M340 72 L340 156')[0] - 40 / 84) < 0.01);
  // Node badges tinted from the node colour (no hard-coded pastel), the home's status line in the theme's OK colour
  assert.match(big, /class="pa" style="background:color-mix\(in srgb, #378ADD 18%, transparent\);color:#378ADD"/);
  assert.match(big, /color:color-mix\(in srgb, var\(--success-color, #43a047\) 75%, var\(--primary-text-color\)\)">\d+ % solar/);
  assert.doesNotMatch(big, /#FAEEDA|#E1F5EE|#EAF3DE|#E6F1FB/);
});

test('the flow gives the energy of the day beside the live power (#54)', () => {
  const flow = panel('en')._flow();
  assert.match(flow, /<div class="t1">Solar<\/div><div class="t2">[^<]*kW<span class="tday" title="20 kWh today">20 kWh<\/span>/);
  assert.match(flow, /<div class="t1">Home<\/div><div class="t2">[^<]*W<span class="tday" title="15 kWh today">15 kWh<\/span>/);
  // Bought and sold, each with its unit and named in a tooltip; arrows follow the drawing (#57)
  assert.match(flow, /<span title="Grid import · 7\.4 kWh today">← 7\.4 kWh<\/span> · <span title="Grid export · 9\.8 kWh today">→ 9\.8 kWh<\/span>/);
});

test('the production chart draws the grid bought and sold (#57)', () => {
  const p = panel('en');
  p._period = 'today';
  const today = p._curve();
  // What is sold is a translucent area below zero (#81): every point of its outline lies under the zero line
  assert.match(today, /fill="#378ADD" fill-opacity="\.18"/);
  assert.match(today, /Grid export<\/span>/);
  const zeroY = Number(today.match(/<line x1="50" x2="630" y1="([\d.]+)" y2="[\d.]+" stroke="var\(--secondary-text-color\)" stroke-width="\.6"\/>/)[1]);
  const sold = today.match(/<path d="([^"]+)" fill="none" stroke="#378ADD" stroke-width="1\.2"\/>/)[1];
  assert.ok([...sold.matchAll(/[ML][\d.]+ ([\d.]+)/g)].every((m) => Number(m[1]) >= zeroY - 0.05));
  assert.ok([...sold.matchAll(/[ML][\d.]+ ([\d.]+)/g)].some((m) => Number(m[1]) > zeroY + 1));
  // The EV charger on its own meter is bought apart: the import line carries it, as the day's import does
  assert.match(today, /stroke="#5F5E5A" stroke-width="1\.4"/);
  assert.match(today, /Grid import<\/span>/);
  for (const period of ['7d', '30d', '12m']) {
    p._period = period;
    const bars = p._curve();
    assert.match(bars, /stroke="#5F5E5A" stroke-width="1\.4"/, period);
    assert.match(bars, /Grid import<\/span>/, period);
    assert.match(bars, / · Grid import [\d.]+ kWh · Grid export [\d.]+ kWh/, period);
  }
  // No point on the axis for a day with nothing sold; a lighter grey on a dark theme
  p._period = '30d';
  p._data.periods['30d'] = p._data.periods['30d'].map((r, i) => (i === 3 ? { ...r, export: 0 } : r));
  const zero = p._curve();
  const blueDots = (zero.match(/<circle [^>]*fill="#378ADD"/g) || []).length;
  assert.equal(blueDots, p._data.periods['30d'].filter((r) => r.export > 0.01).length);
  p._hass = { ...p._hass, themes: { darkMode: true } };
  assert.match(p._curve(), /stroke="#D3D1C7" stroke-width="1\.4"/);
});

test('the History box shows the rebuilt days and its button, hidden in the demo (#71)', () => {
  const demo = panel();
  demo._tab = 'settings';
  demo._sub = 'tariffs';
  assert.ok(!demo._settingsTab().includes('rebuild-history'));
  const data = { ...structuredClone(snapshot), demo: false, history: { days: 740, first: '2024-12-01', recorder_days: 730, rebuilt_at: '2026-12-09T10:00:00+01:00' } };
  const guest = panel('en', data);
  guest._hass.user = { is_admin: false };
  guest._sub = 'tariffs';
  assert.ok(guest._settingsTab().includes('730 days') && !guest._settingsTab().includes('rebuild-history'));
  for (const lang of ['en', 'fr']) {
    const p = panel(lang, data);
    p._hass.user = { is_admin: true };
    p._tab = 'settings';
    p._sub = 'tariffs';
    const html = p._settingsTab();
    assert.ok(html.includes('data-action="rebuild-history"'));
    assert.ok(html.includes(lang === 'fr' ? '730 jours' : '730 days'));
    assert.ok(html.includes(lang === 'fr' ? 'Reconstruire depuis le recorder' : 'Rebuild from the recorder'));
  }
});

test('the solar surplus charges the battery straight from the solar node (#76)', () => {
  const flow = (live) => panel('en', { ...snapshot, live: { ...snapshot.live, ...live } })._flow();
  const motion = (svg, path) => [...svg.matchAll(new RegExp(`path="${path}" keyPoints="([^"]+)"`, 'g'))].map((m) => m[1]);
  const labels = (svg) => [...svg.matchAll(/class="svgt">([^<]+)</g)].map((m) => m[1]);
  // Enough surplus: solar → battery only, the home → battery link stays idle
  const solar = flow({ pv_kw: 4.0, load_kw: 1.0, battery_kw: 2.0, grid_kw: -1.0 });
  assert.ok(motion(solar, SOLAR_BATT).every((k) => k === '0;1') && motion(solar, SOLAR_BATT).length);
  assert.equal(motion(solar, 'M250 187 L210 187').length, 0);
  // Mixed: 1.5 kW of surplus, 2.5 kW of charge → 1.5 from the solar, 1 from the home
  const mixed = flow({ pv_kw: 2.5, load_kw: 1.0, battery_kw: 2.5, grid_kw: 1.0 });
  assert.ok(motion(mixed, SOLAR_BATT).length && motion(mixed, 'M250 187 L210 187').every((k) => k === '0;1'));
  const l = labels(mixed).join(' ');
  assert.match(l, /1\.5\d* kW/);
  assert.match(l, /1(\.0+)? kW/);
  // No solar reading: all of the charge stays on the home link
  const blind = flow({ pv_kw: null, load_kw: 1.0, battery_kw: 2.0, grid_kw: 3.0 });
  assert.equal(motion(blind, SOLAR_BATT).length, 0);
  assert.ok(motion(blind, 'M250 187 L210 187').length);
});

test('SolarFlow AC input can be rooftop solar, and direct DC can charge during imports', () => {
  const p = panel();
  const battery = { dc_input_kw: .32, ac_input_kw: .4 };
  p._data.batteries.items = [battery];
  const homeCharge = () => p._flow(true).includes('class="ui-pulse" d="M175 130 H46"');
  p._data.live = { pv_kw: 1.5, load_kw: .86, battery_kw: .72, grid_kw: 0 };
  assert.equal(homeCharge(), false);
  p._data.live.grid_kw = .08;
  assert.equal(homeCharge(), true);
  p._data.live = { pv_kw: .32, load_kw: .6, battery_kw: .32, grid_kw: .6 };
  battery.ac_input_kw = 0;
  assert.equal(homeCharge(), false);
  // Both layouts: all PV goes to storage, so none supplies the home.
  const homeShares = () => p._flow().split('<section class="flow-portrait"').map(view =>
    view.match(/Home(?:(?!<\/foreignObject>|fp-card)[\s\S])*?(\b\d+ % solar)/)?.[1]);
  assert.deepEqual(homeShares(), ['0 % solar', '0 % solar']);
  battery.ac_input_kw = null;
  assert.equal(homeCharge(), true);
  assert.deepEqual(homeShares(), ['53 % solar', '53 % solar']);
});

test('compact flow shows all active and used loads, with stable positions, without counting children twice', () => {
  const p = panel();
  p._data.consumers = [0, 1, 2, 3, 4, 5].map(i => ({ ...snapshot.consumers[0], key: `c${i}`, name: `Load ${i}`, kw: 0, kwh: i }));
  p._data.consumers[0].kwh = .02;
  p._data.consumers[1].kw = .005;
  p._data.sub_consumers = [{ ...p._data.consumers[1], key: 'plug', parent: 'c1', name: 'Child' }];
  const html = p._flow(true);
  assert.equal(html.match(/class="ui-load ov-active/g)?.length, 5);
  assert.ok(html.indexOf('Load 1') > html.indexOf('Load 5'));
  assert.doesNotMatch(html, /is-running/);
  // Successive pushes: standby fluctuates, the largest live draw changes hands
  // and a daily ranking changes. Neither membership nor positions should change.
  const keys = view => [...view.matchAll(/data-key="([^"]+)" class="ui-load ov-active/g)].map(m => m[1]);
  const initial = keys(html);
  assert.deepEqual(initial, ['c5', 'c4', 'c3', 'c2', 'c1']);
  for (const [idle, first, second] of [[.004, .6, .1], [0, .1, .7], [.001, 0, 0]]) {
    p._data.consumers[0].kw = idle;
    p._data.consumers[1].kw = first;
    p._data.consumers[2].kw = second;
    p._data.consumers[1].kwh = 6;
    assert.deepEqual(keys(p._flow(true)), initial);
  }
  p._data.consumers[0].kw = .02;
  assert.match(p._flow(true, true), /is-running" data-tab="consumption"/);
  p._data.consumers[0].kw = 0;
  assert.match(p._flow(true), /Load 0/);
  p._data.generated = '2030-01-02T00:00:00Z';
  assert.doesNotMatch(p._flow(true), /Load 0/);
  assert.doesNotMatch(html, /Load 0|Child|data-tab="consumption"/);
});

test('the today curve keeps zeros, bridges one missing bucket and leaves longer gaps open (#81)', () => {
  const p = panel('en');
  p._period = 'today';
  const start = snapshot.curve[0].t + 6 * 3600;
  p._data.generated = new Date((start + 2100) * 1000).toISOString();
  // Buckets 0, 1, 3 and 6: one bucket missing after the second, two after the third
  p._data.curve = [0, 1, 3, 6].map((i) => ({ t: start + 300 * i, load: i }));
  const html = p._curve();
  const load = html.match(/<path d="([^"]+)" fill="none" stroke="#7F77DD" stroke-width="1\.8"\/>/)[1];
  assert.equal(load.split('M').length - 1, 3, 'three stretches: 0–1, 3 and 6');
  assert.match(load, /^M[\d.]+ 190\.0 /, 'the measured zero stays on the axis');
  const guide = html.match(/<path class="gap" d="([^"]+)" fill="none" stroke="#7F77DD"/)[1];
  assert.equal(guide.split('M').length - 1, 1, 'only the single missing bucket is bridged');
  // The readout under the chart says "No data" over the missing bucket and the measure over a present one
  const { slots } = p._curveMeta;
  assert.equal(slots.length, 7);
  assert.match(p._readout(start + 600).html, /No data<\/span>$/);
  assert.match(p._readout(start + 900).html, /Consumption <strong>3(\.0)? kW<\/strong>/);
  p._hass.locale.language = 'fr';
  assert.match(p._readout(start + 600).text, /Aucune mesure$/);
});

// A minimal stand-in for the chart's DOM: the hit area records its listeners and attributes.
function fakeChart(p) {
  const on = {};
  const attrs = {};
  // Several listeners of one type run in the order they were added
  const listen = (type, f) => {
    const prev = on[type];
    on[type] = prev ? (ev) => (prev(ev), f(ev)) : f;
  };
  const hit = { getAttribute: (k) => attrs[k] ?? null, setAttribute: (k, v) => (attrs[k] = v), addEventListener: listen, setPointerCapture() {} };
  const hov = { getAttribute: () => null, setAttribute() {}, style: {} };
  const out = { innerHTML: '' };
  const svg = { getBoundingClientRect: () => ({ left: 0, width: p._curveMeta.W }), querySelector: (s) => (s === '.hit' ? hit : hov) };
  p.shadowRoot.querySelector = (s) => (s === 'svg.curve' ? svg : s === '.readout' ? out : null);
  p._render = () => (p.rendered = (p.rendered || 0) + 1);
  const { t0, t1, x0, x1 } = p._curveMeta;
  const x = (t) => x0 + ((t - t0) / (t1 - t0)) * (x1 - x0);
  return { on, attrs, hov, out, x };
}

test('today chart: a readout under the chart, a slider for touch and keyboard (#81)', () => {
  const p = panel('en');
  p._period = 'today';
  const html = p._curve();
  const { slots } = p._curveMeta;
  // Without interaction the readout shows the latest bucket; no floating tooltip any more
  assert.doesNotMatch(html, /class="tip"/);
  assert.match(html, new RegExp(`<div class="readout today"><b>${p._time(slots.at(-1))}</b><span class="ro" style="border-color:#BA7517">Production <strong>`));
  assert.match(html, /role="slider"[^>]*aria-valuemin="0" aria-valuemax="(\d+)" aria-valuenow="\1"/);
  assert.match(html, /Hover, tap or drag across the chart/);
  const { on, attrs, hov, out, x } = fakeChart(p);
  p._bindCurve();
  // Mouse: follows the pointer, back to the latest on leaving
  on.pointermove({ pointerType: 'mouse', pointerId: 1, clientX: x(slots[10]) });
  assert.equal(attrs['aria-valuenow'], 10);
  assert.equal(hov.style.display, '');
  on.pointerleave();
  assert.equal(attrs['aria-valuenow'], slots.length - 1);
  assert.equal(hov.style.display, 'none');
  // Touch: a drag pins the slot under the finger, and a refresh waits for the drag to end
  on.pointerdown({ pointerType: 'touch', pointerId: 7, isPrimary: true, button: 0, clientX: x(slots[20]), clientY: 50 });
  on.pointermove({ pointerType: 'touch', pointerId: 7, clientX: x(slots[24]), clientY: 52 });
  assert.equal(attrs['aria-valuenow'], 24);
  assert.equal(p._chartPin, slots[24]);
  assert.equal(p._chartPointer, 7);
  p._renderLater = true;
  on.pointerup({ pointerId: 7 });
  assert.equal(p._chartPointer, null);
  assert.equal(p.rendered, 1);
  on.pointerleave();
  assert.equal(attrs['aria-valuenow'], 24, 'the pinned slot stays');
  // Keyboard: arrows step, End jumps, Escape goes back to the latest
  const key = (k) => on.keydown({ key: k, preventDefault() {} });
  key('ArrowLeft');
  assert.equal(attrs['aria-valuenow'], 23);
  assert.match(attrs['aria-valuetext'], new RegExp(`^${p._time(slots[23])} · Production `));
  key('Home');
  assert.equal(attrs['aria-valuenow'], 0);
  key('Escape');
  assert.equal(attrs['aria-valuenow'], slots.length - 1);
  assert.equal(p._chartPin, null);
  assert.match(out.innerHTML, /^<b>/);
  // The pinned slot survives a new render of the chart
  key('ArrowLeft');
  assert.match(p._curve(), new RegExp(`aria-valuenow="${slots.length - 2}"`));
});

test('today chart: grid export and battery charging below zero, battery power in the readout (#81)', () => {
  const p = panel('en');
  p._period = 'today';
  const html = p._curve();
  assert.match(html, /fill="#1D9E75" fill-opacity="\.18"/);
  assert.match(html, /<text class="svgt" x="42" y="[\d.]+" text-anchor="end">−\d/, 'negative ticks');
  // Forecast, clipping, Pmax, battery %, large consumers and the colours stay as they were
  assert.match(html, /stroke="var\(--secondary-text-color\)" stroke-width="1\.3" stroke-dasharray="4 4"/);
  assert.match(html, /fill="url\(#ehhatch\)"/);
  assert.match(html, /Inverter max/);
  assert.match(html, /stroke="#1D9E75" stroke-width="1\.5"/);
  assert.match(html, /fill="#D4537E" fill-opacity="\.45"/);
  assert.match(html, /stroke="#7F77DD" stroke-width="1\.8"/);
  const charging = p._curveMeta.rows.find((r) => r.batt > 0.1);
  assert.match(p._readout(charging.t).html, /Charging <strong>[\d.]+ k?W<\/strong>/);
  const night = p._curveMeta.rows.find((r) => r.batt < -0.1);
  assert.match(p._readout(night.t).html, /Discharging <strong>/);
  // Narrow screen: a narrower canvas, so the labels keep their size
  p._isNarrow = () => true;
  assert.match(p._curve(), /<svg class="curve narrow" viewBox="0 0 360 214"/);
});

test('the devices inside a large consumer: under it, the four largest (#136)', () => {
  const inside = (key, kw, parent = 'heat_pump', name = key) => ({ key, name, kind: 'other', parent, kw, kwh: 1.5, solar_share: null });
  const list = [inside('a', 0.1), inside('b', 0.5), inside('c', 0.3, 'wallbox', '<b>Plug</b>'), inside('d', 0.2), inside('e', null), inside('f', 9, 'not_shown')];
  const p = panel('en', { ...snapshot, sub_consumers: list });
  const flow = p._flow();
  assert.match(flow, /viewBox="0 0 680 398"/);
  const wide = flow.slice(0, flow.indexOf('<section'));
  const second = [...wide.matchAll(/<foreignObject x="[\d.]+" y="334".*?title="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(second, ['Heat pump › b · 1.5 kWh today', 'EV charger › &lt;b&gt;Plug&lt;/b&gt; · 1.5 kWh today', 'Heat pump › d · 1.5 kWh today', 'Heat pump › a · 1.5 kWh today']);
  assert.match(wide, /ckwh">1\.5 kWh today</, 'no share known: the energy alone');
  assert.doesNotMatch(flow, /<b>Plug/);
  // On a phone: below the consumers, each naming its parent.
  const portrait = flow.slice(flow.indexOf('<section'));
  assert.equal((portrait.match(/class="fp-in">/g) || []).length, 4);
  assert.match(portrait, /style="height:731px"/);
  // In no list of consumers.
  assert.equal(p._consumers().length, snapshot.consumers.length);
});

test('the devices of a single consumer are linked to it on a phone, and it comes last (#161)', () => {
  const list = ['a', 'b', 'c'].map((key, i) => ({ key, name: key, kind: 'other', parent: 'heat_pump', kw: 0.3 - i / 10, kwh: 1, solar_share: null }));
  const flow = panel('en', { ...snapshot, sub_consumers: list })._flow();
  const portrait = flow.slice(flow.indexOf('<section'));
  assert.doesNotMatch(portrait, /class="fp-in">/);
  const at = (name) => portrait.indexOf(`>${name}<`);
  assert.ok(at('EV charger') > 0 && at('EV charger') < at('Heat pump') && at('Heat pump') < at('a'));
  assert.doesNotMatch(portrait, /NaN|undefined/);
});

test('six consumers and six devices to a row on a wide screen, four elsewhere (#161)', () => {
  const one = (key, extra) => ({ key, name: key, kind: 'other', kw: 1, kwh: 1, solar_share: null, ...extra });
  const keys = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];
  const p = panel('en', { ...snapshot, consumers: keys.map((k) => one(k)), sub_consumers: keys.map((k) => one(`in-${k}`, { parent: 'a' })) });
  const drawn = () => { const flow = p._flow(); return flow.slice(0, flow.indexOf('<section')); };
  const count = (y) => [...drawn().matchAll(new RegExp(`<foreignObject x="(-?[\\d.]+)" y="${y}" width="([\\d.]+)"`, 'g'))].map((m) => [Number(m[1]), Number(m[1]) + Number(m[2])]);
  assert.match(drawn(), /class="flow" viewBox="0 0 680 398"/);
  assert.equal(count(334).length, 4);
  p._isWide = () => true;
  assert.match(drawn(), /class="flow wide" viewBox="-160 0 1000 398"/);
  const row = count(334);
  assert.equal(row.length, 6);
  for (const [i, [x, end]] of row.entries()) assert.ok(x >= -160 && end <= 840 && (!i || row[i - 1][1] <= x), `tile ${i}`);
  // Few devices: the picture keeps its size.
  p._data = { ...p._data, consumers: p._data.consumers.slice(0, 2), sub_consumers: [] };
  assert.match(drawn(), /class="flow" viewBox="0 0 680/);
});

test('today chart: the pinned moment is drawn at its place, not put back by the script', () => {
  const p = panel();
  const x = () => p._curve().match(/<line class="hov" x1="([\d.]+)" x2="([\d.]+)"[^>]*style="([^"]*)"/).slice(1);
  assert.deepEqual(x(), ['0', '0', 'display: none;']);
  const { slots, x0, x1 } = p._curveMeta;
  p._chartPin = slots[20];
  const [a, b, style] = x();
  assert.equal(a, b);
  assert.ok(Number(a) > x0 && Number(a) < x1);
  assert.equal(style, '');
});

test('the energy counters of a machine are not in the flow (#171)', () => {
  const inside = (key, more) => ({ key, name: key, kind: 'other', parent: 'heat_pump', kw: 0.5, kwh: 2.9, solar_share: null, ...more });
  const flow = panel('en', { ...snapshot, sub_consumers: [inside('heating-counter', { counter: true }), inside('circulator')] })._flow();
  assert.doesNotMatch(flow, /heating-counter/);
  assert.match(flow, /circulator/);
});

test('the consumer with devices inside it stays in the flow, whatever it draws: the page does not move (#136)', () => {
  const one = (key, kw, kwh) => ({ key, name: key, kind: 'other', kw, kwh, solar_share: null });
  const consumers = [one('kitchen', 0.1, 4), one('a', 1, 1), one('b', 2, 1), one('c', 3, 1), one('d', 4, 1)];
  const sub_consumers = [{ ...one('oven', 0, 1), parent: 'kitchen' }];
  const flow = (list) => panel('en', { ...snapshot, consumers: list, sub_consumers })._flow();
  const idle = flow(consumers);
  assert.match(idle, /viewBox="0 0 680 398"/);
  assert.match(idle, /kitchen › oven/);
  assert.doesNotMatch(idle, /title="a ·/, 'in place of the smallest of the four');
  assert.match(flow([one('kitchen', 9, 4), ...consumers.slice(1)]), /viewBox="0 0 680 398"/);
});

test('energy flow: a portrait layout for narrow screens, same links and colours (#81)', () => {
  const p = panel('en');
  const flow = p._flow();
  // The wide drawing is unchanged and the portrait follows it
  assert.match(flow, /^<svg class="flow" viewBox="0 0 680 312" role="img" aria-label="Energy flow">/);
  const portrait = flow.slice(flow.indexOf('<section class="flow-portrait"'));
  assert.match(portrait, /^<section class="flow-portrait" aria-label="Energy flow" style="height:529px">/);
  const cards = [...portrait.matchAll(/<div class="fp-card" style="left:([\d.]+)%;top:(\d+)px;width:([\d.]+)%;height:(\d+)px">.*?class="fp-name" title="([^"]+)"/g)].map((m) => [m[5], Number(m[1]), Number(m[2])]);
  const at = Object.fromEntries(cards.map(([name, left, top]) => [name, [Math.round(left), top]]));
  // Solar above the home, battery and grid below, the large consumers two per row
  assert.deepEqual(at.Solar, [23, 4]);
  assert.deepEqual(at.Home, [23, 138]);
  assert.deepEqual(at['3 batteries'], [0, 280]);
  assert.deepEqual(at.Grid, [54, 280]);
  assert.deepEqual(at['EV charger'], [0, 427]);
  assert.deepEqual(at['Heat pump'], [53, 427]);
  // No highlighted home node; the links keep the wide drawing's colours: solar → home green, battery teal
  assert.doesNotMatch(portrait, /flow-home/);
  assert.match(portrait, /<path d="M180 98 L180 138" fill="none" stroke="var\(--divider-color\)" stroke-width="[\d.]+" stroke-linecap="round" vector-effect="non-scaling-stroke"\/>(<ellipse class="fp-dot" data-r="[\d.]+" rx="[\d.]+" ry="[\d.]+" fill="#3B6D11">)?/);
  // Grid: grey when buying, blue when selling, each badge's arrow pointing the way the power goes
  const grid = (kw) => panel('en', { ...snapshot, live: { ...snapshot.live, grid_kw: kw } })._flow();
  const buying = grid(1.5);
  assert.match(buying, /<span class="fp-badge" role="img" aria-label="Grid → Home: 1\.5 kW" style="left:69\.16+7%;top:255px"><span aria-hidden="true" style="color:#5F5E5A">↑<\/span>1\.5 kW<\/span>/);
  assert.match(buying, /<ellipse class="fp-dot" data-r="[\d.]+" rx="[\d.]+" ry="[\d.]+" fill="#5F5E5A"><animateMotion [^>]*path="M236 232 C236 250 249 252 249 280" keyPoints="1;0"/);
  const selling = grid(-2);
  assert.match(selling, /aria-label="Home → Grid: 2(\.0)? kW"[^>]*><span aria-hidden="true" style="color:#378ADD">↓/);
  // Translated label, and no consumer row without consumers
  assert.match(panel('fr')._flow(), /<section class="flow-portrait" aria-label="Flux d’énergie"/);
  const none = panel('en', { ...snapshot, consumers: [] })._flow();
  assert.match(none, /<section class="flow-portrait" aria-label="Energy flow" style="height:399px">/);
});

test('a lone open bucket after a gap stops at the snapshot time, not five minutes ahead (#81)', () => {
  const p = panel('en');
  p._period = 'today';
  const start = snapshot.curve[0].t + 6 * 3600;
  // The open bucket of "now" (start + 1800) began 100 s before the snapshot, after a gap
  p._data.generated = new Date((start + 1900) * 1000).toISOString();
  p._data.curve = [0, 1, 6].map((i) => ({ t: start + 300 * i, load: 1 }));
  const html = p._curve();
  const load = html.match(/<path d="([^"]+)" fill="none" stroke="#7F77DD" stroke-width="1\.8"\/>/)[1];
  const { t0, t1, x0, x1 } = p._curveMeta;
  const X = (t) => (x0 + ((t - t0) / (t1 - t0)) * (x1 - x0)).toFixed(1);
  const lone = load.split('M').pop().trim();
  assert.match(lone, new RegExp(`^${X(start + 1800)} [\\d.]+ L${X(start + 1900)} `));
});

test('today chart: a vertical swipe never pins a slot, a tap pins one and a second tap releases it (#81)', () => {
  const p = panel('en');
  p._period = 'today';
  p._curve();
  const { slots } = p._curveMeta;
  const latest = slots.length - 1;
  const { on, attrs, hov, x } = fakeChart(p);
  p._bindCurve();
  const touch = (type, slot, y = 50) => on[type]({ pointerType: 'touch', pointerId: 3, isPrimary: true, button: 0, clientX: x(slots[slot]), clientY: y });
  // The page scrolls: pointerdown then pointercancel, nothing pinned, the readout stays on the latest
  touch('pointerdown', 30);
  touch('pointermove', 30, 70);
  touch('pointercancel', 30, 70);
  assert.equal(p._chartPin, undefined);
  assert.equal(p._chartPointer, undefined);
  assert.equal(p._chartTouch, null);
  assert.equal(attrs['aria-valuenow'], latest);
  assert.equal(hov.style.display, 'none');
  // A tap pins the slot under the finger
  touch('pointerdown', 30);
  touch('pointerup', 30);
  assert.equal(p._chartPin, slots[30]);
  assert.equal(attrs['aria-valuenow'], 30);
  // A sideways drag moves it; a cancel after it gives back what was pinned before
  touch('pointerdown', 30);
  touch('pointermove', 40, 51);
  assert.equal(p._chartPin, slots[40]);
  touch('pointercancel', 40);
  assert.equal(p._chartPin, slots[30]);
  assert.equal(p._chartPointer, null);
  // A tap on the pinned slot releases it, back to the latest
  touch('pointerdown', 30);
  touch('pointerup', 30);
  assert.equal(p._chartPin, null);
  assert.equal(attrs['aria-valuenow'], latest);
  // The mouse still pins on press
  on.pointerdown({ pointerType: 'mouse', pointerId: 1, isPrimary: true, button: 0, clientX: x(slots[12]) });
  assert.equal(p._chartPin, slots[12]);
  on.pointerup({ pointerType: 'mouse', pointerId: 1 });
  assert.equal(p._chartPointer, null);
});

test('today chart: the slider is not inside a presentational image (#81)', () => {
  const p = panel('en');
  p._period = 'today';
  const html = p._curve();
  assert.match(html, /<svg class="curve" viewBox="0 0 680 214" role="group" aria-label="Today">/);
  assert.doesNotMatch(html.slice(html.indexOf('<svg class="curve"')), /^<svg[^>]*role="img"/);
  assert.match(html, /<rect class="hit"[^>]*role="slider"[^>]*aria-valuenow="\d+" aria-valuetext="[^"]+"/);
});

test('today chart: a render during a drag ends it, so the next pushes are drawn (#81)', async () => {
  const p = panel('en');
  const scroll = { scrollTop: 0, addEventListener() {} };
  p.shadowRoot = { innerHTML: '', activeElement: null, querySelector: (s) => (s === '.scroll' ? scroll : null), querySelectorAll: () => [] };
  let push;
  p._hass.connection = { subscribeMessage: (cb) => ((push = cb), Promise.resolve(() => {})) };
  p._hass.callWS = () => Promise.resolve(settings);
  await p._connect();
  // A drag (or a touch) was in progress when the panel redrew itself, e.g. on crossing 600 px
  p._chartPointer = 7;
  p._chartTouch = { id: 7 };
  p._render();
  assert.equal(p._chartPointer, null);
  assert.equal(p._chartTouch, null);
  p.shadowRoot.innerHTML = '';
  p._drawn = null;
  push(structuredClone(snapshot));
  assert.notEqual(p.shadowRoot.innerHTML, '', 'the push is drawn, not deferred');
  assert.ok(!p._renderLater);
});

test('Uses: a push is drawn once, with the uses read again, and still drawn when they cannot be read', async () => {
  const p = panel('en');
  p._render = () => {};
  let push, answer;
  p._hass = { ...p._hass, user: { is_admin: true }, connection: { subscribeMessage: (cb) => ((push = cb), Promise.resolve(() => {})) }, callWS: () => Promise.resolve(settings) };
  await p._connect();
  p._tab = 'usages';
  p._usages = { events: [] };
  let drawn = 0;
  p._softRender = () => drawn++;
  p._hass.callWS = () => answer();
  const settle = () => new Promise((done) => setTimeout(done));
  answer = () => Promise.resolve({ events: [] });
  push(structuredClone(snapshot));
  await settle();
  assert.equal(drawn, 1);
  answer = () => Promise.reject(new Error('gone'));
  push(structuredClone(snapshot));
  await settle();
  assert.equal(drawn, 2);
  p._tab = 'overview';
  push(structuredClone(snapshot));
  assert.equal(drawn, 3);
});

test('today chart: another tab whose chart has no hit area binds nothing (#132)', () => {
  const p = panel('en');
  p._period = 'today';
  p._curve();
  assert.ok(p._curveMeta.slots.length, 'left by the Overview tab');
  p.shadowRoot.querySelector = (s) => (s === 'svg.curve' ? { querySelector: () => null } : null);
  assert.doesNotThrow(() => p._bindCurve());
});

test('today chart: the slot under the mouse survives the 30-second refresh (#81)', () => {
  const p = panel('en');
  p._period = 'today';
  p._curve();
  const { slots } = p._curveMeta;
  let chart = fakeChart(p);
  p._bindCurve();
  chart.on.pointermove({ pointerType: 'mouse', pointerId: 1, clientX: chart.x(slots[10]) });
  // A refresh draws the chart again: the readout and the line stay on the hovered slot
  p._curve();
  chart = fakeChart(p);
  p._bindCurve();
  assert.equal(chart.attrs['aria-valuenow'], 10);
  assert.equal(chart.hov.style.display, '');
  chart.on.pointerleave();
  assert.equal(chart.attrs['aria-valuenow'], slots.length - 1);
});

test('today chart: the axis is scaled on the plotted hours only (#81)', () => {
  const p = panel('en');
  p._period = 'today';
  const base = p._curve();
  // A big load and a big export before 5:00 are outside the chart: they do not move its axis
  const before = snapshot.curve.filter((r) => r.t < p._curveMeta.t0);
  assert.ok(before.length, 'the fixture has rows before 5:00');
  p._data.curve = p._data.curve.map((r) => (r.t < p._curveMeta.t0 ? { ...r, load: 40, grid: -30 } : r));
  assert.equal(p._curve(), base);
});

test('portrait flow: round dots at any width, consumer links in their own colour (#81)', () => {
  const p = panel('en');
  const portrait = p._flow().slice(p._flow().indexOf('<section class="flow-portrait"'));
  // Drawn at 360 px: x and y radii equal
  for (const m of portrait.matchAll(/<ellipse class="fp-dot" data-r="([\d.]+)" rx="([\d.]+)" ry="([\d.]+)"/g)) assert.equal(Number(m[2]), Number(m[3]));
  // Once the section measured 720 px, the x radius is halved (the drawing is stretched ×2 in x)
  p._portraitWidth = 720;
  const wide = p._flow();
  const dots = [...wide.matchAll(/<ellipse class="fp-dot" data-r="([\d.]+)" rx="([\d.]+)" ry="([\d.]+)"/g)];
  assert.ok(dots.length);
  for (const m of dots) assert.equal(Number(m[2]).toFixed(2), (Number(m[3]) / 2).toFixed(2));
  // _fitPortrait sets the x radius from the measured width
  const set = [];
  const dot = { dataset: { r: '3.0' }, getAttribute: () => set.at(-1)?.[1] ?? null, setAttribute: (k, v) => set.push([k, v]) };
  const section = { getBoundingClientRect: () => ({ width: 480 }), querySelectorAll: () => [dot] };
  p.shadowRoot.querySelector = (s) => (s === '.flow-portrait' ? section : null);
  p._fitPortrait();
  assert.deepEqual(set, [['rx', '2.25']]);
  assert.equal(p._portraitWidth, 480);
  // The trunk under the home carries no dots of its own: every consumer's dots are in its colour
  const portraitHtml = wide.slice(wide.indexOf('<section class="flow-portrait"'));
  const trunk = portraitHtml.match(/<path d="M180 232 L180 407"[^>]*\/>(<ellipse)?/);
  assert.ok(trunk && !trunk[1], 'a plain track');
  for (const c of p._consumers().filter((c) => c.kw > 0.02)) assert.match(portraitHtml, new RegExp(`<ellipse class="fp-dot"[^>]*fill="${c.color}"`));
});

test('copy to the clipboard: the Clipboard API, else a hidden textarea over plain HTTP, never a false success', async () => {
  const copy = vm.runInContext('ehCopyText', context);
  const added = [];
  let execResult = true;
  const focused = [];
  const field = () => ({ style: {}, focus() {}, select() {}, remove() { added.splice(added.indexOf(this), 1); } });
  const env = (clipboard) => {
    context.navigator = { clipboard };
    context.document = {
      activeElement: { focus: () => focused.push('doc') },
      createElement: () => field(),
      body: { appendChild: (f) => added.push(f) },
      execCommand: () => execResult,
    };
  };
  // Secure context: the Clipboard API, no textarea
  let written = null;
  env({ writeText: async (t) => { written = t; } });
  await copy('a: 1');
  assert.equal(written, 'a: 1');
  assert.equal(added.length, 0);
  // Plain HTTP (no Clipboard API): the textarea, removed afterwards, the focus given back
  env(undefined);
  await copy('b: 2', { activeElement: { focus: () => focused.push('root') } });
  assert.equal(added.length, 0);
  assert.deepEqual(focused, ['root']);
  // The API refuses: the fallback still copies
  env({ writeText: async () => { throw new Error('NotAllowedError'); } });
  await copy('c: 3');
  // Neither works: it throws, so the button never says Copied
  execResult = false;
  env(undefined);
  await assert.rejects(copy('d: 4'));
  assert.equal(added.length, 0);
  delete context.navigator;
  delete context.document;
});

test('roof: shared readings reserve the left column once, even with a colliding position', () => {
  const p = panel();
  const units = [1, 2, 3, 4].map((n) => ({ name: `PV${n}`, system: 'SolarFlow', pct: 100 }));
  units.push({ name: 'Shelly', panels: 2, position: { row: 1, col: 1 }, pct: 90 });
  p._data.production.units = units;
  const html = p._production();
  assert.equal(html.match(/class="roof"/g).length, 1);
  assert.equal(html.match(/>Shelly<\/text>/g).length, 1);
  units.push({ name: 'Conflict', position: { row: 1, col: 1 } });
  const { cells } = p._roofLayout(units);
  assert.equal(new Set(cells.map(({ row, c }) => row + ',' + c)).size, 7);
  assert.equal(cells.filter(({ c, u }) => c === 0 && u.name === 'Shelly').length, 2);
});

test('light / dark: the page is drawn again at once, or once the field being typed in is left', () => {
  const p = panel();
  let renders = 0;
  p._render = () => renders++;
  p.classList = { toggle() {} };
  p.shadowRoot = { activeElement: null };
  const hass = (darkMode) => ({ locale: { language: 'en' }, themes: { darkMode } });
  p.hass = hass(false);
  assert.equal(renders, 0);
  p.hass = hass(true);
  assert.equal(renders, 1);
  p.shadowRoot.activeElement = { classList: { contains: (c) => c === 'entin' } };
  p.hass = hass(false);
  assert.equal(renders, 1);
  assert.equal(p._renderLater, true);
});

test('a push that changes nothing shown leaves the page as it is', () => {
  const p = panel('en');
  let writes = 0;
  let html = '';
  const scroll = { scrollTop: 0, addEventListener() {} };
  p.shadowRoot = { activeElement: null, querySelector: (s) => (s === '.scroll' ? scroll : null), querySelectorAll: () => [] };
  Object.defineProperty(p.shadowRoot, 'innerHTML', { get: () => html, set: (v) => (writes++, (html = v)) });
  p._tab = 'finances';
  p._render();
  p._data = structuredClone(snapshot);
  p._softRender();
  assert.equal(writes, 1, 'the same page: not written again');
  p._tab = 'losses';
  p._softRender();
  assert.equal(writes, 2, 'another page: written');
  p._render();
  assert.equal(writes, 3, 'asked for: always written');
});

test('compact flow: the button of the whole list, past eight devices', () => {
  const p = panel('en');
  p._data.consumers = Array.from({ length: 12 }, (_, i) => ({ ...snapshot.consumers[0], key: `c${i}`, name: `Load ${i}`, kw: 0.1, kwh: 1 }));
  const tiles = (html) => html.match(/class="ui-load ov-active/g).length;
  assert.equal(tiles(p._flow(true)), 8);
  assert.match(p._flow(true), /data-loads-toggle aria-expanded="false">All devices \(12\)</);
  p._showAllLoads = true;
  assert.equal(tiles(p._flow(true)), 12);
  assert.match(p._flow(true), /data-loads-toggle aria-expanded="true">Fewer devices</);
});

test('a page made shorter at its end keeps its length until it is scrolled up', () => {
  let room = null;
  const node = { style: {}, setAttribute() {}, get offsetHeight() { return parseInt(this.style.height, 10) || 0; }, remove() { room = null; } };
  context.document = { ...context.document, createElement: () => node };
  let page = 1000;
  const sc = { clientHeight: 400, get scrollHeight() { return Math.max(400, page + (room?.offsetHeight ?? 0)); }, querySelector: () => room, append: (n) => { room = n; } };
  const held = (...a) => { E.ehHoldScroll(sc, ...a); return room?.offsetHeight ?? 0; };
  assert.equal(held(600), 0, 'the end of the page: nothing is missing');
  assert.equal(held(620, true), 0, 'the elastic edge of Safari adds nothing');
  page = 900;
  assert.equal(held(600), 100);
  assert.equal(held(600), 100, 'the same at the next redraw');
  assert.equal(held(630, true), 100, 'a scroll never makes it larger');
  assert.equal(held(560, true), 60);
  assert.equal(held(500, true), 0);
  assert.equal(room, null);
  // Now shorter than the screen, which its own height does not tell: the page scrolled by 100 stays where it was
  page = 300;
  assert.equal(held(100), 200);
  assert.equal(sc.scrollHeight - sc.clientHeight, 100);
  assert.equal(held(100), 200, 'the same at the next redraw');
  assert.equal(held(40, true), 140);
  assert.equal(held(0, true), 0);
  assert.equal(room, null);
  assert.equal(held(0), 0, 'at the top, nothing is added');
});

test('opening every offer leaves its line in place: the first ones are under it, not above', () => {
  const box = panel()._comparator();
  const [all, first] = [box.indexOf('<details class="fn-all"'), box.indexOf('<div class="fn-top">')];
  assert.ok(all > 0 && first > box.indexOf('</details>', all));
  assert.match(source, /\.fn-all\[open\]\+\.fn-top\{display:none\}/);
});

test('opening the panel draws the flow once, in the view of the settings, whichever answers first', async () => {
  for (const settingsFirst of [true, false]) {
    const p = panel('en');
    p._data = p._settings = null;
    const drawn = [];
    p._render = () => p._data && drawn.push(p._compactFlow);
    let push, answer;
    p._hass.connection = { subscribeMessage: (cb) => ((push = cb), Promise.resolve(() => {})) };
    p._hass.callWS = () => new Promise((done) => (answer = () => done({ ...settings, flow_view: 'compact' })));
    const settle = () => new Promise((done) => setTimeout(done));
    const connected = p._connect();
    for (const step of settingsFirst ? [answer, () => push(snapshot)] : [() => push(snapshot), answer]) {
      step();
      await settle();
    }
    await connected;
    assert.deepEqual(drawn, [true]);
  }
});

test('the panel comes back once Energy Hub is loaded, after a restart or an early opening', async () => {
  const wait = context.setTimeout;
  context.setTimeout = (run) => wait(run, 0);
  try {
    const p = panel('en');
    p._render = () => {};
    let loaded = false;
    let ready;
    let removed = 0;
    let push;
    const refused = () => Promise.reject(Object.assign(new Error('Energy Hub is not loaded'), { code: 'not_loaded' }));
    p._hass.connection = {
      addEventListener: (_type, run) => (ready = run),
      removeEventListener: () => removed++,
      subscribeMessage: (cb) => (loaded ? ((push = cb), Promise.resolve(() => {})) : refused()),
    };
    p._hass.callWS = () => (loaded ? Promise.resolve(settings) : refused());
    const settle = () => new Promise((done) => wait(done, 30));
    await p._connect();
    assert.equal(p._error, 'Energy Hub is not loaded');
    loaded = true;
    await settle();
    assert.equal(p._error, null);
    assert.ok(push);
    // Home Assistant restarts: refused at first, then taken again
    loaded = false;
    push = null;
    ready();
    await new Promise((done) => wait(done, 5));
    loaded = true;
    await settle();
    assert.ok(push);
    assert.equal(p._error, null);
    p.disconnectedCallback();
    assert.equal(removed, 1);
  } finally {
    context.setTimeout = wait;
  }
});

test('a language file that cannot be read is not asked for at each change of the house', async () => {
  const p = panel('xx');
  let asked = 0;
  context.fetch = () => (asked++, Promise.resolve({ ok: false }));
  E.EH_LANGS.push('xx');
  try {
    for (let i = 0; i < 5; i++) await p._loadLang();
    assert.equal(asked, 1);
    p._langFailed.at -= 60001;
    await p._loadLang();
    assert.equal(asked, 2);
  } finally {
    E.EH_LANGS.pop();
    delete context.fetch;
  }
});

test('default energy flow view setting controls the initial flow mode and Sources controls', () => {
  const p = panel('en');
  p._settings = { ...settings, flow_view: 'compact' };
  const compact = p._overview();
  assert.match(compact, /class="ui-flow"/);
  assert.match(compact, /class="ui-house"/);
  assert.doesNotMatch(compact, /ov-detailed/);
  assert.match(compact, /data-ui-mode title="Detailed flow"/);
  p._uiCompact = false;
  const detailed = p._overview();
  assert.match(detailed, /ov-detailed/);
  assert.match(detailed, /data-ui-mode title="Compact view"/);
  const viewer = p._setSources();
  assert.match(viewer, /data-flow-view="compact" aria-pressed="true" disabled/);
  assert.match(viewer, /data-flow-view="detailed" aria-pressed="false" disabled/);
  p._hass = { ...p._hass, user: { is_admin: true } };
  const admin = p._setSources();
  assert.match(admin, /data-flow-view="compact" aria-pressed="true">Compact view</);
  assert.match(admin, /data-flow-view="detailed" aria-pressed="false">Detailed flow</);
});

test('compact flow shows live power badges on active links and omits idle ones', () => {
  const p = panel('en');
  p._data.batteries.items = [{ dc_input_kw: 1.5, ac_input_kw: 0.5 }];
  p._data.live = { pv_kw: 2.1, load_kw: 1.2, battery_kw: 1.8, grid_kw: 0.9 };
  const all = p._flow(true);
  assert.match(all, /ui-fval-pv-home"[^>]*aria-label="Solar → Home: 750 W"><span[^>]*>↓<\/span>750 W/);
  assert.match(all, /ui-fval-pv-batt"[^>]*aria-label="Solar → Battery: 1\.4 kW"><span[^>]*>↙<\/span>1\.4 kW/);
  assert.match(all, /ui-fval-batt"[^>]*aria-label="Home → Battery: 450 W"><span[^>]*>←<\/span>450 W/);
  assert.match(all, /ui-fval-grid"[^>]*aria-label="Grid → Home: 900 W"><span[^>]*>←<\/span>900 W/);
  p._data.live = { pv_kw: 0, load_kw: 0.5, battery_kw: -1.4, grid_kw: -0.9 };
  const reverse = p._flow(true);
  assert.doesNotMatch(reverse, /ui-fval-pv-home|ui-fval-pv-batt/);
  assert.match(reverse, /ui-fval-batt"[^>]*aria-label="Battery → Home: 1\.4 kW"><span[^>]*>→<\/span>1\.4 kW/);
  assert.match(reverse, /ui-fval-grid"[^>]*aria-label="Home → Grid: 900 W"><span[^>]*>→<\/span>900 W/);
  p._data.live = { pv_kw: 0.01, load_kw: 0.01, battery_kw: 0.01, grid_kw: -0.01 };
  assert.doesNotMatch(p._flow(true), /class="ui-fval /);
});

test('live refresh setting renders controls and merges live patches without full reload', async () => {
  const p = panel('en');
  p._settings = { ...settings, flow_view: 'detailed' };
  const viewer = p._setSources();
  for (const s of ['2', '5', '10', '30']) {
    assert.match(viewer, new RegExp(`data-live-refresh="${s}" aria-pressed="${s === '30'}" disabled>${s} s</`));
  }
  p._hass = { ...p._hass, user: { is_admin: true } };
  const admin = p._setSources();
  assert.match(admin, /data-live-refresh="5" aria-pressed="false">5 s</);
  assert.match(admin, /data-live-refresh="30" aria-pressed="true">30 s</);

  const calls = [];
  let push;
  let usagesCalls = 0;
  p._render = () => {};
  p._hass.callWS = async (msg) => {
    if (msg.type === 'energy_hub/usages') usagesCalls++;
    calls.push(msg);
    return msg.type === 'energy_hub/set_live_refresh' ? { live_refresh: msg.live_refresh } : { ...settings, live_refresh: 30 };
  };
  p._hass.connection = {
    addEventListener: () => {},
    removeEventListener: () => {},
    subscribeMessage: (cb) => ((push = cb), Promise.resolve(() => {})),
  };
  const btn = {
    dataset: { liveRefresh: '5' },
    addEventListener: (_t, fn) => {
      btn.fire = fn;
    },
  };
  p._tab = 'settings';
  p.shadowRoot = {
    activeElement: null,
    querySelector: () => null,
    querySelectorAll: (sel) => (sel === '[data-live-refresh]' ? [btn] : []),
  };
  p._bind();
  await btn.fire();
  assert.deepEqual(plain(calls), [{ type: 'energy_hub/set_live_refresh', live_refresh: 5 }]);
  assert.equal(p._settings.live_refresh, 5);

  await p._connect();
  const baseData = structuredClone(snapshot);
  const firstConsumer = baseData.consumers[0];
  const firstBatt = baseData.batteries.items[0];
  const todayBefore = structuredClone(baseData.today);
  const curveBefore = structuredClone(baseData.curve);
  const historyBefore = structuredClone(baseData.history);
  p._tab = 'usages';
  p._usages = { events: [] };
  push(baseData);
  push({
    patch: true,
    live: { pv_kw: 4.321, load_kw: 1.234, grid_kw: -2.0, battery_kw: 1.087, peak_share: 0.7 },
    batteries: {
      items: firstBatt ? { [firstBatt.key]: { soc: 88.5, power_kw: 1.087, state: 'charging', hours_to_full: 1.5, autonomy_h: 6.2 } } : {},
      fleet: baseData.batteries.fleet ? { ...baseData.batteries.fleet, soc: 88.5, power_kw: 1.087 } : null,
      autonomy_h: 6.2,
    },
    consumers: firstConsumer ? { [firstConsumer.key]: 2.222 } : {},
    sub_consumers: {},
    surplus: 2.0,
  });
  assert.equal(p._data.live.pv_kw, 4.321);
  assert.equal(p._data.outlook.surplus, 2.0);
  if (firstConsumer) assert.equal(p._data.consumers[0].kw, 2.222);
  if (firstBatt) assert.equal(p._data.batteries.items[0].soc, 88.5);
  assert.deepEqual(p._data.today, todayBefore);
  assert.deepEqual(p._data.curve, curveBefore);
  assert.deepEqual(p._data.history, historyBefore);
  assert.equal(usagesCalls, 1);

  p._tab = 'overview';
  assert.match(p._overview(), /4\.3 kW|4,3 kW/);
  p._uiCompact = true;
  assert.match(p._overview(), /class="ui-flow"/);
  assert.match(p._overview(), /4\.3 <small class="ui-unit">kW<\/small>/);
});

test('wire animations stay quantized within a band and live patches update in place', () => {
  const flowAt = (pv_kw, compact) => {
    const p = panel('en', { ...snapshot, live: { ...snapshot.live, pv_kw, load_kw: pv_kw, grid_kw: 0, battery_kw: 0 } });
    return p._flow(compact);
  };
  const durCompact = (html) => html.match(/animation-duration:([\d.]+)s/)?.[1];
  assert.equal(durCompact(flowAt(1.1, true)), durCompact(flowAt(1.18, true)));
  assert.notEqual(durCompact(flowAt(0.2, true)), durCompact(flowAt(3.5, true)));

  const durDetailed = (html) => html.match(/animateMotion dur="([\d.]+)s"/)?.[1];
  const widthDetailed = (html) => html.match(/stroke="var\(--divider-color\)" stroke-width="([\d.]+)"/)?.[1];
  assert.equal(durDetailed(flowAt(1.1, false)), durDetailed(flowAt(1.18, false)));
  assert.equal(widthDetailed(flowAt(1.1, false)), widthDetailed(flowAt(1.18, false)));
  assert.notEqual(durDetailed(flowAt(0.2, false)), durDetailed(flowAt(3.5, false)));

  // CSSStyleSheet adoption omits inline <style> once adopted and preserves contrast sheet order.
  const FakeSheet = class {
    replaceSync(text) {
      this.text = text;
    }
  };
  const prevSheet = context.CSSStyleSheet;
  const contrastSheet = new FakeSheet();
  context.CSSStyleSheet = FakeSheet;
  try {
    const p = panel('en');
    const scrollEl = { scrollTop: 0, scrollHeight: 0, clientHeight: 0, classList: { toggle: () => {} }, addEventListener: () => {}, removeEventListener: () => {}, querySelector: () => null, querySelectorAll: () => [] };
    p.shadowRoot = {
      adoptedStyleSheets: [contrastSheet],
      innerHTML: '',
      activeElement: null,
      querySelector: (sel) => (sel === '.scroll' ? scrollEl : null),
      querySelectorAll: () => [],
    };
    p._render();
    assert.equal(p.shadowRoot.adoptedStyleSheets.length, 2);
    assert.equal(p.shadowRoot.adoptedStyleSheets[1], contrastSheet);
    assert.doesNotMatch(p._drawn, /^<style>/);
    // Second render reuses the singleton sheet without duplicating it.
    p._render();
    assert.equal(p.shadowRoot.adoptedStyleSheets.length, 2);
  } finally {
    if (prevSheet === undefined) delete context.CSSStyleSheet;
    else context.CSSStyleSheet = prevSheet;
  }

  // Targeted _renderLive() updates .ui-diagram and banner text without calling _render().
  const p = panel('en');
  p._data = { ...structuredClone(snapshot), alerts: [], live: { pv_kw: 1.5, load_kw: 1.0, grid_kw: -0.5, battery_kw: 0, peak_share: 0.3, expected_kw: 1.6 } };
  p._settings = { ...settings };
  p._tab = 'overview';
  p._bannerKey = p._liveBannerKey();
  const els = {
    '.ui-diagram': { innerHTML: '', childNodes: null, querySelector: () => null, querySelectorAll: () => [] },
    '.banner .pill.state .long': { textContent: '' },
    '.banner .pill.state .short': { textContent: '' },
    '.banner .sub .long': { textContent: '' },
    '.banner .sub .short': { textContent: '' },
    '.ov-consumption': { innerHTML: '', childNodes: null, querySelector: () => null, querySelectorAll: () => [] },
    '.moment': { innerHTML: '', childNodes: null, querySelector: () => null, querySelectorAll: () => [], getAttribute: () => '', setAttribute: () => {} },
  };
  let fullRenders = 0;
  p._render = () => { fullRenders++; };
  p._softRender = () => { fullRenders++; };
  p.shadowRoot = { querySelector: (sel) => els[sel] || null, querySelectorAll: () => [] };
  p._applyLive({
    live: { pv_kw: 2.1, load_kw: 1.0, grid_kw: -1.1, battery_kw: 0, peak_share: 0.4 },
    batteries: null,
    consumers: {},
    sub_consumers: {},
    surplus: 1.1,
  });
  p._renderLive();
  assert.equal(fullRenders, 0);
  assert.match(els['.banner .pill.state .long'].textContent, /2\.1 kW/);
  assert.match(els['.ui-diagram'].innerHTML, /2\.1 kW/);

  // A change of what the header's scene shows (producing -> night) redraws the header alone.
  const banner = { style: '', getAttribute: () => banner.style, setAttribute: (_n, v) => { banner.style = v; } };
  const scene = { outerHTML: '' };
  els['.banner'] = banner;
  els['.banner .scene'] = scene;
  p._applyLive({
    live: { pv_kw: 0, load_kw: 1.0, grid_kw: 1.0, battery_kw: 0, peak_share: 0 },
    batteries: null,
    consumers: {},
    sub_consumers: {},
    surplus: 0,
  });
  p._renderLive();
  assert.equal(fullRenders, 0);
  assert.match(scene.outerHTML, /^<div class="scene/);
  assert.match(banner.style, /^--state:/);
  scene.outerHTML = '';
  p._renderLive();
  assert.equal(scene.outerHTML, '');
});

test('a live patch moves nothing on the page and leaves the other tabs to the snapshot', () => {
  const region = () => ({ innerHTML: '', childNodes: null, querySelector: () => null, querySelectorAll: () => [] });
  const open = (tab, extra = {}) => {
    const p = panel('en');
    p._data = { ...structuredClone(snapshot), alerts: [], outlook: { ...snapshot.outlook, surplus: 0, price_level: null } };
    p._settings = { ...settings };
    p._tab = tab;
    const els = { '.ui-diagram': region(), ...extra };
    p._render = p._softRender = () => assert.fail('no full drawing for a live patch');
    p.shadowRoot = { querySelector: (sel) => els[sel] || null, querySelectorAll: () => [] };
    return [p, els];
  };
  const patch = (pv_kw, surplus) => ({ live: { pv_kw }, batteries: { items: {}, fleet: snapshot.batteries.fleet, autonomy_h: null }, consumers: {}, sub_consumers: {}, surplus });

  // Another tab: its header only.
  const pill = { textContent: '' };
  const [other, otherEls] = open('finances', { '.banner .pill.state .long': pill });
  other._applyLive(patch(2.1, 0));
  other._renderLive();
  assert.match(pill.textContent, /2\.1 kW/);
  assert.equal(otherEls['.ui-diagram'].innerHTML, '');
  // Null is a reading: the autonomy of before is not kept.
  assert.equal(other._data.batteries.autonomy_h, null);

  // A surplus appearing between two snapshots adds no block above the flow.
  const [over, overEls] = open('overview');
  over._applyLive(patch(2.1, 2));
  over._renderLive();
  assert.match(overEls['.ui-diagram'].innerHTML, /2\.1 kW/);

  // Scrolled past, the flow is left as it is, and the page where it was.
  const scroll = { scrollTop: 900, scrollHeight: 2000, clientHeight: 600 };
  const [past, pastEls] = open('overview', { '.scroll': scroll });
  pastEls['.ui-diagram'].getBoundingClientRect = () => ({ bottom: -20 });
  past._applyLive(patch(2.1, 0));
  past._renderLive();
  assert.equal(pastEls['.ui-diagram'].innerHTML, '');
  assert.equal(scroll.scrollTop, 900);
});

test('the rows of the machines stay the same between two snapshots', () => {
  const consumers = [
    { key: 'a', name: 'Water heater', kind: 'water_heater', kwh: 2.4, kw: 0 },
    { key: 'b', name: 'Washer', kind: 'other', kwh: 0, kw: 0.001 },
    { key: 'c', name: 'Dryer', kind: 'other', kwh: 0, kw: 0 },
  ];
  const p = panel('en', { ...snapshot, consumers });
  assert.match(p._devicesCard(), /Washer/);
  p._data.consumers = consumers.map((c) => ({ ...c, kw: c.key === 'c' ? 0.001 : 0 }));
  const live = p._devicesCard(true);
  assert.match(live, /Washer/);
  assert.doesNotMatch(live, /Dryer/);
  const next = p._devicesCard();
  assert.doesNotMatch(next, /Washer/);
  assert.match(next, /Dryer/);
});

test('overview machines card hides devices that display zero consumption', () => {
  const consumers = [
    { key: 'a', name: 'Water heater', kind: 'water_heater', kwh: 2.4, kw: 0 },
    { key: 'b', name: 'Washer', kind: 'other', kwh: 0, kw: 0.001 },
    { key: 'e', name: 'Fridge', kind: 'other', kwh: 0.05, kw: 0 },
    { key: 'c', name: 'Dryer', kind: 'other', kwh: 0, kw: 0 },
    { key: 'd', name: 'Oven', kind: 'other', kwh: 0, kw: null },
    { key: 'f', name: 'Standby AC', kind: 'other', kwh: 0.01, kw: 0.0004 },
  ];
  const p = panel('en', { ...snapshot, consumers });
  const html = p._overview();
  const box = html.match(/<section class="box"><div class="hd"><h3>Machines<\/h3>[\s\S]*?<\/section>/)?.[0];
  assert.ok(box);
  assert.match(box, /Water heater/);
  assert.match(box, /Washer/);
  assert.match(box, /Fridge/);
  assert.doesNotMatch(box, /Dryer/);
  assert.doesNotMatch(box, /Oven/);
  assert.doesNotMatch(box, /Standby AC/);

  const idle = panel('en', {
    ...snapshot,
    consumers: [
      { key: 'c', name: 'Dryer', kind: 'other', kwh: 0.02, kw: 0 },
      { key: 'd', name: 'Oven', kind: 'other', kwh: 0, kw: null },
    ],
  });
  assert.doesNotMatch(idle._overview(), /<h3>Machines<\/h3>/);
});
