import { useState } from "react";

import { PictureGrid, PictureTile } from "@/shared/components/scene/PictureTile";
import { ScenePanel } from "@/shared/components/scene/ScenePanel";
import type { SceneId } from "@/shared/components/scene/scene-media";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import "./manual-tool-tiles.css";

type Tool = { readonly scene: SceneId; readonly ko: string; readonly en: string; readonly howKo: string; readonly howEn: string };

/** 도구 하나에 장면 하나. 쓰는 법은 한 줄. */
export const MANUAL_TOOLS: readonly Tool[] = [
  { scene: "brush", ko: "붓", en: "Brush", howKo: "골라서 그어요", howEn: "Pick it and draw" },
  { scene: "eraser", ko: "지우개", en: "Eraser", howKo: "지울 곳을 문질러요", howEn: "Rub what to erase" },
  { scene: "fill", ko: "채우기", en: "Fill", howKo: "닫힌 칸을 눌러 채워요", howEn: "Tap a closed area to fill" },
  { scene: "tone", ko: "톤", en: "Tone", howKo: "칸을 고르고 톤을 깔아요", howEn: "Pick an area, lay a tone" },
  { scene: "balloon", ko: "말풍선", en: "Balloon", howKo: "끌어서 풍선을 놓아요", howEn: "Drag to place a balloon" },
  { scene: "panel", ko: "칸", en: "Panel", howKo: "끌어서 칸을 나눠요", howEn: "Drag to split panels" },
  { scene: "select", ko: "고르기", en: "Select", howKo: "둘러 그어 골라요", howEn: "Lasso to select" },
  { scene: "layer", ko: "레이어", en: "Layer", howKo: "층을 끌어 순서를 바꿔요", howEn: "Drag layers to reorder" },
  { scene: "move", ko: "옮기기", en: "Move", howKo: "골라서 끌어요", howEn: "Select, then drag" },
  { scene: "color", ko: "색", en: "Color", howKo: "화면 색을 집어요", howEn: "Pick a color on canvas" },
  { scene: "undo", ko: "되돌리기", en: "Undo", howKo: "한 단계 뒤로 가요", howEn: "Step back once" },
  { scene: "zoom", ko: "확대", en: "Zoom", howKo: "두 손가락으로 벌려요", howEn: "Pinch to zoom" },
  { scene: "steady", ko: "손떨림", en: "Steady", howKo: "보정 값을 올려요", howEn: "Raise stabilizer" },
  { scene: "mirror", ko: "대칭", en: "Mirror", howKo: "한쪽만 그려요", howEn: "Draw one side" },
  { scene: "vanish", ko: "원근", en: "Perspective", howKo: "소실점을 찍어요", howEn: "Set a vanishing point" },
  { scene: "blend", ko: "섞기", en: "Blend", howKo: "두 색 사이를 문질러요", howEn: "Rub between colors" },
  { scene: "smudge", ko: "문지르기", en: "Smudge", howKo: "끝을 끌어 번지게", howEn: "Drag to smear" },
  { scene: "warp", ko: "변형", en: "Warp", howKo: "모서리를 끌어 휘어요", howEn: "Drag corners to bend" },
  { scene: "wand", ko: "자동 선택", en: "Magic wand", howKo: "같은 색을 한 번에", howEn: "One tap, same color" },
  { scene: "crop", ko: "자르기", en: "Crop", howKo: "틀을 끌어 잘라요", howEn: "Drag the frame" },
  { scene: "guide", ko: "안내선", en: "Guide", howKo: "자에서 끌어내요", howEn: "Drag from the ruler" },
  { scene: "stamp", ko: "도장", en: "Stamp", howKo: "눌러서 찍어요", howEn: "Tap to stamp" },
  { scene: "pose", ko: "자세", en: "Pose", howKo: "관절을 끌어요", howEn: "Drag the joints" },
  { scene: "model", ko: "3D", en: "3D", howKo: "돌려 보고 따라 그려요", howEn: "Orbit, then trace" },
  { scene: "trace", ko: "따라 그리기", en: "Trace", howKo: "밑그림을 흐리게", howEn: "Fade the underlay" },
  { scene: "lapse", ko: "과정 영상", en: "Timelapse", howKo: "그린 순서를 재생", howEn: "Replay your strokes" },
  { scene: "history", ko: "기록", en: "History", howKo: "예전 단계로 가요", howEn: "Jump to a past step" },
  { scene: "note", ko: "메모", en: "Note", howKo: "칸 옆에 적어 둬요", howEn: "Pin a note by a panel" },
  { scene: "keep", ko: "저장", en: "Save", howKo: "기기에 남겨요", howEn: "Keep it on device" },
  { scene: "flip", ko: "뒤집기", en: "Flip", howKo: "좌우로 뒤집어 봐요", howEn: "Flip to check" },
  { scene: "burst", ko: "집중선", en: "Burst", howKo: "가운데를 찍어요", howEn: "Tap the center" },
  { scene: "slice", ko: "칸 자르기", en: "Slice", howKo: "선을 그어 나눠요", howEn: "Draw a line to split" },
  { scene: "speed", ko: "속도선", en: "Speed", howKo: "방향으로 그어요", howEn: "Stroke the direction" },
  { scene: "share", ko: "내보내기", en: "Share", howKo: "크기를 고르고 받아요", howEn: "Pick a size, export" },
];

/** 매뉴얼 첫 화면: 도구 장면 타일. 누르면 그 자리에서 움직임과 쓰는 법 한 줄이 열린다. */
export function ManualToolTiles() {
  const bt = useBilingual("StudioManualPage.tools");
  const [picked, setPicked] = useState<SceneId | null>(null);
  const tool = MANUAL_TOOLS.find((entry) => entry.scene === picked);
  return (
    <div className="manual-tools" data-manual-tools="">
      {tool ? (
        <figure className="manual-tools__stage" aria-live="polite">
          <ScenePanel key={tool.scene} scene={tool.scene} ratio="wide" playback="view" decorative />
          <figcaption><strong>{bt(tool.ko, tool.en)}</strong> {bt(tool.howKo, tool.howEn)}</figcaption>
        </figure>
      ) : null}
      <PictureGrid label={bt("도구", "Tools")} min="7.5rem">
        {MANUAL_TOOLS.map((entry) => (
          <PictureTile
            key={entry.scene}
            scene={entry.scene}
            ratio="square"
            label={bt(entry.ko, entry.en)}
            selected={entry.scene === picked}
            onSelect={() => setPicked((current) => (current === entry.scene ? null : entry.scene))}
          />
        ))}
      </PictureGrid>
    </div>
  );
}
