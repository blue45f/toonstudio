export function sanitizeVerifyReturnPath(raw: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  for (let i = 0; i < trimmed.length; i += 1) {
    const code = trimmed.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return null;
  }
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.startsWith("/\\")) return null;
  let parsed: URL;
  try {
    parsed = new URL(trimmed, "https://toonstudio.local");
  } catch {
    return null;
  }
  if (parsed.origin !== "https://toonstudio.local") return null;
  const normalized = `${parsed.pathname}${parsed.search}${parsed.hash}`;
  if (!normalized.startsWith("/") || normalized.startsWith("//") || normalized.startsWith("/\\") || normalized.startsWith("/auth/")) return null;
  return normalized;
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
