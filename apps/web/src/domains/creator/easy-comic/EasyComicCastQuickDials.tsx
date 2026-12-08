import {
  CameraAngleDiagramSvg,
  ShotTypeFrameSvg,
} from "../components/StudioShotAngleVisualGuide";
import {
  EASY_COMIC_EXPRESSIONS,
  EASY_COMIC_POSES,
  EASY_COMIC_SHOT_ANGLES,
  type EasyComicCharacter,
  type EasyComicExpressionId,
  type EasyComicPanel,
  type EasyComicPoseId,
  type EasyComicShotAngleId,
} from "./easy-comic-catalog";

export interface EasyComicCastQuickDialsProps {
  readonly panel: EasyComicPanel;
  readonly activeCastSlot: EasyComicPanel["cast"][number];
  readonly safeSlotIndex: number;
  readonly characters: readonly EasyComicCharacter[];
  readonly onUpdatePanel: (patch: Partial<EasyComicPanel>) => void;
  readonly onUpdateCastMember: (slotIndex: number, patch: Partial<EasyComicPanel["cast"][number]>) => void;
  readonly onSelectCustomizingCharacter: (characterId: string) => void;
}

/** ComiPo!식 원클릭 컷 연출 — 캐릭터·샷 앵글·표정·포즈를 드롭다운 없이 즉시 선택한다. */
export function EasyComicCastQuickDials({
  panel,
  activeCastSlot,
  safeSlotIndex,
  characters,
  onUpdatePanel,
  onUpdateCastMember,
  onSelectCustomizingCharacter,
}: EasyComicCastQuickDialsProps) {
  return (
    <div className="mt-2.5 flex flex-col gap-3">
      <div className="flex flex-col gap-1.5">
        <span className="text-xs font-medium text-fg-2 [word-break:keep-all]">출연 캐릭터 (1클릭 교체)</span>
        <div className="grid grid-cols-2 gap-1.5" role="group" aria-label="출연 캐릭터 선택">
          {characters.map((character) => {
            const active = activeCastSlot.characterId === character.id;
            return (
              <button
                key={character.id}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  onUpdateCastMember(safeSlotIndex, { characterId: character.id });
                  onSelectCustomizingCharacter(character.id);
                }}
                className={`fx-press flex min-h-11 items-center gap-2 rounded-lg border px-2.5 py-1.5 text-left text-xs transition-colors duration-150 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none [word-break:keep-all] ${
                  active
                    ? "border-accent bg-accent/12 font-semibold text-fg"
                    : "border-line bg-panel font-medium text-fg-2 hover:border-line-strong hover:text-fg"
                }`}
              >
                <span
                  aria-hidden="true"
                  className="size-3.5 shrink-0 rounded-full border border-line"
                  style={{ backgroundColor: character.hairColor }}
                />
                <span className="truncate">{character.name}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex flex-col gap-1.5">
        <span className="text-xs font-medium text-fg-2 [word-break:keep-all]">카메라 구도·각도 (1클릭 적용)</span>
        <div className="grid grid-cols-2 gap-1.5" role="group" aria-label="카메라 샷 앵글 선택">
          {EASY_COMIC_SHOT_ANGLES.map((angle) => {
            const active = panel.shotAngle === angle.id;
            return (
              <button
                key={angle.id}
                type="button"
                aria-pressed={active}
                title={
                  angle.id === "closeup"
                    ? "인물 얼굴과 표정을 화면 가득 크게 담아요"
                    : angle.id === "bust"
                      ? "가슴 위 상반신으로 대사·감정을 자연스럽게 담아요"
                      : angle.id === "full"
                        ? "전신과 배경을 함께 보여주며 상황을 설명해요"
                        : "아래에서 올려다봐 박력 있고 위압감 있게 보여줘요"
                }
                onClick={() => onUpdatePanel({ shotAngle: angle.id as EasyComicShotAngleId })}
                className={`fx-press flex min-h-11 items-center gap-2 rounded-lg border px-2 text-left text-xs font-medium transition-colors duration-150 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none [word-break:keep-all] ${
                  active
                    ? "border-accent bg-accent font-semibold text-on-accent"
                    : "border-line bg-panel text-fg-2 hover:border-line-strong hover:text-fg"
                }`}
              >
                {angle.id === "low-angle" ? (
                  <CameraAngleDiagramSvg angleId="low" className="h-6 w-8 shrink-0" />
                ) : (
                  <ShotTypeFrameSvg
                    shotId={angle.id === "closeup" ? "cu" : angle.id === "full" ? "ws" : "mcu"}
                    className="h-6 w-8 shrink-0"
                  />
                )}
                <span>{angle.labelKo}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex flex-col gap-1.5">
        <span className="text-xs font-medium text-fg-2 [word-break:keep-all]">표정 (10종 즉시 적용)</span>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="캐릭터 표정 선택">
          {EASY_COMIC_EXPRESSIONS.map((item) => {
            const active = activeCastSlot.expression === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-pressed={active}
                onClick={() => onUpdateCastMember(safeSlotIndex, { expression: item.id as EasyComicExpressionId })}
                className={`fx-detent-chip min-h-11 rounded-full border px-3 text-xs font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [word-break:keep-all] ${
                  active
                    ? "border-accent bg-accent/15 font-semibold text-accent"
                    : "border-line bg-panel text-fg-2 hover:border-line-strong hover:text-fg"
                }`}
              >
                {item.labelKo}
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex flex-col gap-1.5">
        <span className="text-xs font-medium text-fg-2 [word-break:keep-all]">포즈 (10종 즉시 적용)</span>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="캐릭터 포즈 선택">
          {EASY_COMIC_POSES.map((item) => {
            const active = activeCastSlot.pose === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-pressed={active}
                onClick={() => onUpdateCastMember(safeSlotIndex, { pose: item.id as EasyComicPoseId })}
                className={`fx-detent-chip min-h-11 rounded-full border px-3 text-xs font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [word-break:keep-all] ${
                  active
                    ? "border-accent bg-accent/15 font-semibold text-accent"
                    : "border-line bg-panel text-fg-2 hover:border-line-strong hover:text-fg"
                }`}
              >
                {item.labelKo}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
