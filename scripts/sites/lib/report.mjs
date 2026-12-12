// The grid as a Markdown table: one row per surface, one column per site.
// A site that could not be read has no entry in the grid: its column shows "?",
// and it stays out of the totals.

import { tally } from "./grade.mjs";

const MARK = { present: "●", partial: "◐", missing: "○" };

export function renderGrid(contract, sites, grid) {
  const lines = [
    `| Surface | ${sites.map((s) => s.name).join(" | ")} |`,
    `| --- | ${sites.map(() => ":-:").join(" | ")} |`,
  ];
  for (const surface of contract.surfaces) {
    const cells = sites.map((s) => {
      const cell = grid[s.id]?.[surface.id];
      if (!cell) return "?";
      return cell.conforms ? `${MARK[cell.grade]} ✓` : MARK[cell.grade];
    });
    lines.push(`| ${surface.label} | ${cells.join(" | ")} |`);
  }
  const t = tally(grid);
  const unread = sites.some((s) => !grid[s.id]);
  lines.push(
    "",
    `● present, ◐ partial, ○ missing. ✓ marks a cell at the contract path and label.${unread ? " ? could not be read." : ""}`,
    "",
    `**${t.present} present, ${t.partial} partial, ${t.missing} missing of ${t.cells}.** ${t.conforming} of ${t.cells} at the contract path and label.`,
  );
  return lines.join("\n");
}
