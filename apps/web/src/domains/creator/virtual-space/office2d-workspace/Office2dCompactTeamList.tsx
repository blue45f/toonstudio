import type { Office2dSpatialPeerAudio } from "./office2d-physics-and-audio-engine";
import {
  OFFICE2D_PIPELINE_STAGE_LABELS,
  type Office2dTeammateDesk,
  type Office2dWorkActionKind,
} from "./office2d-work-zones-and-hud";
import { Office2dCrewPortrait } from "./Office2dCrewPortrait";

const FOCUS_RING =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-accent";
const TACTILE_BTN =
  "transition-[background-color,border-color,color,transform] duration-150 enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none";

export interface Office2dCompactTeamListProps {
  readonly teammates: readonly Office2dTeammateDesk[];
  readonly peerAudios: readonly Office2dSpatialPeerAudio[];
  readonly reducedMotion: boolean;
  readonly onTeleportToDesk: (memberId: string) => void;
  readonly onWorkAction: (action: Office2dWorkActionKind, teammate: Office2dTeammateDesk) => void;
}

/**
 * SoWork 방식 간편 팀 작업 현황 리스트 패널 (키보드 이동 없이 클릭 1번으로 책상 옆 이동·컷 핀 리뷰 열기).
 */
export function Office2dCompactTeamList({
  teammates,
  peerAudios,
  reducedMotion,
  onTeleportToDesk,
  onWorkAction,
}: Office2dCompactTeamListProps) {
  return (
    <div
      id="office2d-pro-panel-compact-list"
      role="tabpanel"
      aria-labelledby="office2d-pro-tab-compact-list"
    >
      <ul
        data-testid="office2d-pro-compact-list"
        className="grid gap-2 sm:grid-cols-2"
        aria-label="간편 팀 작업 현황 목록"
      >
        {teammates.map((mate) => {
          const peerAudio = peerAudios.find((p) => p.peerId === mate.memberId);
          return (
            <li
              key={mate.memberId}
              className="flex flex-col justify-between gap-2 rounded-xl border border-line bg-panel p-3"
            >
              <div className="flex items-center gap-2.5">
                <Office2dCrewPortrait
                  memberId={mate.memberId}
                  look={mate.look}
                  pose={mate.pose}
                  expression={mate.expression}
                  reducedMotion={reducedMotion}
                  sizePx={46}
                  label={`${mate.displayNameKo} 아바타`}
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-bold text-fg">
                    {mate.displayNameKo}{" "}
                    <span className="font-normal text-fg-2">· {mate.roleKo}</span>
                  </p>
                  <p className="text-xs text-fg-2 tabular-nums">
                    {mate.episodeLabel} {OFFICE2D_PIPELINE_STAGE_LABELS[mate.pipelineStage].ko} ·{" "}
                    {mate.progressPercent}% · {mate.cutLabel}
                  </p>
                  <p className="text-xs text-fg-2">
                    {peerAudio?.isolatedByPrivateRoom
                      ? "방음 회의실 격리 중 (외부 음량 0%)"
                      : `음향 도달 ${Math.round((peerAudio?.gain ?? 0) * 100)}%`}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  data-testid={`office2d-pro-list-teleport-${mate.memberId}`}
                  onClick={() => onTeleportToDesk(mate.memberId)}
                  className={`min-h-11 rounded-lg border border-line bg-card px-2.5 text-xs font-semibold text-fg hover:border-accent ${TACTILE_BTN} ${FOCUS_RING}`}
                >
                  책상 옆으로 이동
                </button>
                <button
                  type="button"
                  data-testid={`office2d-pro-list-review-${mate.memberId}`}
                  onClick={() => onWorkAction("open-cut-pin-review", mate)}
                  className={`min-h-11 rounded-lg border border-accent bg-accent-soft px-2.5 text-xs font-semibold text-accent ${TACTILE_BTN} ${FOCUS_RING}`}
                >
                  컷 핀 리뷰 열기
                </button>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
