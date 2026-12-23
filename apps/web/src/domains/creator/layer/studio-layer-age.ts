/** 레이어를 만든 순간이 앞에 오는 UUIDv7. 글자순이 곧 만든 순서다. */
const TIME_ORDERED = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;

let lastMs = 0;
let sequence = 0;

/**
 * 빈 채로 만드는 레이어의 ID. 빈 레이어에는 앞뒤 순서를 알려 줄 요소가 없어서 만든 순서로 자리를 정한다.
 * 같은 순간에 여러 개를 만들어도 순서가 남는다.
 */
export function newStudioLayerId(now: number = Date.now()): string {
  if (now > lastMs) {
    lastMs = now;
    sequence = 0;
  } else if (sequence < 0xfff) {
    sequence += 1;
  } else {
    lastMs += 1;
    sequence = 0;
  }
  const time = lastMs.toString(16).padStart(12, "0");
  // 뒷부분은 무작위 UUID의 변형 자리부터 그대로 쓴다.
  return `${time.slice(0, 8)}-${time.slice(8)}-7${sequence.toString(16).padStart(3, "0")}-${crypto.randomUUID().slice(19)}`;
}

/** `candidate`가 `than`보다 나중에 만든 레이어인가. 예전 ID는 나이를 모르므로 새 레이어보다 먼저인 것으로 본다. */
export function isNewerStudioLayer(candidate: string | undefined, than: string): boolean {
  if (!candidate || !TIME_ORDERED.test(candidate)) return false;
  return !TIME_ORDERED.test(than) || candidate > than;
}
