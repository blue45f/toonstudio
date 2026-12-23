/**
 * @file chunked-sqlite-effect-types.ts
 * @description `.clip` 레이어 효과 설정의 타입. 가져오기의 공개 타입(`chunked-sqlite-document-types.ts`)이 쓴다. 사실의 출처와 근거 수준은 설계 문서 3.11절에 있다.
 */

import type { ClipRgb } from "./chunked-sqlite-layer-color";

/**
 * 레이어 효과의 종류(설계 문서 3.11절): `edge` 테두리, `water-edge` 수채 경계(둘 다 `EffectEdge`의 테두리 효과이고 `EffectWaterEdge` 절의 종류
 * 칸이 1이면 수채 경계다), `tone` 톤(`EffectTone`), `texture-map` 텍스처(`EffectTextureMap`), `line` 선 추출(`EffectLine`).
 */
export type ClipLayerEffectKind = "edge" | "tone" | "texture-map" | "water-edge" | "line";

/** 그림을 몇 단계의 농도로 나누는 설정: 켜짐과 (밝기 문턱 0~255, 농도 %) 쌍. CSP는 이 쌍으로 256칸 농도 조회표를 만든다(R1). */
export interface ClipPosterize {
  readonly enabled: boolean;
  readonly levels: readonly { readonly threshold: number; readonly density: number }[];
}

