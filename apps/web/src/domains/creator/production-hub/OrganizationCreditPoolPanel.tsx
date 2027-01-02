import { useEffect, useState } from "react";
import type {
  OrganizationMember,
  OrganizationRole,
} from "@toonstudio/contracts/production-organization";
import type { OrganizationCreditPoolOverview } from "@toonstudio/contracts/organization-credit-pool";

import { getApiErrorMessage } from "@/platform/api";
import {
  getCurrentUiLocale,
  translateBilingualPair,
  useBilingual,
} from "@/shared/lib/i18n-bilingual-copy";
import {
  getOrganizationCreditPool,
  setOrganizationCreditAllocation,
} from "./organization-credit-pool-api";
import { ORGANIZATION_ROLE_LABELS } from "./organization-model";

const inputClass =
  "min-h-11 w-28 rounded-lg border border-line bg-canvas px-3 py-2 text-sm text-fg";
const buttonClass =
  "min-h-11 rounded-lg border border-line bg-card px-3 py-2 text-sm font-semibold text-fg disabled:opacity-50";

export function OrganizationCreditPoolPanel({
  organizationId,
  myRole,
  members,
}: {
  readonly organizationId: string;
  readonly myRole: OrganizationRole;
  readonly members: readonly OrganizationMember[];
}) {
  const bt = useBilingual("OrganizationCreditPoolPanel");
  const canManage = myRole === "owner" || myRole === "admin";
  const [overview, setOverview] = useState<OrganizationCreditPoolOverview | null>(null);
  const [caps, setCaps] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [busyUserId, setBusyUserId] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [refresh, setRefresh] = useState(0);
  const locale = getCurrentUiLocale();
  const format = (value: number) => value.toLocaleString(locale);
  const memberName = (userId: string) =>
    members.find((member) => member.userId === userId)?.displayName ?? userId;

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    getOrganizationCreditPool(organizationId)
      .then((result) => {
        if (!active) return;
        setOverview(result);
        setCaps(Object.fromEntries(
          result.allocations.map((allocation) => [
            allocation.userId,
            allocation.monthlyCap === null ? "" : String(allocation.monthlyCap),
          ]),
        ));
      })
      .catch(async (caught: unknown) => {
        if (!active) return;
        setError(await getApiErrorMessage(
          caught,
          translateBilingualPair(
            "OrganizationCreditPoolPanel",
            "조직 풀 지갑을 불러오지 못했어요.",
            "Couldn't load the organization credit pool.",
          ),
        ));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [organizationId, refresh]);

  async function saveCap(userId: string): Promise<void> {
    const monthlyCap = Number(caps[userId]);
    if (!Number.isInteger(monthlyCap) || monthlyCap < 0) {
      setError(bt("월 상한은 0 이상의 정수로 입력해 주세요.", "Enter a monthly cap of 0 or more."));
      return;
    }
    setBusyUserId(userId);
    setError("");
    setNotice("");
    try {
      await setOrganizationCreditAllocation(organizationId, userId, monthlyCap);
      setNotice(bt("배분 상한을 저장했어요.", "Allocation cap saved."));
      setRefresh((value) => value + 1);
    } catch (caught: unknown) {
      setError(await getApiErrorMessage(
        caught,
        bt("배분 상한을 저장하지 못했어요.", "Couldn't save the allocation cap."),
      ));
    } finally {
      setBusyUserId("");
    }
  }

  if (loading) {
    return <p className="text-sm text-fg-2">{bt("조직 풀 지갑을 불러오는 중이에요.", "Loading the organization credit pool…")}</p>;
  }
  if (!overview) {
    return (
      <div className="space-y-3">
        <p role="alert" className="text-sm text-bad">{error}</p>
        <button type="button" className={buttonClass} onClick={() => setRefresh((value) => value + 1)}>
          {bt("다시 시도", "Try again")}
        </button>
      </div>
    );
  }

  const dailyPercent = overview.dailyLimitCredits > 0
    ? Math.min(100, Math.round((overview.usedTodayCredits / overview.dailyLimitCredits) * 100))
    : 0;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start gap-2">
        <div className="mr-auto min-w-0">
          <h3 className="text-base font-bold">{bt("조직 풀 지갑", "Organization credit pool")}</h3>
          <p className="mt-1 text-sm leading-6 text-fg-2 [word-break:keep-all]">
            {bt(
              "베타·파일럿 공용 잔액이에요. 구매 충전은 없고, 조직을 지정한 지출은 개인 지갑으로 넘어가지 않아요.",
              "A shared beta/pilot balance. There are no top-ups, and organization-designated spend never falls back to a personal wallet.",
            )}
          </p>
        </div>
        <span className="rounded-full border border-accent/45 bg-accent-soft px-2.5 py-1 text-xs font-bold">
          {bt("베타", "Beta")}
        </span>
      </div>

      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          [bt("사용 가능", "Available"), overview.balance.available],
          [bt("예약 중", "Reserved"), overview.balance.reserved],
          [bt("오늘 사용", "Used today"), overview.usedTodayCredits],
          [bt("일 한도", "Daily limit"), overview.dailyLimitCredits],
        ].map(([label, value]) => (
          <div key={String(label)} className="min-w-0 rounded-lg border border-line bg-panel p-3">
            <dt className="text-sm text-fg-2">{label}</dt>
            <dd className="mt-1 text-xl font-bold tabular-nums">{format(Number(value))}</dd>
          </div>
        ))}
      </dl>

      <div>
        <div
          className="h-2 overflow-hidden rounded-full bg-line"
          role="progressbar"
          aria-label={bt("오늘 조직 풀 사용량", "Today's organization pool usage")}
          aria-valuemin={0}
          aria-valuemax={overview.dailyLimitCredits}
          aria-valuenow={overview.usedTodayCredits}
        >
          <div className="h-full bg-accent" style={{ width: `${dailyPercent}%` }} />
        </div>
        <p className="mt-2 text-sm text-fg-2">
          {overview.monthlyIncludedCredits > 0
            ? bt(
              `구독 포함분은 월 ${format(overview.monthlyIncludedCredits)}크레딧, 발급 후 90일 안에 써요.`,
              `Subscription credits are ${format(overview.monthlyIncludedCredits)} per month and expire 90 days after issue.`,
            )
            : bt(
              "아직 구독 포함분이 없어요. 파일럿 지급이 있으면 잔액에 보여요.",
              "No subscription credits yet. Pilot grants will appear in the balance.",
            )}
        </p>
      </div>

      {error && <p role="alert" className="text-sm text-bad">{error}</p>}
      {notice && <p role="status" className="text-sm text-good">{notice}</p>}

      <div>
        <h4 className="mb-2 text-sm font-bold">
          {canManage
            ? bt("구성원 월 배분 상한", "Member monthly allocation caps")
            : bt("내 월 배분 상한", "My monthly allocation cap")}
        </h4>
        <ul className="space-y-2">
          {overview.allocations
            .filter((allocation) => allocation.role !== "guest")
            .map((allocation) => {
              const editable = canManage
                && (allocation.role === "manager" || allocation.role === "member");
              return (
                <li
                  key={allocation.userId}
                  className="flex flex-wrap items-center gap-2 rounded-lg border border-line p-3"
                >
                  <div className="mr-auto min-w-0">
                    <p className="truncate font-semibold">{memberName(allocation.userId)}</p>
                    <p className="text-xs text-fg-2">
                      {bt(
                        ORGANIZATION_ROLE_LABELS[allocation.role].ko,
                        ORGANIZATION_ROLE_LABELS[allocation.role].en,
                      )}
                      {" · "}
                      {bt(
                        `이번 달 ${format(allocation.usedThisMonth)} 사용`,
                        `${format(allocation.usedThisMonth)} used this month`,
                      )}
                    </p>
                  </div>
                  {allocation.monthlyCap === null ? (
                    <span className="text-sm text-fg-2">{bt("상한 없음", "No cap")}</span>
                  ) : editable ? (
                    <>
                      <label className="sr-only" htmlFor={`pool-cap-${allocation.userId}`}>
                        {bt("월 배분 상한", "Monthly allocation cap")}
                      </label>
                      <input
                        id={`pool-cap-${allocation.userId}`}
                        className={inputClass}
                        type="number"
                        min={0}
                        step={1}
                        inputMode="numeric"
                        value={caps[allocation.userId] ?? ""}
                        onChange={(event) => setCaps((current) => ({
                          ...current,
                          [allocation.userId]: event.target.value,
                        }))}
                      />
                      <button
                        type="button"
                        className={buttonClass}
                        disabled={busyUserId === allocation.userId}
                        onClick={() => void saveCap(allocation.userId)}
                      >
                        {bt("저장", "Save")}
                      </button>
                    </>
                  ) : (
                    <span className="text-sm tabular-nums">
                      {allocation.monthlyCap === 0
                        ? bt("배분 없음", "No allocation")
                        : bt(
                          `월 ${format(allocation.monthlyCap)}까지`,
                          `Up to ${format(allocation.monthlyCap)} / month`,
                        )}
                    </span>
                  )}
                </li>
              );
            })}
        </ul>
        <p className="mt-2 text-sm leading-6 text-fg-2 [word-break:keep-all]">
          {bt(
            "배분은 개인 지갑으로 옮기는 게 아니라 조직 잔액을 쓸 수 있는 월 상한이에요. 대표와 관리자는 상한 없이 조직 일 한도 안에서 써요.",
            "An allocation is a monthly spending cap on the shared balance, not a transfer to a personal wallet. Owners and admins have no cap beyond the daily organization limit.",
          )}
        </p>
      </div>
    </div>
  );
}
