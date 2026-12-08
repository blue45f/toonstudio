/** 안전성을 확인한 말풍선 SVG를 요청한 실제 파일 형식으로 내보낸다. */
const SVG_MIME_TYPE = "image/svg+xml";
const MAX_RASTER_SIDE = 16_384;
const MAX_RASTER_PIXELS = 64 * 1024 * 1024;

function loadSvgImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    const clearHandlers = () => {
      image.onload = null;
      image.onerror = null;
    };
    image.onload = () => {
      clearHandlers();
      resolve(image);
    };
    image.onerror = () => {
      clearHandlers();
      reject(new Error("SVG 이미지를 불러오지 못했어요."));
    };
    try {
      image.src = url;
    } catch (error) {
      clearHandlers();
      reject(error);
    }
  });
}

function rasterDimension(intrinsicSize: number, scale: number): number {
  const size = Math.round(intrinsicSize * scale);
  if (!Number.isFinite(intrinsicSize) || intrinsicSize <= 0 || size < 1 || size > MAX_RASTER_SIDE) {
    throw new Error("SVG 이미지 크기가 래스터 내보내기 범위를 벗어났어요.");
  }
  return size;
}

async function encodeRaster(canvas: HTMLCanvasElement, mimeType: "image/png" | "image/webp"): Promise<Blob> {
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (result) => result ? resolve(result) : reject(new Error(`${mimeType} 인코딩에 실패했어요.`)),
      mimeType,
      0.94,
    );
  });
  // 일부 브라우저는 지원하지 않는 WebP 요청을 PNG로 인코딩하므로 형식과 실제 바이트를 함께 확인한다.
  const bytes = new Uint8Array(await blob.slice(0, 12).arrayBuffer());
  const png = [137, 80, 78, 71, 13, 10, 26, 10];
  const hasSignature = mimeType === "image/png"
    ? bytes.length >= png.length && png.every((byte, index) => bytes[index] === byte)
    : bytes.length === 12
      && bytes[0] === 82 && bytes[1] === 73 && bytes[2] === 70 && bytes[3] === 70
      && bytes[8] === 87 && bytes[9] === 69 && bytes[10] === 66 && bytes[11] === 80;
  if (blob.type !== mimeType || !hasSignature) {
    throw new Error(`${mimeType} 형식과 실제 내보내기 데이터가 일치하지 않아요.`);
  }
  return blob;
}

export async function exportSpeechBubbleSvgAsset(
  svgSource: string,
  format: "svg" | "png" | "webp",
  requestedScale = 2,
): Promise<{ readonly blob: Blob; readonly mimeType: string; readonly safeSvgAuditPassed: true }> {
  if (format !== "svg" && format !== "png" && format !== "webp") {
    throw new Error("지원하지 않는 말풍선 내보내기 형식이에요.");
  }
  // 검증 모듈 오류와 안전하지 않은 문서는 내보내기 전에 차단한다. 대체 문자열 검사로 승인하지 않는다.
  const { verifySvgSafety } = await import("@toonstudio/studio-engine-vello");
  const report = verifySvgSafety(svgSource, { useWasm: false });
  if (report.safe !== true) {
    throw new Error("안전성 검증을 통과하지 못한 SVG는 내보낼 수 없어요.");
  }
  const svgBlob = new Blob([svgSource], { type: SVG_MIME_TYPE });
  if (format === "svg") {
    return { blob: svgBlob, mimeType: SVG_MIME_TYPE, safeSvgAuditPassed: true };
  }
  if (typeof document === "undefined" || typeof Image === "undefined"
    || typeof URL === "undefined" || typeof URL.createObjectURL !== "function"
    || typeof URL.revokeObjectURL !== "function") {
    throw new Error("이 환경에서는 PNG/WebP 이미지를 내보낼 수 없어요.");
  }
  if (!Number.isFinite(requestedScale)) {
    throw new Error("이미지 내보내기 배율은 유한한 숫자여야 해요.");
  }
  const scale = Math.max(1, Math.min(4, requestedScale));
  const mimeType = format === "webp" ? "image/webp" : "image/png";
  const svgUrl = URL.createObjectURL(svgBlob);
  try {
    const image = await loadSvgImage(svgUrl);
    // 생성된 SVG의 실제 문서 크기에는 여백과 말풍선 꼬리가 이미 포함돼 있다.
    const width = rasterDimension(image.naturalWidth, scale);
    const height = rasterDimension(image.naturalHeight, scale);
    if (width * height > MAX_RASTER_PIXELS) {
      throw new Error("이미지가 너무 커서 내보내기 배율이나 말풍선 크기를 줄여야 해요.");
    }
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("캔버스 2D 컨텍스트를 생성하지 못했어요.");
    // onload 콜백 밖에서 그려 drawImage 예외도 호출자에게 정상 전달한다.
    context.drawImage(image, 0, 0, width, height);
    const blob = await encodeRaster(canvas, mimeType);
    return { blob, mimeType, safeSvgAuditPassed: true };
  } finally {
    URL.revokeObjectURL(svgUrl);
  }
}
