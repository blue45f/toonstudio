export function challengeDday(endsAt: string | null, now: Date = new Date()): number | null {
  if (!endsAt) return null;
  const end = new Date(endsAt).getTime();
  if (!Number.isFinite(end)) return null;
  if (end <= now.getTime()) return -1;
  // 한국 시간 달력일 차이 — 마감 당일은 0(오늘 마감), 다음 날 마감은 1.
  const dayKey = (time: number) => {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Seoul",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(new Date(time));
    const get = (type: string) => Number(parts.find((part) => part.type === type)?.value ?? 0);
    return Date.UTC(get("year"), get("month") - 1, get("day")) / 86_400_000;
  };
  return dayKey(end) - dayKey(now.getTime());
}