/** `Layer.LayerEffectInfo`를 푼 결과(설계 문서 3.11절). 효과는 적용하지 않는다. */
export interface ClipLayerEffects {
  /** 머리의 판(0~2). */
  readonly version: number;
  /** 켜진 효과(절 순서. 테두리 효과는 종류에 따라 `edge`나 `water-edge` 하나다). */
  readonly enabled: readonly ClipLayerEffectKind[];
  /** 테두리 효과의 켜짐·굵기(캔버스 px)·색(8비트)과 두르는 법. 절이 없으면 null이다. 실제로 두르는 법은 `clipLayerEdge`가 정한다. */
  readonly edge: {
    readonly enabled: boolean;
    readonly width: number;
    readonly color: ClipRgb;
    /** 가장자리를 부드럽게 두르는지(31차 개정). 칸이 없는 파일은 true다. */
    readonly antiAlias: boolean;
    /** 그림의 불투명도를 테두리가 따르는지(31차 개정). 아니면 조금이라도 칠한 곳은 모두 불투명한 테두리를 두른다. 칸이 없는 파일은 false다. */
    readonly followsOpacity: boolean;
    /** 표현색 미리보기를 건 그림에 두르는지(31차 개정). 아니면 걸기 전의 그림에 두른다. 칸이 없는 파일은 false다. */
    readonly followsPreviewColor: boolean;
  } | null;
  /**
   * 톤 효과의 설정(12차 개정). 절이 없으면 null. 칸의 뜻은 제3자 명세 S1의 검증 기록 V6 6장이고 자리와 형은 R1의 읽기 함수와 같다. 싣지 않는 칸의
   * CSP 이름(19차 개정): +32 `ToneLineAdjust`(줄여서 회색으로 보일 때만 쓴다), +36 늘 0. 거는 법은 `chunked-sqlite-tone-paint.ts`에 있다.
   */
  readonly tone: {
    readonly enabled: boolean;
    /** 선 수의 기준 해상도(dpi). S1이 본 작품 87개에서는 모두 캔버스 해상도와 같았다. */
    readonly resolution: number;
    /** 망점 모양: 1 원, 2 사각, 3 마름모, 4 선, 5 십자, 6 타원, 7 노이즈, 8부터 24까지는 꽃·하트 같은 그림(32차 개정, R1. 1·2·4는 S1도 쟀다). */
    readonly dotShape: number;
    /** 농도 방식: 0 그림의 색, 1 그림의 밝기(검정만 찍는다. 32차 개정, R1), 2 고정(S1). */
    readonly densitySource: number;
    /** 고정 농도(%). */
    readonly fixedDensity: number;
    /** 선 수(선/인치). */
    readonly frequency: number;
    /** 각도(도). */
    readonly angle: number;
    /** 노이즈 망점의 알갱이 크기(`ToneNoiseSize`)와 각도를 따라 늘이는 정도(`ToneNoiseDW`, 32차 개정, R1). 다른 모양에서는 쓰지 않는다. */
    readonly noise: { readonly size: number; readonly stretch: number };
    /**
     * 망점의 격자를 옮긴 거리(px, 32차 개정). CSP가 레이어의 그림 칸을 바꿀 때 망점이 제자리에 남도록 고치는 값(`ToneOffset`)과 사용자가 정한
     * 값(`ToneUserOffset`)을 더해 소수를 버린 것이다. 격자는 레이어의 그림 칸에서 시작한다.
     */
    readonly offset: { readonly x: number; readonly y: number };
    /** 망점을 계산하는 방법의 번호(32차 개정, R1: 100·200·300). 칸이 없는 파일은 선과 노이즈가 100, 나머지가 200이다. */
    readonly calculation: number;
    /** 레이어 불투명도를 톤 농도에 반영하는지(`EffectApplyOpacity`, 16차 개정). 절이 없으면 null. */
    readonly reflectLayerOpacity: boolean | null;
    /** 톤의 포스터화(`EffectTonePosterize`, 16차 개정). 절이 없거나 쌍의 수가 절 길이와 맞지 않으면(CSP는 이때 기본값을 쓴다) null. */
    readonly posterize: ClipPosterize | null;
  } | null;
  /** 텍스처 효과(`EffectTextureMap`, UI의 "Overlay texture", 16차 개정. 19차 개정에서 칸 이름을 바로잡았다). 절이 없으면 null. */
  readonly textureMap: {
    readonly enabled: boolean;
    /** 강도(CSP `TextureMapEffectRate`, UI의 "Strength". R0: 30). 절이 짧으면 null. */
    readonly effectRate: number | null;
    /** 평균 농도(CSP `TextureMapAverageDensity`, 8비트. 파일은 32비트로 펼친 값을 저장한다. R0: 128). 절이 짧으면 null. */
    readonly averageDensity: number | null;
  } | null;
  /**
   * 테두리 효과의 종류와 수채 경계 설정(`EffectWaterEdge`, 16차 개정). 칸 이름은 CSP의 접근 함수 이름(CSP 내부 함수·`AlphaPower`·
   * `ValuePower`·`BlurPower`·`Style`·`Strength`·`Vividness`, 19차 개정)과 맞는다. 절이 40바이트보다 짧거나 없으면 null.
   */
  readonly waterEdge: {
    /** 테두리 효과의 종류(CSP `EdgeType`): 1 수채 경계, 그 밖(R0는 0)은 테두리. 효과가 켜졌는지는 `edge.enabled`다(19차 개정). */
    readonly edgeType: number;
    readonly radius: number;
    readonly opacity: number;
    readonly darkness: number;
    readonly blurWidth: number;
    /** 새 판에만 있는 칸(R0의 40바이트 절에는 없다). 없으면 null(CSP는 스타일 0, 강도 100, 선명도 50으로 읽는다). */
    readonly style: number | null;
    readonly strength: number | null;
    readonly vividness: number | null;
  } | null;
  /** 선 추출의 설정(`EffectLine`, 35차 개정). 절이 없거나 짧으면 null. 선을 찾는 법은 `chunked-sqlite-line-paint.ts`에 있다. */
  readonly line: {
    readonly enabled: boolean;
    /** 진한 곳을 검게 칠하는지와, 칠하기 시작하는 진한 정도(0~255. 파일은 32비트로 펼친 값을 저장한다. R0: 켜짐, 240). */
    readonly black: { readonly enabled: boolean; readonly threshold: number };
    /** 선을 찾기 전에 그림에 거는 포스터화. */
    readonly posterize: ClipPosterize;
    /** 캐니로 찾은 선을 다듬는지. */
    readonly smooths: boolean;
    /** 선을 늘리는 단계 수. 음수면 줄인다. */
    readonly widthTune: number;
    /** 선을 찾는 법: 0은 방향마다 진한 정도의 차이를 보고, 나머지는 캐니다. */
    readonly algorithm: number;
    /** 이보다 크게 진해지는 곳만 선으로 본다(0~255. R0: 15). */
    readonly threshold: number;
    /** 캐니의 두 문턱(0~10. R0: 5와 5). */
    readonly canny: { readonly high: number; readonly low: number };
    /** 아래, 위, 오른쪽, 왼쪽이 더 진한 곳에서 선을 찾는지. */
    readonly directions: readonly [down: boolean, up: boolean, right: boolean, left: boolean];
  } | null;
}
