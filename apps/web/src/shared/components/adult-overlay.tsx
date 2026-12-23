import { ShieldAlert } from "lucide-react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import {
  ADULT_CERTIFIED_VERIFICATION_ENABLED,
  useApp,
  useHydrated,
} from "@/shared/lib/store";

// 청소년보호법 제16조 준수: 공인 본인확인(PASS·아이핀 등) 연동 전에는 19세 이상 표지를 항상 차단한다.
export function AdultOverlay({ compact = false, hasCover = true }: { compact?: boolean; hasCover?: boolean }) {
  const bt = useBilingual("adult-overlay");
  const hydrated = useHydrated();
  const verified = useApp((s) => s.adultVerified);
  const openAgeGate = useApp((s) => s.openAgeGate);

  if (ADULT_CERTIFIED_VERIFICATION_ENABLED && hydrated && verified) return null;
  const showButton = hasCover && !compact;

  return (
    // 프레젠테이션용 클릭 차단막 — 게이트 중 하단 카드/링크로 클릭이 전파되지 않게만 막는다.
    // 호출 가능한 동작이 없는 마우스 전용 가드라 role/keydown은 의미가 없다(키보드는 전파시킬 클릭 자체가 없음).
    // eslint-disable-next-line jsx-a11y/no-static-element-interactions, jsx-a11y/click-events-have-key-events
    <div
      className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-1.5 rounded-[inherit] border border-[oklch(0.95_0.01_85/0.12)] bg-[oklch(0.14_0.012_70/0.86)] text-center"
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
    >
      <ShieldAlert className="text-bad" size={compact ? 16 : 24} />
      {!compact && <span className="text-xs font-bold text-[oklch(0.95_0.01_85/0.9)]">{bt("19세 이상 비노출", "Hidden: 19+")}</span>}
      {showButton && (
        <button
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            openAgeGate();
          }}
          className="mt-0.5 rounded-lg border border-[oklch(0.95_0.01_85/0.24)] bg-[oklch(0.95_0.01_85/0.1)] px-2.5 py-1 text-xs font-medium text-[oklch(0.95_0.01_85)] transition-colors hover:bg-[oklch(0.95_0.01_85/0.18)]"
        >
          {bt("본인확인 안내", "About age checks")}
        </button>
      )}
      {compact && <span className="text-xs font-semibold text-[oklch(0.95_0.01_85/0.8)]">19+</span>}
    </div>
  );
}
