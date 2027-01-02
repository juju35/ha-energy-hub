// ── energy-hub-panel ─────────────────────────────────────────────────────────
import { EH_ICONS, ENERGY_HUB_PANEL_VERSION, ehChartPointer, ehCopyText } from "./core.js";
import { EH_I18N, EH_LANGS } from "./strings.js";
import { EH_AMBER, EH_BLUE, EH_GREEN, EH_OK, EH_RED, EH_REST, EH_TEAL, EH_VIOLET, ehEsc, ehIcon, ehInk, ehPill, ehSubtabs, ehTicks, ehTint } from "./colours-helpers.js";
import { ehBindEnergies, ehCalendarMonth, ehThisMonth, ehStrip } from "./energies-view.js";
import { ehConsumerDay, ehFlowLink, ehFlowPortrait } from "./flow-portrait.js";
import { ehAlertsTab, ehHeader, ehHeaderScene, ehHeaderState, ehModuleChoice, ehModuleLayout, ehTabs } from "./header.js";
import { ehAlertRow, ehBindHousehold, ehHouseholdSettings } from "./household-settings.js";
import { ehLookAt, ehMoment } from "./now-view.js";
import { ehHeating } from "./heating-view.js";
import { ehHomeBudget, ehHomeConsumption, ehHomeFlow, ehHomeMeters, ehHouseholdRules, ehHomeOverview, ehHour, ehSegments, ehStat, ehBindMeters, ehBindConsumption } from "./home-view.js";
import { ehBindContracts, ehContracts, ehContractsTab } from "./contracts-view.js";
import { ehBindPlan, ehPlanner, ehSimTab, ehSimulator, ehClock } from "./plan-view.js";
import { EH_CSS, EH_UI_CSS } from "./styles.js";
import { ehBindInvoices, ehInvoices } from "./invoices-view.js";
import { ehBindStats, ehDayOf, ehSpell } from "./stats-view.js";
import { ehAppliances, ehBindUsages, ehLoadUsages, ehUsages, ehCompactFlow, ehConsumerBadge, ehDisplayName, ehMeasure, ehDeviceList, ehSolarNumber, ehSolarProfile, ehFeature, ehSolarEnergy, ehBindSolar } from "./usages-view.js";
import { ENERGY_HUB_PHONE_CSS } from "./phone.js";
import { ehMorphNode, rcMorph, rcOn, rcSet, ehHoldScroll } from "./in-place-redraw.js";

// Contrast (ha-* charter: soft-shadowed cards): the cards stand out from the page and their rows from the cards, in a
// light theme (deeper soft shadow, rows tinted from the text colour) as in a dark one (cards raised a step with a thin
// edge). An adopted stylesheet, so it survives every render and comes after the panel's own styles.
const HA_PANEL_CONTRAST_CSS = `:host { --ha-card-box-shadow:0 1px 3px rgba(31,35,40,.10), 0 12px 30px rgba(47,111,222,.16); --secondary-background-color:color-mix(in srgb, var(--primary-text-color, #1f2328) 7%, var(--card-background-color, #fff)); }
:host(.contrast-dark) { --card-background-color:color-mix(in srgb, #fff 12%, var(--primary-background-color, #111)); --ha-card-background:var(--card-background-color); --secondary-background-color:color-mix(in srgb, #fff 19%, var(--primary-background-color, #111)); --ha-card-box-shadow:inset 0 0 0 1px rgba(255,255,255,.08), 0 10px 26px rgba(0,0,0,.45); }
.box { box-shadow:var(--ha-card-box-shadow); }`;

/** Applies the contrast stylesheet once the shadow root exists, and follows Home Assistant's dark mode. */
function haPanelContrast(el, hass) {
  el.classList?.toggle("contrast-dark", Boolean(hass?.themes?.darkMode));
  const root = el.shadowRoot;
  if (el._contrastSheet) return;
  if (!root) {
    // The shadow root comes with the first render: try again right after it
    setTimeout(() => el.shadowRoot && !el._contrastSheet && haPanelContrast(el, hass), 0);
    return;
  }
  try {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(HA_PANEL_CONTRAST_CSS);
    root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet];
    el._contrastSheet = sheet;
  } catch (_err) {
    // No constructable stylesheet (tests): the panel keeps its own styles
  }
}

let EH_PANEL_SHEET = null;
function ehAdoptStyles(root) {
  if (!root || !Array.isArray(root.adoptedStyleSheets) || typeof CSSStyleSheet === 'undefined') return false;
  try {
    if (!EH_PANEL_SHEET) {
      EH_PANEL_SHEET = new CSSStyleSheet();
      EH_PANEL_SHEET.replaceSync(`${EH_CSS}${ENERGY_HUB_PHONE_CSS}${EH_UI_CSS}`);
    }
    if (!root.adoptedStyleSheets.includes(EH_PANEL_SHEET)) {
      root.adoptedStyleSheets = [EH_PANEL_SHEET, ...root.adoptedStyleSheets];
    }
    return true;
  } catch (_err) {
    return false;
  }
}

// Tries, one a second then one every 5 seconds: Home Assistant answers minutes before a large home is all loaded.
const EH_RESTART_TRIES = 70;

