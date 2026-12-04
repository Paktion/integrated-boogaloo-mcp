#!/usr/bin/env node
/* Integrated Boogaloo Wiki — MCP server (unofficial fan project, made and maintained by Paktion).
   Gives AI agents the same pack data the wiki shows: search, items + recipes + sources, mobs,
   AntOS tasks with their prerequisite paths, archive entries and guides.

   No dependencies (Node 18+). Data is downloaded from the live wiki as JSON (never executed) and
   cached on disk, so it stays current every time the wiki is updated.

     npx -y github:Paktion/integrated-boogaloo-mcp          stdio (Claude Desktop / Claude Code / Cursor …)
     npx -y github:Paktion/integrated-boogaloo-mcp --http 8787   HTTP: POST JSON-RPC to /mcp

   Options / env:  --wiki <url>   IB_WIKI_URL      wiki to read data from (default below)
                   --data <dir>   IB_DATA_DIR      read data/*.js from a local folder instead (offline/dev)  */
'use strict';
const path = require('path');
const http = require('http');
const fs = require('fs');
const os = require('os');

const arg = (name) => { const i = process.argv.indexOf(name); return i >= 0 ? process.argv[i + 1] : undefined; };
const WIKI_URL = (arg('--wiki') || process.env.IB_WIKI_URL || 'https://integrated-boogaloo-wiki.pages.dev').replace(/\/+$/, '');
const LOCAL_DIR = arg('--data') || process.env.IB_DATA_DIR || (fs.existsSync(path.join(__dirname, '..', 'site', 'data', 'core.js')) ? path.join(__dirname, '..', 'site', 'data') : null);
const CACHE_DIR = path.join(os.homedir(), '.cache', 'integrated-boogaloo-mcp');
const FILES = ['core', 'search', 'refs', 'recipes'];
const MAX_AGE = 6 * 3600e3;
const log = (...a) => console.error('[ib-wiki-mcp]', ...a);

/** data files look like  window.WIKI=Object.assign(window.WIKI||{},{...});  -> parse the object as JSON */
function parseDataFile(text) {
  const a = text.indexOf('||{},'), b = text.lastIndexOf(');');
  if (a < 0 || b < a) throw new Error('unexpected data file format');
  return JSON.parse(text.slice(a + 5, b));
}

async function loadData() {
  const W = {};
  for (const f of FILES) {
    let obj;
    if (LOCAL_DIR) {
      obj = parseDataFile(fs.readFileSync(path.join(LOCAL_DIR, f + '.js'), 'utf8'));
    } else {
      const cache = path.join(CACHE_DIR, f + '.json');
      const fresh = fs.existsSync(cache) && Date.now() - fs.statSync(cache).mtimeMs < MAX_AGE;
      if (fresh) obj = JSON.parse(fs.readFileSync(cache, 'utf8'));
      else {
        try {
          const res = await fetch(`${WIKI_URL}/data/${f}.js?v=${Date.now()}`, { headers: { 'user-agent': 'integrated-boogaloo-mcp' } });
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          obj = parseDataFile(await res.text());
          fs.mkdirSync(CACHE_DIR, { recursive: true });
          fs.writeFileSync(cache, JSON.stringify(obj));
        } catch (e) {
          if (!fs.existsSync(cache)) throw new Error(`could not download ${f} data from ${WIKI_URL}: ${e.message}`);
          log(`using cached ${f} data (${e.message})`);
          obj = JSON.parse(fs.readFileSync(cache, 'utf8'));
        }
      }
    }
    Object.assign(W, obj);
  }
  return W;
}

let IB, W;
async function init() {
  global.window = global;
  global.document = { createElement: () => ({}), head: { appendChild() {} }, addEventListener() {} };
  global.window.WIKI = await loadData();
  const lib = fs.existsSync(path.join(__dirname, 'lib', 'core.js')) ? path.join(__dirname, 'lib') : path.join(__dirname, '..', 'site', 'js');
  require(path.join(lib, 'core.js'));
  require(path.join(lib, 'search.js'));
  IB = global.IB;
  W = IB.W;
  IB.restReady = true;
  log(`ready: ${W.meta.pack} v${W.meta.version}, ${Object.keys(W.items).length} items, data from ${LOCAL_DIR || WIKI_URL}`);
}
const PROTOCOL = '2025-06-18';
const SERVER = { name: 'integrated-boogaloo-wiki', version: '1.2.0' };
const plain = (s) => IB.plain(s || '').trim();
const wikiLink = (key) => `\nWiki page: ${WIKI_URL}${IB.href(key)}`;
const src = { dump: 'in-game dump', kubejs: 'pack KubeJS script', 'kubejs-data': 'pack datapack', jar: 'mod default' };

