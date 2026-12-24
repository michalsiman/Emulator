// The guide for somebody who is here for the first time: a card with a few words for each part of the page, and a light on
// that part. The page works under it, so what it says can be tried at once.

// [the word for its heading, its text, what is lit (nothing: the whole page is dimmed)]
export const STEPS = [
  ['welcome', 'g0', []],
  ['gradio', 'g1', ['#radio']],
  ['gbuttons', 'g2', ['#buttons']],
  ['look', 'g3', ['#look']],
  ['apps', 'g4', ['#apps']],
  ['air', 'g5', ['#air']],
  ['video', 'g6', ['#captions', '#video']],
  ['memory', 'g7', ['#memory']],
];

export class Guide {
  // root: the card; ring: the light; t: a word in the page's language; end: called when it is closed
  constructor(root, ring, t, end) {
    Object.assign(this, { root, ring, t, end, at: -1 });
    this.part = n => root.querySelector(`[data-g=${n}]`);
    this.part('next').onclick = () => (this.at === STEPS.length - 1 ? this.close() : this.go(this.at + 1));
    this.part('prev').onclick = () => this.go(this.at - 1);
    this.part('skip').onclick = () => this.close();
  }

  get open() { return this.at >= 0; }

  go(n) {
    this.at = n;
    this.root.hidden = this.ring.hidden = false;
    this.root.classList.toggle('first', n === 0);
    this.lit = STEPS[n][2].map(s => document.querySelector(s));
    if (this.lit[0]?.tagName === 'DETAILS') this.lit[0].open = true;
    document.body.classList.add('guided');       // room under the last parts, where the card would cover them
    this.words();
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.lit[0]?.scrollIntoView({ block: this.lit[0].id === 'radio' ? 'nearest' : 'start', behavior: calm ? 'auto' : 'smooth' });
    this.part('next').focus({ preventScroll: true });
    const follow = () => { if (this.open) { this.place(); requestAnimationFrame(follow); } };
    if (!this.following) { this.following = true; requestAnimationFrame(follow); }
  }

  words() {
    if (!this.open) return;
    const last = this.at === STEPS.length - 1, [head, text] = STEPS[this.at];
    this.part('head').textContent = this.t(head);
    this.part('text').textContent = this.t(text) + (text === 'g4' ? ' ' + this.t('g4url') : '');
    this.part('count').textContent = `${this.at + 1} / ${STEPS.length}`;
    this.part('next').textContent = this.t(last ? 'gdone' : 'gnext');
    this.part('prev').textContent = this.t('gprev');
    this.part('prev').hidden = this.at === 0;
    this.part('skip').textContent = this.t('gskip');
    this.part('skip').hidden = last;
  }

  place() {                                     // the light over what is lit, also while the page scrolls
    const r = this.lit.map(e => e.getBoundingClientRect()), s = this.ring.style, gap = 6;
    if (!r.length) { s.left = s.top = '-20px'; s.width = s.height = '0'; return; }
    const left = Math.min(...r.map(x => x.left)), top = Math.max(4, Math.min(...r.map(x => x.top)));
    s.left = `${left - gap}px`;
    s.top = `${top - gap}px`;
    s.width = `${Math.max(...r.map(x => x.right)) - left + 2 * gap}px`;
    s.height = `${Math.max(0, Math.max(...r.map(x => x.bottom)) - top) + 2 * gap}px`;
  }

  close() {
    this.at = -1;
    this.following = false;
    this.root.hidden = this.ring.hidden = true;
    document.body.classList.remove('guided');
    this.end();
  }
}
