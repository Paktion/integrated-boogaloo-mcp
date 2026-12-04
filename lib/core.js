/* IB core: data access, entity keys, routes, prose markup.
   Entity key = "<kind>:<id>", e.g. "item:oritech:controller", "task:integrated_boogaloo:big_bertha/blade",
   "guide:01-storage-and-power", "mod:oritech". Every link in the wiki goes through IB.href(key). */
(function () {
  'use strict';
  const W = window.WIKI || {};
  const IB = (window.IB = window.IB || {});
  IB.W = W;

  /** load the big data files (recipes, reverse links) after first paint; pages that need them wait */
  IB.loadRest = () => {
    if (IB._rest) return IB._rest;
    const files = ['/data/refs.js', '/data/recipes.js'].filter((f) => !(f.includes('refs') ? W.refs : W.recipes));
    IB._rest = Promise.all(files.map((src) => new Promise((ok, fail) => {
      const s = document.createElement('script');
      s.src = src + '?v=' + ((W.meta || {}).buildId || ''); s.async = true; s.onload = ok; s.onerror = () => fail(new Error('failed to load ' + src));
      document.head.appendChild(s);
    }))).then(() => { IB.restReady = true; });
    return IB._rest;
  };
  IB.restReady = !!(W.refs && W.recipes);

  IB.esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // ---------- keys ----------
  IB.split = (key) => {
    const i = key.indexOf(':');
    return [key.slice(0, i), key.slice(i + 1)];
  };
  const ROUTE = { item: 'item', mob: 'mob', task: 'task', entry: 'entry', guide: 'guide', mod: 'mod', biome: 'biome', structure: 'structure', quiz: 'quiz', recipe: 'item' };
  /** 'ns:a/b' -> 'ns/a/b' (URL path form; each segment encoded) and back */
  IB.pathId = (id) => String(id).replace(':', '/').split('/').map(encodeURIComponent).join('/');
  IB.idFromPath = (ns, rest) => decodeURIComponent(ns) + ':' + rest.split('/').map(decodeURIComponent).join('/');
  /** real URL paths (crawlable, shareable): /item/antarchy/basilisk_fang, /tasks/integrated_boogaloo/storage */
  IB.href = (key) => {
    const [kind, id] = IB.split(key);
    if (kind === 'guide') {
      const [slug, anchor] = id.split('#');
      return '/guide/' + encodeURIComponent(slug) + (anchor ? '/' + encodeURIComponent(anchor) : '');
    }
    if (kind === 'recipe') return '/search?q=' + encodeURIComponent(id);
    if (kind === 'mod') return '/mod/' + encodeURIComponent(id);
    if (kind === 'cat') return '/tasks/' + IB.pathId(id);
    return '/' + (ROUTE[kind] || kind) + '/' + IB.pathId(id);
  };
  IB.catHref = (cid) => IB.href('cat:' + cid);
  /** in-app navigation without a page reload */
  IB.navigate = (url) => { history.pushState(null, '', url); window.dispatchEvent(new Event('ib:route')); };

  IB.item = (id) => (W.items || {})[id];
  IB.mob = (id) => (W.mobs || {})[id];
  IB.task = (id) => (W.tasks || {})[id];
  IB.entry = (id) => (W.entries || {})[id];
  IB.guide = (slug) => (W.guides || []).find((g) => g.slug === slug);
  IB.refs = (key) => ((IB.W.refs || {})[key]) || {};
  IB.recipe = (i) => (IB.W.recipes || [])[i];
  /** where a recipe came from: "<jar or kubejs file>" (+ derived datapack path) */
  IB.recipeFile = (r) => {
    const f = (IB.W.recipeFiles || [])[r.f] || r.file || '';
    if (!f.endsWith(':')) return f;
    const [ns, p] = IB.split(r.id);
    return f + 'data/' + ns + '/recipe/' + p + '.json';
  };
  IB.modName = (ns) => ((W.mods || {})[ns] || {}).n || ns;
  IB.portrait = (mobId) => ((IB.mob(mobId) || {}).p ? '/icons/mobs/' + mobId.replace(':', '__') + '.webp?v=' + ((W.meta || {}).buildId || '') : null);

  IB.exists = (key) => {
    const [kind, id] = IB.split(key);
    switch (kind) {
      case 'item': return !!IB.item(id);
      case 'mob': return !!IB.mob(id);
      case 'task': return !!IB.task(id);
      case 'entry': return !!IB.entry(id);
      case 'guide': return !!IB.guide(id.split('#')[0]);
      case 'biome': return !!(W.biomes || {})[id];
      case 'structure': return !!(W.structures || {})[id];
      case 'mod': return !!(W.mods || {})[id];
      case 'quiz': return !!(W.quizzes || {})[id];
      default: return false;
    }
  };

  IB.name = (key) => {
    const [kind, id] = IB.split(key);
    switch (kind) {
      case 'item': return (IB.item(id) || {}).n || prettyId(id);
      case 'mob': return (IB.mob(id) || {}).n || prettyId(id);
      case 'task': return (IB.task(id) || {}).title || prettyId(id);
      case 'entry': return (IB.entry(id) || {}).title || prettyId(id);
      case 'guide': { const g = IB.guide(id.split('#')[0]); return g ? g.title : id; }
      case 'biome': return ((W.biomes || {})[id] || {}).name || prettyId(id);
      case 'structure': return ((W.structures || {})[id] || {}).n || prettyId(id);
      case 'mod': return IB.modName(id);
      case 'quiz': return ((W.quizzes || {})[id] || {}).title || prettyId(id);
      default: return id;
    }
  };
  function prettyId(id) {
    const p = String(id).split(':').pop().split('/').pop();
    return p.split(/[_\-]+/).filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join(' ');
  }
  IB.prettyId = prettyId;

  /** sprite cell for an item: {url, col, row, cols, size} or null. Icons are 32px cells in WebP sheets. */
  IB.sprite = (itemId) => {
    const it = itemId && itemId.startsWith('mob:') ? IB.mob(itemId.slice(4)) : IB.item(itemId);
    if (!it || it.i == null) return null;
    const S = W.sprites || { cell: 32, cols: 32, per: 1024 };
    const sheet = Math.floor(it.i / S.per), c = it.i % S.per;
    return { url: '/icons/sheet-' + sheet + '.webp?v=' + ((W.meta || {}).buildId || ''), col: c % S.cols, row: Math.floor(c / S.cols), cols: S.cols, cell: S.cell };
  };
  /** what to draw for any entity key: an item id, or 'mob:<id>' for a rendered creature */
  IB.iconItem = (key) => {
    const [kind, id] = IB.split(key);
    if (kind === 'item') return id;
    if (kind === 'mob') { const m = IB.mob(id) || {}; return m.i != null ? 'mob:' + id : m.egg || null; }
    if (kind === 'task') {
      const t = IB.task(id);
      if (!t) return null;
      if (t.icon) return t.icon;
      if (t.icon_entity) return IB.iconItem('mob:' + t.icon_entity);
      return null;
    }
    if (kind === 'entry') { const e = IB.entry(id); return e && (e.item || null); }
    if (kind === 'mod') { const ids = IB.modItems(id); return ids.find((x) => IB.item(x).i != null) || null; }
    return null;
  };

  // stable hue per mod namespace (chips, placeholders)
  const hueCache = {};
  IB.modHue = (ns) => {
    if (hueCache[ns] != null) return hueCache[ns];
    let h = 0;
    for (const c of String(ns)) h = (h * 31 + c.charCodeAt(0)) >>> 0;
    return (hueCache[ns] = h % 360);
  };

  let modIndex = null;
  IB.modItems = (ns) => {
    if (!modIndex) {
      modIndex = {};
      for (const [id, it] of Object.entries(W.items || {})) (modIndex[it.m] = modIndex[it.m] || []).push(id);
    }
    return modIndex[ns] || [];
  };

  IB.tagItems = (tag) => ((IB.W.tags || {})[tag]) || [];

  // ---------- prose markup: [[kind:id|text]] ----------
  IB.prose = (text) => {
    if (!text) return '';
    let out = '';
    let last = 0;
    const rx = /\[\[([a-z]+:[^|\]]+)\|([^\]]+)\]\]/g;
    let m;
    while ((m = rx.exec(text))) {
      out += IB.esc(text.slice(last, m.index));
      out += IB.ui.ref(m[1], m[2]);
      last = m.index + m[0].length;
    }
    return out + IB.esc(text.slice(last));
  };
  IB.plain = (text) => String(text || '').replace(/\[\[[^|\]]+\|([^\]]+)\]\]/g, '$1');

  // ---------- task graph helpers ----------
  IB.taskChain = (tid, acc = new Set()) => {
    const t = IB.task(tid);
    if (!t) return acc;
    for (const r of (t.requires || []).concat(t.requires_any || [])) {
      if (!acc.has(r)) { acc.add(r); IB.taskChain(r, acc); }
    }
    return acc;
  };
  IB.taskOrder = (ids) => {
    const out = [], seen = new Set();
    const visit = (i) => { if (seen.has(i) || !IB.task(i)) return; seen.add(i); (IB.task(i).requires || []).forEach(visit); out.push(i); };
    [...ids].sort((a, b) => (IB.task(a)?.sort || 0) - (IB.task(b)?.sort || 0)).forEach(visit);
    return out;
  };
  IB.catTasks = (cid) => Object.values(W.tasks || {}).filter((t) => t.cat === cid);

  // ---------- variant families (16 dye colors, wood types) collapse into one ----------
  const VARIANT_RX = /(^|[_/:])(white|orange|magenta|light_blue|yellow|lime|pink|gray|light_gray|cyan|purple|blue|brown|green|red|black|oak|spruce|birch|jungle|acacia|dark_oak|mangrove|cherry|bamboo|crimson|warped)(?=[_/]|$)/g;
  IB.family = (id) => String(id).replace(VARIANT_RX, '$1*');

  // ---------- "best way to get it" summary (used on task objectives & chips) ----------
  IB.howToGet = (itemId) => {
    const r = IB.refs('item:' + itemId);
    const parts = [];
    if (r.dropped_by && r.dropped_by.length) parts.push(['Dropped by', r.dropped_by.slice(0, 3).map((m) => 'mob:' + m)]);
    if (r.made_by && r.made_by.length) {
      const rec = IB.recipe(r.made_by[0]);
      parts.push(['Made in', [IB.machineKey(rec)]]);
    }
    if (r.reward_from_task && r.reward_from_task.length) parts.push(['Reward from', r.reward_from_task.slice(0, 2).map((t) => 'task:' + t)]);
    if (r.shop && r.shop.length) parts.push(['Sold on', ['shop']]);
    if (r.found_in && r.found_in.length) parts.push(['Found in', [r.found_in.length + ' loot tables']]);
    if (r.mined_from && r.mined_from.length) parts.push(['Mined from', r.mined_from.slice(0, 2).map((b) => 'item:' + b)]);
    return parts;
  };

  // machine/workstation item for a recipe type
  const MACHINE = {
    'minecraft:crafting_shaped': 'minecraft:crafting_table', 'minecraft:crafting_shapeless': 'minecraft:crafting_table',
    'minecraft:smelting': 'minecraft:furnace', 'minecraft:blasting': 'minecraft:blast_furnace', 'minecraft:smoking': 'minecraft:smoker',
    'minecraft:campfire_cooking': 'minecraft:campfire', 'minecraft:stonecutting': 'minecraft:stonecutter',
    'minecraft:smithing_transform': 'minecraft:smithing_table', 'witchery:ritual': 'witchery:golden_ritual_chalk',
  };
  IB.machineItem = (type) => {
    if (MACHINE[type]) return MACHINE[type];
    const [ns, p] = IB.split(type);
    for (const c of [p, p + '_block', p + '_table', p + '_station', p.split('_')[0], p.split('_')[0] + '_block', p.replace(/_crafting$|_recipe$/, '')]) {
      if (IB.item(ns + ':' + c)) return (MACHINE[type] = ns + ':' + c);
    }
    return (MACHINE[type] = null);
  };
  IB.machineKey = (rec) => {
    const m = rec && IB.machineItem(rec.type);
    return m ? 'item:' + m : 'type:' + (rec ? rec.type : '?');
  };
  IB.typeName = (type) => {
    const nice = {
      'minecraft:crafting_shaped': 'Crafting', 'minecraft:crafting_shapeless': 'Crafting (shapeless)', 'minecraft:smelting': 'Smelting',
      'minecraft:blasting': 'Blasting', 'minecraft:smoking': 'Smoking', 'minecraft:campfire_cooking': 'Campfire', 'minecraft:stonecutting': 'Stonecutter',
      'minecraft:smithing_transform': 'Smithing', 'witchery:ritual': 'Witchery Ritual',
    };
    if (nice[type]) return nice[type];
    const m = IB.machineItem(type);
    const [ns, p] = IB.split(type);
    return (m ? IB.name('item:' + m) : prettyId(p)) + ' · ' + IB.modName(ns);
  };
})();