export class EnergyHubPanel extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: 'open' });
    this._data = null;
    this._settings = null;
    this._rebuildMsg = null;
    this._rebuilding = false;
    this._tab = new URLSearchParams(location.search).get('tab') || 'overview';
    this._battery = 'all';
    this._cellMetric = 'deviation';
    this._cell = null;
    this._rate = 3;
    this._period = 'today';
    this._sub = null;
    this._node = null;
    this._snips = [];
    this._collapsed = false;
    this._error = null;
    // Pressed / released anywhere in the panel: see _deferRender.
    this._onRelease = () => {
      if (!this._pressing) return;
      this._pressing = false;
      if (this._renderLater) this._deferRender();
    };
    this.shadowRoot.addEventListener?.('pointerdown', () => {
      this._pressing = true;
    });
    for (const type of ['pointerup', 'pointercancel']) {
      this.shadowRoot.addEventListener?.(type, this._onRelease);
    }
  }

  set hass(hass) {
    haPanelContrast(this, hass);
    const first = !this._hass;
    const dark = this._dark;
    this._hass = hass;
    this._loadLang();
    if (first) this._connect();
    // Switched between light and dark: the header's scene and the charts' colours follow.
    else if (dark !== this._dark) this._softRender();
  }

  get hass() {
    return this._hass;
  }

  set narrow(v) {
    this._narrow = v;
  }

  connectedCallback() {
    if (!this.shadowRoot.innerHTML) this._render();
    for (const type of ['pointerup', 'pointercancel']) {
      globalThis.window?.addEventListener?.(type, this._onRelease);
    }
    // Crossing 600 px (a phone turned, a window resized) redraws the Overview for its width (#81).
    if (typeof matchMedia === 'function' && !this._narrowQuery) {
      this._narrowQuery = matchMedia('(max-width: 600px)');
      this._wideQuery = matchMedia('(min-width: 1360px)');
      this._onNarrow = () => this._data && this._tab === 'overview' && this._render(true);
      for (const query of [this._narrowQuery, this._wideQuery]) query.addEventListener?.('change', this._onNarrow);
    }
    if (this._hass && !this._unsub) this._connect();
    if (this._data && this._tab === 'overview') this._fitPortrait?.();
  }

  disconnectedCallback() {
    for (const type of ['pointerup', 'pointercancel']) {
      globalThis.window?.removeEventListener?.(type, this._onRelease);
    }
    for (const query of [this._narrowQuery, this._wideQuery]) query?.removeEventListener?.('change', this._onNarrow);
    this._narrowQuery = this._wideQuery = null;
    this._portraitObserver?.disconnect();
    this._portraitObserver = null;
    this._unsub?.then((u) => u()).catch(() => {});
    this._unsub = null;
    this._turn = (this._turn || 0) + 1;
    this._connection?.removeEventListener?.('ready', this._onReady);
    this._connection = null;
  }

  _applyLive(patch) {
    const d = this._data;
    if (!d) return;
    d.live = { ...d.live, ...patch.live };
    if (patch.batteries && d.batteries) {
      const items = patch.batteries.items || {};
      d.batteries = {
        ...d.batteries,
        // Null is an answer too: no autonomy to tell while the home draws nothing.
        fleet: patch.batteries.fleet,
        autonomy_h: patch.batteries.autonomy_h,
        items: (d.batteries.items || []).map((it) => (items[it.key] ? { ...it, ...items[it.key] } : it)),
      };
    }
    if (patch.consumers && d.consumers) {
      d.consumers = d.consumers.map((c) => (Object.hasOwn(patch.consumers, c.key) ? { ...c, kw: patch.consumers[c.key] } : c));
    }
    if (patch.sub_consumers && d.sub_consumers) {
      d.sub_consumers = d.sub_consumers.map((c) => (Object.hasOwn(patch.sub_consumers, c.key) ? { ...c, kw: patch.sub_consumers[c.key] } : c));
    }
    if (d.outlook && Object.hasOwn(patch, 'surplus')) d.outlook = { ...d.outlook, surplus: patch.surplus };
    if (d.home && Object.hasOwn(patch, 'eur_per_hour')) d.home = { ...d.home, eur_per_hour: patch.eur_per_hour };
  }

  _liveBannerKey() {
    if (!this._data) return '';
    const state = ehHeaderState(this);
    const L = this._data.live || {};
    const batt = (L.battery_kw || 0) > 0.05 ? 1 : (L.battery_kw || 0) < -0.05 ? -1 : 0;
    const grid = (L.grid_kw || 0) < -0.05 ? -1 : (L.grid_kw || 0) > 0.05 ? 1 : 0;
    return `${state.colour}|${!!state.producing}|${!!state.cloudy}|${batt}|${grid}`;
  }

  _bindLiveRegion(el) {
    rcOn(el.querySelector('[data-loads-toggle]'), 'click', () => {
      this._showAllLoads = !this._showAllLoads;
      this._render();
      this.shadowRoot.querySelector('[data-loads-toggle]')?.focus({ preventScroll: true });
    });
    rcOn(el.querySelector('[data-ui-mode]'), 'click', () => {
      this._uiCompact = !this._compactFlow;
      this._render();
      this.shadowRoot.querySelector('[data-ui-mode]')?.focus({ preventScroll: true });
    });
    for (const tabEl of el.querySelectorAll('[data-tab]')) {
      rcOn(tabEl, 'click', () => {
        // The bell and the alerts of a home without solar open the alerts of the settings.
        if ('alerts' in tabEl.dataset) this._sub = 'alerts';
        this._setTab(tabEl.dataset.tab);
      });
    }
  }

  // What the header says between two snapshots, written in place. Its scene is drawn again only when what it shows
  // changes (charging, selling...): a grid kept around zero by a battery changes side all the time.
  _liveBanner() {
    const root = this.shadowRoot;
    const state = ehHeaderState(this);
    const setText = (sel, parts) => {
      const el = root.querySelector(sel);
      const text = parts.filter(Boolean).join(' · ');
      if (el && el.textContent !== text) el.textContent = text;
    };
    setText('.banner .pill.state .long', [state.pill]);
    setText('.banner .pill.state .short', [state.short]);
    setText('.banner .sub .long', state.sub);
    setText('.banner .sub .short', state.brief);
    const key = this._liveBannerKey();
    if (key === this._bannerKey) return;
    this._bannerKey = key;
    const banner = root.querySelector('.banner');
    const scene = root.querySelector('.banner .scene');
    if (!banner || !scene) return;
    const { style, drawing } = ehHeaderScene(this, state);
    rcSet(banner, 'style', style);
    ehMorphNode(scene, drawing);
  }

  // Between two snapshots, only what tells a power now is written, and only on the Overview: the other tabs keep their
  // header live and wait for the snapshot. No block comes or goes here, the page would move under the reader.
  _renderLive() {
    if (this._moduleDrag) return;
    const root = this.shadowRoot;
    // In a tab of the browser that is not shown, the next snapshot is soon enough.
    if (!this._data || !this._settings || !root?.querySelector || globalThis.document?.hidden) return;
    // Read before anything is written: no layout is forced for it.
    const scroll = root.querySelector('.scroll');
    const top = scroll?.scrollTop || 0;
    const end = scroll && top > 0 ? scroll.scrollHeight - scroll.clientHeight : 0;
    const box = this._tab === 'overview' ? root.querySelector('.ui-diagram') : null;
    // Scrolled past, the flow waits for the snapshot: a row more or less in it would move what is being read.
    const past = box?.getBoundingClientRect?.().bottom <= 0;
    this._liveBanner();
    // The page is no longer the one of the last full drawing.
    this._drawn = null;
    if (!box) return;
    if (!past) {
      const portrait = root.querySelector('.flow-portrait');
      rcMorph(box, this._flowCardBody(this._data.home ? ehHomeFlow : null));
      this._bindLiveRegion(box);
      // Kept in place, the portrait is still followed by its observer, and drawn for its last width.
      if (root.querySelector('.flow-portrait') !== portrait) this._fitPortrait();
    }
    if (!this._data.home) {
      const devices = root.querySelector('.ov-consumption');
      const list = devices && this._devicesCard(true);
      if (list) {
        ehMorphNode(devices, list);
        this._bindLiveRegion(devices);
      }
      const moment = root.querySelector('.moment');
      const now = moment && ehMoment(this, '');
      if (now) ehMorphNode(moment, now);
    }
    // A page that got shorter at its end would be pulled up by the browser.
    if (top > 0) {
      ehHoldScroll(scroll, Math.min(top, end));
      if (scroll.scrollTop !== top) scroll.scrollTop = top;
    }
  }

  /** Draws the page again without interrupting what is being done on it. */
  _softRender() {
    // Typing in the Entities form: wait for the field to lose focus, or the 30-second push would wipe it.
    // Dragging across today's chart: wait for the drag to end, or the render would drop the pointer (#81).
    // Dragging a module: the release draws the new data anyway.
    if (this._moduleDrag) return;
    if (this._chartPointer != null || this._chartTouch || this.shadowRoot.activeElement?.classList?.contains('entin')) this._renderLater = true;
    else this._render(true);
  }

  async _connect(quiet = false) {
    // Home Assistant back after a restart: the subscription is refused while Energy Hub is not loaded, and nothing
    // would ask for it again.
    if (this._connection !== this._hass.connection) {
      this._onReady ??= () => this._resubscribe(EH_RESTART_TRIES);
      this._connection?.removeEventListener?.('ready', this._onReady);
      this._connection = this._hass.connection;
      this._connection.addEventListener?.('ready', this._onReady);
    }
    try {
      // Asked with the snapshot, not after it: the first drawing waits for both, or the Overview would show its detailed
      // flow for a moment before the compact one chosen in the settings.
      const asked = this._hass.callWS({ type: 'energy_hub/settings' });
      asked.catch(() => {}); // Told below, once the subscription has answered
      const subPromise = this._hass.connection.subscribeMessage(
        (data) => {
          if (this.isConnected === false) return;
          if (data?.patch) {
            if (!this._data) return;
            this._applyLive(data);
            if (!this._settings) return;
            this._renderLive();
            return;
          }
          this._data = data;
          if (!this._settings) return;
          // The uses are read again with each snapshot: drawn once, when both are there.
          if (this._tab === 'usages' && this._usages && this._hass?.user?.is_admin) ehLoadUsages(this);
          else {
            this._softRender();
            if (this._tab === 'usages') ehLoadUsages(this);
          }
        },
        { type: 'energy_hub/subscribe' },
      );
      this._unsub = subPromise;
      const unsub = await subPromise;
      if (this.isConnected === false || this._unsub !== subPromise) {
        unsub?.();
        return;
      }
      const settings = await asked;
      if (this.isConnected === false) return;
      this._settings = settings;
      this._error = null;
      this._render();
    } catch (err) {
      if (quiet) throw err;
      if (this.isConnected === false) return;
      this._error = err?.message || String(err);
      this._render();
      // Opened while Home Assistant starts
      if (['not_loaded', 'unknown_command'].includes(err?.code)) this._resubscribe(EH_RESTART_TRIES);
    }
  }

  /** Entity ids typed in a field that this Home Assistant does not know (outlined, still savable as a fallback). */
  _unknownEntities(value) {
    const states = this._hass?.states || {};
    return value
      .split(/[\s,]+/)
      .filter(Boolean)
      .filter((id) => !states[id]);
  }

  /** Subscribes again, until Energy Hub answers: after a setting that reloads it, or a restart of Home Assistant. */
  async _resubscribe(tries = 15) {
    this._turn = (this._turn || 0) + 1;
    const turn = this._turn;
    this._unsub?.then((u) => u()).catch(() => {});
    this._unsub = null;
    for (let i = 0; i < tries; i += 1) {
      await new Promise((r) => setTimeout(r, i < 15 ? 1000 : 5000));
      // Left, or asked again meanwhile
      if (this.isConnected === false || turn !== this._turn) return;
      try {
        await this._connect(true);
        return;
      } catch (_err) {
        if (turn !== this._turn) return;
        this._unsub = null;
      }
    }
    if (this.isConnected === false) return;
    this._error ||= 'Energy Hub did not come back after the reload';
    this._render();
  }

  // ---------- helpers
  get _lang() {
    const full = this._hass?.locale?.language || this._hass?.language || 'en';
    if (EH_LANGS.includes(full)) return full;
    const base = full.split('-')[0];
    return EH_LANGS.includes(base) ? base : 'en';
  }

  async _loadLang() {
    const lang = this._lang;
    if (lang === 'en' || EH_I18N[lang] || this._loading === lang) return;
    // Not found, or offline: asked again in a minute, not at each change of the house.
    if (this._langFailed?.lang === lang && Date.now() - this._langFailed.at < 60000) return;
    this._loading = lang;
    try {
      const res = await fetch(`/energy_hub_static/i18n/${lang}.json?v=${ENERGY_HUB_PANEL_VERSION}`);
      if (res.ok) {
        EH_I18N[lang] = await res.json();
        if (this.isConnected !== false) this._render();
      }
    } catch (_err) {
      // English stays
    }
    if (!EH_I18N[lang]) this._langFailed = { lang, at: Date.now() };
    this._loading = null;
  }

  get _locale() {
    return this._hass?.locale?.language || this._hass?.language || 'en';
  }

  get _compactFlow() {
    return this._uiCompact ?? (this._settings?.flow_view === 'compact');
  }

  _t(path, params = {}, fallback = null) {
    const get = (dict) => path.split('.').reduce((o, k) => (o == null ? o : o[k]), dict);
    let s = get(EH_I18N[this._lang]) ?? get(EH_I18N.en) ?? fallback ?? path;
    if (typeof s !== 'string') return s;
    for (const [k, v] of Object.entries(params)) s = s.replaceAll(`{${k}}`, () => String(v));
    return s;
  }

  _num(v, d = 1) {
    if (v == null || Number.isNaN(v)) return '–';
    return new Intl.NumberFormat(this._hass?.locale?.language || 'en', { minimumFractionDigits: d, maximumFractionDigits: d }).format(v);
  }

  // A power under 1 kW in W, a larger one in kW: everywhere the same (#162).
  _kw(v) {
    if (v == null || Number.isNaN(v)) return '–';
    const w = Math.round(Math.abs(v) * 1000);
    return w < 1000 ? this._w(w) : `${this._num(w / 1000, w < 10000 ? 1 : 0)} kW`;
  }

  _w(v) {
    return v == null ? '–' : `${this._num(v, 0)} W`;
  }

  _kwh(v) {
    return v == null ? '–' : `${this._num(v, v < 10 ? 1 : 0)} kWh`;
  }

  _pct(v, d = 0) {
    return v == null ? '–' : `${this._num(v * 100, d)} %`;
  }

  _eur(v, d = 2) {
    if (v == null) return '–';
    const currency = this._data?.currency || 'EUR';
    try {
      return new Intl.NumberFormat(this._hass?.locale?.language || 'en', { style: 'currency', currency, minimumFractionDigits: d, maximumFractionDigits: d }).format(v);
    } catch (_err) {
      return `${this._num(v, d)} ${currency}`;
    }
  }

  _hm(minute) {
    const h = Math.floor(minute / 60);
    const m = Math.round(minute % 60);
    return this._lang === 'fr' ? `${h} h ${String(m).padStart(2, '0')}` : `${h}:${String(m).padStart(2, '0')}`;
  }

  _minute(ts) {
    const d = new Date(ts * 1000);
    const zone = this._hass?.config?.time_zone;
    if (zone && Number.isFinite(d.getTime())) {
      if (this._clockZone !== zone) {
        this._clockFmt = new Intl.DateTimeFormat('en-GB', { timeZone: zone, hourCycle: 'h23', hour: '2-digit', minute: '2-digit' });
        this._clockZone = zone;
      }
      const [h,m] = this._clockFmt.format(d).split(':').map(Number);
      return h * 60 + m;
    }
    return d.getHours() * 60 + d.getMinutes();
  }

  _time(ts) {
    return this._hm(this._minute(ts));
  }

  // Place chart axes in the installation's day, even for a remote browser.
  _dayAt(hour) {
    const ts = Math.floor(Date.parse(this._data.generated) / 60000) * 60;
    const target = hour * 60;
    const guess = ts + (target - this._minute(ts)) * 60;
    // The offset can differ at midnight on a daylight-saving transition.
    const correction = (target - this._minute(guess) + 2160) % 1440 - 720;
    return guess + correction * 60;
  }

  get _dark() {
    return !!this._hass?.themes?.darkMode;
  }

  // The grid import's colour, in the flow and the charts: a solid grey a step away from the secondary text colour of
  // the forecast's dashes, darker on a light theme and lighter on a dark one (#57).
  get _gridInColour() {
    return this._dark ? '#D3D1C7' : '#5F5E5A';
  }

  _setTab(tab) {
    this._tab = tab;
    this._moduleDraft = null;
    this._modulesMessage = '';
    this._chartHover = null;
    this._clearing = false;
    if (tab === 'usages') ehLoadUsages(this);
    const url = new URL(location.href);
    url.searchParams.set('tab', tab);
    history.replaceState(history.state, '', url);
    this._render();
    this.shadowRoot.querySelector('.scroll')?.scrollTo({ top: 0 });
  }

  _header() {
    return ehHeader(this);
  }

  // ---------- shared bits
  // A tile B: neutral background, round badge tinted from `c`, bold name, and the status line in `subColor` when given.
  _tile(icon, c, label, value, sub, subColor) {
    return `<div class="tile"><div class="pa" style="${ehTint(c)}">${ehIcon(icon, 18)}</div><div class="tt"><div class="t1">${ehEsc(label)}</div><div class="t2">${value}</div><div class="t3" style="color:${subColor ? ehInk(subColor) : 'var(--secondary-text-color)'}">${sub}</div></div></div>`;
  }

  // Items (strings, panels) by their system, in order of first appearance ('' for those without one).
  _bySystem(items) {
    const groups = new Map();
    for (const it of items) {
      const key = it.system || '';
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(it);
    }
    return groups;
  }

  _box(title, hint, body) {
    return `<section class="box"><div class="hd"><h3>${ehEsc(title)}</h3>${hint ? `<span class="hint">${ehEsc(hint)}</span>` : ''}</div>${body}</section>`;
  }

  /** The alerts as tiles; `kinds` keeps only some of them. */
  _alertTiles(kinds = null) {
    const d = this._data;
    const alerts = kinds ? d.alerts.filter((a) => kinds.includes(a.kind)) : d.alerts;
    if (!alerts.length) return '';
    const tiles = alerts.map((a) => {
      const tpl = this._t(`alerts.${a.kind}`);
      if (!Array.isArray(tpl)) return '';
      const p = {
        kwh: this._kwh(a.kwh),
        days: a.days ?? a.days_week ?? '',
        name: a.name ?? '',
        pct: a.relative != null ? `−${this._num((1 - a.relative) * 100, 0)} %` : '',
        unit: a.unit ?? '',
        from: a.periods?.length ? this._time(a.periods[0][0]) : a.start != null ? this._hm(a.start) : '',
        to: a.periods?.length ? this._time(a.periods[a.periods.length - 1][1]) : a.end != null ? this._hm(a.end) : '',
        battery: a.battery ?? '',
        cell: a.cell ?? '',
        kw: this._kw(a.kw),
        entities: (a.entities || []).join(', '),
        use: a.use ?? '',
        usual: a.usual ?? '',
        hours: a.hours ?? '',
        ratio: a.ratio != null ? this._pct(a.ratio) : '',
        eur: a.eur != null ? this._eur(a.eur) : '',
        before: a.before ?? '',
        after: a.after ?? '',
        price: a.price != null ? this._num(a.price, 4) : '',
        kva: a.kva ?? '',
        day: a.day ? new Date(`${a.day}T12:00`).toLocaleDateString(this._locale, { day: 'numeric', month: 'long' }) : '',
      };
      if (a.kind === 'soiling') p.pct = this._pct(a.loss, 1);
      const color = a.severity === 'error' ? EH_RED : a.severity === 'info' ? EH_BLUE : EH_AMBER;
      const icon = { clipping: 'alert-outline', string_lagging: 'solar-panel', shading: 'weather-cloudy-alert', soiling: 'water-off', cell_drift: 'scale-balance', battery_exchange: 'arrow-left-right', stale: 'power-plug-off-outline', leak: 'water-outline', unusual_water: 'water-outline', suspected_leak: 'water-outline', high_use: 'water-outline', away_use: 'water-outline', late_reading: 'water-outline', unusual_gas: 'fire', heating_drift: 'fire', budget: 'piggy-bank-outline', standby: 'power-plug-off-outline', scarce_day: 'flash-outline', power: 'flash-outline', refill: 'toilet', long_flow: 'water-outline', laundry: 'washing-machine', tank: 'propane-tank-outline', appliance_drift: 'trending-up' }[a.kind];
      const fill = (s) => Object.entries(p).reduce((acc, [k, v]) => acc.replaceAll(`{${k}}`, () => String(v)), s);
      return `<button class="alert" ${ehAlertsTab(this._data) === 'settings' ? 'data-tab="settings" data-alerts' : 'data-tab="losses"'}><div class="pa" style="${ehTint(color)}">${ehIcon(icon, 18)}</div><div class="tt"><div class="a1">${ehEsc(fill(tpl[0]) + (a.energy ? ` · ${a.name || this._t(`hv.meter.${a.energy}`)}` : ''))}</div><div class="a2" style="color:${ehInk(color)}">${ehEsc(fill(tpl[1]))}</div></div>${ehIcon('chevron-right', 18)}</button>`;
    });
    return `<div class="grid-auto">${tiles.join('')}</div>`;
  }

  // ---------- Overview
  _flow(compact = false, canOpen = false) {
    const d = this._data;
    const L = d.live;
    const fleet = d.batteries.fleet;
    const items = d.batteries.items;
    const pv = L.pv_kw || 0;
    const load = L.load_kw || 0;
    const grid = L.grid_kw || 0;
    const batt = L.battery_kw || 0;
    const flowPath = ehFlowLink;
    // Charging from the solar surplus is drawn solar → battery (#76): the surplus left once the home is served, capped at
    // the charging power; the rest of the charge (or the discharge) stays on the home ↔ battery link. An estimate for the
    // drawing only, not a measure of where the energy comes from; without a solar or a home reading, all of it stays on
    // the home link.
    let pvBattery = fleet && Number.isFinite(L.pv_kw) && Number.isFinite(L.load_kw) ? Math.min(Math.max(0, batt), Math.max(0, pv - Math.max(0, load))) : 0;
    // A SolarFlow can charge directly from its DC array while the house imports,
    // and its AC input can carry rooftop solar too. Never equate AC with grid import.
    if (items.length === 1 && batt > 0 && pv > 0 && Number.isFinite(L.grid_kw)) {
      const { dc_input_kw: dc, ac_input_kw: ac } = items[0];
      if (Number.isFinite(dc) && Number.isFinite(ac) && dc >= 0 && ac >= 0 && dc + ac > 0) {
        const imported = grid > .02 ? grid : 0;
        pvBattery = Math.min(pv, batt - Math.min(imported, ac, batt * ac / (dc + ac)));
      }
    }
    const pvHome = Math.min(pv - pvBattery, load);
    const homeBattery = batt - pvBattery;
    // Each node is tinted from its colour, as the round tinted badges of the ha-* cards: a translucent badge and a status
    // line mixed with the text colour, so both read on a light or a dark theme.
    const node = (x, y, icon, c, label, value, sub, extra = '') =>
      `<foreignObject x="${x}" y="${y}" width="180" height="62"><div xmlns="http://www.w3.org/1999/xhtml" class="node"><div class="pa" style="background:color-mix(in srgb, ${c} 18%, transparent);color:${c}">${ehIcon(icon, 18)}</div><div class="tt"><div class="t1">${label}</div><div class="t2">${value}</div>${sub ? `<div class="t3" style="color:color-mix(in srgb, ${c} 75%, var(--primary-text-color))">${sub}</div>` : ''}${extra}</div></div></foreignObject>`;
    const label = (x, y, kw) => (Math.abs(kw) < 0.02 ? '' : `<g><rect x="${x - 30}" y="${y - 11}" width="60" height="20" rx="10" fill="var(--card-background-color)" stroke="var(--divider-color)"/><text x="${x}" y="${y + 3}" text-anchor="middle" class="svgt">${this._kw(kw)}</text></g>`);
    const battName = items.length > 1 ? this._t('batteries_n', { n: items.length }) : this._t('battery');
    // No battery whose power is read: unknown, not idle (#153).
    const unread = items.length && items.every((b) => b.power_kw == null);
    const battState = unread && !(fleet?.soc >= 99) ? '–' : batt > 0.05 ? this._t('charging') : batt < -0.05 ? this._t('discharging') : fleet?.soc >= 99 ? this._t('full') : this._t('idle');
    const full = items.length === 1 && items[0].hours_to_full != null ? this._t('full_at', { v: this._time(Date.now() / 1000 + items[0].hours_to_full * 3600) }) : '';
    // The energy of the day beside each live power (#54): produced, consumed, and bought / sold for the grid.
    const T = d.today || {};
    const day = (v) => (v == null ? '' : `<span class="tday" title="${ehEsc(`${this._kwh(v)} ${this._t('today')}`)}">${ehEsc(this._kwh(v))}</span>`);
    // Bought and sold today, each with its unit and named in a tooltip; the arrows follow the drawing, where the
    // grid sits right of the home: imported energy flows left to the home, exported energy right to the grid (#57).
    const gridIo = (arrow, key, v) => `<span title="${ehEsc(`${this._t(`role.${key}`)} · ${this._kwh(v)} ${this._t('today')}`)}">${arrow} ${ehEsc(this._kwh(v))}</span>`;
    const gridDay = T.import_kwh != null || T.export_kwh != null ? `${gridIo('←', 'grid_import_energy', T.import_kwh || 0)} · ${gridIo('→', 'grid_export_energy', T.export_kwh || 0)}` : '';
    const socBar = fleet?.soc != null ? `<div class="soc"><div style="width:${fleet.soc}%"></div></div>` : '';
    // Large consumers under the home: those drawing the most now (then today), each fed from the home, with the
    // power drawn and, on a smaller line, the energy drawn today (#54).
    const byPower = (a, b) => (b.kw || 0) - (a.kw || 0) || (b.kwh || 0) - (a.kwh || 0);
    const all = this._consumers();
    if (compact) return ehCompactFlow(this, { L, fleet, pvHome, pvBattery, homeBattery, grid, battName, battState, full, socBar, cons: all, canOpen });
    // The part of a machine known by its energy only (the heating of a heat pump) has no power of its own (#171).
    const inside = this._consumers(d.sub_consumers).filter((c) => !c.counter);
    all.sort(byPower);
    // Six to a row on a wide screen (#161), four elsewhere.
    const wide = this._isWide() && (all.length > 4 || inside.length > 4);
    const most = wide ? 6 : 4;
    const cons = all.slice(0, most);
    // The one with devices inside it that used the most today always stays: its row would come and go with its power,
    // and move the page under it.
    const kept = all.filter((c) => inside.some((x) => x.parent === c.key)).sort((a, b) => (b.kwh || 0) - (a.kwh || 0))[0];
    if (kept && !cons.includes(kept)) cons[most - 1] = kept;
    // Under them, the largest devices counted inside one of those (#136), each fed from its own parent.
    const subs = inside.filter((c) => cons.some((x) => x.key === c.parent)).sort(byPower).slice(0, most);
    let o = `<svg class="flow${wide ? ' wide' : ''}" viewBox="${wide ? '-160 0 1000' : '0 0 680'} ${subs.length ? 398 : cons.length ? 312 : 228}" role="img" aria-label="${ehEsc(this._t('energy_flow'))}">`;
    const mw = 150;
    const middle = (list, i) => 340 + (i - (list.length - 1) / 2) * (mw + 12);
    // The links of those drawing the most on top: the track of one at rest would hide their dots.
    let links = '';
    let tiles = '';
    const tile = (c, cx, y, x0, y0) => {
      links = flowPath(`M${x0} ${y0} C${x0} ${y0 + 18} ${cx} ${y - 18} ${cx} ${y}`, c.kw || 0, c.color) + links;
      const parent = cons.find((x) => x.key === c.parent);
      const title = [parent ? `${parent.name} › ${c.name}` : c.name, `${this._kwh(c.kwh || 0)} ${this._t('today')}`, c.solar_share != null ? this._t('solar_share', { v: this._pct(c.solar_share) }) : ''].filter(Boolean).join(' · ');
      tiles += `<foreignObject x="${cx - mw / 2}" y="${y}" width="${mw}" height="58"><div xmlns="http://www.w3.org/1999/xhtml" class="node cnode" title="${ehEsc(title)}"><div class="pa" style="background:${c.color}22;color:${c.color}">${ehIcon(c.icon, 15)}</div><div class="tt"><div class="t1">${ehEsc(c.name)}</div><div class="t2">${this._kw(c.kw || 0)}</div><div class="t3 ckwh">${ehConsumerDay(this, c)}</div></div></div></foreignObject>`;
    };
    for (const [i, c] of subs.entries()) tile(c, middle(subs, i), 334, middle(cons, cons.findIndex((x) => x.key === c.parent)), 306);
    for (const [i, c] of cons.entries()) tile(c, middle(cons, i), 248, 340, 218);
    o += links + tiles;
    // Battery and grid trade with the home (#76), the battery also takes the solar surplus straight from the solar node,
    // on a curve from the solar's left side down to the battery's top, its label at the curve's middle. Each home link spans the 40 px gap between the
    // home (x 250–430) and its neighbour (battery x 30–210, grid x 470–650) at the nodes' mid-height, its power label
    // just above the gap, clear of the nodes and of the solar → home label. Each path runs from the home outwards, so
    // the direction flags keep their meaning: charging / exporting flow away from the home, discharging / importing
    // towards it.
    o += flowPath('M340 72 L340 156', pvHome, EH_GREEN);
    if (fleet) o += flowPath('M250 43 C170 43 120 90 120 156', pvBattery, EH_GREEN);
    if (fleet) o += flowPath('M250 187 L210 187', homeBattery, EH_TEAL, homeBattery < 0);
    o += flowPath('M430 187 L470 187', grid, grid < 0 ? EH_BLUE : this._gridInColour, grid > 0);
    o += label(378, 112, pvHome) + (fleet ? label(155, 75, pvBattery) + label(230, 144, homeBattery) : '') + label(450, 144, grid);
    o += node(250, 12, 'white-balance-sunny', EH_AMBER, this._t('solar'), `${this._kw(pv)}${day(T.pv_kwh)}`, L.peak_share != null ? this._t('of_peak', { v: this._pct(L.peak_share) }) : '');
    if (fleet) o += node(30, 156, 'battery-charging', EH_TEAL, `${battName} · ${battState}`, this._pct(fleet.soc == null ? null : fleet.soc / 100), full, socBar);
    o += node(250, 156, 'home-lightning-bolt-outline', 'var(--success-color, #43a047)', this._t('home'), `${this._kw(load)}${day(T.load_kwh)}`, load > 0 ? this._t('solar_share', { v: this._pct(Math.min(pvHome / load, 1)) }) : '');
    o += node(470, 156, 'transmission-tower', EH_BLUE, `${this._t('grid')} · ${grid < -0.02 ? this._t('exporting') : grid > 0.02 ? this._t('importing') : this._t('idle')}`, this._kw(grid), gridDay);
    return `${o}</svg>${ehFlowPortrait(this, { L, T, fleet, cons, subs, pvHome, pvBattery, homeBattery, grid, battName, battState, full })}`;
  }

  // The power bought at a point of today's curve: the main meter's import, plus the large consumers on a separate
  // meter, which it does not see but whose energy the day's import counts (#57). Null when nothing is known.
  _gridIn() {
    const separate = (this._data.consumers || []).filter((c) => c.separate_meter).map((c) => c.key);
    return (r) => {
      const own = separate.reduce((a, k) => a + Math.max(r.c?.[k] || 0, 0), 0);
      if (r.grid == null && !own) return null;
      return Math.max(r.grid || 0, 0) + own;
    };
  }

  // The large consumers of the snapshot, each with its colour and icon.
  _consumers(list = this._data.consumers) {
    const seen = {};
    return (list || []).map((c) => {
      const [shades, icon] = ehConsumerBadge(this,c);
      const n = (seen[c.kind] = (seen[c.kind] ?? -1) + 1);
      return { ...c, name: ehDisplayName(this, c.name), color: shades[n % shades.length], icon };
    });
  }

  _kpis() {
    const d = this._data;
    const T = d.today;
    const Y = d.yesterday;
    const trend = (a, b) => {
      if (a == null || b == null) return '';
      const pts = Math.round((a - b) * 100);
      return `<span style="color:${pts >= 0 ? 'var(--success-color,#43a047)' : 'var(--error-color,#db4437)'}">${pts >= 0 ? '▲' : '▼'} ${this._t('vs_yesterday', { v: `${Math.abs(pts)} ${this._t('pts')}` })}</span>`;
    };
    const losses = Object.entries(d.losses.today).filter(([k]) => !['potential', 'produced'].includes(k)).reduce((a, [, v]) => a + (v || 0), 0);
    const badges = [['solar-panel',EH_AMBER],['home-lightning-bolt-outline',EH_BLUE],['white-balance-sunny',EH_TEAL],['piggy-bank-outline',EH_VIOLET],['home-outline',EH_BLUE],['trending-down',EH_RED]];
    const kp = (label, value, sub, color) => {
      const [icon,ink] = badges.shift();
      return `<div class="kpi"><div class="k1"><span class="pa" style="${ehTint(ink)}">${ehIcon(icon,15)}</span>${ehEsc(label)}</div><div class="k2" ${color ? `style="color:${color}"` : ''}>${ehMeasure(value)}</div><div class="k3">${sub}</div></div>`;
    };
    return `<section class="box ov-stats"><div class="kpis">
      ${kp(this._t('production'), this._kwh(T.pv_kwh), T.expected_kwh == null ? '' : ehEsc(`${this._t('forecast')} · ${this._kwh(T.expected_kwh)}`))}
      ${kp(this._t('home'), this._kwh(T.load_kwh), ehEsc(`${this._t('grid')} · ${this._kwh(T.import_kwh)}`))}
      ${kp(this._t('self_consumption'), this._pct(T.self_consumption), trend(T.self_consumption, Y.self_consumption))}
      ${kp(this._t('saved'), this._eur(T.savings), ehEsc(this._t('resale', { v: this._eur(T.export_savings) })))}
      ${kp(this._t('self_sufficiency'), this._pct(T.self_sufficiency), trend(T.self_sufficiency, Y.self_sufficiency))}
      ${kp(this._t('losses'), this._kwh(losses), ehEsc(this._t('of_day', { v: this._eur(losses * (d.finances.import_price || 0)), p: d.losses.today.potential ? this._pct(losses / d.losses.today.potential) : '–' })), losses > 0.3 ? 'var(--error-color,#db4437)' : '')}
    </div></section>`;
  }

  _curve() {
    const d = this._data;
    const period = this._period;
    const seg = ehSegments(this);
    const chip = (c, label, dash) => `<span class="chip"><span style="width:14px;border-top:2px ${dash ? 'dashed' : 'solid'} ${c}"></span>${ehEsc(label)}</span>`;
    const cons = this._consumers();
    const consChips = cons.map((c) => `<span class="chip"><span style="width:12px;height:10px;border-radius:2px;background:${c.color};opacity:.7"></span>${ehEsc(c.name)}</span>`).join('');
    const hatchChip = `<span class="chip"><svg width="14" height="10" aria-hidden="true"><rect width="14" height="10" fill="url(#ehhatch)" stroke="${EH_RED}" stroke-width=".6"/></svg>${ehEsc(this._t('clipping'))}</span>`;
    const hatchDef = `<defs><pattern id="ehhatch" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="5" height="5" fill="${EH_RED}" fill-opacity=".08"/><line x1="0" y1="0" x2="0" y2="5" stroke="${EH_RED}" stroke-width="1.6" stroke-opacity=".7"/></pattern></defs>`;
    if (period !== 'today') {
      const rows = d.periods?.[period] || [];
      const W = 680;
      const x0 = 50;
      const x1 = 640;
      const max = Math.max(1, ...rows.map((r) => Math.max((r.pv || 0) + (r.clipped || 0), r.exp || 0, r.load || 0, r.import || 0, r.export || 0))) * 1.1;
      const Y = (v) => 190 - (v / max) * 160;
      const step = (x1 - x0) / Math.max(rows.length, 1);
      const bw = Math.max(Math.min(step * 0.62, 30), 3);
      let o = `<svg class="curve" viewBox="0 0 ${W} 214" role="img" aria-label="${ehEsc(this._t(`periods.${period}`))}">${hatchDef}`;
      for (const v of ehTicks(max)) {
        o += `<line x1="${x0}" x2="${x1}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(--divider-color)" stroke-width=".5"/><text class="svgt" x="${x0 - 8}" y="${Y(v) + 4}" text-anchor="end">${this._num(v, v % 1 ? 1 : 0)}</text>`;
      }
      o += '<text class="svgt" x="16" y="18">kWh</text>';
      const loadPts = [];
      const importPts = [];
      const exportPts = [];
      rows.forEach((r, i) => {
        const cx = x0 + step * (i + 0.5);
        const pvTop = Y(r.pv || 0);
        const label = period === '12m' ? new Date(`${r.d}-01T12:00`).toLocaleString(this._locale, { month: 'short' }) : new Date(`${r.d}T12:00`).toLocaleString(this._locale, period === '7d' ? { weekday: 'short' } : { day: 'numeric' });
        o += `<g><title>${ehEsc(label)} · ${ehEsc(this._t('production'))} ${this._kwh(r.pv)} · ${ehEsc(this._t('forecast'))} ${this._kwh(r.exp)} · ${ehEsc(this._t('consumption'))} ${this._kwh(r.load)}${r.import != null ? ` · ${ehEsc(this._t('role.grid_import_energy'))} ${this._kwh(r.import)}` : ''}${r.export != null ? ` · ${ehEsc(this._t('role.grid_export_energy'))} ${this._kwh(r.export)}` : ''}${cons.filter((c) => r.c?.[c.key]).map((c) => ` · ${ehEsc(c.name)} ${this._kwh(r.c[c.key])}`).join('')}${r.clipped ? ` · ${ehEsc(this._t('clipped', { v: this._kwh(r.clipped) }))}` : ''}</title>`;
        o += `<rect x="${(cx - bw / 2).toFixed(1)}" y="${pvTop.toFixed(1)}" width="${bw.toFixed(1)}" height="${(190 - pvTop).toFixed(1)}" rx="2" fill="#FAC775" stroke="${EH_AMBER}" stroke-width=".6"/>`;
        if (r.clipped > 0.01) o += `<rect x="${(cx - bw / 2).toFixed(1)}" y="${Y((r.pv || 0) + r.clipped).toFixed(1)}" width="${bw.toFixed(1)}" height="${(pvTop - Y((r.pv || 0) + r.clipped)).toFixed(1)}" fill="url(#ehhatch)" stroke="${EH_RED}" stroke-width=".6"/>`;
        // The large consumers' energies, stacked in a narrow bar inside the production bar.
        let base = 0;
        for (const c of cons) {
          const v = r.c?.[c.key] || 0;
          if (v <= 0) continue;
          o += `<rect x="${(cx - bw * 0.2).toFixed(1)}" y="${Y(base + v).toFixed(1)}" width="${(bw * 0.4).toFixed(1)}" height="${(Y(base) - Y(base + v)).toFixed(1)}" fill="${c.color}" fill-opacity=".75"/>`;
          base += v;
        }
        if (r.exp) o += `<line x1="${(cx - bw / 2 - 2).toFixed(1)}" x2="${(cx + bw / 2 + 2).toFixed(1)}" y1="${Y(r.exp).toFixed(1)}" y2="${Y(r.exp).toFixed(1)}" stroke="var(--secondary-text-color)" stroke-width="1.4" stroke-dasharray="3 2"/>`;
        o += '</g>';
        if (r.load != null) loadPts.push({ x: cx.toFixed(1), y: Y(r.load).toFixed(1), v: r.load });
        if (r.import != null) importPts.push({ x: cx.toFixed(1), y: Y(r.import).toFixed(1), v: r.import });
        if (r.export != null) exportPts.push({ x: cx.toFixed(1), y: Y(r.export).toFixed(1), v: r.export });
        const every = period === '30d' ? 5 : 1;
        if (i % every === 0 || i === rows.length - 1) o += `<text class="svgt" x="${cx.toFixed(1)}" y="208" text-anchor="middle">${ehEsc(label)}</text>`;
      });
      // Consumption, then the energy bought from and sold to the grid (#57), each a line of daily points.
      // A grid day with nothing bought (or sold) keeps its line on the axis but no point there.
      const dotted = (pts, color, width, skipZero = false) => (pts.length > 1 ? `<path d="M${pts.map((p) => `${p.x} ${p.y}`).join(' L')}" fill="none" stroke="${color}" stroke-width="${width}"/>${pts.filter((p) => !skipZero || p.v > 0.01).map((p) => `<circle cx="${p.x}" cy="${p.y}" r="2.2" fill="${color}"/>`).join('')}` : '');
      const hasImport = rows.some((r) => r.import > 0.01);
      const hasExport = rows.some((r) => r.export > 0.01);
      if (hasImport) o += dotted(importPts, this._gridInColour, 1.4, true);
      if (hasExport) o += dotted(exportPts, EH_BLUE, 1.4, true);
      o += dotted(loadPts, EH_VIOLET, 1.8);
      o += '</svg>';
      const total = rows.reduce((a, r) => a + (r.pv || 0), 0);
      const totalExp = rows.reduce((a, r) => a + (r.exp || 0), 0);
      const legend = `${chip(EH_AMBER, this._t('production'))}${chip('var(--secondary-text-color)', this._t('forecast'), true)}${chip(EH_VIOLET, this._t('consumption'))}${hasImport ? chip(this._gridInColour, this._t('role.grid_import_energy')) : ''}${hasExport ? chip(EH_BLUE, this._t('role.grid_export_energy')) : ''}${consChips}${rows.some((r) => r.clipped > 0.01) ? hatchChip : ''}`;
      this._curveMeta = null;
      return this._box(this._t('production'), '', `<div class="hd sub">${seg}<span class="hint">${ehEsc(this._t('produced_of', { a: this._kwh(total), b: this._kwh(totalExp) }))}</span></div><div class="legend">${legend}</div>${o}`);
    }
    const rows = d.curve;
    if (!rows.length) return '';
    // A narrow screen draws the day on a narrower canvas, so the labels keep a readable size (#81).
    const narrow = this._isNarrow();
    const W = narrow ? 360 : 680;
    const H = 214;
    const x0 = narrow ? 34 : 50;
    const x1 = W - x0;
    const t0 = this._dayAt(5);
    const t1 = t0 + 17 * 3600;
    const gridIn = this._gridIn();
    // A signed axis (#81): what flows out of the home — power sold and battery charging — is drawn below zero, the rest
    // above. Without export nor charging, the axis starts at zero as before.
    const gridOut = (r) => (r.grid == null ? null : Math.max(-r.grid, 0));
    const charge = (r) => (r.batt == null ? null : Math.max(r.batt, 0));
    // Both ends of the axis come from the plotted hours (5:00–22:00), not from the night before.
    const inRange = rows.filter((r) => r.t >= t0 && r.t <= t1);
    const max = Math.max(1, ...inRange.map((r) => Math.max(r.pv || 0, r.exp || 0, r.load || 0, gridIn(r) || 0, Math.max(-(r.batt || 0), 0))), d.inverter_max_kw || 0) * 1.1;
    const low = Math.max(0, ...inRange.map((r) => Math.max(gridOut(r) || 0, charge(r) || 0))) * 1.1;
    const X = (t) => x0 + ((t - t0) / (t1 - t0)) * (x1 - x0);
    const Y = (v) => 30 + ((max - Math.max(-low, Math.min(v, max))) / (max + low)) * 160;
    const y0 = Y(0).toFixed(1);
    const YS = (s) => 190 - (s / 100) * 160;
    // Gaps (#81): each row averages a 5-minute bucket, and a bucket missing from the history is not a measurement. A
    // line runs only over consecutive buckets (a measured zero is kept); a single missing bucket is bridged by a dotted
    // guide, a longer gap stays open. A lone bucket is drawn over its own five minutes.
    const STEP = 300;
    const nowT = Math.min(Date.parse(d.generated) / 1000 || Infinity, t1);
    const runs = (f) => {
      const out = [];
      const guides = [];
      let prev = null;
      for (const r of inRange) {
        const v = f(r);
        if (v == null || !Number.isFinite(v)) continue;
        const pt = { t: r.t, v };
        const dt = prev ? r.t - prev.t : Infinity;
        if (dt <= STEP * 1.5) out[out.length - 1].push(pt);
        else {
          if (dt <= STEP * 2.5) guides.push([prev, pt]);
          out.push([pt]);
        }
        prev = pt;
      }
      // A lone bucket spans its five minutes, but never past the snapshot's time: the open bucket of "now" after a gap
      // would otherwise reach into the future.
      const lone = (p) => [p, { t: Math.max(p.t, Math.min(p.t + STEP, nowT)), v: p.v }];
      return { out: out.map((run) => (run.length > 1 ? run : lone(run[0]))), guides };
    };
    const pathOf = (list, f = Y) => list.map((run) => run.map((p, i) => `${i ? 'L' : 'M'}${X(p.t).toFixed(1)} ${f(p.v).toFixed(1)}`).join(' ')).join(' ');
    const guideOf = ({ guides }, color, f = Y) =>
      guides.length ? `<path class="gap" d="${pathOf(guides, f)}" fill="none" stroke="${color}" stroke-width="1.2" stroke-dasharray="1 3" stroke-linecap="round"/>` : '';
    const line = (key, f = Y) => pathOf(runs((r) => r[key]).out, f);
    let o = `<svg class="curve${narrow ? ' narrow' : ''}" viewBox="0 0 ${W} ${H}" role="group" aria-label="${ehEsc(this._t('periods.today'))}">${hatchDef}`;
    const ticks = ehTicks(max);
    const tick = (v) => `<line x1="${x0}" x2="${x1}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(--divider-color)" stroke-width=".5"/><text class="svgt" x="${x0 - 8}" y="${Y(v) + 4}" text-anchor="end">${v < 0 ? '−' : ''}${this._num(Math.abs(v), v % 1 ? 1 : 0)}</text>`;
    for (const v of ticks) o += tick(v);
    for (let v = ticks[1] || 1; low && v <= low + 1e-9; v += ticks[1] || 1) o += tick(-Math.round(v * 1000) / 1000);
    if (low) o += `<line x1="${x0}" x2="${x1}" y1="${y0}" y2="${y0}" stroke="var(--secondary-text-color)" stroke-width=".6"/>`;
    o += `<text class="svgt" x="${narrow ? 4 : 16}" y="18">kW</text><text class="svgt" x="${x1 + 6}" y="34">100</text><text class="svgt" x="${x1 + 6}" y="194">0 %</text>`;
    const fill = (run, color, opacity) => `<path d="${pathOf([run])} L${X(run[run.length - 1].t).toFixed(1)} ${y0} L${X(run[0].t).toFixed(1)} ${y0} Z" fill="${color}" fill-opacity="${opacity}"/>`;
    // Battery (discharging above zero, charging below) and power sold (below zero): translucent areas from the axis,
    // not stacked, each with its outline.
    const hasExport = inRange.some((r) => gridOut(r) > 0.02);
    const hasBattery = inRange.some((r) => Math.abs(r.batt || 0) > 0.02);
    const signed = (f, color) => {
      const rs = runs(f);
      return `${rs.out.map((run) => fill(run, color, '.18')).join('')}<path d="${pathOf(rs.out)}" fill="none" stroke="${color}" stroke-width="1.2"/>${guideOf(rs, color)}`;
    };
    if (hasBattery) o += signed((r) => (r.batt == null ? null : -r.batt), EH_TEAL);
    if (hasExport) o += signed((r) => (gridOut(r) == null ? null : -gridOut(r)), EH_BLUE);
    const pvRuns = runs((r) => r.pv);
    const pv = pathOf(pvRuns.out);
    for (const run of pvRuns.out) o += fill(run, '#FAC775', '.5');
    // Clipping: the energy between the forecast and the plateau, hatched
    const clipped = d.losses.clipping_periods || [];
    for (const [a, b] of clipped) {
      const inside = (r) => (r.t >= a && r.t <= b && r.exp != null && r.pv != null ? r : null);
      for (const run of runs((r) => (inside(r) ? r.pv : null)).out) {
        const seg2 = run.map((p) => inRange.find((r) => r.t === p.t)).filter((r) => r && inside(r));
        if (seg2.length < 2) continue;
        const top = seg2.map((r) => `${X(r.t).toFixed(1)} ${Y(Math.max(r.exp, r.pv)).toFixed(1)}`);
        const bottom = seg2.map((r) => `${X(r.t).toFixed(1)} ${Y(r.pv).toFixed(1)}`).reverse();
        o += `<path d="M${top.join(' L')} L${bottom.join(' L')} Z" fill="url(#ehhatch)" stroke="${EH_RED}" stroke-width=".8"/>`;
      }
    }
    // The large consumers, stacked from the axis under the consumption line: what is left above them is the
    // rest of the home. Each stretch of consecutive buckets is stacked on its own, so a gap stays open.
    if (cons.length && inRange.some((r) => r.c)) {
      for (const run of runs((r) => (r.c ? 0 : null)).out) {
        const part = run.map((p) => inRange.find((r) => r.t === p.t)).filter(Boolean);
        if (part.length < 2) continue;
        const below = part.map(() => 0);
        for (const c of cons) {
          const above = part.map((r, i) => below[i] + Math.max(r.c?.[c.key] || 0, 0));
          if (above.some((v, i) => v - below[i] > 0.01)) {
            const top = part.map((r, i) => `${X(r.t).toFixed(1)} ${Y(above[i]).toFixed(1)}`);
            const bottom = part.map((r, i) => `${X(r.t).toFixed(1)} ${Y(below[i]).toFixed(1)}`).reverse();
            o += `<path d="M${top.join(' L')} L${bottom.join(' L')} Z" fill="${c.color}" fill-opacity=".45"/>`;
          }
          for (let i = 0; i < above.length; i++) below[i] = above[i];
        }
      }
    }
    if (pv) o += `<path d="${pv}" fill="none" stroke="${EH_AMBER}" stroke-width="2"/>${guideOf(pvRuns, EH_AMBER)}`;
    const expRuns = runs((r) => r.exp);
    const exp = pathOf(expRuns.out);
    if (exp) o += `<path d="${exp}" fill="none" stroke="var(--secondary-text-color)" stroke-width="1.3" stroke-dasharray="4 4"/>`;
    // The grid (#57): what is bought, drawn from the axis up (what is sold is the area below zero).
    const hasImport = inRange.some((r) => gridIn(r) > 0.02);
    const series = (f, color, width, s = Y) => {
      const rs = runs(f);
      const shape = pathOf(rs.out, s);
      return shape ? `<path d="${shape}" fill="none" stroke="${color}" stroke-width="${width}"/>${guideOf(rs, color, s)}` : '';
    };
    if (hasImport) o += series(gridIn, this._gridInColour, 1.4);
    o += series((r) => r.load, EH_VIOLET, 1.8);
    o += series((r) => r.soc, EH_TEAL, 1.5, YS);
    if (d.inverter_max_kw) o += `<line x1="${x0}" x2="${x1}" y1="${Y(d.inverter_max_kw)}" y2="${Y(d.inverter_max_kw)}" stroke="${EH_RED}" stroke-dasharray="2 3"/><text class="svgt" x="${x1 - 4}" y="${Y(d.inverter_max_kw) - 6}" text-anchor="end" style="fill:${EH_RED}">${ehEsc(this._t('inverter_max', { v: this._kw(d.inverter_max_kw) }))}</text>`;
    const last = inRange[inRange.length - 1];
    if (last) o += `<line x1="${X(last.t)}" x2="${X(last.t)}" y1="30" y2="190" stroke="var(--secondary-text-color)" stroke-width=".5" stroke-dasharray="3 3"/><circle cx="${X(last.t)}" cy="${Y(last.pv || 0)}" r="4.5" fill="${EH_AMBER}" stroke="var(--card-background-color)" stroke-width="2"/>`;
    for (let h = 6; h <= 21; h += 3) {
      const t = t0 + (h - 5) * 3600;
      o += `<text class="svgt" x="${X(t)}" y="208" text-anchor="middle">${this._lang === 'fr' ? `${h} h` : `${h}:00`}</text>`;
    }
    // The 5-minute slots from the first bucket to the last, missing ones included: what the readout steps through, with
    // the pointer (mouse, touch or pen) or with the arrow keys (#81).
    const slots = [];
    for (let t = inRange[0]?.t; last && t <= last.t; t += STEP) slots.push(t);
    this._curveMeta = { t0, t1, x0, x1, W, max, rows: inRange, step: STEP, slots };
    const pinned = slots.includes(this._chartPin) ? this._chartPin : null;
    const shown = slots.length ? this._readout(pinned ?? slots[slots.length - 1]) : null;
    // Drawn where the pinned slot is, as _bindCurve leaves it: the same data changes nothing on the page.
    const pinX = pinned == null ? 0 : x0 + ((pinned - t0) / (t1 - t0)) * (x1 - x0);
    o += `<line class="hov" x1="${pinX}" x2="${pinX}" y1="30" y2="190" stroke="var(--secondary-text-color)" stroke-width=".5" style="${pinned == null ? 'display: none;' : ''}"/><rect class="hit" x="${x0}" y="30" width="${x1 - x0}" height="160" fill="transparent"${slots.length ? ` tabindex="0" role="slider" aria-label="${ehEsc(`${this._t('production')} · ${this._t('periods.today')}`)}" aria-valuemin="0" aria-valuemax="${slots.length - 1}" aria-valuenow="${slots.indexOf(pinned ?? slots[slots.length - 1])}" aria-valuetext="${ehEsc(shown.text)}"` : ''}/></svg>`;
    const areaChip = (c, label) => `<span class="chip"><span style="width:12px;height:10px;border-radius:2px;background:${c};opacity:.45"></span>${ehEsc(label)}</span>`;
    const legend = `${chip(EH_AMBER, this._t('production'))}${chip('var(--secondary-text-color)', this._t('forecast'), true)}${chip(EH_VIOLET, this._t('consumption'))}${hasImport ? chip(this._gridInColour, this._t('role.grid_import_energy')) : ''}${hasExport ? areaChip(EH_BLUE, this._t('role.grid_export_energy')) : ''}${consChips}${hasBattery ? areaChip(EH_TEAL, this._t('battery')) : ''}${chip(EH_TEAL, this._t('battery_pct'))}${chip(EH_RED, 'Pmax', true)}${clipped.length ? hatchChip : ''}`;
    return this._box(this._t('production'), '', `<div class="hd sub">${seg}<span class="hint">${ehEsc(this._t('produced_of', { a: this._kwh(d.today.pv_kwh), b: this._kwh(d.today.expected_kwh) }))}</span></div><div class="legend">${legend}</div><div class="curvewrap">${o}</div>${shown ? `<div class="readout today">${shown.html}</div>` : ''}<div class="hint">${ehEsc(this._t('scrub_hint'))}</div>`);
  }

  // Room for six consumers side by side, Home Assistant's sidebar open.
  _isWide() {
    return typeof matchMedia === 'function' && matchMedia('(min-width: 1360px)').matches;
  }

  // A screen at most 600 px wide (#81): the flow turns portrait (CSS) and today's chart is drawn narrower.
  _isNarrow() {
    return typeof matchMedia === 'function' && matchMedia('(max-width: 600px)').matches;
  }

  // The readout under today's chart for the 5-minute slot starting at `t` (#81): the values of its bucket, or "No data"
  // when the history has none. `text` is the same in one line, for the chart's slider.
  _readout(t) {
    const meta = this._curveMeta;
    const row = meta.rows.find((r) => Math.abs(r.t - t) < meta.step / 2);
    const time = this._time(t);
    if (!row) return { html: `<b>${ehEsc(time)}</b><span class="ro">${ehEsc(this._t('no_data'))}</span>`, text: `${time} · ${this._t('no_data')}` };
    const items = [
      [this._t('production'), this._kw(row.pv), EH_AMBER],
      [this._t('forecast'), this._kw(row.exp), 'var(--secondary-text-color)'],
      [this._t('consumption'), this._kw(row.load), EH_VIOLET],
    ];
    const bought = this._gridIn()(row);
    if (bought > 0.02) items.push([this._t('role.grid_import_energy'), this._kw(bought), this._gridInColour]);
    if (row.grid < -0.02) items.push([this._t('role.grid_export_energy'), this._kw(-row.grid), EH_BLUE]);
    if (Math.abs(row.batt || 0) > 0.02) items.push([this._t(row.batt > 0 ? 'charging' : 'discharging'), this._kw(row.batt), EH_TEAL]);
    for (const c of this._consumers()) if (row.c?.[c.key] > 0.01) items.push([c.name, this._kw(row.c[c.key]), c.color]);
    if (row.soc != null) items.push([this._t('battery'), `${this._num(row.soc, 0)} %`, EH_TEAL]);
    const pmax = this._data.inverter_max_kw;
    if (pmax && row.exp != null && row.pv != null && row.exp > pmax && row.pv >= 0.97 * pmax) items.push([this._t('clipped', { v: this._kw(row.exp - row.pv) }), '', EH_RED]);
    return {
      html: `<b>${ehEsc(time)}</b>${items.map(([label, value, c]) => `<span class="ro" style="border-color:${c}">${ehEsc(label)}${value ? ` <strong>${ehEsc(value)}</strong>` : ''}</span>`).join('')}`,
      text: [time, ...items.map(([label, value]) => (value ? `${label} ${value}` : label))].join(' · '),
    };
  }

  // The recorder samples power every five minutes. Integrate the measured part
  // of each hour only; missing intervals must not be extrapolated into kWh.
  _hourly() {
    const rows = this._data.curve;
    if (!rows?.length) return '';
    const gridIn = this._gridIn();
    const hours = Array.from({length:24}, () => ({grid:null,pv:null,gridMinutes:0,pvMinutes:0}));
    const now = Date.parse(this._data.generated)/1000;
    for (const r of rows) {
      const minutes = Math.min(5, (now-r.t)/60);
      if (!(minutes > 0)) continue;
      const h = hours[Math.floor(this._minute(r.t)/60)];
      if (!h) continue;
      const grid = gridIn(r);
      if (grid != null) { h.grid = (h.grid ?? 0) + grid*minutes/60; h.gridMinutes += minutes; }
      if (r.pv != null) { h.pv = (h.pv ?? 0) + r.pv*minutes/60; h.pvMinutes += minutes; }
    }
    const high = Math.max(.1,...hours.flatMap(h => [h.grid || 0,h.pv || 0]));
    const ticks = ehTicks(high).filter(t => t <= high);
    const y = v => (126 - 108*v/high).toFixed(2);
    const label = (name,v) => `${this._t(name)} ${v > 0 && v < .1 ? `${this._num(v*1000,0)} Wh` : this._kwh(v)}`;
    let path = '', bars = '', readout = '';
    hours.forEach(({grid,pv,gridMinutes,pvMinutes},i) => {
      const x = 33 + i*13.5;
      if (i%4 === 0) bars += `<text class="svgt" x="${x}" y="143" text-anchor="middle">${ehEsc(ehHour(this,i))}</text>`;
      // An hour going on has only a part of its energy: drawn on the line, it would look like a collapse.
      const current = i === Math.floor(this._minute(now)/60);
      if (pv != null && !(current && pvMinutes < 60)) path += `${i && hours[i-1].pv != null ? 'L':'M'}${x} ${y(pv)}`;
      if (!gridMinutes && !pvMinutes) return;
      const partial = gridMinutes < 60 || pvMinutes < 60;
      const words = [`${ehHour(this,i)} – ${ehHour(this,(i+1)%24)}`,label('grid',grid),label('solar',pv),partial ? this._t('st.partial') : ''].filter(Boolean).join(' · ');
      if (this._uiHour === i) readout = words;
      bars += `<g role="button" class="sbar" tabindex="0" data-ui-hour="${i}" aria-label="${ehEsc(words)}" aria-pressed="${i===this._uiHour}"><title>${ehEsc(words)}</title><rect x="${x-6.75}" width="13.5" height="128" fill="${this._uiHour === i ? 'var(--edge)' : 'transparent'}"/>${grid == null ? '' : `<rect x="${x-5}" y="${y(grid)}" width="10" height="${126-y(grid)}" rx="2.5" fill="url(#ui-import)"${current ? ' opacity=".5"' : ''}/>`}</g>`;
    });
    const axis = ticks.map(t=>`<path d="M25 ${y(t)}H353" stroke="var(--edge)"/><text class="svgt" x="21" y="${+y(t)+3}" text-anchor="end">${this._num(t,Number.isInteger(t)?0:high<.5?2:1)}</text>`).join('');
    const chip = (key,c)=>`<span class="chip"><i class="sw" style="background:${c}"></i>${ehEsc(this._t(key))}</span>`;
    const svg = `<svg class="ui-hours" viewBox="0 0 360 150" role="group" aria-label="${ehEsc(this._t('hv.hourly'))}"><defs><linearGradient id="ui-import" x2="0" y2="1"><stop stop-color="${EH_BLUE}"/><stop offset="1" stop-color="${EH_BLUE}" stop-opacity=".58"/></linearGradient></defs>${axis}${bars}<path d="${path}" fill="none" stroke="var(--sun)" stroke-width="2.4" stroke-linejoin="round" pointer-events="none"/></svg>`;
    const title = this._t('hv.hourly');
    return `<section class="box ov-hours"><div class="hd"><h3>${ehEsc(title)}</h3>${ehSegments(this)}</div>
      <div class="legend">${chip('grid',EH_BLUE)}${chip('solar','var(--sun)')}<span class="hint">kWh</span></div>
      ${svg}<output class="ui-detail">${ehEsc(readout)}</output></section>`;
  }

  _flowCardBody(homeFlow) {
    const detailed = !this._compactFlow;
    const title = ehEsc(this._t('energy_flow'));
    const mode = this._t(detailed ? 'ui.compact' : 'ui.detailed');
    const tool = `<button type="button" class="ui-mode" data-ui-mode title="${ehEsc(mode)}" aria-label="${ehEsc(mode)}">${ehIcon(detailed ? 'minus' : 'plus', 18)}</button>`;
    const visible = new Set(ehTabs(this._data, this._hass?.user?.is_admin).map(([k]) => k));
    const body = detailed && homeFlow ? homeFlow(this) : this._flow(!detailed, visible.has('consumption'));
    return `<div class="hd"><h3>${title}</h3><span class="ui-status">${ehEsc(this._t('hs.live'))}</span>${tool}</div>${body}`;
  }

  _flowCard(homeFlow) {
    return `<section class="box ui-diagram">${this._flowCardBody(homeFlow)}</section>`;
  }

  // A card of the Overview, with the button that opens its tab when there is one.
  _overviewCard(tab, html) {
    if (!html) return '';
    const visible = ehTabs(this._data, this._hass?.user?.is_admin).some(([k]) => k === tab);
    const link = visible ? `<button class="ov-go" data-tab="${tab}" aria-label="${ehEsc(this._t(`tabs.${tab}`))}">${ehIcon('chevron-right', 17)}</button>` : '';
    return `<div class="ov-card ov-${tab}">${html}${link}</div>`;
  }

  _devicesCard(live = false) {
    return this._overviewCard('consumption', ehDeviceList(this, live));
  }

  _overview() {
    const detailed = !this._compactFlow;
    const flow = this._flowCard();
    const { look, month } = ehLookAt(this, true);
    const hourly = this._uiHourly && this._period === 'today' ? this._hourly() : '';
    if (hourly) this._curveMeta = null;
    const chart = hourly || this._curve();
    const switcher = chart && this._period === 'today' ? `<button type="button" class="ui-chart-mode" data-ui-chart>${ehIcon(hourly ? 'chart-line':'chart-bar',16)}${ehEsc(this._t(hourly ? 'power':'hv.hourly'))} · ${hourly ? 'kW':'kWh'}</button>` : '';
    return `${ehMoment(this, '')}${ehAppliances(this)}${look}
      <div class="ov-layout${detailed ? ' ov-detailed' : ''}">
        <div class="ov-top">${flow}<div class="ov-side">${this._kpis()}${this._overviewCard('budget',month)}</div></div>
        <div class="ov-bottom">${chart ? `<div class="ui-chart">${chart}${switcher}</div>` : ''}${this._devicesCard()}</div>
      </div>`;
  }

  // ---------- Production
  // Reserve explicit cells first. A shared meter fills a column before wrapping right.
  _roofLayout(units) {
    const total = units.reduce((sum, u) => sum + (u.panels || 1), 0);
    const rows = Math.max(total > 1 ? 2 : 1, ...units.map((u) => u.position?.row || 1));
    let cols = Math.max(Math.ceil(total / rows), ...units.map((u) => u.position?.col || 1));
    const occupied = new Set();
    const cells = [];
    const place = (u, row, col) => {
      const slots = Array.from({ length: u.panels || 1 }, (_, i) => col * rows + row + i);
      if (slots.some((slot) => occupied.has(slot))) return false;
      for (const [i, slot] of slots.entries()) {
        occupied.add(slot);
        const c = Math.floor(slot / rows);
        cols = Math.max(cols, c + 1);
        cells.push({ u, row: slot % rows, c, label: i === 0 });
      }
      return true;
    };
    const pending = units.filter((u) => !u.position || !place(u, u.position.row - 1, u.position.col - 1));
    for (const u of pending) {
      let i = 0;
      while (i < rows * cols && !place(u, Math.floor(i / cols), i % cols)) i++;
      if (i === rows * cols) place(u, 0, cols);
    }
    return { rows, cols, cells };
  }

  _production() {
    const d = this._data;
    const P = d.production;
    const T = d.today;
    const caption = T.expected_kwh == null ? this._t('periods.today') : `${this._t('forecast')} · ${this._kwh(T.expected_kwh)}`;
    const cap = d.inverter_max_kw && T.peak_kw >= .97*d.inverter_max_kw;
    const peakTime = T.peak_at ? ehClock(this,T.peak_at) : '';
    const kp = d.kwp == null ? '–' : this._t('kwp',{v:this._num(d.kwp,1)});
    const ratio = P.month_expected ? this._t('of_expected',{v:this._pct(P.month_kwh/P.month_expected)}) : '';
    const metrics = `<div class="kpis n2 pv-metrics">
      ${ehStat(this._t('yield'),T.specific_yield == null ? '–' : `${ehSolarNumber(this,T.specific_yield,2)} kWh/kWp`)}
      ${ehStat(this._t('pr'),this._pct(T.epi),this._t('pr_range',{v:'80 – 95 %'}))}</div>`;
    const profile = ehSolarProfile(this,metrics);
    let o = `<div class="ui-roofs"><div class="ui-side"><section class="box pv-today">
      ${ehFeature(this,'production',this._t('production'),ehSolarEnergy(this,T.pv_kwh),caption)}
      <div class="kpis n3">${ehStat(this._t('peak_day'),this._kw(T.peak_kw),cap ? this._t('reached_limit') : peakTime,cap ? EH_RED : '')}
      ${ehStat(this._t('power'),kp,d.kwp_estimated ? this._t('estimated') : this._t('installation_box'))}
      ${ehStat(ehCalendarMonth(this),this._kwh(P.month_kwh),ratio)}</div></section>
      ${profile || `<section class="box">${metrics}</section>`}</div><div class="ui-side">`;
    // One roof per system when there are two (two arrays stay apart), a single roof otherwise.
    const systems = new Set(P.units.map((u) => u.system).filter(Boolean));
    const [only] = systems;
    const roofs = this._bySystem(P.units.map((u) => !u.system && u.position && systems.size === 1 ? { ...u, system: only } : u));
    const perPanel = u => u.kwh == null ? null : u.kwh / (u.panels || 1);
    const best = P.units.filter(u => u.pct === 100 && perPanel(u) > 0).sort((a,b) => perPanel(b)-perPanel(a))[0];
    const value = u => u.kwh == null ? null : u.pct;
    const infoFor = u => {
      const pct = value(u);
      const amount = ehSolarEnergy(this,u.kwh);
      const share = u.panels > 1 ? ` · ≈ ${ehSolarEnergy(this,perPanel(u))} / ${this._t('ui.panel')}` : '';
      return `${u.name} · ${pct == null ? '–' : `${pct} %`} · ${amount}${share}${u.kw != null ? ` · ${this._kw(u.kw)}` : ''}`;
    };
    if (roofs.size) o += `<section class="box pv-roofs"><div class="hd"><h3>${ehEsc(this._t('roof'))}</h3><span class="hint">${ehEsc(this._t('periods.today'))}</span></div>`;
    roofs.forEach((units, sys) => {
      const { rows: rowsN, cols: per, cells } = this._roofLayout(units);
      let svg = `<svg viewBox="0 0 640 200" class="roof" role="img" aria-label="${ehEsc(this._t('roof'))}">`;
      svg += '<polygon points="60,180 580,180 520,20 120,20" fill="#B4553A" fill-opacity=".18" stroke="#B4553A" stroke-opacity=".4"/>';
      cells.forEach(({ u, row, c, label }) => {
        const y0 = 30 + row * (152 / rowsN);
        const y1 = y0 + 152 / rowsN - 10;
        const tf = (y) => (y - 20) / 160;
        const L0 = 120 - 60 * tf(y0);
        const R0 = 520 + 60 * tf(y0);
        const L1 = 120 - 60 * tf(y1);
        const R1 = 520 + 60 * tf(y1);
        const w0 = (R0 - L0) / per;
        const w1 = (R1 - L1) / per;
        const g = 3;
        const pct = value(u);
        const col = pct == null ? 'var(--muted)' : pct < 70 ? EH_RED : pct < 92 ? '#EF9F27' : EH_AMBER;
        const pts = [[L0 + c * w0 + g, y0], [L0 + (c + 1) * w0 - g, y0], [L1 + (c + 1) * w1 - g, y1], [L1 + c * w1 + g, y1]];
        const cx = pts.reduce((a, p) => a + p[0], 0) / 4;
        const cy = (y0 + y1) / 2;
        svg += `<polygon points="${pts.map((p) => p.join(',')).join(' ')}" fill="${col}" fill-opacity="${(0.3 + (0.7 * pct) / 100).toFixed(2)}" stroke="#2F4A70" stroke-opacity=".5"><title>${ehEsc(infoFor(u))}</title></polygon>`;
        if (label) svg += `<text class="svgt dark" x="${cx}" y="${cy - 3}" text-anchor="middle">${ehEsc(u.name)}</text><text class="svgth dark" x="${cx}" y="${cy + 13}" text-anchor="middle">${pct ?? '–'}</text>`;
      });
      svg += '</svg>';
      const title = sys || this._t('panels_title');
      const key = `roof-${sys || 'main'}`;
      const selected = this._uiRoof?.get(sys || 'main');
      const lead = units.reduce((a,b) => (perPanel(b) ?? -1) > (perPanel(a) ?? -1) ? b : a);
      let detail = infoFor(lead);
      const tiles = cells.sort((a,b) => a.row-b.row || a.c-b.c).map(({ u, row, c, label }) => {
        const info = infoFor(u);
        const pct = value(u);
        const rating = pct == null ? 'na' : pct < 70 ? 'low' : pct < 92 ? 'mid' : 'high';
        const cell = `${row+1}/${c+1}`;
        const picked = selected ? selected === cell : u === lead && label;
        if (picked) detail = info;
        return `<button type="button" class="ui-panel ${rating}" data-ui-cell="${cell}" aria-pressed="${picked}" data-ui-panel="${ehEsc(info)}" style="--cell:${cell}" title="${ehEsc(info)}" aria-label="${ehEsc(info)}"><span>${ehEsc(u.name.replace(/^E-(?=\d{4}$)/,''))}</span><b>${pct == null ? '–' : `${ehEsc(pct)}<small>%</small>`}</b></button>`;
      }).join('');
      const table = `<div class="ui-matrix ${per>6?'pv-many':''} ${per>10?'pv-wrap':''}" data-ui-system="${ehEsc(sys || 'main')}" style="--cols:${per}">${tiles}</div><output class="ui-detail">${ehEsc(detail)}</output>`;
      o += `<div class="pv-array"><div class="pv-name"><span class="pa" style="${ehTint(EH_AMBER)}">${ehIcon('solar-panel',17)}</span><b>${ehEsc(title)}</b><span class="hint">${cells.length} ${ehEsc(this._t('panels'))}</span></div>
        ${table}<details data-ui-open="${ehEsc(key)}"${this._uiOpen?.has(key) ? ' open' : ''}><summary>${ehEsc(this._t('roof'))}</summary>${svg}</details></div>`;
    });
    if (roofs.size) {
      const ref = best ? `${this._t('ui.best_panel')} · ${best.name} · ${ehSolarEnergy(this,perPanel(best))} = 100 %` : this._t('ui.waiting_sun');
      o += `<div class="legend"><span class="chip"><span class="sw" style="background:#ab6005"></span>≥ 92 %</span><span class="chip"><span class="sw" style="background:#f9ba57"></span>70 – 91 %</span><span class="chip"><span class="sw" style="background:${EH_RED}"></span>&lt; 70 %</span></div>
        <div class="pv-ref">${ehIcon('solar-power-variant',18)}${ehEsc(ref)}</div></section>`;
    }
    o += '</div></div>';
    const STR = d.strings || P.strings || [];
    if (STR.length) {
      const best = Math.max(...STR.map((s) => s.kwh || 0), 0.001);
      const row = (s) => {
        const lag = (s.lagging_days || 0) >= 3;
        const rel = s.relative != null ? `${s.relative >= 1 ? '+' : '−'}${this._num(Math.abs(s.relative - 1) * 100, 0)} %` : '';
        const orient = s.tilt != null && s.azimuth != null ? `${this._num(s.tilt, 0)}° / ${this._num(s.azimuth, 0)}°` : s.tilt != null ? `${this._num(s.tilt, 0)}°` : s.azimuth != null ? `${this._num(s.azimuth, 0)}°` : '';
        const meta = [s.kwp != null ? `${this._num(s.kwp, 2)} kWp` : '', orient, rel, lag ? this._t('string_lagging', { n: this._num(s.lagging_days, 0) }) : '']
          .filter(Boolean)
          .join(' · ');
        return `<div class="barrow srow"><span class="bname"><b>${ehEsc(s.name)}</b>${meta ? `<i class="t3">${ehEsc(meta)}</i>` : ''}</span><div class="meter"><div style="width:${((s.kwh || 0) / best) * 100}%;background:${lag ? '#EF9F27' : EH_AMBER}"></div></div><span class="sval" style="color:${lag ? EH_AMBER : 'var(--secondary-text-color)'}"><b>${this._kwh(s.kwh)}</b><i class="t3">${s.kw != null ? this._kw(s.kw) : ''}</i></span></div>`;
      };
      // Strings grouped by system: one heading per source integration when there are two, so two arrays stay apart.
      const bySystem = this._bySystem(STR);
      const rows = [...bySystem.entries()]
        .map(([sys, items]) => {
          const head = bySystem.size > 1 && sys ? `<div class="syshead">${ehEsc(sys)}</div>` : '';
          return head + items.map(row).join('');
        })
        .join('');
      o += this._box(this._t('strings'), this._kwh(STR.reduce((a, s) => a + (s.kwh || 0), 0)), rows);
    } else {
      o += this._box(this._t('strings'), '', `<div class="hint">${ehEsc(this._t('no_strings'))}</div>`);
    }
    const epi = P.epi_30d;
    let prSvg = '<svg class="mini" viewBox="0 0 300 120" role="img" aria-label="PR">';
    if (epi.length > 1) {
      const vals = epi.map((e) => e.epi);
      const lo = Math.min(...vals, 0.6);
      const hi = Math.max(...vals, 1);
      const X = (i) => 10 + (i / (epi.length - 1)) * 280;
      const Y = (v) => 100 - ((v - lo) / (hi - lo)) * 84;
      prSvg += `<path d="${epi.map((e, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)} ${Y(e.epi).toFixed(1)}`).join(' ')}" fill="none" stroke="${EH_AMBER}" stroke-width="2" stroke-linejoin="round"/>`;
      epi.forEach((e, i) => {
        if (e.rain) prSvg += `<line x1="${X(i)}" x2="${X(i)}" y1="16" y2="100" stroke="${EH_BLUE}" stroke-width=".6" stroke-dasharray="2 2"/><path d="M${X(i)} 6 C${X(i) - 4} 12 ${X(i) - 4} 16 ${X(i)} 16 C${X(i) + 4} 16 ${X(i) + 4} 12 ${X(i)} 6 Z" fill="${EH_BLUE}"/>`;
      });
    }
    prSvg += '<line x1="10" x2="290" y1="100" y2="100" stroke="var(--divider-color)"/></svg>';
    const soil = d.trends.soiling;
    const soilText = soil.learning ? this._t('learning', { d: soil.days, n: soil.needed }) : `${this._t('soiling_trend')} −${this._pct(soil.loss, 1)}`;
    const deg = d.trends.degradation;
    const degText = deg.learning ? this._t('learning', { d: deg.days, n: deg.needed }) : this._t('per_year', { v: `${this._num(deg.rate, 2)} %` });
    const months = P.months;
    let mSvg = '<svg class="mini" viewBox="0 0 300 120" role="img" aria-label="Months">';
    const mmax = Math.max(1, ...months.map((m) => Math.max(m.kwh, m.expected || 0)));
    months.forEach((m, i) => {
      const x = 10 + i * 24 + Math.max(0, 12 - months.length) * 12;
      const h = (m.kwh / mmax) * 90;
      const he = ((m.expected || 0) / mmax) * 90;
      mSvg += `<rect x="${x}" y="${100 - h}" width="16" height="${h}" rx="3" fill="#FAC775" stroke="${EH_AMBER}" stroke-width=".5"><title>${ehEsc(m.m)} · ${this._kwh(m.kwh)}</title></rect>`;
      if (he) mSvg += `<line x1="${x - 2}" x2="${x + 18}" y1="${100 - he}" y2="${100 - he}" stroke="var(--secondary-text-color)" stroke-width="1.5"/>`;
      mSvg += `<text class="svgt" x="${x + 8}" y="114" text-anchor="middle">${new Date(`${m.m}-01T12:00`).toLocaleString(this._hass?.locale?.language || 'en', { month: 'narrow' })}</text>`;
    });
    mSvg += '</svg>';
    o += `<div class="grid2">${this._box(this._t('pr_30'), this._t('rain'), `${prSvg}<div class="hint">${ehEsc(soilText)} · ${ehEsc(this._t('degradation'))} ${ehEsc(degText)}</div>`)}${this._box(this._t('months_12'), this._t('expected_line'), mSvg)}</div>`;
    return o;
  }

  // ---------- Batteries
  _batteries() {
    const d = this._data;
    const B = d.batteries;
    if (!B.items.length) return `<div class="empty">${ehEsc(this._t('none'))}</div>`;
    const fleet = B.fleet;
    let o = `<div class="grid4">
      ${this._tile('battery-70', EH_TEAL, this._t('fleet'), this._pct(fleet.soc == null ? null : fleet.soc / 100), `${this._num(fleet.stored_kwh, 1)} / ${this._num(fleet.capacity_kwh, 1)} kWh`, EH_TEAL)}
      ${this._tile('sync', EH_TEAL, this._t('net_power'), `${fleet.power_kw >= 0 ? '+' : '−'}${this._kw(fleet.power_kw)}`, this._t('n_charging', { c: fleet.charging, d: fleet.discharging }))}
      ${this._tile('timer-sand', EH_BLUE, this._t('autonomy'), B.autonomy_h != null ? `${this._num(B.autonomy_h, 1)} h` : '–', this._t('autonomy_sub', { v: this._kw(d.live.load_kw) }))}
      ${this._tile('arrow-left-right', EH_AMBER, this._t('exchange'), fleet.exchange_kw > 0.05 ? this._kw(fleet.exchange_kw) : this._t('none'), fleet.exchange_kw > 0.05 ? this._t('to_avoid') : '', EH_AMBER)}
    </div>`;
    if (B.items.length > 1) {
      const cards = [`<button class="bcard ${this._battery === 'all' ? 'on' : ''}" data-battery="all"><div class="pa" style="${ehTint(EH_TEAL)}">${ehIcon('layers-triple-outline', 18)}</div><div class="tt"><div class="a1">${ehEsc(this._t('all'))}</div><div class="t3">${ehEsc(this._t('compare'))}</div></div></button>`];
      for (const b of B.items) cards.push(`<button class="bcard ${this._battery === b.key ? 'on' : ''}" data-battery="${ehEsc(b.key)}">${this._miniBattery(b.soc, b.state)}<div class="tt"><div class="a1">${ehEsc(b.name)} <span class="muted">${this._pct(b.soc == null ? null : b.soc / 100)}</span></div><div class="t3" style="color:${b.state === 'discharging' ? EH_BLUE : EH_TEAL}">${ehEsc(this._t(b.state))}${b.power_kw ? ` · ${this._kw(b.power_kw)}` : ''}</div><span class="brand">${ehEsc(b.platform)}</span></div></button>`);
      o += `<div class="grid-auto">${cards.join('')}</div>`;
    }
    const selected = B.items.length === 1 ? B.items[0] : B.items.find((b) => b.key === this._battery);
    if (!selected) {
      const metric = (get, max, fmt) => B.items.map((b) => `<div class="barrow"><span>${ehEsc(b.name)}</span><div class="meter"><div style="width:${Math.max(2, ((get(b) || 0) / max) * 100)}%;background:${EH_TEAL}"></div></div><span>${fmt(get(b))}</span></div>`).join('');
      o += `<div class="grid2">${this._box(this._t('soc'), '', metric((b) => b.soc, 100, (v) => this._pct(v == null ? null : v / 100)))}${this._box(this._t('health'), '', metric((b) => b.soh, 100, (v) => (v == null ? '–' : `${this._num(v, 0)} %`)))}</div>`;
      o += `<div class="grid2">${this._box(this._t('rte'), '', metric((b) => b.rte, 1, (v) => this._pct(v)))}${this._box(this._t('cycles'), '', metric((b) => b.cycles, Math.max(...B.items.map((b) => b.cycles || 0), 1), (v) => (v == null ? '–' : this._num(v, 0))))}</div>`;
      const cap = B.items.map((b, i) => `<div style="flex:${b.capacity_kwh};background:${['#0F6E56', EH_TEAL, '#5DCAA5', '#9FE1CB'][i % 4]}">${ehEsc(b.name)} ${this._num(b.capacity_kwh, 1)} kWh</div>`).join('');
      o += this._box(this._t('capacity_share'), `${this._num(fleet.capacity_kwh, 1)} kWh`, `<div class="stack">${cap}</div>`);
      return o;
    }
    if (B.items.length === 1) {
      const b = selected;
      const known = Number.isFinite(b.soc) && b.capacity_kwh > 0;
      const energy = v => v == null ? '–' : v === 0 ? '0 kWh' : v < .1 ? `${this._num(v*1000,0)} Wh` : `${this._num(v,1)} kWh`;
      const stored = known ? energy(b.soc*b.capacity_kwh/100) : '–';
      const usable = known && b.reserve != null ? Math.max(0,b.soc-b.reserve)*b.capacity_kwh/100 : null;
      const reserve = b.reserve == null ? '' : this._t('reserve',{v:this._pct(b.reserve/100)});
      const capacity = [energy(b.capacity_kwh),b.capacity_estimated ? this._t('estimated') : '',reserve].filter(Boolean).join(' · ');
      const available = ehEsc(this._t(usable === 0 ? 'ui.at_reserve' : 'ui.above_reserve'));
      const state = b.power_kw == null && b.state === 'idle' ? '–' : this._t(b.state);
      const stats = ehStat(this._t('power'),this._batteryPower(b.power_kw))
        + ehStat(this._t('autonomy'),!known || b.autonomy_h == null ? '–' : b.autonomy_h === 0 ? '0 h' : `${this._num(b.autonomy_h,1)} h`)
        + ehStat(this._t('temperature'),b.temperature == null ? '–' : `${this._num(b.temperature,1)} °C`);
      const hero = `<section class="box bt-hero">
        <div class="hd"><h3><span class="pa" style="${ehTint(EH_TEAL)}">${ehIcon('battery-70',17)}</span>${ehEsc(b.name)}</h3><span class="ui-status ${b.state === 'discharging' ? 'bt-out' : ''}">${ehEsc(state)}</span></div>
        <div class="ui-pack">${this._bigBattery(b)}<div><div class="k1">${ehEsc(this._t('ui.stored'))}</div><strong>${ehMeasure(stored)}</strong>
        <div class="hint">${ehEsc(this._t('nw.of',{v:capacity}))}</div></div></div>
        <div class="kpis n3">${stats}</div>
        ${usable == null ? '' : `<div class="bt-info">${ehIcon('battery-70',16)}<span>${available}</span><b>${ehEsc(energy(usable))}</b></div>`}</section>`;
      const platform = b.platform === 'zendure_ha' ? 'Zendure' : b.platform;
      const origin = (value,estimated) => value == null ? '' : estimated ? this._t('estimated') : this._t('measured_short');
      const health = ehStat(this._t('health'),b.soh == null ? '–' : this._pct(b.soh/100, b.soh%1 ? 1 : 0),origin(b.soh,b.soh_estimated));
      const cycles = ehStat(this._t('cycles'),this._num(b.cycles,0),origin(b.cycles,b.cycles_estimated));
      const efficiency = `<div class="split"><span>${ehEsc(this._t('rte'))} · ${ehEsc(this._t('days_30'))}</span><b>${ehEsc(this._pct(b.rte))}</b></div>${b.rte == null ? '' : ehStrip(b.rte,EH_TEAL)}`;
      const trend = b.soh_trend ? `<div class="split"><b>${ehEsc(this._t('soh_3y'))}</b><span>${ehEsc(this._t('per_year',{v:`${this._num(b.soh_trend.per_year,2)} %`}))}</span></div>${this._sohChart(b)}` : '';
      const metrics = `<section class="box bt-health"><div class="hd"><h3>${ehEsc(this._t('health'))}</h3><span class="hint">${ehEsc([platform,this._t(`coupling.${b.coupling}`)].filter(Boolean).join(' · '))}</span></div>
        <div class="kpis n2">${health}${cycles}</div>${efficiency}${trend}</section>`;
      const detail = `<details class="bt-extra" data-ui-open="fleet"${this._uiOpen?.has('fleet') ? ' open':''}><summary>${ehEsc(this._t('fleet'))} · ${ehEsc(this._t('power'))}</summary>${o}
        ${!b.soh_trend ? `<div class="hint">${ehEsc(this._t('soh_3y'))} · ${ehEsc(this._t('learning_short'))}</div>` : ''}
        ${!b.cells ? `<div class="hint">${ehEsc(this._t('no_cells'))}</div>` : ''}</details>`;
      return `<div class="ui-duo bt-dashboard"><div class="ui-side">${hero}${this._batteryDay(b)}</div><div class="ui-side">${metrics}${b.modules?.length ? this._modules(b) : ''}${detail}</div></div>${b.cells ? this._cells(b) : ''}`;
    }
    return o + this._batteryDetail(selected);
  }

  _miniBattery(soc, state) {
    const h = Math.round((30 * (soc || 0)) / 100);
    return `<svg width="22" height="40" viewBox="0 0 22 40" aria-hidden="true"><rect x="7" y="1" width="8" height="4" rx="1.5" fill="var(--secondary-text-color)"/><rect x="2" y="5" width="18" height="34" rx="4" fill="none" stroke="var(--secondary-text-color)" stroke-width="1.5"/><rect x="5" y="${36 - h}" width="12" height="${h}" rx="2" fill="${state === 'discharging' ? EH_BLUE : '#5DCAA5'}"/></svg>`;
  }

  // The selected battery drawn as a wall unit: its level, its state and power, its reserve
  _bigBattery(b) {
    const soc = b.soc || 0;
    const h = Math.round((150 * soc) / 100);
    const res = Math.round((150 * (b.reserve || 0)) / 100);
    const col = b.state === 'discharging' ? EH_BLUE : EH_TEAL;
    const anim = b.state === 'charging' ? `<animate attributeName="opacity" values="1;.35;1" dur="1.6s" repeatCount="indefinite"/>` : '';
    const level = b.soc == null ? '–' : this._pct(soc / 100);
    let o = `<svg class="bigbatt" viewBox="0 0 120 200" role="img" aria-label="${ehEsc(b.name)} ${level}">`;
    o += `<rect x="44" y="6" width="32" height="10" rx="3" fill="var(--secondary-text-color)"/><rect x="14" y="16" width="92" height="176" rx="14" fill="var(--secondary-background-color)" stroke="var(--secondary-text-color)" stroke-width="2"/>`;
    o += `<clipPath id="ehbb"><rect x="22" y="30" width="76" height="150" rx="8"/></clipPath><g clip-path="url(#ehbb)"><rect x="22" y="${180 - h}" width="76" height="${h}" fill="${col}" fill-opacity=".85">${anim}</rect><rect x="22" y="${180 - h}" width="76" height="4" fill="#fff" fill-opacity=".35"/></g>`;
    if (b.reserve != null) o += `<line x1="18" x2="102" y1="${180 - res}" y2="${180 - res}" stroke="${EH_RED}" stroke-width="1.5" stroke-dasharray="4 3"/>`;
    o += `<text x="60" y="${soc > 55 ? 108 : 70}" text-anchor="middle" class="svgth" style="font-size:22px;font-weight:650;fill:${soc > 55 ? '#fff' : 'var(--primary-text-color)'}">${level}</text>`;
    if (b.state === 'charging') o += `<path d="M64 112 L52 132 H60 L56 150 L70 126 H62 Z" fill="#fff"/>`;
    if (b.state === 'discharging') o += `<path d="M60 118 V146 M50 136 L60 146 L70 136" stroke="#fff" stroke-width="4" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`;
    return `${o}</svg>`;
  }

  _batteryDetail(b) {
    const d = this._data;
    const stateColor = b.state === 'discharging' ? EH_BLUE : EH_TEAL;
    const head = `<div class="battrow"><div class="bbwrap">${this._bigBattery(b)}<div class="a1">${ehEsc(b.name)}</div><div class="t3" style="color:${stateColor}">${ehEsc(this._t(b.state))}${b.power_kw ? ` · ${this._kw(b.power_kw)}` : ''}</div><span class="brand">${ehEsc(b.platform)} · ${ehEsc(this._t(`coupling.${b.coupling}`))}</span></div><div class="grid3">
      ${this._tile('heart-pulse', EH_TEAL, this._t('health'), b.soh != null ? `${this._num(b.soh, 0)} %` : '–', b.soh_estimated ? this._t('estimated') : this._t('measured', { a: this._num((b.capacity_kwh * (b.soh || 0)) / 100, 1), b: `${this._num(b.capacity_kwh, 1)} kWh` }))}
      ${this._tile('sync', EH_TEAL, this._t('cycles'), b.cycles != null ? this._num(b.cycles, 0) : '–', b.cycles_estimated ? this._t('estimated') : '')}
      ${this._tile('arrow-left-right', EH_TEAL, this._t('rte'), this._pct(b.rte), this._t('days_30'))}
      ${this._tile('timer-sand', EH_BLUE, this._t('autonomy'), b.autonomy_h != null ? `${this._num(b.autonomy_h, 1)} h` : '–', this._t('autonomy_sub', { v: this._kw(d.live.load_kw) }))}
      ${this._tile('thermometer', EH_OK, this._t('temperature'), b.temperature != null ? `${this._num(b.temperature, 0)} °C` : '–', '')}
      ${this._tile('battery-70', EH_TEAL, this._t('capacity'), `${this._num(b.capacity_kwh, 1)} kWh`, b.capacity_estimated ? this._t('estimated') : this._t('reserve', { v: `${this._num(b.reserve, 0)} %` }))}
    </div></div>`;
    let o = this._box(b.name, b.platform, head);
    o += `<div class="grid2">${this._box(this._t('soc_today'), b.soc_projection?.length ? this._t('projection_dashed') : '', this._socChart(b))}${this._box(this._t('soh_3y'), b.soh_trend ? this._t('per_year', { v: `${this._num(b.soh_trend.per_year, 2)} %` }) : '', this._sohChart(b))}</div>`;
    if (b.modules?.length) o += this._modules(b);
    return o + this._cells(b);
  }

  _batteryPower(kw) {
    if (!Number.isFinite(kw)) return '–';
    const watts = Math.round(Math.abs(kw)*1000);
    return watts === 0 ? '0 W' : `${kw<0?'−':'+'}${this._kw(Math.abs(kw))}`;
  }

  // Power and energy totals belong to the fleet; use them only on a single-battery installation.
  _batteryDay(b) {
    const today = this._data.today;
    const level = this._t('soc');
    const t0 = this._dayAt(0), midnight = this._dayAt(24);
    const points = new Map();
    const add = (t,key,value) => {
      if (!Number.isFinite(t) || !Number.isFinite(value) || t < t0 || t >= midnight) return;
      if (!points.has(t)) points.set(t,{t});
      points.get(t)[key] = value;
    };
    for (const [t,soc] of b.soc_today || []) add(t,'soc',soc);
    for (const r of this._data.curve || []) add(r.t,'kw',r.batt);
    const all = [...points.values()].sort((a,b) => a.t-b.t);
    const has = key => all.some(r => r[key] != null);
    const power = has('kw') && (this._btPower || !has('soc'));
    const mode = power ? 'kw' : 'soc';
    const rows = all.filter(r => r[mode] != null);
    const option = (k,text) => `<button data-bt-mode="${k}" aria-pressed="${mode===k}" class="${mode===k?'on':''}"${has(k)?'':' disabled'}>${ehEsc(text)}</button>`;
    const totals = (name,v,colour) => `<div><span class="sw" style="background:${colour}"></span>${ehEsc(this._t(name))}<b>${v == null ? '–' : `${this._num(v,2)} kWh`}</b></div>`;
    const balance = `<div class="bt-totals">${totals('charging',today.battery_in_kwh,EH_TEAL)}${totals('discharging',today.battery_out_kwh,EH_BLUE)}</div>`;
    const head = `<div class="hd"><h3>${ehEsc(this._t('periods.today'))}</h3><div class="seg">${option('soc',level)}${option('kw',this._t('power'))}</div></div>`;
    if (!rows.length) return `<section class="box bt-day">${head}${balance}<div class="hint">${ehEsc(this._t('learning_short'))}</div></section>`;
    const projection = power ? [] : (b.soc_projection || []).filter(([t,v]) => Number.isFinite(t) && Number.isFinite(v) && t >= t0 && t <= midnight);
    // At the start of the day, use the first hour instead of squeezing every point against midnight.
    const last = Math.max(rows.at(-1).t,...projection.map(([t])=>t));
    const end = last === midnight ? 24 : Math.min(24,Math.floor(this._minute(last)/60)+1);
    const step = end<=1 ? .25 : end<=2 ? .5 : end<=6 ? 1 : end<=12 ? 2 : 4;
    const t1 = Math.min(midnight,this._dayAt(Math.ceil(end/step)*step));
    const x = t => +(34+(t-t0)/Math.max(t1-t0,1)*316).toFixed(2);
    const max = Math.max(...rows.map(r=>Math.abs(r[mode])));
    const scale = power ? Math.max(.1,Math.ceil(max*10)/10) :
      Math.min(100,Math.max(20,Math.ceil(Math.max(max,b.reserve || 0,...projection.map(a=>a[1]))/20)*20));
    const y = v => +(power ? 78-64*v/scale : 142-128*v/scale).toFixed(2);
    const unit = power ? (scale<1?'W':'kW') : '%';
    const ticks = power ? [-scale,-scale/2,0,scale/2,scale] : [0,scale/4,scale/2,3*scale/4,scale];
    let svg = `<svg class="bt-graph" viewBox="0 0 366 165" role="slider" tabindex="0" aria-label="${ehEsc(power?this._t('power'):level)}" aria-valuemin="0" aria-valuemax="${rows.length-1}">
      <defs><linearGradient id="bt-wash" x2="0" y2="1"><stop stop-color="${EH_TEAL}" stop-opacity=".36"/><stop offset="1" stop-color="${EH_TEAL}" stop-opacity=".03"/></linearGradient></defs>`;
    for (const v of ticks) {
      const n = unit==='W' ? Math.round(v*1000) : v;
      svg += `<path d="M34 ${y(v)}H350" stroke="${v===0?'var(--muted)':'var(--edge)'}" stroke-width=".8"/><text class="svgt" x="29" y="${y(v)+3}" text-anchor="end">${ehEsc(this._num(n,Number.isInteger(n)?0:2))}</text>`;
    }
    for (let h=0;h<=24;h+=step) {
      const t = this._dayAt(h);
      if (t>t1) break;
      const label = h%1 ? this._hm(h*60) : ehHour(this,h);
      svg += `<text class="svgt" x="${x(t)}" y="158" text-anchor="${t===t1?'end':'middle'}">${ehEsc(label)}</text>`;
    }
    if (power) {
      const width = Math.min(12,316*300/(t1-t0)*.85);
      for (const r of rows) {
        const height = Math.abs(y(r.kw)-y(0));
        svg += `<rect x="${x(r.t)-width/2}" y="${Math.min(y(r.kw),y(0))}" width="${width}" height="${Math.max(1,height)}" rx="${Math.min(2,width/3)}" fill="${r.kw>0?EH_TEAL:r.kw<0?EH_BLUE:'var(--muted)'}"/>`;
      }
    } else {
      // Separate runs keep outages visible instead of drawing across them.
      const runs = [];
      for (const r of rows) {
        if (!runs.length || r.t-runs.at(-1).at(-1).t>300) runs.push([]);
        runs.at(-1).push(r);
      }
      for (const run of runs) {
        const path = run.map((r,i)=>`${i?'L':'M'}${x(r.t)} ${y(r.soc)}`).join(' ');
        svg += run.length===1 ? `<circle cx="${x(run[0].t)}" cy="${y(run[0].soc)}" r="2" fill="${EH_TEAL}"/>` :
          `<path d="${path}L${x(run.at(-1).t)} 142H${x(run[0].t)}Z" fill="url(#bt-wash)"/><path d="${path}" fill="none" stroke="${EH_TEAL}" stroke-width="2.3" stroke-linejoin="round"/>`;
      }
      if (b.reserve != null) svg += `<path d="M34 ${y(b.reserve)}H350" stroke="var(--muted)" stroke-dasharray="3 4" stroke-width="1"/>`;
      if (projection.length>1) svg += `<path d="${projection.map(([t,v],i)=>`${i?'L':'M'}${x(t)} ${y(v)}`).join(' ')}" fill="none" stroke="${EH_TEAL}" stroke-width="2" stroke-dasharray="5 4"/>`;
    }
    // Drawn with its reading: filled in afterwards, the page would change height at each redraw and creep.
    const picked = Math.max(0,rows.findIndex(r=>r.t === this._btTime));
    const shown = this._btTime == null || rows[picked].t !== this._btTime ? rows.length-1 : picked;
    const read = this._batteryRead(rows[shown]);
    svg = svg.replace(' aria-valuemin="0"',` aria-valuenow="${shown}" aria-valuetext="${ehEsc(read)}" aria-valuemin="0"`);
    svg += `<g class="bt-pointer" transform="translate(${x(rows[shown].t)} 0)"><path d="M0 10V142" stroke="var(--muted)" stroke-dasharray="3 3"/><circle r="4" cy="${y(rows[shown][mode])}" fill="${mode==='kw' && rows[shown].kw<0?EH_BLUE:EH_TEAL}" stroke="var(--surface)" stroke-width="1.5"/></g></svg>`;
    this._btView = {rows,x,y,mode,shown};
    const hint = power ? `${unit} · + ${this._t('charging')} / − ${this._t('discharging')}` :
      [`${level} (%)`,b.reserve!=null ? this._t('reserve',{v:this._pct(b.reserve/100)}) : '',projection.length>1 ? this._t('projection_dashed') : ''].filter(Boolean).join(' · ');
    return `<section class="box bt-day">${head}${balance}<div class="hint">${ehEsc(hint)}</div>${svg}<output class="bt-read">${ehEsc(read)}</output></section>`;
  }

  _batteryRead(r) {
    const parts = [this._time(r.t)];
    if (r.soc!=null) parts.push(this._pct(r.soc/100,1));
    if (r.kw!=null) parts.push(`${this._t(Math.abs(r.kw)<.0005?'idle':r.kw>0?'charging':'discharging')} ${this._batteryPower(r.kw)}`);
    return parts.join(' · ');
  }

  _bindBatteryDay(root) {
    for (const button of root.querySelectorAll('[data-bt-mode]')) rcOn(button, 'click',()=>{
      const mode = button.dataset.btMode;
      this._btPower = mode === 'kw';
      this._render();
      root.querySelector(`[data-bt-mode="${mode}"]`)?.focus({preventScroll:true});
    });
    const graph = root.querySelector('.bt-graph');
    if (!graph) return;
    const {rows,x,y,mode,shown} = this._btView;
    const pointer = graph.querySelector('.bt-pointer'), dot = pointer.querySelector('circle');
    const output = root.querySelector('.bt-read');
    const last = rows.length-1;
    let index = shown;
    const show = i => {
      index = Math.max(0,Math.min(last,i));
      const r = rows[index];
      this._btTime = index===last ? null : r.t;
      pointer.setAttribute('transform',`translate(${x(r.t)} 0)`);
      dot.setAttribute('cy',y(r[mode]));
      dot.setAttribute('fill',mode==='kw' && r.kw<0 ? EH_BLUE : EH_TEAL);
      output.textContent = this._batteryRead(r);
      graph.setAttribute('aria-valuenow',String(index));
      graph.setAttribute('aria-valuetext',output.textContent);
    };
    const pick = e => {
      const rect = graph.getBoundingClientRect();
      const at = (e.clientX-rect.left)*366/rect.width;
      show(rows.reduce((best,r,i)=>Math.abs(x(r.t)-at)<Math.abs(x(rows[best].t)-at)?i:best,0));
    };
    ehChartPointer(this, graph, pick, () => index, show, false);
    rcOn(graph, 'keydown',e=>{
      const to = {Home:0,End:last,Escape:last,ArrowLeft:index-1,ArrowRight:index+1,ArrowUp:index+1,ArrowDown:index-1}[e.key];
      if (Number.isInteger(to)) { e.preventDefault(); show(to); }
    });
  }

  _modules(b) {
    const modules = b.modules;
    // Compare only reported values; ties are not outliers when every pack reads the same.
    const highest = (key) => {
      const values = modules.map((m) => m[key]).filter(Number.isFinite);
      return Math.max(...values) > Math.min(...values) ? Math.max(...values) : null;
    };
    const hottest = highest('temperature');
    const widest = highest('spread_mv');
    const max = ehEsc(this._t('max'));
    const tiles = modules.map((m,i) => {
      const stats = [];
      if (m.voltage != null) stats.push(`${this._num(m.voltage, 1)} V`);
      if (m.temperature != null) stats.push(`${this._num(m.temperature, 1)} °C${m.temperature === hottest ? ` (${max})` : ''}`);
      const limits = [];
      if (m.min_v != null) limits.push(`${ehEsc(this._t('min'))} ${this._num(m.min_v, 3)} V`);
      if (m.max_v != null) limits.push(`${max} ${this._num(m.max_v, 3)} V`);
      let detail = limits.length ? `<div class="t3">${ehEsc(this._t('cells'))} · ${limits.join(' · ')}</div>` : '';
      if (m.spread_mv != null) {
        const top = m.spread_mv === widest;
        detail += `<div class="t3"><span class="sw" style="background:${top ? EH_AMBER : EH_TEAL}"></span> ${ehEsc(this._t('spread'))} ${this._num(m.spread_mv, 0)} mV${top ? ` (${max})` : ''}</div>`;
      }
      const key = `pack-${b.key ?? 'fleet'}-${i}`;
      const line = `<span class="pa" style="${ehTint(m.power_kw<0?EH_BLUE:EH_TEAL)}">${ehIcon('battery-70',17)}</span>
        <span class="bt-label"><b>${ehEsc(m.name)}</b><span>${stats.join(' · ')}</span></span>
        <span class="bt-right"><b>${m.soc == null?'–':this._pct(m.soc/100,m.soc%1?1:0)}</b><span>${m.power_kw==null?'':this._batteryPower(m.power_kw)}</span></span>`;
      return detail ? `<details data-ui-open="${ehEsc(key)}"${this._uiOpen?.has(key)?' open':''}><summary>${line}</summary><div class="bt-limits">${detail}</div></details>` : `<div class="bt-row">${line}</div>`;
    });
    const values = modules.map(m=>m.spread_mv).filter(Number.isFinite);
    const spread = values.length ? [...new Set([Math.min(...values),Math.max(...values)])].map(v=>this._num(v,0)).join(' – ') : '';
    const note = spread ? `<div class="bt-info">${ehIcon('chart-line',16)}<span>${ehEsc(this._t('spread'))}</span><b>${spread} mV</b></div>` : '';
    return this._box(this._t('modules'), `${modules.length}`, `<div class="bt-modules">${tiles.join('')}</div>${note}`);
  }

  _socChart(b) {
    const pts = b.soc_today || [];
    if (pts.length < 2) return `<div class="hint">${ehEsc(this._t('learning_short'))}</div>`;
    const t0 = this._dayAt(0);
    const X = (t) => 30 + ((t - t0) / 86400) * 600;
    const scale = Math.min(100, Math.max(20, Math.ceil(Math.max(b.reserve || 0, ...pts.map(p=>p[1]), ...(b.soc_projection || []).map(p=>p[1])) / 20) * 20));
    const Y = (v) => 110 - (v / scale) * 96;
    let o = `<svg class="mini m" viewBox="0 0 640 128" role="img" aria-label="${ehEsc(this._t('soc_today'))}">`;
    for (const v of [0, scale / 2, scale]) o += `<line x1="30" x2="630" y1="${Y(v)}" y2="${Y(v)}" stroke="var(--divider-color)" stroke-width=".5"/><text class="svgt" x="24" y="${Y(v) + 3}" text-anchor="end">${v}</text>`;
    o += `<line x1="30" x2="630" y1="${Y(b.reserve)}" y2="${Y(b.reserve)}" stroke="${EH_RED}" stroke-width=".8" stroke-dasharray="3 3"/>`;
    const path = pts.map((p, i) => `${i ? 'L' : 'M'}${X(p[0]).toFixed(1)} ${Y(p[1]).toFixed(1)}`).join(' ');
    o += `<path d="${path} L${X(pts[pts.length - 1][0]).toFixed(1)} 110 L${X(pts[0][0]).toFixed(1)} 110 Z" fill="${EH_TEAL}" fill-opacity=".12"/><path d="${path}" fill="none" stroke="${EH_TEAL}" stroke-width="2"/>`;
    const proj = b.soc_projection || [];
    if (proj.length > 1) o += `<path d="${proj.map((p, i) => `${i ? 'L' : 'M'}${X(p[0]).toFixed(1)} ${Y(p[1]).toFixed(1)}`).join(' ')}" fill="none" stroke="${EH_TEAL}" stroke-width="1.6" stroke-dasharray="4 4"/>`;
    const last = pts[pts.length - 1];
    o += `<circle cx="${X(last[0])}" cy="${Y(last[1])}" r="4" fill="${EH_TEAL}" stroke="var(--card-background-color)" stroke-width="2"/>`;
    for (let h = 0; h <= 24; h += 6) o += `<text class="svgt" x="${X(t0 + h * 3600)}" y="124" text-anchor="${h === 24 ? 'end' : h === 0 ? 'start' : 'middle'}">${this._lang === 'fr' ? `${h} h` : `${h}:00`}</text>`;
    return `${o}</svg>`;
  }

  _sohChart(b) {
    const tr = b.soh_trend;
    if (!tr) return `<div class="hint">${ehEsc(this._t('learning_short'))}</div>`;
    const day = (s) => new Date(`${s}T12:00`).getTime() / 86400000;
    const all = [...tr.points, tr.projected];
    const d0 = day(all[0][0]);
    const d1 = day(tr.projected[0]);
    const lo = Math.floor(Math.min(...all.map((p) => p[1])) - 2);
    const X = (s) => 30 + ((day(s) - d0) / Math.max(d1 - d0, 1)) * 600;
    const span = Math.max(100 - lo, 1);
    const Y = (v) => 110 - ((v - lo) / span) * 96;
    let o = `<svg class="mini m" viewBox="0 0 640 128" role="img" aria-label="${ehEsc(this._t('soh_3y'))}">`;
    for (const v of [lo, Math.round((lo + 100) / 2), 100]) o += `<line x1="30" x2="630" y1="${Y(v)}" y2="${Y(v)}" stroke="var(--divider-color)" stroke-width=".5"/><text class="svgt" x="24" y="${Y(v) + 3}" text-anchor="end">${v}</text>`;
    o += `<path d="${tr.points.map((p, i) => `${i ? 'L' : 'M'}${X(p[0]).toFixed(1)} ${Y(p[1]).toFixed(1)}`).join(' ')}" fill="none" stroke="${EH_TEAL}" stroke-width="2"/>`;
    const lastP = tr.points[tr.points.length - 1];
    o += `<path d="M${X(lastP[0]).toFixed(1)} ${Y(lastP[1]).toFixed(1)} L${X(tr.projected[0]).toFixed(1)} ${Y(tr.projected[1]).toFixed(1)}" stroke="${EH_TEAL}" stroke-width="1.6" stroke-dasharray="4 4"/>`;
    o += `<circle cx="${X(lastP[0])}" cy="${Y(lastP[1])}" r="4" fill="${EH_TEAL}" stroke="var(--card-background-color)" stroke-width="2"/><circle cx="${X(tr.projected[0])}" cy="${Y(tr.projected[1])}" r="4" fill="var(--card-background-color)" stroke="${EH_TEAL}" stroke-width="2"/><text class="svgt" x="${X(tr.projected[0]) - 6}" y="${Y(tr.projected[1]) - 8}" text-anchor="end">${this._num(tr.projected[1], 1)} %</text>`;
    const y0 = new Date(`${all[0][0]}T12:00`).getFullYear();
    const y1 = new Date(`${tr.projected[0]}T12:00`).getFullYear();
    for (let y = y0 + 1; y <= y1; y++) o += `<text class="svgt" x="${X(`${y}-01-01`)}" y="124" text-anchor="middle">${y}</text>`;
    o += `<line x1="${X(lastP[0])}" x2="${X(lastP[0])}" y1="14" y2="110" stroke="var(--secondary-text-color)" stroke-width=".5" stroke-dasharray="3 3"/>`;
    return `${o}</svg>`;
  }

  _cells(b) {
    const c = b.cells;
    if (!c) return this._box(this._t('cells'), '', `<div class="hint">${ehEsc(this._t('no_cells'))}</div>`);
    const s = c.summary;
    const n = c.voltages.length;
    if (!n) return this._box(this._t('cells'), '', `<div class="hint">${ehEsc(this._t('no_cells'))}</div>`);
    const mean = c.voltages.reduce((a, v) => a + v, 0) / n;
    const metric = this._cellMetric === 'temperature' && !c.temps?.length ? 'deviation' : this._cellMetric;
    const per = c.per_module || Math.min(n, 16);
    const rows = Math.ceil(n / per);
    const tMin = c.temps?.length ? Math.min(...c.temps) : 0;
    const tMax = c.temps?.length ? Math.max(...c.temps) : 1;
    const cell = (i) => {
      const v = c.voltages[i];
      const dev = (v - mean) * 1000;
      let bg;
      let label;
      if (metric === 'voltage') {
        bg = `rgba(29,158,117,${(0.2 + Math.min(1, (v - s.min_v) / Math.max(s.max_v - s.min_v, 0.001)) * 0.65).toFixed(2)})`;
        label = this._num(v, 3);
      } else if (metric === 'temperature') {
        const k = (c.temps[i] - tMin) / Math.max(tMax - tMin, 0.1);
        bg = `rgba(${Math.round(55 + 180 * k)},${Math.round(138 - 60 * k)},${Math.round(221 - 160 * k)},.75)`;
        label = this._num(c.temps[i], 1);
      } else {
        bg = Math.abs(dev) < 4 ? 'rgba(136,135,128,.18)' : dev < 0 ? `rgba(239,159,39,${Math.min(1, 0.25 + -dev / 36).toFixed(2)})` : `rgba(55,138,221,${Math.min(1, 0.25 + dev / 14).toFixed(2)})`;
        label = `${dev >= 0 ? '+' : ''}${Math.round(dev)}`;
      }
      const bal = c.balancing?.includes(i) ? '<span class="baldot"></span>' : '';
      const drift = c.drifting?.includes(i) ? ' drift' : '';
      return `<button class="cell${this._cell === i ? ' sel' : ''}${drift}" data-cell="${i}" style="background:${bg}" title="C${(i % per) + 1} · ${this._num(v, 3)} V">${label}${bal}</button>`;
    };
    let grid = '';
    for (let r = 0; r < rows; r++) {
      const cellsRow = [];
      for (let i = r * per; i < Math.min(n, (r + 1) * per); i++) cellsRow.push(cell(i));
      grid += `<div class="cellrow"><span class="rowlab">${c.per_module ? ehEsc(b.modules?.[r]?.name || `M${r + 1}`) : ''}</span><div class="cells" style="grid-template-columns:repeat(${per},1fr)">${cellsRow.join('')}</div></div>`;
    }
    const metrics = ['deviation', 'voltage', ...(c.temps?.length ? ['temperature'] : [])];
    const seg = `<div class="seg">${metrics.map((m) => `<button class="${metric === m ? 'on' : ''}" data-cellmetric="${m}">${ehEsc(this._t(m))}</button>`).join('')}</div>`;
    const legendBits = metric === 'deviation' ? `<span class="chip"><span class="sw" style="background:rgba(239,159,39,.8)"></span>${ehEsc(this._t('low'))}</span><span class="chip"><span class="sw" style="background:rgba(136,135,128,.25)"></span>± 4 mV</span><span class="chip"><span class="sw" style="background:rgba(55,138,221,.8)"></span>${ehEsc(this._t('high'))}</span>` : '';
    const legend = `<div class="legend">${legendBits}${c.balancing?.length ? `<span class="chip"><span class="baldot static"></span>${ehEsc(this._t('balancing'))}</span>` : ''}${c.drifting?.length ? `<span class="chip"><span class="sw" style="outline:2px solid ${EH_RED};background:none"></span>${ehEsc(this._t('drifting'))}</span>` : ''}</div>`;
    const tiles = `<div class="grid4">
      ${this._tile('flash-outline', EH_TEAL, this._t('max'), `${this._num(s.max_v, 3)} V`, ehEsc(this._cellName(c, s.max_index, b)))}
      ${this._tile('flash-outline', EH_AMBER, this._t('min'), `${this._num(s.min_v, 3)} V`, ehEsc(this._cellName(c, s.min_index, b)), EH_AMBER)}
      ${this._tile('scale-balance', EH_AMBER, this._t('spread'), `${this._num(s.spread_mv, 0)} mV`, this._t('of_threshold', { t: `${c.threshold_mv} mV` }), EH_AMBER)}
      ${this._tile('sync', EH_VIOLET, this._t('balancing'), c.balancing?.length ? this._t('n_cells', { n: c.balancing.length }) : this._t('none'), '')}
    </div>`;
    let o = this._box(`${this._t('cells')} · ${n}`, c.per_module ? this._t('modules_x_cells', { m: rows, c: per }) : '', `${tiles}<div class="hd" style="margin-top:10px">${seg}</div>${grid}${legend}`);
    if (this._cell != null && this._cell < n) o += this._cellDetail(b, this._cell, mean);
    o += this._box(this._t('spread_trend'), c.days_to_threshold != null ? this._t('threshold_in', { t: `${c.threshold_mv} mV`, d: this._num(c.days_to_threshold, 0) }) : this._t('stable'), this._spreadChart(c));
    return o;
  }

  _cellName(c, i, b) {
    if (!c.per_module) return `C${i + 1}`;
    const m = Math.floor(i / c.per_module);
    return `${b.modules?.[m]?.name || `M${m + 1}`} · C${(i % c.per_module) + 1}`;
  }

  _cellDetail(b, i, mean) {
    const c = b.cells;
    const v = c.voltages[i];
    const dev = (v - mean) * 1000;
    const hist = c.history?.[i] || [];
    const slope = c.drift_mv_day?.[i];
    let spark = '';
    if (hist.length > 1) {
      const lo = Math.min(...hist, -5);
      const hi = Math.max(...hist, 5);
      const X = (k) => 10 + (k / (hist.length - 1)) * 580;
      const Y = (val) => 84 - ((val - lo) / (hi - lo)) * 72;
      spark = `<svg class="mini m" viewBox="0 0 600 104" role="img" aria-label="30 d"><line x1="10" x2="590" y1="${Y(0)}" y2="${Y(0)}" stroke="var(--divider-color)"/><path d="${hist.map((val, k) => `${k ? 'L' : 'M'}${X(k).toFixed(1)} ${Y(val).toFixed(1)}`).join(' ')}" fill="none" stroke="${c.drifting?.includes(i) ? EH_RED : EH_TEAL}" stroke-width="2"/><text class="svgt" x="10" y="100">${ehEsc(this._t('days_30'))}</text><text class="svgt" x="590" y="100" text-anchor="end">mV</text></svg>`;
    }
    const diag = c.drifting?.includes(i) ? this._t('diag_drift', { v: `${slope > 0 ? '+' : ''}${this._num(slope, 1)}` }) : this._t('diag_stable');
    const tiles = `<div class="grid4">
      ${this._tile('flash-outline', EH_TEAL, this._t('voltage'), `${this._num(v, 3)} V`, '')}
      ${this._tile('scale-balance', EH_AMBER, this._t('deviation'), `${dev >= 0 ? '+' : ''}${Math.round(dev)} mV`, slope != null ? this._t('per_day', { v: `${slope > 0 ? '+' : ''}${this._num(slope, 2)} mV` }) : '')}
      ${this._tile('thermometer', EH_OK, this._t('temperature'), c.temps?.length ? `${this._num(c.temps[i], 1)} °C` : '–', '')}
      ${this._tile('sync', EH_VIOLET, this._t('balancing'), c.balancing?.includes(i) ? this._t('yes') : this._t('no'), '')}
    </div>`;
    return this._box(this._cellName(c, i, b), '', `${tiles}<div class="grid2 tight"><div>${spark}</div><div class="diag ${c.drifting?.includes(i) ? 'bad' : ''}">${ehIcon(c.drifting?.includes(i) ? 'alert-outline' : 'check', 16)}<span>${ehEsc(diag)}</span></div></div>`);
  }

  _spreadChart(c) {
    const spreads = c.spread_30d || [];
    if (spreads.length < 2) return `<div class="hint">${ehEsc(this._t('learning_short'))}</div>`;
    const ahead = c.days_to_threshold != null ? Math.min(c.days_to_threshold, 60) : 0;
    const total = spreads.length - 1 + ahead;
    const maxv = Math.max(c.threshold_mv * 1.15, ...spreads);
    const X = (k) => 40 + (k / Math.max(total, 1)) * 1120;
    const Y = (v) => 110 - (v / maxv) * 96;
    let o = `<svg class="mini m" viewBox="0 0 1200 128" role="img" aria-label="${ehEsc(this._t('spread_trend'))}">`;
    o += `<line x1="40" x2="1160" y1="${Y(c.threshold_mv)}" y2="${Y(c.threshold_mv)}" stroke="${EH_RED}" stroke-dasharray="3 3"/><text class="svgt" x="44" y="${Y(c.threshold_mv) - 4}" style="fill:${EH_RED}">${ehEsc(this._t('threshold'))} ${c.threshold_mv} mV</text>`;
    o += `<path d="${spreads.map((v, k) => `${k ? 'L' : 'M'}${X(k).toFixed(1)} ${Y(v).toFixed(1)}`).join(' ')}" fill="none" stroke="#EF9F27" stroke-width="2"/>`;
    const lastK = spreads.length - 1;
    if (ahead) {
      const end = spreads[lastK] + ((c.threshold_mv - spreads[lastK]) * ahead) / c.days_to_threshold;
      o += `<path d="M${X(lastK).toFixed(1)} ${Y(spreads[lastK]).toFixed(1)} L${X(total).toFixed(1)} ${Y(end).toFixed(1)}" stroke="#EF9F27" stroke-width="1.6" stroke-dasharray="4 4"/><circle cx="${X(total)}" cy="${Y(end)}" r="4" fill="var(--card-background-color)" stroke="${EH_RED}" stroke-width="2"/>`;
      o += `<text class="svgt" x="${X(total) - 6}" y="${Y(end) + 16}" text-anchor="end">${ehEsc(this._t('in_days', { d: this._num(c.days_to_threshold, 0) }))}</text>`;
    }
    o += `<line x1="${X(lastK)}" x2="${X(lastK)}" y1="14" y2="110" stroke="var(--secondary-text-color)" stroke-width=".5" stroke-dasharray="3 3"/><line x1="40" x2="1160" y1="110" y2="110" stroke="var(--divider-color)"/>`;
    o += `<text class="svgt" x="40" y="124">−${ehEsc(this._t('days_30'))}</text><text class="svgt" x="${X(lastK)}" y="124" text-anchor="middle">${ehEsc(this._t('today'))}</text>`;
    return `${o}</svg>`;
  }

  // ---------- Losses
  _losses() {
    const d = this._data;
    const Lt = d.losses.today;
    const month = d.losses.month;
    const lostToday = Object.entries(Lt).filter(([k]) => !['potential', 'produced'].includes(k)).reduce((a, [, v]) => a + (v || 0), 0);
    const monthTotal = Object.values(month).reduce((a, v) => a + (v || 0), 0);
    const main = Object.entries(month).sort((a, b) => (b[1] || 0) - (a[1] || 0))[0];
    let o = `<div class="grid4">
      ${this._tile('flash-outline', EH_RED, this._t('lost_today'), this._kwh(lostToday), Lt.potential ? this._pct(lostToday / Lt.potential) : '', EH_RED)}
      ${this._tile('calendar-month', EH_RED, this._data.billing ? ehCalendarMonth(this) : this._t('this_month_lost'), this._kwh(monthTotal), this._eur(d.losses.month_eur), EH_RED)}
      ${this._tile('check', EH_OK, this._t('availability'), this._pct(d.losses.availability, 1), '', EH_OK)}
      ${this._tile('alert-outline', EH_RED, this._t('main_cause'), main && main[1] > 0 ? ehEsc(this._t(`causes.${main[0]}`)) : this._t('none'), main && monthTotal ? this._pct(main[1] / monthTotal) : '', EH_RED)}
    </div>`;
    // cascade
    const steps = [['potential', Lt.potential, '#B4B2A9', true], ['clipping', -(Lt.clipping || 0), EH_RED], ['shading', -(Lt.shading || 0), '#F09595'], ['soiling', -(Lt.soiling || 0), '#F09595'], ['limitation', -(Lt.limitation || 0), '#F09595'], ['unavailability', -(Lt.unavailability || 0), '#F09595'], ['produced', Lt.produced, EH_AMBER, true]];
    const top = Lt.potential || 1;
    const floor = Math.max(0, Math.floor((Lt.produced || 0) * 0.85));
    const Y = (v) => 140 - ((v - floor) / Math.max(top - floor, 0.001)) * 120;
    let cur = 0;
    let svg = '<svg class="mini" viewBox="0 0 340 170" role="img" aria-label="Cascade">';
    steps.forEach(([key, v, col, total], i) => {
      const x = 8 + i * 47;
      let y0;
      let y1;
      if (total) {
        y0 = Y(v || 0);
        y1 = 140;
        cur = v || 0;
      } else {
        y0 = Y(cur);
        y1 = Y(cur + v);
        cur += v;
      }
      svg += `<rect x="${x}" y="${y0.toFixed(1)}" width="34" height="${Math.max(1.5, y1 - y0).toFixed(1)}" rx="3" fill="${col}"/>`;
      if (i < steps.length - 1) svg += `<line x1="${x + 34}" x2="${x + 47}" y1="${Y(cur).toFixed(1)}" y2="${Y(cur).toFixed(1)}" stroke="var(--secondary-text-color)" stroke-width=".6" stroke-dasharray="2 2"/>`;
      const label = total ? this._num(v || 0, 1) : v ? `−${this._num(-v, 1)}` : '0';
      svg += `<text class="svgt" x="${x + 17}" y="${(y0 - 5).toFixed(1)}" text-anchor="middle" ${total ? '' : `style="fill:${EH_RED}"`}>${label}</text><text class="svgt" x="${x + 17}" y="158" text-anchor="middle">${ehEsc(this._t(`causes_short.${key}`))}</text>`;
    });
    svg += '<path d="M2 136 l4 -4 l4 4 l4 -4" fill="none" stroke="var(--secondary-text-color)"/><line x1="6" x2="336" y1="140" y2="140" stroke="var(--divider-color)"/></svg>';
    // heatmap
    const hm = d.losses.heatmap;
    const hmax = Math.max(0.05, ...hm.flatMap((r) => r.h.map((v) => v || 0)));
    let heat = '<svg class="mini" viewBox="0 0 300 150" role="img" aria-label="Heatmap">';
    hm.forEach((r, di) => {
      r.h.forEach((v, k) => {
        const op = v ? Math.min(1, 0.15 + (0.85 * v) / hmax) : 0;
        heat += `<rect x="${34 + k * 36}" y="${6 + di * (128 / Math.max(hm.length, 1))}" width="34" height="${Math.max(128 / Math.max(hm.length, 1) - 0.7, 1)}" rx="1" fill="${op ? EH_RED : 'var(--divider-color)'}" ${op ? `fill-opacity="${op.toFixed(2)}"` : ''}><title>${ehEsc(r.d)} ${10 + k}h · ${this._kwh(v)}</title></rect>`;
      });
    });
    for (let k = 0; k < 7; k++) heat += `<text class="svgt" x="${51 + k * 36}" y="146" text-anchor="middle">${10 + k}h</text>`;
    heat += '</svg>';
    o += `<div class="grid2">${this._box(this._t('cascade'), 'kWh', `${svg}<div class="hint">${ehEsc(this._t('axis_cut'))}</div>`)}${this._box(this._t('heatmap'), 'kWh', heat)}</div>`;
    // causes
    const CAUSES = ['clipping', 'shading', 'soiling', 'limitation', 'unavailability'];
    const colors = { clipping: EH_RED, shading: '#F09595', soiling: '#EF9F27', limitation: EH_VIOLET, unavailability: '#888780' };
    const stack = CAUSES.map((k) => [k, month[k] || 0]).filter(([, v]) => v > 0).map(([k, v]) => `<div style="flex:${v};background:${colors[k]}" title="${ehEsc(this._t(`causes.${k}`))}"></div>`).join('');
    const legend = CAUSES.map((k) => [k, month[k] || 0]).map(([k, v]) => `<span class="chip"><span class="sw" style="background:${colors[k]}"></span>${ehEsc(this._t(`causes.${k}`))} ${monthTotal ? this._pct(v / monthTotal) : '–'}</span>`).join('');
    o += this._box(this._t('causes_month'), this._kwh(monthTotal), `${stack ? `<div class="stack thin">${stack}</div>` : ''}<div class="legend">${legend}</div>`);
    o += this._box(this._t('events'), this._t('days_30'), this._events());
    return o;
  }

  _events() {
    const ev = this._data.losses.events || [];
    if (!ev.length) return `<div class="hint">${ehEsc(this._t('no_event'))}</div>`;
    const icon = { clipping: 'alert-outline', string_lagging: 'solar-panel', shading: 'weather-cloudy-alert', soiling: 'water-off', cell_drift: 'scale-balance', unavailability: 'power-plug-off-outline' };
    const statusColor = { recurring: EH_RED, watch: EH_AMBER, resolved: EH_OK };
    const day = (s) => (s ? new Date(`${s}T12:00`).toLocaleDateString(this._locale, { day: 'numeric', month: 'short' }) : '');
    return ev
      .map((e) => {
        const c = statusColor[e.status];
        const title = this._t(`event.${e.kind}`, { unit: e.unit || '', name: e.name || '', battery: e.battery || '', cell: e.cell || '', from: e.start != null ? this._hm(e.start) : '', to: e.end != null ? this._hm(e.end) : '' });
        const bits = [];
        if (e.first && e.first !== e.last) bits.push(`${day(e.first)} → ${day(e.last)}`);
        else if (e.last) bits.push(day(e.last));
        if (e.days) bits.push(this._t(e.days === 1 ? 'one_day' : 'n_days', { n: e.days }));
        if (e.kwh != null) bits.push(this._kwh(e.kwh));
        if (e.relative != null) bits.push(`−${this._num((1 - e.relative) * 100, 0)} %`);
        if (e.loss != null) bits.push(`−${this._pct(e.loss, 1)}`);
        return `<div class="event"><div class="pa" style="${ehTint(c)}">${ehIcon(icon[e.kind] || 'alert-outline', 18)}</div><div class="tt"><div class="a1">${ehEsc(title)}</div><div class="t3">${ehEsc(bits.join(' · '))}</div></div><span class="status" style="${ehPill(c)}">${ehEsc(this._t(`status.${e.status}`))}</span></div>`;
      })
      .join('');
  }

  // ---------- Finances
  _calendar() {
    const cal = this._data.finances.calendar || [];
    if (!cal.length) return '';
    const max = Math.max(0.01, ...cal.map((c) => c.eur || 0));
    const first = new Date(`${cal[0].d}T12:00`);
    const heads = Array.from({ length: 7 }, (_v, i) => new Date(first.getTime() + i * 86400000).toLocaleDateString(this._locale, { weekday: 'narrow' }));
    const selected = cal.find(c=>c.d===this._gainDate) || cal.at(-1);
    const label = c=>ehSpell(this,ehDayOf(c.d),{weekday:'long',day:'numeric',month:'long',year:'numeric'});
    const amount = c=>c.eur==null?this._t('no_data'):this._eur(c.eur);
    const cells = cal
      .map((c) => {
        const k = Math.max(0,(c.eur??0)/max);
        const dt = new Date(`${c.d}T12:00`);
        const hint = ehEsc(`${label(c)} · ${amount(c)}`);
        const shade = c.eur==null?'var(--soft)':`color-mix(in srgb,var(--gain-fill) ${Math.round(11+65*k)}%,var(--surface))`;
        return `<button class="cal" data-gain="${ehEsc(c.d)}" aria-pressed="${selected===c}" aria-label="${hint}" title="${hint}" style="background:${shade}"><span>${dt.getDate()}</span><b>${c.eur==null?'–':this._num(c.eur,Math.abs(c.eur)<10?2:1)}</b></button>`;
      })
      .join('');
    const legend = `<div class="legend"><span class="chip">${this._eur(0, 0)}</span><span class="calscale"></span><span class="chip">${this._eur(max)}</span></div>`;
    return `<div class="calgrid">${heads.map((h) => `<div class="calh">${ehEsc(h)}</div>`).join('')}${cells}</div>${legend}<div class="fn-read" role="status"><span>${ehEsc(label(selected))}</span><b>${ehEsc(amount(selected))}</b></div>`;
  }

  _bill() {
    const b = this._data.finances.bill;
    if (!b) return '';
    const period = this._billSpan==='year'?'year':'month';
    const periods = {month:ehThisMonth(this),year:this._t('months_12')};
    const buttons = Object.entries(periods).map(([key,text])=>`<button data-bill-span="${key}" aria-pressed="${period===key}" class="${period===key?'on':''}">${ehEsc(text)}</button>`).join('');
    const row = (label, p) => {
      if (p?.without==null || p.with==null) return `<div class="hint">${ehEsc(this._t('no_data'))}</div>`;
      const saved = p.without-p.with;
      const scale = Math.max(p.without || 0, Math.abs(p.with || 0), 1);
      return `<div class="billrow" role="group" aria-label="${ehEsc(label)}">
        <div class="barrow"><span>${ehEsc(this._t('without_solar'))}</span><div class="meter"><div style="width:${Math.max(0,p.without)/scale*100}%"></div></div><span>${this._eur(p.without)}</span></div>
        <div class="barrow"><span>${ehEsc(this._t('with_solar'))}</span><div class="meter"><div style="width:${Math.max(p.with,0)/scale*100}%"></div></div><span>${this._eur(p.with)}</span></div>
        <div class="fn-read${saved<0?' loss':''}">${ehIcon('piggy-bank-outline',18)}<b>${ehEsc(this._t('saved_amount',{v:this._eur(saved)}))}${p.with<0?` · ${ehEsc(this._t('credit'))}`:''}</b>${p.without>0?`<span>${this._pct(saved/p.without)}</span>`:''}</div></div>`;
    };
    return `<div class="seg fn-period">${buttons}</div>${row(periods[period],b[period])}<div class="hint">${ehEsc(this._t('bill_hint', { i: this._eur(this._data.finances.import_price, 4), e: this._eur(this._data.finances.export_price, 4) }))}</div>`;
  }

  _comparator() {
    const C = this._data.finances.comparator;
    // Enough days and no offer: nothing to compare at that power.
    if (!C || (!C.offers.length && C.days >= C.needed)) return '';
    if (!C.offers.length) return this._box(this._t('comparator'), '', `<div class="hint">${ehEsc(this._t('comparator_learning', { n: C.needed, d: C.days }))}</div>`);
    const bestOffer = C.offers.find((r) => r.key === C.best);
    const verdict = !C.current ? this._t('no_contract') : C.best === C.current ? this._t('best_is_current') : this._t('best_saving', { name: bestOffer.name, v: this._eur(C.saving, 0) });
    const notes = [this._t('grid_info', { d: new Date(`${C.grid_date}T12:00`).toLocaleDateString(this._locale, { day: 'numeric', month: 'long', year: 'numeric' }) })];
    if (C.scale > 1.05) notes.push(this._t('scaled', { n: C.days }));
    if (C.colors < C.days) notes.push(this._t('colors_estimated', { n: C.days - C.colors }));
    const stale = C.grid_stale ? `<div class="hint" style="color:${EH_AMBER}">${ehIcon('alert-outline', 14)} ${ehEsc(this._t('grid_stale'))}</div>` : '';
    const ranked = C.offers.slice().sort((a,b)=>a.total-b.total);
    const offer = (r,full=false) => {
      const cur = r.key===C.current;
      const diff = cur || r.delta==null ? '' : `${r.delta>0?'+':''}${this._eur(r.delta,0)}`;
      const prices = full?`<div class="fn-prices"><span>${ehEsc(this._t('avg_price'))} · ${this._eur(r.avg_price,4)}</span><span>${ehEsc(this._t('subscription'))} · ${this._eur(r.subscription,0)}</span></div>`:'';
      const kind = cur?'your_contract':r.custom?'custom_offer':r.regulated?'regulated':'market';
      return `<div class="fn-offer${cur?' current':''}"><div><b>${r.key===C.best?'✓ ':''}${ehEsc(r.name)}</b><div class="hint">${ehEsc(this._t(kind))}</div></div><div><b>${this._eur(r.total,0)}</b><div class="hint">${diff}</div></div>${prices}</div>`;
    };
    const summary = ranked.filter((r,i)=>i<3 || r.key===C.current).map(r=>offer(r)).join('');
    const more = `${this._t('comparator')} (${ranked.length})`;
    return this._box(this._t('comparator'),this._t('total_year'),`<div class="verdict">${ehEsc(verdict)}</div>
      <div class="hint">${ehEsc(this._t('comparator_hint',{v:this._kwh(C.kwh)}))}${C.scale>1.05?' · '+ehEsc(this._t('scaled',{n:C.days})):''}</div>${stale}
      <details class="fn-all" data-ui-open="offers"${this._uiOpen?.has('offers')?' open':''}><summary>${ehEsc(more)}</summary>${ranked.map(r=>offer(r,true)).join('')}<div class="hint">${notes.map(ehEsc).join(' ')}</div></details><div class="fn-top">${summary}</div>`);
  }

  _finances() {
    const d = this._data;
    const view = this._budgetView === 'simulator' || (d.contracts && this._budgetView === 'contracts') ? this._budgetView : 'month';
    const nav = ehSubtabs(this._t('tabs.finances'), [['budget', 'month', 'piggy-bank-outline', this._t('tabs.finances'), view === 'month'], ...ehContractsTab(this, view), ehSimTab(this, view)]);
    if (view === 'simulator') return `${nav}${ehSimulator(this)}`;
    if (view === 'contracts') return `${nav}${ehContracts(this)}`;
    const F = d.finances;
    const share = F.share_paid ?? 0;
    const ring = `<svg width="140" height="140" viewBox="0 0 150 150" role="img" aria-label="${this._pct(share)}"><circle cx="75" cy="75" r="62" fill="none" stroke="var(--divider-color)" stroke-width="12"/><circle cx="75" cy="75" r="62" fill="none" stroke="#639922" stroke-width="12" stroke-linecap="round" transform="rotate(-90 75 75)" stroke-dasharray="${(389.6 * share).toFixed(1)} 390"/><text x="75" y="72" text-anchor="middle" class="svgth" style="font-size:22px">${this._pct(share)}</text><text x="75" y="92" text-anchor="middle" class="svgt">${ehEsc(this._t('amortised'))}</text></svg>`;
    const be = this._breakEven(this._rate);
    let o = `<section class="box fn-roi"><div class="ringrow">${ring}<div class="grid2 tight">
      ${this._tile('piggy-bank-outline', EH_OK, this._t('gained_since'), this._eur(F.since, 0), F.net_cost ? this._t('of_net_cost', { v: this._eur(F.net_cost, 0) }) : '', EH_OK)}
      ${this._tile('flag-outline', EH_BLUE, this._t('break_even'), be.label, be.sub, EH_BLUE)}
      ${this._tile('calendar-month', EH_OK, ehThisMonth(this), this._eur(F.month), '')}
      ${this._tile('lightbulb-on-outline', EH_OK, this._t('gain_20'), be.gain20 != null ? this._eur(be.gain20, 0) : '–', '', EH_OK)}
    </div></div></section>`;
    const gains = ehStat(ehThisMonth(this),this._eur(F.month)) + ehStat(this._t('periods.today'),this._eur(F.today));
    const hero = ehFeature(this,'finances',this._t('gained_since'),this._eur(F.since,0),'');
    const intro = `<section class="box fn-hero">${hero}<div class="kpis n2">${gains}</div></section>`;
    let notice = '';
    if (!F.net_cost) {
      o = '';
      notice = `<details class="fn-note" data-ui-open="fn-cost"${this._uiOpen?.has('fn-cost')?' open':''}><summary>${ehEsc(this._t('break_even'))}</summary><div class="hint">${ehEsc(this._t('no_cost'))}</div></details>`;
    }
    else {
      o += this._box(this._t('projection'), this._t('net_cost', { v: this._eur(F.net_cost, 0) }), `<label class="slider">${ehEsc(this._t('price_rise'))}<input type="range" min="0" max="8" step="0.5" value="${this._rate}" data-rate><b>${ehEsc(this._t('per_year_short', { v: this._num(this._rate, 1) }))}</b></label>${be.svg}`);
    }
    const monthly = F.monthly;
    const mmax = Math.max(1, ...monthly.map((m) => m.eur));
    let bars = '<svg class="mini" viewBox="0 0 300 120" role="img" aria-label="Gains">';
    monthly.forEach((m, i) => {
      const h = (m.eur / mmax) * 90;
      bars += `<rect x="${10 + i * 24}" y="${100 - h}" width="16" height="${h}" rx="3" fill="#639922"><title>${ehEsc(m.m)} · ${this._eur(m.eur)}</title></rect><text class="svgt" x="${18 + i * 24}" y="114" text-anchor="middle">${new Date(`${m.m}-01T12:00`).toLocaleString(this._hass?.locale?.language || 'en', { month: 'narrow' })}</text>`;
    });
    bars += '</svg>';
    const bd = F.breakdown;
    const total = (bd.direct || 0) + (bd.battery || 0) + (bd.export || 0);
    const row = (label, v, col) => `<div class="barrow"><span>${ehEsc(label)}</span><div class="meter"><div style="width:${total ? (v / total) * 100 : 0}%;background:${col}"></div></div><span>${this._eur(v, 0)}</span></div>`;
    const calendar = this._box(this._t('gains_calendar'), this._t('weeks_6'), this._calendar());
    const bill = F.bill ? this._box(this._t('bill_title'), '', this._bill()) : '';
    o = `<div class="fn-layout"><div class="ui-side">${intro}${calendar}</div><div class="ui-side">${bill}${this._comparator()}${notice}</div></div>${o}`;
    o += `<div class="grid2">${this._box(this._t('gains_month'), '', bars)}${this._box(this._t('gains_from'), this._eur(total, 0), row(this._t('direct'), bd.direct, '#639922') + row(this._t('battery_restored'), bd.battery, EH_TEAL) + row(this._t('export'), bd.export, EH_BLUE))}</div>`;
    return nav + o + ehInvoices(this);
  }

  _breakEven(rate) {
    // The same projection as the integration (analytics/finance.py), redrawn here when the slider moves.
    const F = this._data.finances;
    if (!F.net_cost) return { label: '–', sub: '', svg: '', gain20: null };
    const age = F.age_years || 0;
    let total = F.since;
    let be = total >= F.net_cost ? 0 : null;
    const pts = [[age, total]];
    let invPaid = age >= F.inverter_lifetime_years;
    for (let m = 1; m <= Math.round((20 - age) * 12); m++) {
      const y = m / 12;
      total += (F.yearly / 12) * (1 + rate / 100) ** y * (1 - 0.005 * (age + y));
      if (!invPaid && age + y >= F.inverter_lifetime_years) {
        total -= F.inverter_replacement_cost;
        invPaid = true;
      }
      if (be == null && total >= F.net_cost) be = y;
      if (m % 3 === 0) pts.push([age + y, total]);
    }
    const ymax = Math.max(F.net_cost * 1.4, total * 1.05);
    const X = (a) => 40 + (a / 20) * 590;
    const Y = (v) => 125 - (Math.max(v, 0) / ymax) * 110;
    let svg = `<svg class="mini" viewBox="0 0 640 150" role="img" aria-label="Projection"><line x1="40" x2="630" y1="125" y2="125" stroke="var(--divider-color)"/><line x1="40" x2="630" y1="${Y(F.net_cost)}" y2="${Y(F.net_cost)}" stroke="${EH_BLUE}" stroke-dasharray="3 3"/>`;
    svg += `<path d="M${X(0)} 125 L${X(age)} ${Y(F.since)}" fill="none" stroke="#639922" stroke-width="2.2"/><path d="${pts.map((p, i) => `${i ? 'L' : 'M'}${X(p[0]).toFixed(1)} ${Y(p[1]).toFixed(1)}`).join(' ')}" fill="none" stroke="#639922" stroke-width="1.6" stroke-dasharray="4 4"/><circle cx="${X(age)}" cy="${Y(F.since)}" r="4.5" fill="#639922" stroke="var(--card-background-color)" stroke-width="2"/>`;
    if (be != null) svg += `<circle cx="${X(age + be)}" cy="${Y(F.net_cost)}" r="5" fill="var(--card-background-color)" stroke="${EH_BLUE}" stroke-width="2"/>`;
    if (F.inverter_lifetime_years > age) svg += `<line x1="${X(F.inverter_lifetime_years)}" x2="${X(F.inverter_lifetime_years)}" y1="20" y2="125" stroke="var(--secondary-text-color)" stroke-width=".5" stroke-dasharray="2 3"/><text class="svgt" x="${X(F.inverter_lifetime_years) + 4}" y="30">${ehEsc(this._t('inverter'))}</text>`;
    for (let y = 0; y <= 20; y += 4) svg += `<text class="svgt" x="${X(y)}" y="143" text-anchor="middle">${y}</text>`;
    svg += '</svg>';
    const when = be == null ? null : new Date(Date.now() + be * 365.25 * 86400000);
    return {
      label: when ? when.toLocaleDateString(this._hass?.locale?.language || 'en', { month: 'short', year: 'numeric' }) : '–',
      sub: be != null ? this._t('in_years', { v: this._num(be, 1) }) : '',
      svg,
      gain20: total - F.net_cost,
    };
  }

  // ---------- Settings
  _settingsTab() {
    const icons = { modules: 'puzzle-outline', sources: 'database-outline', installation: 'home-lightning-bolt-outline', tariffs: 'currency-eur', alerts: 'bell-outline', yaml: 'code-braces' };
    const subs = Object.keys(icons).filter((k) => k !== 'modules' || this._hass?.user?.is_admin);
    const sub = subs.includes(this._sub) ? this._sub : subs[0];
    const refresh = `<button class="round refresh-inline" data-action="refresh" aria-label="${ehEsc(this._t('ui.refresh'))}">${ehIcon('refresh', 16)}</button>`;
    const nav = ehSubtabs(this._t('tabs.settings'), subs.map((k) => ['sub', k, icons[k], this._t(k === 'modules' ? k : `subtabs.${k}`), sub === k]));
    this._snips = [];
    const bar = `<div class="subbar">${nav}${refresh}</div>`;
    if (sub === 'modules') return bar + this._setModules();
    const body = { sources: this._setSources, installation: this._setInstallation, tariffs: this._setTariffs, alerts: this._setAlerts, yaml: this._setYaml }[sub].call(this);
    return `${bar}<div class="st-page st-${sub}">${body}</div>`;
  }

  // A card per group of tabs, as in System Hub: a switch per module, the order by its handle and the arrows. What is
  // changed waits in `_moduleDraft` until Save.
  _setModules() {
    const saved = ehModuleLayout(this._data);
    const layout = this._moduleDraft ?? saved;
    const busy = this._savingModules ? ' disabled' : '';
    const order = (layouts) => JSON.stringify(ehModuleChoice(layouts));
    // Only the tabs shown have an order: no handle for a module turned off, no arrows while a group shows none.
    const ordered = layout.length > 1 && layout.every((g) => g.modules.some((m) => m.on));
    const row = ({ key, on }) => {
      const name = this._t(`tabs.${key}`);
      const found = key === 'meters' && this._data.utility_meters ? `<span class="cap">${ehEsc(this._t('module.found'))}</span>` : '';
      return `<div class="mod ${on ? '' : 'off'}" data-row="${key}">
        <button class="grip${on ? '' : ' none'}" data-grip="${key}" title="${ehEsc(this._t('module.order', { name }))}" aria-label="${ehEsc(this._t('module.order', { name }))}"${busy}>${ehIcon('drag-horizontal', 20)}</button>
        <div class="tt"><div class="a1">${ehEsc(name)}${found}</div><div class="t3">${ehEsc(this._t(`module.${key}`))}</div></div>
        <button class="switch" role="switch" aria-checked="${on}" aria-label="${ehEsc(name)}" data-module="${key}"${busy}></button></div>`;
    };
    const arrow = (g, step, icon, edge) => {
      const label = ehEsc(this._t(`module.${icon}`, { name: this._t(g.key) }));
      return `<button class="grip" data-group="${g.key}" data-step="${step}" title="${label}" aria-label="${label}"${edge ? ' disabled' : busy}>${ehIcon(`arrow-${icon}`, 20)}</button>`;
    };
    const total = layout.reduce((sum, g) => sum + g.modules.length, 0);
    const count = ehModuleChoice(layout).length;
    const summary = `<section class="box st-summary"><div class="hd"><h3>${ehEsc(this._t('modules'))}</h3>
      <span class="st-count" aria-live="polite">${count} / ${total}</span></div><div class="hint">${ehEsc(this._t('modules_hint'))}</div></section>`;
    const cards = layout.map((g, i) => {
      const active = g.modules.filter(m => m.on).length;
      const label = `${active} / ${g.modules.length}`;
      const controls = ordered ? arrow(g, -1, 'up', i === 0) + arrow(g, 1, 'down', i === layout.length - 1) : '';
      return `<section class="box modgroup"><div class="modhead"><i style="${ehTint(g.key === 'solar' ? 'var(--sun)' : 'var(--positive)')}">${ehIcon(g.icon, 20)}</i>
        <h3>${ehEsc(this._t(g.key))}</h3><span class="hint">${label}</span>${controls}</div>${g.modules.map(row).join('')}</section>`;
    });
    const dirty = order(layout) !== order(saved);
    const button = (action, label, main) => `<button class="copy ${main ? 'on' : ''}" data-modules="${action}"${busy}>${ehEsc(label)}${action === 'auto' ? ehIcon('sync', 16) : ''}</button>`;
    const actions = dirty
      ? button('discard', this._t('module.discard')) + button('save', this._t('entities_save'), true)
      : Array.isArray(this._data.panel_modules) ? button('auto', this._t('modules_auto')) : '';
    const status = this._modulesMessage || (dirty ? this._t('module.unsaved') : '');
    const bar = dirty ? `<div class="box modbar"><span role="status">${ehEsc(status)}</span>${actions}</div>` : '';
    const other = !dirty && (actions || status) ? `<section class="box st-more">${actions}${status ? `<div role="status" class="hint">${ehEsc(status)}</div>` : ''}</section>` : '';
    return `<div class="modgrid"><div class="st-column">${summary}${cards[0]}</div><div class="st-column">${cards.slice(1).join('')}${other}</div></div>${bar}`;
  }

  /** Changes the draft of the modules, then redraws; `focus` is the control to give the focus back to. */
  _editModules(change, focus) {
    this._moduleDraft ??= ehModuleLayout(this._data);
    this._modulesMessage = '';
    change(this._moduleDraft);
    this._render();
    this.shadowRoot.querySelector(focus)?.focus({ preventScroll: true });
  }

  async _saveModules(choice) {
    if (this._savingModules || !this._hass?.user?.is_admin) return;
    this._savingModules = true;
    this._modulesMessage = '';
    this._render();
    try {
      await this._hass.callWS({ type: 'energy_hub/set_panel_modules', panel_modules: choice });
      // The integration pushed the snapshot with the new tabs before it answered.
      this._moduleDraft = null;
      this._modulesMessage = this._t('entities_saved');
    } catch (err) {
      this._modulesMessage = [this._t('entities_failed'), err?.message].filter(Boolean).join(' · ');
    } finally {
      this._savingModules = false;
      this._render();
    }
  }

  _snip(yaml) {
    this._snips.push(yaml);
    return `<button class="copy" data-snip="${this._snips.length - 1}">${ehIcon('content-copy', 14)} ${ehEsc(this._t('copy_yaml'))}</button>`;
  }

  _setSources() {
    const d = this._data;
    const forms = `${this._entitiesBox()}${this._planesBox()}${this._unitsBox()}`;
    let o = this._hass?.user?.is_admin ? forms : `<fieldset class="st-readonly" disabled>${forms}</fieldset>`;
    const sugg = d.suggestions || [];
    if (sugg.length) {
      o += this._box(this._t('suggestions'), `${sugg.length}`, sugg.map((s) => `<div class="sugg"><span class="pa sm" style="${ehTint(EH_VIOLET)}">${ehIcon('lightbulb-on-outline', 14)}</span><div class="tt"><div class="a1">${ehEsc(this._t(`suggest.${s.kind}`, { bms: s.bms || '', battery: s.battery || '', name: s.name || '' }))}</div><div class="t3">${s.correlation != null ? ehEsc(this._t('correlation', { v: this._num(s.correlation, 2) })) : ''}</div></div>${this._snip(s.yaml)}</div>`).join(''));
    }
    const capIcon = { provided: 'check', estimated: 'function-variant', absent: 'minus' };
    const roleOrder = ['pv', 'storage', 'meter', 'forecast', 'weather', 'tariff', 'prefs'];
    const sources = [...d.sources].sort((a, b) => roleOrder.indexOf(a.role) - roleOrder.indexOf(b.role));
    let lastRole = null;
    const list = sources
      .map((src) => {
        const head = src.role !== lastRole ? `<div class="rolehead">${ehEsc(this._t(`source_role.${src.role}`))}</div>` : '';
        lastRole = src.role;
        const caps = Object.entries(src.capabilities).map(([k, v]) => `<span class="cap ${v}" title="${ehEsc(this._t(`capabilities.${v}`))}">${ehIcon(capIcon[v] || 'minus', 12)}${ehEsc(this._t(`cap.${k}`))}</span>`).join('');
        return `${head}<div class="src"><div class="tt"><div class="a1">${ehEsc(src.name)} ${src.status === 'beta' ? `<span class="pill small">${ehEsc(this._t('beta'))}</span>` : ''}</div><div>${caps}</div></div></div>`;
      })
      .join('');
    o += this._box(this._t('sources'), `${d.sources.length}`, `${list}<div class="legend"><span class="cap provided">${ehIcon('check', 12)}${ehEsc(this._t('capabilities.provided'))}</span><span class="cap estimated">${ehIcon('function-variant', 12)}${ehEsc(this._t('capabilities.estimated'))}</span><span class="cap absent">${ehIcon('minus', 12)}${ehEsc(this._t('capabilities.absent'))}</span></div>`);
    o += this._box(this._t('quality_24h'), this._t('quality_hint'), this._quality());
    const excl = Object.entries(d.excluded || {}).map(([e, why]) => `<tr><td>${ehEsc(this._t('excluded'))}</td><td><code class="muted">${ehEsc(e)}</code></td><td class="age">${ehEsc(this._t(`excluded_reason.${why}`))}</td></tr>`).join('');
    if (excl) o += this._box(this._t('excluded'), '', `<table class="roles">${excl}</table>`);
    const disabled = this._hass?.user?.is_admin ? '' : ' disabled';
    const choiceBox = (title, attr, current, options, translate = true) =>
      this._box(
        this._t(title),
        '',
        `<div class="seg">${options.map(([v, label]) => `<button class="${v === current ? 'on' : ''}" data-${attr}="${v}" aria-pressed="${v === current}"${disabled}>${ehEsc(translate ? this._t(label) : label)}</button>`).join('')}</div>`,
      );
    o += choiceBox('energy_flow', 'flow-view', this._settings?.flow_view || 'detailed', [
      ['detailed', 'ui.detailed'],
      ['compact', 'ui.compact'],
    ]);
    o += choiceBox('live_refresh', 'live-refresh', String(this._settings?.live_refresh ?? 30), [
      ['2', '2 s'],
      ['5', '5 s'],
      ['10', '10 s'],
      ['30', '30 s'],
    ], false);
    o += choiceBox('phone_header', 'phone', this._settings?.phone_header || 'normal', [
      ['normal', 'phone_normal'],
      ['tall', 'phone_tall'],
    ]);
    return o;
  }

  _entitiesBox() {
    const e = this._data.entities || {};
    const roles = e.all?.length ? e.all : Object.keys(e.roles || {});
    if (!roles.length) return '';
    const chosen = e.configured || {};
    const detected = e.roles || {};
    const groups = new Map();
    for (const role of roles) {
      const group = role.includes('.') ? 'storage' : role.startsWith('pv_') ? 'pv'
        : /^(tariff_|price_|export_price|ecowatt)/.test(role) ? 'tariff'
        : role.startsWith('forecast_') ? 'forecast' : /^(irradiance|weather|outdoor_)/.test(role) ? 'weather' : 'meter';
      if (!groups.has(group)) groups.set(group, []);
      groups.get(group).push(role);
    }
    // Report the live assignments, never infer availability from an unsaved draft.
    const states = this._hass?.states;
    const rows = [...groups].map(([group, list]) => {
      const key = `st-${group}`;
      const assigned = list.filter(role => detected[role]?.length).length;
      const fields = list.map(role => {
        const cur = this._entDraft?.[role] ?? (chosen[role] || []).join(', ');
        const auto = detected[role] || [];
        const many = (e.multi || []).includes(role);
        const hint = this._unitHint(role);
        const live = auto.filter(id => states?.[id]?.state != null && !['unknown', 'unavailable'].includes(states[id].state)).length;
        const status = !auto.length || !states || this._data.demo ? '' : `<small class="${live === auto.length ? 'st-ok' : 'st-watch'}">${ehEsc(this._t('ui.available',{a:live,b:auto.length}))}</small>`;
        return `<div class="entrow"><div class="a1">${ehEsc(this._roleLabel(role))}${status}</div><div class="ein"><input class="entin" data-erole="${ehEsc(role)}" aria-label="${ehEsc(this._roleLabel(role))}" value="${ehEsc(cur)}" placeholder="${ehEsc(auto.join(', '))}" spellcheck="false" autocomplete="off">${hint ? `<i class="uhint">${ehEsc(hint)}</i>` : ''}</div><span class="t3">${ehEsc(this._t(many ? 'entities_multi' : 'entities_one'))}</span></div>`;
      }).join('');
      return `<details class="st-roles" data-ui-open="${key}"${this._uiOpen?.has(key) ? ' open' : ''}><summary>${ehEsc(this._t(`source_role.${group}`))}
        <span class="hint">${ehEsc(this._t('ui.assigned',{a:assigned,b:list.length}))}</span>${ehIcon('chevron-right', 16)}</summary>${fields}</details>`;
    }).join('');
    const bar = `<div class="entbar"><button class="copy" data-action="save-entities">${ehIcon('check', 14)} ${ehEsc(this._t('entities_save'))}</button><span class="hint">${ehEsc(this._t('entities_format'))}</span></div>`;
    return this._box(this._t('entities'), this._t('entities_hint'), rows + bar);
  }

  _unitHint(role) {
    const r = String(role);
    if (r.includes('.')) return r.endsWith('.soc') ? this._t('uh', { u: '%' }) : this._t('uh', { u: 'W' });
    if (r.startsWith('tariff_color')) return this._t('uh_color');
    if (r === 'ecowatt') return '';
    if (r === 'water_meter' || r === 'gas_meter') return this._t('uh', { u: 'm³' });
    if (r === 'weather') return '';
    if (r === 'irradiance') return this._t('uh', { u: 'W/m²' });
    if (r.includes('energy')) return this._t('uh', { u: 'kWh' });
    if (r.includes('price') || r.includes('tariff')) return this._t('uh', { u: `${this._data?.currency || '€'}/kWh` });
    if (r.includes('temp')) return this._t('uh', { u: '°C' });
    if (r.includes('soc') || r.includes('ratio') || r.includes('humidity')) return this._t('uh', { u: '%' });
    if (r.includes('power')) return this._t('uh', { u: 'W' });
    return '';
  }

  // Installation rows (planes, strings, panels) are edited in a draft so a 30 s
  // push never wipes what the user is typing: the draft survives _render() and is
  // dropped only once the user saves or a fresh settings payload arrives.
  _instRows(kind) {
    const base = this._settings || {};
    if (this._instBase !== base) {
      this._instBase = base;
      this._instDraft = null;
    }
    this._instDraft ||= {};
    if (!Array.isArray(this._instDraft[kind])) {
      const from = base[kind];
      this._instDraft[kind] = Array.isArray(from) ? from.map((u) => ({ ...u })) : [];
    }
    return this._instDraft[kind];
  }

  // Whether a unit counts in the PV total as the coordinator reads it: an explicit choice wins; unset, it counts
  // only when there is no pv_power meter (the units are the total), it is not added on top of a meter.
  _countsInTotal(u) {
    if (typeof u.count_in_total === 'boolean') return u.count_in_total;
    return !this._settings?.pv_metered;
  }

  _planeRow(p, i) {
    const v = (k) => (p[k] == null ? '' : p[k]);
    const input = (k, label, extra) =>
      `<input class="entin" type="number" step="${k === 'kwp' ? '0.01' : '1'}" ${extra} inputmode="decimal" data-pfield="${k}" data-pi="${i}" value="${ehEsc(v(k))}" aria-label="${ehEsc(label)}">`;
    return `<div class="entrow pgrid"><label class="a1">${ehEsc(this._t('plane_n', { n: i + 1 }))}</label>${input('kwp', this._t('unit_capacity'), 'min="0" placeholder="3.0"')}${input('tilt', this._t('tilt'), 'min="0" max="90" placeholder="30"')}${input('azimuth', this._t('azimuth'), 'min="0" max="360" placeholder="180"')}<button class="copy ghost" data-action="plane-del" data-pi="${i}" aria-label="${ehEsc(this._t('remove'))}" title="${ehEsc(this._t('remove'))}">${ehIcon('trash-can-outline', 14)}</button></div>`;
  }

  _planesBox() {
    const rows = this._instRows('planes');
    const head = `<div class="entrow pgrid ehead"><span></span><span class="t3">${ehEsc(this._t('unit_capacity'))}</span><span class="t3">${ehEsc(this._t('tilt'))}</span><span class="t3">${ehEsc(this._t('azimuth'))}</span><span></span></div>`;
    const body = rows.map((p, i) => this._planeRow(p, i)).join('');
    const bar = `<div class="entbar"><button class="copy" data-action="save-planes">${ehIcon('check', 14)} ${ehEsc(this._t('entities_save'))}</button><button class="copy ghost" data-action="plane-add">${ehIcon('plus', 14)} ${ehEsc(this._t('plane_add'))}</button>${rows.length ? '' : `<span class="hint">${ehEsc(this._t('kwp_estimated'))}</span>`}</div>`;
    return this._box(this._t('planes'), this._t('orientation_hint'), (body ? head + body : '') + bar);
  }

  _unitRow(kind, u, i) {
    const v = (k) => (u[k] == null ? '' : u[k]);
    const num = (k, label, extra) =>
      `<label class="ufield"><span>${ehEsc(label)}</span><input class="entin" type="number" step="${k === 'kwp' ? '0.01' : '1'}" ${extra} inputmode="decimal" data-ufield="${k}" data-ukind="${kind}" data-ui="${i}" value="${ehEsc(v(k))}" aria-label="${ehEsc(label)}"></label>`;
    const txt = (k, label, unit) =>
      `<label class="ufield"><span>${ehEsc(label)}</span><input class="entin" type="text" spellcheck="false" autocomplete="off" data-ufield="${k}" data-ukind="${kind}" data-ui="${i}" value="${ehEsc(v(k))}" aria-label="${ehEsc(label)}"><i class="uhint">${ehEsc(this._t('uh', { u: unit }))}</i></label>`;
    return `<div class="urow"><div class="urowhead"><input class="entin uname" type="text" spellcheck="false" autocomplete="off" data-ufield="name" data-ukind="${kind}" data-ui="${i}" value="${ehEsc(v('name'))}" placeholder="${ehEsc(this._t('unit_name'))}" aria-label="${ehEsc(this._t('unit_name'))}"><button class="copy ghost" data-action="unit-del" data-ukind="${kind}" data-ui="${i}" aria-label="${ehEsc(this._t('remove'))}" title="${ehEsc(this._t('remove'))}">${ehIcon('trash-can-outline', 14)}</button></div><div class="ugrid">${num('kwp', this._t('unit_capacity'), 'min="0" placeholder="3.0"')}${num('tilt', this._t('tilt'), 'min="0" max="90" placeholder="30"')}${num('azimuth', this._t('azimuth'), 'min="0" max="360" placeholder="180"')}${txt('power', this._t('unit_power_entity'), 'W')}${txt('voltage', this._t('unit_voltage_entity'), 'V')}${txt('current', this._t('unit_current_entity'), 'A')}<label class="uchk"><input type="checkbox" data-ufield="count_in_total" data-ukind="${kind}" data-ui="${i}" ${this._countsInTotal(u) ? 'checked' : ''}> <span>${ehEsc(this._t('unit_count_total'))}</span></label></div></div>`;
  }

  _unitsBox() {
    const part = (kind, title) => {
      const rows = this._instRows(kind);
      const body = rows.map((u, i) => this._unitRow(kind, u, i)).join('');
      return `<div class="subhead">${ehEsc(this._t(title))} <span class="t3">${rows.length}</span></div>${body || `<div class="hint">${ehEsc(this._t('no_units'))}</div>`}${this._detectedStrip(kind)}<div class="entbar"><button class="copy ghost" data-action="unit-add" data-ukind="${kind}">${ehIcon('plus', 14)} ${ehEsc(this._t('unit_add'))}</button></div>`;
    };
    const bar = `<div class="entbar"><button class="copy" data-action="save-installation">${ehIcon('check', 14)} ${ehEsc(this._t('entities_save'))}</button></div>`;
    return this._box(this._t('strings_box'), this._t('strings_hint'), part('strings', 'strings') + part('panels', 'panels_title') + bar);
  }

  // Units the profile reads on its own, listed apart from the rows above: they are not declarations, so they are
  // not rows and not counted, but they stay removable (#41). A removal goes into the ignore list, saved on the next
  // Save, and the unit disappears from here as soon as its entities are ignored.
  _detectedStrip(kind) {
    const units = this._settings?.[`detected_${kind}`];
    if (!Array.isArray(units) || !units.length) return '';
    const ignored = new Set(this._instDraft?.ignore || []);
    const ids = (u) => ['power', 'voltage', 'current'].map((k) => String(u[k] || '').trim()).filter(Boolean);
    const live = units.map((u, i) => ({ u, i })).filter(({ u }) => !ids(u).every((id) => ignored.has(id)));
    if (!live.length) return '';
    const items = live
      .map(
        ({ u, i }) =>
          `<span class="detunit">${ehEsc(u.name || `#${i + 1}`)}<button class="copy ghost" data-action="unit-ignore" data-ukind="${kind}" data-udi="${i}" aria-label="${ehEsc(this._t('remove'))}" title="${ehEsc(this._t('remove'))}">${ehIcon('trash-can-outline', 12)}</button></span>`,
      )
      .join('');
    return `<div class="detstrip"><span class="t3">${ehEsc(this._t('detected'))} :</span>${items}</div>`;
  }

  // Wire payload for energy_hub/set_installation: a missing array leaves that
  // group untouched, an empty array removes it; numbers are sent as numbers.
  // A unit row left without a name gets "String n" / "Panel n" rather than being
  // dropped (saving then lost what was typed, #46); a row left blank is skipped.
  _instPayload(groups = this._instDraft || {}) {
    const num = (x) => {
      const v = x == null ? '' : String(x).trim().replace(',', '.');
      return v === '' || Number.isNaN(Number(v)) ? null : Number(v);
    };
    const txt = (x) => (x == null ? '' : String(x).trim());
    const payload = {};
    if (Array.isArray(groups.planes)) {
      payload.planes = groups.planes
        .map((p) => {
          const o = {};
          for (const k of ['kwp', 'tilt', 'azimuth']) {
            const n = num(p[k]);
            if (n != null) o[k] = n;
          }
          return o;
        })
        .filter((p) => Object.keys(p).length > 0);
    }
    for (const kind of ['strings', 'panels']) {
      if (!Array.isArray(groups[kind])) continue;
      const filled = (u) => ['name', 'kwp', 'tilt', 'azimuth', 'power', 'voltage', 'current'].some((k) => txt(u[k]));
      payload[kind] = groups[kind]
        .map((u, i) => ({ u, n: i + 1 }))
        // Only what the user actually declared: a unit merely detected by the profile arrives with
        // declared=false and is shown for information only, writing it back as a declaration would
        // make it count twice in the PV total.
        .filter(({ u }) => filled(u) && (u._edited === true || u.declared !== false))
        .map(({ u, n }) => {
          const o = { name: txt(u.name) || this._t(kind === 'strings' ? 'string_n' : 'panel_n', { n }) };
          for (const k of ['kwp', 'tilt', 'azimuth']) {
            const n = num(u[k]);
            if (n != null) o[k] = n;
          }
          for (const k of ['power', 'voltage', 'current']) {
            const s = txt(u[k]);
            if (s) o[k] = s;
          }
          // Unset stays unset (counted the 1.9.0 way); only a choice of the user is written.
          if (u.position) o.position = u.position;
          if (u.panels > 1) o.panels = u.panels;
          if (u.system) o.system = u.system;
          if (typeof u.count_in_total === 'boolean') o.count_in_total = u.count_in_total;
          return o;
        });
    }
    if (Array.isArray(groups.ignore) && groups.ignore.length) payload.ignore = [...groups.ignore];
    return payload;
  }

  _quality() {
    const q = this._data.quality || [];
    if (!q.length) return `<div class="hint">${ehEsc(this._t('learning_short'))}</div>`;
    const rows = q
      .map((r) => {
        const slots = r.slots.map((v) => `<i style="background:${v == null ? 'var(--divider-color)' : v >= 0.99 ? '#97C459' : v >= 0.5 ? '#EF9F27' : EH_RED}"></i>`).join('');
        const gaps = (r.gaps || []).map(([a, b]) => `${this._time(a)}–${this._time(b)}`).join(', ');
        const age = this._data.ages?.[r.entity];
        return `<div class="qrow"><div class="qname"><div class="a1">${ehEsc(this._roleLabel(r.role))}</div><code class="t3">${ehEsc(r.entity)}</code></div><div class="qbar">${slots}</div><div class="qval"><b style="${ehPill(r.share >= 0.99 ? 'var(--positive)' : r.share >= 0.9 ? EH_AMBER : EH_RED)}">${this._pct(r.share, 1)}</b><div class="t3">${gaps ? ehEsc(this._t('gaps', { v: gaps })) : age != null ? ehEsc(this._t('last_seen', { v: `${this._num(age, 0)} s` })) : ''}</div></div></div>`;
      })
      .join('');
    return `${rows}<div class="qrow axis"><span></span><div class="qaxis"><span>−24 h</span><span>−12 h</span><span>${ehEsc(this._t('now_short'))}</span></div><span></span></div>`;
  }

  _roleLabel(role) {
    if (role.includes('.')) {
      const [key, field] = role.split('.');
      const b = this._data.batteries.items.find((x) => x.key === key);
      return `${b ? b.name : key} · ${this._t(`cap.${field === 'power' ? 'power' : 'soc'}`)}`;
    }
    return this._t(`role.${role}`, {}, role);
  }

  _setInstallation() {
    const d = this._data;
    const s = this._settings || {};
    const roles = d.roles || {};
    const checks = [
      ['pv', !!(roles.pv_power || roles.pv_energy), roles.pv_power || roles.pv_energy, null],
      ['grid', !!(roles.grid_power || roles.grid_import_energy || d.home?.published), roles.grid_power || roles.grid_import_energy || (d.home?.published && this._t('hs.daily')), { link: '/config/energy' }],
      ['battery', d.batteries.items.length > 0, this._t('batteries_n', { n: d.batteries.items.length }), { yaml: 'energy_hub:\n  batteries:\n    house:\n      soc: sensor.battery_soc\n      power: sensor.battery_power\n      capacity_kwh: 10\n' }],
      ['forecast', !!roles.forecast_power, roles.forecast_power, { link: '/config/integrations/dashboard/add?domain=forecast_solar' }],
      ['planes', !d.kwp_estimated, d.kwp_estimated ? this._t('kwp_estimated') : this._t('kwp', { v: this._num(d.kwp, 1) }), { sub: 'sources' }],
      ['tariff', !!d.finances.net_cost, d.finances.net_cost ? this._eur(d.finances.net_cost, 0) : this._t('no_cost'), { yaml: 'energy_hub:\n  tariff:\n    import: 0.2016\n    export: 0.04\n  installation:\n    cost: 9000\n    subsidy: 0\n    commissioned: 2024-01-01\n' }],
    ];
    if (d.home) {
      // Without solar panels: the meter, the contract, and the batteries when there are some.
      const known = d.home.tariff.known;
      const contract = ['contract', known, d.home.offer?.name || this._t(known ? 'import_price' : 'no_contract'), { yaml: 'energy_hub:\n  tariff:\n    contract: hphc\n    kva: 6\n    offpeak: "22:00-06:00"\n' }];
      checks.splice(0, checks.length, ...checks.filter(([key, ok]) => key === 'grid' || (key === 'battery' && ok)), contract);
    }
    const okCount = checks.filter((c) => c[1]).length;
    const action = (a) => (a?.sub ? `<button class="copy ghost" data-sub="${a.sub}">${ehIcon('chevron-right', 14)} ${ehEsc(this._t('open'))}</button>` : a?.yaml ? this._snip(a.yaml) : a?.link ? `<a class="copy" href="${a.link}" target="_top">${ehIcon('chevron-right', 14)} ${ehEsc(this._t('open'))}</a>` : '');
    let o = `<div class="ringrow"><div class="tile col"><svg width="90" height="90" viewBox="0 0 90 90" role="img" aria-label="${okCount}/${checks.length}"><circle cx="45" cy="45" r="36" fill="none" stroke="var(--divider-color)" stroke-width="8"/><circle cx="45" cy="45" r="36" fill="none" stroke="#639922" stroke-width="8" stroke-linecap="round" transform="rotate(-90 45 45)" stroke-dasharray="${((226 * okCount) / checks.length).toFixed(0)} 227"/><text x="45" y="50" text-anchor="middle" class="svgth">${okCount}/${checks.length}</text></svg><div class="t1">${ehEsc(this._t('health_title'))}</div></div><section class="box">`;
    o += checks.map(([key, ok, detail, act]) => `<div class="check"><span class="pa sm" style="${ehTint(ok ? EH_OK : EH_AMBER)}">${ehIcon(ok ? 'check' : 'alert-outline', 14)}</span><div class="tt"><div class="a1">${ehEsc(this._t(key === 'contract' ? key : `checks.${key}`))}</div><div class="t3">${ehEsc(detail || this._t('check_missing'))}</div></div>${ok ? '' : action(act)}</div>`).join('');
    o += '</section></div>';
    if (d.home) return o;
    o += this._box(this._t('schematic'), this._t('schematic_hint'), `${this._schematic()}${this._nodeDetail()}`);
    const cap = (kind) => (Array.isArray(s[kind]) ? s[kind] : []).reduce((a, u) => a + (Number(u.kwp) || 0), 0);
    const unitRow = (kind, label) => {
      const n = (Array.isArray(s[kind]) ? s[kind] : []).length;
      return `<tr><td>${ehEsc(label)}</td><td>${n}${cap(kind) ? ` · ${this._num(cap(kind), 2)} kWp` : ''}</td></tr>`;
    };
    o += this._box(this._t('strings_box'), d.kwp_estimated ? this._t('estimated') : this._t('kwp', { v: this._num(d.kwp, 2) }), `<table class="roles">${unitRow('planes', this._t('planes'))}${unitRow('strings', this._t('strings'))}${unitRow('panels', this._t('panels_title'))}<tr><td>${ehEsc(this._t('inverter_max_short'))}</td><td>${this._kw(d.inverter_max_kw)}</td></tr><tr><td>${ehEsc(this._t('export_limit'))}</td><td>${d.export_limit_kw ? this._kw(d.export_limit_kw) : '–'}</td></tr></table><div class="entbar"><button class="copy ghost" data-sub="sources">${ehIcon('chevron-right', 14)} ${ehEsc(this._t('open'))}</button></div>`);
    o += this._reference();
    return o;
  }

  _reference() {
    const R = this._data.reference || {};
    const order = [
      ['measured', R.irradiance],
      ['forecast', R.forecast],
      ['weather', R.weather],
      ['clearsky', null],
    ];
    const used = R.source || 'clearsky';
    const rows = order
      .map(([kind, entity]) => {
        const on = kind === used;
        const avail = kind === 'clearsky' || !!entity;
        return `<div class="check"><span class="pa sm" style="${ehTint(on ? EH_OK : EH_REST)}">${ehIcon(on ? 'check' : avail ? 'minus' : 'close', 14)}</span><div class="tt"><div class="a1">${ehEsc(this._t(`reference_kind.${kind}`))}</div><div class="t3">${entity ? `<code>${ehEsc(entity)}</code> · ` : ''}${kind === 'clearsky' && !on ? '' : ehEsc(this._t(`reference_hint.${kind}`))}</div></div></div>`;
      })
      .join('');
    return this._box(this._t('reference'), this._t(`reference_kind.${used}`), `${rows}${R.irradiance ? '' : this._snip('energy_hub:\n  entities:\n    irradiance: sensor.solar_radiation\n  weather: weather.home\n')}`);
  }

  _schematic() {
    const d = this._data;
    const L = d.layout || {};
    const items = d.batteries.items;
    const dc = items.filter((b) => b.coupling === 'dc');
    const ac = items.filter((b) => b.coupling !== 'dc');
    const sel = this._node;
    // SVG text does not wrap or clip: a long name (FoxESS - Modbus (FoxESSmodbus), #34) is cut to the box, with an ellipsis.
    const fit = (text, w, px) => {
      const max = Math.max(4, Math.floor((w - 48) / px));
      const str = String(text ?? '');
      return str.length > max ? `${str.slice(0, max - 1).trimEnd()}…` : str;
    };
    const node = (key, x, y, w, h, title, sub, color, icon, third = '') => `<g class="node${sel === key ? ' on' : ''}" data-node="${ehEsc(key)}" tabindex="0" role="button"><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="10" fill="var(--card-background-color)" stroke="${color}" stroke-width="${sel === key ? 2.5 : 1.4}"/><circle cx="${x + 20}" cy="${y + h / 2}" r="13" fill="${color}" fill-opacity=".14"/><g transform="translate(${x + 11} ${y + h / 2 - 9}) scale(.75)" style="color:${color}"><path fill="currentColor" d="${EH_ICONS[icon]}"/></g><title>${ehEsc(title)}</title><text class="svgth" x="${x + 40}" y="${y + h / 2 - (third ? 10 : 3)}" style="font-size:12px">${ehEsc(fit(title, w, 6.55))}</text><text class="svgt" x="${x + 40}" y="${y + h / 2 + (third ? 5 : 12)}" style="font-size:10px">${ehEsc(fit(sub, w, 4.8))}</text>${third ? `<text class="svgt" x="${x + 40}" y="${y + h / 2 + 19}" style="font-size:10px">${ehEsc(fit(third, w, 4.8))}</text>` : ''}</g>`;
    // DC side on the left: the panels and the DC-coupled batteries feed the inverter
    const dcBottom = 110 + Math.max(dc.length, 0) * 62;
    const busY = Math.max(dcBottom, 150) + 10;
    // Two meters in a row (#154, #158): the home's on the bus, the grid's at the other end, and between them the one
    // worked out for the consumers that come after the home, wired to it.
    const after = (d.consumers || []).filter((c) => c.solar_after_home);
    const rows = Math.ceil(after.length / 4);
    // The price of the home stands on its meter, as that of each consumer on its own (#165): one more line, a taller row.
    const F = d.finances || {};
    const homePrice = after.length && F.import_price != null && (F.comparator?.contract || this._settings?.tariff?.own_price) ? `${this._eur(F.import_price, 4)}/kWh` : '';
    const boxH = homePrice ? 62 : 50;
    const H = busY + 30 + boxH + (rows ? 10 + rows * 80 : 0);
    let o = `<svg class="schema" viewBox="0 0 680 ${H}" role="img" aria-label="${ehEsc(this._t('schematic'))}">`;
    o += '<path d="M180 49 H250" stroke="#EF9F27" stroke-width="3"/>';
    for (let i = 0; i < dc.length; i++) o += `<path d="M180 ${135 + i * 62} H215 V60 H250" fill="none" stroke="#EF9F27" stroke-width="3"/>`;
    o += '<text class="svgt" x="215" y="42" text-anchor="middle" style="font-size:10px;fill:#BA7517">DC</text>';
    if (L.forecast) o += '<path d="M470 49 H420" fill="none" stroke="var(--secondary-text-color)" stroke-dasharray="3 3"/>';
    // AC side below: AC-coupled batteries, the home and the meter on one bus
    const acRow = ac.map((b) => [`battery:${b.key}`, b.name, `AC · ${this._num(b.capacity_kwh, 1)} kWh`, EH_TEAL, 'battery-charging']);
    acRow.push(['home', this._t(after.length ? 'home_meter' : 'home'), d.roles?.load_power ? this._t('measured_short') : this._t('computed'), EH_GREEN, 'home-lightning-bolt-outline']);
    acRow.push(['meter', after.length ? this._t('grid_meter') : L.meter || this._t('grid'), (after.length && L.meter) || this._t('grid'), EH_BLUE, 'transmission-tower']);
    if (after.length) acRow.splice(-1, 0, ['after_meter', this._t('after_meter'), this._t('computed'), EH_TEAL, 'meter-electric-outline']);
    // Room for the wire between the three meters, the last ones of the row.
    const wires = after.length ? 40 : 0;
    const w = Math.min(after.length ? 175 : 160, (640 - wires - 10 * (acRow.length - 1)) / acRow.length);
    const xs = acRow.map((_r, i) => 20 + i * (w + 10) + (wires / 2) * Math.max(0, i - acRow.length + 3));
    const onBus = after.length ? xs.slice(0, -2) : xs;
    o += `<path d="M335 78 V${busY}" stroke="#378ADD" stroke-width="3"/><path d="M${Math.min(xs[0] + w / 2, 335)} ${busY} H${Math.max(onBus[onBus.length - 1] + w / 2, 335)}" stroke="#378ADD" stroke-width="3"/><text class="svgt" x="343" y="${busY - 8}" style="font-size:10px;fill:#185FA5">AC</text>`;
    for (const x of onBus) o += `<path d="M${x + w / 2} ${busY} V${busY + 20}" stroke="#378ADD" stroke-width="3"/>`;
    o += node('pv', 20, 24, 160, 50, this._t('solar'), `${(L.strings || []).length} strings${L.units ? ` · ${L.units} ${this._t('panels')}` : ''}`, EH_AMBER, 'solar-panel');
    o += node('inverter', 250, 24, 170, 54, L.inverter || this._t('inverter_cap'), `DC → AC · ${this._kw(d.inverter_max_kw)}`, EH_AMBER, 'flash-outline');
    if (L.forecast) o += node('forecast', 470, 24, 190, 50, this._t('forecast'), L.forecast, '#888780', 'weather-cloudy-alert');
    dc.forEach((b, i) => {
      o += node(`battery:${b.key}`, 20, 110 + i * 62, 160, 50, b.name, `DC · ${this._num(b.capacity_kwh, 1)} kWh`, EH_TEAL, 'battery-charging');
    });
    acRow.forEach(([key, t, s2, c, ic], i) => {
      o += node(key, xs[i], busY + 20, w, boxH, t, s2, c, ic, key === 'home' ? homePrice : '');
    });
    if (after.length) {
      // Four to a row, so that the names keep their place; the wire goes down to the next rows along the right edge.
      const [home, own, grid] = xs.slice(-3);
      const tap = own + w / 2;
      const middle = busY + 20 + boxH / 2;
      const under = busY + 20 + boxH;
      let wire = `M${home + w} ${middle} H${own} M${own + w} ${middle} H${grid} M${tap} ${under} V${under + 20}`;
      let boxes = '';
      for (let r = 0; r < rows; r++) {
        const row = after.slice(r * 4, r * 4 + 4);
        const cw = Math.min(160, (640 - 10 * (row.length - 1)) / row.length);
        const span = row.length * (cw + 10) - 10;
        const left = Math.min(Math.max(tap - span / 2, 20), 660 - span);
        const mids = row.map((_c, i) => left + i * (cw + 10) + cw / 2);
        const y = under + 20 + r * 80;
        const ends = [...mids, r ? 670 : tap, ...(r < rows - 1 ? [670] : [])];
        wire += ` M${Math.min(...ends)} ${y} H${Math.max(...ends)}${mids.map((x) => ` M${x} ${y} V${y + 20}`).join('')}${r < rows - 1 ? ` M670 ${y} V${y + 80}` : ''}`;
        row.forEach((c, i) => {
          const [shades, icon] = ehConsumerBadge(this, c);
          boxes += node(`consumer:${c.key}`, left + i * (cw + 10), y + 20, cw, 50, c.name, c.import_price != null ? `${this._eur(c.import_price, 4)}/kWh` : this._t('contract_price'), shades[0], icon);
        });
      }
      o += `<path class="after-home" d="${wire}" fill="none" stroke="#378ADD" stroke-width="3"/>${boxes}`;
    }
    return `${o}</svg>`;
  }

  _nodeDetail() {
    const key = this._node;
    if (!key) return `<div class="hint">${ehEsc(this._t('schematic_click'))}</div>`;
    const d = this._data;
    const s = this._settings || {};
    const roles = d.roles || {};
    const capIcon = { provided: 'check', estimated: 'function-variant', absent: 'minus' };
    const capsOf = (role) => {
      const src = d.sources.find((x) => x.role === role);
      return src ? Object.entries(src.capabilities).map(([k, v]) => `<span class="cap ${v}">${ehIcon(capIcon[v] || 'minus', 12)}${ehEsc(this._t(`cap.${k}`))}</span>`).join('') : '';
    };
    const ents = (list) => `<table class="roles">${list.filter(([, e]) => e).map(([r, e]) => `<tr><td>${ehEsc(r)}</td><td><code>${ehEsc(e)}</code></td><td class="age">${d.ages?.[e] != null ? `${this._num(d.ages[e], 0)} s` : ''}</td></tr>`).join('')}</table>`;
    let title = '';
    let body = '';
    if (key === 'pv' || key === 'inverter') {
      title = key === 'pv' ? this._t('solar') : d.layout?.inverter || this._t('inverter_cap');
      body = `<div>${capsOf('pv')}</div>${ents([['pv_power', roles.pv_power], ['pv_energy', roles.pv_energy]])}${key === 'pv' ? `<div class="t3">${ehEsc((d.layout?.strings || []).join(' · '))}</div>` : ''}`;
    } else if (key === 'forecast') {
      title = d.layout?.forecast || this._t('forecast');
      body = `<div>${capsOf('forecast')}</div>${ents([['forecast_power', roles.forecast_power], ['forecast_energy_today', roles.forecast_energy_today]])}`;
    } else if (key === 'meter') {
      title = d.layout?.meter || this._t('grid');
      body = `<div>${capsOf('meter')}</div>${ents([['grid_power', roles.grid_power], ['grid_import_energy', roles.grid_import_energy], ['grid_export_energy', roles.grid_export_energy]])}${d.export_limit_kw ? `<div class="t3">${ehEsc(this._t('export_limit'))} · ${ehEsc(this._kw(d.export_limit_kw))}</div>` : ''}`;
    } else if (key === 'home') {
      const cascade = (d.consumers || []).some((c) => c.solar_after_home);
      title = this._t(cascade ? 'home_meter' : 'home');
      body = (cascade && !roles.load_power ? `<div class="hint">${ehEsc(this._t('home_meter_hint'))}</div>` : '') + (roles.load_power ? ents([['load_power', roles.load_power]]) : `<div class="hint">${ehEsc(this._t('home_computed'))}</div>`);
    } else if (key === 'after_meter') {
      title = this._t('after_meter');
      body = `<div class="hint">${ehEsc(this._t('after_meter_hint'))}</div>`;
    } else if (key.startsWith('consumer:')) {
      const c = (d.consumers || []).find((x) => `consumer:${x.key}` === key);
      title = c?.name || '';
      body = `${ents([['power', c?.power], ['energy', c?.energy], ['import_price', c?.price_entity]])}<div class="t3">${ehEsc(this._t('after_home'))}</div>`;
    } else if (key.startsWith('battery:')) {
      const b = d.batteries.items.find((x) => `battery:${x.key}` === key);
      const cfg = (s.batteries || []).find((x) => x.key === b?.key) || {};
      const src = d.sources.find((x) => x.platform === b?.platform);
      title = b ? b.name : '';
      body = `<div>${src ? Object.entries(src.capabilities).map(([k, v]) => `<span class="cap ${v}">${ehIcon(capIcon[v] || 'minus', 12)}${ehEsc(this._t(`cap.${k}`))}</span>`).join('') : ''}</div>${ents([['soc', cfg.soc], ['power', cfg.power], ['charge_power', cfg.charge_power], ['discharge_power', cfg.discharge_power]])}<div class="t3">${ehEsc(this._t(`coupling.${b?.coupling}`))} · ${this._num(b?.capacity_kwh, 1)} kWh · ${ehEsc(this._t('reserve', { v: `${this._num(b?.reserve, 0)} %` }))}${cfg.cells ? ` · ${this._t('n_cells', { n: cfg.cells })}` : ''}</div>`;
    }
    return `<div class="nodedetail"><div class="a1">${ehEsc(title)}</div>${body}</div>`;
  }

  _setTariffs() {
    const d = this._data;
    const s = this._settings || {};
    const t = s.tariff || {};
    const inst = s.installation || {};
    const F = d.finances;
    const row = (label, value) => `<tr><td>${ehEsc(label)}</td><td>${value}</td></tr>`;
    const C = F.comparator || {};
    const offerName = (C.offers || []).find((r) => r.key === C.contract)?.name || d.home?.offer?.name || C.name || C.contract;
    const assumed = (flag) => (flag ? ` <span class="pill small">${ehEsc(this._t('assumed'))}</span>` : '');
    const ent = (role) => (d.roles?.[role] ? `<code>${ehEsc(d.roles[role])}</code>` : '–');
    // A price held by an entity comes with each snapshot: the settings are only read once (#151).
    const live = F.flat_prices || { import: t.import ?? F.import_price, export: t.export ?? F.export_price };
    const from = (entity) => (entity ? ` <code>${ehEsc(entity)}</code>` : '');
    let o = ehHouseholdSettings(this);
    // A price of one's own and no contract: what is only assumed for the EDF offers says nothing of this home (#168).
    const own = !C.contract && t.own_price;
    const name = C.contract ? offerName : this._t(own ? 'own_price' : 'no_contract');
    const contract = [
      row(this._t('contract'), ehEsc(name)),
      own && C.kva_assumed ? '' : row(this._t('subscribed_power'), `${C.kva ?? '–'} kVA${assumed(C.kva_assumed)}`),
      own ? '' : row(this._t('offpeak_hours'), `${ehEsc(C.offpeak || '–')}${assumed(C.offpeak_assumed)}`),
      row(this._t('price_now'), `${this._eur(F.import_price, 4)} /kWh`),
      own && !d.roles?.tariff_price ? '' : row(this._t('price_entity'), ent('tariff_price')),
      own && !d.roles?.tariff_color ? '' : row(this._t('color_entity'), ent('tariff_color')),
    ].join('');
    // A contract read from EDF Offres de marché has nothing to write.
    const snippet = own || C.contract_source === 'market_offers' ? '' : this._snip(`energy_hub:\n  tariff:\n    contract: ${C.contract || 'hphc'}\n    kva: ${C.kva || 6}\n    offpeak: "${C.offpeak || '22:00-06:00'}"\n`);
    o += this._box(this._t('contract_box'), C.contract_source ? this._t(`contract_source.${C.contract_source}`) : '', `<table class="roles">${contract}</table>${snippet}`);
    o += this._box(this._t('tariff_box'), d.currency, `<table class="roles">${C.contract && !t.flat ? '' : row(this._t('import_price'), `${this._eur(live.import, 4)} /kWh${from(t.import_entity)}`)}${row(this._t('export_price'), `${this._eur(live.export, 4)} /kWh${from(t.export_entity)}`)}</table>${this._snip(`energy_hub:\n  tariff:\n    import: ${t.import_entity ?? t.import ?? F.import_price}\n    export: ${t.export_entity ?? t.export ?? F.export_price}\n    currency: ${d.currency}\n`)}`);
    // Large consumers: their own price of the kWh drawn, and their meter.
    const cons = this._consumers();
    if (cons.length) {
      const crow = (c) => `<tr><td><span style="color:${c.color}">●</span> ${ehEsc(c.name)}</td><td>${c.import_price != null ? `${this._eur(c.import_price, 4)} /kWh` : ehEsc(this._t('contract_price'))}${from(c.price_entity)}</td><td>${ehEsc(this._t(c.separate_meter ? 'own_meter' : c.solar_after_home ? 'after_home' : 'main_meter'))}</td></tr>`;
      o += this._box(this._t('consumers_box'), '', `<table class="roles">${cons.map(crow).join('')}</table>${this._snip(`energy_hub:\n  consumers:\n    ${cons[0].key}:\n      import_price: ${cons[0].price_entity ?? cons[0].import_price ?? 0.24}\n      ${cons[0].solar_after_home ? 'solar_after_home: true' : `separate_meter: ${cons[0].separate_meter ? 'true' : 'false'}`}\n`)}`);
    }
    if (!d.home) o += this._box(this._t('installation_box'), '', `<table class="roles">${row(this._t('cost'), inst.cost != null ? this._eur(inst.cost, 0) : '–')}${row(this._t('subsidy'), inst.subsidy != null ? this._eur(inst.subsidy, 0) : '–')}${row(this._t('net_cost_label'), F.net_cost != null ? this._eur(F.net_cost, 0) : '–')}${row(this._t('commissioned'), inst.commissioned ? new Date(`${inst.commissioned}T12:00`).toLocaleDateString(this._locale, { day: 'numeric', month: 'long', year: 'numeric' }) : '–')}${row(this._t('inverter_replacement'), `${this._eur(F.inverter_replacement_cost, 0)} · ${this._t('after_years', { v: this._num(F.inverter_lifetime_years, 0) })}`)}</table>${this._snip(`energy_hub:\n  installation:\n    cost: ${inst.cost ?? 9000}\n    subsidy: ${inst.subsidy ?? 0}\n    commissioned: ${inst.commissioned ?? '2024-01-01'}\n`)}`);
    o += this._historyBox(row);
    return `${o}<div class="hint">${ehEsc(this._t('yaml_wins'))}</div>`;
  }

  // The days the history holds, and the button that rebuilds the missing ones from the recorder (#71).
  _historyBox(row) {
    const h = this._data.history;
    if (!h || this._data.demo) return '';
    const date = (s, opts) => new Date(s.length > 10 ? s : `${s}T12:00`).toLocaleDateString(this._locale, opts);
    const long = { day: 'numeric', month: 'long', year: 'numeric' };
    const known = h.first ? this._t('history_since', { n: this._num(h.days, 0), d: date(h.first, long) }) : '–';
    const label = this._rebuildMsg || this._t('history_rebuild');
    const rows = `${row(this._t('history_days'), ehEsc(known))}${row(this._t('history_recorder'), h.recorder_days ? ehEsc(this._t('history_recorder_n', { n: this._num(h.recorder_days, 0) })) : '–')}${row(this._t('history_rebuilt_at'), h.rebuilt_at ? ehEsc(date(h.rebuilt_at, long)) : '–')}`;
    // Only an administrator can run it (the websocket command is admin-only).
    const bar = this._hass?.user?.is_admin ? `<div class="entbar"><button class="copy" data-action="rebuild-history"${this._rebuilding ? ' disabled' : ''}>${ehIcon('history', 14)} ${ehEsc(label)}</button></div>` : '';
    return this._box(this._t('history_box'), '', `<table class="roles">${rows}</table>${bar}<div class="hint">${ehEsc(this._t('history_hint'))}</div>`);
  }

  async _rebuildHistory() {
    this._rebuilding = true;
    this._rebuildMsg = this._t('history_rebuilding');
    this._render();
    try {
      const r = await this._hass.callWS({ type: 'energy_hub/rebuild_history' });
      this._rebuildMsg = this._t('history_rebuilt', { n: this._num(r?.days ?? 0, 0) });
    } catch (err) {
      this._rebuildMsg = `${this._t('entities_failed')}${err?.message ? ` · ${err.message}` : ''}`;
    }
    this._rebuilding = false;
    this._render();
  }

  _setAlerts() {
    const d = this._data;
    const s = this._settings || {};
    const active = new Set(d.alerts.map((a) => a.kind));
    // Only the rules that can apply: none about panels without solar, none about batteries without one.
    const packs = d.batteries.items.length;
    const kinds = [...(d.home ? [] : ['clipping', 'string_lagging', 'shading', 'soiling']), ...(packs ? ['cell_drift'] : []), ...(packs > 1 ? ['battery_exchange'] : []), ...ehHouseholdRules(d), 'stale'];
    const missing = d.alerts.find((a) => a.kind === 'stale')?.entities || [];
    const names = (k) => (k === 'stale' && missing.length ? `<div class="t3"><code>${ehEsc(missing.join(', '))}</code></div>` : '');
    const rows = kinds.map((k) => ehAlertRow(this, k, active.has(k), names(k))).join('');
    const failed = this._muteError ? `<div class="hint">${ehEsc(this._muteError)}</div>` : '';
    let o = this._box(this._t('alert_rules'), this._t('active_n', { n: active.size }), `${rows}${failed}`);
    o += this._box(this._t('notifications'), '', `<table class="roles"><tr><td>${ehEsc(this._t('notify_target'))}</td><td>${s.notify ? `<code>${ehEsc(s.notify)}</code>${s.notify_auto ? ` <span class="pill small">${ehEsc(this._t('detected'))}</span>` : ''}` : ehEsc(this._t('no_notify'))}</td></tr><tr><td>${ehEsc(this._t('event_name'))}</td><td><code>energy_hub_alert</code></td></tr><tr><td>${ehEsc(this._t('frequency'))}</td><td>${ehEsc(this._t('once_a_day'))}</td></tr></table>${s.notify ? '' : this._snip('energy_hub:\n  notify: notify.mobile_app_phone\n')}`);
    return o;
  }

  _setYaml() {
    const s = this._settings;
    if (!s?.yaml) return `<div class="hint">${ehEsc(this._t('loading'))}</div>`;
    return `<section class="box"><div class="hd"><div><h3>${ehEsc(this._t('yaml'))}</h3><span class="hint">${ehEsc(this._t(s.yaml_configured ? 'yaml_in_use' : 'yaml_detected'))}</span></div>
      ${this._snip(s.yaml)}</div><pre tabindex="0"><code>${ehEsc(s.yaml)}</code></pre></section>`;
  }

  // ---------- render
  // `soft`: after a push, nothing is written when the page stays the same.
  _render(soft = false) {
    // Whatever draws the page again ends the drag of a module: its row is gone.
    this._moduleDrag = false;
    if (!this.shadowRoot) return;
    // The chart's drawing is replaced, with the pointer it had captured: a drag (or a touch) in progress ends here, or
    // every later push would wait for a release that never comes (#81).
    this._chartPointer = null;
    this._chartTouch = null;
    this._phone?.();
    let body;
    if (this._error) body = `<div class="empty">${ehEsc(this._t('not_loaded'))}<br><small>${ehEsc(this._error)}</small></div>`;
    else if (!this._data) body = `<div class="empty">${ehEsc(this._t('loading'))}</div>`;
    else {
      // A tab of the other view (an old link, a home whose panels were just found) shows the Overview.
      if (!ehTabs(this._data, this._hass?.user?.is_admin).some(([k]) => k === this._tab)) this._tab = 'overview';
      this._snips = [];
      const content = {
        overview: this._data.home ? ehHomeOverview : this._overview,
        consumption: ehHomeConsumption, budget: ehHomeBudget, meters: ehHomeMeters,
        production: this._production, losses: this._losses, finances: this._finances,
        batteries: this._batteries, usages: ehUsages, planner: ehPlanner, heating: ehHeating, settings: this._settingsTab,
      }[this._tab];
      body = `${this._header()}<main data-view="${this._tab}" class="${this._data.home ? 'home' : ''}">${content.call(this, this)}</main>`;
    }
    const styled = ehAdoptStyles(this.shadowRoot);
    const html = `${styled ? '' : `<style>${EH_CSS}${ENERGY_HUB_PHONE_CSS}${EH_UI_CSS}</style>`}<div class="scroll ${this._narrow ? 'narrow' : ''}">${body}</div>`;
    if (soft && html === this._drawn) return;
    this._drawn = html;
    this._bannerKey = this._liveBannerKey();
    const scroll = this.shadowRoot.querySelector('.scroll');
    const top = scroll?.scrollTop || 0;
    // Safari scrolls past the end for a moment, on its elastic edge.
    const end = scroll ? scroll.scrollHeight - scroll.clientHeight : 0;
    const sameTab = soft && this.shadowRoot.querySelector('.tab.on')?.dataset?.tab === this._tab;
    const subtab = () => JSON.stringify(this.shadowRoot.querySelector('.subtab.on')?.dataset ?? null);
    const subBefore = subtab();
    const tabBefore = this.shadowRoot.querySelector('.tab.on')?.dataset?.tab;
    // Keyboard on today's chart: keep the focus on it through the 30-second refresh (#81).
    const chartFocus = this.shadowRoot.activeElement?.classList?.contains('hit');
    const solarFocus = this.shadowRoot.activeElement?.classList?.contains('pv-profile');
    const batteryFocus = this.shadowRoot.activeElement?.classList?.contains('bt-graph');
    const budgetFocus = this.shadowRoot.activeElement?.dataset?.budgetChart;
    const planFocus = this.shadowRoot.activeElement?.classList?.contains('pl-chart');
    const hourFocus = this.shadowRoot.activeElement?.dataset?.uiHour;
    rcMorph(this.shadowRoot, html);
    const sc = this.shadowRoot.querySelector('.scroll');
    const stays = tabBefore === this._tab && subtab() === subBefore;
    ehHoldScroll(sc, stays ? Math.min(top, end) : 0);
    // Written only when it moved: Safari ends a flick of the finger at any write, even of the same value.
    if (sc.scrollTop !== top) sc.scrollTop = top;
    rcOn(sc, 'scroll', () => {
      ehHoldScroll(sc, sc.scrollTop, true);
      // Folded, the banner leaves below it the height it lost (its margin-bottom), so the page never moves nor changes
      // length: otherwise the browser corrects the scroll, crosses the threshold again, and the banner folds and unfolds
      // without end. It folds once that height is scrolled past, which leaves no gap under it.
      const lost = this.hasAttribute?.('ph-tall') ? 66 : 38;
      const c = sc.scrollTop > (this._collapsed ? lost : lost + 8);
      if (c !== this._collapsed) {
        this._collapsed = c;
        this.shadowRoot.querySelector('.banner')?.classList.toggle('collapsed', c);
      }
    }, { passive: true });
    this._bind();
    if (sc.scrollTop !== top) sc.scrollTop = top;
    // Keep a manually scrolled tab strip in place on background updates.
    const moved = [sameTab ? '' : '.tab.on, .tabpill.on', subtab() === subBefore ? '' : '.subtab.on'].filter(Boolean).join(', ');
    if (moved) {
      for (const active of this.shadowRoot.querySelectorAll(moved)) {
        const strip = active.parentElement;
        if (strip.scrollWidth > strip.clientWidth) strip.scrollLeft = active.offsetLeft - (strip.clientWidth - active.offsetWidth) / 2;
      }
    }
    if (chartFocus) this.shadowRoot.querySelector('svg.curve .hit')?.focus({ preventScroll: true });
    if (solarFocus) this.shadowRoot.querySelector('.pv-profile')?.focus({ preventScroll: true });
    if (batteryFocus) this.shadowRoot.querySelector('.bt-graph')?.focus({ preventScroll: true });
    if (budgetFocus) this.shadowRoot.querySelector(`[data-budget-chart="${budgetFocus}"]`)?.focus({ preventScroll: true });
    if (planFocus) this.shadowRoot.querySelector('.pl-chart')?.focus({ preventScroll: true });
    if (hourFocus != null) this.shadowRoot.querySelector(`[data-ui-hour="${hourFocus}"]`)?.focus({ preventScroll: true });
  }

  _bindModules(root) {
    const move = (list, from, to) => {
      if (to >= 0 && to < list.length) list.splice(to, 0, ...list.splice(from, 1));
    };
    const find = (layout, key) => layout.find((g) => g.modules.some((m) => m.key === key)).modules;
    const place = (key, to) => this._editModules((layout) => {
      const list = find(layout, key);
      move(list, list.findIndex((m) => m.key === key), to(list));
    }, `[data-grip="${key}"]`);
    for (const el of root.querySelectorAll('[data-module]')) {
      const key = el.dataset.module;
      rcOn(el, 'click', () => this._editModules((layout) => {
        const module = find(layout, key).find((m) => m.key === key);
        module.on = !module.on;
      }, `[data-module="${key}"]`));
    }
    for (const el of root.querySelectorAll('[data-group]')) {
      rcOn(el, 'click', () => this._editModules((layout) => {
        const from = layout.findIndex((g) => g.key === el.dataset.group);
        move(layout, from, from + Number(el.dataset.step));
      }, `[data-group="${el.dataset.group}"][data-step="${el.dataset.step}"]`));
    }
    for (const el of root.querySelectorAll('[data-grip]')) {
      const key = el.dataset.grip;
      rcOn(el, 'keydown', (e) => {
        const step = { ArrowUp: -1, ArrowDown: 1 }[e.key];
        if (!step) return;
        e.preventDefault();
        place(key, (list) => list.findIndex((m) => m.key === key) + step);
      });
      // Dragged by its handle, mouse or finger: the row follows, and takes the place it is over once released.
      rcOn(el, 'pointerdown', (e) => {
        if (e.button) return;
        const row = el.closest('.mod');
        const rows = [...row.parentElement.querySelectorAll('.mod')];
        const middles = rows.map((o) => o.getBoundingClientRect()).map((b) => b.top + b.height / 2);
        const from = rows.indexOf(row);
        let to = from;
        el.setPointerCapture(e.pointerId);
        this._moduleDrag = true;
        row.classList.add('dragged');
        const onMove = (ev) => {
          const y = middles[from] + ev.clientY - e.clientY;
          row.style.transform = `translateY(${ev.clientY - e.clientY}px)`;
          to = middles.filter((m, i) => i !== from && m < y).length;
        };
        const end = (ev) => {
          el.removeEventListener('pointermove', onMove);
          el.removeEventListener('pointerup', end);
          el.removeEventListener('pointercancel', end);
          el.removeEventListener('lostpointercapture', end);
          this._moduleDrag = false;
          if (ev.type === 'pointerup' && to !== from) place(key, () => to);
          else this._render();
        };
        rcOn(el, 'pointermove', onMove);
        rcOn(el, 'pointerup', end);
        rcOn(el, 'pointercancel', end);
        rcOn(el, 'lostpointercapture', end);
      });
    }
    for (const el of root.querySelectorAll('[data-modules]')) {
      rcOn(el, 'click', () => {
        const { modules: action } = el.dataset;
        if (action !== 'discard') return this._saveModules(action === 'auto' ? null : ehModuleChoice(this._moduleDraft));
        this._moduleDraft = null;
        return this._render();
      });
    }
  }

  _bind() {
    const root = this.shadowRoot;
    rcOn(root.querySelector('[data-ui-chart]'), 'click', () => {
      this._uiHourly = !this._uiHourly;
      this._render();
      this.shadowRoot.querySelector('[data-ui-chart]')?.focus({preventScroll:true});
    });
    for (const el of root.querySelectorAll('[data-ui-hour]')) {
      const pick = () => {
        const hour = Number(el.dataset.uiHour);
        this._uiHour = this._uiHour === hour ? null : hour;
        const svg = el.closest('svg');
        svg.querySelector('[aria-pressed=true]')?.setAttribute('aria-pressed','false');
        el.setAttribute('aria-pressed',String(this._uiHour === hour));
        svg.nextElementSibling.textContent = this._uiHour == null ? '' : el.getAttribute('aria-label');
      };
      rcOn(el, 'click',pick);
      rcOn(el, 'keydown',e => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(); return; }
        const bars = [...el.ownerSVGElement.querySelectorAll('[data-ui-hour]')];
        const i = bars.indexOf(el);
        const next = { ArrowLeft:i-1, ArrowRight:i+1, Home:0, End:bars.length-1 }[e.key];
        if (!Number.isInteger(next)) return;
        e.preventDefault();
        const target = bars[next];
        if (!target) return;
        target.focus({preventScroll:true});
        if (target.getAttribute('aria-pressed') !== 'true') target.dispatchEvent(new Event('click'));
      });
    }
    if (this._tab === 'production') ehBindSolar(this,root);
    if (this._tab === 'batteries') this._bindBatteryDay(root);
    for (const el of root.querySelectorAll('[data-ui-panel]')) {
      rcOn(el, 'click', () => {
        const matrix = el.closest('.ui-matrix');
        this._uiRoof ??= new Map();
        this._uiRoof.set(matrix.dataset.uiSystem,el.dataset.uiCell);
        matrix.querySelector('[aria-pressed=true]')?.setAttribute('aria-pressed','false');
        el.setAttribute('aria-pressed','true');
        matrix.nextElementSibling.textContent = el.dataset.uiPanel;
      });
    }
    for (const el of root.querySelectorAll('details[data-ui-open]')) {
      rcOn(el, 'toggle', () => {
        if (!el.isConnected) return;
        this._uiOpen ??= new Set();
        if (el.open) this._uiOpen.add(el.dataset.uiOpen);
        else this._uiOpen.delete(el.dataset.uiOpen);
      });
    }
    this._bindModules(root);
    ehBindUsages(this, root);
    ehBindEnergies(this, root);
    ehBindContracts(this, root);
    ehBindPlan(this, root);
    if (this._tab === 'meters') ehBindMeters(this, root);
    if (this._tab === 'consumption') ehBindConsumption(this,root);
    if (this._tab === 'finances') {
      for (const el of root.querySelectorAll('[data-gain],[data-bill-span]')) {
        rcOn(el, 'click',()=>{
          if (el.dataset.gain) this._gainDate = el.dataset.gain;
          else this._billSpan = el.dataset.billSpan;
          this._render();
          root.querySelector(el.dataset.gain?'[data-gain][aria-pressed=true]':'[data-bill-span][aria-pressed=true]')?.focus({preventScroll:true});
        });
      }
    }
    ehBindStats(this, root);
    ehBindInvoices(this, root);
    this._bindLiveRegion(root);
    const bindSetting = (selector, type, key, read, after) => {
      for (const el of root.querySelectorAll(selector)) {
        rcOn(el, 'click', async () => {
          if (!this._hass?.user?.is_admin) return;
          try {
            const res = await this._hass.callWS({ type, [key]: read(el) });
            this._settings = { ...this._settings, ...res };
            after?.();
            this._render();
          } catch (_err) {
            // Unauthorized or offline
          }
        });
      }
    };
    bindSetting('[data-phone]', 'energy_hub/set_phone_header', 'phone_header', (el) => el.dataset.phone);
    bindSetting('[data-flow-view]', 'energy_hub/set_flow_view', 'flow_view', (el) => el.dataset.flowView, () => {
      this._uiCompact = null;
    });
    bindSetting('[data-live-refresh]', 'energy_hub/set_live_refresh', 'live_refresh', (el) => Number(el.dataset.liveRefresh));
    for (const el of root.querySelectorAll('[data-battery]')) {
      rcOn(el, 'click', () => {
        this._battery = el.dataset.battery;
        this._cell = null;
        this._render();
      });
    }
    for (const el of root.querySelectorAll('[data-cell]')) {
      rcOn(el, 'click', () => {
        this._cell = Number(el.dataset.cell);
        this._render();
      });
    }
    for (const el of root.querySelectorAll('[data-cellmetric]')) {
      rcOn(el, 'click', () => {
        this._cellMetric = el.dataset.cellmetric;
        this._render();
      });
    }
    for (const el of root.querySelectorAll('[data-period]')) {
      rcOn(el, 'click', () => {
        this._period = el.dataset.period;
        this._periodChosen = true;
        this._chartPin = null;
        this._chartHover = null;
        this._render();
      });
    }
    for (const el of root.querySelectorAll('[data-sub]')) {
      rcOn(el, 'click', () => {
        this._sub = el.dataset.sub;
        this._moduleDraft = null;
        this._modulesMessage = '';
        this._render();
        root.querySelector('.scroll').scrollTop = 0;
        root.querySelector('.subtabs .on')?.focus({ preventScroll: true });
      });
    }
    for (const el of root.querySelectorAll('[data-node]')) {
      const pick = () => {
        this._node = this._node === el.dataset.node ? null : el.dataset.node;
        this._render();
      };
      rcOn(el, 'click', pick);
      rcOn(el, 'keydown', (e) => {
        // Space would scroll the page as well
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(); }
      });
    }
    for (const el of root.querySelectorAll('[data-snip]')) {
      rcOn(el, 'click', async () => {
        try {
          await ehCopyText(this._snips[Number(el.dataset.snip)], root);
          el.textContent = this._t('copied');
        } catch (_err) {
          // neither the Clipboard API nor the fallback could copy: the button keeps its label, no false "Copied"
        }
      });
    }
    rcOn(root.querySelector('[data-rate]'), 'input', (e) => {
      this._rate = Number(e.target.value);
      this._render();
    });
    for (const el of root.querySelectorAll('[data-action="refresh"]')) rcOn(el, 'click', async () => {
      try {
        this._data = await this._hass.callWS({ type: 'energy_hub/snapshot' });
        this._render();
      } catch (_err) {
        // kept as is
      }
    });
    for (const el of root.querySelectorAll('[data-erole]')) {
      const check = () => el.classList.toggle('bad', this._unknownEntities(el.value).length > 0);
      check();
      rcOn(el, 'input', () => {
        this._entDraft = { ...this._entDraft, [el.dataset.erole]: el.value };
        check();
      });
      rcOn(el, 'blur', () => this._deferRender());
    }
    rcOn(root.querySelector('[data-action="save-entities"]'), 'click', async (ev) => {
      const roles = {};
      for (const el of root.querySelectorAll('[data-erole]')) {
        roles[el.dataset.erole] = el.value
          .split(/[\s,]+/)
          .map((s) => s.trim())
          .filter(Boolean);
      }
      await this._saveSetting(ev.currentTarget, () => this._hass.callWS({ type: 'energy_hub/set_entities', roles }), () => {
        this._entDraft = null;
      });
    });
    const instInputs = [...root.querySelectorAll('[data-pfield]'), ...root.querySelectorAll('[data-ufield]')];
    for (const el of instInputs) {
      rcOn(el, 'input', () => {
        const kind = el.dataset.ukind || 'planes';
        const idx = Number(el.dataset.ui ?? el.dataset.pi);
        const row = this._instRows(kind)[idx];
        if (!row) return;
        row[el.dataset.ufield || el.dataset.pfield] = el.type === 'checkbox' ? el.checked : el.value;
        // Editing a detected unit turns it into a declared one, so it has to be persisted.
        if (kind !== 'planes') row._edited = true;
      });
      rcOn(el, 'blur', () => this._deferRender());
    }
    const onAction = (name, fn) => {
      for (const el of root.querySelectorAll(`[data-action="${name}"]`)) rcOn(el, 'click', (ev) => fn(ev.currentTarget));
    };
    onAction('plane-add', () => {
      this._instRows('planes').push({ kwp: null, tilt: null, azimuth: null });
      this._render();
    });
    onAction('plane-del', (btn) => {
      this._instRows('planes').splice(Number(btn.dataset.pi), 1);
      this._render();
    });
    onAction('unit-add', (btn) => {
      this._instRows(btn.dataset.ukind).push({ name: '', kwp: null, tilt: null, azimuth: null, power: '', voltage: '', current: '', count_in_total: null, _edited: true });
      this._render();
    });
    onAction('unit-del', (btn) => {
      const [unit] = this._instRows(btn.dataset.ukind).splice(Number(btn.dataset.ui), 1);
      // A unit the profile detected comes back at the next detection unless its entities are ignored (#41).
      if (unit && (unit.detected ?? unit.declared === false)) {
        const ids = ['power', 'voltage', 'current'].map((k) => String(unit[k] || '').trim()).filter(Boolean);
        this._instDraft.ignore = [...new Set([...(this._instDraft.ignore || []), ...ids])];
      }
      this._render();
    });
    onAction('unit-ignore', (btn) => {
      const kind = btn.dataset.ukind;
      this._instRows(kind);
      const unit = (this._settings?.[`detected_${kind}`] || [])[Number(btn.dataset.udi)] || {};
      // Same as deleting a detected row (#41): ignoring its entities stops the detection from bringing it back.
      const ids = ['power', 'voltage', 'current'].map((k) => String(unit[k] || '').trim()).filter(Boolean);
      this._instDraft.ignore = [...new Set([...(this._instDraft.ignore || []), ...ids])];
      this._render();
    });
    const saveInstallation = (btn, groups) =>
      this._saveSetting(
        btn,
        () => this._hass.callWS({ type: 'energy_hub/set_installation', ...this._instPayload(groups) }),
        () => {
          this._instDraft = null;
          this._instBase = null;
        },
      );
    onAction('rebuild-history', () => this._rebuildHistory());
    onAction('save-planes', (btn) => saveInstallation(btn, { planes: this._instRows('planes') }));
    onAction('save-installation', (btn) =>
      saveInstallation(btn, { strings: this._instRows('strings'), panels: this._instRows('panels'), ignore: this._instDraft.ignore }),
    );
    rcOn(root.querySelector('[data-action="menu"]'), 'click', () => this.dispatchEvent(new Event('hass-toggle-menu', { bubbles: true, composed: true })));
    ehBindHousehold(this, root);
    this._bindCurve();
    this._fitPortrait();
  }

  // The portrait flow's drawing is stretched to its section's width (#81): its dots, ellipses, get the x radius that
  // keeps them round, now and whenever the width changes (the last width is also used by the next render).
  _fitPortrait() {
    this._portraitObserver?.disconnect();
    this._portraitObserver = null;
    const section = this.shadowRoot.querySelector('.flow-portrait');
    if (!section) return;
    const fit = () => {
      const w = section.getBoundingClientRect?.().width;
      if (!w) return;
      this._portraitWidth = w;
      for (const dot of section.querySelectorAll('.fp-dot')) rcSet(dot, 'rx', ((dot.dataset.r * 360) / w).toFixed(2));
    };
    fit();
    if (typeof ResizeObserver === 'function') {
      this._portraitObserver = new ResizeObserver(fit);
      this._portraitObserver.observe(section);
    }
  }

  /**
   * Saves a setting over the websocket, then takes a new subscription: saving
   * reloads the integration, so the old subscription belonged to a coordinator
   * that no longer exists. The button carries the outcome and comes back when
   * the call fails, and `clear` drops the draft the saved rows came from.
   */
  /**
   * A render on blur swallows the click on the next field: defer it, and skip it
   * when the focus only moved from one input to another of the same form.
   */
  _deferRender() {
    setTimeout(() => {
      // A button pressed right after typing (Save): rendering now would replace it before its click lands, and
      // Safari does not focus buttons, so the focus test below cannot tell (#46). The release renders instead.
      if (this._pressing) return;
      if (this._renderLater && !this.shadowRoot.activeElement?.classList?.contains('entin')) {
        this._renderLater = false;
        this._render();
      }
    }, 0);
  }

  async _saveSetting(btn, call, clear) {
    btn.disabled = true;
    try {
      await call();
      btn.textContent = this._t('entities_saved');
      clear();
      this._renderLater = false;
    } catch (err) {
      btn.textContent = this._t('entities_failed');
      btn.title = err?.message || '';
      // The reason shows next to the button: a tooltip alone stays out of sight on a touch screen (#51).
      const bar = btn.parentElement;
      if (bar && err?.message) {
        let note = bar.querySelector('.savemsg');
        if (!note) {
          note = btn.ownerDocument.createElement('span');
          note.className = 'hint savemsg';
          note.setAttribute?.('data-rc-own', '');
          bar.append(note);
        }
        note.textContent = err.message;
      }
      btn.disabled = false;
      return;
    }
    await this._resubscribe();
  }

  // Today's chart (#81): the readout under it follows the mouse; a click or a pen pins a slot (dragging moves it); a
  // finger pins one with a tap or a sideways drag, a tap on the pinned slot goes back to the latest, and a vertical swipe
  // only scrolls the page. The arrow keys step through the slots, Home / End jump to the first / last and Escape goes
  // back to the latest. A pinned slot, or the one under the mouse, survives the 30-second refresh, which waits for a drag
  // to end.
  _bindCurve() {
    const svg = this.shadowRoot.querySelector('svg.curve');
    // The other tabs draw charts without a hit area, while the meta of today's chart is still there (#132).
    const hit = svg?.querySelector('.hit');
    const meta = this._curveMeta;
    if (!hit || !meta?.slots?.length || this._period !== 'today') return;
    const hov = svg.querySelector('.hov');
    const out = this.shadowRoot.querySelector('.readout');
    const { slots } = meta;
    const end = slots.length - 1;
    let active = -1;
    const show = (i, mark) => {
      active = i;
      const display = mark ? '' : 'none';
      if (hov.style.display !== display) hov.style.display = display;
      if (mark) {
        const x = meta.x0 + ((slots[i] - meta.t0) / (meta.t1 - meta.t0)) * (meta.x1 - meta.x0);
        rcSet(hov, 'x1', x);
        rcSet(hov, 'x2', x);
      }
      const { html, text } = this._readout(slots[i]);
      rcMorph(out, html);
      rcSet(hit, 'aria-valuenow', i);
      rcSet(hit, 'aria-valuetext', text);
    };
    const rest = () => {
      const hovered = slots.indexOf(this._chartHover);
      if (hovered >= 0) return show(hovered, true);
      const i = slots.indexOf(this._chartPin);
      show(i >= 0 ? i : end, i >= 0);
    };
    const pin = (i) => {
      this._chartPin = slots[i];
      this._chartHover = null;
      show(i, true);
    };
    const at = (ev) => {
      const r = svg.getBoundingClientRect();
      const sx = ((ev.clientX - r.left) * meta.W) / (r.width || 1);
      const t = meta.t0 + ((sx - meta.x0) / (meta.x1 - meta.x0)) * (meta.t1 - meta.t0);
      return Math.max(0, Math.min(end, Math.round((t - slots[0]) / meta.step)));
    };
    // A push that waited for the release is drawn now.
    const flush = () => {
      if (this._chartPointer != null || this._chartTouch || !this._renderLater) return;
      this._renderLater = false;
      this._render();
    };
    // Past this many CSS pixels sideways (and more sideways than down), a finger drags along the chart.
    const SLOP = 8;
    rcOn(hit, 'pointermove', (ev) => {
      const touch = this._chartTouch;
      if (touch?.id === ev.pointerId && this._chartPointer !== ev.pointerId) {
        const dx = Math.abs(ev.clientX - touch.x);
        if (dx <= SLOP || dx <= Math.abs(ev.clientY - touch.y)) return;
        this._chartPointer = ev.pointerId;
        hit.setPointerCapture?.(ev.pointerId);
      }
      if (this._chartPointer === ev.pointerId) pin(at(ev));
      else if (ev.pointerType === 'mouse') {
        const i = at(ev);
        this._chartHover = slots[i];
        show(i, true);
      }
    });
    rcOn(hit, 'pointerdown', (ev) => {
      if (!ev.isPrimary || ev.button > 0) return;
      if (ev.pointerType === 'touch') {
        // Nothing is pinned yet: the browser may still take the gesture for a page scroll (pointercancel).
        this._chartTouch = { id: ev.pointerId, x: ev.clientX, y: ev.clientY, before: this._chartPin };
        return;
      }
      this._chartPointer = ev.pointerId;
      hit.setPointerCapture?.(ev.pointerId);
      pin(at(ev));
    });
    rcOn(hit, 'pointerup', (ev) => {
      const touch = this._chartTouch;
      if (touch?.id !== ev.pointerId) return;
      this._chartTouch = null;
      if (this._chartPointer === ev.pointerId) return;
      // A tap: pins the slot under the finger, or releases it when it was the one already pinned.
      const i = at(ev);
      if (slots[i] === touch.before) {
        this._chartPin = null;
        rest();
      } else pin(i);
    });
    rcOn(hit, 'pointercancel', (ev) => {
      const touch = this._chartTouch;
      if (touch?.id !== ev.pointerId) return;
      // The page scrolled: undo what this finger pinned.
      this._chartTouch = null;
      if (this._chartPointer === ev.pointerId) this._chartPointer = null;
      this._chartPin = touch.before;
      rest();
      flush();
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      rcOn(hit, type, (ev) => {
        if (this._chartPointer === ev.pointerId) this._chartPointer = null;
        flush();
      });
    }
    rcOn(hit, 'pointerleave', () => {
      this._chartHover = null;
      if (this._chartPointer == null) rest();
    });
    rcOn(hit, 'keydown', (ev) => {
      if (ev.key === 'Escape') {
        this._chartPin = null;
        this._chartHover = null;
        rest();
        return;
      }
      const i = { ArrowLeft: active - 1, ArrowDown: active - 1, ArrowRight: active + 1, ArrowUp: active + 1, Home: 0, End: end }[ev.key];
      if (i == null) return;
      ev.preventDefault();
      pin(Math.max(0, Math.min(end, i)));
    });
    rest();
  }

}
