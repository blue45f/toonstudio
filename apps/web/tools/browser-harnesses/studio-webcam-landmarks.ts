// 검출기만 대체한다. 실제 비디오에서 읽은 밝기에 따라 양팔을 올리거나 내린다.
// 관절 각도, 손가락, 가시성 판정은 제품 코드에서 계산한다.
const pixel = document.createElement("canvas").getContext("2d", { willReadFrequently: true });

function pose(video: HTMLVideoElement) {
  if (!pixel) throw new Error("비디오 프레임을 읽을 수 없습니다.");
  pixel.drawImage(video, 0, 0, 1, 1);
  const up = pixel.getImageData(0, 0, 1, 1).data[0] > 128;
  const points = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, z: 0, visibility: 1 }));
  for (const side of [0, 1]) {
    const sign = side ? -1 : 1;
    const joint = (index: number, x: number, y: number) =>
      Object.assign(points[index + side], { x: 0.5 + sign * x, y });
    joint(11, 0.12, 0.4);
    joint(13, 0.23, up ? 0.24 : 0.56);
    joint(15, 0.32, up ? 0.1 : 0.7);
    joint(23, 0.08, 0.62);
  }
  return { landmarks: [points], worldLandmarks: [points] };
}

function hand() {
  const points = Array.from({ length: 21 }, (_, i) => ({ x: 0.82 + i * 0.004, y: 0.5 - i * 0.01, z: 0 }));
  return { landmarks: [points], worldLandmarks: [points], handedness: [[{ categoryName: "Left", score: 0.99 }]] };
}

function detector(detectForVideo: (video: HTMLVideoElement) => object) {
  return { createFromOptions: async () => ({ detectForVideo, close() {} }) };
}

export async function loadStudioMediaPipeVisionModule() {
  return { FaceLandmarker: detector(() => ({})), PoseLandmarker: detector(pose), HandLandmarker: detector(hand) };
}

export function runStudioMediaPipeVisionTaskCreation<T>({ create }: { create: () => Promise<T> }) {
  return create();
}
