import { escapeCsvCell } from "@/shared/lib/csv";

export type AiSettingsSectionId = "unified" | "assist";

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
