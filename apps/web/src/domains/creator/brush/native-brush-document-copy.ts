/** 획 변환이 알려 주는 까닭과 주의의 영어 짝. 한국어는 변환 계획과 브러시 목록이 만든다. */
const MESSAGES_EN: Readonly<Record<string, string>> = {
  "선택 획의 설정이 변환 입력 한도를 초과해요.": "This stroke holds too much data to convert.",
  "잠기지 않은 완성된 자유곡선 획을 선택하세요.": "Select a finished freehand stroke that isn't locked.",
  "마스크·클리핑·혼합·대칭·채움 효과가 있는 획은 아직 네이티브 변환을 지원하지 않아요.": "Strokes with a mask, clipping, blending, symmetry, or fill can't be converted yet.",
  "문서 크기가 올바르지 않아요.": "The canvas size isn't valid.",
  "지원하지 않는 브러시 엔진이에요.": "This brush engine isn't supported.",
  "변환할 획은 #RRGGBB 단색과 1–128px 굵기여야 해요.": "The stroke needs a solid color and a width of 1 to 128px.",
  "CC0 MyPaint 라이브러리 브러시는 libmypaint 엔진에서만 변환할 수 있어요.": "MyPaint library brushes work only with the libmypaint engine.",
  "CC0 MyPaint 라이브러리에서 브러시를 고르세요.": "Pick a brush from the MyPaint library.",
  "선택 획의 불투명도가 올바르지 않아요.": "The stroke's opacity isn't valid.",
  "한 번에 최대 8,192개 입력점의 획을 변환할 수 있어요.": "A stroke can have up to 8,192 points.",
  "문서 바깥 좌표가 있는 획은 자르지 않고 변환을 중단해요.": "Part of this stroke is outside the canvas, so it wasn't converted.",
  "저장된 획 시간이 역전되어 변환하지 않았어요.": "The stroke's saved timing runs backward, so it wasn't converted.",
  "저장된 필압이 없어 일정한 필압 0.5로 변환해요.": "No pressure was saved, so an even pressure of 0.5 is used.",
  "저장된 시간이 없어 입력점마다 8ms 간격으로 재생해요.": "No timing was saved, so the points are played 8 ms apart.",
  "지우개 브러시라 빈 표면에서는 지울 물감이 없어요.": "This is an eraser, and an empty surface has nothing to erase.",
  "문지르기 전용 브러시라 빈 표면에서는 섞을 물감이 없어요.": "This brush only smudges, and an empty surface has no paint to mix.",
  "알파 잠금 브러시라 이미 칠한 곳에만 색을 입혀요.": "This brush only colors what is already painted.",
  "색입히기 브러시라 이미 칠한 물감의 색만 바꿔요.": "This brush only changes the color of existing paint.",
  "포스터화 전용 브러시라 이미 칠한 물감의 색 단계만 줄이며, 고정된 libmypaint 1.6.1 획 경로는 포스터화를 실행하지 않아요.": "This brush only reduces the colors of existing paint, which doesn't work here.",
  "문서·원본·실행 취소 이력이 변경되어 결과를 적용하지 않았어요.": "The page or the stroke changed meanwhile, so the result wasn't applied.",
  "문서·원본·실행 취소 이력이 변경되어 미리보기를 적용하지 않았어요.": "The page or the stroke changed meanwhile, so the preview wasn't applied.",
  "MyPaint 클래식": "MyPaint classic",
  "MyPaint 실험": "MyPaint experimental",
};

/** 화면 언어로 보여 줄 글. 짝이 없는 엔진 오류는 영어 화면에서 할 일로 바꿔 적는다. */
export function nativeBrushMessage(message: string, korean: boolean): string {
  if (korean || !/[가-힣]/u.test(message)) return message;
  return MESSAGES_EN[message] ?? "This stroke can't be converted with these settings. Try a thinner or shorter stroke, or another brush.";
}
