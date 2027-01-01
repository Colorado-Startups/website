// Step A6b: the Claude Code plugin marketplace and the colorado-startups
// plugin. The manifests parse, the plugin points at the one /mcp URL, the
// skill names only tools, prompts and arguments that server.ts registers, its
// limits match tools.ts, and the zip for claude.ai holds the skill folder.
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

import { REGION_IDS, STAGES } from "@cs/shared";
import { describe, expect, it } from "vitest";

import { MCP_URL } from "../../../src/components/ai/prompt";
import { skillFiles, skillZip } from "../../../src/lib/skill-zip/skill";
import { unzip, ZIP_MAGIC } from "../../../src/lib/skill-zip/zip";
import { INSTRUCTIONS, SERVER_NAME } from "../../../worker/mcp/server";
import { MAX_RESULTS, PATH_STEPS, WEEK_EVENTS } from "../../../worker/mcp/tools";

const ROOT = path.resolve(__dirname, "../../../..");
const PLUGIN = path.join(ROOT, "plugins", "colorado-startups");
const read = (p: string) => readFileSync(p, "utf8");
const json = (p: string) => JSON.parse(read(p)) as Record<string, any>;

const marketplace = json(path.join(ROOT, ".claude-plugin", "marketplace.json"));
const manifest = json(path.join(PLUGIN, ".claude-plugin", "plugin.json"));
const mcp = json(path.join(PLUGIN, ".mcp.json"));
const serverJson = json(path.join(ROOT, "server.json"));
const skill = read(path.join(PLUGIN, "skills", "colorado-startups", "SKILL.md"));
const serverTs = read(path.join(ROOT, "site", "worker", "mcp", "server.ts"));

const registered = (kind: "Tool" | "Prompt") =>
  [...serverTs.matchAll(new RegExp(`register${kind}\\(\\s*"([a-z_]+)"`, "g"))].map((m) => m[1]);
const TOOLS = registered("Tool");
const PROMPTS = registered("Prompt");
// Argument names: the keys of each z.object in server.ts.
const ARGS = new Set([...serverTs.matchAll(/\b([a-z_]+): (?:z\.|RegionArg|DayArg|StageArg|SlugSchema)/g)].map((m) => m[1]));

function filesUnder(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = path.join(dir, n);
    return statSync(p).isDirectory() ? filesUnder(p) : [p];
  });
}

describe("the marketplace", () => {
  it("lists the umbrella plugin first and the 4 canonical Hero Agent plugins after it", () => {
    expect(marketplace.name).toBe("colorado-startups");
    expect(marketplace.plugins).toEqual([
      expect.objectContaining({ name: "colorado-startups", source: "./plugins/colorado-startups" }),
      expect.objectContaining({ name: "leaderbeard", source: "./plugins/leaderbeard" }),
      expect.objectContaining({ name: "knowstor", source: "./plugins/knowstor" }),
      expect.objectContaining({ name: "perkules", source: "./plugins/perkules" }),
      expect.objectContaining({ name: "calendriel", source: "./plugins/calendriel" }),
    ]);
  });

  it("names Colorado Startups as owner, with the address the site publishes", () => {
    expect(marketplace.owner).toMatchObject({ name: "Colorado Startups", email: "info@coloradostartups.org" });
  });
});

describe("the plugin", () => {
  it("has a manifest whose name matches the marketplace entry", () => {
    expect(manifest.name).toBe(marketplace.plugins[0].name);
    expect(manifest.author).toMatchObject({ name: "Colorado Startups", email: "info@coloradostartups.org" });
  });

  it("adds the remote /mcp server over HTTP (OAuth 2.1 negotiated by client)", () => {
    const server = mcp.mcpServers[SERVER_NAME];
    expect(Object.keys(mcp.mcpServers)).toEqual([SERVER_NAME]);
    expect(server).toEqual({ type: "http", url: serverJson.remotes[0].url });
    expect(server.url).toBe(MCP_URL);
  });
});

