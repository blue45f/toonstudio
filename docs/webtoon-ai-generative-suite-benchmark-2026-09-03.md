# 웹툰 AI 생성·보조 기술 국내외 대형·스타트업 전수 벤치마킹 및 ToonStudio 슈퍼 스위트 고도화 보고서 (2026-09-03)

## 1. 개요 (Executive Summary)

웹툰 및 디지털 만화 제작 현장에서 생성형 AI(Generative AI) 및 AI 보조 도구는 단순한 이미지 생성을 넘어 **화풍 일치(Style Consistency), 광원에 따른 입체 셀 음영 계산(Shading Assist), 대본의 컷별 자동 연출 콘티화(Storyboard Auto-Directing), 캐릭터 대사 감정에 맞춘 말풍선 형태 자동 매칭(Emotion-to-Balloon), 작화 붕괴 방지 프롬프트 증강(Prompt Engineering)** 등 창작 파이프라인의 핵심 생산성 솔루션으로 급속히 진화하고 있습니다.

본 프로젝트에서는 국내 대기업(네이버웹툰, 카카오엔터테인먼트), 글로벌 선도 소프트웨어(셀시스 클립스튜디오 페인트), 그리고 국내외 혁신 스타트업(투닝/툰스퀘어(Tooning/Toonsquare), 오노마에이아이/투툰(TooToon, `https://tootoon.ai`), 다쉬툰(Dashtoon Studio — `[종료됨 — 2026-08-15]`), 크레아 AI, 시나리오, 컴피UI 웹툰 파이프라인)의 AI 핵심 기능을 심층 분석하고, ToonStudio 스튜디오에 완전히 통합된 **AI 웹툰 생성 슈퍼 스위트 (Webtoon AI Super Suite)** 엔진 및 통합 모달 UI를 구축하였습니다.

---

## 2. 국내외 대형 및 스타트업 AI 보조 서비스 전수 벤치마킹 분석

### 1) 네이버웹툰 (Naver Webtoon AI)
- **AI 웹툰 페인터 (AI Painter)**:
  - 딥러닝 기반 선화 자동 채색 어시스턴트. 선화에 힌트 점(Point)을 지정하면 자연스러운 그라데이션 및 명암을 도출.
  - 탁한 회색 곱하기(Muddy Shadow)를 방지하고 맑은 색감을 유지하기 위한 쿨톤 색상환 시프트(Hue-Shift) 기술 도입.
- **AI 툰필터 (Toon Filter)** *(프로모션·제한 제공 / 저작권 논란 이후 공모전 규제 강화)*:
  - 실사 사진이나 3D 배경 렌더를 웹툰 화풍으로 변환하던 화제성 프로모션 기능이었으나, 화풍 학습·이용약관 저작권 논란이 커진 뒤 네이버웹툰과 카카오엔터테인먼트 모두 공식 공모전에서 생성형 AI 활용을 금지·제한하는 방향으로 전환했다.
  - 플랫폼 내부 AI 역량은 불법 복제 탐지(Toon Radar)·개인화 추천 중심으로 무게중심이 이동했다.
- **AI 러프 스케처 / 셰이퍼 (Shaper)**:
  - 3D 포즈 및 텍스트 시놉시스로부터 웹툰 전용 선화 펜터치 추출 및 콘티 러프 자동 생성.

### 2) 셀시스 클립스튜디오 페인트 (Celsys Clip Studio Paint AI)
- **음영 어시스트 (Shading Assist)**:
  - 2D 캐릭터 선화 및 밑색 위에 가상 3D 광원(Light Source) 위치를 360° 나침반으로 지정하면, 1차 및 2차 셀 그림자 레이어를 기하학적으로 자동 생성.
  - 주변 광원의 색온도(새벽, 대낮, 석양, 달빛)에 따른 음영 색상 자동 보정.
- **포즈 스캐너 (Pose Scanner)** *(클라우드 AI 의존 — 인터넷 연결 필수)*:
  - 사진 또는 래스터 이미지에서 인체 관절 랜드마크를 추출하여 3D 마네킹에 동기화한다. 연산을 클라우드 AI 서버에서 수행하므로 **상시 인터넷 연결이 필수**이며(손 포즈 전용 Hand Scanner는 별도 제공), 오프라인 온디바이스(₩0) 처리를 지향하는 ToonStudio와 구조적 차이가 있다.

### 3) 투닝 (Tooning / Toonsquare)
- **Text-to-Webtoon 감정 분석 기술**:
  - 인공지능이 캐릭터의 대사 문맥을 자연어 처리(NLP)하여 분노, 경악, 속삭임, 독백, 설렘 등 감정 톤을 판별.
  - 분석된 감정에 최적화된 말풍선(외침 톱니바퀴, 은밀한 점선, 몽환적 구름, 핑크빛 타원 등) 및 폰트 두께, 캐릭터 표정을 자동 매칭.

