import type { ExtremeDeviceLossDrillResult } from "./studio-worker-protocol";

type DrillEvidence = Pick<ExtremeDeviceLossDrillResult, "crcParityMatched" | "zeroCowSlabLeakVerified" | "recoveryFrames">;

/** CPU 아틀라스 없는 경로의 CRC 미검증을 실제 복구 통과로 표시하지 않는다. */
export function formatStudioDeviceLossDrillStatus(result: DrillEvidence): string {
  if (!result.zeroCowSlabLeakVerified) {
    return "GPU 복구 시험 완료 · 슬랩 누수 불변식 검증 실패";
  }
  if (result.crcParityMatched === true) {
    return `GPU 복구 통과 · CRC32 일치 (${result.recoveryFrames}프레임 재수화 · 슬랩 누수 0건)`;
  }
  if (result.crcParityMatched === null) {
    return `GPU 복구 시험 완료 · GPU 상주 버퍼의 전체 픽셀 일치 미검증 (CPU 아틀라스 생략 · ${result.recoveryFrames}프레임 재수화 · 슬랩 누수 0건)`;
  }
  return "GPU 복구 완료 · 아틀라스 체크섬 재검증 필요";
}
