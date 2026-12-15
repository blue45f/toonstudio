import { readFrameDrawingRole, toggleFrameDrawingRole, type StudioAnimFrame, type StudioFrameDrawingRole } from "../timeline/frame-animation";

import { cn } from "@/shared/lib/utils";

const ROLES: readonly { id: StudioFrameDrawingRole; label: string; hint: string }[] = [
  { id: "key", label: "키", hint: "이 셀을 동작의 기준 그림으로 표시해요." },
  { id: "breakdown", label: "중간", hint: "키와 키 사이의 참고 포즈로 표시해요." },
];

export function StudioFrameDrawingRoleBar({
  frames,
  activeFrameId,
  onFramesChange,
}: {
  frames: readonly StudioAnimFrame[];
  activeFrameId: string | null | undefined;
  onFramesChange: (frames: StudioAnimFrame[]) => void;
}) {
  const active = frames.find((frame) => frame.id === activeFrameId) ?? frames[0];
  if (!active) return null;
  const role = readFrameDrawingRole(active);

  return (
    <section
      data-testid="frame-drawing-role-bar"
      aria-label="셀 작화 역할"
      className="absolute bottom-24 left-3 z-40 w-[min(16rem,calc(100%-1.5rem))] rounded-xl border border-line bg-panel/95 p-2 shadow-xl backdrop-blur"
    >
      <p className="px-1 text-xs font-semibold text-fg">셀 역할</p>
      <div className="mt-1 grid grid-cols-2 gap-1">
        {ROLES.map((item) => {
          const selected = role === item.id;
          return (
            <button
              key={item.id}
              type="button"
              aria-pressed={selected}
              title={item.hint}
              onClick={() => onFramesChange(toggleFrameDrawingRole([...frames], active.id, item.id))}
              className={cn(
                "min-h-11 rounded-lg border px-2 text-sm font-semibold text-fg",
                selected ? "border-accent bg-raised" : "border-line bg-card",
              )}
            >
              {item.label}
            </button>
          );
        })}
      </div>
    </section>
  );
}
