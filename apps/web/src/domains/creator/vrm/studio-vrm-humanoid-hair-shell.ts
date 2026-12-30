import type { StudioVrmHairPartTransform as HairTransform } from "./studio-vrm-hair-rig";
import { applyTrs, meshLerp, type MeshSkinBinding, type MeshUvRect, type MeshVec3, type SurfaceBuilder } from "./studio-vrm-humanoid-mesh-geometry";
import { shortHairCapAngle, shortHairCrown, type shortHairCapStyle } from "./studio-vrm-short-hair-fit";

/**
 * 단위 구를 파츠 변환에 태워 쌓는다.
 *
 * 캡(두상 덮개)은 방위각에 따라 **덮는 각도를 달리한다** — 앞은 헤어라인에서 끊고 뒤는
 * 목덜미까지 내린다. 대칭 캡(렌더러의 0.7π)은 앞뒤가 같은 높이에서 끊겨 눈·눈썹까지
 * 덮어 버린다. 오버레이 렌더러는 알 수 없는 VRM 의 두상을 추정할 뿐이지만, 여기서는
 * 두개골 실측을 알고 있으므로 실제 머리처럼 앞뒤를 다르게 덮을 수 있다.
 */
export function addHairSphere(
  builder: SurfaceBuilder,
  transform: HairTransform,
  skin: (t: number) => MeshSkinBinding,
  uvRect: MeshUvRect,
  options: {
    readonly columns: number;
    readonly rows: number;
    /** 정면(+Z)에서 덮는 극각. */
    readonly thetaFront: number;
    /** 후두부(−Z)에서 덮는 극각. */
    readonly thetaBack: number;
    /** Break the mathematically perfect helmet silhouette for the skull cap only. */
    readonly sculpt?: boolean;
    readonly portrait?: boolean;
    readonly cut?: ReturnType<typeof shortHairCapStyle>;
  },
): void {
  const [u0, v0, u1, v1] = uvRect;
  const grid: number[][] = [];
  for (let row = 0; row <= options.rows; row += 1) {
    const line: number[] = [];
    for (let column = 0; column <= options.columns; column += 1) {
      const pole = row === 0 || (row === options.rows && options.thetaFront === Math.PI);
      if (options.portrait && pole && column > 0) {
        line.push(line[0]);
        continue;
      }
      const phi = options.portrait && column === options.columns ? 0 : (column / options.columns) * Math.PI * 2;
      // sin(phi) = +1 이 정면(+Z), −1 이 후두부(−Z).
      const frontness = (Math.sin(phi) + 1) / 2;
      const theta = (row / options.rows) * (options.cut ? shortHairCapAngle(options.cut, Math.sin(phi))
        : meshLerp(options.thetaBack, options.thetaFront, frontness));
      const cosTheta = Math.cos(theta);
      const sinTheta = Math.sin(theta);
      const front = Math.max(0, Math.sin(phi));
      const side = Math.abs(Math.cos(phi));
      const temple = options.portrait ? 0.061 * side ** 5 * sinTheta ** 2 : 0;
      const clump = options.sculpt
        ? 1 + 0.018 * Math.sin(phi * 5 + 0.65) * Math.pow(sinTheta, 1.35)
        : 1;
      const crownLift = options.sculpt ? Math.max(0, cosTheta) * (1 - side) * 0.018 : 0;
      const foreheadSetback = options.sculpt ? front * Math.pow(sinTheta, 2.2) * 0.045 : 0;
      const ux = -Math.cos(phi) * sinTheta, uz = Math.sin(phi) * sinTheta;
      const lift = options.cut ? 1 + shortHairCrown(options.cut, ux, cosTheta, uz) : 1;
      const unit: MeshVec3 = options.cut ? [ux * lift, cosTheta * lift, uz * lift] : [
        ux * (clump + temple), cosTheta + crownLift, uz * (clump - foreheadSetback),
      ];
      line.push(
        builder.vertex(
          applyTrs(unit, transform.translation, transform.rotation, transform.scale),
          [
            meshLerp(u0, u1, column / options.columns),
            meshLerp(v0, v1, 1 - row / options.rows),
          ],
          // 로컬 Y +1(위) → −1(아래) 을 체인 파라미터 0 → 1 로 옮긴다.
          skin((1 - cosTheta) / 2),
        ),
      );
    }
    grid.push(line);
  }
  if (options.portrait && options.sculpt) {
    const centre = builder.vertex(transform.translation, [(u0 + u1) / 2, v0], skin(0));
    const edge = grid[options.rows];
    for (let c = 0; c < options.columns; c++) builder.triangle(centre, edge[c + 1], edge[c]);
  }
  for (let row = 0; row < options.rows; row += 1) {
    for (let column = 0; column < options.columns; column += 1) {
      builder.quad(
        grid[row][column],
        grid[row + 1][column],
        grid[row + 1][column + 1],
        grid[row][column + 1],
      );
    }
  }
}
