# 모션 제작과 영상 출력

- 상태: `current` — 소스 구현과 이 작업에서 확인한 검증 기록. 운영 반영은 별도 검증이 필요하다.
- 2026-12-11에 확인한 공개 계약과 소스 기준이다.
- 목표 상태: `target` — 별도 계약이 필요한 기능군과 전체 그래프 실행은 이 문서의 미구현 범위에 기록한다.

현재 변경은 PixVerse 공개 OpenAPI를 사용자가 제공한 API 키로 호출하는 제작 작업 공간을 ToonStudio의 기존 생성 페이지와 클립 편집기에 연결한다. 활성 작업 20종, 카탈로그 4종, 업로드, 결과 조회·검증·보관, 제작 흐름의 설계와 폼 준비를 구현했다. 저장한 흐름에서 텍스트 영상 생성과 보관 영상의 연장·화면 확장·업스케일·화풍 변경·효과음 생성을 단계별로 준비하고, 기존 접수 기록을 복구하며, 검증한 원본을 내려받거나 편집기로 전달할 수 있다. **이 연결의 검증 범위는 아래에 적은 공개 작업과 로컬 회귀이며, PixVerse 웹·CLI 전체 기능의 동등성은 확인하지 않았다.**

## 1. 조사 근거와 확인 범위

