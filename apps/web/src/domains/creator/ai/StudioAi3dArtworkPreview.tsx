import { useLayoutEffect, useRef, useState } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { PhotoPreview } from "./StudioAi3dPhotoInputs";

interface ArtworkPreviewProps {
  readonly file: File;
  readonly onRemove?: (() => void) | undefined;
  readonly onLoad?: () => void;
  readonly busy?: boolean;
  readonly onReview?: (() => void) | undefined;
  readonly onError?: () => void;
}

/** AI 창 안에서 원화가 먼저 보이게 한다. 생성 요청은 기존 실행 버튼만 맡는다. */
export function StudioAi3dArtworkPreview({ file, busy, onRemove, onReview, onLoad, onError }: ArtworkPreviewProps) {
  const t = useBilingual("StudioAi3dArtworkPreview");
  const panel = useRef<HTMLElement>(null);
  const [failed, setFailed] = useState(false);
  const title = t("선택한 원화", "Selected artwork");
  useLayoutEffect(() => {
    setFailed(false);
    panel.current?.focus({ preventScroll: true });
    panel.current?.scrollIntoView?.({ block: "start" });
  }, [file]);
  return (
    <section ref={panel} tabIndex={-1} aria-label={title}
      className="grid min-w-0 gap-2 rounded-xl border border-accent/40 bg-accent-soft/30 p-3 text-xs leading-5 text-fg [word-break:keep-all] focus-visible:outline-2 focus-visible:outline-accent">
      <strong className="[overflow-wrap:anywhere]">{title} · {file.name}</strong>
      {!failed ? <PhotoPreview file={file} onLoad={onLoad} alt={t("3D 생성에 사용할 원화", "Artwork for 3D generation")}
        onError={() => { setFailed(true); onError?.(); }} />
        : <p role="alert">{t("원화를 표시하지 못했어요. 다른 이미지를 골라 주세요.", "Could not display this artwork. Choose another image.")}</p>}
      <p>{t("‘원화 보내고 3D 생성 시작’을 누르면 이 그림을 선택한 서비스에 보내요. 사용료가 들 수 있어요.",
        "Choose “Send artwork and start 3D generation” to send this image to the selected service. Charges may apply.")}</p>
      <div className="flex flex-wrap gap-2">
        {onRemove && <button type="button" disabled={busy} onClick={onRemove}
          className="min-h-11 min-w-11 flex-1 rounded-lg border border-line bg-panel px-3 font-semibold disabled:opacity-50">
          {t("원화 빼기", "Remove artwork")}
        </button>}
        {onReview && !failed && <button type="button" onClick={onReview}
          className="min-h-11 min-w-11 flex-1 rounded-lg border border-accent bg-card px-3 font-semibold">
          {t("생성 비용 확인", "Review cost")}
        </button>}
      </div>
    </section>
  );
}
