import { type MembershipSubscription } from "../models/membership-model";
import { escapeCsvCell } from "@/shared/lib/csv";

export function buildMyMembershipsCsv(
  rows: readonly MembershipSubscription[],
  isKo: boolean,
): string {
  const header = isKo
    ? ["구독 ID", "창작자 ID", "후원 등급 이름", "상태", "월 구독료(KRW)", "시작일", "다음 갱신·만료일"]
    : ["Subscription ID", "Creator ID", "Tier ID", "Status", "Monthly Price(KRW)", "Started At", "Period End"];
  const body = rows.map((sub) =>
    [
      sub.id,
      sub.creatorId,
      sub.tierId,
      sub.status,
      sub.monthlyPriceKrw,
      sub.startedAt,
      sub.currentPeriodEnd,
    ]
      .map(escapeCsvCell)
      .join(","),
  );
  return `\uFEFF${[header.map(escapeCsvCell).join(","), ...body].join("\r\n")}`;
}
