/** 셀의 의미 판단은 스크린샷으로 하고, 이 함수는 실제 이미지/크롭의 기하학만 기록한다. */
export function collectExperienceArtworkFacts() {
  const properties = ["width", "height", "position", "inset", "left", "top", "transform", "margin", "maxWidth", "containerType", "overflow", "objectFit", "aspectRatio"];
  const inspect = (element) => {
    if (!element) return null;
    const rect = element.getBoundingClientRect();
    const style = getComputedStyle(element);
    return {
      tag: element.tagName, classes: element.className,
      rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height, right: rect.right, bottom: rect.bottom },
      style: Object.fromEntries(properties.map((key) => [key, style[key]])),
    };
  };
  return [...document.querySelectorAll(".workflow-illustration")].map((element) => {
    const viewport = element.querySelector(".workflow-illustration__viewport");
    const image = viewport?.querySelector("img");
    const wrapper = inspect(element);
    const frame = inspect(viewport);
    const artwork = inspect(image);
    const visible = element.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && wrapper.rect.width > 0 && wrapper.rect.height > 0;
    const inViewport = visible && wrapper.rect.bottom > 0 && wrapper.rect.y < innerHeight && wrapper.rect.right > 0 && wrapper.rect.x < innerWidth;
    const atlas = element.getAttribute("data-artwork-atlas") === "true";
    const column = Number(image?.style.getPropertyValue("--workflow-art-column") || 0);
    const row = Number(image?.style.getPropertyValue("--workflow-art-row") || 0);
    const geometry = [];
    // 1px는 CSS 분수 좌표 반올림 허용치이며 제품 통과 점수/CI 임계치가 아니다.
    const agrees = (actual, expected) => Math.abs(actual - expected) <= 1;
    if (visible && frame && artwork && atlas) {
      if (!agrees(frame.rect.width, frame.rect.height)) geometry.push("non-square-atlas-cell");
      if (frame.rect.x < wrapper.rect.x - 1 || frame.rect.y < wrapper.rect.y - 1 || frame.rect.right > wrapper.rect.right + 1 || frame.rect.bottom > wrapper.rect.bottom + 1) geometry.push("cell-outside-wrapper");
      if (!agrees(artwork.rect.width, frame.rect.width * 3) || !agrees(artwork.rect.height, frame.rect.height * 2)) geometry.push("atlas-scale-does-not-match-3x2");
      if (!agrees(artwork.rect.x, frame.rect.x - column * frame.rect.width) || !agrees(artwork.rect.y, frame.rect.y - row * frame.rect.height)) geometry.push("atlas-offset-does-not-match-cell");
      if (image.naturalWidth && !agrees(image.naturalWidth / 3, image.naturalHeight / 2)) geometry.push("source-cells-not-square");
    }
    const ancestors = [];
    let parent = element.parentElement;
    while (parent && ancestors.length < 12) {
      const style = getComputedStyle(parent);
      if (style.containerType !== "normal" || style.transform !== "none" || style.overflowX !== "visible" || style.overflowY !== "visible") ancestors.push(inspect(parent));
      parent = parent.parentElement;
    }
    return {
      purpose: element.getAttribute("data-visual-purpose"), visible, inViewport, atlas, column, row,
      fallback: element.getAttribute("data-artwork-fallback") === "true",
      unavailable: element.getAttribute("data-artwork-unavailable") === "true",
      image: image ? { src: image.currentSrc || image.src, alt: image.alt, loaded: image.complete && image.naturalWidth > 0, naturalWidth: image.naturalWidth, naturalHeight: image.naturalHeight } : null,
      wrapper, viewport: frame, artwork, ancestors, geometry,
      semanticEvidence: "브랜드 목적 그림이며 실제 원고/생성 결과 완료로 세지 않는다.",
    };
  });
}
