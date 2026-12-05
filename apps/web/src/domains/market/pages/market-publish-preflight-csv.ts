export type MarketPublishValidatorTrackId =
  | "csp-layer-lt-compat"
  | "unity-fab-package-hash"
  | "booth-vrm-springbone"
  | "c2pa-no-ai-royalty";

export type MarketPublishLicenseTierId =
  | "indie-single"
  | "studio-team-5seat"
  | "enterprise-ip-unlimited";

export interface PublishPreflightCsvInput {
  exportedAt: string;
  validatorTrackId: MarketPublishValidatorTrackId;
  validatorTrackLabel: string;
  licenseTierId: MarketPublishLicenseTierId;
  licenseTierLabel: string;
  manifestState: string;
  manifestMessage: string;
  sourceFileName: string;
  updateTargetId: string;
  publishedReleaseId: string;
}

export function escapePublishPreflightCsvCell(raw: string): string {
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function buildPublishPreflightCsv(input: PublishPreflightCsvInput): string {
  const rows: string[][] = [
    ["field", "value"],
    ["exportedAt", input.exportedAt],
    ["validatorTrackId", input.validatorTrackId],
    ["validatorTrackLabel", input.validatorTrackLabel],
    ["licenseTierId", input.licenseTierId],
    ["licenseTierLabel", input.licenseTierLabel],
    ["manifestState", input.manifestState],
    ["manifestMessage", input.manifestMessage],
    ["sourceFileName", input.sourceFileName],
    ["updateTargetId", input.updateTargetId],
    ["publishedReleaseId", input.publishedReleaseId],
  ];
  return `\uFEFF${rows.map((cols) => cols.map(escapePublishPreflightCsvCell).join(",")).join("\r\n")}`;
}
