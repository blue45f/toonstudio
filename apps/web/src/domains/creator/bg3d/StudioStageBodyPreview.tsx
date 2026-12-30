"use no memo";
import { useEffect, useRef, useState } from "react";
import type { Object3D } from "three";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import type { StageBodyProportions } from "../contracts/studio-stage-body-proportions";
import { stageStandingHeight } from "./studio-stage-actor-height";
import { stageBodyOutline } from "./studio-stage-body-outline";
import { stageBodyRig } from "./studio-stage-body-rig";

interface Props {
  readonly root: Object3D;
  readonly hash: string;
  readonly scale: number;
  readonly current: StageBodyProportions;
  readonly draft?: StageBodyProportions;
  readonly heightCm?: number;
}

interface Figure {
  readonly root: Object3D;
  readonly hash: string;
  readonly signature: string;
  readonly path: string | null;
  readonly height?: number;
}

// 카메라나 소품의 영향 없이 두 체형을 똑같은 자세로 비교한다.
function useOutline(visible: boolean, root: Object3D, hash: string, shape: StageBodyProportions | undefined, baseline: boolean) {
  const [figure, setFigure] = useState<Figure>();
  const signature = shape && [shape.headScale, shape.shoulderRatio, shape.torsoRatio, shape.armRatio, shape.legRatio].join(",");
  const previous = figure?.root === root && figure.hash === hash ? figure : undefined;
  const ready = Boolean(signature && previous?.signature === signature);
  useEffect(() => {
    if (!visible || !shape || !signature || ready) return;
    // 포인터 이동마다 전체 스킨을 투영하지 않는다. 목록을 닫거나 배역을 바꾸면 대기도 취소한다.
    const pending = window.setTimeout(() => {
      const path = stageBodyOutline(root, hash, shape);
      if (baseline && path) {
        try {
          const rig = stageBodyRig(root, hash, shape);
          const height = rig && stageStandingHeight(rig);
          if (height && height > 0 && Number.isFinite(height)) {
            setFigure({ root, hash, signature, path, height });
            return;
          }
        } catch {
          // 키를 읽을 수 없는 모델에 임의의 척도를 표시하지 않는다.
        }
      }
      setFigure({ root, hash, signature, path: baseline ? null : path });
    }, baseline ? 0 : 120);
    return () => window.clearTimeout(pending);
  }, [visible, root, hash, shape, signature, ready, baseline]);
  return { figure: ready ? previous : undefined, previous };
}

export function StudioStageBodyPreview({ root, hash, scale, current, draft, heightCm }: Props) {
  const bt = useBilingual("StudioUnifiedStageInspector");
  const host = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(() => typeof IntersectionObserver !== "function");
  useEffect(() => {
    const node = host.current;
    if (!node || typeof IntersectionObserver !== "function") return;
    const observer = new IntersectionObserver(entries => setVisible(entries.some(entry => entry.isIntersecting)));
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  const { figure: before } = useOutline(visible, root, hash, current, true);
  const { figure: after, previous } = useOutline(visible && Boolean(before?.path), root, hash, draft, false);
  const cm = before?.height && before.height * scale * 100;
  const planned = heightCm ?? cm;
  const max = Math.max(cm ?? 0, planned ?? 0);
  const draw = (label: string, figure: Figure | undefined, size: number | undefined, active: boolean) => (
    <div className="min-w-0 text-center">
      <div className="flex h-28 items-end justify-center border-b border-line">
        {figure?.path && size && max
          ? <svg aria-hidden="true" viewBox="0 0 224 280" preserveAspectRatio="xMidYMax meet"
              className={active ? "w-full text-fg" : "w-full text-fg-2"} style={{ height: size / max * 100 + "%" }}>
              <path fill="currentColor" d={figure.path} />
            </svg>
          : <span className="my-auto text-fg-2">{figure ? bt("표시 불가", "Unavailable") : bt("준비 중", "Loading")}</span>}
      </div>
      <div className="mt-1 flex min-h-8 flex-wrap items-center justify-center gap-x-1 font-semibold leading-4">
        {label}
        {size && <span className="whitespace-nowrap tabular-nums">{Math.round(size)} cm</span>}
      </div>
    </div>
  );
  return (
    <div ref={host} role="group" aria-label={bt("같은 자세로 체형 비교", "Compare proportions in the same pose")}
      aria-busy={!before || Boolean(draft && before?.path && !after)} data-testid="stage-body-preview"
      className="rounded-lg border border-line bg-card p-1.5 text-fg">
      {before?.path === null
        ? <p className="p-1 text-fg-2">{bt("윤곽을 불러오지 못했어요. 수치로 조절할 수 있어요.", "Outline unavailable. The sliders still work.")}</p>
        : <div className="grid grid-cols-2 gap-1.5">
            {draw(bt("현재", "Current"), before, cm, false)}
            {draft
              ? after
                ? draw(bt("미리보기", "Preview"), after, planned, true)
                : draw(bt("조절 중", "Updating"), previous?.path && !heightCm ? previous : before, cm, false)
              : <p className="my-auto px-1 leading-relaxed text-fg-2">{bt(
                  "프리셋을 고르거나 비율을 바꿔 지금 체형과 비교해 보세요.",
                  "Pick a preset or move a slider to compare proportions.",
                )}</p>}
          </div>}
    </div>
  );
}
