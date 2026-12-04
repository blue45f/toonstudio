import { Check, Link2, X } from "lucide-react";
import { useState } from "react";

import { COLLABORATION_MODES, COLLABORATION_PAY, COLLABORATION_STATUS } from "../../../../../packages/core/src/collaboration";
import { collaborationRoleBilingualLabel } from "../creator/public/production-labels";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

const SCOPE = "domains.collaboration.CollaborationBoardPage";

const TYPE_LABELS: Record<string, { readonly ko: string; readonly en: string }> = {
  team: { ko: "팀원 모집", en: "Hire teammates" },
  commission: { ko: "작업 의뢰", en: "Commission work" },
  available: { ko: "작업자 홍보", en: "Promote yourself" },
};

const EN_VALUE_LABELS: Record<string, string> = {
  "유료": "Paid",
  "금액 협의": "Negotiable",
  "수익 배분": "Revenue share",
  "자율 무보수 협업": "Unpaid volunteer collab",
  "원격": "Remote",
  "대면": "On-site",
  "혼합": "Hybrid",
  "모집 중": "Open",
  "진행 중": "In progress",
  "마감": "Closed",
};

export interface CollaborationActiveFilterBarProps {
  readonly params: URLSearchParams;
  readonly view: string;
  readonly onClearFilter: (key: string) => void;
}

export function CollaborationActiveFilterBar({
  params,
  view,
  onClearFilter,
}: CollaborationActiveFilterBarProps) {
  const bt = useBilingual(SCOPE);
  const [copiedState, setCopiedState] = useState<"idle" | "copied" | "unsupported">("idle");

  const type = params.get("type") || "all";
  const activeRole = params.get("role") || "all";
  const chips: { readonly key: string; readonly label: string }[] = [];

  if (type !== "all") {
    const matched = TYPE_LABELS[type];
    chips.push({ key: "type", label: matched ? bt(matched.ko, matched.en) : type });
  }
  if (activeRole !== "all") {
    const roleLabel = collaborationRoleBilingualLabel(activeRole);
    chips.push({ key: "role", label: roleLabel ? bt(roleLabel.ko, roleLabel.en) : activeRole });
  }
  const activePay = params.get("payType");
  if (activePay && activePay !== "all") {
    const koPay = (COLLABORATION_PAY as Record<string, string>)[activePay] ?? activePay;
    chips.push({ key: "payType", label: bt(koPay, EN_VALUE_LABELS[koPay] ?? koPay) });
  }
  const activeMode = params.get("workMode");
  if (activeMode && activeMode !== "all") {
    const koMode = (COLLABORATION_MODES as Record<string, string>)[activeMode] ?? activeMode;
    chips.push({ key: "workMode", label: bt(koMode, EN_VALUE_LABELS[koMode] ?? koMode) });
  }
  const activeStatus = params.get("status");
  if (activeStatus && activeStatus !== "all" && !(view === "all" && activeStatus === "open")) {
    const koStatus = (COLLABORATION_STATUS as Record<string, string>)[activeStatus] ?? activeStatus;
    chips.push({ key: "status", label: bt(koStatus, EN_VALUE_LABELS[koStatus] ?? koStatus) });
  }
  const activeQuery = params.get("q")?.trim();
  if (activeQuery) {
    chips.push({ key: "q", label: bt(`검색: ${activeQuery}`, `Query: ${activeQuery}`) });
  }

  if (chips.length === 0) return null;

  async function handleCopyLink() {
    const origin = typeof window !== "undefined" ? window.location.origin : "https://www.toonstudio.cloud";
    const qs = params.toString();
    const targetUrl = qs ? `${origin}/collaborate?${qs}` : `${origin}/collaborate`;
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(targetUrl);
        setCopiedState("copied");
        return;
      } catch {
        setCopiedState("unsupported");
        return;
      }
    }
    setCopiedState("unsupported");
  }

  return (
    <div
      data-testid="collab-active-filter-bar"
      className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-panel/70 px-3 py-2"
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-semibold text-fg-3 [word-break:keep-all]">
          {bt("적용된 조건", "Active filters")}
        </span>
        {chips.map((chip) => (
          <button
            key={chip.key}
            type="button"
            data-testid={`collab-clear-chip-${chip.key}`}
            aria-label={bt(`${chip.label} 조건 해제`, `Clear ${chip.label} filter`)}
            onClick={() => {
              setCopiedState("idle");
              onClearFilter(chip.key);
            }}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-accent/50 bg-accent/10 px-3 py-2 text-xs font-semibold text-accent transition-colors hover:border-accent [word-break:keep-all]"
          >
            <span>{chip.label}</span>
            <X size={13} aria-hidden="true" />
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          data-testid="collab-copy-filter-link"
          onClick={() => void handleCopyLink()}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-canvas px-3 py-2 text-xs font-semibold text-fg-2 transition-colors hover:border-accent/50 hover:text-fg [word-break:keep-all]"
        >
          {copiedState === "copied" ? <Check size={14} aria-hidden="true" /> : <Link2 size={14} aria-hidden="true" />}
          {copiedState === "copied"
            ? bt("조건 링크 복사됨", "Filtered link copied")
            : bt("조건 링크 복사", "Copy filtered link")}
        </button>
        {copiedState !== "idle" ? (
          <span role="status" data-testid="collab-copy-filter-status" className="text-xs text-fg-2 [word-break:keep-all]">
            {copiedState === "copied"
              ? bt("현재 검색 조건 주소를 복사했어요.", "Copied current filter URL.")
              : bt("주소창 URL을 직접 복사해 공유하세요.", "Copy the browser URL directly.")}
          </span>
        ) : null}
      </div>
    </div>
  );
}
