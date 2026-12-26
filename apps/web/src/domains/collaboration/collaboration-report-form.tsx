import { ShieldAlert } from "lucide-react";
import { useState } from "react";
import { CollabField, collabButton, collabInput } from "./collaboration-ui";
import type { CollaborationAction } from "./collaboration-application-panel";
import { TUCKED_FOLD } from "@/shared/components/scene/tucked-fold";
import { cn } from "@/shared/lib/utils";
import { collaborationClient } from "@/platform/collaboration-client";

const REPORT_REASON_CHIPS = [
  {
    id: "false-terms",
    label: "허위 조건",
    text: "기재된 보수·일정 등 모집 조건이 실제 안내와 다르거나 허위로 의심됩니다.",
  },
  {
    id: "unpaid-work",
    label: "무상 작업 강요",
    text: "과도한 무상 테스트나 보수 없는 본 작업 수행을 요구하는 공고입니다.",
  },
  {
    id: "rights",
    label: "권리 침해",
    text: "타인의 작품·포트폴리오를 무단 사용하거나 권리 귀속이 부당한 공고입니다.",
  },
  {
    id: "privacy",
    label: "개인정보 노출",
    text: "공개 공고 본문에 연락처·주소 등 민감한 개인정보가 노출되어 있습니다.",
  },
] as const;

export function ReportForm({ id, foldId, busy, act }: { id: string; /** 더보기에서 여는 자리. 닫힌 동안 보이지 않는다. */ foldId?: string; busy: boolean; act: CollaborationAction }) {
  const [reason, setReason] = useState("");
  const [selectedChipId, setSelectedChipId] = useState<string | null>(null);
  return <details id={foldId} className={cn("rounded-2xl border border-line p-5", foldId && TUCKED_FOLD)}>
    <summary className="min-h-11 cursor-pointer text-sm font-semibold text-fg-3"><ShieldAlert className="mr-2 inline" size={16} aria-hidden="true" />문제 공고 신고</summary>
    <form className="mt-4 space-y-4" onSubmit={(event) => {
      event.preventDefault();
      void act(() => collaborationClient.report(id, reason), "운영자 신고 검토 목록에 접수했어요.").then((ok) => {
        if (ok) {
          setReason("");
          setSelectedChipId(null);
        }
      });
    }}>
      <div role="group" aria-label="신고 사유 빠른 선택" className="flex flex-wrap gap-2">
        {REPORT_REASON_CHIPS.map((chip) => {
          const active = selectedChipId === chip.id;
          return (
            <button
              key={chip.id}
              type="button"
              disabled={busy}
              aria-pressed={active}
              onClick={() => {
                setSelectedChipId(chip.id);
                setReason(chip.text);
              }}
              className={cn(
                "inline-flex min-h-11 items-center rounded-full border px-3.5 text-xs font-semibold transition-colors [word-break:keep-all] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-45",
                active
                  ? "border-accent bg-accent text-on-accent"
                  : "border-line bg-card text-fg-2 hover:border-line-strong hover:text-fg",
              )}
            >
              {chip.label}
            </button>
          );
        })}
      </div>
      <CollabField label="신고 사유" hint="허위 조건·무상 작업 강요·권리 침해·개인정보 노출 등 구체적인 사유를 적어 주세요.">
        <textarea
          disabled={busy}
          rows={3}
          minLength={10}
          maxLength={1000}
          required
          className={collabInput}
          value={reason}
          onChange={(event) => {
            const next = event.target.value;
            setReason(next);
            const matching = REPORT_REASON_CHIPS.find((chip) => chip.text === next);
            setSelectedChipId(matching?.id ?? null);
          }}
        />
      </CollabField>
      <button disabled={busy} type="submit" className={collabButton}>운영자에게 신고 보내기</button>
    </form>
  </details>;
}
