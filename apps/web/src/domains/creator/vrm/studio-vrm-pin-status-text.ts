import { frozenStatus6Text } from "../status-i18n/studio-runtime-ops-status-i18n";

/** 고정한 손·발을 제자리에 둔 채로는 만들 수 없는 자세일 때. */
export function pinOutOfReachText(): string {
  return frozenStatus6Text("studio.frozenStatus6.vrmPins.outOfReach", "고정한 손·발이 닿지 않는 자세예요. 고정점을 풀거나 옮겨 주세요.");
}

/** 고른 자세를 입히려고 닿지 않는 고정점을 풀었을 때. */
export function pinReleasedText(): string {
  return frozenStatus6Text("studio.frozenStatus6.vrmPins.released", "고정한 손·발이 닿지 않는 자세라 고정점을 풀고 적용했어요.");
}

/** 고정점 때문에 명령을 되돌렸을 때. 까닭을 뒤에 붙인다. */
export function pinRolledBackText(reason: string): string {
  return frozenStatus6Text("studio.frozenStatus6.vrmPins.rolledBack", { reason }, "변경 전 상태로 되돌렸어요. {reason}");
}
