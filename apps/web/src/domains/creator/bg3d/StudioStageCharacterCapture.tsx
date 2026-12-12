import { Link2, UsersRound } from "lucide-react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import type { StudioBg3dSharedStageMutationKind } from "./studio-bg3d-shared-stage-editor-session";

export interface StudioStageCharacterCaptureHost {
  readonly sharedCharacters?: readonly { readonly elementId: string; readonly label: string }[];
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
  const cast = h.sharedCharacters ?? [];
  if (typeof h.includeSharedCharactersInCapture !== "boolean") return null;
  const included = h.includeSharedCharactersInCapture;
  const total = cast.length;
  const ids = new Set(cast.map(c => c.elementId));
  const capture = h.sharedCharacterCaptureElementIds ?? [];
  const ready = new Set(capture.filter(id => ids.has(id))).size;
  const mismatched = ids.size !== total || cast.some(c => !c.elementId?.trim()) || ready !== capture.length;
  const hasIssue = mismatched || Boolean(h.sharedCharacterUnavailableCount || h.sharedCharacterPreviewOmissionCount);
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
      <div className="flex min-w-0 items-center gap-2 font-semibold" role="status">
        <UsersRound size={16} aria-hidden className="shrink-0 text-accent" />{status}
      </div>
      <p className="break-words text-xs leading-relaxed text-fg-2">
        {!included ? bt("원고 인물을 배경에 연결하면 위치와 방향도 함께 저장돼요.", "Link these characters to save their positions and facing with the background.")
          : mismatched || !total ? bt("인물 연결이 달라졌어요. 원고의 인물 레이어를 확인한 뒤 배경을 다시 열어 주세요.", "Check the character layers on the page and reopen this scene.")
          : hasIssue ? bt("정밀 편집의 레이어에서 지원하지 않는 외형이나 파일을 확인해 주세요.", "Check unsupported character details in the Layers panel.")
            : cast.map(c => c.label).join(" · ")}
      </p>
      {canChange ? (
        <button type="button" disabled={busy || (!included && mismatched)} aria-pressed={included}
          className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-line bg-panel px-2 text-xs font-semibold text-fg hover:bg-raised disabled:opacity-60"
          onClick={() => h.selectSharedStageMutation?.(included ? (h.targetHasSavedSharedScene ? "refresh" : "background-only") : "connect")}>
          <Link2 aria-hidden size={15} />
          {included ? bt("배경만 출력하기", "Output background only") : bt("이 배경에 인물 연결", "Link characters to this scene")}
        </button>
      ) : null}
    </section>
  );
}
