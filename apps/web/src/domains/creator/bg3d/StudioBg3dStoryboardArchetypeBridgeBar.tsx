/**
 * StudioBg3dStoryboardArchetypeBridgeBar.tsx
 *
 * Fresh Ideas에서 생성된 3·4컷 콘티 패킷의 카메라 샷 구성을 분석하여
 * 가장 적합한 BG3D 웹툰 컷 아키타입(`emotion-closeup`, `rofan-salon-closeup`, `action-impact`, `dialogue-medium`)을
 * 원클릭으로 추천·적용하는 브리지 배너.
 */
import type { FreshIdeasThreeCutStoryboardPacket } from "../fresh-ideas/fresh-ideas-storyboard-seed-packet";
import { recommendBg3dArchetypeFromPacket } from "../fresh-ideas/fresh-ideas-storyboard-scroll-preflight";
import type {
  GenreLockModeId,
  WebtoonCutArchetypeId,
} from "./studio-bg3d-shot-continuity-linked-ink";

const MOTION_PRESS =
  "transition-[background-color,border-color,color,opacity,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none";

const ARCHETYPE_LABELS_KO: Readonly<Record<WebtoonCutArchetypeId, string>> = {
  "dialogue-medium": "일상 대화·미디엄",
  "emotion-closeup": "감정 클로즈업·회상",
  "rofan-salon-closeup": "로판 연회·1.35px 세공",
  "action-impact": "액션 타격·클라이맥스",
  "horror-pressure": "호러·심리적 압박",
};

export function StudioBg3dStoryboardArchetypeBridgeBar({
  disabled = false,
  packet,
  lockMode,
  onSelectArchetypeId,
  onApplyArchetypePreset,
  onStatusChange,
}: {
  readonly disabled?: boolean;
  readonly packet: FreshIdeasThreeCutStoryboardPacket | null;
  readonly lockMode: GenreLockModeId;
  readonly onSelectArchetypeId: (archetypeId: WebtoonCutArchetypeId) => void;
  readonly onApplyArchetypePreset?: (archetypeId: WebtoonCutArchetypeId) => void;
  readonly onStatusChange?: (summaryKo: string) => void;
}) {
  if (!packet) return null;

  const recommendedArchetype = recommendBg3dArchetypeFromPacket(packet, lockMode);
  const archetypeLabel = ARCHETYPE_LABELS_KO[recommendedArchetype];

  return (
    <div
      role="status"
      data-testid="bg3d-fresh-ideas-packet-archetype-banner"
      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-accent bg-raised px-3 py-2 text-xs text-fg [word-break:keep-all]"
    >
      <span>
        <strong>{packet.summaryKo}</strong> · 샷 구성(
        <span className="font-mono tabular-nums">
          {packet.cuts.map((c) => c.cameraShotCode).join(" → ")}
        </span>
        ) 기준 추천 3D 아키타입: <strong>{archetypeLabel}</strong>
      </span>
      <button
        type="button"
        disabled={disabled}
        data-testid="bg3d-apply-packet-archetype-btn"
        onClick={() => {
          onSelectArchetypeId(recommendedArchetype);
          onApplyArchetypePreset?.(recommendedArchetype);
          onStatusChange?.(`콘티 패킷 샷 연동 3D 아키타입 적용: ${archetypeLabel}`);
        }}
        className={`inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-lg border border-accent bg-card px-3 py-1.5 text-xs font-medium text-fg hover:bg-panel ${MOTION_PRESS}`}
      >
        <span>콘티 샷 기반 3D 아키타입 추천 적용</span>
      </button>
    </div>
  );
}
