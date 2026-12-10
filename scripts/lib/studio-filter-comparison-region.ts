interface ComparisonRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** 화면 안내나 패널이 원고를 밀어도 처음과 같은 문서 좌표의 픽셀을 측정한다. */
export function studioFilterDocumentClip(clip: ComparisonRect, original: ComparisonRect, current: ComparisonRect | null): ComparisonRect {
  if (!current) throw new Error("필터를 적용한 원고의 화면 위치를 확인할 수 없습니다.");
  if (Math.abs(current.width - original.width) >= 0.5 || Math.abs(current.height - original.height) >= 0.5) {
    throw new Error("원고 배율이 달라 같은 문서 영역의 픽셀을 비교할 수 없습니다.");
  }
  return { ...clip, x: clip.x + current.x - original.x, y: clip.y + current.y - original.y };
}

/** 우하단으로 옮긴 패널과 그림자를 피하면서 같은 원본 픽셀을 최대한 많이 비교한다. */
export function studioFilterComparisonBandSize(band: ComparisonRect, panel: ComparisonRect): Pick<ComparisonRect, "width" | "height"> {
  for (const rect of [band, panel]) {
    if (![rect.x, rect.y, rect.width, rect.height].every(Number.isFinite)
      || rect.width <= 0 || rect.height <= 0) {
      throw new Error("필터 비교 영역의 실제 화면 좌표가 유효하지 않습니다.");
    }
  }
  // shadow-2xl(0 25px 50px -12px)의 블러 꼬리까지 패널 가장자리에서 제외한다.
  const shadowGap = 90;
  const width = Math.floor(band.width);
  const height = Math.floor(band.height);
  const minSide = 120;
  if (width >= minSide && height >= minSide) {
    if (panel.x + panel.width + shadowGap <= band.x || panel.y + panel.height + shadowGap <= band.y) {
      return { width, height };
    }
    const leftWidth = Math.min(width, Math.floor(panel.x - shadowGap - band.x));
    const topHeight = Math.min(height, Math.floor(panel.y - shadowGap - band.y));
    if (leftWidth >= minSide && (topHeight < minSide || leftWidth * height >= width * topHeight)) {
      return { width: leftWidth, height };
    }
    if (topHeight >= minSide) return { width, height: topHeight };
  }
  throw new Error("다이얼로그를 제외한 필터 비교 영역이 120px보다 작습니다. 실제 드래그 위치를 확인하세요.");
}
