import type { BgPrimitive } from "../workspace/background-3d-metadata";

/** 기존 상자만 써서 각 부재를 장면에서 따로 선택하고 선화로 추출할 수 있게 한다. */
function member(
  id: string, position: BgPrimitive["position"], scale: BgPrimitive["scale"], color: string,
  rotation: BgPrimitive["rotation"] = [0, 0, 0],
): BgPrimitive {
  return { kind: "box", id: "skp-arch-" + id, name: id, tags: ["Arch_Opening"], position, scale, rotation, color };
}

/** 내측 반타원의 현 위에 아치돌을 얹는다. 높이가 낮을 때도 통로 안으로 돔이 내려오지 않는다. */
export function buildStonePortal(w: number, h: number, d: number, detail: number): BgPrimitive[] {
  const stone = Math.min(w * 0.095, h * 0.105);
  const radius = w / 2 - stone;
  const rise = Math.min(radius, h * 0.4);
  const steps = 2 * detail + 1;
  const delta = Math.PI / steps;
  const spring = h - rise * Math.cos(delta / 2) - stone * 1.25;
  const parts: BgPrimitive[] = [];
  for (const side of [-1, 1]) {
    const id = side < 0 ? "left" : "right";
    const x = side * (radius + stone / 2);
    const base = Math.min(spring * 0.19, stone * 1.15);
    const cap = base * 0.54;
    parts.push(
      member("plinth-" + id, [x, base / 2, 0], [stone * 1.36, base, d * 1.14], "#ac9882"),
      member("frame-" + id, [x, (base + spring - cap) / 2, 0], [stone, spring - cap - base, d], "#decfb9"),
      member("pilaster-" + id, [x, (base + spring - cap) / 2, d * 0.52], [stone * 0.58, spring - cap - base, d * 0.04], "#f0e3cb"),
      member("impost-" + id, [x, spring - cap / 2, 0], [stone * 1.46, cap, d * 1.18], "#bca58b"),
    );
  }
  // 홀수로 나눠 중앙에 쐐기돌 한 개를 놓고, 인접한 돌의 바깥 모서리 사이를 덮는다.
  for (let i = 0; i < steps; i++) {
    const a = i * delta;
    const b = a + delta;
    const x0 = radius * Math.cos(a), x1 = radius * Math.cos(b);
    const y0 = rise * Math.sin(a), y1 = rise * Math.sin(b);
    const length = Math.hypot(x1 - x0, y1 - y0);
    const nx = (y1 - y0) / length, ny = (x0 - x1) / length;
    const key = i === detail;
    const height = stone * (key ? 1.25 : 1);
    const overlap = Math.min(0.32 * length, height * Math.tan(delta / 2) * radius * rise / ((length / delta) ** 2));
    parts.push(member(key ? "frame-top" : "arch-stone-" + i,
      [(x0 + x1 + nx * height) / 2, spring + (y0 + y1 + ny * height) / 2, 0],
      [length + 2 * overlap, height, d * (key ? 1.2 : i % 2 ? 1 : 1.035)],
      key ? "#c39559" : i % 2 ? "#d2bea5" : "#e3d3ba", [0, 0, Math.atan2(-nx, ny)]));
  }
  return parts;
}

/** 양쪽 사선창과 전면 분할창. 모든 막대와 유리는 각 구간의 같은 로컬 축을 따른다. */
export function buildGlazedBay(w: number, h: number, d: number, panes: number): BgPrimitive[] {
  const frame = Math.min(0.095, w * 0.16 / panes, h * 0.07, d * 0.12);
  const metal = "#395566";
  const parts: BgPrimitive[] = [];
  const corners = [[-w / 2, -d / 2], [-w * 0.29, d / 2], [w * 0.29, d / 2], [w / 2, -d / 2]] as const;
  corners.forEach(([x, z], i) => {
    parts.push(member("post-" + i, [x, h / 2, z], [frame, h, frame], metal));
    const next = corners[i + 1];
    if (!next) return;
    const dx = next[0] - x, dz = next[1] - z;
    const span = Math.hypot(dx, dz);
    const yaw = -Math.atan2(dz, dx);
    const panel = (name: string, u: number, y: number, width: number, height: number, depth: number, color: string) => {
      parts.push(member("bay-" + i + "-" + name, [x + dx * u / span, y, z + dz * u / span],
        [width, height, depth], color, [0, yaw, 0]));
    };
    const n = i === 1 ? panes : 1;
    const pitch = span / n;
    const split = h * 0.74;
    panel("sill", span / 2, frame / 2, span + frame, frame, frame * 1.8, "#9b7855");
    panel("crown", span / 2, h - frame / 2, span + frame, frame, frame * 1.35, "#69838c");
    panel("transom", span / 2, split, span - frame, frame * 0.6, frame * 0.9, metal);
    for (let j = 0; j < n; j++) {
      if (j > 0) panel("mullion-" + j, pitch * j, h / 2, frame, h - 2 * frame, frame, metal);
      const bottom = split - frame * 0.3, top = split + frame * 0.3;
      panel("glass-lower-" + j, pitch * (j + 0.5), (bottom + frame) / 2, pitch - frame, bottom - frame, frame * 0.18, "#9acddd");
      panel("glass-upper-" + j, pitch * (j + 0.5), (top + h - frame) / 2, pitch - frame, h - frame - top, frame * 0.18, "#c1e0ec");
    }
  });
  return parts;
}
