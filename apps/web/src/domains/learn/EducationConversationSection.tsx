import { useState } from "react";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { EducationConversationReviewPanel } from "./EducationConversationReviewPanel";
import { useEducationConversationActor } from "./education-conversation-scope";

/** 반 화면에서 사용자가 열었을 때만 민감한 공유 목록을 요청한다. */
export function EducationConversationSection({ classId, rosterRevision = 0 }: {
  readonly classId: string;
  readonly rosterRevision?: number;
}) {
  const actor = useEducationConversationActor();
  const bt = useBilingual("EducationConversationSharing");
  const [openedScope, setOpenedScope] = useState<string | null>(null);
  const scope = `${classId}:${actor}`;
  const open = openedScope === scope;
  return <section className="my-4 rounded-xl border border-line bg-panel p-3 [word-break:keep-all]">
    <button type="button" className={buttonClass({ variant: "outline", className: "min-h-11" })} aria-expanded={open} onClick={() => setOpenedScope(open ? null : scope)}>
      {open ? bt("대화 공유 닫기", "Close conversation sharing") : bt("선택한 대화 검토·철회", "Review or withdraw shared conversations")}
    </button>
    {open ? <EducationConversationReviewPanel key={JSON.stringify([scope, rosterRevision])} classId={classId} actor={actor} /> : null}
  </section>;
}
