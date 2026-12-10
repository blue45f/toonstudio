import { Bell, BellRing } from "lucide-react";
import { useState } from "react";


import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useApp, useHydrated } from "@/shared/lib/store";
import { cn } from "@/shared/lib/utils";
import { useCelebrate } from "@/shared/hooks/use-celebrate";
import { CelebrateBurst } from "@/shared/components/manuscript/states/CelebrateBurst";
import { useCelebrateBurst } from "@/shared/components/manuscript/states/use-celebrate-burst";
import { useRoutePlate } from "@/shared/components/manuscript/core/route-plate";

// 연재 알림 구독 토글 — 진행 중 작품 상세에서 사용
export function SubscribeButton({
  titleId,
  days,
  className,
}: {
  titleId: string;
  days?: string[];
  className?: string;
}) {
  const hydrated = useHydrated();
  const waitingForOwner = useApp((s) => s.userId === null && (s.libraryOwnerId !== null || s.libraryMergeOwnerId !== null));
  const subscribed = useApp((s) => s.subscriptions[titleId]);
  const toggle = useApp((s) => s.toggleSubscription);
  const celebrate = useCelebrate();
  const burst = useCelebrateBurst();
  const plate = useRoutePlate();
  const bt = useBilingual("SubscribeButton");
  // 구독 성공 1회성 벨 링 — 키를 올려 재트리거. 해제·초기 렌더엔 애니메이션 없음.
  const [ringKey, setRingKey] = useState(0);
  const on = hydrated && subscribed;

  return (
    <button
      type="button"
      aria-pressed={on}
      disabled={!hydrated || waitingForOwner}
      onClick={(e) => {
        const next = !on;
        toggle(titleId);
        if (next) {
          // 구독 성공 축하 — 종 흔들림 + 효과선·"탁" 도장 한 컷 + 햅틱. 해제는 조용히.
          setRingKey((k) => k + 1);
          burst.fire(e.currentTarget);
          // 요소 없이 부르면 소리·진동만 낸다(입자는 그리지 않는다).
          celebrate(null, { sfx: "pop", haptic: "tickWeak" });
        }
      }}
      className={cn(
        "relative disabled:cursor-wait disabled:opacity-60 flex w-full items-center justify-center gap-2 rounded-xl border py-2.5 text-sm font-medium transition-colors duration-150",
        on
          ? "border-accent/50 bg-accent-soft text-accent"
          : "border-line bg-card text-fg-2 hover:border-line-strong hover:text-fg",
        className
      )}
    >
      {on ? <BellRing key={ringKey} size={16} className={ringKey > 0 ? "pf-bell-ring" : undefined} /> : <Bell size={16} />}
      {on ? `${bt("연재 알림 켜짐", "Episode alerts on")}${days?.length ? ` · ${days.join("·")}` : ""}` : bt("연재 알림 받기", "Get episode alerts")}
      {burst.shot ? <CelebrateBurst key={burst.shot.key} sfx="tak" origin={burst.shot.origin} plate={plate} /> : null}
    </button>
  );
}
