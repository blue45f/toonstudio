import type { HiringPositionPage } from "../../../../../../packages/contracts/src/creator-hiring";
import { escapeCsvCell } from "@/shared/lib/csv";

export type HiringRateRoleKey = "lineart-assist" | "flat-colorist" | "bg3d-lt-artist" | "jp-en-typesetter";

export type HiringCutBudget = 60 | 70 | 85;

export function escapeHiringCsvCell(raw: string): string {
  return escapeCsvCell(raw);
}

export function buildHiringEscrowBudgetCsv(input: {
  exportedAt: string;
  roleKey: HiringRateRoleKey;
  roleLabel: string;
  unitKrw: number;
  cutCount: HiringCutBudget;
}): string {
  const total = input.unitKrw * input.cutCount;
  const rows: string[][] = [
    ["stage", "key", "amountKrw", "note"],
    ["meta", "exportedAt", "0", input.exportedAt],
    ["preset", input.roleKey, String(input.unitKrw), `${input.roleLabel} (${input.cutCount} cuts)`],
    ["split-example-1-start", "30%", String(Math.round(total * 0.3)), "Example only — ToonStudio does not intermediate payments or escrow"],
    ["split-example-2-review", "30%", String(Math.round(total * 0.3)), "Example split"],
    ["split-example-3-delivery", "40%", String(Math.round(total * 0.4)), "Example split"],
    ["total", "100%", String(total), "Episode total KRW"],
  ];
  return `\uFEFF${rows.map((cols) => cols.map(escapeHiringCsvCell).join(",")).join("\r\n")}`;
}

export function buildHiringPositionsCsv(items: HiringPositionPage["items"]): string {
  const rows: string[][] = [
    ["positionId", "postId", "postTitle", "revision", "role", "model", "compensation"],
  ];
  for (const pos of items) {
    rows.push([
      pos.id,
      pos.postId,
      pos.postTitle,
      String(pos.revision),
      String(pos.terms.role ?? ""),
      String(pos.terms.model ?? ""),
      String(pos.terms.compensation ?? ""),
    ]);
  }
  return `\uFEFF${rows.map((cols) => cols.map(escapeHiringCsvCell).join(",")).join("\r\n")}`;
}
