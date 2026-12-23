import { Snowflake } from "lucide-react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

/** 지금 보이는 것만 고정하는 단추. 얼굴이 보이지 않으면 표정은 고정하지 않는다. */
export function StudioVrmWebcamFreezeButton({ face, body, hand, className, onClick }: {
  face: boolean; body: boolean; hand: boolean; className: string; onClick: () => void;
}) {
  const bt = useBilingual("StudioVrmWebcamFreezeButton");
  const seen = face || body || hand;
  const label = face ? hand ? bt("포즈·표정·손 고정", "Freeze pose, expression and hands") : bt("포즈·표정 고정", "Freeze pose and expression")
    : hand ? body ? bt("포즈·손 고정", "Freeze pose and hands") : bt("손 포즈 고정", "Freeze hand pose")
      : bt("포즈 고정", "Freeze pose");
  return (
    <button type="button" className={className} disabled={!seen} onClick={onClick}
      title={seen ? label : bt("얼굴이나 몸, 손이 보일 때 사용할 수 있어요.", "Show your face, body or hand to freeze the pose.")}>
      <Snowflake size={14} aria-hidden />{label}
    </button>
  );
}
