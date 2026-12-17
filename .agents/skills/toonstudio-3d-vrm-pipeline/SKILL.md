---
name: toonstudio-3d-vrm-pipeline
description: ToonStudio 3D 배경(bg3d)·VRM 캐릭터 조형 및 포저·Lift3D·OpenSKP·glbforge 품질 게이트를 운영하는 스킬. desktop-hero/mobile-hero 예산, groundY=0, 비매니폴드 0건, 헤어 밀착 <=2.5mm, 4단계 Live Ink 브리지, Rights BOM CC0 공개 게이트를 검증한다.
---

# ToonStudio 3D·VRM 파이프라인 및 품질 게이트 (`toonstudio-3d-vrm-pipeline`)

이 스킬은 3D 배경 편집기(`/studio/bg3d`), 3D 캐릭터 조형·포저(`/studio/character`, `/studio/poser` — 구 `apps/character-lab`은 `/studio/character`에 흡수됨), Lift3D(`/studio/lift3d`), OpenSKP(`.skp` 가져오기), GLB/VRM 에셋 제작·검수·카탈로그 공개 작업을 수행할 때 적용한다.

- 3D 거버넌스 정본: `docs/architecture/studio-3d-asset-governance-v1.md`
- 3D 사용·포맷 정본: `STUDIO_3D_DCC_MANUAL.md` (직접 본문 편집 금지, 인앱 정본 수정 후 `pnpm manual:gen`)
- 구현 핵심 경로: `apps/web/src/domains/creator/bg3d/`, `apps/web/src/domains/creator/vrm/`, `apps/web/src/domains/creator/scene-3d/core-runtime/`, `apps/web/src/domains/creator/character-platform/`, `apps/web/src/domains/creator/scene-3d/studio-3d-asset-quality.ts`, `studio-3d-asset-supply.ts`, `studio-3d-asset-refinery.ts`

## 1. `glbforge` 성능 프로필 및 17종 린트 게이트

3D 배경·소품·캐릭터 GLB는 공개·연결 전 반드시 `glbforge` 기준(`scripts/lib/tripo3d-ecosystem-catalog.mts`)을 통과해야 한다.

| 프로필 | 최대 삼각형 | 최대 드로콜 | 최대 텍스처 | 텍스처 바이트 | 텍스처 VRAM | 파일 크기 | 최대 재질 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `desktop-hero` | 500,000 | 8 | 4096 | 12 MiB | 256 MiB | 20 MiB | 4 |
| `mobile-hero` | 150,000 | 4 | 2048 | 4 MiB | 128 MiB | 6 MiB | 2 |
| `product-configurator` | 250,000 | 12 | 2048 | 8 MiB | 128 MiB | 12 MiB | 8 |
| `webtoon-scene-cluster` | 40,000 | 2 | 1024 | 2 MiB | 32 MiB | 2 MiB | 3 |

### 기하·토폴로지·VRM 필수 기준
- **바닥 접지**: 모든 스탠딩 캐릭터·배경 루트는 `groundY = 0`에 정확히 접지한다.
- **토폴로지 무결성**: `topo/non-manifold`(3면 이상 공유 변) **`0건`**, `topo/degenerate-tris`(퇴화 삼각형) **`0건`**, `mat/unused` 미사용 재질 `0건`, 미터(`m`) 단위 정규화(`scene/scale-sanity`).
- **VRM 캐릭터 정밀도**: 헤어 두피 밀착 오차 **`<= 2.5mm`**, 손 포즈 관절·아이템 그립 소켓 정상, 최대 4개 Vertex Influence.
- **VRM 버전 규약**: ToonStudio 내부 편집·라이브러리 정본은 **VRM 1.0**이며, VRM 0.0은 외부 호환 내보내기 전용(`-vrm0`)이다. VRM 0.0에서 누락되는 메타데이터·충돌 반경 차이를 사용자에게 정직하게 안내한다.
- **안전 폴백**: WebGPU/WebGL 미지원 또는 웹캠 권한 거부 환경에서도 크래시 없이 명확한 안내와 2D/대체 미리보기 폴백을 제공한다.

## 2. 8축 품질 Passport · Asset Refinery · Rights BOM CC0

`evaluateStudio3dAssetRelease`가 아래 항목을 fail-closed로 검증한다.

1. **8축 품질 Passport (`studio-3d-asset-quality.ts`)**: `silhouetteAnatomy(15)`, `faceExpression(15)`, `rigDeformation(20)`, `hairClothing(15)`, `materialsRendering(10)`, `editabilityCompatibility(10)`, `runtimePerformance(10)`, `rightsProvenance(5)`.
   - 등급: `s_hero >= 92`, `a_production >= 85`, `b_background >= 75`, 미만 `quarantine`.
   - 런타임 프로필: `r3_hero`(140k tri / 20 DC), `r2_standard`(80k / 14 DC), `r1_mobile`(40k / 10 DC), `r0_crowd`(15k / 5 DC). **`source_master`는 편집 원본이므로 공개 불가(`source_master_not_publishable`).**
   - 점수가 높아도 하드 실패(관통·메시 붕괴·잘못된 Bind Pose·필수 재질 누락·권리 누락·예산 초과·스트레스 포즈/렌더 QA 미완료)가 1건이라도 있으면 공개를 차단한다.
