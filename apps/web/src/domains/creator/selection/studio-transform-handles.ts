import type Konva from "konva";

// Transformer는 부모 배율을 이미 상쇄한다. 손잡이와 터치 영역은 화면 픽셀로 잡는다.
function makeHandles(touch: boolean) {
  const size = touch ? 14 : 13;
  const target = touch ? 44 : 28;
  const half = target / 2;
  const inside = touch ? 12 : 11;
  const outside = target - inside;

  // 작은 말풍선 가운데를 잡아 옮기거나 두 번 누를 수 있게 바깥쪽 여백을 더 쓴다.
  function hit(context: Konva.Context, anchor: Konva.Shape) {
    const handle = anchor.name().split(" ")[0] ?? "";
    const left = handle.endsWith("left") ? outside : handle.endsWith("right") ? inside : half;
    const top = handle.startsWith("top") ? outside : handle.startsWith("bottom") ? inside : half;
    context.beginPath();
    context.rect(anchor.width() / 2 - left, anchor.height() / 2 - top, target, target);
    context.closePath();
    context.fillShape(anchor);
  }

  return {
    anchorSize: size,
    anchorCornerRadius: size / 2,
    anchorStrokeWidth: 1.5,
    borderStrokeWidth: 1.25,
    rotateAnchorOffset: outside + half,
    anchorStyleFunc(anchor: Konva.Rect) {
      anchor.hitFunc(hit);
      anchor.shadowColor("oklch(0.08 0.01 70)");
      anchor.shadowBlur(4);
      anchor.shadowOpacity(0.32);
      anchor.shadowOffsetY(1);
    },
  };
}

const pointerHandles = makeHandles(false);
const touchHandles = makeHandles(true);

export function studioTransformHandles(touch: boolean) {
  return touch ? touchHandles : pointerHandles;
}
