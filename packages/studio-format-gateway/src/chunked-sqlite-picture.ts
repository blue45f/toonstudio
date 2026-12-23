/**
 * @file chunked-sqlite-picture.ts
 * @description `.clip`에서 푼 직선 알파 그림과 그 밉맵 단계. 이미지 소재(설계 문서 3.18절)와 끝 모양 그림(3.19절)이 같이 쓴다.
 */

/** 직선 알파 RGBA8 그림. */
export interface ClipPicture {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8Array;
}

/**
 * 가로·세로를 반으로 줄인다(R1: 네 화소의 평균. R0: 저장된 단계의 크기는 반으로 나눠 버린 값이다). 색은 알파로 무게를 둔 평균이다.
 */
export function halveClipPicture({ width, height, data }: ClipPicture): ClipPicture {
  const [halfWidth, halfHeight, stride] = [width >> 1, height >> 1, width * 4];
  const half = new Uint8Array(halfWidth * halfHeight * 4);
  for (let y = 0, o = 0; y < halfHeight; y += 1) {
    for (let x = 0, p = y * 2 * stride; x < halfWidth; x += 1, o += 4, p += 8) {
      const [a, b, c, d] = [data[p + 3]!, data[p + 7]!, data[p + stride + 3]!, data[p + stride + 7]!];
      const alpha = a + b + c + d;
      if (alpha === 0) continue;
      for (let k = 0; k < 3; k += 1) half[o + k] = Math.round((a * data[p + k]! + b * data[p + 4 + k]! + c * data[p + stride + k]! + d * data[p + stride + 4 + k]!) / alpha);
      half[o + 3] = (alpha + 2) >> 2;
    }
  }
  return { width: halfWidth, height: halfHeight, data: half };
}

/** 줄인 단계의 최대(25 %). R0의 그림은 모두 100·50·25% 세 단계다. */
const MAX_REDUCTIONS = 2;

const reducedPictures = new WeakMap<ClipPicture, ClipPicture>();

/** 그리는 배율 `ratio`보다 작지 않은 가장 작은 단계와 그 단계의 배율. 같은 그림의 단계는 한 번만 만든다. */
export function reduceClipPicture(image: ClipPicture, ratio: number): { readonly picture: ClipPicture; readonly share: number } {
  let picture = image;
  let share = 1;
  for (let step = 0; step < MAX_REDUCTIONS && ratio <= share / 2 && picture.width > 1 && picture.height > 1; step += 1) {
    const reduced = reducedPictures.get(picture) ?? halveClipPicture(picture);
    reducedPictures.set(picture, reduced);
    picture = reduced;
    share /= 2;
  }
  return { picture, share };
}
