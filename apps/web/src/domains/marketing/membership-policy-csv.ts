import type {
  MembershipEntitlementValue,
  MembershipPlanId,
} from "@toonstudio/core/membership-wallet";

export type MembershipPlanFilterId = "all" | MembershipPlanId;

export interface MembershipPlanCsvItem {
  readonly id: MembershipPlanId;
  readonly label: string;
  readonly description: string;
  readonly entitlements: Readonly<Record<string, MembershipEntitlementValue>>;
}

export interface ActivityRewardCsvItem {
  readonly key: string;
  readonly label: string;
  readonly points: number;
  readonly cooldownSeconds: number;
  readonly dailyGrantLimit: number;
}

const FORMULA_PREFIX = /^[=+\-@\t\r]/;

export function escapeMembershipCsvCell(
  raw: string | number | boolean | null | undefined,
): string {
  const str = String(raw ?? "");
  const safe = FORMULA_PREFIX.test(str) ? `'${str}` : str;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function parseMembershipPlanFilterParam(
  raw: string | null,
): MembershipPlanFilterId {
  if (raw === "free" || raw === "creator" || raw === "pro" || raw === "team") {
    return raw;
  }
  return "all";
}

export function filterMembershipPlans<T extends { readonly id: MembershipPlanId }>(
  plans: readonly T[],
  filterId: MembershipPlanFilterId,
): T[] {
  if (filterId === "all") return [...plans];
  return plans.filter((plan) => plan.id === filterId);
}

export function buildMembershipPolicyCsv(
  plans: readonly MembershipPlanCsvItem[],
  activities: readonly ActivityRewardCsvItem[],
  pointExpiryDays: number | null,
  isKo: boolean,
): string {
  const header = isKo
    ? ["구분", "식별자", "이름", "주요한도또는포인트", "세부정책"]
    : ["Category", "ID", "Label", "Primary Limit or Points", "Policy Detail"];

  const planRows = plans.map((plan) => {
    const storageGb = Math.round(Number(plan.entitlements["storage.bytes"]) / 1_000_000_000);
    const members = Number(plan.entitlements["collaboration.members"]);
    const credits = Number(plan.entitlements["credit.monthlyIncluded"]);
    return [
      isKo ? "등급한도" : "Plan",
      plan.id,
      plan.label,
      isKo ? `${storageGb}GB / 팀원 ${members}명` : `${storageGb}GB / ${members} members`,
      isKo
        ? `${plan.description} (월 크레딧 ${credits})`
        : `${plan.description} (Monthly credits ${credits})`,
    ];
  });

  const activityRows = activities.map((act) => [
    isKo ? "활동포인트" : "Activity",
    act.key,
    act.label,
    `${act.points}P`,
    isKo
      ? `일일 최대 ${act.dailyGrantLimit}회 · 쿨다운 ${act.cooldownSeconds}초`
      : `Daily max ${act.dailyGrantLimit} · Cooldown ${act.cooldownSeconds}s`,
  ]);

  const expiryRow = [
    isKo ? "운영원칙" : "Economy",
    "pointExpiryDays",
    isKo ? "활동 포인트 유효기간" : "Reward point expiry",
    pointExpiryDays === null
      ? isKo
        ? "무기한"
        : "No expiry"
      : isKo
        ? `${pointExpiryDays}일`
        : `${pointExpiryDays} days`,
    isKo ? "현금 환전 불가 · 공정 사용 한도 적용" : "Non-cash reward · fair-use limits apply",
  ];

  const lines = [header, ...planRows, ...activityRows, expiryRow].map((cols) =>
    cols.map(escapeMembershipCsvCell).join(","),
  );
  return `\uFEFF${lines.join("\r\n")}`;
}

export function downloadMembershipPolicyCsv(
  filename: string,
  csvContent: string,
): void {
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8" });
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = filename;
  anchor.rel = "noopener";
  anchor.click();
  globalThis.setTimeout(() => URL.revokeObjectURL(objectUrl), 10_000);
}