### 4) 오노마에이아이 (Onoma AI / 투툰 TooToon, `https://tootoon.ai`)
- **웹툰 제작·콘티 자동화 생태계 (TooToon)**:
  - 소설이나 시나리오 대본 텍스트를 입력하면, 컷 분할(Shot Scale: 익스트림 클로즈업, 바스트, 풀샷, 부감 등)과 카메라 앵글(로우, 하이, 더치 틸트), 추천 효과음(SFX), 배경 프롬프트를 구조화하여 콘티 설계를 지원한다.
  - **2026-12-28 재검증 사실**: 기존 문서에 `TooNat / 투낫`으로 잘못 적힌 제품명은 정식 명칭 **투툰(TooToon)**이다. CES 2025 혁신상 2개 부문 수상(2년 연속)과 NYU Stern Endless Frontier Labs(EFL) 2026–27 코호트 선정이 확인됐다.

### 5) 글로벌 생성 AI 및 스타트업 (Dashtoon Studio `[종료됨 — 2026-08-15]`, Krea AI, Scenario, Midjourney / ComfyUI LoRA)
- **Dashtoon Studio `[종료됨 — 2026-08-15, Frameo 리다이렉트]`**:
  - 창작 스튜디오(`dashtoon.com/create`, `dashtoon.com/studio`)는 **2026-08-15 공식 종료**되었고 AI 영상·숏드라마 플랫폼 **Frameo**로 안내(리다이렉트)한다(만화 리더 앱 카탈로그만 잔존).
  - **시사점**: 특정 SaaS 스튜디오에 원고·키가 종속되면 서비스 종료 시 제작 흐름이 끊기므로, ToonStudio는 **BYOK·로컬 SQLite/OPFS 저장·표준 포맷 내보내기**를 기본 경계로 유지한다([`claude-ai-assist-benchmark-2026-10-22.md`](reports/claude-ai-assist-benchmark-2026-10-22.md) 참고).
- **웹툰 특화 프롬프트 증강기 (Prompt Enhancer)**:
  - 비전문가의 짧은 아이디어("골목에서 싸우는 주인공")를 최고 등급의 웹툰 아티스트 프롬프트(Masterpiece Korean manhwa style, sharp digital ink lineart, dramatic chiaroscuro, dynamic low-angle composition 등)로 실시간 확장.
  - 손가락 기형, 뭉개진 선화, 회색빛 그림자 등 인공지능 작화 붕괴를 원천 차단하는 네거티브 프롬프트 프리셋 자동 주입.

---

## 3. ToonStudio AI 웹툰 생성 슈퍼 스위트 아키텍처

| 모듈 파일명 | 담당 기능 및 벤치마크 대상 | 주요 세부 사양 |
|---|---|---|
| [`studio-ai-webtoon-style-filter.ts`](../apps/web/src/domains/creator/ai/studio-ai-webtoon-style-filter.ts) | **화풍 변환 툰필터 엔진**<br>(네이버 툰필터 & Krea AI 벤치마크) | • 4대 핵심 화풍: 로맨스 판타지, 소년 액션 극화체, 판타지 웹소설 표지, 스릴러 누아르<br>• 선화 굵기 계수, 명암비 부스트, 디노이징 강도(0.55~0.70) 합성 |
| [`studio-ai-shading-assist.ts`](../apps/web/src/domains/creator/ai/studio-ai-shading-assist.ts) | **AI 음영 어시스턴트**<br>(클립스튜디오 Shading Assist 벤치마크) | • 8방향 광원 나침반 및 역광 림라이트(Backlight Rim)<br>• 1차/2차 셀 그림자 투명도 및 오프셋 벡터 `(dx, dy)` 계산<br>• 4대 환경광 색온도(새벽, 대낮, 석양, 달빛) 그림자 틴트 결정 |
| [`studio-ai-prompt-enhancer.ts`](../apps/web/src/domains/creator/ai/studio-ai-prompt-enhancer.ts) | **웹툰 프롬프트 증강기**<br>(Midjourney & Dashtoon Studio `[종료됨 — 2026-08-15]` 벤치마크) | • 자연어 한국어/영어 대사 및 상황 문장 자동 장르 분류<br>• 고품질 웹툰 마스터피스 키워드 및 작화 붕괴 방지 15종 네거티브 프롬프트 주입 |
| [`studio-ai-storyboard-director.ts`](../apps/web/src/domains/creator/ai/studio-ai-storyboard-director.ts) | **콘티 자동 디렉터**<br>(오노마에이아이 투툰 TooToon 벤치마크) | • 줄글 대본을 컷별(Shot Scale, Camera Angle, Emotion, SFX, BG Prompt)로 자동 연출<br>• 완독 시간은 컷당 6초 고정 추정, 페이싱 스코어는 8컷 기준 편차 공식(`95 - |컷수-8| × 3`)<br>• 세로 스크롤 시뮬레이션이 아니다 — 여백 기반 실측은 `assistant/webtoon-scroll-pacing-simulator.ts`가 담당한다 |
| [`studio-ai-emotion-bubble-matcher.ts`](../apps/web/src/domains/creator/ai/studio-ai-emotion-bubble-matcher.ts) | **감정-말풍선 자동 매처**<br>(투닝 Tooning NLP 벤치마크) | • 대사 감정 분석 (외침, 충격, 은밀, 독백, 설렘, 평온)<br>• 외침 톱니바퀴, 찌그러진 테두리, 점선, 구름, 핑크 틴트 말풍선 및 테두리 두께 자동 추천 |
| [`StudioAiSuperSuiteModal.tsx`](../apps/web/src/domains/creator/ai/StudioAiSuperSuiteModal.tsx) | **통합 슈퍼 스위트 모달 UI** | • 5개 탭 실시간 파라미터 제어, 프리뷰, 원클릭 복사 및 스튜디오 캔버스 생성기 즉시 연동 |

