# ToonStudio Character Lab (보관 기록)

> **상태: 보관(archived, 2026-11-27).** 독립 실험 앱 `apps/character-lab`은 2026-11-27에 ToonStudio 본 서비스 3D 캐릭터 셰이퍼(`/studio/character`)로 핵심 기능을 흡수한 뒤 퇴역했습니다.
>
> - 화풍 팩 8종 · 27채널 OKLab 색 조화 계약 → `@toonstudio/studio-project-model/character-style` 및 `apps/web/src/domains/creator/character-platform/sculpt-workspace/`
> - 모듈형 캐릭터 키트 · 얼굴 필드 · 품질 게이트 계약 → `@toonstudio/studio-project-model/character-kit`
> - Blender 제작 키트·캐릭터·소품 GLB 원본 → `data/character-studio-assets/`
> - 기존 `/character-lab`, `/studio/character-lab` URL은 `/studio/character`로 자동 리다이렉트되며 구버전 레시피·기초 로컬 초안은 읽기 전용으로 계속 가져올 수 있습니다.

역사 기록(2026-10-08, §9 키트 소스 절 추가; 나머지는 2026-10-01 기준). `apps/character-lab`은 네이버웹툰 SHAPER(설치형)와 같은 3D 캐릭터 제작 흐름을
**웹에서** 재현하는 독립 정적 Vite 실험 앱이다(pnpm workspace `@toonstudio/character-lab`). 서버 기능이 없고
운영 배포 대상이 아니며, 모든 입출력은 브라우저 로컬 파일(레시피 JSON·PNG·PSD·GLB)로만 한다.

## 1. 목적과 웹의 차별점

- 15슬롯(얼굴형·눈·눈동자·코·입·귀·헤어·체형·상의·하의·신발·액세서리·표정·포즈·손 포즈) 프리셋 조립,
  체형 9·얼굴 15 파라미터, 표정 12 + FACS 16, 포즈 10·손 포즈 8 + IK·관절 드래그, 헤어·의상 2차 물리,
  PBR/IBL/그림자/후처리/툰 셰이딩, 투명 PNG·레시피·glTF·레이어 PSD 출력, 모델 위 UV 페인트,
  참고 이미지 추천·사진 포즈 인식, Blender 제작 패키지 투입까지가 범위다(격차를 1·2차로 나누지 않는다).
- 설치·플러그인·외부 에디터 없이 URL 하나로 즉시 실행·공유되고, ToonStudio 웹 파이프라인(레시피·PSD)과 바로 이어진다.
  이것이 설치형 SHAPER 대비 유일한 구조적 장점이므로 "웹에서 동작해야 한다"가 모든 엔진 결정의 제약이다.

## 2. 아키텍처 요약

```text
contracts/ (core, 동결)  ──►  state · presets · humanoid · outfit · physics · animation · paint · export · authored · vision
        │                                  (순수 TS, 영역 간 교차 import 금지, 함수는 app/composition.ts가 DI로 주입)
        └────────────────►  render/ (유일한 @babylonjs/* 소유자) ──► babylon-character-engine (동적 import 1곳)
app/shell: LabStoreProvider · engine-session · apply-loop · thumbnail-scheduler · TopBar · FailureBanner · 패널 11개
```

- 데이터 흐름: 패널 → `dispatch(LabCommand)` → `state/lab-store`(1 명령 = history 1단계) → `planApply` → `engine.applyPlan`.
  썸네일은 셸 스케줄러가 직렬로 `engine.renderThumbnail`, 출력은 `export-session` → `renderPasses` → PNG/PSD/GLB.
- 엔진 레인(문서와 HUD에 동일 표기, `contracts/engine.ts ENGINE_LANES`):

| 레인 | 상태 | 설명 |
| --- | --- | --- |
| babylon-webgpu | 주 엔진(실험, 브라우저 미검증) | `WebGPUEngine.initAsync()`; 사용자 명시 선택; 실패는 `EngineStatus.failed`로 노출 |
| babylon-webgl2 | 명시 대안 | `Engine(canvas, …, failIfMajorPerformanceCaveat)`; 자동 전환 없음 |
| null | 테스트 전용 | `NullEngine`으로 같은 어댑터 구동; readback은 `provenance.synthetic=true` |
| physics builtin-pbd / rapier / havok | 가용 / 가용(동적 import) / 미설치 사유 표시 | 활성 provider를 HUD·캡처 provenance에 기록 |
| three-webgpu+three-vrm, playcanvas, bevy/wgpu | 문서 비교 전용 | `docs/reports/character-lab-engine-alternatives-2026-10-01.md` |

