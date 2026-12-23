import { escapeCsvCell } from "@/shared/lib/csv";

/** 주소의 section 값. unified는 값이 없는 첫 화면이다. */
export const AI_SETTINGS_SECTIONS = ["unified", "keys", "order", "cost", "status", "advanced", "assist"] as const;
export type AiSettingsSectionId = (typeof AI_SETTINGS_SECTIONS)[number];

export interface AiSettingsChecklistCsvInput {
  exportedAt: string;
  entrySource: string;
  returnHref: string;
  activeSection: AiSettingsSectionId;
}

export function escapeAiSettingsCsvCell(raw: string): string {
  return escapeCsvCell(raw);
}

export function buildAiSettingsChecklistCsv(input: AiSettingsChecklistCsvInput): string {
  const rows: string[][] = [
    ["category", "key", "value", "note"],
    ["meta", "exportedAt", input.exportedAt, "ISO-8601"],
    ["context", "entrySource", input.entrySource || "default", "URL source parameter"],
    ["context", "returnHref", input.returnHref, "Back navigation target"],
    ["context", "activeSection", input.activeSection, "Selected section"],
    ["checklist", "freeTierProvider", "enabled-by-default", "Automatic free AI connection"],
    ["checklist", "byokKeys", "browser-or-account-vault", "Per-provider API key storage"],
    ["checklist", "assistBridge", "optional-local-bridge", "External assistant connection"],
  ];
  return `\uFEFF${rows.map((cols) => cols.map(escapeAiSettingsCsvCell).join(",")).join("\r\n")}`;
}
