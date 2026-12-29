import './styles/combo.css';
import { html, nothing, render, t, icon } from './ui.js';
import { search, exact } from './shared/places.js';

// A field you can type in or just open and choose from. Only what is on the list can be chosen.
//   html`<x-combo name="city" .props=${{ options, value, label, placeholder, error, hint }} @pick=${(e) => e.detail}></x-combo>`
// An option: { id, text, note, group, count, find, area } (find and area: see search() in places.js).
let made = 0;
customElements.define('x-combo', class extends HTMLElement {
  #p = { options: [], value: '' }; #id = `combo${++made}`; #open = false; #typed = null; #at = -1;

  set props(p) { const other = p.value !== this.#p.value; this.#p = p; if (other) this.#typed = null; this.#draw(); }
  connectedCallback() { this.addEventListener('input', (e) => e.stopPropagation()); this.addEventListener('change', (e) => e.stopPropagation()); } // the form hears `pick` instead

  get #list() { return this.#typed == null ? this.#p.options : search(this.#p.options, this.#typed); }
  get #input() { return this.querySelector('input'); }

  /** Puts the cursor in the field and leaves the list closed, so that the message under the field can be read. */
  look() { this.#quiet = true; this.#input.focus({ preventScroll: true }); this.#quiet = false; }
  #quiet = false;
  #show() {
    if (this.#open) return;
    this.#open = true; this.#typed = null; this.#at = this.#p.options.findIndex((o) => o.id === this.#p.value); this.#draw();
    this.#input.select(); setTimeout(() => { if (this.#open && this.#typed == null) this.#input.select(); }); // a click on marked text takes the mark off after this
    if (matchMedia('(pointer: coarse) and (max-width: 760px)').matches) this.scrollIntoView({ block: 'start', behavior: 'smooth' }); // leaves room for the list above the keyboard
    this.#follow(true);
  }
  #hide() { this.#open = false; this.#typed = null; this.#at = -1; this.#draw(); }
  #pick(id) { this.#p = { ...this.#p, value: id }; this.#hide(); this.dispatchEvent(new CustomEvent('pick', { detail: id, bubbles: true })); }
  // Keeps the marked option in sight, below the heading that sticks to the top.
  #follow(center) {
    const el = this.querySelector('[role=option].at'), box = el?.parentElement, head = 36; if (!el) return;
    if (center) box.scrollTop = el.offsetTop - box.clientHeight / 2;
    else if (el.offsetTop < box.scrollTop + head) box.scrollTop = el.offsetTop - head;
    else if (el.offsetTop + el.offsetHeight > box.scrollTop + box.clientHeight) box.scrollTop = el.offsetTop + el.offsetHeight - box.clientHeight + 6;
  }

  // Leaving the field: a name typed in full counts, anything else goes back to what was chosen.
  #leave = () => {
    if (!this.#open) return;
    const typed = this.#typed;
    if (typed == null) this.#hide(); else if (!typed.trim()) this.#pick('');
    else { const list = this.#list, one = exact(this.#p.options, typed) ?? (list.length === 1 ? list[0] : null); if (one) this.#pick(one.id); else this.#hide(); }
    this.dispatchEvent(new CustomEvent('left', { bubbles: true }));
  };
  #key = (e) => {
    const list = this.#list, step = { ArrowDown: 1, ArrowUp: -1, PageDown: 8, PageUp: -8 }[e.key];
    if (step) { e.preventDefault(); if (!this.#open) { this.#show(); return; } if (list.length) { this.#at = this.#at < 0 ? (step > 0 ? 0 : list.length - 1) : Math.min(list.length - 1, Math.max(0, this.#at + step)); this.#draw(); this.#follow(); } } else if (e.key === 'Enter') {
      e.preventDefault(); // never sends the form from here
      if (!this.#open) this.#show(); else { const o = list[this.#at] ?? (this.#typed?.trim() ? list[0] : null); if (o) this.#pick(o.id); }
    } else if (e.key === 'Escape' && this.#open) { e.preventDefault(); e.stopPropagation(); this.#hide(); }
  };
  #type = (e) => { this.#open = true; this.#typed = e.target.value; this.#at = this.#typed.trim() ? 0 : -1; this.#draw(); const box = this.querySelector('[role=listbox]'); if (box) box.scrollTop = 0; };
  #hold = (e) => e.preventDefault(); // the keyboard stays while the list is touched

  #draw() {
    const p = this.#p, id = this.#id, open = this.#open, list = open ? this.#list : [], chosen = p.options.find((o) => o.id === p.value), grouped = this.#typed == null || !this.#typed.trim();
    let group = null;
    render(html`<div class="field combo ${p.error ? 'bad' : ''}" ?data-open=${open}>
      <label for=${id}>${p.label}</label>
      <div class="line">${icon('search')}
        <input id=${id} type="text" role="combobox" aria-expanded=${open} aria-controls="${id}-list" aria-autocomplete="list" aria-activedescendant=${open && list[this.#at] ? `${id}-${this.#at}` : nothing} aria-invalid=${!!p.error} aria-describedby="${id}-note"
          autocomplete="off" autocorrect="off" spellcheck="false" enterkeyhint="done" placeholder=${p.placeholder ?? ''} .value=${this.#typed ?? chosen?.text ?? ''}
          @focus=${() => { if (!this.#quiet) this.#show(); }} @click=${() => this.#show()} @input=${this.#type} @keydown=${this.#key} @blur=${this.#leave} />
        ${(open ? this.#typed : p.value) ? html`<button type="button" class="wipe" tabindex="-1" aria-label=${t('Clear')} @pointerdown=${this.#hold} @click=${() => { this.#pick(''); this.#input.focus(); this.#show(); }}>${icon('close')}</button>` : html`<span class="arrow" aria-hidden="true">${icon('down')}</span>`}
      </div>
      ${open ? html`<div class="drop-list" id="${id}-list" role="listbox" aria-label=${p.label} @pointerdown=${(e) => { if (e.pointerType === 'mouse') e.preventDefault(); }}>
        ${list.map((o, i) => { const head = grouped && o.group !== group ? (group = o.group) : null; return html`${head ? html`<p class="group" role="presentation">${head}</p>` : nothing}<div role="option" id="${id}-${i}" class=${i === this.#at ? 'at' : ''} aria-selected=${o.id === p.value} @mousedown=${this.#hold} @click=${() => this.#pick(o.id)}><span>${o.text}</span>${o.note && !(grouped && o.group) ? html`<small>${o.note}</small>` : nothing}${o.count != null ? html`<b class="num">${o.count}</b>` : nothing}${o.id === p.value ? icon('check') : nothing}</div>`; })}
        ${list.length ? nothing : html`<p class="none">${p.none ?? t('Nothing like this on the list. Try another spelling.')}</p>`}</div>` : nothing}
      <small id="${id}-note" class=${p.error ? 'err' : ''} role=${p.error ? 'alert' : nothing}>${p.error ?? p.hint ?? ''}</small></div>`, this);
  }
});