- 무음 대체 금지: capability 미지원·엔진 실패·슬롯 미지원·모델 로드 실패는 전부 `LabFailure{code, reasonKo}` 또는
  `SlotCapability.reasonKo`로 화면에 보이고 자동 재시도·자동 대체가 없다(ADR-0018, ADR-0026).
- 경계는 `src/architecture.test.ts`가 fs 스캔으로 강제한다. 규칙 전문은 `AGENTS.md` §3.

## 3. 명령

```sh
pnpm --filter @toonstudio/character-lab dev        # http://localhost:4176
pnpm --filter @toonstudio/character-lab typecheck
pnpm --filter @toonstudio/character-lab test       # 앱 vite.config로 src/** vitest
pnpm --filter @toonstudio/character-lab build      # apps/character-lab/dist/ (GPU 없이 생성 가능)
pnpm --filter @toonstudio/character-lab preview    # http://localhost:4177
pnpm exec vitest run apps/character-lab            # 루트 vitest 설정(node 환경 + vitest.setup.ts)에서도 통과해야 한다
pnpm exec eslint --max-warnings=0 apps/character-lab
CHARACTER_LAB_BROWSER_PROBE=1 node apps/character-lab/scripts/browser-probe.mjs   # 실브라우저 프로브(build 뒤, §4)
```

루트 별칭: `pnpm dev:character-lab`, `pnpm typecheck:character-lab`, `pnpm test:character-lab`, `pnpm build:character-lab`.
생성물 `dist/`는 git이 무시한다. 통합 검증은 `pnpm harness:verify`(변경 범위 게이트)와 `pnpm validate:architecture`.

테스트 층(위에서 아래로 넓어진다): ① 영역 단위 테스트(각 영역은 모의 포트로 검증) → ② `src/app/composition.test.ts`·`src/app/composed-app.smoke.test.tsx`(실제 영역 모듈·패널 조립 + 모의 엔진 팩토리: 카탈로그 94, 능력 맵, 절차 소스 재생성 키, 지오메트리 프리셋 썸네일 소스, 모든 인스펙터 탭 마운트)
→ ③ `src/app/null-engine.integration.test.ts`(실제 humanoid·state·outfit·physics·export를 render의 NullEngine 하네스에 꽂아 소스 로드·플랜 적용 skipped 0·표정/포즈 30 프리셋·물리 전환·썸네일 64·PNG/PSD/GLB/레시피 출력을 끝까지 실행)
→ ④ 브라우저 검증(아래 §4). Linux 개발 컨테이너에는 GPU가 없어 소프트웨어 렌더러(SwiftShader)의 WebGL2로 `scripts/browser-probe.mjs`만 돌릴 수 있고 실 GPU·WebGPU·성능은 검증하지 못한다(로컬 Mac의 Metal GPU에서는 실GPU로 돌릴 수 있다 — §4). ③까지 통과해도 셰이더·readback 픽셀·성능은 검증되지 않는다.

Node 버전: 저장소 루트는 `engines.node >= 24.16`이고 CI는 Node 24로 돈다. 개발 컨테이너는 Node 22.22였으며
이 앱의 테스트·빌드는 양쪽에서 같은 결과를 내도록 `import.meta.dirname`/`process.cwd()` 기반 경로만 쓴다
(`fileURLToPath(import.meta.url)`은 vitest 4.1에서 file 스킴이 아닐 수 있어 쓰지 않는다).

## 4. GPU 환경 브라우저 검증 절차(Linux 컨테이너에는 GPU가 없고, 로컬 Mac에는 Metal GPU가 있다)

브라우저 실기기 증거 없이 "동작"으로 보고하지 않는다. 다음 절차를 Chrome 113+(WebGPU 활성)에서 수행하고
결과를 `docs/shaper-parity-checklist.md`의 **브라우저 검증** 열에 `YYYY-MM-DD·기기·backend`로 기록한다(미실행은 "미검증" 유지).