2. **Asset Refinery 상태 기계 (`studio-3d-asset-refinery.ts`)**:
   - `received → quarantined → rights_checked → analyzed → normalized → [repaired] → optimized → technical_qa → render_qa → art_review → approved → published`.
   - 단계 건너뛰기·시간 역행 금지. 각 이벤트는 담당자·사유·산출물 SHA-256을 불변 기록한다.
3. **Rights BOM · CC0 공급 게이트 (`studio-3d-asset-supply.ts`, `assets/cc0-asset-delivery.ts`)**:
   - `unknown` 권리는 절대 허용으로 승격하지 않는다.
   - 공개 카탈로그 에셋은 `commercialUse`, `redistribution`, `derivatives`, `publicCatalog` 모두 명시적 `allowed`여야 하며, CC0 에셋은 `CC0-1.0` 원문·원출처·해시 검증을 통과해야 한다.
   - `NC`, `GPL`, 일반 상용 EULA, `private_user` 업로드는 별도 계약 없이 공개 카탈로그로 승격하지 않는다.

## 3. Lift3D · OpenSKP · 4단계 Live Ink 브리지 규칙

- **OpenSKP (`.skp` 브라우저 가져오기)**:
  - 외부 서버로 파일을 보내지 않고 브라우저 Dedicated Worker에서 GLB로 변환한다.
  - 크기·시간 한도: 데스크톱 128~256MiB(워커 미지원 시 2MiB 이하), 모바일 32MiB, 90초 초과 시 중단.
  - SketchUp 인치 단위 이상 감지 시 미터/센티미터/밀리미터/인치 단위 확인 모달과 변환 보고서(삼각형·재질·누락 텍스처·면 방향 경고)를 표시한다.
- **Lift3D (`/studio/lift3d`)**: 브라우저 내부 처리 및 검증된 가져오기 경로를 거쳐 텍스처 포함 GLB로 내보낸다.
- **통합 3D 스테이지 4단계 모드 바 & Live Ink 브리지**:
  - 상단 4단계: `공간 조립(Build)` → `캐릭터 포즈(Pose)` → `카메라 컷(Shot)` → `선화 브리지(Live Ink)`.
  - Split-Wipe 실시간 선화 추출과 가림 벽 자동 투명화, `원고 컷에 바로 굽기` CTA를 제공한다.
  - 2D 캔버스로 보낸 뒤의 선 다듬기·지우개 보정은 원본 3D 장면과 분리된 별도 레이어에서 수행해 비파괴 원고 연결을 유지한다.

## 4. 실무 즉시 실행 검증 명령

```sh
# 1) VRM 에셋 정합성 및 기술 차단 목록 동기화 검사
pnpm run check:studio-vrm-assets

# 2) CC0 라이선스 분류 · 번들 권리 · 유사성 엄격 감사
pnpm run audit:studio-cc0-classification
pnpm run verify:creator-bundle-pack-rights
pnpm run verify:asset-postcuration

# 3) 3D 전문 워크스페이스 · 인플레이스 · 웹 저작 단위 검증
pnpm run verify:studio-3d-professional-completion
pnpm run verify:studio-3d-inplace
pnpm run verify:studio-3d-web-authoring

# 4) 3D 실브라우저 시각 · WebGPU · VRM 컷 검증
pnpm run verify:studio-3d-visual
pnpm run verify:studio-character-sculpt
pnpm run verify:studio-bg3d-webgpu-engine

# 5) MCP 3D/VRM 적합성 도구 점검 (CLI 진단)
node tools/toonstudio-mcp/cli.mjs doctor
```

## 5. 체크리스트

- [ ] `glbforge` `desktop-hero`·`mobile-hero` 프로필 기준(삼각형·드로콜·재질·텍스처·파일 크기)을 모두 충족했는가
- [ ] `groundY = 0`, 비매니폴드 `0건`, 퇴화 삼각형 `0건`, VRM 헤어 밀착 `<= 2.5mm`를 확인했는가
- [ ] 8축 품질 Passport, Refinery 영수증, Rights BOM(`CC0-1.0` 또는 명시적 상업 허용)의 에셋 ID·버전이 일치하는가
- [ ] WebGPU/WebGL 미지원 또는 웹캠 거부 시 크래시 없이 폴백 UI가 렌더링되는가
- [ ] 3D 모듈이 Studio 초기 정적 번들로 새지 않았는가(`pnpm run check:studio-eager-graph`)

## 6. 절대 금지 가드레일

- 시뮬레이터·폴리곤 수 통과만으로 3D 에셋 완료를 보고하지 않는다(실제 `glbforge` 및 렌더/포즈 확인 필수).
- `source_master` 원본이나 권리 `unknown`/`NC`/`GPL` 에셋을 공개 카탈로그에 올리지 않는다.
- 시각·해부학·표정 아트 검수 점수를 자동 기술 점수로 위조하거나 하드 실패를 우회하지 않는다.
- Three.js 실패 뒤 Babylon.js를 자동 마운트하는 은밀한 폴백을 넣지 않는다.
