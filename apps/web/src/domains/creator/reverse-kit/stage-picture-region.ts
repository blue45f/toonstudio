/** 좌표는 원고를 기준으로 한 0~1 비율이다. EXIF 회전을 적용한 미리보기와 같은 방향을 쓴다. */
export type StagePictureRegion = {
  readonly x: number; readonly y: number; readonly width: number; readonly height: number;
};

type Dimensions = { readonly width: number; readonly height: number };
const bound = (value: number, max: number) => Math.max(0, Math.min(value, max));

/** 짧은 변을 기준으로 한 정사각형 또는 인물 세로 구도. 가장자리에서는 중심만 옮긴다. */
export function focusStagePicture(
  image: Dimensions, face: boolean, percent: number, x = 0.5, y = 0.5,
): StagePictureRegion {
  const across = face ? 10 : 7;
  const edge = Math.min(image.width * 10 / across, image.height) * Math.min(100, Math.max(10, percent)) / 100;
  const width = Math.min(1, edge * across / (10 * image.width)), height = Math.min(1, edge / image.height);
  return { x: bound(x - width / 2, 1 - width), y: bound(y - height / 2, 1 - height), width, height };
}

/** 이 함수는 원본 권리 확인과 디코딩이 끝난 뒤에만 호출한다. 원고나 파생 파일을 저장하지 않는다. */
export function detectInStagePicture<T>(
  image: HTMLImageElement,
  region: StagePictureRegion | undefined,
  detect: (input: HTMLImageElement | HTMLCanvasElement) => T,
): T {
  if (!region) return detect(image);
  const { x, y, width, height } = region;
  if (![x, y, width, height].every(Number.isFinite) || x < 0 || y < 0 || width <= 0 || height <= 0
    || x + width > 1 + 1e-8 || y + height > 1 + 1e-8) throw new Error("invalid-picture-region");
  const w = image.naturalWidth * width, h = image.naturalHeight * height;
  const scale = Math.min(1, 1536 / Math.max(w, h));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(w * scale));
  canvas.height = Math.max(1, Math.round(h * scale));
  try {
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("picture-region-unavailable");
    ctx.drawImage(image, image.naturalWidth * x, image.naturalHeight * y, w, h, 0, 0, canvas.width, canvas.height);
    return detect(canvas);
  } finally {
    canvas.width = canvas.height = 0;
  }
}

/** 인물 번호와 위치 설명은 선택한 범위 바깥까지 보이는 원고 미리보기로 되돌린다. */
export function mapStagePicturePoints<T extends { readonly x: number; readonly y: number }>(
  people: T[], region: StagePictureRegion | undefined,
): T[] {
  return region ? people.map(person => ({
    ...person, x: region.x + region.width * person.x, y: region.y + region.height * person.y,
  })) : people;
}
