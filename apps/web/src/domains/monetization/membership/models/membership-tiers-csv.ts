import type { MembershipTier } from "./membership-model";

function escapeCsvCell(value: string | number): string {
  const raw = String(value ?? "");
  const safe = /^[=+\-@]/.test(raw) ? `'${raw}` : raw;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function buildCreatorMembershipTiersCsv(
  rows: readonly MembershipTier[],
  isKo: boolean,
): string {
  const header = isKo
    ? ["후원 등급 ID", "후원 등급 이름", "월 구독료(KRW)", "구독 멤버 수", "월 추정 수익(KRW)", "상태", "혜택"]
    : ["Tier ID", "Tier Name", "Monthly Price(KRW)", "Members", "Monthly Recurring(KRW)", "Status", "Perks"];
  const body = rows.map((tier) =>
    [
      tier.id,
      tier.name,
      tier.monthlyPriceKrw,
      tier.memberCount,
      tier.monthlyPriceKrw * tier.memberCount,
      tier.isActive ? (isKo ? "공개 중" : "Active") : (isKo ? "비공개" : "Paused"),
      tier.perks.join(" / "),
    ]
      .map(escapeCsvCell)
      .join(","),
  );
  return `\uFEFF${[header.map(escapeCsvCell).join(","), ...body].join("\r\n")}`;
}
