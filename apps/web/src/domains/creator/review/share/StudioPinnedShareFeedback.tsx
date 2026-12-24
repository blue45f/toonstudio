import { useMemo, useRef, useState } from "react";
import type { PinnedShareOwnerView } from "@toonstudio/studio-project-model/pinned-review-share";

import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { StudioReviewImageViewport } from "../../virtual-space/StudioReviewImageViewport";
import { StudioReviewImage } from "../../virtual-space/StudioPinnedReviewPreview";
import { useStudioPinnedReviewPreviews } from "../../virtual-space/use-studio-pinned-review-previews";
import { pinnedFeedbackByPage, pinnedSpotFocus, type PinnedFeedbackNote, type PinnedFeedbackPage, type PinnedSpotFocus } from "./pinned-feedback-notes";
import { PinnedFeedbackList, PinnedFeedbackPins } from "./PinnedFeedbackNotes";

type Subject = PinnedShareOwnerView["input"]["subject"];
/** 그림을 펼친 페이지와 고른 의견. 그림 위의 번호를 누르면 이미 보이는 자리라 그림을 옮기지 않는다. */
interface Selection {
  readonly ordinal: number;
  readonly noteId: string | null;
  readonly focus?: PinnedSpotFocus;
}

const ignoreRevocation = () => undefined;
/** 이 페이지부터 읽는 커서. 서버는 «앞 페이지의 번호와 지문»보다 뒤에 있는 그림을 돌려준다. */
const cursorBefore = (ordinal: number) => ordinal > 0 ? `${ordinal - 1}.${"f".repeat(64)}` : null;

function SharedPagePicture({ subject: initialSubject, page, selection, onSelect }: {
  readonly subject: Subject;
  readonly page: PinnedFeedbackPage;
  readonly selection: Selection;
  readonly onSelect: (note: PinnedFeedbackNote) => void;
}) {
  const bt = useBilingual("StudioPinnedShareFeedback");
  // 공유가 고정한 판은 바뀌지 않는다. 목록을 다시 읽을 때마다 그림을 새로 받지 않는다.
  const [subject] = useState(initialSubject);
  const { result, refresh } = useStudioPinnedReviewPreviews(subject, ignoreRevocation, cursorBefore(page.ordinal));
  const [loaded, setLoaded] = useState<{ readonly width: number; readonly height: number } | null>(null);
  const number = page.ordinal + 1;
  if (!result) return <p role="status" className="py-3 text-sm text-fg-3">{bt("그때 공유한 페이지 그림을 불러오는 중…", "Loading the page as it was shared…")}</p>;
  const preview = result.ok ? result.previews.find((item) => item.ordinal === page.ordinal) : undefined;
  if (!preview) {
    return <div role="alert" className="flex flex-wrap items-center gap-2 py-2 text-sm text-fg-2">
      <span>{bt("페이지 그림을 불러오지 못했어요. 글은 아래에서 볼 수 있어요.", "Could not load the page. The comments are below.")}</span>
      <button type="button" className="min-h-11 rounded-lg border border-line px-3 text-sm" onClick={refresh}>{bt("그림 다시 불러오기", "Load picture again")}</button>
    </div>;
  }
  // 위치 정보가 없는 옛 검수본은 그림을 받은 뒤에야 비율을 안다. 그 전에는 긴 원고로 본다.
  const known = preview.mapping.status === "mapped"
    ? { width: preview.mapping.page.renderWidth, height: preview.mapping.page.renderHeight }
    : loaded;
  const size = known ?? { width: 1, height: 3 };
  // 비율을 알기 전에 옮기면 그림이 펴진 뒤 다른 자리를 가리킨다.
  return <StudioReviewImageViewport pictureFirst renderWidth={size.width} renderHeight={size.height} focusPoint={known ? selection.focus : undefined}
    label={formatI18nTemplate(bt("{n}페이지에 찍은 자리", "Marked spots on page {n}"), { n: number })}>
    <div className="relative" onLoadCapture={(event) => {
      const image = event.target;
      if (image instanceof HTMLImageElement && image.naturalWidth > 0) setLoaded({ width: image.naturalWidth, height: image.naturalHeight });
    }}>
      <StudioReviewImage preview={preview} className="block h-auto w-full" figureClassName="m-0"
        label={formatI18nTemplate(bt("{n}페이지 그림", "Page {n}"), { n: number })} />
      <PinnedFeedbackPins notes={page.notes} activeId={selection.noteId} onSelect={onSelect} />
    </div>
  </StudioReviewImageViewport>;
}

/** 공유 하나로 받은 의견. 페이지별로 묶고, 찍은 자리는 그때 공유한 그림 위에 번호로 보인다. */
export function StudioPinnedShareFeedback({ share, defaultOpen }: {
  readonly share: PinnedShareOwnerView;
  /** 아직 쓰는 링크는 펼쳐 두고, 끝난 링크는 수만 보인다. */
  readonly defaultOpen: boolean;
}) {
  const bt = useBilingual("StudioPinnedShareFeedback");
  const pages = useMemo(() => pinnedFeedbackByPage(share.feedback), [share.feedback]);
  const [selection, setSelection] = useState<Selection | null>(null);
  const spotRequest = useRef(0);
  if (pages.length === 0) return null;
  const showSpot = (ordinal: number, note: PinnedFeedbackNote) => {
    spotRequest.current += 1;
    setSelection({ ordinal, noteId: note.id, focus: pinnedSpotFocus(note, spotRequest.current) });
  };
  return <details open={defaultOpen} className="mt-3 border-t border-line pt-1">
    <summary className="min-h-11 cursor-pointer py-2.5 text-sm font-semibold">{formatI18nTemplate(bt("의견 {n}개", "Comments ({n})"), { n: share.feedback.length })}</summary>
    <p className="m-0 text-xs text-fg-3">{bt("링크를 연 사람이 직접 적은 이름과 글이에요.", "Names and comments are typed by whoever opened the link.")}</p>
    {pages.map((page) => {
      const label = formatI18nTemplate(bt("{n}페이지 의견", "Comments on page {n}"), { n: page.ordinal + 1 });
      const shown = selection?.ordinal === page.ordinal ? selection : null;
      return <div key={page.ordinal} role="group" aria-label={label} className="mt-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="m-0 text-sm font-semibold text-fg">{label} <span className="tabular-nums text-fg-3">{page.notes.length}</span></p>
          <button type="button" aria-expanded={shown !== null} className="min-h-11 rounded-lg border border-line px-3 text-sm"
            onClick={() => setSelection(shown ? null : { ordinal: page.ordinal, noteId: null })}>
            {shown ? bt("그림 접기", "Hide picture") : bt("그림에서 보기", "Show on page")}
          </button>
        </div>
        {shown ? <SharedPagePicture subject={share.input.subject} page={page} selection={shown} onSelect={(note) => setSelection({ ...shown, noteId: note.id })} /> : null}
        <PinnedFeedbackList notes={page.notes} activeId={shown?.noteId} onSelect={(note) => showSpot(page.ordinal, note)} />
      </div>;
    })}
  </details>;
}
