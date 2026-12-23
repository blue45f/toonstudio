/** 가져온 촉을 흉내 내는 시험 그림. 외부 소재를 쓰지 않고, 부를 때마다 같은 그림이 나온다. */

/** 크고 작은 점 60개를 흩뿌린 촉(0..255). 64칸으로 줄이면 작은 점이 뭉개진다. */
export function studioDottedTip(size: number): Uint8Array {
  let state = 0x51f15e;
  const next = () => {
    state = (Math.imul(state, 1_103_515_245) + 12_345) & 0x7fff_ffff;
    return state / 0x7fff_ffff;
  };
  const dots = Array.from({ length: 60 }, () => {
    const turn = next() * 2 * Math.PI, away = next() * 0.86;
    return { x: Math.cos(turn) * away, y: Math.sin(turn) * away, radius: 0.012 + next() ** 3 * 0.11 };
  });
  return Uint8Array.from({ length: size * size }, (_, index) => {
    const x = (index % size + 0.5) / size * 2 - 1, y = (Math.floor(index / size) + 0.5) / size * 2 - 1;
    const outside = Math.min(...dots.map((dot) => Math.hypot(x - dot.x, y - dot.y) - dot.radius));
    return Math.round(255 * Math.min(1, Math.max(0, 0.5 - outside * size / 2)));
  });
}