---

## 4. UI 및 스튜디오 명령 체계 통합

1. **상단 메뉴바 (Menubar)**:
   - 연출(Comic) 메뉴에 `AI 웹툰 생성 슈퍼 스위트…` (`comic.ai-super-suite`) 등록.
2. **명령 카탈로그 (Command Catalog & ⌘K)**:
   - 전역 190개 메뉴 명령 체계 100% 매핑 (`comic/ai-super-suite`).
   - 별칭 등록: `AI 슈퍼 스위트`, `툰필터`, `AI 음영`, `AI 콘티`.
3. **스튜디오 AI 어시스트 허브 (AI Assist Hub)**:
   - 설정 버튼 하단에 `AI 웹툰 생성 슈퍼 스위트` 원클릭 퀵 런처 버튼 배치.
4. **호스트 바인딩**:
   - `StudioCuttoonEditorHost.tsx`에서 모달 상태 관리 및 AI 생성기 프롬프트 즉시 전달 파이프라인 구축.

---

## 5. 문서 ↔ 코드 대조 (2026-09-03)

위 §3 표의 수치를 실제 소스와 하나씩 대조한 결과:

| 문서 주장 | 코드 | 판정 |
|---|---|---|
| 4대 핵심 화풍 | `WEBTOON_ART_STYLES` = `romance-manhwa` · `action-shonen-ink` · `fantasy-noble-cel` · `thriller-noir-grit` | 일치 |
| 디노이징 강도 0.55~0.70 | `recommendedDenoiserStrength` = 0.55 / 0.65 / 0.6 / 0.7 | 일치 |
| 8방향 광원 + 역광 림라이트 | `LIGHT_DIRECTION_ANGLES_DEG` = 8방위 + `backlight-rim` | 일치 |
| 4대 환경광 색온도 | `AmbientLightingTemperature` = `warm-dawn` · `neutral-day` · `cool-moon` · `sunset-golden` | 일치 |
| 네거티브 프롬프트 15종 | `UNIVERSAL_NEGATIVE_PROMPTS` 15개 | 일치 |
| 감정 6종 | `SpeechEmotionKind` 6개 · `BubbleShapePreset` 6개 | 일치 |
| 슈퍼 스위트 모달 5개 탭 | `StudioAiSuperSuiteModal.tsx` 탭 5개 | 일치 |
| 전역 190개 메뉴 명령 | `studio-command-catalog.test.ts` "covers the menu inventory (190)" | 일치 |
| 별칭 4종 (`AI 슈퍼 스위트`/`툰필터`/`AI 음영`/`AI 콘티`) | `comic.ai-super-suite` aliases | 일치 |
| ~~콘티 디렉터의 "모바일 세로 스크롤 완독 시간"~~ | `estimatedEpisodeReadingSec = cuts.length * 6` (컷당 6초 고정) | **불일치 → §3에서 정정** |
| 회사명 "투ンス퀘어" | — | **표기 깨짐 → "툰스퀘어(Toonsquare)"로 정정** |
| §3 표의 `file:///Users/hjunkim/...` 절대 경로 링크 | — | **다른 작업자 환경에서 열리지 않음 → 저장소 상대 경로로 정정** |

§2의 외부 서비스 기능 설명 중 2026-09-03 초판 작성분은 1차 출처로 재검증하지 않았으며, 2026-12-28에 공개 웹 출처와 저장소 코드로 교차 검증한 결과는 아래 §6에 기록했다.
플랫폼 규격처럼 수치를 판정 근거로 쓰는 대목은 이 문서에 없다.

