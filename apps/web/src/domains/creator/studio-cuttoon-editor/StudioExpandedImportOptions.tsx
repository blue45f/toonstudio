import { Brush, FileUp } from "lucide-react";
import { useId, useLayoutEffect, useRef, type RefObject } from "react";

import { ActionIcon } from "@/shared/components/icons/ActionIcon";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { useStudioExpandedToolLiveNotice } from "./use-studio-expanded-tool-live-notice";

type ImportTarget = {
  readonly input: RefObject<HTMLInputElement | null>;
  readonly disabled: boolean;
};

export type StudioExpandedImportTargets = {
  readonly artwork: ImportTarget;
  readonly brushes: ImportTarget;
};

type PickerKind = keyof StudioExpandedImportTargets;

interface PendingPicker {
  readonly kind: PickerKind;
  readonly input: HTMLInputElement;
  readonly cancel: () => void;
  onCloseDrawer: (() => void) | undefined;
}

function ready(target: ImportTarget | undefined, input: HTMLInputElement): boolean {
  return target?.input.current === input && !target.disabled && input.isConnected
    && input.type === "file" && !input.matches(":disabled");
}

const ACTION = "flex min-h-11 w-full min-w-0 items-center gap-2 rounded-lg border border-accent/40 bg-accent/10 px-3 py-2 text-start text-sm font-semibold text-fg enabled:hover:bg-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:border-line disabled:bg-panel disabled:text-fg-2";

export function StudioExpandedImportOptions({ targets, onCloseDrawer }: {
  readonly targets?: StudioExpandedImportTargets | undefined;
  readonly onCloseDrawer?: (() => void) | undefined;
}) {
  const bt = useBilingual("StudioExpandedImportOptions");
  const id = useId();
  const { notice, announce, show } = useStudioExpandedToolLiveNotice();
  const pending = useRef<PendingPicker | null>(null);

  useLayoutEffect(() => () => pending.current?.cancel(), []);
  useLayoutEffect(() => {
    const request = pending.current;
    if (!request) return;
    if (!ready(targets?.[request.kind], request.input)) request.cancel();
    else request.onCloseDrawer = onCloseDrawer;
  });

  function choose(kind: PickerKind) {
    pending.current?.cancel();
    const target = targets?.[kind];
    const input = target?.input.current;
    if (!input || !ready(target, input)) {
      announce(bt("지금은 파일을 선택할 수 없어요. 잠시 후 다시 시도하세요.", "File selection is unavailable. Try again in a moment."));
      return;
    }
    show("");

    // 편집기가 change에서 입력을 비우기 전에 선택만 확인한다. 파일 처리와 결과 안내는 편집기가 맡는다.
    const cancel = () => {
      input.removeEventListener("change", changed, true);
      input.removeEventListener("cancel", cancel, true);
      pending.current = null;
    };
    const changed = () => {
      const request = pending.current;
      cancel();
      if (input.files?.length && ready(target, input)) request?.onCloseDrawer?.();
    };
    pending.current = { kind, input, cancel, onCloseDrawer };
    input.addEventListener("change", changed, true);
    input.addEventListener("cancel", cancel, true);
    try {
      input.click();
    } catch {
      cancel();
      announce(bt("파일 선택창을 열지 못했어요. 다시 시도하세요.", "Could not open the file picker. Try again."));
    }
  }

  return (
    <section
      aria-label={bt("원고와 브러시 가져오기", "Import artwork and brushes")}
      className="min-w-0 space-y-3 rounded-xl border border-line bg-card p-3 text-xs leading-relaxed text-fg-2 [overflow-wrap:anywhere] [word-break:keep-all]"
    >
      {targets ? (
        <>
          <div className="space-y-1.5">
            <button type="button" className={ACTION} disabled={targets.artwork.disabled}
              aria-describedby={id + "-artwork"} onClick={() => choose("artwork")}>
              <ActionIcon icon={FileUp} glyph="import" size={24} className="shrink-0" />
              <span className="min-w-0">{bt("CLIP·CMC 원고 선택", "Choose CLIP or CMC artwork")}</span>
            </button>
            <p id={id + "-artwork"}>
              {bt("여러 쪽은 .cmc 파일과 그 폴더의 .clip 파일을 모두 고르세요. 일부 효과는 이미지로 바뀌니 원본은 따로 보관하세요.",
                "For multiple pages, select the .cmc file and all .clip files in its folder. Some effects become images. Keep the original files separately.")}
              {targets.artwork.disabled && <strong className="block">{bt("다른 파일을 가져오는 중이거나 원고가 잠겨 있어요.", "Another import is in progress or the document is locked.")}</strong>}
            </p>
          </div>
          <div className="space-y-1.5">
            <button type="button" className={ACTION} disabled={targets.brushes.disabled}
              aria-describedby={id + "-brushes"} onClick={() => choose("brushes")}>
              <ActionIcon icon={Brush} glyph="brush" size={24} className="shrink-0" />
              <span className="min-w-0">{bt("SUT·SUTG 브러시 추가", "Add SUT or SUTG brushes")}</span>
            </button>
            <p id={id + "-brushes"}>
              {bt("파일을 고르면 지원하는 브러시만 ‘내 브러시’에 추가돼요. 일부 설정은 달라질 수 있어요.",
                "Choosing a file adds supported brushes to My Brushes. Some settings may differ.")}
              {targets.brushes.disabled && <strong className="block">{bt("브러시를 가져오는 중이에요.", "A brush import is in progress.")}</strong>}
            </p>
          </div>
          <p role="status" className={notice ? "text-fg" : "sr-only"}>{notice}</p>
        </>
      ) : (
        <p>{bt("원고 편집기의 ‘파일’ 메뉴에서 CLIP 원고를, ‘그리기’ 메뉴의 ‘브러시 가져오기’에서 SUT 파일을 선택하세요.",
          "In the editor, use File to import CLIP artwork or Drawing → Import brushes to add SUT files.")}</p>
      )}
      <p className="border-t border-line pt-2">{bt("아래 글꼴 설정은 예시예요. .cxs 파일 가져오기는 지원하지 않아요.",
        "The font settings below are an example. Importing .cxs files is not supported.")}</p>
    </section>
  );
}
