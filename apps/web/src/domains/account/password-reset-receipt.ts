export type PassphraseStrengthLevel = "empty" | "short" | "good" | "strong";

export function evaluatePassphraseStrength(password: string): {
  readonly level: PassphraseStrengthLevel;
  readonly charCount: number;
  readonly varietyCount: number;
} {
  const chars = Array.from(password);
  const charCount = chars.length;
  if (charCount === 0) return { level: "empty", charCount: 0, varietyCount: 0 };
  let varietyCount = 0;
  if (/[a-z]/.test(password)) varietyCount += 1;
  if (/[A-Z]/.test(password)) varietyCount += 1;
  if (/\d/.test(password)) varietyCount += 1;
  if (/[^A-Za-z0-9]/.test(password)) varietyCount += 1;
  if (charCount < 15) return { level: "short", charCount, varietyCount };
  if (charCount >= 20 && varietyCount >= 3) return { level: "strong", charCount, varietyCount };
  return { level: "good", charCount, varietyCount };
}

export function escapeResetReceiptCsvCell(raw: string): string {
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function buildPasswordResetReceiptCsv(completedAt: string, note = "all-other-sessions-revoked"): string {
  const rows: string[][] = [
    ["field", "value"],
    ["completedAt", completedAt],
    ["minimumLengthPolicy", "15"],
    ["sessionRevocationScope", "all-other-devices"],
    ["auditNote", note],
  ];
  return `\uFEFF${rows.map((cols) => cols.map(escapeResetReceiptCsvCell).join(",")).join("\r\n")}`;
}
