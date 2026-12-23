import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

/** 웹캠 미리 보기 위에서 지금 무엇이 보이는지 알린다. 하나라도 보이면 고정 단추도 켜진다. */
export function StudioVrmWebcamDetectionStatus({ face, body, hand }: { face: boolean; body: boolean; hand: boolean }) {
  const bt = useBilingual("StudioVrmWebcamDetectionStatus");
  const text = face ? hand ? bt("얼굴과 손 감지됨", "Face and hands detected") : bt("얼굴 감지됨", "Face detected")
    : body ? hand ? bt("몸과 손 감지됨", "Body and hands detected") : bt("몸 감지됨", "Body detected")
      : hand ? bt("손 감지됨", "Hand detected") : bt("사람을 찾는 중", "Looking for a person");
  return (
    <p role="status" className="absolute left-2 top-2 inline-flex items-center gap-1.5 rounded-full border border-line/60 bg-panel/85 px-2 py-0.5 text-xs font-semibold text-fg-2">
      <span aria-hidden className={`size-1.5 rounded-full ${face || body || hand ? "bg-good" : "bg-warn"}`} />
      {text}
    </p>
  );
}
