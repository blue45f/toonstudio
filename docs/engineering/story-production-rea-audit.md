# 공개 JavaScript 정적 관찰과 이야기 제작 소스 감사

- 상태: **current** — 아래 기준 commit과 2026-12-10의 감사 기록이다. 후속 구현 계획은 별도 **target**으로 표시한다.
- 작성 기준일: **2026-12-10 (Asia/Seoul)**.
- ToonStudio 기준 commit: [`df86327b748b8797be312182002543384c7bda5f`](https://github.com/blue45f/toonstudio/commit/df86327b748b8797be312182002543384c7bda5f).
- 정본 이야기 제작 소스 위치: `apps/web/src/domains/creator/planning/story-beats/`.
- 대상: [Plotr 공개 사이트](https://plotr.studio/)와 그 HTML/JavaScript가 명시적으로 참조한 공개 동일 origin 자산.
- 기계 판독 기록: [story-production-rea-receipt.json](./story-production-rea-receipt.json).

## 결론과 범위

**REA MCP를 실제 실행하여 선택한 공개 feature chunk 18개, 총 72,264 byte를 정적으로 분석했다. 이는 전체 앱·서버 동작 분석이나 모든 기능의 ToonStudio 내재화 완료를 뜻하지 않는다.** 로그인 세션, 생성 API 제출, 결제, 브라우저 CDP, native 분석은 사용하지 않았다. 이 문서와 receipt는 기능 계약의 요약이며 경쟁 제품의 구현 코드나 프롬프트를 저장소로 복사하지 않는다.

ToonStudio에는 긴 원고의 픽셀 기반 컷 탐지·수동 수정·리플로·PNG 출력과 지속 가능한 이미지 생성 작업 관리가 이미 실제 화면에 연결되어 있다. 한편 이전 컷을 이어 새 컷을 만드는 별도 의도, 그룹 인물 분리, WAV 연기의 목표 목소리 변환, 원고 이미지의 자동 화자 배정은 조사한 웹 소스에서 동등한 연결을 확인하지 못했다. AI 경계 추론과 릴 전체 checkpoint도 기존 구현과 구분해야 한다.

이 기록은 제한된 소스 감사다. 자동 테스트, 사용자 화면 재현, 실제 AI provider의 생성·변환·복구 시험을 이 감사에서 수행하지 않았다. 로컬 sparse checkout의 `apps/api`에는 `AGENTS.md`만 있어 서버 전체를 확인하지 못했다. 따라서 “미발견”을 서버나 저장소 전체 기능의 부재로 확대하지 않는다.

## 실제 REA 실행 기록

격리된 `/tmp/storyboard-rea-observation/runtime`에 `rea-agents@7.0.0`을 설치하고, `node /tmp/storyboard-rea-observation/runtime/node_modules/rea-agents/scripts/rea.mjs mcp` 프로세스에 stdio JSON-RPC로 접속했다. 사용자/global MCP 설정은 바꾸지 않았다.

확인한 MCP 순서는 `initialize` → `tools/list` → `tools/call`의 `analyze_javascript_application`이다. 초기화 protocol은 `2025-03-26`, 공개된 tool 수는 **274개**였다. 분석 뒤 evidence 조회·export도 수행했다. 보조 tool의 정확한 이름과 전체 raw payload는 현재 원본 기록을 복구할 수 없어 이 문서에서 새로 만들지 않는다.

첫 landing bundle 5개 파일 분석은 약 813 KB인 main JavaScript를 처리하다 **SIGKILL**로 중단되었고 부분 결과만 남았다. 이후 작은 기능 chunk 18개를 별도 선택하여 최대 heap 256 MB, 소스별 제한 30초로 분석했다.

| 항목 | 기록된 결과 | 해석 |
|---|---:|---|
| 선택한 feature chunk | 18개 / 72,264 byte | 전체 app bundle이 아님 |
| 파싱 완료 / 생략 / 파싱 오류 | 18 / 0 / 0 | 선택 입력의 파싱 결과 |
| AST node | 17,819 | 분석기가 보고한 수치 |
| finding | 254 | 진단 수이며 구현 기능 수가 아님 |
| 선택 source graph coverage | complete | 선택한 18개 source graph에 한정 |
| semantic coverage | unknown | 전체 의미 분석 완료를 주장할 수 없음 |
| explicit unknown | 10,048 | unresolved import 등의 한계를 포함 |
| 앱 entry bundle | 7,363,530 byte | 취득했지만 전체 REA 분석 완료 아님 |

기록된 evidence ID는 `ev_cb018a6623d71216db12ce7f1aad59b4710d909233092e6ab76789597e790b2e`다. source directory digest는 `f7112b259fca4722aac9a7796d1083347332a9b0eec199fb9949c96e87b522ad`로 기록되었다. 이 보존 단계에서 원본을 재해시하지 못했으므로 “당시 기록한 값”으로 취급한다.

## 17개 관찰 계약과 ToonStudio 대응

아래 “소스 연결 확인”은 입력 처리와 UI/controller 호출을 읽었다는 뜻이다. 런타임 검증 통과나 기능 동등성 인증을 의미하지 않는다. “미확인” 행의 source는 추가로 읽을 후보이며 기능 충족 근거가 아니다.

| ID | 공개 모듈에서 관찰한 계약 | ToonStudio 판정 | 확인 내용 또는 남은 차이 |
|---|---|---|---|
| C01 | **자동 콘티 배치** — 컷 정보와 장르로 패널 가중치·비율·사유를 제안하고 인덱스·중복을 검증한다. | 미확인 | 기존 배치·preset 소스 후보는 있으나 자동 제안→검증→문서 적용의 계약 대조를 완료하지 못했다. |
| C02 | **이전 컷 이어 만들기** — 이전 이미지와 다음 행동을 받아 장면의 카메라·배경·배치를 유지하는 이미지 편집을 요청한다. | 부분 대응 | generate/edit/restyle 및 참조 컷 합성은 존재한다. 대상 원본이 없는 새 컷을 이전 이미지에서 이어 만드는 별도 모드는 확인되지 않는다. |
| C03 | **화풍 변경** — 원본과 화풍·캐릭터 참조로 내용과 구도를 유지한 스타일 변경을 요청한다. | 소스 연결 확인 | 실제 cut UI의 restyle 호출과 요청 생성·원본/참조 검증이 있다. provider의 실제 생성 품질과 실패 복구를 이 감사에서 실행하지 않았다. |
| C04 | **동작 설명 재작성** — 행동·기존 동작·대사·언어로 동작 텍스트를 다시 쓰고 한 줄 결과로 정규화한다. | 미확인 | 대본 보조 기능과의 세부 입출력 및 UI 적용 동등성 대조를 완료하지 못했다. |
| C05 | **단체 캐릭터 분리** — 그룹 설명·희망 인원·기존 인물에서 개별 이름과 설명을 만들고 빈 값·최대 인원을 검증한다. | 조사 범위에서 미발견 | 일반 캐릭터 자산 기능은 별개다. 조사한 웹 소스에서 그룹→개별 인물 초안 service와 도달 가능한 적용 UI를 찾지 못했다. |
| C06 | **타임라인 빈 구간 삽입** — 범위 길이를 정규화하고 해당 시작점 이후 대상 clip의 시작 시각을 이동한다. 경계를 가로지르는 clip 의미는 미확인이다. | 미확인 | 관련 motion 도메인이 있다는 사실만으로 범위 삽입 계약을 충족한다고 판정하지 않는다. |
| C07 | **컷 crop·세로 조립** — 초점 위치·비율에 따라 잘라내거나 세로로 합친다. 이미 맞는 비율과 긴 스크롤 이미지에는 예외가 있다. | 부분 대응 | /studio/import의 실제 crop/reflow/render/export와 Studio 문서 handoff가 있다. 모든 focus preset·예외의 동일성은 미검증이다. |
| C08 | **긴 웹툰 컷 경계 추론·분할** — 긴 이미지에서 겹치는 비전 분석 구간으로 경계 후보를 만들고 거터로 보정한다. 수동 경계 분할과 픽셀 fallback도 있다. | 부분 대응 | /studio/import에 worker 픽셀 거터 탐지·수동 검토·fallback·출력이 연결되어 있다. production 환경은 네트워크 호출 없이 동작하며 AI vision 경계 추론은 확인되지 않았다. |
| C09 | **홍보 릴 연출 계획** — 컷 선택·자막·길이·효과·말풍선 위치·CTA·음악 등의 계획을 정규화하고 유효하지 않은 선택을 제거한다. | 미확인 | /studio/motion-webtoon 경로는 확인했으나 이 계획 계약 전체와 실제 exporter 연결을 대조하지 못했다. |
| C10 | **카드뉴스 계획·렌더** — 홍보 연출 모듈의 표지·선택 컷·CTA 계획과 별도 canvas 렌더가 연결된다. | 부분 대응 | panel import의 실제 카드 slice·render·PNG ZIP 생성은 존재한다. AI 카드뉴스 기획 단계의 동등성은 미확인이다. |
| C11 | **긴 이야기의 짧은 홍보 영상화** — 이야기나 주제에서 제목·시각 설정·컷 이미지 지시·자막·길이·CTA 계획을 만들고 필수 항목과 개수를 검증한다. | 미확인 | 관련 시나리오/모션 기능만으로 전체 계약의 구현을 판정하지 않는다. 실제 경로 대조 미완료. |
| C12 | **업로드 원고 분석·화자 배정** — 원고 이미지 표본에서 이야기·인물·화자를 제안하고 이미지 인덱스와 알려진 인물 참조를 검증한다. | 부분 대응 | 실제 번역 UI에는 수동 화자·청자 지정이 있다. 이 소스는 추론하지 않는다고 명시한다. 이미지에서 자동 인물·화자 추론→검토→배정 경로는 조사 범위에서 찾지 못했다. |
| C13 | **연기 음성의 목표 목소리 변환** — 로그인된 사용자의 WAV와 목표 voice를 변환 API에 보내 오디오 URL·길이·잔여량 응답을 다룬다. | 조사 범위에서 미발견 | Cuts는 Web Speech TTS이고 custom-voice client는 voice lifecycle 관리다. WAV 연기를 보존하는 audio→audio 변환 경로는 이 소스들에 없다. |
| C14 | **릴 checkpoint·작업 재개** — 이미지 fingerprint와 시각을 포함한 IndexedDB checkpoint에 7일 신선도 조건을 적용한다. 저장 실패는 helper에서 무시될 수 있다. | 부분 대응 | atelier에는 영속 이미지 작업 영수증·idempotency·서버 조회·재시도·결과 적용이 실제 연결되어 있다. 릴 인코딩 전체 checkpoint나 동일한 7일 만료 정책의 증거는 아니다. |
| C15 | **방·가구 geometry 요약** — 방·바닥 경계와 집기·좌석·침대 anchor 및 지지면 높이를 요약한다. | 미확인 | 별도 geometry 작업의 변경 결과를 이 기준 commit 감사의 완료 근거로 포함하지 않았다. |
| C16 | **영상 역재생 bake** — 브라우저 video/canvas 기반 처리 모듈을 정적으로 확인했다. 실제 codec·오디오 출력 의미는 검증하지 않았다. | 미확인 | ToonStudio에서 동일한 역재생 bake 경로를 찾고 실행하는 감사를 완료하지 못했다. |
| C17 | **숏드라마·모바일 framing** — 대사·인물·장소·lip sync·canvas 처리와 자세·시선·지지면·카메라 관련 데이터 계약을 정적으로 관찰했다. | 미확인 | 관련 모션·3D 기능이 있으나 계약별 실제 연결과 런타임 동등성 대조는 미완료다. |

### ToonStudio 소스 연결 근거

- **소스 생성·편집·화풍 변경**: [apps/web/src/domains/creator/planning/story-beats/story-image-generation.ts](https://github.com/blue45f/toonstudio/blob/df86327b748b8797be312182002543384c7bda5f/apps/web/src/domains/creator/planning/plotr/story-image-generation.ts), [apps/web/src/domains/creator/planning/story-beats/StoryBeatCutStripAndAssetsPane.tsx](https://github.com/blue45f/toonstudio/blob/df86327b748b8797be312182002543384c7bda5f/apps/web/src/domains/creator/planning/plotr/PlotrCutStripAndAssetsPane.tsx).
- **가져오기 route와 실제 페이지**: [apps/web/src/app/routes/groups/creator.routes.tsx](https://github.com/blue45f/toonstudio/blob/df86327b748b8797be312182002543384c7bda5f/apps/web/src/app/routes/groups/creator.routes.tsx), [apps/web/src/app/routes/groups/creator-route-pages.ts](https://github.com/blue45f/toonstudio/blob/df86327b748b8797be312182002543384c7bda5f/apps/web/src/app/routes/groups/creator-route-pages.ts), [apps/web/src/domains/creator/studio-shell/StudioImportIntegratedPage.tsx](https://github.com/blue45f/toonstudio/blob/df86327b748b8797be312182002543384c7bda5f/apps/web/src/domains/creator/studio-shell/StudioImportIntegratedPage.tsx).
- **픽셀 탐지·수동 검토·문서/출력 연결**: [apps/web/src/domains/creator/panel-detect/ui/panel-import-env.ts](https://github.com/blue45f/toonstudio/blob/df86327b748b8797be312182002543384c7bda5f/apps/web/src/domains/creator/panel-detect/ui/panel-import-env.ts), [apps/web/src/domains/creator/panel-detect/ui/PanelReflowFlow.tsx](https://github.com/blue45f/toonstudio/blob/df86327b748b8797be312182002543384c7bda5f/apps/web/src/domains/creator/panel-detect/ui/PanelReflowFlow.tsx).
- **수동 화자 배정**: [apps/web/src/domains/creator/lettering/StudioTranslationSpeakerAssignments.tsx](https://github.com/blue45f/toonstudio/blob/df86327b748b8797be312182002543384c7bda5f/apps/web/src/domains/creator/lettering/StudioTranslationSpeakerAssignments.tsx).
- **TTS 및 custom voice 관리**: [apps/web/src/domains/cuts/use-cuts-narration.ts](https://github.com/blue45f/toonstudio/blob/df86327b748b8797be312182002543384c7bda5f/apps/web/src/domains/cuts/use-cuts-narration.ts), [apps/web/src/domains/creator/motion-webtoon/custom-voice-client.ts](https://github.com/blue45f/toonstudio/blob/df86327b748b8797be312182002543384c7bda5f/apps/web/src/domains/creator/motion-webtoon/custom-voice-client.ts).
- **지속 가능한 이미지 생성 작업**: [apps/web/src/domains/creator/planning/story-beats/story-durable-image-manager.ts](https://github.com/blue45f/toonstudio/blob/df86327b748b8797be312182002543384c7bda5f/apps/web/src/domains/creator/planning/plotr/story-durable-image-manager.ts), [apps/web/src/domains/creator/planning/story-beats/story-durable-image-storage.ts](https://github.com/blue45f/toonstudio/blob/df86327b748b8797be312182002543384c7bda5f/apps/web/src/domains/creator/planning/plotr/story-durable-image-storage.ts), [apps/web/src/domains/creator/planning/story-beats/StoryDurableImageControls.tsx](https://github.com/blue45f/toonstudio/blob/df86327b748b8797be312182002543384c7bda5f/apps/web/src/domains/creator/planning/plotr/StoryDurableImageControls.tsx), [apps/web/src/domains/creator/planning/story-beats/StoryBeatStoryAtelierWorkbench.tsx](https://github.com/blue45f/toonstudio/blob/df86327b748b8797be312182002543384c7bda5f/apps/web/src/domains/creator/planning/plotr/PlotrStoryAtelierWorkbench.tsx).

개별 기준 file의 Git blob SHA와 이번 원격 재확인 범위는 receipt의 `source_audit.github_reverified_files`에 기록했다. SHA는 GitHub가 반환한 전체 file blob 값이며, 부분 읽기가 전체 내용을 재감사했다는 의미는 아니다. 병행 작업자의 미커밋 수정과 기준 commit 이후 변경은 이 결과에 포함하지 않는다.

### 긴 웹툰 분할의 실제 연결

`/studio/import` route의 lazy page는 `StudioImportIntegratedPage`이며, 여기서 `PanelImportEntry`를 렌더한다. 이어지는 workbench는 reflow와 card 작업을 구분한다. production `panel-import-env.ts`는 이미지 로딩, worker 픽셀 탐지, 카드 분할, reflow/card PNG ZIP, 다운로드를 실제 구현에 연결한다. 이 환경은 네트워크 호출을 하지 않는 로컬 브라우저 처리로 명시되어 있다.

`PanelReflowFlow.tsx`는 감지 실패·무검출 후 수동 그리기를 허용하고, 편집 reducer·이력·최신 사각형 확인을 사용한다. 결과를 실제 Studio 문서로 렌더하여 handoff하거나 PNG 번들로 내려받는다. 따라서 긴 이미지 분할·수동 fallback을 새로 만든다고 계획하면 기존 기능을 중복하게 된다. 비전 모델 기반 경계 후보가 필요하다면 기존 검토·출력 흐름에 공급하는 별도 어댑터의 문제다.

### 이미지 이어 만들기와 스타일 변경의 차이

기준 `StoryImageMode`는 `generate | edit | restyle`이다. 편집·스타일 변경은 대상 컷의 실제 원본 이미지를 요구한다. 스타일 변경은 cut UI에서 실제 호출된다. 참조 컷 생성도 있으나 여러 패널 내용을 한 그림으로 합성하는 의미다. 이전 컷의 장면 구성을 유지하며 다음 행동만 진행하는 새 컷 생성 계약과 구분된다.

### 화자·음성의 실제 범위

`StudioTranslationSpeakerAssignments.tsx`는 사람이 선택한 화자·청자만 사용하며 추론하지 않는다고 명시한다. 이는 자동 이미지 분석이 아니라 실제 수동 배정 UI다. `use-cuts-narration.ts`는 브라우저 Web Speech TTS이고 `custom-voice-client.ts`는 custom voice 목록·생성·갱신·삭제를 다룬다. 서비스 이름이나 추천 카드에 적힌 speech-to-speech 문구를 실제 오디오 변환 구현으로 계산하지 않았다.

### checkpoint의 실제 범위

`StoryDurableImageControls`는 atelier에 렌더된다. manager는 서버 작업을 시작하는 POST 전에 영수증을 저장하고 동일 요청의 idempotency key를 유지한다. 재조회는 재제출하지 않으며 명시적 재시도에서도 서버 기록을 먼저 찾는다. 계정·프로젝트 범위, 입력 변경 확인, 결과 검증·원본 보존·명시적 적용이 있다. storage는 최대 20개 / 4 MB 제한과 저장 후 읽기 검증을 수행한다.

이는 켜진 Creator Runtime의 이미지 생성 작업을 다시 찾는 실제 기능이다. 브라우저 릴 인코딩의 중간 단계 복원과 동일한 기능은 아니며, 7일 만료 정책도 이 storage에서 확인되지 않는다.

## target — 다음 구현·검증 연결점

1. **이전 컷 이어 만들기:** 기존 이미지 요청 검증·reference·fingerprint·취소·재시도를 재사용하되, 이전 이미지와 다음 동작을 명시적으로 연결하여 새 컷을 만드는 의도를 정의한다.
2. **단체 인물 분리:** 그룹 설명과 인원에서 이름·설명 초안을 만들고, 빈 값·중복·최대 인원·기존 자산 충돌을 검증한 뒤 검토·적용 UI에 연결한다. 조사한 웹 범위에서는 이 경로를 찾지 못했다.
3. **음성 변환:** 음성 합성과 구분되는 WAV 입력·목표 voice·오디오 출력 계약을 확인하고 실제 provider, 작업 조회, 실패·취소, 결과 적용을 연결한다.
4. **자동 원고 분석:** 실제 이미지 표본을 분석한 이야기·인물·화자 후보를 검증하고 수동 화자 UI와 연결한다. 이미 존재하는 수동 배정을 자동 추론 완료로 표시하지 않는다.
5. **AI 컷 경계:** 필요할 경우 비전 경계 후보를 기존 panel import의 검토·수동 fallback·출력에 연결한다.
6. **릴 checkpoint:** 이미지 생성 영수증과 구분하여 어떤 릴 단계·자산·진행률을 복원할지 정한다. 7일 만료 값 자체보다 손상·오래된 입력·취소·결과 복원의 동작을 확인한다.
7. **나머지 미확인 계약:** 배치·동작 재작성·타임라인 삽입·홍보 연출·숏폼·geometry·역재생·숏드라마는 실제 route→controller→data→export 연결을 추적한 뒤 상태를 갱신한다.

이 target 항목은 구현 완료 목록이 아니다. 기준 commit 이후 변경은 별도 테스트와 소스 근거로 갱신해야 한다.

## 공개 source URL 목록

이 목록은 당시 취득한 공개 chunk의 출처다. 개별 파일 SHA는 이전 executor의 capture manifest에 기록되었으나 reset 후 경로가 소실되어 현재 복구할 수 없다. 확인할 수 없는 SHA를 이 문서에서 재구성하지 않는다.

1. [contiLayout-BFIveWlR.js](https://plotr.studio/app/assets/contiLayout-BFIveWlR.js)
2. [continueScene-lo-ZUc2L.js](https://plotr.studio/app/assets/continueScene-lo-ZUc2L.js)
3. [restyleScene-DGcRT4xy.js](https://plotr.studio/app/assets/restyleScene-DGcRT4xy.js)
4. [cutMotionRewrite-D5YtKViu.js](https://plotr.studio/app/assets/cutMotionRewrite-D5YtKViu.js)
5. [groupSplit-BohrN7nX.js](https://plotr.studio/app/assets/groupSplit-BohrN7nX.js)
6. [timelineRangeInsert-ONeUCWLM.js](https://plotr.studio/app/assets/timelineRangeInsert-ONeUCWLM.js)
7. [cutFraming-saneOzMI.js](https://plotr.studio/app/assets/cutFraming-saneOzMI.js)
8. [webtoonSliceAI-DiHypj1q.js](https://plotr.studio/app/assets/webtoonSliceAI-DiHypj1q.js)
9. [promoReelDirector-DNNwqdba.js](https://plotr.studio/app/assets/promoReelDirector-DNNwqdba.js)
10. [cardNewsRender-D2xJPpya.js](https://plotr.studio/app/assets/cardNewsRender-D2xJPpya.js)
11. [shortformDirector-BcBpUmhG.js](https://plotr.studio/app/assets/shortformDirector-BcBpUmhG.js)
12. [uploadStoryAnalysis-C23kD1Mf.js](https://plotr.studio/app/assets/uploadStoryAnalysis-C23kD1Mf.js)
13. [voiceConvertClient-D38p--S3.js](https://plotr.studio/app/assets/voiceConvertClient-D38p--S3.js)
14. [reelCheckpoint-gbTAQavM.js](https://plotr.studio/app/assets/reelCheckpoint-gbTAQavM.js)
15. [roomLayout-Bg_guYdy.js](https://plotr.studio/app/assets/roomLayout-Bg_guYdy.js)
16. [reverseBake-W4vv0qVa.js](https://plotr.studio/app/assets/reverseBake-W4vv0qVa.js)
17. [shortDramaRunner-B6b4BSDm.js](https://plotr.studio/app/assets/shortDramaRunner-B6b4BSDm.js)
18. [shortDramaMobileFraming-3NO_iSaj.js](https://plotr.studio/app/assets/shortDramaMobileFraming-3NO_iSaj.js)

추가로 취득한 app entry는 [index-C5UFsMaq.js](https://plotr.studio/app/assets/index-C5UFsMaq.js)이며, 당시 기록한 SHA-256은 `af654bcf10f853d60bd0316afb8dbbb9f114339182a349c2c5100bff70d20bd9`다. 이 큰 entry bundle의 전체 분석 완료를 주장하지 않는다.

## 원본 evidence 보존 상태와 검증 제한

원본 export는 `/tmp/storyboard-rea-observation/evidence/rea-feature-static-bundle.json`에 **30,164,271 byte**로 저장되었고 SHA-256은 `6f77dba802e6a051fbc6735674a7d833b18916659cdd3906c9029bde60e5b79f`로 기록되었다.

**원본 약 30 MB bundle, capture manifest, raw MCP 응답은 이전 executor에 저장했으나, 환경 reset 후 새 executor에서 `/tmp/storyboard-rea-observation` 경로 소실이 확인되었다. 원본은 원격으로 보존되지 않았으며 현재 복구할 수 없다.** 이 문서와 receipt에는 인수 기록으로 보존된 요약·식별자·해시만 남아 있다. 기록된 hash는 원본 데이터를 복구하거나 원본 보존을 대신할 수 없다. 새 executor의 경로 부재는 root가 Python으로 확인했다고 보고한 사실을 반영한다.

본 문서 보존 단계에서는 JSON 구조·18개 고유 source URL·17개 계약 수를 pure JavaScript로 검사했다. 저장소 지침이 요구하는 `pnpm harness:check`와 변경 파일 Secretlint는 최초 문서 blob 보존 단계 당시 executor offline로 **실행하지 못했다**. 이는 해당 감사 단계의 이력이며 이후 별도 복구·검증 결과를 포함하지 않는다. browser, provider, 서버 기능 동등성 검증 역시 통과로 표시하지 않는다.
