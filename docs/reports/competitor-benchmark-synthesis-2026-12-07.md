# 경쟁사 정밀 벤치마크 분석 및 ToonStudio 반영 요약 (2026-12-07)

이 문서는 `docs/benchmarks/studio-webtoon-ecosystem-registry.json`의 2026-12-07 갱신 근거와 공개 범위/비로그인/로그인 경계를 분리해 기록합니다.

## 1. 조사 대상 및 실측 경계

| 서비스 | 검증 완료 범위 | 비고 · 로그인 경계 | ToonStudio 반영 축 |
| --- | --- | --- | --- |
| **Plotr Studio** (`plotr.studio`) | 공개 가이드·기능 구조 실측 완료 | 마인드맵, 스크립트→컷, 일관성 스트립, A~F 밑색 마킹, Style/LoRA, C2PA, 타임라인 | Track 2(`StudioCanvasConsistencyDock`, `StudioUnderpaintingColorizePanel`) + `studio-webtoon-ecosystem-registry.json` |
| **Tooning Plus** (`plus.tooning.io`) | `/stories`, `/3d-studio`, `/editor` 공개 화면·클라이언트 번들 분석 완료 | 인라인 캐릭터/배경 빠른 편집, 원클릭 컷 생성, 회차별 제작 동선, 3D 카메라·포즈 프리셋 | Track 1 직행 경로 + `TooningPlus` 내재화 모듈 + 회차 전환 스위처 계획 |
| **Creco** (`creco.so/ko/`) | 공개 랜딩·가격표(`pricing/`)·GitBook 문서 16편(`creco-1.gitbook.io/docs/llms.txt`) 실측 완료 | `Free` ≤3명/1작품/15GB/2비교뷰어 · `Pro` 월 ₩18,900/시트(≤200명, 50GB/시트, 무제한 비교·사이드뷰어, AI 음영). `app.creco.so/ko/sign-in`은 로그인 필요 | [competitor-comparison-profiles.ts](../../apps/web/src/domains/marketing/competitor-comparison-profiles.ts) 최신화, [OrgWorldviewPanel.tsx](../../apps/web/src/domains/creator/production-hub/OrgWorldviewPanel.tsx) 작품 드롭다운·조직 공유 라이브러리 개선 + 병렬 비교 뷰어 연결 예정 |
| **Google Flow** (`flow.google.com/about`) | 공개 소개(`/about`) 확인 완료 | `:9223` 자동화 브라우저 프로필 미로그인 상태로 인증 뒤 워크스페이스는 미확인 | 카메라 궤적·장면 연결 연속성 프리셋(`storyboard-camera-audio`) 레지스트리 등록 |

## 2. 경쟁사 대비 ToonStudio 우위 및 보완 과제

1. **초기 진입 & 데드엔드 제거 (`Track 1`)**: 전역 내비게이션·`/studio`·`/create`·`/studio/motion-webtoon`·`/studio/manual`을 단일 SPA 왕복 동선으로 연결해 도구 탐색 단계를 줄였습니다.
2. **개인화 화풍 (`온디바이스 Style DNA · LoRA`) 전면화**: 5개 모듈(`StudioAtelierStyleOndevicePanel`, `StudioFederatedLoraStreamPanel`, `StudioAutoStyleDnaPipelinePanel`, `StudioGlobalReflowDnaPanel`, `StudioStyleShaderPackExchangePanel`)을 캔버스와 프로젝트 허브 앞단에 배치해 일관성 스트립과 바로 잇습니다.
   - **정정(2026-12-22, REA 20회차)**: 캔버스와 프로젝트 허브 앞단에 둔 창은 예시 데이터만 계산했고 «화풍 적용 · 진단 실행»은 안내 문구만 띄웠습니다. 그 창을 걷어내고, 열려 있는 원고의 색과 붓을 실제로 모아 거의 같은 색을 맞추는 [StudioManuscriptColorCheck.tsx](../../apps/web/src/domains/creator/color/StudioManuscriptColorCheck.tsx)로 바꿨습니다. 위 다섯 모듈은 발표 자료 허브에 남아 있습니다.
3. **조직·팀·작품 공유 + 회차별 전환**: 조직 세계관과 공유 라이브러리(`personal|work|team|organization`)를 [OrgWorldviewPanel.tsx](../../apps/web/src/domains/creator/production-hub/OrgWorldviewPanel.tsx)에서 직접 게시·연결하고, 연재 공정 5단계 병렬 비교·게스트 검수·회차 스위처를 통합합니다.
4. **Rust WASM64 + WebGPU 로컬 가속 (`Track C`, `Track W`)**: 서버 GPU 과금 없이 12대 물리 브러시와 이미지·메시·SSIM·오디오 연산을 브라우저 로컬에서 60fps로 처리합니다.
