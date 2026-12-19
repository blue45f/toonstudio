import { useMemo, type ReactElement } from "react";
import { buildSplayedHandDigitPrimitives } from "./studio-mannequin-hand-geometry";
import type { StudioMannequinHandPreset } from "./studio-mannequin-hand-presets";
import { studioMannequinFingerPoseFromCurls, type StudioMannequinVec3 } from "./studio-mannequin-model";

// ── 손 프리셋 실루엣 (정면 SVG) ──────────────────────────────────────────
// 프리셋마다 "이게 어떤 손 모양인지" 10초 안에 파악할 수 있게, 손가락
// 컬(0~100)에서 그린 실루엣 미니어처다. 이미지 에셋이 없어도 동작하는
// 순수 SVG라 다크/라이트·모바일·reduced-motion 대응이 자동으로 된다.

/** 실제 손 메시와 같은 마디를 손바닥 앞쪽에서 투영한다. */
export function StudioHandPresetSilhouette({ preset }: { readonly preset: StudioMannequinHandPreset }): ReactElement {
  const segments = useMemo(() => {
    const pose = studioMannequinFingerPoseFromCurls({ left: preset.curl });
    return buildSplayedHandDigitPrimitives("leftHand", 1, 1, pose.left ?? {}, preset.splayDeg)
      .filter((primitive) => primitive.kind === "capsule");
  }, [preset]);
  const project = ([x, y, z]: StudioMannequinVec3) => [32 - 68 * x + 18 * z, 76 + 56 * y - 5 * z];
  return (
    <svg viewBox="0 0 64 88" className="h-16 w-full text-fg-3" role="img" aria-label={`${preset.name} 손 모양 실루엣`}>
      <path d="M25 77 Q25 69 20 60 Q16 54 18 47 Q19 40 30 41 Q45 39 47 47 Q50 56 45 64 L39 77 Z"
        fill="currentColor" fillOpacity={0.28} stroke="currentColor" strokeWidth={1.2} />
      <g stroke="currentColor" strokeLinecap="round">
        {segments.map((segment, i) => {
          const [x1, y1] = project(segment.from);
          const [x2, y2] = project(segment.to);
          return <polyline key={i} points={`${x1},${y1} ${x2},${y2}`} strokeWidth={segment.radius * 100} fill="none" />;
        })}
      </g>
    </svg>
  );
}
