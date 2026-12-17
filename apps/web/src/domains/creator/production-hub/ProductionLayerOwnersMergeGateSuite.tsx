import { CheckCircle2, GitMerge, Lock, RefreshCw, ShieldAlert } from "lucide-react";
import { useId, useMemo, useState } from "react";

import { LockGatePipelineSvg } from "../components/StudioWorkflowVisualDiagrams";

import {
  approveAndPassLayerOwnerRule,
  DEFAULT_LAYER_OWNER_RULES,
  evaluateLayerOwnersMergeGate,
  isRuleMergeable,
  pushNewLayerRevisionWithStaleDismissal,
  type LayerOwnerRule,
} from "./production-layer-owners-merge-gate-model";
import { ProductionPill, ProductionSectionCard } from "./production-ui";
import { ProductionLayerMergeBriefPerspectivesCard } from "./ProductionLayerMergeBriefPerspectivesCard";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

export function ProductionLayerOwnersMergeGateSuite() {
  const bt = useBilingual("domains.creator.production.handoff.layerOwnersMergeGate");
  const tableCaptionId = useId();
  const revisionInputId = useId();
  const revisionHelpId = useId();

  const [rules, setRules] = useState<readonly LayerOwnerRule[]>(DEFAULT_LAYER_OWNER_RULES);
  const [selectedRuleId, setSelectedRuleId] = useState<string>("owner-rule-color");
  const [revisionInput, setRevisionInput] = useState<string>("rev_99f1a04");

  const summary = useMemo(() => evaluateLayerOwnersMergeGate(rules), [rules]);

  function handlePushRevision(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!revisionInput.trim()) return;
    setRules((prev) => pushNewLayerRevisionWithStaleDismissal(prev, selectedRuleId, revisionInput));
    setRevisionInput("");
  }

  return (
    <ProductionSectionCard
      title={bt(
        "파트별 필수 승인 · 최종 합본 잠금",
        "Part-by-Part Required Approvals · Final Merge Lock",
      )}
      description={bt(
        "레이어 작업 종류별 담당 팀 승인을 확인하고, 새 수정본이 올라오면 이전 승인을 자동 초기화하며, 연결된 공용 소재 현황과 잠금 상태를 한곳에서 관리해요.",
        "Checks team sign-offs by layer type, resets prior approvals on new edits, and manages linked asset checks and edit locking in one place.",
      )}
      action={
        <ProductionPill tone={summary.protectedBranchReady ? "success" : "warning"}>
          {summary.protectedBranchReady
            ? bt("최종 합본 잠금 가능", "Ready for Final Merge Lock")
            : bt(
                `합본 대기 (${summary.blockedRuleCount}개 파트 승인 필요)`,
                `Waiting (${summary.blockedRuleCount} part approvals pending)`,
              )}
        </ProductionPill>
      }
    >
      <div className="mb-3 rounded-xl border border-line bg-panel px-3 py-2">
        <LockGatePipelineSvg allCleared={summary.protectedBranchReady} />
      </div>
      <div className="grid gap-3 sm:grid-cols-4">
        <div className="rounded-xl border border-line bg-panel p-3 text-xs">
          <p className="text-fg-3">{bt("파트 승인 규칙 충족", "Satisfied Part Rules")}</p>
          <p className="mt-1 text-base font-bold text-fg tabular-nums">
            {summary.mergeableRuleCount} / {summary.totalRules}
          </p>
        </div>
        <div className="rounded-xl border border-line bg-panel p-3 text-xs">
          <p className="text-fg-3">{bt("연결된 공용 3D·브러시 소재", "Linked Shared Assets")}</p>
          <p className="mt-1 text-base font-bold text-fg tabular-nums">
            {bt(
              `${summary.totalLinkedAssets}개 표준 소재`,
              `${summary.totalLinkedAssets} linked assets`,
            )}
          </p>
        </div>
        <div className="rounded-xl border border-line bg-panel p-3 text-xs">
          <p className="text-fg-3">
            {bt("재수정으로 초기화된 승인", "Reset Prior Approvals")}
          </p>
          <p className="mt-1 text-base font-bold text-fg tabular-nums">
            {bt(`${summary.staleDismissedTotal}건`, `${summary.staleDismissedTotal} reset`)}
          </p>
        </div>
        <div className="rounded-xl border border-line bg-panel p-3 text-xs">
          <p className="text-fg-3">{bt("마스터 원고 최종 잠금", "Master Episode Lock")}</p>
          <p className="mt-1 flex items-center gap-1.5 text-sm font-bold text-fg">
            {summary.protectedBranchReady ? (
              <>
                <GitMerge size={15} className="text-good" aria-hidden="true" />
                <span>{bt("합본 확정 가능", "Ready to Combine")}</span>
              </>
            ) : (
              <>
                <ShieldAlert size={15} className="text-warn" aria-hidden="true" />
                <span>{bt("승인 완료 전 잠금 유지", "Locked Until Approved")}</span>
              </>
            )}
          </p>
        </div>
      </div>

      <ProductionLayerMergeBriefPerspectivesCard
        rules={rules}
        summary={summary}
        onApproveBlockedRule={(ruleId) =>
          setRules((prev) => approveAndPassLayerOwnerRule(prev, ruleId))
        }
      />

      {/* 반응형 LAYEROWNERS & Airtable Rollup 테이블 (modern-web-guidance: responsive-table) */}
      <div
        // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- Modern Web Guidance responsive-table keyboard scrollable region
        tabIndex={0}
        role="region"
        aria-labelledby={tableCaptionId}
        className="mt-4 max-w-full overflow-x-auto rounded-xl border border-line"
      >
        <table className="w-full border-separate border-spacing-0 text-left text-xs">
          <caption id={tableCaptionId} className="sr-only">
            {bt(
              "파트별 필수 승인, 규격 검사, 연결된 공용 소재 및 합본 잠금 현황 표",
              "Part approvals, status checks, linked shared assets, and final lock table",
            )}
          </caption>
          <thead className="sticky top-0 z-10 bg-raised text-fg-2">
            <tr>
              <th scope="col" className="border-b border-line px-3 py-2.5 font-semibold">
                {bt("작업 파트 · 파일 범위", "Work Part & File Scope")}
              </th>
              <th scope="col" className="border-b border-line px-3 py-2.5 font-semibold">
                {bt("담당 승인 팀", "Approval Team")}
              </th>
              <th scope="col" className="border-b border-line px-3 py-2.5 font-semibold">
                {bt("승인 인원 확인", "Approvals")}
              </th>
              <th scope="col" className="border-b border-line px-3 py-2.5 font-semibold">
                {bt("연결된 공용 소재", "Linked Shared Assets")}
              </th>
              <th scope="col" className="border-b border-line px-3 py-2.5 font-semibold">
                {bt("600dpi, sRGB, 명명 체크", "Status Checks")}
              </th>
              <th scope="col" className="border-b border-line px-3 py-2.5 font-semibold">
                {bt("필드 잠금 / 액션", "Field Lock / Action")}
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line bg-panel">
            {rules.map((rule) => {
              const mergeable = isRuleMergeable(rule);
              return (
                <tr key={rule.id}>
                  <th
                    scope="row"
                    className="sticky left-0 z-[1] bg-panel px-3 py-2.5 font-semibold text-fg"
                  >
                    <div>{bt(rule.stageLabelKo, rule.stageLabelEn)}</div>
                    <code className="mt-0.5 block font-mono text-xs text-fg-3">
                      {rule.pattern} ({rule.latestRevisionHash})
                    </code>
                  </th>
                  <td className="px-3 py-2.5 font-mono text-fg-2">{rule.ownerGroup}</td>
                  <td className="px-3 py-2.5 text-fg-2 tabular-nums">
                    <span className="font-bold text-fg">
                      {rule.currentApprovals} / {rule.requiredApprovals}
                    </span>
                    {rule.staleDismissedCount > 0 ? (
                      <span className="ml-1.5 text-xs text-warn">
                        (
                        {bt(
                          `Stale 무효화 ${rule.staleDismissedCount}건`,
                          `${rule.staleDismissedCount} stale dismissed`,
                        )}
                        )
                      </span>
                    ) : null}
                  </td>
                  <td className="px-3 py-2.5">
                    <div className="flex flex-wrap gap-1">
                      {rule.linkedAssetIds.map((assetId) => (
                        <span
                          key={assetId}
                          className="rounded-md border border-line bg-card px-1.5 py-0.5 font-mono text-xs text-fg-2"
                        >
                          {assetId}
                        </span>
                      ))}
                    </div>
                  </td>
                  <td className="px-3 py-2.5">
                    <ProductionPill tone={mergeable ? "success" : "warning"}>
                      {mergeable
                        ? bt("3대 규격 통과", "All 3 Checks Passed")
                        : bt("검수·규격 대기", "Checks Pending")}
                    </ProductionPill>
                  </td>
                  <td className="px-3 py-2.5">
                    {mergeable ? (
                      <span className="inline-flex items-center gap-1 font-semibold text-good">
                        <Lock size={13} aria-hidden="true" />
                        {bt("승인 잠금 완료", "Approved & Locked")}
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() =>
                          setRules((prev) => approveAndPassLayerOwnerRule(prev, rule.id))
                        }
                        className="inline-flex items-center gap-1 rounded-lg border border-accent/40 bg-accent/10 px-2.5 py-1 font-semibold text-fg hover:bg-accent/20"
                      >
                        <CheckCircle2 size={13} aria-hidden="true" />
                        {bt("파트 승인 및 규격 통과", "Approve & Pass Checks")}
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* 신규 레이어 리비전 푸시 시 Stale 승인 자동 무효화 시뮬레이터 (modern-web-guidance: forms) */}
      <form
        onSubmit={handlePushRevision}
        className="mt-4 rounded-xl border border-line bg-panel p-3.5 text-xs"
      >
        <fieldset className="space-y-3">
          <legend className="font-bold text-fg">
            {bt(
              "새 작업본 등록 시 이전 승인 자동 초기화 테스트",
              "Simulate Approval Reset on New Layer Edit",
            )}
          </legend>
          <div className="flex flex-wrap gap-3">
            {rules.map((rule) => (
              <label
                key={rule.id}
                className="min-h-11 inline-flex cursor-pointer items-center gap-1.5 text-fg-2"
              >
                <input
                  type="radio"
                  name="target_layer_owner_rule"
                  value={rule.id}
                  checked={selectedRuleId === rule.id}
                  onChange={() => setSelectedRuleId(rule.id)}
                />
                <span>{bt(rule.stageLabelKo, rule.stageLabelEn)}</span>
              </label>
            ))}
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <div className="min-w-[220px] flex-1">
              <label htmlFor={revisionInputId} className="block font-semibold text-fg-2">
                {bt("새 작업본 식별 번호", "New Edit ID")}
              </label>
              <input
                id={revisionInputId}
                name="revision_hash"
                type="text"
                required
                value={revisionInput}
                onChange={(e) => setRevisionInput(e.target.value)}
                aria-describedby={revisionHelpId}
                autoCorrect="off"
                autoCapitalize="off"
                spellCheck={false}
                placeholder="rev_99f1a04"
                className="min-h-11 mt-1 w-full rounded-lg border border-line bg-card px-2.5 py-1.5 font-mono text-xs text-fg"
              />
              <span id={revisionHelpId} className="mt-0.5 block text-xs text-fg-3">
                {bt(
                  "새 수정본을 올리면 기존 승인이 0건으로 초기화되고 잠금이 풀려 재검수해요.",
                  "Registering a new edit resets existing approvals to 0 and unlocks the fields for re-review.",
                )}
              </span>
            </div>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-raised px-3 py-2 font-semibold text-fg hover:bg-card"
            >
              <RefreshCw size={13} aria-hidden="true" />
              {bt("새 작업본 등록 (이전 승인 초기화)", "Register Edit (Reset Approvals)")}
            </button>
          </div>
        </fieldset>
      </form>
    </ProductionSectionCard>
  );
}
