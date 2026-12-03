import { ArrowRight } from "lucide-react";

import { STUDIO_QUICK_START_UNSAVED_HREF } from "@/domains/creator/public/studio-quick-start";
import { useBilingualLocalizer } from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";

/**
 * "바로 그리기"가 이 브라우저에 새 작품을 저장하지 못했을 때만 보이는 안내.
 * 무엇이 안 됐는지와, 저장 없이라도 바로 그릴 수 있는 길을 함께 준다.
 */
export function HomeQuickDrawBlockedNotice({ id, className }: {
  readonly id: string;
  readonly className?: string;
}) {
  const bi = useBilingualLocalizer("domains.marketing.HomeQuickDraw");
  return (
    <p id={id} role="alert" className={className} data-home-quick-draw-blocked="true">
      <span>
        {bi(
          "이 브라우저에 새 작품을 저장하지 못했어요. 저장 공간과 브라우저 설정을 확인한 뒤 다시 눌러 주세요.",
          "This browser could not save a new project. Check storage and browser settings, then try again.",
        )}
      </span>
      <Link href={STUDIO_QUICK_START_UNSAVED_HREF} className="min-h-11">
        {bi("저장 없이 그려 보기", "Draw without saving")}
        <ArrowRight size={16} aria-hidden="true" />
      </Link>
    </p>
  );
}
