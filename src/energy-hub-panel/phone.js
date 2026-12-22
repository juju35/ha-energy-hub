// ── Phones: the header ──
// Home Assistant keeps a panel clear of the screen's edges (the status bar, a camera or a status capsule at the side) by
// padding around it. The page is drawn up to the edges all the same, its header under them, its content staying clear: the padding is measured on the element around the panel and handed to the styles as `--ph-t`, `--ph-r`
// and `--ph-l` (0 where there is none). With `phone_header: tall`, a panel under 600 px gets a 118 px header, the scene
// under the title and the buttons (`ph-tall` on the panel).
export const energyHubPanelPhone = (host, choice) => {
  const around = host.parentElement;
  const style = around && typeof getComputedStyle === 'function' ? getComputedStyle(around) : null;
  const px = (side) => Math.max(0, Math.round(Number.parseFloat(style?.[`padding${side}`]) || 0));
  // Not laid out yet (its first render): the page's width, until the next measure
  const width = host.clientWidth || globalThis.innerWidth || 0;
  for (const [name, side] of [['t', 'Top'], ['r', 'Right'], ['l', 'Left']]) host.style?.setProperty?.(`--ph-${name}`, `${px(side)}px`);
  host.toggleAttribute?.('ph-tall', choice === 'tall' && width > 0 && width < 600);
};

/** Keeps the header measured: when the panel comes in, when the window changes, and on `_phone()` after a new setting. */
export const energyHubPanelPhoneWatch = (Panel, choice) => {
  const { connectedCallback, disconnectedCallback } = Panel.prototype;
  Panel.prototype._phone = function () {
    energyHubPanelPhone(this, choice(this));
  };
  Panel.prototype.connectedCallback = function (...args) {
    this._onPhone ??= () => this._phone();
    globalThis.addEventListener?.('resize', this._onPhone);
    this._phone();
    return connectedCallback?.apply(this, args);
  };
  Panel.prototype.disconnectedCallback = function (...args) {
    globalThis.removeEventListener?.('resize', this._onPhone);
    return disconnectedCallback?.apply(this, args);
  };
};

export const ENERGY_HUB_PHONE_CSS = `
  .scroll { margin:calc(-1 * var(--ph-t,0px)) calc(-1 * var(--ph-r,0px)) 0 calc(-1 * var(--ph-l,0px)); }
.scroll{height:calc(100% + var(--ph-t,0px))}
.banner{height:calc(90px + var(--ph-t,0px))}
.banner .bar{margin-top:var(--ph-t,0px);padding-inline:calc(14px + var(--ph-l,0px)) calc(14px + var(--ph-r,0px))}
.banner.collapsed{height:calc(52px + var(--ph-t,0px))}
.banner .scene{top:auto;height:90px;right:var(--ph-r,0px);left:auto}
.tabs{padding-inline:0;border-inline:0 solid transparent;border-left-width:calc(16px + var(--ph-l,0px));border-right-width:calc(16px + var(--ph-r,0px))}
main{padding-inline:calc(16px + var(--ph-l,0px)) calc(16px + var(--ph-r,0px))}
:host([ph-tall]) .banner:not(.collapsed){height:calc(118px + var(--ph-t,0px))}
:host([ph-tall]) .banner:not(.collapsed) .bar{height:66px}
:host([ph-tall]) .banner:not(.collapsed) .titles{background:none}
:host([ph-tall]) .banner .scene{height:64px;width:484px}
`;
