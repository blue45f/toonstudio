import { Send } from "lucide-react";
import { frozenStatus2Text } from "../status-i18n/studio-collaboration-publish-status-i18n";
import { StudioPublishingHandoffLocalBadge } from "./StudioPublishingPersistenceStatus";

interface StudioPublishingHandoffReceivedProps {
  handoff: { pageCount: number; draftChoice?: "include" | "exclude"; sourceWorkId: string | null };
  loggedIn: boolean;
}

export function StudioPublishingHandoffReceived({ handoff, loggedIn }: StudioPublishingHandoffReceivedProps) {
  return (
    <div
      data-studio-publish-handoff-loaded="true"
      className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-accent/35 bg-accent/8 px-3 py-3"
      role="status"
      aria-live="polite"
    >
      <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-accent/15 text-accent">
        <Send size={16} aria-hidden />
      </span>
      <span className="min-w-0 flex-1">
        <strong className="block text-sm text-fg">{frozenStatus2Text("studio.frozenStatus2.pub.handoffReceived", { count: handoff.pageCount }, "편집기 원고 {count}페이지를 받았어요")}</strong>
        <span className="mt-0.5 block text-xs leading-relaxed text-fg-2">{frozenStatus2Text("studio.frozenStatus2.pub.handoffReceivedDetail", "제목과 페이지 순서를 유지했어요. 서버 저장이 완료되면 로컬 인계본을 자동 정리하며, 저장하지 않아도 24시간 뒤 만료돼요.")}</span>
      </span>
      {handoff.draftChoice === "exclude" ? (
        <p className="text-xs leading-relaxed text-fg-2">
          공개 및 리믹스에는 초안을 뺀 이미지 페이지만 제공돼요. 소유자와 팀의 편집 원본은 유지돼요.
        </p>
      ) : null}
      <StudioPublishingHandoffLocalBadge loggedIn={loggedIn} />
      {handoff.sourceWorkId ? (
        <span className="max-w-full truncate rounded-full border border-line bg-card/70 px-2.5 py-1 font-mono text-xs text-fg-3">
          {handoff.sourceWorkId}
        </span>
      ) : null}
    </div>
  );
}
