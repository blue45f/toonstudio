/**
 * Lift3D 깊이장 프로파일 상수·타입 계약.
 *
 * `wasm64/scene3d-accelerator`가 상위 `lift3d/` 계약을 역참조하지 않도록 순수 정의를 리프 레이어에 둔다.
 */

export const STUDIO_LIFT3D_DEPTH_PROFILES = ["round", "soft", "slab", "relief"] as const;
export type StudioLift3dDepthProfile = (typeof STUDIO_LIFT3D_DEPTH_PROFILES)[number];
