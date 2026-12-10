/**
 * 제품 화면 녹화(무음 4~8초) 한 편의 기록. 촬영기·인코더가 `clips/<장면>.generated.ts` 로 적고,
 * `FootageLoop` 가 테마(ink·paper) × 언어(ko·en) × 폭(d·m)에 맞는 파일을 고른다.
 */
import type { Bi } from "../core/print-types";

/** 테마 두 판 × 언어 두 판. ink = 어두운 화면, paper = 밝은 화면. */
export type FootageVariantKey = "ink-ko" | "ink-en" | "paper-ko" | "paper-en";

export const FOOTAGE_VARIANT_KEYS: readonly FootageVariantKey[] = ["ink-ko", "ink-en", "paper-ko", "paper-en"];

/** 인코딩된 파일 한 벌. 720px 폭이 기본이고, 480px 보다 넓게 보일 때만 1440px 를 받는다. */
export interface FootageFile {
  readonly src720: string;
  readonly src1440?: string;
  /** 끝 프레임 WebP. 재생 전·모션 감소·데이터 절약·실패 때 모두 이 그림이 보인다. */
  readonly poster: string;
  /** 720px 파일 바이트(데이터 절약 단추에 보이는 크기). */
  readonly bytes: number;
  readonly width: number;
  readonly height: number;
}

/** 박자: 그 시점에 화면에서 일어나는 일 한 마디. */
export interface FootageBeat {
  readonly at: number;
  readonly label: Bi;
}

export interface FootageClip {
  readonly id: string;
  /** d = 데스크톱 16:10, m = 폰 4:5(그리는 면만 잘라 낸 판). */
  readonly variants: Readonly<Record<FootageVariantKey, { readonly d: FootageFile; readonly m?: FootageFile }>>;
  readonly durationSec: number;
  readonly beats: readonly FootageBeat[];
  readonly label: Bi;
}

/** 언제 `<video>` 를 붙이나: 화면에 반쯤 들어올 때 · 첫 입력 뒤(첫 화면 칸) · 누를 때만(편집기 안·홈 조각). */
export type FootageMountPolicy = "in-view" | "after-input" | "press";

/** 영상을 스스로 붙이지 않는 까닭. null 이면 정책대로 붙일 수 있다. */
export type FootageHoldReason = "reduced-motion" | "calm" | "save-data" | "failed" | null;

/** 정지 그림 자리에서 녹화 한 장면을 가리킨다(포스터 = 끝 프레임). */
export interface FootageStillRef {
  readonly clip: FootageClip;
  readonly variant: FootageVariantKey;
}
