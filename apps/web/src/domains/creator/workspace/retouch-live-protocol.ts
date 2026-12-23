/** 긋는 동안 픽셀 획을 계산하는 Worker와 주고받는 말. */

import type { WetMixSettings } from "../brush/studio-wet-mix";
import type { StudioWetMixModel } from "../brush/studio-wet-mix-model";
import type { DodgeBurnSettings } from "./dodge-burn";
import type { RetouchDirtyRect } from "./retouch-stroke-session";
import type { SmudgeStrokeOptions } from "./smudge";

/** 크기는 모두 그림의 원래 픽셀이다. */
export type RetouchLiveTool =
  | { readonly kind: "smudge"; readonly radiusPx: number; readonly strength: number; readonly options: SmudgeStrokeOptions }
  | { readonly kind: "dodge-burn"; readonly settings: DodgeBurnSettings }
  | { readonly kind: "wet-mix"; readonly settings: WetMixSettings };

/** 그림의 픽셀을 이미 읽은 모양(엔진이 받는 것)과, 아직 읽지 않은 비트맵(Worker로 보내는 것). */
export interface RetouchLiveOpen<Source> {
  readonly type: "open";
  readonly width: number;
  readonly height: number;
  readonly pixels: Source;
}

/** 이 방식으로 섞는 데 필요한 표를 미리 굽는다. 첫 획이 기다리지 않게 한다. 답은 없다. */
export interface RetouchLiveWarm {
  readonly type: "warm";
  readonly mixModel: StudioWetMixModel;
}

export type RetouchLiveStrokeRequest =
  /** margin 은 돌려주는 네모의 둘레에 더 붙일 픽셀이다. 보기를 줄일수록 화면의 한 픽셀이 더 넓은 자리를 읽는다. */
  | { readonly type: "begin"; readonly stroke: number; readonly tool: RetouchLiveTool; readonly margin: number }
  /** 새로 온 점들. 점마다 x, y, 크기 배율, 세기 배율(`RetouchDabPoint`)을 차례로 적는다. */
  | { readonly type: "points"; readonly stroke: number; readonly samples: Float64Array }
  | { readonly type: "end"; readonly stroke: number }
  /** 획을 긋기 전으로 되돌린다. 바뀐 네모 없이 끝났다고만 답한다. */
  | { readonly type: "cancel"; readonly stroke: number };

export type RetouchLiveRequest = RetouchLiveOpen<Uint8ClampedArray> | RetouchLiveWarm | RetouchLiveStrokeRequest;
export type RetouchLiveWorkerRequest = RetouchLiveOpen<ImageBitmap> | RetouchLiveWarm | RetouchLiveStrokeRequest;

/** 점을 받을 때마다 하나씩 돌려준다. 바뀐 것이 없으면 네모와 픽셀이 없다. */
export interface RetouchLiveFrame {
  readonly type: "frame";
  readonly stroke: number;
  readonly rect: RetouchDirtyRect | null;
  readonly data: Uint8ClampedArray<ArrayBuffer> | null;
  /** 이 획의 마지막 네모. */
  readonly done: boolean;
}

export type RetouchLiveWorkerResponse = RetouchLiveFrame | { readonly type: "failure"; readonly message: string };

/** 한 획이 찍을 수 있는 도장 수. 긋는 동안에는 새 도장만 계산하므로 한 번에 굽는 경로보다 훨씬 길게 허용한다. */
export const RETOUCH_LIVE_MAX_DABS = 100_000;
