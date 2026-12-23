import { frozenStatus6Text } from "../status-i18n/studio-runtime-ops-status-i18n";

const MOVED_M = 1e-5;
const millimetres = (distance: number) => Math.round(Math.abs(distance) * 1000);

/** 「발 접지·균형 맞춤」을 누른 뒤의 안내. 균형을 맞추지 못했으면 그렇다고 말하고 할 수 있는 일을 알린다. */
export function groundBalanceStatusText({ floorM, balanceM, limited, balanced }: {
  /** 몸 전체를 위아래로 옮긴 거리. */
  readonly floorM: number;
  /** 상체를 지지 범위 쪽으로 옮긴 거리. */
  readonly balanceM: number;
  /** 관절 이동 한계 때문에 덜 옮겼는지. */
  readonly limited: boolean;
  readonly balanced: boolean;
}): string {
  const floorMoved = Math.abs(floorM) > MOVED_M;
  const bodyMoved = balanceM > MOVED_M;
  if (balanced && !floorMoved && !bodyMoved) {
    return frozenStatus6Text("studio.frozenStatus6.vrmGroundBalance.settled", "현재 자세는 이미 바닥에 접지되어 있고 무게중심도 지지 범위 안에 있어요.");
  }
  return [
    balanced && frozenStatus6Text("studio.frozenStatus6.vrmGroundBalance.applied", "발 접지와 무게중심 보정을 적용했어요."),
    floorMoved && frozenStatus6Text("studio.frozenStatus6.vrmGroundBalance.floor", { millimetres: millimetres(floorM) }, "발 높이를 {millimetres}mm 맞췄어요."),
    bodyMoved && frozenStatus6Text("studio.frozenStatus6.vrmGroundBalance.upperBody", { millimetres: millimetres(balanceM) }, "상체 무게중심을 {millimetres}mm 지지 범위 쪽으로 옮겼어요."),
    limited && frozenStatus6Text("studio.frozenStatus6.vrmGroundBalance.limited", "관절 이동 안전 범위 안에서 가능한 만큼만 적용했어요."),
    !balanced && frozenStatus6Text(
      "studio.frozenStatus6.vrmGroundBalance.outOfReach",
      "무게중심이 지지 범위에서 멀어 상체를 옮겨서는 균형을 맞출 수 없어요. 의자나 벽에 기댄 자세가 아니라면 발 위치를 넓히거나 든 발을 내려 보세요.",
    ),
  ].filter(Boolean).join(" ");
}
