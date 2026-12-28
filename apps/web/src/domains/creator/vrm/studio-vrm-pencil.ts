/** +Y가 흑연심 방향이다. 손 소켓과 육각 몸통이 같은 미터 단위 치수를 쓴다. */
export const PENCIL_GRIP_Y = 0.058;
export const PENCIL_BARREL_RADIUS = 0.005;
export const PENCIL_ERASER_END = -0.070;
export const PENCIL_SHARPENED_START = 0.070;
export const PENCIL_GRAPHITE_END = 0.101;

type PencilFactory = Pick<typeof import("three"), "BufferGeometry" | "Float32BufferAttribute">;
type Rgb = readonly [number, number, number];
type Finish = Rgb | ((segment: number) => Rgb);

// 정점 색은 재질의 sRGB 입력과 달리 선형 RGB로 저장한다.
function linearColor(hex: string): Rgb {
  const value = Number.parseInt(hex.slice(1), 16);
  const channel = (byte: number) => {
    const c = byte / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return [channel(value >> 16), channel((value >> 8) & 255), channel(value & 255)];
}

function shade([r, g, b]: Rgb, amount: number): Rgb {
  return [r * amount, g * amount, b * amount];
}

// 각 면을 네 칸으로 나누면 육각 축과 원형 금속 띠, 깎은 심을 이음새 없이 연결할 수 있다.
const directions = Array.from({ length: 24 }, (_, i) => {
  const angle = i * Math.PI / 12;
  const hexScale = Math.cos(Math.PI / 6) / Math.cos(((i % 4) - 2) * Math.PI / 12);
  return { x: Math.cos(angle), z: Math.sin(angle), hexScale };
});

export function buildPencilGeometry(three: PencilFactory, paint: string) {
  const positions: number[] = [], colors: number[] = [], indices: number[] = [];
  let base = { y: PENCIL_ERASER_END, radius: 0, hexagonal: false };

  // 같은 모서리에서도 면마다 법선과 색을 따로 둔다. 양 끝의 축점은 삼각형 하나만 만든다.
  function band(y: number, radius: number, finish: Finish, hexagonal = false) {
    const top = { y, radius, hexagonal };
    for (let i = 0; i < directions.length; i++) {
      const j = (i + 1) % directions.length;
      const rgb = typeof finish === "function" ? finish(i) : finish;
      function point(ring: typeof base, index: number) {
        const { x, z, hexScale } = directions[index];
        const r = ring.radius * (ring.hexagonal ? hexScale : 1);
        positions.push(x * r, ring.y, z * r);
        colors.push(...rgb);
        return positions.length / 3 - 1;
      }
      const a = point(base, i), b = point(top, i);
      const c = base.radius ? point(base, j) : a;
      const d = top.radius ? point(top, j) : b;
      if (a !== c) indices.push(a, b, c);
      if (b !== d) indices.push(c, b, d);
    }
    base = top;
  }

  // 둥근 분홍 지우개와 두 줄로 눌러 고정한 금속 띠. 얇은 반사광은 작은 컷에서도 남긴다.
  band(PENCIL_ERASER_END, 0.0035, linearColor("#ffc1b5"));
  band(-0.0693, 0.0042, linearColor("#fba399"));
  band(-0.061, 0.0042, linearColor("#ea827d"));
  band(-0.0605, 0.0042, linearColor("#af4f58"));
  const silver = linearColor("#d6e4f0");
  const metal = (i: number) => shade(silver, 0.42 + 0.58 * Math.cos(i * Math.PI / 6) ** 6);
  const groove = linearColor("#5b6880");
  band(-0.060, 0.005, silver);
  band(-0.058, 0.005, metal);
  band(-0.0575, 0.0047, groove);
  band(-0.057, 0.005, silver);
  band(-0.051, 0.005, metal);
  band(-0.0505, 0.0047, groove);
  band(-0.050, 0.005, silver);
  band(-0.048, 0.005, metal);
  band(-0.0475, PENCIL_BARREL_RADIUS, groove, true);

  // 도색 면과 깎인 나무결만 명암을 달리하고 심까지 연속해서 가늘어진다.
  const lacquer = linearColor(paint);
  const facets = [1, 0.86, 0.70, 0.82, 0.95, 0.88];
  band(PENCIL_SHARPENED_START, PENCIL_BARREL_RADIUS, i => shade(lacquer, facets[Math.floor(i / 4)]), true);
  const cedar = linearColor("#f5cf9b");
  band(0.094, 0.0011, i => shade(cedar, [0.77, 0.93, 1, 0.88][i % 4]));
  const graphite = linearColor("#42465a");
  band(PENCIL_GRAPHITE_END, 0, i => shade(graphite, i % 6 === 0 ? 1 : 0.48));

  const geometry = new three.BufferGeometry();
  geometry.setAttribute("position", new three.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("color", new three.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}
