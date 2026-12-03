import { Snowflake } from "lucide-react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

export function StudioVrmWebcamFreezeButton({ face, hand, className, onClick }: {
  face: boolean; hand: boolean; className: string; onClick: () => void;
}) {
  const bt = useBilingual("StudioVrmWebcamFreezeButton");
  const label = face && hand ? bt("포즈·표정·손 고정", "Freeze pose, expression and hands")
    : hand ? bt("손 포즈 고정", "Freeze hand pose")
      : face ? bt("포즈·표정 고정", "Freeze pose and expression") : bt("포즈 고정", "Freeze pose");
  return (
    <button type="button" className={className} disabled={!face && !hand} onClick={onClick}
      title={face || hand ? label : bt("얼굴이나 손이 보일 때 사용할 수 있습니다.", "Show your face or hand to freeze the pose.")}>
      <Snowflake size={14} aria-hidden />{label}
    </button>
  );
}