공급자 계약의 기준은 [공개 OpenAPI 문서 색인](https://docs.platform.pixverse.ai/llms.txt), [인증·응답 구조](https://docs.platform.pixverse.ai/start-here-2394989m0.md), [모델 기능표](https://docs.platform.pixverse.ai/model-capability-map-2394982m0.md), 각 엔드포인트 문서다. 작업별 요청 필드와 결과 형식을 확인했으며, HTTP 성공과 업무 성공을 구분하는 `ErrCode` 규칙도 적용했다.

웹·CLI 기능 조사는 [공식 CLI 저장소](https://github.com/PixVerseAI/cli), [명령 계약](https://github.com/PixVerseAI/cli/blob/main/capabilities.json), [패키지 정보](https://github.com/PixVerseAI/cli/blob/main/package.json), [공식 웹 화면](https://app.pixverse.ai/), [Agent Hub](https://app.pixverse.ai/cli)를 사용했다. [명령별 대조표](./motion-command-coverage.md)에 명세의 213개 경로와 하위 명령이 없는 184개 경로를 구분했다.

공개 CLI 전체 번들의 REA 정적 분석은 180초에 중단됐다. 관련 함수 5개에 한해 분석을 완료했다. 화면에 노출되지 않은 계정별 옵션과 유료 생성 결과는 미검증이다. 공개된 명령과 API 입출력 규격을 근거로 구현했고 외부 CLI 코드나 화면 자산은 포함하지 않았다.

### 웹·CLI와 공개 OpenAPI의 구분

| 구분 | 공식 자료에서 확인한 범위 | 이번 모션 연결의 상태 |
| --- | --- | --- |
| 인증·계정 | CLI는 OAuth 장치 인증과 웹 계정 흐름을 사용하며, 공개 OpenAPI는 `API-KEY`와 요청별 `Ai-trace-id`를 사용한다. | ToonStudio 로그인 세션 + 사용자 API 키의 공개 OpenAPI 연결만 구현 |
| 영상 모델 | CLI에는 PixVerse 외 Seedance·Kling·Veo 등 별도 모델 계약이 있다. 모델 식별자도 다를 수 있다. | 공개 계약에서 확인한 `v6-max`, `c1`, `v6`, `v5.6`, `v5`를 작업별로 제한 |
| 이미지 | CLI에는 독립 이미지 생성 모델군과 참조·출력 옵션이 있다. | 공개 OpenAPI의 이미지 템플릿 생성·이미지 결과 조회만 이 경로에 연결 |
| 오디오 | CLI에는 `create voice`, `create music` 등 독립 음성·음악 기능이 있다. | 음원 보관함에서 명시적으로 선택한 파일을 업로드해 검증하고 뮤직비디오·입 모양 맞추기 등에 사용 |
| Canvas·팀 | CLI 명령 계약에는 프로젝트, 노드, 게시, 팀 구성원 조회·노드 잠금 등의 계층 명령이 있다. | ToonStudio 자체 흐름의 설계·검증과 여섯 가지 영상 작업의 단계별 실행·복구를 연결. 외부 Canvas·팀 동기화는 미구현 |
| World·Game | [공식 World 제품](https://world.pixverse.video/)과 [Game 소개](https://pixverse.ai/en/game)는 실시간 상호작용을 별도 제품 범위로 설명한다. | 공개 영상 생성 엔드포인트로 대체하지 않았으며 이번 연결에는 미포함 |
| 커뮤니티·게시 | [공식 Game 화면](https://game.pixverse.ai/)과 웹에는 탐색·공유·게시 경험이 있다. | 이번 모션 연결에서 커뮤니티 조회·게시를 구현하지 않음 |

예를 들어 CLI의 `pixverse-c1`을 공개 OpenAPI의 `model`에 그대로 전달하지 않는다. 현재 공개 계약은 `c1`이다. 웹의 구독·모델 목록만 보고 API 키의 모델 접근권한이나 비용을 추정하지 않는다. CLI의 로그인이나 결제 기능도 이번 서버 경로에 섞지 않는다.

### 기존 ToonStudio 기능과 재사용 경계

아래는 소스에서 실제 화면·클라이언트·서버 연결을 확인한 범위다. 현재 운영 설정이나 실제 유료 호출 성공까지 검증했다는 뜻은 아니다.

| 영역 | 이미 있는 네이티브 구현 | 이번 연결의 남은 경계 |
| --- | --- | --- |
| 이미지 생성·편집 | `StudioCreativeImageWorkspace`와 `creative-image-engine`의 생성·자유 수정·배경·조명·시점·화풍·제거 작업, 참조 이미지, 보관함 | 기존 이미지 선택을 영상 폼의 `image-to-video`와 프롬프트로 준비한다. PixVerse CLI의 모든 이미지 모델·옵션을 연결한 것은 아니다. |
| 음성·음악·효과음 | `GeneratedVideoAudioLibrary`의 대사 합성, `MotionCustomVoiceLibrary`의 자기 목소리 관리, `StudioMusicPage`·`studio-music-core`의 음악 생성, 기존 효과음 클라이언트 | 공급자별 활성화·사용량·동의·식별자 경계를 유지한다. PixVerse 음성 ID와 기존 공급자의 ID를 서로 바꾸어 쓰지 않는다. |
| 영상 편집·출력 | `GeneratedClipEditor`의 자막·트림·오디오 혼합, `GeneratedVideoSavedMusicPicker`의 저장 음악 선택, 파일 출력 | 새 모션 결과는 검증된 영상 원본으로 전달한다. 검증한 이미지 결과는 **창작 보드로 보내기**로 전달한다. 보드에서 추가 또는 취소를 결정하며 기존 대기 이미지를 덮지 않는다. |
| 그래프·배치 실행 | `StudioScenarioNodeWorkbench`, `ScenarioRuntimeWorkbench`, `scenario-comfy-batch-queue`의 시나리오·콘티 작업과 실제 컷 렌더 실행 | 새 모션 경로는 기존 `MotionProductionManager`·작업 원장·원본 저장소를 재사용한다. 텍스트 생성과 보관 영상의 연장·화면 확장·업스케일·화풍·효과음은 한 단계씩 실행하거나 2~4단계를 사전 검토·승인해 차례로 실행한다. 전체 DAG 자동 실행과 나머지 입력 해석은 아직 없다. |
| 협업·팀·가상 공간 | `studio-crdt-document`·`StudioCuttoonEditorView`의 공동 편집, `StudioTeamPanel`, 가상 공간 저작·게시와 미니게임 | PixVerse Canvas·팀 동기화 및 생성형 World/Game 세션과 동등한 연결로 분류하지 않는다. |

기존 `dynamic-workflow-orchestrator`의 완료 보고서에는 로컬에서 정한 출력값도 포함된다. 그 상태를 실제 외부 생성·검증·게시가 수행됐다는 증거로 사용하지 않는다. 전체 그래프 실행 완료는 각 단계의 실제 접수와 검증된 산출물 전달로 확인해야 한다.

## 2. `current`: 활성 작업 계약

아래 20개는 **작업 식별자 수**다. 영상 생성 경로를 공유하는 작업과 즉시 응답 유틸리티도 포함한다. 유틸리티라는 분류가 무료라는 뜻은 아니며 실제 과금은 공급자 계약을 따른다.

| 작업 식별자 | 연결한 동작 | 주요 계약·제한 | 공식 근거 |
| --- | --- | --- | --- |
| `text-to-video` | 장면 설명으로 영상 생성 | 작업별 모델·길이·해상도·비율, 선택적 음성·멀티클립 | [Text-to-Video](https://docs.platform.pixverse.ai/text-to-video-13016634e0.md) |
| `image-to-video` | 업로드 이미지로 영상 생성 | 단일 `img_id`, 이미지용 프롬프트 길이 제한 | [Image-to-Video](https://docs.platform.pixverse.ai/image-to-video-and-video-templates-13016633e0.md) |
| `video-template` | 영상 템플릿 적용 | 현재 템플릿 ID와 순서 있는 입력. 빈 프롬프트 허용, 조합은 템플릿 메타데이터가 결정 | [Video Templates](https://docs.platform.pixverse.ai/image-to-video-and-video-templates-13016633e0.md) |
| `transition` | 처음·마지막 프레임 사이 영상 생성 | 업로드 이미지 ID 2개, V6 Max 제외 | [First and Last Frame](https://docs.platform.pixverse.ai/first-and-last-frame-video-43051213e0.md) |
| `reference-to-video` | 이미지·영상 참조 생성 | 영상 참조는 V6·`omni`·`duration=0`, 최대 영상 2개·이미지 10개 | [Fusion](https://docs.platform.pixverse.ai/reference-to-video-fusion-43051214e0.md) |
| `multi-transition` | 순서 있는 키프레임 전환 | V5, 마지막 구간 길이는 생략 또는 0. 작업 공간의 프레임·총길이 제한 별도 적용 | [Multi-Transition](https://docs.platform.pixverse.ai/multi-transition-video-43051215e0.md) |
| `extend` | 영상 이어 만들기 | V6, 생성 영상 또는 업로드 영상 중 하나 | [Video Extend](https://docs.platform.pixverse.ai/video-extend-43051216e0.md) |
| `expand` | 영상 화면 확장 | 영상 원본 하나, 지원 비율, 720p·1080p | [Video Expand](https://docs.platform.pixverse.ai/video-expand-45751712e0.md) |
| `image-template` | 이미지 템플릿 생성 | 순서 있는 문자열 `img_ids`, 별도 `image_id` 결과 | [Image Template](https://docs.platform.pixverse.ai/image-template-generation-43150035e0.md) |
| `upscale` | 영상 업스케일 | 영상 원본 하나. 요청에 `quality`를 추가하지 않음 | [Video Upscale](https://docs.platform.pixverse.ai/video-upscale-43051217e0.md) |
| `restyle` | 영상 스타일 변경 | 프리셋 ID 또는 사용자 스타일 설명 중 하나 | [Video Restyle](https://docs.platform.pixverse.ai/video-restyle-43051218e0.md) |
| `lip-sync` | 영상 입 모양 동기화 | 업로드 오디오 또는 TTS 두 필드 중 한 방식 | [Lipsync](https://docs.platform.pixverse.ai/lipsync-43051219e0.md) |
| `avatar` | 인물 이미지 발화 | 업로드 오디오 또는 TTS. TTS 30–200 Unicode 코드 포인트 | [Image Avatar](https://docs.platform.pixverse.ai/image-avatar-43051225e0.md) |
| `sound-effect` | 영상에 사운드 생성 | 결과는 소리를 포함한 영상. 기존 음성 혼합 옵션 | [Sound Effect](https://docs.platform.pixverse.ai/sound-effect-43051220e0.md) |
| `swap` | 선택 영역의 대상 교체 | 동일 마스크 작업의 영상·프레임·마스크 ID 사용. 1080p 제외 | [Subject Replacement](https://docs.platform.pixverse.ai/subject-replacement-swap-43051222e0.md) |
| `motion-control` | 참조 영상 동작 적용 | 영상 원본 하나와 대상 이미지. 1080p 제외 | [Motion Control](https://docs.platform.pixverse.ai/motion-control-mimic-43051224e0.md) |
| `select-mask` | 영상 마스크 후보 조회 | 프레임·마스크 데이터의 즉시 응답. 생성 작업 ID를 만들지 않음 | [Select Video Mask](https://docs.platform.pixverse.ai/select-video-mask-43051221e0.md) |
| `verify-audio` | 업로드 오디오 확인 | 성공 `Resp`는 빈 객체. 생성 작업 ID를 만들지 않음 | [Verify Uploaded Audio](https://docs.platform.pixverse.ai/verify-uploaded-audio-43051207e0.md) |
| `vibe-mv` | 음악 영상 | 음원 검증을 먼저 완료한다. 가사·시간 정보·이미지 참조를 제한하고 `vibe_mv_v3_custom`만 사용 | [One-click VibeMV](https://docs.platform.pixverse.ai/one-click-vibemv-44144151e0) |
| `real-estate-agent` | 사진 기반 부동산 투어 | 매물 사진 5장과 소개, 화자 ID. 공식 Pro 수동 예시의 세로 720p 영어 투어로 제한 | [부동산 영상](https://docs.platform.pixverse.ai/one-click-real-estate-video-43051226e0) |

정적 입력 검증은 공급자의 계정 권한·미디어 처리 결과까지 보장하지 않는다. 영상 참조의 실제 합산 길이, 처리 가능한 코덱, 마스크와 원본의 관계 등은 해당 공식 계약과 공급자의 최종 검증을 따른다. 이를 통과한 실제 생성·화질·과금 결과는 이번 모의 테스트에서 확인하지 않았다.

### 보조 기능

| 기능 | 현재 연결 |
| --- | --- |
| 카탈로그 4종 | `templates`, `speakers`, `restyles`, `balance`. 목록과 가격 관련 반환값은 계정의 실제 API 응답을 사용하고 요청 크기를 제한 |
| 업로드 | 이미지·영상·오디오를 사용자 선택 파일로 전달. ToonStudio 경계에서 형식·시그니처·크기를 검증한 뒤 공급자의 이미지 또는 미디어 업로드 경로 사용 |
| 상태 조회 | 영상은 `video_id`, 이미지는 `image_id`로 조회. 응답 식별자와 상태를 확인 |
| 결과 수집 | 서버가 완료 상태를 다시 조회하고 허용한 CDN URL에서 원본 수집. 브라우저가 임의 URL을 다운로드 프록시에 지정할 수 없음 |
| 기존 편집기 | 보관·검증을 마친 영상 원본을 `GeneratedClipEditor`로 전달. 이미지 효과 결과는 같은 작품의 창작 보드에 가져오기 후보로 전달 |

관련 공식 문서: [템플릿 목록](https://docs.platform.pixverse.ai/get-effect-template-list-43051208e0.md), [TTS 음성 목록](https://docs.platform.pixverse.ai/get-tts-speaker-list-43051209e0.md), [스타일 목록](https://docs.platform.pixverse.ai/get-restyle-effect-list-43051210e0.md), [잔액](https://docs.platform.pixverse.ai/get-account-balance-13778057e0.md), [이미지 업로드](https://docs.platform.pixverse.ai/upload-image-13016631e0.md), [미디어 업로드](https://docs.platform.pixverse.ai/upload-media-video-and-audio-43051206e0.md), [영상 상태](https://docs.platform.pixverse.ai/query-task-status-43051212e0.md), [이미지 상태](https://docs.platform.pixverse.ai/get-image-generation-result-43150036e0.md).

## 3. `current`: 연결 경로와 데이터 보관

### 실제 화면·서버 연결

[`StudioGenerativePage`](../../apps/web/src/domains/creator/generative/StudioGenerativePage.tsx)는 계정·작품 범위의 [`MotionProductionWorkspace`](../../apps/web/src/domains/creator/generative/MotionProductionWorkspace.tsx)를 지연 로딩한다. 작업 공간의 바로 제작 탭은 [`MotionProductionPanel`](../../apps/web/src/domains/creator/generative/MotionProductionPanel.tsx), 제작 흐름 탭은 [`MotionWorkflowPanel`](../../apps/web/src/domains/creator/generative/MotionWorkflowPanel.tsx)에 연결한다. 보관한 원본은 기존 [`GeneratedClipEditor`](../../apps/web/src/domains/creator/generative/GeneratedClipEditor.tsx)에 전달한다.

이미지 작업 공간에서 사용자가 **영상 원본으로 사용**을 누르면, 같은 계정·작품의 이미지와 프롬프트를 바로 제작 폼으로 전달한다. 준비 요청 ID를 한 번만 소비하여 사용자가 고친 입력이나 이후 그래프의 준비를 덮지 않는다. 계정·작품 전환 시 이전 이미지와 준비 요청을 비우고, 전환 전에 시작한 이미지 읽기는 새 작품에 반영하지 않는다. 이 동작은 원본 업로드나 유료 생성을 자동 실행하지 않는다.

### 음악·영상 원본의 재사용

- **바로 제작 → 뮤직비디오 → 내 음악 보관함 열기**에서 같은 계정의 저장 음원을 고른다. **선택한 음원 업로드**를 눌러야 외부로 전송된다. MP3·WAV는 최대 8MiB다. 보관함의 원본 해시가 있으면 대조하고 계정·작품·세션 전환 시 이전 선택을 폐기한다. 전송 파일명에는 곡 제목을 넣지 않는다.
- 음원 사전 확인이 실패하면 생성 요청 전송을 중단한다. 음악 영상의 가사·시각은 공개 문서에 나온 제한된 형식만 받는다. 업로드를 완료해도 생성 비용 확인은 별도로 필요하다.
- 생성한 영상 ID와 업로드한 미디어 ID는 한 번에 하나만 받는다. 참조 영상은 최대 두 개이며 V6 Omni에서 길이 0을 사용한다. 영상 템플릿의 여러 이미지 입력은 기존 순서를 보존한다.
- 부동산 투어는 배경 음악·자막·자동 아바타 등 공개 예시의 설정을 사용한다. 외부 매물 주소 수집, 음성 복제 및 임의 에이전트 ID 입력은 지원하지 않는다. 전용 계정 권한과 실제 결과는 미확인이다.

서버는 [`studio-ai.module.ts`](../../apps/api/src/modules/studio-ai/studio-ai.module.ts)에 등록된 [`MotionProductionController`](../../apps/api/src/modules/studio-ai/motion-production.controller.ts)를 사용한다. 컨트롤러 상대 경로는 `studio-ai/motion`이며 기능·작업 접수·상태·카탈로그·업로드·원본 수집 경로가 연결되어 있다. [`cors.ts`](../../apps/api/src/config/cors.ts)는 이 연결에 필요한 헤더를 다룬다. 새 패널을 만들기만 하고 실제 페이지·모듈에서 빠뜨린 상태는 아니다.

### BYOK와 접수 안전

- 본인 키를 요청마다 전달하며 운영자의 공급자 키를 읽지 않는다. 공급자 API 주소는 고정하고 리다이렉트와 자동 재전송을 하지 않는다.
- API 키 원문과 임시 다운로드 URL은 작업 원장·워크플로 문서에 저장하지 않는다. 작업 기록은 계정·작품·키 지문 범위로 구분한다.
- 비용이 발생하는 생성 요청은 사용자 확인을 거친다. 생성 접수 전에 작업 원장을 기록하고 다시 읽어 저장 성공을 확인한다.
- 같은 작품의 접수에는 Web Locks를 사용한다. 진행 중인 동일 입력과 이전 접수 불명 작업이 있으면 새 접수를 막는다. 접수 ID가 있어도 새 공급자 상태를 확인하지 못하면 이전 기록을 보존하고 기존 ID 조회로 확인해야 한다.
- 공급자 타임아웃·내부 오류·미확인 업무 코드에서는 작업이 이미 접수됐을 수 있다. `submission-unknown`을 유지하고 공급자 작업 ID 확인·복구로 이어지며 자동으로 다시 생성하지 않는다.
- 기다림 중단은 조회·수집 대기를 중단하는 동작이다. 공급자의 유료 생성 작업을 취소하는 기능은 현재 없다.

마스크 후보 조회도 크레딧이 청구될 수 있어 비용 확인을 요구한다. 이 즉시 응답 작업에는 생성 작업 ID가 없으므로 영상·이미지 생성 원장의 ID 복구와는 구분한다. 중복 클릭·탭 간 동시 접수·자동 재시도를 막고 요청 후 확인을 해제하며, 응답이 유실되면 공급자 내역을 확인하도록 안내한다. 이 유틸리티에 영속 원장 복구가 제공된다고 주장하지 않는다.

오류 분류 근거는 [Error Codes](https://docs.platform.pixverse.ai/error-codes-2394992m0.md)이며, 실제 구현은 [`motion-provider-client.ts`](../../apps/api/src/modules/studio-ai/motion-provider-client.ts), [`motion-production-manager.ts`](../../apps/web/src/domains/creator/generative/motion-production-manager.ts)에서 확인한다.

### 공급자 완료와 원본 보관 완료

| 상태 | 의미 |
| --- | --- |
| `queued`, `running` | 공급자 작업 ID를 받은 뒤 생성 상태를 확인하는 단계 |
| `submission-unknown` | 접수 여부를 확인하지 못한 상태. 기존 ID 확인·복구 필요 |
| `ready` | 공급자는 완료했지만 ToonStudio의 원본 검증·보관은 아직 끝나지 않음 |
| `completed` | 실제 바이트·형식·해시·보관 및 계정·작품 소유 연결을 확인한 상태 |
| `rejected`, `failed`, `blocked` | 전송 전 확인 실패 또는 확정 접수 거절, 생성 실패, 검열 차단을 구분한 상태 |
| 알 수 없는 공급자 상태 | 정상 상태 응답으로 채택하지 않고 조회 오류를 표시한다. 이전 원장 상태와 공급자 ID를 보존하며 기존 ID로 다시 조회한다. 별도 `unknown` 원장 상태를 추가하지 않음 |

[`motion-provider-artifact.ts`](../../apps/api/src/modules/studio-ai/motion-provider-artifact.ts)는 다운로드 주소·응답 크기·미디어 바이트를 검증하고 원본 해시를 전달한다. [`motion-production-store.ts`](../../apps/web/src/domains/creator/generative/motion-production-store.ts)는 기존 로컬 DB와 CAS 저장 계층에 원장을 기록하고 원본을 다시 읽어 해시·바이트 수·소유 연결을 확인한다. 저장 실패를 완료로 표시하지 않는다. 계정·작품 변경 또는 늦게 도착한 응답이 다른 작품으로 섞이지 않도록 경계를 유지한다.

이 경로의 서버 업로드 허용량은 8 MiB, 원본 수집 허용량은 64 MiB다. 이는 ToonStudio의 자원 제한이며 공급자의 전 작업 최대값을 뜻하지 않는다. 검증된 로컬 원본의 전달은 출처 메타데이터와 함께 이루어진다. 공급자 URL만 가지고 원본 저장을 완료했다고 판단하지 않는다.

## 4. `current`: 네이티브 제작 흐름의 범위

[`motion-workflow.ts`](../../apps/web/src/domains/creator/generative/motion-workflow.ts)는 장면 설명·이미지·영상·오디오·생성·편집·내보내기 노드와 타입이 있는 연결을 검증한다. 중복 ID, 없는 노드 참조, 입력 개수, 미디어 종류 불일치, 순환 연결, 출력 형식 불일치를 거부하고 선택한 경로의 실행 순서를 계획한다. 입력이 바뀌면 영향을 받는 후속 노드를 다시 검토하도록 표시한다.

[`motion-workflow-editor.ts`](../../apps/web/src/domains/creator/generative/motion-workflow-editor.ts)와 패널은 계정·작품별 흐름 저장·불러오기, JSON 가져오기·내보내기, 노드·연결 편집, 선택 경로 계획을 제공한다. 저장은 쓴 값을 다시 읽어 확인한다. 잘못된 저장값을 읽었다고 원래 값을 자동 덮어쓰지 않는다. JSON은 흐름 정의를 담으며 API 키, 작업 원장, 원본 파일이나 실행 참조 인덱스를 함께 내보내지 않는다.

### 단계별 실행과 원본 전달

실제 화면에서 **제작 흐름 → 현재 흐름 저장 → 선택 경로 계획 → 저장한 흐름으로 실행 준비**를 선택하면 바로 제작 탭에서 입력과 비용을 검토할 수 있다. API 키 연결, 흐름 저장, 계획, 단계 준비에는 생성 POST가 발생하지 않는다. 비용 확인은 준비할 때마다 해제되며, 사용자가 각 단계의 비용을 확인하고 실행해야 접수한다. 지원되는 연결은 다음과 같다.

| 흐름 단계 | 현재 연결한 실제 동작 | 다음 단계의 조건 |
| --- | --- | --- |
| 장면 설명 → 영상 생성 | `text-to-video`의 프롬프트를 저장한 설명에 고정하고 기존 생성 폼에서 나머지 설정과 비용을 확인 | 공급자 완료 조회와 원본 바이트·형식·해시·보관 검증을 모두 마친 `completed` 영상만 후속 입력 가능 |
| 보관 영상 + 장면 설명 → 연장 | `extend`의 `source_video_id`와 프롬프트를 현재 경로의 원본·설명에 고정 | 같은 계정·작품·키 범위의 완료 기록과 원본 CAS 재검증 |
| 보관 영상 → 화면 확장·업스케일 | `expand`, `upscale`의 `source_video_id`를 검증한 완료 작업에 연결 | 같은 범위의 원본 검증. 숫자 입력에서 정확히 표현할 수 없는 공급자 ID는 자동 연결 거부 |
| 보관 영상 + 화풍 설명 → 화풍 변경 | `restyle_prompt`에 설명을 고정하고 프리셋과 중복 입력 차단 | 원본과 설명의 변경 여부를 전송 직전에 재검증 |
| 보관 영상 → 효과음 | 설명 선택 가능. 원본 소리는 기본 유지 | 설명이 2,048자를 넘으면 첫 단계 전 중단 |
| 검증한 영상 → 내보내기 | 원본 다운로드·편집기 전달·MP4와 WebM 사이의 변환 | 형식이 다르면 화면 비율·해상도·소리 유지를 고르고 로컬에서 변환. 작업 중단·저장 버전 확인 및 원본 보존 |

영상 원본 노드에서는 같은 제작 범위의 완료 작업을 직접 선택할 수 있다. `motion-job:<작업 UUID>`는 로컬 작업 참조이며 공급자 ID로 그대로 보내지 않는다. 선택한 작업의 원본을 검증하고 기존 원장에서 해당 공급자 ID를 찾는다. 이미지·음성·마스크 등의 추가 연결을 현재 작업이 받지 않는 경우 이를 생략해 실행하지 않고 준비를 중단한다. 나머지 작업은 기존 단일 제작 폼에서 파일·참조·설정을 직접 확인하는 준비 동선을 유지한다.

### 저장한 영상 경로 연속 실행

[연속 실행](../../apps/web/src/domains/creator/generative/motion-workflow-chain.ts)은 저장한 흐름에서 글로 영상 만들기를 첫 단계로, 이어 만들기·화면 확장·선명화·화풍·효과음 중에서 선택한 작업을 다음 1~3단계로 연결한 단일 경로에 적용한다. **선택 경로 계획 → 연속 실행 검토**에서 프롬프트·기본 설정과 신규 요청 상한을 확인하고 새 작업마다 비용을 승인한 뒤 **승인한 순서로 실행**을 눌러야 시작한다. 신규 유료 요청은 화면에서 승인한 건수 이내이며 최대 4건이다. 금액·크레딧 상한은 보장하지 않는다. 내보내기는 별도로 선택한다.

기존 작업은 원장의 접수 ID로 조회하고 완료한 영상은 원본 해시를 검증한다. 아직 완료하지 않은 작업은 5초 간격으로 단계당 최대 120회 상태를 확인한다. **연속 실행 중지**, 탭 이탈, 계정·작품·키 전환, 저장 버전 불일치, 조회 한도 도달이나 검증 실패 시 추가 접수를 멈춘다. 이미 전송한 요청은 공급자에서 계속될 수 있고, 받은 ID는 원래 원장에 보존한다. 다시 검토하면 남은 신규 요청만 비용을 다시 확인한다. 승인 자체는 저장하지 않고 접수 불명, 수동 복구, 실패한 작업은 자동으로 재접수하지 않는다.

### 저장 계약과 전송 직전 확인

[`motion-production-runtime.tsx`](../../apps/web/src/domains/creator/generative/motion-production-runtime.tsx)는 두 탭에서 실행기 하나를 공유한다. API 키는 메모리에만 두며 계정·작품·인증 세대와 키 교체 세대를 구분한다. 계정이나 키가 A→B→A로 바뀌어도 이전 비동기 조회가 새 연결의 참조를 덮어쓰지 않는다.

실행 참조는 기존 `studio-motion-production` 저장소의 별도 `workflow-references:<범위>` 키에 둔다. 기존 `MotionJob`의 strict 직렬화 스키마와 작업 원장의 버전은 유지한다. 참조는 워크플로·노드·경로 지문, 직접 입력 작업의 ID·지문·원본 해시, 실제 접수 작업 ID·지문만 담는다. 작업 상태·요청·원본의 정본은 기존 원장과 CAS에 남는다. 라벨·위치·무관한 가지 변경은 경로 지문을 바꾸지 않으며, 지시·원본 연결이 바뀌거나 앞 단계에 새 결과가 생기면 이전 후속 결과를 현재 결과로 채택하지 않는다.

[`motion-workflow-submission.ts`](../../apps/web/src/domains/creator/generative/motion-workflow-submission.ts)는 기존 실행기의 전송 직전 확인에 연결된다. 실행기가 `submission-unknown` 사전 기록을 쓰고 다시 읽은 뒤, 현재 흐름과 저장한 흐름의 경로 지문, 실제 폼의 고정 입력, 최신 상위 작업, 원본 바이트를 재검증한다. 실제 사전 작업 ID에 실행 참조를 기록하고 다시 읽어 확인한 후에만 기존 POST 경로가 진행한다. 참조 쓰기·재읽기나 입력 검증이 실패하면 POST를 보내지 않고 미전송 `rejected` 기록을 남긴다. 기록 변경에도 실패하면 기존 보수적인 복구 경계를 유지한다.

같은 노드에 `submission-unknown`, `queued`, `running`, `ready` 작업이 남아 있으면 다른 설정으로 추가 접수하는 것도 차단한다. 알 수 없는 공급자 응답은 이전 활성 상태를 보존한다. 작업 원장과 참조 인덱스의 64개 한도에서는 새 저장을 실패시키고 기존 기록을 보존한다. 자동 삭제·가지치기나 사용자가 확인하지 않은 재접수는 없다.

### 접수 불명과 수동 ID 복구

응답 유실은 기존 `submission-unknown` 작업으로 남는다. 다시 열기, 실행 기록 조회, 단계 준비는 해당 유료 요청을 다시 보내지 않는다. 사용자가 공급자에서 확인한 작업 ID를 기존 복구 화면에 넣으면 조회만 수행하며 `recovered: true`를 유지한다. 접수 ID를 이미 받았으나 공급자 상태를 해석하지 못하면 해당 ID로 다시 조회한다.

수동 ID 복구는 그 결과가 원래 프롬프트·입력에서 만들어졌다는 증거가 아니다. 복구한 생성 노드의 결과를 후속 단계에 자동 연결하지 않는다. 원본 보관을 완료한 다음 사용자가 별도 영상 원본 노드에서 직접 선택하고 흐름을 저장해야 후속 입력으로 쓸 수 있다. 화면도 원래 생성 입력 일치가 미확인임을 표시한다.

## 5. `target`: 미구현·보류 범위

| 범위 | 현재 상태와 다음 확인 사항 |
| --- | --- |
| `modify` | 공개 색인에서 완전한 요청 스키마를 확인하지 못해 비활성화. 검증 가능한 공개 계약 필요 |
| 음악 영상 추가 모드 | 생성기 전체 설정과 다른 버전, 앱 업로드 한도 초과 원본은 미지원 |
| `clone-voice` | [공식 요청 스키마](https://docs.platform.pixverse.ai/create-custom-voice-43150037e0.md)에 `ErrCode`·`ErrMsg`·`Resp` 등 응답 필드가 있어 음성 입력 계약 확인 전 비활성화 |
| 부동산 영상 추가 모드 | 자동 주소 수집·음성 복제·그 외 스타일과 설정은 미연결 |
| 독립 이미지·음악·음성 생성 | 웹·CLI의 별도 모델군과 인증·요청 계약을 이 OpenAPI 어댑터에 추가하지 않음 |
| 전체 그래프 자동 실행 | 지원 영상의 2~4단계 직렬 실행·복구·원본 전달은 연결. 분기·병렬 실행, 전체 DAG 일괄 비용 승인, 금액 기반 상한, 이미지·음성·마스크 입력 해석은 미구현 |
| 외부 Canvas·팀·게시 | 외부 프로젝트·팀 잠금·공유·커뮤니티 동기화 미구현 |
| World·Game | 실시간 상호작용 세션·게임 생성·공유 계약 미연결 |
| 공급자 작업 취소·서버 백그라운드 복구 | 취소 API와 지속 실행 작업자가 없음. 화면의 대기 중단을 공급자 취소로 해석하지 않음 |
| 운영·실계정 증거 | 실제 유료 생성, 실제 계정 권한, 완료 영상의 품질, 실제 비용, 운영 CDN·API 배포는 미검증 |

보류 작업은 [`motion-provider-contract.ts`](../../apps/api/src/modules/studio-ai/motion-provider-contract.ts)의 `MOTION_DISABLED_OPERATIONS`를 기준으로 한다. 화면에서 지원한다고 표시한 뒤 임의의 비공개 경로를 호출하는 폴백은 없다. 별도 기능군은 해당 공개 계약과 ToonStudio의 권한·보관·비용 경계를 확인한 후 구현한다.

## 6. 검증 기록과 전용 CI

### 이번 단계 실행 연결의 로컬 검증 — 2026-12-10

| 검증 | 결과 | 범위 |
| --- | --- | --- |
| 모션 집중 Vitest | **8개 파일, 124개 테스트 통과** | 기존 계약·원장·패널과 신규 실행 연결·런타임. 루트 Vitest 설정을 확장한 임시 설정에서 단일 worker와 React cleanup setup 사용 |
| 변경 코드 ESLint | **18개 파일 통과** | 기존 ESLint 규칙 그대로 적용. 컴포넌트와 공유 context·파일 전달 함수를 분리 |
| 순수 실행 연결 strict TypeScript | **통과** | `motion-workflow-execution.ts`와 실제 전이 의존성, 루트 compiler 옵션 사용. 전체 웹 타입 검사를 대신하지 않음 |
| 전체 웹 타입·원래 setup을 포함한 통합 게이트 | **이 기록 시점 미검증** | 완전한 의존성을 갖춘 통합 작업본에서 별도 검증 필요 |
| 실제 브라우저·공급자 유료 생성·운영 반영 | **이 기록 시점 미검증** | 모의 API 테스트를 실제 비용·생성 품질·배포 증거로 사용하지 않음 |

새 회귀는 [`motion-workflow-execution.test.ts`](../../apps/web/src/domains/creator/generative/motion-workflow-execution.test.ts)와 [`motion-production-runtime.test.tsx`](../../apps/web/src/domains/creator/generative/motion-production-runtime.test.tsx)에 있다. 전송 전 참조 쓰기·재읽기 실패의 POST 0회, 같은 노드에서 설정을 바꾼 두 번째 유료 접수 차단, 저장값·화면 입력·상위 원본 변경, 인증·키 A→B→A의 늦은 응답 배제, 수동 ID 복구의 입력 미확인 유지, 기존 원장 strict 호환성과 64개 한도의 기록 보존을 검사한다. 공급자 상태 조회 실패와 `submission-unknown` 접수 결과 미확정도 서로 다른 경로로 검사한다.

### 이전 OpenAPI 연결 작업의 검증 기록 — 2026-12-10

| 검증 | 결과 | 범위 |
| --- | --- | --- |
| API 집중 Vitest | 4개 파일, **83개 테스트 통과** | 계약·BYOK·오류 분류·업로드·원본 수집·취소 전달·자원 제한 등 모의 경계 |
| API strict TypeScript | 통과 | 변경한 API 코드·테스트. 외부 선언 파일은 기존 검증 방식에 따라 `skipLibCheck` 적용 |
| 웹 집중 Vitest | 8개 파일, **109개 테스트 통과** | 최종 단일 worker 통합 실행. 입력·접수·복구·보관·그래프·패널 및 실제 페이지의 이미지 전달·범위 전환 검사 |
| 웹·서버 계약 통합 | 1개 파일, **28개 테스트 통과** | 18개 정상 작업 입력, 잘못된 입력의 양쪽 거부, 큰 식별자의 정밀도 보존 |
| 컴포넌트 fixture Vite 빌드 | 통과 | 실제 컴포넌트·정본 CSS와 모의 외부 포트의 번들. 운영 Studio 진입 번들 예산 검사를 대신하지 않음 |
| 웹 전체 TypeScript | **미완료** | 복구 작업본의 상위 의존성이 부족한 검사에서는 종료 코드 2, 전체 소스 의존성을 보강한 검사에서는 실행기 강제 종료(137)로 끝남. 일부 파일의 진단이 없다는 사실을 전체 타입 검사 통과로 대체하지 않음 |
| 로컬 실제 Chromium 화면 | **미실행** | 실행 파일이 없고 추가 설치 CDN이 HTTP 403을 반환하여 차단됨 |
| 유료 생성·운영 배포 | **미실행** | 테스트 통과를 실계정 생성·운영 배포 완료로 보고하지 않음 |

API 집중 검증에 사용한 `vitest.motion-api.config.ts`와 `tsconfig.motion-api.json`은 격리 실행기의 임시 설정이다. 이를 저장소에 추가하지 않는다. 저장소의 재현 가능한 단위 검증은 루트 Vitest 설정으로 실행한다.

### 집중 워크플로

[`.github/workflows/studio-ai-comic-director-complete.yml`](../../.github/workflows/studio-ai-comic-director-complete.yml)의 `motion-production` 스위트는 관련 PR 변경과 수동 실행에 대해 모션 API와 웹 모션 테스트, 이미지→모션 페이지 연결 회귀, 웹·서버 입력 계약 통합 테스트를 실행한다. `MotionProductionPanel`, `MotionWorkflowPanel`, `MotionProductionWorkspace`의 컴포넌트 테스트와 `StudioGenerativePage.motion.test.tsx`를 포함한다. 수동 실행은 병합된 main에서도 같은 검사를 재현할 수 있도록 제공하며 배포를 실행하지 않는다. Node.js 24, 고정된 액션 SHA, 잠금 파일 기준 의존성 설치, 읽기 전용 저장소 권한을 사용한다. 배포 단계나 공급자 시크릿은 없다. 기존 `core`·`verify` 필수 게이트를 유지하며 전체 타입·번들 게이트를 중복 실행하거나 대체하지 않는다.

브라우저 단계는 [`verify-motion-production-browser.mjs`](../../scripts/verify-motion-production-browser.mjs)와 [`vite.motion-production.config.mts`](../../config/vite/vite.motion-production.config.mts), [`motion-production` 검증 페이지](../../apps/web/tools/motion-production/)를 사용한다. 실제 작업 공간 컴포넌트와 정본 CSS를 렌더링하되 인증·저장·API 경계는 모의 구현이다. 이 결과는 데스크톱·모바일의 컴포넌트 화면 증거이며 **전체 운영 사이트의 로그인·권한·네트워크·실제 생성에 대한 E2E 증거는 아니다.**

CI는 생성된 결과를 `artifacts/motion-production-browser/`에서 수집한다. 실제 실행 결과와 증거는 해당 PR의 검증 기록으로 확인한다.

저장소 루트에서 실행하는 브라우저 검증 명령은 다음과 같다. Node.js 24, 잠금 파일 기준으로 설치한 pnpm 의존성, Chromium, FFmpeg와 ffprobe가 필요하다. 설치 명령은 로컬 도구와 시스템 의존성을 설치하며 공급자 생성 API를 호출하지 않는다.

```sh
pnpm exec playwright install chromium --with-deps
node scripts/verify-motion-production-browser.mjs
```

운영 배포는 이 워크플로의 목적이 아니다. 통합·병합 이후에도 루트 `AGENTS.md`와 배포 정본의 정확한 SHA·필수 CI·운영 스모크·롤백 절차를 별도로 충족해야 한다.
