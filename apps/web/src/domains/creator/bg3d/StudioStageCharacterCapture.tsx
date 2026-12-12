"use no memo";
// 호스트 참조가 같아도 인물별 준비 상태와 연결 대상이 달라질 수 있다.
import { Link2, UsersRound } from "lucide-react";
import { useId } from "react";
import type { StudioShared3dCharacterRuntimeStatus } from "../studio-shared-3d-scene-bridge";
import { stageCharacterIssue, type StageCaptureActor } from "./studio-stage-character-readiness";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import type { StudioBg3dSharedStageMutationKind } from "./studio-bg3d-shared-stage-editor-session";

export interface StudioStageCharacterCaptureHost {
  readonly sharedCharacters?: readonly StageCaptureActor[];
  readonly sharedCharacterStatuses?: Readonly<Record<string, StudioShared3dCharacterRuntimeStatus | undefined>>;
  readonly sharedCharacterCaptureElementIds?: readonly string[];
  readonly sharedCharacterUnavailableCount?: number;
  readonly sharedCharacterPreviewOmissionCount?: number;
  readonly includeSharedCharactersInCapture?: boolean;
  readonly targetHasSavedSharedScene?: boolean;
  readonly targetHasLinkedCharacters?: boolean;
  readonly sharedStageMutationKind?: StudioBg3dSharedStageMutationKind;
  readonly selectSharedStageMutation?: (kind: StudioBg3dSharedStageMutationKind) => void;
}

/** 인물 미리보기와 원고에 적용할 인물을 저장 직전에 다시 구별할 수 있게 한다. */
export function StudioStageCharacterCapture({ h, busy }: { h: StudioStageCharacterCaptureHost; busy: boolean }) {
  const bt = useBilingual("StudioStageCharacterCapture");
  const detailsId = useId();
  const cast = h.sharedCharacters ?? [];
  if (typeof h.includeSharedCharactersInCapture !== "boolean") return null;
  const included = h.includeSharedCharactersInCapture;
  const total = cast.length;
  const ids = new Set(cast.map(c => c.elementId));
  const capture = h.sharedCharacterCaptureElementIds ?? [];
  const ready = new Set(capture.filter(id => ids.has(id))).size;
  const mismatched = ids.size !== total || cast.some(c => !c.elementId?.trim()) || ready !== capture.length;
  const issues = cast.flatMap(actor => {
    const issue = stageCharacterIssue(actor, h.sharedCharacterStatuses, bt);
    return issue ? [{ id: actor.elementId, issue }] : [];
  });
  const hasIssue = mismatched || issues.length > 0 || Boolean(h.sharedCharacterUnavailableCount || h.sharedCharacterPreviewOmissionCount);
  if (!total && !(included && (hasIssue || h.targetHasLinkedCharacters))) return null;
  const status = !included ? bt("배경만 출력", "Background only")
    : hasIssue || !total ? bt("출력할 인물 확인 필요", "Check characters before export")
      : ready === total ? bt(`원고 인물 ${total}명 포함`, `${total} linked in output`)
        : bt(`인물 준비 중 ${ready}/${total}`, `Preparing characters ${ready}/${total}`);
  const canChange = total > 0 && h.selectSharedStageMutation && !h.targetHasLinkedCharacters
    && h.sharedStageMutationKind !== "unlink" && h.sharedStageMutationKind !== "relink";
  return (
    <section className="my-2 grid min-w-0 gap-2 rounded-xl border border-line bg-card p-3 text-sm text-fg [word-break:keep-all]"
      aria-label={bt("원고 인물과 배경 출력", "Page characters in output")} data-stage-character-capture={included ? "included" : "excluded"}>
      <div className="flex min-w-0 items-center gap-2 font-semibold" role="status" aria-describedby={hasIssue ? detailsId : undefined}>
        <UsersRound size={16} aria-hidden className="shrink-0 text-accent" />{status}
      </div>
      <div id={detailsId} className="min-w-0 text-xs leading-relaxed text-fg-2 [overflow-wrap:anywhere]">
        {mismatched || !total ? bt("인물 연결이 달라졌어요. 원고의 인물 레이어를 확인한 뒤 배경을 다시 열어 주세요.", "Check the character layers on the page and reopen this scene.")
          : issues.length ? (
            <>
              <p>{issues[0].issue}</p>
              {issues.length > 1 && <details>
                <summary className="min-h-11 cursor-pointer py-3 font-semibold text-fg">
                  {bt(`다른 인물 ${issues.length - 1}명 확인`, `Check other characters (${issues.length - 1})`)}
                </summary>
                <ul className="grid gap-2">{issues.slice(1).map(({ id, issue }) => <li key={id}>{issue}</li>)}</ul>
              </details>}
            </>
          ) : hasIssue ? bt("정밀 편집의 레이어에서 지원하지 않는 외형이나 파일을 확인해 주세요.", "Check unsupported character details in the Layers panel.")
          : !included ? bt("원고 인물을 배경에 연결하면 위치와 방향도 함께 저장돼요.", "Link these characters to save their positions and facing with the background.")
            : cast.map(c => c.label).join(" · ")}
      </div>
      {canChange ? (
        <button type="button" disabled={busy || (!included && hasIssue)} aria-pressed={included} aria-describedby={detailsId}
          className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-line bg-panel px-2 text-xs font-semibold text-fg hover:bg-raised disabled:opacity-60"
          onClick={() => h.selectSharedStageMutation?.(included ? (h.targetHasSavedSharedScene ? "refresh" : "background-only") : "connect")}>
          <Link2 aria-hidden size={15} />
          {included ? bt("배경만 출력하기", "Output background only") : bt("이 배경에 인물 연결", "Link characters to this scene")}
        </button>
      ) : null}
    </section>
  );
}