**자동 프로브(`scripts/browser-probe.mjs`)**: 절차 중 셸 마운트·백엔드 명시 선택(ready 또는 `[코드]` 사유 failed, 자동 대체 없음)·투명 PNG 검사(PBR·툰 각각 모서리 알파 0,
투명 픽셀 RGB 0, 캐릭터 면적 ≥ 1.5 % — 완전 투명 PBR 같은 회귀를 잡는다)·카드 클릭 1단계/실행 취소·썸네일 완료를 Playwright로 실행한다.
`pnpm --filter @toonstudio/character-lab build` 뒤 `CHARACTER_LAB_BROWSER_PROBE=1 node apps/character-lab/scripts/browser-probe.mjs [--software] [--backends webgl2] [--require-ready webgl2] [--out <json>] [--shots <dir>] [--url <이미 뜬 서버>]`.
프로브는 `TMPDIR`가 길면(Chromium 소켓 경로 한도 때문에) 스스로 `/tmp`로 바꾸고 경고를 출력하며, 서버 프로세스 그룹과 브라우저를 어떤 종료 경로에서도 정리한다. 키트 소스 부팅과의 관계는 §9.4. 게이트가 꺼져 있으면 0으로 끝나고, playwright·Chromium이 없으면 구조적 skip(종료 코드 2)이다(`CHARACTER_LAB_CHROMIUM_PATH`로 실행 파일 지정). 이 컨테이너 같은 소프트웨어 렌더러(SwiftShader)에서는
`--software`를 주며 리포트에 그 사실이 남는다(`--dist <폴더>`로 다른 빌드 산출물을 서빙할 수 있다) — **성능·실 GPU 렌더 증거가 아니다**(WebGPU는 소프트웨어 폴백 어댑터라 의도대로 `webgpu-fallback-adapter`로 차단된다). 나머지 절차(관절 드래그·페인트·비전·PSD/GLB 열기·성능)는 수동이다.

1. `pnpm dev:character-lab` → `http://localhost:4176` → 상단 **[WebGPU]** 클릭. 배지가 `활성 엔진 … backend webgpu · <어댑터>`로 바뀌는지,
   실패 시 `[코드]: 사유`가 배너에 보이는지(자동으로 WebGL2가 만들어지지 않아야 한다). `chrome://gpu`의 어댑터와 대조.
2. **[WebGL2]** 클릭 → 같은 레시피로 복원되는지(device lost 복원 경로와 동일).
3. 슬롯 패널 카드 썸네일이 pending → 이미지로 바뀌는지, 카드 클릭 1회 = 실행 취소 1단계인지.
4. 파라미터·표정·포즈 탭 슬라이더/카드가 즉시 반영되는지, 관절 핸들 드래그가 관절 제한에서 멈추는지.
5. 물리 탭에서 builtin-pbd → rapier 전환, havok은 "미설치" 사유만 보이는지. 헤어·치마가 settle 뒤 안정되는지.
6. 렌더 탭에서 PBR↔툰, 그림자·SSAO·TAA(베타) 토글, HUD의 frame p95·gpu ms·draw calls. 1920×1080에서 p95 ≤ 33.3 ms(목표).
7. 페인트 탭 드로잉 모드 → 모델 위 스트로크가 텍스처에 반영되고 실행 취소 1단계로 되돌아가는지.
8. 내보내기 탭: 투명 PNG(알파 검사: 배경 픽셀 a=0·RGB=0), 레시피 저장/불러오기, GLB(다시 import), PSD(Photoshop/CSP에서 레이어·blend 확인).
9. 비전 탭: 참고 이미지 업로드 → MediaPipe 모델 로드 상태(CDN·SHA 검증·15 s timeout) → 슬롯 추천 카드, 사진 업로드 → 랜드마크 오버레이 → 포즈 적용.
10. 제작 패키지 탭: `index.json` 목록 → 패키지 로드(SHA-256 검증) → 15슬롯 능력 표와 사유.