---

## 6. 2026-12-28 재검증 부록

### 6.1 경쟁사·플랫폼 외부 사실 재검증 (2026-12-28 기준)

| 항목 | 2026-09-03 초판 기재 | 2026-12-28 확인 결과 | 상태·비고 |
|---|---|---|---|
| 오노마에이아이 제품명 | `TooNat / 투낫` | 정식 명칭 **투툰(TooToon, `https://tootoon.ai`)**. CES 2025 혁신상 2개 부문 수상(2년 연속), NYU Stern EFL 2026–27 선정 | 본문 §1·§2.4·§3 정정 완료 |
| Dashtoon Studio | 현역 벤치마크 대상 | **2026-08-15 공식 종료**. `dashtoon.com/create`·`/studio` 종료 안내 및 **Frameo**(AI 영상·숏드라마)로 리다이렉트(리더 앱 카탈로그만 잔존) | `[종료됨 — 2026-08-15]` 표기 완료 |
| 네이버웹툰 Toon Filter / 공모전 | 실시간 스타일 트랜스퍼 제공 | 프로모션성 화제 기능 이후 화풍 저작권·약관 논란 촉발, 네이버·카카오 공모전 생성형 AI 금지·제한 강화, 내부 AI는 Toon Radar·추천 중심 | 본문 §2.1 정정 완료 |
| 클립스튜디오 Pose Scanner | 실시간 3D 동기화 | **클라우드 AI 서버 처리라 인터넷 연결 필수**(Hand Scanner 별도). ToonStudio는 온디바이스(₩0·오프라인) 경계를 우선하고 외부 전송 시 명시적 동의를 요구 | 본문 §2.2 정정 완료 |

### 6.2 ToonStudio 코드 현황 대조 (`current` vs `target`, 2026-12-28 기준)

| 영역 | 상태 | 실제 코드 위치 및 검증 사실 |
|---|---|---|
| 만화 감독·에이전트 API | `current` | `apps/api/src/modules/studio-ai/studio-ai-comic-director.controller.ts`, `apps/web/src/domains/creator/ai/studio-ai-comic-director-api.ts` |
| 온디바이스 클릭 마스크 (SlimSAM) | `current` | `apps/web/src/domains/creator/onnx-slimsam/studio-onnx-slimsam-runtime.ts` (ONNX q8 지연 로드, 자동 3D 관절 역산 미지원) |
| Rights BOM CC0 대체 추천 | `current` | `apps/web/src/domains/creator/publishing/platform-preflight/rights-bom-cc0-preflight.ts` — 가짜 기본 샘플(`createDefaultPreflightRightsBom`) 제거, 미연결 시 정직한 빈 상태 안내 |
| 실제 출고 권리 차단 게이트 | `current` | `studio-document-rights-collector.ts`(실제 `PageState[]`·역자산화 저장소·레지스트리·영수증·출처 메모 집계), `studio-export-rights-gate.ts`(상업 차단 / 개인 백업 명시 확인·감사 기록), `StudioExportRightsGateNotice.tsx`, `studio-export.ts`(`canvasToBlobWithMetadata`로 PNG 청크 삽입 성공 여부 투명 반환) |
| `wasm64/` 순수 TS 폴더 실측 | `current` | `apps/web/src/domains/creator/wasm64/` 197개 중 139개(70.6%)가 loopback팩·테스트 전용 고아, 신규 설계(에이전트/분기/모션북/권리 게이트)는 순수 TS와 기존 컴파일된 Rust `wasm32 + SIMD128` 4종 커널만 선택 재사용 |
| 기존 `StudioExportMenuPanel` 전면 게이트 자동 연결 | `target` | `StudioExportPrimaryActionBar`에 선택 prop으로 연결 완료. 1,836줄 기존 패널 분해 후 문서 단위 자동 수집 배선은 후속 과제로 분리 |

### 6.3 2026-12-28 재검증 참고 출처

- 오노마에이아이 TooToon: CES 2025 혁신상 보도(`hellot.net`, `aving.net`), NYU Stern EFL 2026–27 선정 보도(`startupn.kr`)
- Dashtoon Studio 종료(2026-08-15): [`claude-ai-assist-benchmark-2026-10-22.md`](reports/claude-ai-assist-benchmark-2026-10-22.md), `dashtoon.com/create` 종료 공지 인용 기사(`tabstory.net`, `comistitch.com`)
- Clip Studio Paint Pose Scanner 인터넷 연결 필수: Celsys 공식 도움말·FAQ(`clip-studio.com`, `celsys.com`)
- 네이버웹툰 공모전 생성형 AI 제한·툰필터 저작권 논란: `donga.com`, `sedaily.com`, `bizhankook.com`, `accesson.kr`
