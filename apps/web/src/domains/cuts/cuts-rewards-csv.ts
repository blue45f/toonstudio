import { buildCsvDocument } from "@/shared/lib/csv";

import type { RewardClipBreakdown, RewardPeriod } from "./cuts-rewards";

export function buildCutsRewardsCsv(
  period: RewardPeriod,
  recipientName: string,
  clips: readonly RewardClipBreakdown[],
): string {
  const headers = [
    "ledger",
    "period",
    "status",
    "recipient",
    "clip_id",
    "title",
    "episode",
    "role",
    "qualified_views",
    "amount_krw",
  ];
  const rows = clips.map((row) => [
    "demo-no-actual-payout",
    period.id,
    period.status,
    recipientName,
    row.clipId,
    row.title,
    row.episodeNumber,
    row.role,
    row.qualifiedViews,
    row.amountKrw,
  ]);
  return buildCsvDocument(headers, rows, { lineEnding: "\n" });
}
