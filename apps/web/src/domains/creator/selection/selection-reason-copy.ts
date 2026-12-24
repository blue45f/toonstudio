/**
 * 위치·크기 칸과 확장 블렌드를 쓸 수 없는 까닭의 영어 짝.
 *
 * 까닭은 선택을 재는 순수 함수가 한국어로 만든다. 화면에 그릴 때만 이 표에서 짝을 찾는다.
 */
const REASONS_EN: Readonly<Record<string, string>> = {
  "여러 개를 선택하면 크기는 하나씩만 입력할 수 있어요.": "With several items selected, you can type a size for only one at a time.",
  "이 요소는 크기를 숫자로 지정할 수 없어요.": "This item's size can't be set with numbers.",
  "여러 개의 전체 너비는 캔버스 핸들로 조절해 주세요.": "Use the handles on the canvas to change the total width.",
  "이 요소는 너비를 숫자로 지정할 수 없어요.": "This item's width can't be set with a number.",
  "여러 개의 전체 높이는 캔버스 핸들로 조절해 주세요.": "Use the handles on the canvas to change the total height.",
  "이 요소는 높이를 숫자로 지정할 수 없어요.": "This item's height can't be set with a number.",
  "여러 개를 선택하면 회전은 하나씩만 입력할 수 있어요.": "With several items selected, you can type a rotation for only one at a time.",
  "좌우·상하·만화경 대칭 획은 사본이 월드 축을 기준으로 다시 비치기 때문에 함께 돌릴 수 없어요. 대칭을 끄면 회전할 수 있어요.":
    "Strokes with left-right, up-down, or kaleidoscope symmetry can't turn, because their copies are mirrored along fixed page axes. Turn symmetry off to rotate them.",
  "사각형·원·별·다각형 도형은 축에 정렬된 상자로 그려져서 각도를 가질 수 없어요. 자유곡선·직선·화살표는 회전할 수 있어요.":
    "Rectangles, ellipses, stars, and polygons are drawn in an upright box, so they can't hold an angle. Freehand lines, straight lines, and arrows can rotate.",
  "이 요소는 회전을 지원하지 않아요.": "This item can't rotate.",
  "선택 안에 함께 회전할 수 없는 요소가 있어요. 패널과 도형, 대칭 획은 각도를 저장할 수 없어요. 그 요소를 빼거나 하나씩 회전해 주세요.":
    "Something in the selection can't rotate with the rest. Cuts, shapes, and symmetric strokes can't store an angle. Leave them out, or rotate the items one at a time.",
  "이미지 요소를 선택하세요.": "Select an image.",
  "바로 아래에 이미지 레이어가 있어야 해요.": "There has to be an image layer right below this one.",
};

/** 화면 언어로 보여 줄 까닭. 표에 없는 문구는 받은 그대로 보인다. */
export function selectionReason(bt: (ko: string, en: string) => string, reason: string | null | undefined): string | null {
  if (!reason) return null;
  const english = REASONS_EN[reason];
  return english === undefined ? reason : bt(reason, english);
}
