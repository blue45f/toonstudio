import type { El } from "../studio-element-model";
import type {
  StudioAutoColorHintImageDataLike, StudioAutoColorHintPlan, StudioAutoColorHintRequest, StudioAutoColorHintSeed,
} from "../studio-auto-color-hints";
import type { StudioAutoColorLayerPairOutput } from "./studio-auto-color-layer-pair";

/** 문서 이미지의 이름·표시·잠금·그룹 메타데이터까지 포함하는 정본 타입. */
export type StudioAutoColorWorkflowImage = Extract<El, { type: "image" }>;

export type StudioAutoColorCharacterInput =
  | { readonly kind: "strokes"; readonly revision: number; readonly seeds: readonly StudioAutoColorHintSeed[] }
  | { readonly kind: "image"; readonly layerId: string };

export interface StudioAutoColorWorkflowRecipe {
  readonly sourceLayerId: string;
  readonly character: StudioAutoColorCharacterInput;
  readonly backgroundLayerId?: string;
  readonly splitBackground: boolean;
}
export interface StudioAutoColorWorkflowSourceOption {
  readonly id: string;
  readonly name: string;
  /** 원본 src의 식별자. 큰 data URL을 다시 직렬화하거나 해시하지 않는다. */
  readonly contentKey: string;
  readonly geometryKey: string;
  readonly hidden: boolean;
  readonly unavailableReason: string | null;
}
export type StudioAutoColorBackgroundStatus = "disabled" | "missing" | "empty" | "separated";

/** 실제 문서 입력의 불변 snapshot. strokes는 저장 레이어인 것처럼 ID를 만들지 않는다. */
export interface StudioAutoColorWorkflowBasis {
  readonly scopeKey: string;
  readonly toolKey: string;
  readonly selectedLayerId?: string;
  readonly sourceWorkId: string | null;
  readonly groupKey: string;
  readonly recipe: StudioAutoColorWorkflowRecipe;
  readonly source: StudioAutoColorWorkflowImage;
  readonly characterImage: StudioAutoColorWorkflowImage | null;
  readonly backgroundImage: StudioAutoColorWorkflowImage | null;
}
/** 이 host가 마지막으로 만든 결과만 교체할 수 있는 비영속 수령증. UI는 조립하지 않는다. */
export interface StudioAutoColorWorkflowOwnedReceipt {
  readonly scopeKey: string;
  readonly toolKey: string;
  readonly inputKey: string;
  readonly sourceGroupKey: string;
  readonly groupKey: string;
  readonly sourceAfter: StudioAutoColorWorkflowImage;
  readonly hintsAfter: readonly StudioAutoColorWorkflowImage[];
  readonly outputs: readonly StudioAutoColorWorkflowImage[];
}
export interface StudioAutoColorWorkflowPrepared {
  readonly sourceImage: StudioAutoColorHintImageDataLike;
  readonly plan: StudioAutoColorHintPlan;
  readonly backgroundSeeds: readonly StudioAutoColorHintSeed[];
  readonly backgroundStatus: StudioAutoColorBackgroundStatus;
}
export type StudioAutoColorWorkflowRunner = (
  request: StudioAutoColorHintRequest, signal?: AbortSignal,
) => StudioAutoColorHintPlan | Promise<StudioAutoColorHintPlan>;

export type StudioAutoColorWorkflowApplyResult =
  | { readonly ok: true; readonly owned: StudioAutoColorWorkflowOwnedReceipt }
  | { readonly ok: false; readonly reason: string };

export interface StudioAutoColorWorkflowPort {
  readonly scopeKey: string;
  readonly toolKey: string;
  readonly selectedLayerId?: string;
  readonly sourceOptions: readonly StudioAutoColorWorkflowSourceOption[];
  /** 성공한 자체 커밋 뒤, 호스트가 직전 레이어 투영을 아직 읽고 있는지 확인한다. */
  isOwnCommitProjectionPending?(owned: StudioAutoColorWorkflowOwnedReceipt): boolean;
  /** 순수 검사/획득이다. 진행 중인 계산을 취소하지 않는다. */
  begin(
    recipe: StudioAutoColorWorkflowRecipe, owned?: StudioAutoColorWorkflowOwnedReceipt | null,
  ): StudioAutoColorWorkflowBasis | null;
  /** 명시 사용자 동작 전용. begin과 automatic apply는 선택을 바꾸지 않는다. */
  selectSource(layerId: string, owned?: StudioAutoColorWorkflowOwnedReceipt | null): boolean;
  prepare(
    basis: StudioAutoColorWorkflowBasis, signal?: AbortSignal, onRun?: StudioAutoColorWorkflowRunner,
  ): Promise<StudioAutoColorWorkflowPrepared>;
  apply(
    output: StudioAutoColorLayerPairOutput, basis: StudioAutoColorWorkflowBasis,
    owned?: StudioAutoColorWorkflowOwnedReceipt | null, options?: { readonly automatic?: boolean },
  ): StudioAutoColorWorkflowApplyResult;
  /** 현재 계산만 무효화한다. 수령증을 버리지 않아 새 힌트 revision으로 재실행할 수 있다. */
  cancel(): void;
}