측정 방법: HUD는 `SceneInstrumentation`·`gpuFrameTimeCounter`(timestamp query 미지원이면 null 표시)와 최근 120 프레임 p95다.
성능 목표(제안): 1920×1080 p95 frame ≤ 33.3 ms, input-to-present ≤ 50 ms, PSD opaque 재합성 MAE ≤ 2/255, 투명 PNG 2048² ≤ 500 ms.

## 5. 베타·실험 표기(기본 off 또는 미검증)

**베타 토글 4종**(RenderPanel '베타 기능', 기본 꺼짐): NodeMaterial 툰(기본은 ShaderMaterial 툰 GLSL/WGSL + OutlineRenderer), IBL Shadows, OpenPBR, MeshUVSpaceRenderer 투영 페인트.
켜기 전에 엔진 능력을 확인하고 지원하지 않으면 한글 사유와 함께 켜지지 않는다(다른 경로로 자동 대체하지 않는다). 토글은 엔진 세션 상태라 레시피(`ShadingProfile`)에 저장되지 않으며 엔진을 다시 고르면 꺼진다.
한계는 UI에 고지한다: OpenPBR은 페인트 데칼이 보이지 않고, IBL Shadows는 툰 재질에 적용되지 않으며, OpenPBR·IBL Shadows는 청색 노이즈 PNG 1장을 `assets.babylonjs.com`에서 받는다(외부 요청).
TAA·SSAO2도 베타(기본 꺼짐)이며 Havok provider는 미설치, VRM 부분 파서(VRMC_vrm meta/humanoid만), MediaPipe 모델 세 종의 bytes·SHA-256은 2026-10-08에 고정했다(공식 CDN 객체 MD5와 대조). 2026-11-24에 Chrome 157에서 모델 3종의 다운로드와 CPU 사진 추론을 확인했다([비전 검증 기록](parity/vision.md#6-브라우저-검증)).

**실제로 확인한 범위**: 2026-10-02 소프트웨어 렌더러(SwiftShader) WebGL2에서 PBR·툰 렌더의 가시성·투명 PNG 알파 규약·썸네일·셸 흐름을 프로브로 확인했다(`docs/shaper-parity-checklist.md` §13).
**확인하지 못한 범위**: WebGPU 경로, WGSL 셰이더 실제 컴파일, 실GPU 렌더 품질·성능, 투명 RTT readback 행 순서/premultiply 상수(`RTT_READBACK_*` 가정값), 그림자·후처리 품질, 페인트 텍스처 반영과 투영 페인트 포인터 흐름,
rapier 브라우저 성능, GLB 실파일 재import·외부 뷰어 sparse morph, PSD 재합성 MAE 실측.
항목별 상태는 `docs/shaper-parity-checklist.md`(구현 / Node 검증 / 브라우저 검증)를 본다.

지오메트리 슬롯 카드 썸네일(2026-10-01): 절차 소스는 선택된 슬롯의 지오메트리만 담으므로(헤어·상의·하의·신발·액세서리·눈·눈동자 변경 = 소스 재생성) 이 7개 슬롯의 카드는
셸이 프리셋을 입힌 임시 절차 소스(level 0)를 만들어 `ThumbnailRequest.source`로 보내고, 엔진(`CharacterEngine.thumbnailSources === true`)이 임시 리그로 그린 뒤 해제한다.
엔진이 이를 구현하지 않으면 현재 소스로 그려져 같은 슬롯 카드가 같은 모양으로 보인다. 실제 렌더에서의 실루엣 차이는 브라우저 검증 항목이다.

## 6. 제작(authored) 캐릭터 패키지 투입

`public/assets/characters/index.json`(스키마 `toonstudio.character-lab.authored-character-index/1`)에 등록된
`<id>/manifest.json`(Blender 파이프라인 실측 키: `kind: "toonstudio.character-package"`, `schemaVersion: 1`, `capabilities`, `quality`,
`files{role:{path,bytes,sha256}}`)과 `<id>/*.glb`, `slot-mapping.json`을 PackagePanel이 읽어 SHA-256을 검증하고 15슬롯 능력을
판정한다(미지원 슬롯은 사유 표시, 대체 없음). 생성 절차·라이선스·검증 기록은 `docs/authored-asset-pipeline.md`.
현재 패키지: `avatar-orion-authored`(CC0-1.0, primary), `reference-character`.
모듈식 **키트** 소스(파츠별 GLB 조립)는 이 패키지 레인과 별개다 — §9.

## 7. 소유권·문서

- 디렉터리별 유일 소유자와 경계 규칙: `AGENTS.md`.
- 패리티 집계표: `docs/shaper-parity-checklist.md`(core 집계), 영역 원본: `docs/parity/{state,humanoid,outfit,animation,render,export,vision}.md`.
- 레시피 파일 경로(2026-10-01 core 결정): 사용자 저장/열기는 ExportPanel의 `src/export/recipe-file.ts`(`*.character.json`, 페인트 레이어 PNG 내장) 하나로 통일한다.
  `src/state/recipe-io.ts`(`character-<digest8>.json`)는 정규형 직렬화와 파일 접근 capability 판정(File System Access/`<input type=file>`)용으로 유지하며,
  두 파서 모두 strict `parseRecipe`를 쓰므로 서로의 파일을 읽을 수 있다(열기는 둘 다 허용: ExportPanel의 파일 선택 `accept`가 `.character.json,.json`).
  이 결정은 `src/app/recipe-file-interop.test.ts`가 근거를 검증한다(두 직렬화의 바이트 동일, 서로 열기, 페인트 내장 파일, 손상 JSON 사유 일치, 파일 이름 digest 일치).
  `state/recipe-io.browser.ts`(File System Access 열기·저장)는 앱이 쓰지 않는다 — 두 번째 저장 경로를 만들지 않기 위해 연결하지 않았다.
- 엔진 대안 비교·승격: `docs/reports/character-lab-engine-alternatives-2026-10-01.md`, `docs/adr/0026-labs-experimental-apps-engine-selection-and-promotion.md`,
  연구 참고 문헌: `docs/engines/labs-character-engine-references-2026-10-01.md`.
- `scripts/validate-app-boundaries.mjs`의 `characterLabToApps`·`appsToLabs` ratchet이 교차 앱 import를 0으로 고정한다.

## 8. 의존성

`@babylonjs/core`·`@babylonjs/loaders`·`@babylonjs/serializers` 9.31.0(exact, Apache-2.0), `ag-psd`(MIT, `patches/ag-psd@31.0.1.patch` 적용),
`@mediapipe/tasks-vision`(Apache-2.0, wasm은 번들·모델만 CDN 지연 로드), `@dimforge/rapier3d-deterministic-compat` 0.21.0(Apache-2.0, 동적 import),
`zod` 4.6.7, React 19(정본은 `package.json`). PNG 인코더는 자체 구현(`CompressionStream`)이라 추가 의존성이 없다. WebGPU 타입은 TypeScript 6 DOM lib이 제공한다.
의존성 변경은 통합 담당이 `pnpm install`로 lockfile과 함께 갱신한다.

## 9. 모듈식 캐릭터 키트 소스 (2026-10-08)

상태: **앱 통합 코드와 에셋이 모두 들어갔다**(2026-10-11, §9.5). 계약 정본은 [`authored-kit-spec.md`](authored-kit-spec.md)이며, 코드와 문서가 다르면 코드가 기준이다.

### 9.1 무엇인가

리깅된 **베이스 바디(여/남) + 교체 가능한 헤어·의상·신발·액세서리·홍채 파츠 + 셰이프 키(morph)** 로 캐릭터를 조립하는 소스 종류(`CharacterSource` / 레시피 `source.kind === "kit"`)다.
절차 휴머노이드·제작 패키지(Orion 등, §6)와 나란히 있는 세 번째 소스이며, 한 번에 **선택한 프리셋의 GLB만** 받는다(파츠별 GLB, 같은 68 joint 스켈레톤에 로더가 재바인딩).
morph는 계약 이름(`param:<키>:±`, `facs:<유닛>`)을 그대로 쓰므로 기존 슬라이더·프리셋·플래너가 바뀌지 않는다. 키트가 제공하지 않는 프리셋은 슬롯/프리셋 카드에 사유와 함께 비활성으로 보이고 다른 프리셋으로 대체하지 않는다.

### 9.2 에셋 위치와 검증기

- 에셋 루트(계약 상수 `KIT_ASSET_ROOT`): `public/assets/characters/toonstudio-kit-v1/` — `kit.json`(목록·SHA-256·출처·능력) + 베이스 GLB 2 + `parts/<베이스>/<슬롯>/<이름>.glb` + `NOTICE.md`.
- 검증기(저장소 루트에서): `pnpm run verify:character-kit -- --root apps/character-lab/public/assets/characters/toonstudio-kit-v1` (V1~V20; 종료 코드 0 통과·1 오류·2 사용법).
  경로는 위치 인자가 아니라 `--root <폴더>`로 준다. `tsx`로 실행되므로(`pnpm run`/`pnpm exec tsx`) `node scripts/verify-character-kit.mjs`로는 돌지 않는다. 옵션·검사 항목은 `docs/authored-kit-spec.md` 9절.
  안착 전 필수 단계다: `--json <out.json>`으로 수치를 남기고, 따라가기(V9) 오탐이 의심되면 `--follow-quantile 0.995`로 확인한다.

### 9.3 뷰어와 Blender 제작 도구

- **뷰어** `apps/character-lab/scripts/kit-preview.mjs` — Blender GLB를 앱의 실제 렌더러(`BabylonCharacterEngine`)로 렌더해 PNG·접촉 시트·JSON 요약을 만든다(장당 1~4초, 소프트웨어 WebGL2).
  베이스에 키트 이름 메시(`TS_Body`·`TS_Head`)가 있으면 **키트 소스 경로**(`loadSource({ kind: "kit" })`)로, 아니면 기존 병합 경로로 올린다. 사용법·옵션·종료 코드는 [`kit-preview.md`](kit-preview.md)를 본다(세부는 거기에만 둔다).
- **Blender 제작 도구**: `tools/blender/character_kit/`(사용법은 그 안의 `README.md`)와 파이프라인 스크립트 `scripts/blender/toonstudio_character_pipeline.py`가 저장소에 있고, 이 도구로 만든 키트 에셋이 `public/assets/characters/toonstudio-kit-v1/`에 안착했다(§9.5).

### 9.4 현재 상태와 프로브

- **부팅 기본 소스는 키트(kit)다**(2026-10-11, KT-11). `src/app/composition.ts`의 `DEFAULT_BOOT_SOURCE = "kit"`이고, 절차 소스는 제작 패키지 탭의 "절차 소스로 전환"으로만 쓴다(자동 전환 없음).
  절차 소스는 PackagePanel에서 사용자가 명시적으로 고르거나 `composeCharacterLab({ defaultSource: "procedural" })`로만 쓴다.
- 키트 에셋이 없는 빌드에서 키트 소스를 고르면 `kit-manifest-fetch-failed` 한글 사유가 배너/PackagePanel에 보이고 재시도 버튼만 있다 — **정상 동작**이며 절차 소스로 자동 전환하지 않는다.
- 브라우저 프로브(`scripts/browser-probe.mjs`)의 단계는 절차 소스 기준으로 쓰였고, 부팅 기본이 `"kit"`가 된 지금은 에셋이 있는 빌드에서 통과해야 하며,
  에셋이 없으면 엔진 선택 직후 `[kit-manifest-fetch-failed]` 배너가 보이는 것이 정상이고 그 뒤 ready를 전제로 한 단계는 실패/건너뜀이 된다(프로브 결함이 아니라 에셋 부재). 키트 렌더의 실브라우저 확인은 프로브가 아니라 뷰어가 한다.
- 키트 항목별 구현·검증 상태와 **브라우저 미검증 목록**은 `docs/parity/render.md` §10에 있다.

### 9.5 에셋 안착 상태 (2026-10-11 확인)

`public/assets/characters/toonstudio-kit-v1/`에 키트가 들어갔다: 베이스 GLB 2(`bases/female.glb`·`male.glb`) + 파츠 GLB 63(`parts/<베이스>/<슬롯>/<이름>.glb`: 상의 5·하의 5·신발 4·헤어 7·소품 6·홍채 5, 베이스마다) + `kit.json` + `NOTICE.md`, 합계 49.6 MiB.
검증기 V1~V20은 오류 0, 경고 7(눈썹 델타 0·속눈썹 변위 차·머리 UV 늘어짐으로 의도된 것)이고 계약 어휘 32개가 두 베이스 모두 변형으로 제공된다(`unavailable` 없음). 제작 도구·재현 절차는 `tools/blender/character_kit/README.md`다.

- 출처: 몸·머리·홍채는 Human Base Meshes v1.4.1(CC0), 안경·귀걸이·초커와 후디의 후드는 이 저장소가 만든 원본이고, 나머지 의상·헤어·신발·소품은 Hyper3D(Rodin Gen-2.5) 생성물에서 리타깃한 파생물이다.
  Hyper3D 파생 파츠의 공개 저장소 반입은 사용자가 유료 플랜(상업 이용 가능)임을 확인하고 지시해 이루어졌다. 서면 확인(`docs/hyper3d-terms-record.md` §6)은 받지 않았다.
- **정정(2026-10-22)**: 위 안착 상태·출처 서술은 2026-10-11 당시 기록이다. Hyper3D 파생 파츠는 상업 이용 증빙이 확정되지 않아 2026-10-14에 출처 33종, 2026-10-15에 남성 리타깃 15종이 제외됐다. 현재 키트의 `provenance.sources`에 `hyper3d-rodin-output`은 0개이고 디스크 파일은 베이스 2개 + 제공 파츠 16개(소품 3종·홍채 5종 × 남녀)뿐이며, 헤어·상의·하의·신발은 미제공(`unavailable`)이고 기본값도 비어 있다. 판정과 복원 조건의 정본은 `docs/hyper3d-terms-record.md` §10~§12다.
- 실브라우저 확인(2026-10-11, Apple M2 Max · ANGLE Metal, 개발 서버, WebGL2·WebGPU): 키트 부팅·두 베이스 전환·상의 5·하의 5·신발 4·헤어 7·소품 6 교체가 동작한다(WebGPU도 부팅·렌더 확인).
  이 확인에서 실제 결함 3개를 찾아 고쳤다(PR "키트 썸네일 임시 리그 누수"): ①**썸네일 임시 키트 리그가 GLB를 비동기로 올리는 동안 메인 카메라에 그려져**(레시피를 바꿀 때마다 카드 약 32개 × 약 70 ms) 피부 흰빛·겹친 부츠·얼룩이 보였다 — 로더가 씬에 올리기 전에 레이어 마스크·비가시로 가린다.
  ②**속옷 hull이 의상을 뚫고 비쳤다**(의상을 갈아입은 뒤 그리기 순서가 바뀌면 가슴에 어두운 얼룩) — 속옷 hull을 켜지 않는다. ③**몸 hull 줄무늬의 원인은 몸의 SubMesh가 둘 이상인 것**이었다(WebGL2 ANGLE Metal에서 스킨 메시 + hull이면 두 번째 이후 SubMesh가 깨짐, WebGPU는 정상) —
  가린 영역을 SubMesh로 빼는 대신 보이는 삼각형만 이은 인덱스 버퍼 하나로 만들어, 몸 hull을 2 mm로 다시 켰다. 근거와 실험은 `render/outline-policy.ts`·`render/babylon/kit-region-mask.ts`.
- 물리: 키트 리그는 체인·충돌체가 없다(`chains: []`) — 물리 provider(내장 PBD)가 켜져 있어도 키트 헤어·의상은 구동하지 않는다(정적 스킨 메시). 절차 소스만 체인을 가진다.
- 화면 증거(2026-10-11): 실제 앱(키트 소스·툰·WebGL2) 캡처 [`images/kit-app-showcase-2026-10-11.png`](images/kit-app-showcase-2026-10-11.png)(두 베이스·여섯 가지 조합. 이 캡처는 임시 리그 누수를 고치기 전이라 14초를 기다렸고, 지금은 기다릴 필요가 없다)와
  뷰어(`kit-preview`) 12종 차림 [`images/kit-preview-showcase-2026-10-11.png`](images/kit-preview-showcase-2026-10-11.png).
- 아직 브라우저로 확인하지 않은 것: 파츠 조합의 모든 곱(슬롯별 교체만 확인), WebGPU에서의 슬롯별 교체 전수, 모바일 GPU.
