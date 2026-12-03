import { ArrowRight } from "lucide-react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";
import Link from "@/shared/navigation/router-link";

import { STUDIO_QUICK_START_UNSAVED_HREF } from "./use-studio-quick-start-link";

/**
 * 원탭 시작("바로 그리기"·"가로 스케치")이 이 브라우저에 새 작품을 저장하지 못했을 때만 보이는 안내.
 * 무엇이 안 됐는지와, 저장 없이라도 바로 그릴 수 있는 길을 함께 준다. 조용히 저장 안 되는 캔버스로 보내지 않는다.
 */
export function StudioQuickStartBlockedNotice({ id, className }: {
  readonly id: string;
  readonly className?: string;
}) {
  const bt = useBilingual("StudioQuickStartBlockedNotice");
  return (
    <p
      id={id}
      role="alert"
      data-studio-quick-start-blocked="true"
      className={cn("mt-3 rounded-xl border border-line bg-panel p-3 text-sm leading-6 text-fg [word-break:keep-all]", className)}
    >
      <span className="block">
        {bt(
          "이 브라우저에 새 작품을 저장하지 못했어요. 저장 공간과 브라우저 설정을 확인한 뒤 다시 눌러 주세요.",
          "This browser could not save a new project. Check storage and browser settings, then try again.",
        )}
      </span>
      <Link
        href={STUDIO_QUICK_START_UNSAVED_HREF}
        className="mt-1 inline-flex min-h-11 items-center gap-1 font-semibold text-accent underline underline-offset-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
      >
        {bt("저장 없이 그려 보기", "Draw without saving")}
        <ArrowRight size={14} aria-hidden="true" />
      </Link>
    </p>
  );
}