// ---------------- helpers ----------------
function resolve(kind, q) {
  if (!q) return null;
  q = String(q).trim();
  const exists = (id) => IB.exists(kind + ':' + id);
  if (exists(q)) return q;
  if (!q.includes(':') && exists('minecraft:' + q)) return 'minecraft:' + q;
  const hit = IB.search(q, { kind, limit: 1 }).hits[0];
  return hit ? hit.id : null;
}
const name = (key) => IB.name(key);
const list = (arr, max = 15) => arr.slice(0, max).join(', ') + (arr.length > max ? `, … (+${arr.length - max} more)` : '');
const optName = (o) => (o.startsWith('#') ? `any ${o}` : name('item:' + o));
const slotText = (s) => (!s || !s.length ? null : s.length === 1 ? optName(s[0]) : s.slice(0, 4).map(optName).join(' or ') + (s.length > 4 ? ' or …' : ''));

function recipeText(i) {
  const r = IB.recipe(i);
  if (!r) return '';
  const head = `${IB.typeName(r.type)} [${src[r.src] || r.src}]`;
  const outs = r.outputs.map((o) => `${o.c > 1 ? o.c + '× ' : ''}${name('item:' + o.id)}${o.chance ? ` (${Math.round(o.chance * 100)}%)` : ''}`).join(', ');
  let body;
  if (r.grid) {
    const letters = {};
    let next = 65;
    const rows = [0, 1, 2].map((y) => [0, 1, 2].map((x) => {
      const t = slotText(r.grid[y * 3 + x]);
      if (!t) return '_';
      if (!letters[t]) letters[t] = String.fromCharCode(next++);
      return letters[t];
    }).join(' '));
    body = `grid ${rows.join(' / ')} where ${Object.entries(letters).map(([t, l]) => `${l} = ${t}`).join('; ')}`;
  } else {
    body = (r.inputs || []).map(slotText).filter(Boolean).join(' + ') || '(no item inputs)';
  }
  const fl = (r.fluids_in || []).map((f) => `${f.amt || ''}mB ${IB.prettyId(f.id)}`).join(' + ');
  const meta = Object.entries(r.meta || {}).map(([k, v]) => `${k} ${v}`).join(', ');
  const rit = r.ritual ? ` Ritual: altar power ${r.ritual.power || '?'}${r.ritual.night ? ', at night' : ''}${(r.ritual.summons || []).length ? ', summons ' + r.ritual.summons.map((m) => name('mob:' + m)).join(', ') : ''}.` : '';
  return `- ${head}: ${body}${fl ? ' + ' + fl : ''} → ${outs || '(effect)'}${meta ? ` (${meta})` : ''}.${rit}`;
}

function sortRecipes(idxs) {
  const rank = { dump: 0, kubejs: 1, 'kubejs-data': 2, jar: 3 };
  const fam = {};
  for (const i of idxs) { const r = IB.recipe(i); const k = r.type + '|' + IB.family(r.id); (fam[k] = fam[k] || []).push(i); }
  return Object.values(fam).map((g) => g[0]).sort((a, b) => rank[IB.recipe(a).src] - rank[IB.recipe(b).src]);
}

function rewardText(rs) {
  return (rs || []).map((r) => {
    switch (r.type) {
      case 'antcoins': return `${r.amount} AntCoins`;
      case 'xp': return `${r.amount} XP levels`;
      case 'item': return `${r.count > 1 ? r.count + '× ' : ''}${name('item:' + r.id)}`;
      case 'archive': return `archive entry "${name('entry:' + r.id)}"`;
      case 'pool': {
        const p = (W.pools || {})[r.pool];
        return p ? `${r.mode === 'choice' ? 'choose one from' : 'one random from'} ${p.title}: ${list(p.entries.map((e) => `${e.count > 1 ? e.count + '× ' : ''}${name('item:' + e.id)}${r.mode === 'choice' ? '' : ` (${e.pct}%)`}`), 12)}`
          : `reward pool ${r.pool}`;
      }
      case 'choice': return 'choose one of: ' + r.options.map((o) => `[${o.title}: ${rewardText(o.rewards)}]`).join(' ');
      default: return '';
    }
  }).filter(Boolean).join('; ');
}