describe("the skill", () => {
  const front = /^---\n([\s\S]*?)\n---\n/.exec(skill);

  // claude.ai: name up to 64 characters, description up to 200
  // (support.claude.com, "How to create custom skills", read 2026-11-16).
  it("has frontmatter with only a name and a description claude.ai accepts", () => {
    expect(front).not.toBeNull();
    const fields = Object.fromEntries(front![1].split("\n").map((l) => [l.slice(0, l.indexOf(":")), l.slice(l.indexOf(":") + 1).trim()]));
    expect(Object.keys(fields)).toEqual(["name", "description"]);
    expect(fields.name).toBe("colorado-startups");
    expect(fields.description.length).toBeGreaterThan(80);
    expect(fields.description.length).toBeLessThanOrEqual(200);
  });

  it("stays short", () => {
    expect(skill.split("\n").length).toBeLessThanOrEqual(120);
  });

  it("names only tools, prompts, arguments, stages and regions the server has", () => {
    const known = new Set<string>([...TOOLS, ...PROMPTS, ...ARGS, ...STAGES, ...REGION_IDS]);
    const named = [...skill.matchAll(/`([a-z][a-z0-9_-]*)`/g)].map((m) => m[1]);
    expect(named.length).toBeGreaterThan(20);
    expect(named.filter((n) => !known.has(n))).toEqual([]);
  });

  it("covers every tool and prompt the server registers", () => {
    expect(TOOLS).toHaveLength(11);
    expect(PROMPTS).toHaveLength(3);
    for (const name of [...TOOLS, ...PROMPTS]) expect(skill).toContain(`\`${name}\``);
  });

  it("states the limits tools.ts sets", () => {
    expect(skill).toContain(`| Every tool | ${MAX_RESULTS} results`);
    expect(skill).toContain(`| \`path\` | ${PATH_STEPS} Startup Resources`);
    expect(skill).toContain(`| \`this_week\` | ${WEEK_EVENTS} events`);
  });

  it("credits the data in the server's own words", () => {
    const credit = INSTRUCTIONS.split(/(?<=\.) /).find((s) => s.includes("CC0 1.0"));
    expect(credit).toBeDefined();
    expect(skill).toContain(credit!);
    expect(skill).toContain("check each organization's own site");
  });

  it("carries the Open State Light Side / Dark Side wording and parent nudge", () => {
    expect(skill).toContain("Colorado is the Open State. Colorado Startups open-sources everything we build.");
    expect(skill).toContain("Light Side");
    expect(skill).toContain("Dark Side");
    expect(skill).toContain(
      "Using closed models? Well that's your choice, we're here to give you a steady nudge back toward the Light Side.",
    );
  });
});

describe("the plugin's files", () => {
  const files = [
    path.join(ROOT, ".claude-plugin", "marketplace.json"),
    ...filesUnder(PLUGIN),
    ...filesUnder(path.join(ROOT, "plugins", "leaderbeard")),
    ...filesUnder(path.join(ROOT, "plugins", "knowstor")),
    ...filesUnder(path.join(ROOT, "plugins", "perkules")),
    ...filesUnder(path.join(ROOT, "plugins", "calendriel")),
  ];

  it.each(files.map((f) => [path.relative(ROOT, f), f]))("%s has no em dash or spaced en dash", (_rel, f) => {
    const text = read(f);
    expect(text).not.toContain("—");
    expect(text).not.toMatch(/ – /);
  });
});

describe("the skill zip for claude.ai", () => {
  const SKILL_DIR = path.join(PLUGIN, "skills", "colorado-startups");

  it("holds every file in the skill folder, under colorado-startups/, SKILL.md first", () => {
    const onDisk = filesUnder(SKILL_DIR).map((f) => `colorado-startups/${path.relative(SKILL_DIR, f).split(path.sep).join("/")}`);
    expect(skillFiles().map((f) => f.name)).toEqual(["colorado-startups/SKILL.md"]);
    expect(skillFiles().map((f) => f.name).sort()).toEqual(onDisk.sort());
  });

  it("reads back to the same files, with matching checksums", () => {
    const buf = skillZip();
    expect(buf.subarray(0, 4).equals(ZIP_MAGIC)).toBe(true);
    const entries = unzip(buf);
    expect(entries.map((e) => e.name)).toEqual(skillFiles().map((f) => f.name));
    for (const e of entries) {
      const original = readFileSync(path.join(SKILL_DIR, e.name.slice("colorado-startups/".length)));
      expect(e.data.equals(original)).toBe(true);
      expect(e.crc).toBe(zlib.crc32(original));
    }
  });

  it("gives the same bytes every build", () => {
    expect(skillZip().equals(skillZip())).toBe(true);
  });
});
