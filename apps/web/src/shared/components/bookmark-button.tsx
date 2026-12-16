import { Bookmark } from "lucide-react";
import { useState } from "react";


import { useT } from "@/shared/lib/i18n";
import { useApp, useHydrated } from "@/shared/lib/store";
import { toast } from "@/shared/lib/toast-store";
import { cn } from "@/shared/lib/utils";
import { useCelebrate } from "@/shared/hooks/use-celebrate";
import { CelebrateBurst } from "@/shared/components/manuscript/states/CelebrateBurst";
import { useCelebrateBurst } from "@/shared/components/manuscript/states/use-celebrate-burst";
import { useRoutePlate } from "@/shared/components/manuscript/core/route-plate";

export function BookmarkButton({
  titleId,
  className,
  size = 16,
}: {
  titleId: string;
  className?: string;
  size?: number;
}) {
  const hydrated = useHydrated();
  const state = useApp((s) => s.reads[titleId]);
  const setRead = useApp((s) => s.setRead);
  const celebrate = useCelebrate();
  const burst = useCelebrateBurst();
  const plate = useRoutePlate();
  const t = useT();
  // 담기 성공 1회성 플립 — 키를 올려 재트리거(연타 시에도 매번 새 애니메이션).
  const [flipKey, setFlipKey] = useState(0);
  // '관심(want)'만 북마크로 간주 — 하차/완독/보는 중 상태를 토글로 덮어쓰지 않도록
  const active = hydrated && state === "want";

  return (
    <button
      type="button"
      aria-label={active ? t("bookmark.remove") : t("bookmark.add")}
      aria-pressed={active}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        const next = active ? null : "want";
        setRead(titleId, next);
        if (next) {
          // 담기 성공 축하 — 아이콘 플립 + 효과선·"착" 도장 한 컷 + pop + 햅틱. 해제는 조용히.
          setFlipKey((k) => k + 1);
          burst.fire(e.currentTarget);
          // 요소 없이 부르면 소리·진동만 낸다(입자는 그리지 않는다).
          celebrate(null, { sfx: "pop" });
        }
        const previous = state ?? null;
        toast(next ? t("toast.bookmarkAdded") : t("toast.bookmarkRemoved"), {
          tone: next ? "success" : "default",
          action: {
            label: t("common.undo", "되돌리기"),
            onAction: () => setRead(titleId, previous),
          },
        });
      }}
      className={cn(
        "relative grid min-h-11 min-w-11 place-items-center rounded-lg border transition-[background-color,border-color,color,transform] duration-150 ease-out-expo active:scale-90 motion-reduce:transition-none motion-reduce:transform-none",
        active
          ? "border-accent/40 bg-accent text-on-accent"
          : "border-line-strong bg-panel text-fg-2 hover:bg-raised hover:text-fg",
        className
      )}
      style={{ width: Math.max(44, size + 16), height: Math.max(44, size + 16) }}
    >
      {/* key 로 담기마다 pf-flip-pop 을 재생(1회성 3D 플립). 해제·초기 렌더엔 애니메이션 없음. */}
      <Bookmark
        key={flipKey}
        size={size}
        className={cn(active && "fill-on-accent", flipKey > 0 && active && "pf-flip-pop")}
        strokeWidth={2}
      />
      {burst.shot ? <CelebrateBurst key={burst.shot.key} sfx="chak" origin={burst.shot.origin} plate={plate} /> : null}
    </button>
  );
}
