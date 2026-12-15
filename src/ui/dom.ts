// Tiny DOM helpers for the menu layer (no framework: the menus are plain HTML over the canvas).

type Kid = Node | string | number | null | undefined | false;
/** Attributes: `on*` keys become listeners, `class`/`style` set directly, the rest are properties or attributes. */
export type Attrs = Record<string, unknown>;

/**
 * Creates an element.
 * @example h('button', { class: 'btn', onclick: () => go() }, 'Play')
 */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs | null = null, ...kids: (Kid | Kid[])[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (attrs) for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v as EventListener);
    else if (k === 'class') el.className = String(v);
    else if (k === 'style') el.style.cssText = String(v);
    else if (k in el && k !== 'list') (el as unknown as Record<string, unknown>)[k] = v;
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  for (const kid of kids.flat()) if (kid !== null && kid !== undefined && kid !== false) el.append(kid instanceof Node ? kid : String(kid));
  return el;
}

/** Replaces all children. */
export function mount(parent: HTMLElement, ...kids: (Kid | Kid[])[]): void { parent.replaceChildren(); for (const k of kids.flat()) if (k !== null && k !== undefined && k !== false) parent.append(k instanceof Node ? k : String(k)); }

/** A labelled select bound to a value. */
export function select<T extends string | number>(label: string, value: T, options: [T, string][], on: (v: T) => void): HTMLElement {
  const s = h('select', { onchange: (e: Event) => { const raw = (e.target as HTMLSelectElement).value; const o = options.find(x => String(x[0]) === raw); if (o) on(o[0]); } },
    options.map(([v, t]) => h('option', { value: String(v), selected: v === value }, t)));
  return h('label', { class: 'field' }, h('span', null, label), s);
}
/** A labelled range slider. */
export function slider(label: string, value: number, min: number, max: number, step: number, on: (v: number) => void, fmt: (v: number) => string = v => String(v)): HTMLElement {
  const out = h('em', null, fmt(value));
  const inp = h('input', { type: 'range', min, max, step, value, oninput: (e: Event) => { const v = Number((e.target as HTMLInputElement).value); out.textContent = fmt(v); on(v); } });
  return h('label', { class: 'field' }, h('span', null, label), inp, out);
}
/** A labelled checkbox. */
export function toggle(label: string, value: boolean, on: (v: boolean) => void): HTMLElement {
  return h('label', { class: 'field check' }, h('input', { type: 'checkbox', checked: value, onchange: (e: Event) => on((e.target as HTMLInputElement).checked) }), h('span', null, label));
}
/** A button. */
export const btn = (text: string, on: () => void, cls = ''): HTMLButtonElement => h('button', { class: `btn ${cls}`, onclick: on }, text);
/** A visibly unfinished feature: rendered disabled with the reason, never a dead button. */
export const unfinished = (text: string, why: string): HTMLElement => h('div', { class: 'btn disabled', title: why }, text, h('small', null, `Not in this build: ${why}`));
/** Escapes text for HTML attributes. */
export const esc = (s: string): string => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
