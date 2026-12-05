import type { RewardClipBreakdown, RewardPeriod } from "./cuts-rewards";

function escapeCsvCell(value: string | number): string {
  const str = String(value);
  return /[",\n\r]/u.test(str) ? `"${str.replaceAll('"', '""')}"` : str;
}

export function buildCutsRewardsCsv(
  period: RewardPeriod,
  recipientName: string,
  clips: readonly RewardClipBreakdown[],
): string {
  const rows = [
    ["period", "status", "recipient", "clip_id", "title", "episode", "role", "qualified_views", "amount_krw"]
      .map(escapeCsvCell)
      .join(","),
  ];
  for (const row of clips) {
    rows.push(
      [
        period.id,
        period.status,
        recipientName,
        row.clipId,
        row.title,
        row.episodeNumber,
        row.role,
        row.qualifiedViews,
        row.amountKrw,
      ]
        .map(escapeCsvCell)
        .join(","),
    );
  }
  return `\uFEFF${rows.join("\n")}`;
}
