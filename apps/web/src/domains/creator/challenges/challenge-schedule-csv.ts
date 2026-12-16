import { challengeDday, type ChallengeSummary } from "@/platform/creator-client";
import { escapeCsvCell } from "@/shared/lib/csv";

export function buildChallengesScheduleCsv(challenges: readonly ChallengeSummary[]): string {
  const rows: string[][] = [
    ["id", "slug", "title", "state", "startsAt", "endsAt", "dday", "entries", "theme"],
  ];
  for (const item of challenges) {
    const dday = challengeDday(item.endsAt);
    rows.push([
      item.id,
      item.slug,
      item.title,
      item.state,
      item.startsAt ?? "",
      item.endsAt ?? "",
      dday === null ? "always" : String(dday),
      String(item.entries),
      item.theme,
    ]);
  }
  return `\uFEFF${rows.map((cols) => cols.map(escapeCsvCell).join(",")).join("\r\n")}`;
}
