export type AuthEntryMode = "login" | "signup";

export interface LocalStoredProjectSummary {
  readonly id?: string;
  readonly title?: string;
  readonly kind?: string;
  readonly templateId?: string;
  readonly updatedAt?: string | number;
}

export function sanitizeAuthReturnPath(raw: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.startsWith("/\\")) return null;
  if (trimmed.startsWith("/auth/")) return null;
  return trimmed;
}

export function escapeAuthAuditCsvCell(raw: string): string {
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function buildGuestStorageAuditCsv(
  exportedAt: string,
  entryMode: AuthEntryMode,
  returnPath: string | null,
  projects: readonly LocalStoredProjectSummary[],
): string {
  const rows: string[][] = [
    ["section", "id", "title", "kind", "templateId", "updatedAt"],
    ["meta", entryMode, returnPath ?? "", "local-browser-audit", "", exportedAt],
  ];
  for (const proj of projects) {
    rows.push([
      "localProject",
      String(proj.id ?? ""),
      String(proj.title ?? ""),
      String(proj.kind ?? ""),
      String(proj.templateId ?? ""),
      proj.updatedAt !== undefined ? String(proj.updatedAt) : "",
    ]);
  }
  return `\uFEFF${rows.map((cols) => cols.map(escapeAuthAuditCsvCell).join(",")).join("\r\n")}`;
}
