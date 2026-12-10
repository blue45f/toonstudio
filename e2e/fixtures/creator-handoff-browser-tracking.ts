/** 초당 64px 움직이는 40×40 무늬. 위치 판정은 편집기의 추적·보간 함수와 독립적으로 계산한다. */
export function drawMovingPattern(context: CanvasRenderingContext2D, frame: number) {
  context.fillStyle = "#202020";
  context.fillRect(0, 0, 256, 144);
  for (let y = 0; y < 10; y += 1) for (let x = 0; x < 10; x += 1) {
    const gray = 25 + (x * x * 13 + y * y * 17 + x * y) % 225;
    context.fillStyle = `rgb(${gray},${gray},${gray})`;
    context.fillRect(44 + frame * 4 + x * 4, 52 + y * 4, 4, 4);
  }
}

export function measureMovingMask(context: CanvasRenderingContext2D, time: number) {
  const { width, height } = context.canvas;
  const { data } = context.getImageData(0, 0, width, height);
  let white = 0; let sumX = 0; let sumY = 0;
  for (let pixel = 0; pixel < width * height; pixel += 1) {
    if ((data[pixel * 4] ?? 0) <= 128) continue;
    white += 1; sumX += pixel % width; sumY += Math.floor(pixel / width);
  }
  const centerX = white ? sumX / white : null;
  const centerY = white ? sumY / white : null;
  const expectedX = time >= 0.25 && time < 1.75 ? 63.5 + Math.floor(time * 16) * 4 : null;
  // 두 화면의 포인터 좌표 반올림과 실제 WebM 양자화만 허용한다.
  const passed = expectedX === null ? white === 0
    : white >= 1400 && white <= 1850 && centerX !== null && centerY !== null
      && Math.abs(centerX - expectedX) <= 3 && Math.abs(centerY - 71.5) <= 3;
  return { time, white, centerX, centerY, expectedX, passed };
}
