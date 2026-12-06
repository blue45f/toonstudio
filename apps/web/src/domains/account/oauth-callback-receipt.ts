export type OAuthCallbackMode = "session" | "linked" | "exchange" | "demo" | "invalid";

export interface OAuthCallbackReceiptInput {
  readonly checkedAt: string;
  readonly phase: "done" | "error";
  readonly mode: OAuthCallbackMode;
  readonly provider: string;
  readonly destination: string;
}

/** 오픈 리다이렉트와 인증 루프를 막기 위해 내부 단일 슬래시 경로만 허용한다. */
export function sanitizeOAuthReturnPath(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.startsWith("/\\")) {
    return null;
  }
  for (let index = 0; index < trimmed.length; index += 1) {
    const code = trimmed.charCodeAt(index);
    if (code <= 0x1f || code === 0x7f) return null;
  }
  if (trimmed === "/auth" || trimmed.startsWith("/auth/")) {
    return null;
  }
  return trimmed;
}

export function escapeOAuthCsvCell(raw: string): string {
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** OAuth 교환 토큰 원문은 절대 기록하지 않고 완료 상태·모드·복귀 경로만 기록한다. */
export function buildOAuthCallbackReceiptCsv(input: OAuthCallbackReceiptInput): string {
  const rows: string[][] = [
    ["field", "value"],
    ["checkedAt", input.checkedAt],
    ["phase", input.phase],
    ["mode", input.mode],
    ["provider", input.provider || "session"],
    ["destination", input.destination],
  ];
  return `\uFEFF${rows.map((cols) => cols.map(escapeOAuthCsvCell).join(",")).join("\r\n")}`;
}
