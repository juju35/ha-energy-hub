// ── In-place redraw ──
// Home Assistant sets `hass` on every state change of the house. Rewriting the card's whole content then (innerHTML)
// replaces every node: <ha-icon> comes back empty until its own update, the animations start over, the scroll of an
// inner list goes back to the top, a hover or a focus is lost. rcMorph brings the nodes in place in line with the new
// markup instead: same node, text and attributes updated; an item is matched by its key (data-id, data-entity,
// data-key, data-area, data-scene, data-k), the rest by position and tag. What the card's script adds itself after
// drawing is kept: the nodes marked data-rc-own, left where it put them.
export const rcIsOwn = (n) => n?.nodeType === 1 && n.hasAttribute("data-rc-own");
const RC_KEYS = ["data-id", "data-entity", "data-key", "data-area", "data-scene", "data-k"];
const rcKeyOf = (n) => {
  if (n.nodeType !== 1) return null;
  for (const k of RC_KEYS) {
    const v = n.getAttribute(k);
    if (v != null) return `${k}=${v}`;
  }
  return null;
};

// A listener of a drawn node. The card binds its nodes again after each drawing: a node kept in place first loses the
// listeners of the drawing before (rcUnbind), or one tap would run them all.
export const rcOn = (el, type, listener, options) => {
  if (!el) return;
  (el.rcBound ??= []).push([type, listener, options]);
  el.addEventListener(type, listener, options);
};
const rcUnbind = (el) => {
  for (const bound of el.rcBound || []) el.removeEventListener(...bound);
  el.rcBound = undefined;
};

// An attribute the script sets after each drawing: written only when it changes.
export const rcSet = (el, name, value) => {
  if (el.getAttribute(name) !== String(value)) el.setAttribute(name, value);
};

// A form control shows the value of the new markup, but a text being typed is left alone.
const rcSyncControl = (a, b) => {
  if (a.nodeName === "SELECT") {
    if (a.value !== b.value) a.value = b.value;
  } else if (a.nodeName === "INPUT" || a.nodeName === "TEXTAREA") {
    if (a.type === "checkbox" || a.type === "radio") a.checked = b.checked;
    else if (a.value !== b.value && a.getRootNode().activeElement !== a) a.value = b.value;
  }
};

const rcPatchNode = (a, b) => {
  if (a.nodeType !== 1) {
    if (a.nodeValue !== b.nodeValue) a.nodeValue = b.nodeValue;
    return;
  }
  rcUnbind(a);
  for (const { name, value } of b.attributes) if (a.getAttribute(name) !== value) a.setAttribute(name, value);
  for (const { name } of [...a.attributes]) if (!b.hasAttribute(name)) a.removeAttribute(name);
  // A custom element drawn empty fills itself: what it holds is its own.
  if (b.childNodes.length || !a.localName.includes("-")) rcMorphChildren(a, b);
  rcSyncControl(a, b);
};

// A key only counts when it is unique among the siblings (three buttons of one device share its data-entity): the
// others are matched by position and tag.
const rcUniqueKeys = (nodes) => {
  const seen = new Map();
  const name = (n) => {
    const k = rcKeyOf(n);
    return k == null ? null : `${n.nodeName}|${k}`;
  };
  for (const n of nodes) seen.set(name(n), (seen.get(name(n)) ?? 0) + 1);
  return (n) => (seen.get(name(n)) === 1 ? name(n) : null);
};

const rcMorphChildren = (from, to) => {
  const old = [...from.childNodes].filter((n) => !rcIsOwn(n));
  const fresh = [...to.childNodes];
  const oldKey = rcUniqueKeys(old);
  const newKey = rcUniqueKeys(fresh);
  const keyed = new Map(old.map((n) => [oldKey(n), n]));
  const used = new Set();
  let cursor = 0;
  let prev = null;
  for (const n of fresh) {
    const k = newKey(n);
    let match = k == null ? null : keyed.get(k);
    if (k == null) {
      while (cursor < old.length && (used.has(old[cursor]) || oldKey(old[cursor]) != null)) cursor++;
      if (old[cursor]?.nodeName === n.nodeName) match = old[cursor++];
    }
    if (match) {
      used.add(match);
      rcPatchNode(match, n);
    } else match = n;
    // Where it goes: right after the previous node, the card's own nodes staying where they are.
    let ref = prev ? prev.nextSibling : from.firstChild;
    while (rcIsOwn(ref)) ref = ref.nextSibling;
    if (ref !== match) from.insertBefore(match, ref);
    prev = match;
  }
  for (const n of old) if (!used.has(n) && n.parentNode === from) n.remove();
};

// `el`'s content brought in line with `html`, in place (see above); a plain rewrite where there is no DOM to morph.
export const rcMorph = (el, html) => {
  const next = globalThis.document?.createElement?.("template");
  if (!el.childNodes || !next?.content) {
    el.innerHTML = html;
    return;
  }
  next.innerHTML = html;
  rcMorphChildren(el, next.content);
};

// The node itself brought in line with `html`, a single element: its attributes, then its content.
export const ehMorphNode = (el, html) => {
  const next = globalThis.document?.createElement?.("template");
  if (!next?.content) {
    el.outerHTML = html;
    return;
  }
  next.innerHTML = html;
  if (next.content.firstElementChild) rcPatchNode(el, next.content.firstElementChild);
};

// A page that gets shorter while it is scrolled to its end (a chart lower than the one before, an alert gone) would be
// pulled down by the browser, away from what was pressed. The missing height is left empty under it instead, and goes
// as soon as the page is scrolled up past it.
// `release`: while scrolling, it only gets smaller.
export const ehHoldScroll = (sc, top, release = false) => {
  if (!sc?.append) return;
  let room = sc.querySelector('.scroll > .held');
  if (release && !room) return;
  // A page now shorter than the screen does not say by how much: a screen's height is left under it to measure it.
  if (!release && !room && top > 0 && sc.scrollHeight <= sc.clientHeight) {
    room = Object.assign(document.createElement('div'), { className: 'held' });
    room.setAttribute('data-rc-own', '');
    room.style.height = `${sc.clientHeight}px`;
    sc.append(room);
  }
  const height = room?.offsetHeight ?? 0;
  const lacks = Math.ceil(top - (sc.scrollHeight - height - sc.clientHeight));
  const missing = release ? Math.min(lacks, height) : lacks;
  if (missing <= 0 || top <= 0) {
    room?.remove();
    return;
  }
  const held = room ?? document.createElement('div');
  held.className = 'held';
  held.setAttribute('data-rc-own', '');
  if (height !== missing) held.style.height = `${missing}px`;
  if (!room) sc.append(held);
};
