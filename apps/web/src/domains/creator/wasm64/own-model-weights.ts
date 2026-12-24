/**
 * 이용 조건 때문에 앱에 넣지 않는 모델의 가중치를 사용자가 직접 준비했을 때 두는 곳이다. 받아 올 길은 없으므로
 * 등록된 것이 없으면 그 모델의 도구는 늘 실패한다. 화면은 `hasOwnModelWeights`가 참일 때만 그 도구를 보인다.
 */
export type OwnWeightsModel = "tag2pix" | "animegan2-paprika";

const weights = new Map<OwnWeightsModel, Uint8Array>();

/** 가중치를 등록한다. `null`이면 해제한다. */
export function registerOwnModelWeights(model: OwnWeightsModel, bytes: Uint8Array | null): void {
  if (bytes) weights.set(model, bytes);
  else weights.delete(model);
}

export const hasOwnModelWeights = (model: OwnWeightsModel): boolean => weights.has(model);
export const ownModelWeights = (model: OwnWeightsModel): Uint8Array | undefined => weights.get(model);
