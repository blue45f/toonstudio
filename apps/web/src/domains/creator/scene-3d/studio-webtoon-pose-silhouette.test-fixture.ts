/** 포즈 카드 그림에서 손을 얼굴 높이(턱보다 위)까지 들었는지. 그린 선의 끝점만 본다. */
export function silhouetteRaisesHandToFace(svg: Element): boolean {
  const head = svg.querySelector("circle");
  const chinY = Number(head?.getAttribute("cy")) + Number(head?.getAttribute("r"));
  const heights = [...svg.querySelectorAll("line, polyline")].flatMap((line) =>
    line.tagName === "line"
      ? [Number(line.getAttribute("y1")), Number(line.getAttribute("y2"))]
      : (line.getAttribute("points") ?? "").split(" ").map((point) => Number(point.split(",")[1])));
  return heights.some((y) => y < chinY);
}
