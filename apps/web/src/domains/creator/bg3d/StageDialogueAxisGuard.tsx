import { useLayoutEffect, useState } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { readStageActorEyeline } from "./studio-stage-actor-eyeline";
import { evaluateTwoShot180DegreeContinuity, type StageAxisSideSign } from "./studio-stage-continuity";
import type { StageDialogueActor } from "./studio-stage-dialogue-pair";
import type { StudioUnifiedStageHostLike } from "./studio-unified-stage-inspector-types";

interface StageDialogueAxisGuardProps {
  readonly h: StudioUnifiedStageHostLike;
  readonly actorA: StageDialogueActor;
  readonly actorB: StageDialogueActor;
  readonly reverse: boolean;
  readonly cameraPosition: StageDialogueActor["position"];
  readonly busy: boolean;
}

type Measurement = NonNullable<ReturnType<typeof readStageActorEyeline>>;
type Pair = readonly [Measurement, Measurement];

export function StageDialogueAxisGuard({ h, actorA, actorB, reverse, busy, cameraPosition }: StageDialogueAxisGuardProps) {
  const bt = useBilingual("StudioUnifiedStageInspector");
  const [reference, setReference] = useState<StageAxisSideSign | null>(null);
  const [pair, setPair] = useState<Pair | null>(null);
  useLayoutEffect(() => {
    const read = () => {
      const a = readStageActorEyeline(h, actorA), b = readStageActorEyeline(h, actorB);
      if (!a || !b || Math.hypot(a.point[0] - b.point[0], a.point[2] - b.point[2]) < 1e-4) return setPair(null);
      const same = (x: Measurement, y: Measurement) => x.base.every((v, i) => v === y.base[i])
        && x.point.every((v, i) => v === y.point[i]);
      setPair((current): Pair => current && same(current[0], a) && same(current[1], b) ? current : [a, b]);
    };
    read();
    // R3F의 별도 커밋에서 자세가 갱신되는 경우만 한 프레임 뒤 다시 읽는다.
    if ((!h.primitiveObjectsRef && !h.captureRef) || typeof requestAnimationFrame !== "function") return;
    const frame = requestAnimationFrame(read);
    return () => cancelAnimationFrame(frame);
  }, [h, actorA, actorB]);
  if (!pair || !cameraPosition.every(Number.isFinite)) return null;
  // 화자를 바꾸면 올려다보는 각도는 반대가 되지만 이미 정한 카메라 좌우는 유지한다.
  const orient = (sign: StageAxisSideSign): StageAxisSideSign => !reverse || sign === 0 ? sign : sign === 1 ? -1 : 1;
  const [from, to] = reverse ? [pair[1], pair[0]] : pair;
  const report = evaluateTwoShot180DegreeContinuity({
    actorAWorld: from.base, actorBWorld: to.base, actorAEyeWorld: from.point, actorBEyeWorld: to.point,
    cameraPosition, referenceSideSign: reference === null ? null : orient(reference),
  });
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2 rounded-lg border border-line px-2 py-1 text-xs">
      <span role="status" data-testid="stage-dialogue-eyeline"
        className={"min-w-0 [overflow-wrap:anywhere] [word-break:keep-all] " + (report.crossedAxis ? "font-semibold text-accent" : "text-fg-2")}>
        <span className="block font-semibold">{reverse ? actorB.label : actorA.label} → {reverse ? actorA.label : actorB.label}</span>
        {bt("적용된 카메라 기준", "Applied camera")} · {bt(report.statusKo, report.statusEn)}
      </span>
      <button
        type="button"
        className="min-h-11 rounded-md border border-line bg-card px-2 disabled:opacity-45"
        aria-pressed={reference !== null}
        disabled={busy || (reference === null && report.currentSideSign === 0)}
        onClick={() => setReference(reference === null ? orient(report.currentSideSign) : null)}
      >
        {bt("180도 시선축 비교 기준", "180° axis reference")}
      </button>
    </div>
  );
}
