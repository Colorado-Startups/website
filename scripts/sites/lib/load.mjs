// Reads sites/contract.json and sites/<id>/site.json, and refuses a file that
// would make the grid lie: a missing site, a surface with no baseline, a bad grade.

import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
export const SITES_DIR = join(ROOT, "sites");
const GRADES = new Set(["present", "partial", "missing"]);

const readJson = (file) => JSON.parse(readFileSync(file, "utf8"));

/** Problems in the contract and site files, as sentences. Empty means sound. */
export function problems(contract, sites, folders) {
  const out = [];
  const ids = contract.surfaces.map((s) => s.id);
  if (new Set(ids).size !== ids.length) out.push("contract.json repeats a surface id");
  for (const s of contract.surfaces) {
    if (!s.label || !s.kind || !s.paths?.length) out.push(`surface "${s.id}" needs a label, a kind and a path`);
    for (const p of s.paths ?? []) if (!/^\/.*\/$/.test(p)) out.push(`surface "${s.id}" path "${p}" must start and end with /`);
  }
  const listed = [...contract.sites].sort().join(",");
  if (listed !== [...folders].sort().join(",")) out.push(`contract.json lists sites [${listed}] but sites/ holds [${[...folders].sort().join(",")}]`);
  for (const site of sites) {
    const at = `sites/${site.id}/site.json`;
    if (!site.name || !site.domain) out.push(`${at} needs a name and a domain`);
    if (/[/:]/.test(site.domain ?? "")) out.push(`${at} domain is a bare host, with no scheme or path`);
    for (const [surface, path] of Object.entries(site.standIns ?? {})) {
      if (!ids.includes(surface)) out.push(`${at} has a stand-in for unknown surface "${surface}"`);
      if (!/^\/.*\/$/.test(path)) out.push(`${at} stand-in "${path}" must start and end with /`);
    }
    const graded = Object.keys(site.baseline?.grades ?? {});
    for (const id of ids) if (!graded.includes(id)) out.push(`${at} baseline has no grade for "${id}"`);
    for (const id of graded) {
      if (!ids.includes(id)) out.push(`${at} baseline grades unknown surface "${id}"`);
      if (!GRADES.has(site.baseline.grades[id])) out.push(`${at} baseline grade for "${id}" is not present, partial or missing`);
    }
  }
  return out;
}

/** The contract and the sites, in the contract's order. Throws on any problem. */
export function load(dir = SITES_DIR) {
  const contract = readJson(join(dir, "contract.json"));
  const folders = readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && existsSync(join(dir, d.name, "site.json")))
    .map((d) => d.name);
  const byId = Object.fromEntries(folders.map((id) => [id, readJson(join(dir, id, "site.json"))]));
  for (const [folder, site] of Object.entries(byId)) {
    if (site.id !== folder) throw new Error(`sites/${folder}/site.json says its id is "${site.id}"`);
  }
  const found = problems(contract, Object.values(byId), folders);
  if (found.length) throw new Error(`sites/ is not sound:\n  ${found.join("\n  ")}`);
  return { contract, sites: contract.sites.map((id) => byId[id]) };
}
