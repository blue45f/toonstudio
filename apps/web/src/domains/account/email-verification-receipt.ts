export function sanitizeVerifyReturnPath(raw: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.startsWith("/\\")) return null;
  if (trimmed.startsWith("/auth/")) return null;
  return trimmed;
}

export function escapeVerifyCsvCell(raw: string): string {
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function buildEmailVerificationReceiptCsv(
  verifiedAt: string,
  nextDestination: string,
): string {
  const rows: string[][] = [
    ["field", "value"],
    ["verifiedAt", verifiedAt],
    ["status", "verified"],
    ["nextDestination", nextDestination],
  ];
  return `\uFEFF${rows.map((cols) => cols.map(escapeVerifyCsvCell).join(",")).join("\r\n")}`;
}
