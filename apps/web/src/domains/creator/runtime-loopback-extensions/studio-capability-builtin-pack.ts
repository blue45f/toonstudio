/**
 * 스튜디오 런타임 허브 내장 진단 서브시스템 통합 지연 모듈 팩.
 * - 내장 서브시스템이 호출하는 커널 모듈을 단일 지연 청크로 묶어 동적 엔트리 분할 폭증을 줄인다.
 */
import * as liveRelief from "../brush/studio-tactile-physical-relief-runtime";
import * as wave54 from "../wasm64/fast-anything-kernels";
import * as wave55 from "../wasm64/3d-parametric-cad";
import * as wave62 from "../wasm64/tactile-impasto-granulation";
import * as wave63 from "../wasm64/multivendor-gpu-npu-hal";
import * as wave64 from "../wasm64/neural-brush-3dgs-provenance";
import * as wave65 from "../wasm64/native-gpu-npu-bridge";
import * as wave66 from "../wasm64/slang-neural-seethrough-manganinja";
import * as wave67 from "../wasm64/stroke-vectorizer-selfheal-lan-mesh";

export const BUILTIN_RUNTIME_HUB_MODULES = {
  liveRelief,
  wave54,
  wave55,
  wave62,
  wave63,
  wave64,
  wave65,
  wave66,
  wave67,
} as const;
