# Integrated Boogaloo MCP

**Ask your AI assistant about the Integrated Boogaloo modpack and get answers from the pack's own files.**

> Unofficial fan project. Not affiliated with or endorsed by the Integrated Boogaloo developers (CraisinLord / Dried Fruit Studios), the authors of the included mods, Mojang Studios or Microsoft.

## What is this?

[MCP (Model Context Protocol)](https://modelcontextprotocol.io) is a standard way to give AI assistants extra tools. Claude, Cursor, VS Code Copilot and many other apps support it. Once this server is connected, your assistant can look things up in the **Integrated Boogaloo** modpack (Minecraft 1.21.1, NeoForge) instead of guessing from its memory or from general mod wikis.

That matters for this pack because it **rewrites thousands of recipes** with its own scripts, so general mod wikis are often wrong. This server answers from the data behind the [Integrated Boogaloo Wiki](https://integrated-boogaloo-wiki.pages.dev), which is extracted from the pack itself: its actual recipes, loot tables, mob spawns, AntOS tasks and archive.

Things you can ask:
- *"How do I make a Refined Storage Controller in Integrated Boogaloo?"*
- *"What do I need for the Big Bertha Blade, and where do I find each part?"*
- *"Where does the Basilisk spawn and what does it drop?"*
- *"What tasks come before 'Big Bertha', in order?"*
- *"Which curios go in the ring slot?"*

## Tools

| Tool | What it answers |
|---|---|
| `search_wiki` | Find anything: items, mobs, AntOS tasks, archive entries, guides, biomes, mods. Handles typos. Filters: `@mod`, `type:task`, `#tag`, `slot:ring` |
| `get_item` | How to get an item (the pack's recipes, mob drops with spawn biomes, loot, Antazon shop, task rewards), what it's used for, and which tasks need it |
| `get_recipes` | Recipes that make or use an item. Each says whether it's the pack's own recipe or the mod default |
| `get_mob` | Where a creature spawns, what it drops, rituals that summon it, related tasks |
| `get_task` | An AntOS task: objectives with where to get each item, rewards (reward pools expanded), prerequisites, and the full path of tasks leading to it |
| `list_tasks` | Task categories, or every task in a category in order |
| `get_guide` | Hand-written player guides (Big Bertha campaign, storage & power, curios, bosses) |
| `get_archive_entry` | Entries from the in-game AntOS Archive |
| `get_biome` | Mobs that spawn in a biome, tasks that send you there, and the `/locate` command |

All tools are read-only.

## Setup

You need [Node.js](https://nodejs.org) 18 or newer. Nothing else to install: `npx` fetches the server from this repo.

### Claude Code
```
claude mcp add integrated-boogaloo -- npx -y github:Paktion/integrated-boogaloo-mcp
```

### Claude Desktop
Add this to `claude_desktop_config.json` (Settings → Developer → Edit Config), then restart Claude:
```json
{
  "mcpServers": {
    "integrated-boogaloo": {
      "command": "npx",
      "args": ["-y", "github:Paktion/integrated-boogaloo-mcp"]
    }
  }
}
```

### Cursor / VS Code / other MCP clients
Use the same command: `npx -y github:Paktion/integrated-boogaloo-mcp` as a **stdio** server.

### Run it as an HTTP server
```
npx -y github:Paktion/integrated-boogaloo-mcp --http 8787
```
It listens on `http://127.0.0.1:8787/mcp` (set `HOST=0.0.0.0` to listen on all interfaces, e.g. behind a reverse proxy).

## How the data works

- On startup the server downloads the wiki's data files (about 1.5 MB compressed) from `https://integrated-boogaloo-wiki.pages.dev` and parses them as JSON. It never runs code from the web.
- It caches them in `~/.cache/integrated-boogaloo-mcp/` and refreshes every 6 hours, so it keeps working offline and stays current when the wiki updates.
- Options: `--wiki <url>` (or `IB_WIKI_URL`) points at a different copy of the wiki. `--data <folder>` (or `IB_DATA_DIR`) reads `data/*.js` from a local folder.
- The data matches the pack version shown by the server (currently v1.3.1).

## Credits

- **Integrated Boogaloo** is made by **CraisinLord**. Get it on [CurseForge](https://www.curseforge.com/minecraft/modpacks/integrated-boogaloo).
- All mods in the pack belong to their authors; see the [wiki's credits page](https://integrated-boogaloo-wiki.pages.dev/#/credits) for the full list with links and licenses.
- This MCP server and the wiki are made and maintained by **Paktion** ([website](https://www.athinshetty.com), for questions, corrections or takedown requests). I started the wiki because the pack has a lot of information to keep track of, and a friend and I are doing a playthrough of it together.

## License

The code is MIT licensed (see [LICENSE](LICENSE)). Game data belongs to its respective owners.