const lootLabel = (lid) => { const [ns, p] = IB.split(lid); return `${p} (${IB.modName(ns)})`; };

// ---------------- tools ----------------
const TOOLS = [
  {
    name: 'search_wiki',
    description: 'Search everything in the Integrated Boogaloo modpack wiki: items, mobs, AntOS tasks, archive entries, guides, biomes, structures, mods. Typo tolerant. Filters inside the query: @modname, type:task, #tag, slot:ring. Use this first when you are unsure of an exact name or id.',
    inputSchema: { type: 'object', properties: {
      query: { type: 'string', description: 'What to look for, e.g. "kraken tooth", "@oritech generator", "type:task bertha"' },
      type: { type: 'string', enum: ['item', 'mob', 'task', 'entry', 'guide', 'biome', 'structure', 'mod', 'quiz'], description: 'Only this kind of result' },
      limit: { type: 'integer', minimum: 1, maximum: 50, default: 10 },
    }, required: ['query'] },
    run({ query, type, limit = 10 }) {
      const res = IB.search(query, { kind: type, limit });
      if (!res.hits.length) return `No results for "${query}".`;
      return `${res.total} results for "${query}"${res.fuzzy ? ' (includes typo matches)' : ''}:\n` +
        res.hits.map((h) => `- [${h.kind}] ${h.name} — id: ${h.kind === 'guide' ? h.id : h.id}${h.sub ? ` — ${h.kind === 'item' || h.kind === 'mob' ? IB.modName(h.sub) : h.sub}` : ''}`).join('\n');
    },
  },
  {
    name: 'get_item',
    description: 'Everything about one item in the pack: how to get it (the pack\'s own recipes, mob drops, loot, Antazon shop, task rewards), what it is used for, AntOS tasks that need it, curio slot and pack notes. Accepts an id like "antarchy:basilisk_fang" or a name.',
    inputSchema: { type: 'object', properties: { item: { type: 'string', description: 'Item id or name' } }, required: ['item'] },
    run({ item }) {
      const id = resolve('item', item);
      if (!id) return `No item matching "${item}". Try search_wiki.`;
      const it = IB.item(id), r = IB.refs('item:' + id);
      const out = [`# ${it.n}`, `id: ${id} · mod: ${IB.modName(it.m)}${it.cu ? ` · curio slot: ${it.cu.join(', ')}` : ''}${it.h ? ' · hidden in JEI by the pack' : ''}`];
      if (it.info) out.push(`Pack note: ${it.info.map(plain).join(' ')}`);
      if (it.tip) out.push(`Tooltip: ${it.tip.join(' ')}`);
      out.push('\n## How to get it');
      if (r.made_by) out.push(...sortRecipes(r.made_by).slice(0, 4).map(recipeText));
      if (r.dropped_by) out.push(`- Dropped by: ${r.dropped_by.map((m) => { const b = (IB.refs('mob:' + m).spawns_in || []).slice(0, 3).map((x) => name('biome:' + x)); return name('mob:' + m) + (b.length ? ` (spawns in ${b.join(', ')})` : ''); }).join('; ')}`);
      if (r.mined_from) out.push(`- Mined from: ${list(r.mined_from.map((b) => name('item:' + b)))}`);
      if (r.reward_from_task) out.push(`- AntOS task reward: ${list(r.reward_from_task.map((t) => name('task:' + t)))}`);
      if (r.shop) out.push(`- Antazon shop: ${r.shop.map((i) => { const p = W.shop[i]; return `${p.name} for ${(p.price || []).map((x) => `${x.amount} ${x.type === 'antcoins' ? 'AntCoins' : IB.prettyId(x.item || '')}`).join(' + ')}${p.unlock.length ? ` (unlocked by ${p.unlock.map((t) => name('task:' + t)).join(', ')})` : ''}`; }).join('; ')}`);
      if (r.found_in) out.push(`- Found in loot: ${list(r.found_in.map(lootLabel), 8)}`);
      if (out[out.length - 1] === '\n## How to get it') out.push('- No recipe, drop or loot source in the pack files.');
      const tasks = [...new Set([...(r.needed_by_task || []), ...(r.featured_in_task || [])])];
      if (tasks.length) out.push(`\n## AntOS tasks\n${tasks.map((t) => `- ${name('task:' + t)} (id ${t})`).join('\n')}`);
      if (r.used_in) {
        const outs = [...new Set(r.used_in.flatMap((i) => IB.recipe(i).outputs.map((o) => name('item:' + o.id))))];
        out.push(`\n## Used in ${r.used_in.length} recipes\nMakes: ${list(outs, 20)}\n(use get_recipes with mode "use" for details)`);
      }
      if (r.archive) out.push(`\n## Archive\n${r.archive.map((e) => `- ${name('entry:' + e)} (id ${e})`).join('\n')}`);
      out.push(wikiLink('item:' + id));
      return out.join('\n');
    },
  },
  {
    name: 'get_recipes',
    description: 'Recipes for an item in this modpack, with the pack\'s KubeJS changes applied. mode "make" = recipes that produce it, "use" = recipes that consume it. Each recipe says its source (pack script vs mod default).',
    inputSchema: { type: 'object', properties: {
      item: { type: 'string' }, mode: { type: 'string', enum: ['make', 'use'], default: 'make' }, limit: { type: 'integer', minimum: 1, maximum: 40, default: 10 },
    }, required: ['item'] },
    run({ item, mode = 'make', limit = 10 }) {
      const id = resolve('item', item);
      if (!id) return `No item matching "${item}".`;
      const idxs = IB.refs('item:' + id)[mode === 'use' ? 'used_in' : 'made_by'] || [];
      if (!idxs.length) return `No recipes ${mode === 'use' ? 'use' : 'make'} ${name('item:' + id)}.`;
      const sorted = sortRecipes(idxs);
      return `${sorted.length} recipe(s) that ${mode === 'use' ? 'use' : 'make'} ${name('item:' + id)} (${id}):\n` + sorted.slice(0, limit).map(recipeText).join('\n');
    },
  },
  {
    name: 'get_mob',
    description: 'A creature in the pack: where it spawns (biomes), what it drops, rituals that summon it, AntOS tasks about it, and archive entries.',
    inputSchema: { type: 'object', properties: { mob: { type: 'string', description: 'Mob id or name, e.g. "kraken"' } }, required: ['mob'] },
    run({ mob }) {
      const id = resolve('mob', mob);
      if (!id) return `No mob matching "${mob}".`;
      const m = IB.mob(id), r = IB.refs('mob:' + id);
      const out = [`# ${m.n}`, `id: ${id} · mod: ${IB.modName(m.m)}`];
      out.push(`Spawns in: ${(r.spawns_in || []).length ? list(r.spawns_in.map((b) => `${name('biome:' + b)} (${b})`)) : 'no natural spawn rule in biome files (structure, ritual, swarm or event spawn)'}`);
      if (r.drops) out.push(`Drops: ${list(r.drops.map((i) => name('item:' + i)), 25)}`);
      if (r.summoned_by) out.push(`Summoned by:\n${r.summoned_by.map(recipeText).join('\n')}`);
      const tasks = [...new Set([...(r.task_kill || []), ...(r.featured_in_task || [])])];
      if (tasks.length) out.push(`AntOS tasks: ${tasks.map((t) => `${name('task:' + t)} (${t})`).join('; ')}`);
      if (r.archive) out.push(`Archive: ${r.archive.map((e) => `${name('entry:' + e)} (${e})`).join('; ')}`);
      out.push(wikiLink('mob:' + id));
      return out.join('\n');
    },
  },
  {
    name: 'get_task',
    description: 'An AntOS task (the pack\'s achievement/quest system): description, objectives with where to get each item, rewards (reward pools expanded), prerequisites, what it unlocks, and the full ordered path of tasks that lead up to it.',
    inputSchema: { type: 'object', properties: { task: { type: 'string', description: 'Task id or title, e.g. "Big Bertha: Blade"' } }, required: ['task'] },
    run({ task }) {
      const id = resolve('task', task);
      if (!id) return `No task matching "${task}".`;
      const t = IB.task(id), cat = (W.cats || {})[t.cat] || {};
      const out = [`# ${t.title}`, `id: ${id} · category: ${cat.title || t.cat}${t.spoiler ? ' · secret task' : ''}`, plain(t.desc)];
      out.push('\n## Objectives');
      for (const o of t.objectives) {
        let line = `- ${plain(o.text) || o.type}`;
        if (o.type === 'item' && o.target) {
          const how = IB.howToGet(o.target).map(([l, ks]) => `${l} ${ks.map((k) => (k.includes(':') ? (k.startsWith('type:') ? IB.typeName(k.slice(5)) : name(k)) : k === 'shop' ? 'Antazon' : k)).join(', ')}`).join('; ');
          line += ` [${name('item:' + o.target)}${o.count > 1 ? ' ×' + o.count : ''}]${how ? ` — ${how}` : ''}`;
        }
        out.push(line);
      }
      out.push(`\n## Rewards\n${rewardText(t.rewards) || 'none'}`);
      const req = [...(t.requires || []), ...(t.requires_any || [])];
      out.push(`\n## Requires\n${req.length ? req.map((x) => `- ${name('task:' + x)} (${x})`).join('\n') : 'Nothing; available from the start.'}`);
      const unl = IB.refs('task:' + id).unlocks || [];
      if (unl.length) out.push(`\n## Unlocks\n${unl.map((x) => `- ${name('task:' + x)}`).join('\n')}`);
      const chain = IB.taskOrder(IB.taskChain(id));
      if (chain.length) out.push(`\n## Path from start (${chain.length} tasks, in order)\n${chain.map((x, i) => `${i + 1}. ${name('task:' + x)}`).join('\n')}`);
      out.push(wikiLink('task:' + id));
      return out.join('\n');
    },
  },
  {
    name: 'list_tasks',
    description: 'List AntOS task categories, or the tasks in one category in their in-game order.',
    inputSchema: { type: 'object', properties: { category: { type: 'string', description: 'Category id or title (omit to list categories)' } } },
    run({ category }) {
      const cats = Object.values(W.cats || {}).sort((a, b) => a.sort - b.sort);
      if (!category) return cats.map((c) => `- ${c.title} (id ${c.id}) — ${IB.catTasks(c.id).length} tasks${c.group ? ` · group ${(W.groups[c.group] || {}).title || c.group}` : ''}`).join('\n');
      const c = cats.find((x) => x.id === category || x.title.toLowerCase() === String(category).toLowerCase()) || cats.find((x) => x.title.toLowerCase().includes(String(category).toLowerCase()));
      if (!c) return `No category "${category}". Call list_tasks without arguments to see them.`;
      return `# ${c.title}\n` + IB.catTasks(c.id).sort((a, b) => a.sort - b.sort).map((t) => `- ${t.title} (id ${t.id})${(t.requires || []).length ? ` — after ${t.requires.map((r) => name('task:' + r)).join(', ')}` : ''}`).join('\n');
    },
  },
  {
    name: 'get_guide',
    description: 'Hand-verified player guides for the pack (storage & power, the Big Bertha campaign, curios, bosses & mechanics, patch notes). Omit "guide" to list them; pass "section" to get one heading only.',
    inputSchema: { type: 'object', properties: { guide: { type: 'string' }, section: { type: 'string' } } },
    run({ guide, section }) {
      const gs = W.guides || [];
      if (!guide) return gs.map((g) => `- ${g.title} (id ${g.slug}): ${g.sections.map((s) => s.title).join(' · ')}`).join('\n');
      const g = gs.find((x) => x.slug === guide) || gs.find((x) => x.title.toLowerCase().includes(String(guide).toLowerCase())) || gs.find((x) => x.slug.includes(String(guide).toLowerCase()));
      if (!g) return `No guide "${guide}".`;
      let md = plain(g.md);
      if (section) {
        const rx = new RegExp(`^#{2,3}\\s+[^\\n]*${section.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[^\\n]*$`, 'im');
        const m = rx.exec(md);
        if (m) { const rest = md.slice(m.index + m[0].length); const end = rest.search(/^#{2}\s/m); md = m[0] + (end >= 0 ? rest.slice(0, end) : rest); }
      }
      return md;
    },
  },
  {
    name: 'get_archive_entry',
    description: 'An entry from the in-game AntOS Archive (lore, creature and structure records, how-tos written by the pack).',
    inputSchema: { type: 'object', properties: { entry: { type: 'string' } }, required: ['entry'] },
    run({ entry }) {
      const id = resolve('entry', entry);
      if (!id) return `No archive entry matching "${entry}".`;
      const e = IB.entry(id);
      const body = [...e.paras, ...e.blocks.filter((b) => b.text).map((b) => b.text)].map(plain).join('\n\n');
      const items = [e.item, ...(e.lookup || [])].filter((x) => x && IB.item(x)).map((x) => name('item:' + x));
      return `# ${e.title}\n${e.subtitle ? e.subtitle + '\n' : ''}${e.structure ? `Structure: ${e.structure}${e.dimension ? ' in ' + e.dimension : ''}\n` : ''}\n${body}${items.length ? `\n\nRelated items: ${list(items)}` : ''}`;
    },
  },
  {
    name: 'get_biome',
    description: 'A biome: which mobs spawn there and which AntOS tasks send you there. Includes the /locate command.',
    inputSchema: { type: 'object', properties: { biome: { type: 'string' } }, required: ['biome'] },
    run({ biome }) {
      const id = resolve('biome', biome);
      if (!id) return `No biome matching "${biome}".`;
      const r = IB.refs('biome:' + id);
      return `# ${name('biome:' + id)}\nid: ${id} · find it with /locate biome ${id}\nMobs: ${(r.spawns || []).length ? list(r.spawns.map((m) => name('mob:' + m)), 30) : 'none listed'}\n` +
        ((r.task_visit || []).length ? `Tasks: ${r.task_visit.map((t) => name('task:' + t)).join(', ')}` : '');
    },
  },
];

const instructions = () => `Unofficial fan-made data for the Minecraft modpack ${W.meta.pack} v${W.meta.version} (NeoForge 1.21.1), extracted from the pack's own files on ${W.meta.built}. Not affiliated with the pack's developers. ` +
  'The pack rewrites many recipes with KubeJS, so prefer these recipes over general mod wikis. Start with search_wiki when unsure of names; ids look like "namespace:path".';

// ---------------- JSON-RPC ----------------
function handle(msg) {
  const { id, method, params = {} } = msg;
  const ok = (result) => ({ jsonrpc: '2.0', id, result });
  const err = (code, message) => ({ jsonrpc: '2.0', id, error: { code, message } });
  switch (method) {
    case 'initialize':
      return ok({ protocolVersion: params.protocolVersion || PROTOCOL, capabilities: { tools: { listChanged: false } }, serverInfo: SERVER, instructions: instructions() });
    case 'notifications/initialized':
    case 'notifications/cancelled':
      return null;
    case 'ping':
      return ok({});
    case 'tools/list':
      return ok({ tools: TOOLS.map(({ run, ...t }) => ({ ...t, annotations: { readOnlyHint: true, openWorldHint: false } })) });
    case 'tools/call': {
      const tool = TOOLS.find((t) => t.name === params.name);
      if (!tool) return err(-32602, `Unknown tool: ${params.name}`);
      try {
        return ok({ content: [{ type: 'text', text: String(tool.run(params.arguments || {})) }] });
      } catch (e) {
        return ok({ content: [{ type: 'text', text: `Error: ${e.message}` }], isError: true });
      }
    }
    default:
      return id === undefined ? null : err(-32601, `Method not found: ${method}`);
  }
}
const dispatch = (body) => (Array.isArray(body) ? body.map(handle).filter(Boolean) : handle(body));

// ---------------- transports ----------------
const httpIx = process.argv.indexOf('--http');
const ready = init().catch((e) => { log('startup failed:', e.message); process.exit(1); });
if (httpIx >= 0) {
  const port = +(process.argv[httpIx + 1] || 8787);
  const host = process.env.HOST || '127.0.0.1';
  http.createServer((req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', 'content-type, mcp-protocol-version, mcp-session-id');
    if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
    if (req.url.split('?')[0] !== '/mcp') { res.writeHead(404); return res.end('MCP endpoint is /mcp'); }
    if (req.method !== 'POST') { res.writeHead(405, { Allow: 'POST' }); return res.end(); }
    let body = '';
    req.on('data', (c) => { body += c; if (body.length > 1e6) req.destroy(); });
    req.on('end', async () => {
      await ready;
      let out;
      try { out = dispatch(JSON.parse(body)); } catch (e) { out = { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }; }
      if (!out || (Array.isArray(out) && !out.length)) { res.writeHead(202); return res.end(); }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(out));
    });
  }).listen(port, host, () => log(`HTTP on http://${host}:${port}/mcp`));
} else {
  let buf = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', async (chunk) => {
    await ready;
    buf += chunk;
    let nl;
    while ((nl = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (!line) continue;
      let out;
      try { out = dispatch(JSON.parse(line)); } catch (e) { out = { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }; }
      if (out && !(Array.isArray(out) && !out.length)) process.stdout.write(JSON.stringify(out) + '\n');
    }
  });
}
