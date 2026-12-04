/* IB.search — client-side search over WIKI.search rows [kind, id, name, sub, body, weight].
   Ranking: exact > name prefix > every word prefix > substring > id > typo-tolerant > body text,
   then boosted by popularity (how connected the entity is). Operators:
     @oritech      only that mod (namespace or mod-name prefix)
     type:task     only one kind (item, task, mob, entry, guide, biome, structure, mod, quiz)
     #c:ingots     items in a tag (prefix match on tag ids)
     slot:ring     items that go in a curio slot
*/
(function () {
  'use strict';
  const IB = window.IB;
  const esc = IB.esc;
  const KIND_BOOST = { guide: 1.15, task: 1.1, item: 1, mob: 1.05, entry: 1, biome: .95, structure: .95, mod: 1.1, quiz: .8 };
  const KIND_ORDER = ['item', 'task', 'mob', 'guide', 'entry', 'biome', 'structure', 'mod', 'quiz'];
  const KINDS = new Set(KIND_ORDER);
  let index = null;

  const norm = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9#:@]+/g, ' ').trim();

  function build() {
    if (index) return index;
    index = (IB.W.search || []).map((r) => {
      const nl = norm(r[2]).replace(/^the /, '');
      return { kind: r[0], id: r[1], name: r[2], sub: r[3], body: r[4] || '', w: r[5] || 1,
        nl, words: nl.split(' '), idl: String(r[1]).toLowerCase(), subl: norm(r[3]), bodyl: norm(r[4] || ''), mod: String(r[1]).split(':')[0] };
    });
    return index;
  }

  function parse(q) {
    const f = { tokens: [], mod: null, kind: null, tag: null, slot: null, raw: q };
    for (const t of String(q || '').trim().split(/\s+/).filter(Boolean)) {
      const tl = t.toLowerCase();
      if (tl.startsWith('@') && tl.length > 1) f.mod = tl.slice(1);
      else if (/^(type|is|kind):/.test(tl)) { const k = tl.split(':')[1].replace(/s$/, ''); if (KINDS.has(k)) f.kind = k; }
      else if (tl.startsWith('#') && tl.length > 1) f.tag = tl;
      else if (tl.startsWith('slot:')) f.slot = tl.slice(5);
      else f.tokens.push(...norm(t).split(' ').filter(Boolean));
    }
    f.q = f.tokens.join(' ');
    return f;
  }

  // optimal string alignment distance with cutoff
  function dist(a, b, max) {
    if (Math.abs(a.length - b.length) > max) return max + 1;
    const d = [];
    for (let i = 0; i <= a.length; i++) { d[i] = [i]; }
    for (let j = 1; j <= b.length; j++) d[0][j] = j;
    for (let i = 1; i <= a.length; i++) {
      let rowMin = Infinity;
      for (let j = 1; j <= b.length; j++) {
        const c = a[i - 1] === b[j - 1] ? 0 : 1;
        d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + c);
        if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
        rowMin = Math.min(rowMin, d[i][j]);
      }
      if (rowMin > max) return max + 1;
    }
    return d[a.length][b.length];
  }
  const tol = (t) => (t.length >= 8 ? 2 : t.length >= 4 ? 1 : 0);

  function modOk(doc, m) {
    if (!m) return true;
    const ns = doc.kind === 'mod' ? doc.id : doc.mod;
    return ns.startsWith(m) || IB.modName(ns).toLowerCase().replace(/\s+/g, '').startsWith(m);
  }
  function tagOk(doc, tag) {
    if (!tag) return true;
    if (doc.kind !== 'item') return false;
    const tags = (IB.W.itemTags || {})[doc.id] || [];
    return tags.some((t) => t.startsWith(tag));
  }
  function slotOk(doc, slot) {
    if (!slot) return true;
    if (doc.kind !== 'item') return false;
    const it = IB.item(doc.id);
    return !!(it && it.cu && it.cu.some((s) => s.startsWith(slot)));
  }

  function scoreDoc(d, f, allowFuzzy) {
    const q = f.q;
    if (!q) return 100; // filter-only query
    let s = 0;
    if (d.nl === q) s = 1000;
    else if (d.nl.startsWith(q)) s = 820 - Math.min(80, d.nl.length - q.length);
    else {
      let all = true, inOrder = true, lastIdx = -1;
      for (const t of f.tokens) {
        const idx = d.words.findIndex((w) => w.startsWith(t));
        if (idx < 0) { all = false; break; }
        if (idx < lastIdx) inOrder = false;
        lastIdx = idx;
      }
      if (all) s = 640 + (inOrder ? 40 : 0) - Math.min(60, d.words.length * 4);
      else if (d.nl.includes(q)) s = 420;
      else if (d.idl.includes(q.replace(/ /g, '_'))) s = 330;
      else if (allowFuzzy) {
        let ok = true, cost = 0;
        for (const t of f.tokens) {
          const m = tol(t);
          if (!m) { if (!d.words.some((w) => w.startsWith(t))) { ok = false; break; } continue; }
          let best = m + 1;
          for (const w of d.words) {
            best = Math.min(best, dist(t, w, m), dist(t, w.slice(0, t.length), m));
            if (!best) break;
          }
          if (best > m) { ok = false; break; }
          cost += best;
        }
        if (ok) s = 260 - cost * 30;
      }
      if (!s) {
        const hay = d.subl + ' ' + d.bodyl;
        if (f.tokens.every((t) => hay.includes(t))) s = 120;
      }
    }
    if (!s) return 0;
    return s * (KIND_BOOST[d.kind] || 1) + d.w * 28;
  }

  IB.search = (q, opts = {}) => {
    const f = parse(q);
    const docs = build();
    const limit = opts.limit || 60;
    const filt = (d) => (!f.kind || d.kind === f.kind) && (!opts.kind || d.kind === opts.kind) && modOk(d, f.mod) && tagOk(d, f.tag) && slotOk(d, f.slot);
    let hits = [];
    for (const d of docs) {
      if (!filt(d)) continue;
      const s = scoreDoc(d, f, false);
      if (s) hits.push([s, d]);
    }
    let fuzzy = false;
    if (hits.length < 8 && f.q.length >= 4) {
      fuzzy = true;
      const have = new Set(hits.map((h) => h[1]));
      for (const d of docs) {
        if (have.has(d) || !filt(d)) continue;
        const s = scoreDoc(d, f, true);
        if (s) hits.push([s, d]);
      }
    }
    hits.sort((a, b) => b[0] - a[0]);
    const counts = {};
    for (const [, d] of hits) counts[d.kind] = (counts[d.kind] || 0) + 1;
    return { query: f, total: hits.length, counts, fuzzy, hits: hits.slice(0, opts.all ? hits.length : limit).map(([s, d]) => ({ score: s, ...d })) };
  };

  IB.searchKey = (h) => (h.kind === 'guide' ? 'guide:' + h.id : h.kind + ':' + h.id);
  IB.searchHref = (h) => IB.href(IB.searchKey(h));

  IB.highlight = (name, tokens) => {
    if (!tokens || !tokens.length) return esc(name);
    const words = name.split(/(\s+)/);
    return words.map((w) => {
      const wl = w.toLowerCase();
      const t = tokens.find((t) => wl.startsWith(t));
      return t ? `<mark>${esc(w.slice(0, t.length))}</mark>${esc(w.slice(t.length))}` : esc(w);
    }).join('');
  };

  IB.hitRow = (h, tokens, sel) => {
    const key = IB.searchKey(h);
    const sub = h.kind === 'item' ? IB.modName(h.sub) : h.kind === 'mob' || h.kind === 'biome' ? IB.modName(h.sub) : h.sub;
    const it = h.kind === 'item' ? IB.item(h.id) : null;
    const extra = it && it.h ? ' · hidden in JEI' : '';
    const snippet = h.kind === 'task' || h.kind === 'entry' || h.kind === 'guide' ? (h.body || '').slice(0, 110) : '';
    return `<a class="ib-hit${sel ? ' is-sel' : ''}" href="${IB.searchHref(h)}" data-key="${esc(key)}">${IB.ui.icon(key, 32)}
      <span><span class="ib-hit__t">${IB.highlight(h.name, tokens)}</span><span class="ib-hit__s">${esc(sub || '')}${esc(extra)}${snippet ? ' — ' + esc(snippet) : ''}</span></span>
      <span class="ib-hit__k">${IB.ui.kindBadge(h.kind)}</span></a>`;
  };

  // ---------- dropdown widget ----------
  IB.attachSearch = (root) => {
    const input = root.querySelector('input');
    const drop = root.querySelector('.ib-search__drop');
    let sel = -1, rows = [], timer = null;

    function render() {
      const q = input.value.trim();
      if (!q) { drop.classList.remove('is-open'); drop.innerHTML = ''; return; }
      const res = IB.search(q, { limit: 400 });
      const groups = {};
      for (const h of res.hits) (groups[h.kind] = groups[h.kind] || []).push(h);
      const order = Object.keys(groups).sort((a, b) => groups[b][0].score - groups[a][0].score);
      rows = [];
      let html = '';
      for (const k of order) {
        const g = groups[k].slice(0, k === order[0] ? 7 : 4);
        html += `<div class="ib-search__group" style="--kind:var(--kind-${k})">${esc(IB.ui.KIND_LABEL[k] || k)}<span>${res.counts[k]}</span></div>`;
        for (const h of g) { html += IB.hitRow(h, res.query.tokens, rows.length === sel); rows.push(h); }
      }
      if (!rows.length) html = `<div class="ib-search__group">No matches${res.query.q ? ` for “${esc(res.query.q)}”` : ''}</div>`;
      html += `<div class="ib-search__foot"><span><kbd>↑</kbd><kbd>↓</kbd> pick</span><span><kbd>↵</kbd> open</span><span><kbd>⇧</kbd>+<kbd>↵</kbd> all ${res.total} results</span><span><code>@mod</code> <code>type:task</code> <code>#tag</code> <code>slot:ring</code></span>${res.fuzzy ? '<span>· includes typo matches</span>' : ''}</div>`;
      drop.innerHTML = html;
      drop.classList.add('is-open');
    }
    function go(h) {
      if (IB.track) IB.track('search', h ? '/' + IB.searchKey(h).replace(':', '/') : '/search', input.value.trim());
      drop.classList.remove('is-open');
      input.blur();
      location.hash = h ? IB.searchHref(h) : '#/search?q=' + encodeURIComponent(input.value.trim());
    }
    input.addEventListener('input', () => { sel = -1; clearTimeout(timer); timer = setTimeout(render, 50); });
    input.addEventListener('focus', () => { if (input.value.trim()) render(); });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') { e.preventDefault(); sel = Math.min(rows.length - 1, sel + 1); render(); scrollSel(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); sel = Math.max(-1, sel - 1); render(); scrollSel(); }
      else if (e.key === 'Enter') { e.preventDefault(); if (e.shiftKey || !rows.length) go(null); else go(rows[Math.max(0, sel)]); }
      else if (e.key === 'Escape') { drop.classList.remove('is-open'); input.blur(); }
    });
    function scrollSel() { const el = drop.querySelector('.is-sel'); if (el) el.scrollIntoView({ block: 'nearest' }); }
    document.addEventListener('mousedown', (e) => { if (!root.contains(e.target)) drop.classList.remove('is-open'); });
    drop.addEventListener('click', () => { drop.classList.remove('is-open'); });
  };
})();
