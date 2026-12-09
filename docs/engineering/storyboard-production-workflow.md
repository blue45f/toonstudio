# 콘티 제작 기능 복구와 검증

- 상태: `current` — 초기 복구 PR 병합 확인, 최종 매체·저장 보정은 후속 브랜치에서 검증 중. 운영 배포 확인 전.
- 기준일: 2026-12-09
- 초기 복구 PR: [#3403](https://github.com/blue45f/toonstudio/pull/3403), 2026-12-09 병합 확인.
- 복구 기준: main `04fb210aa5bf0c2bd908f7251a651cc1592802f1`
- 후속 통합 기준: main `dcb5377c8f88b5543f7eb0a05023eed7c4a831d0`

## 복구의 의미

이전 Mac 임시 작업 폴더에만 있던 변경 전체를 다시 읽을 수 없어, 원격에 남은 최신 main·이전 작업 기록·확인 가능한 파일을 기준으로 구현하고 검증했다. 이전 로컬 커밋이나 과거 시험 결과를 이번 브랜치의 증거로 재사용하지 않는다. 원격 초안 PR에 소스 체크포인트를 남겼다.

공개 [기능](https://plotr.studio/features/)·[가이드](https://plotr.studio/guide/)·[무비](https://plotr.studio/guide/plotr-movie/)의 사용자 흐름을 참고해 ToonStudio 내부 저장소·AI 어댑터·2D 편집기·모션 편집기에 연결했다. 비공개 소스, 프리미엄 계정 내부 동작, 모델 가중치를 확보하거나 동일하게 복제했다는 뜻은 아니다.

## 실제 연결된 제작 흐름

프로젝트의 스토리/회차 원고 작업실(`StudioStoryLivingSpecWorkbench`, `StudioEpisodeStoryPage`)에서 `PlotrStoryAtelierWorkbench`를 연다. 다음 동작은 독립 예제 패널만 만든 상태가 아니라 해당 제품 컴포넌트에 연결돼 있다.

| 영역 | 현재 동작 | 확인해야 할 한계 |
| --- | --- | --- |
| 대본과 컷 | 한국어·영어 장면/컷 표식, 여러 줄 화자 대사, 내레이션을 파싱한다. 순서·분할·병합과 기존 컷 수정을 보존한다. | 모든 자유 형식 문학 대본의 정확한 의미 분석을 보장하지 않는다. |
| AI 대본 도우미 | 기존 텍스트 AI 어댑터로 초안·재작성·분석 후보를 만들고 사용자가 검토 후 반영한다. | 공급자 설정이 필요하다. 실제 유료 응답 품질을 이번 시험에서 측정하지 않았다. |
| 원고 저장·복구 | SQLite 저장 결과와 재시도 상태를 표시한다. 전체 대체 전 이전 원고를 검증해 보관하고 복구한다. | 기기 저장이며 새 계정의 클라우드 동기화를 구현한 것은 아니다. 손상 원문을 빈 문서로 덮어쓰지 않는다. |
| 일관성 소재 | 인물·배경·소품, 그림체 참조, 다른 프로젝트 소재, 원본 이미지와 생성 메타데이터를 관리한다. | 참조 이미지가 얼굴·의상·화풍의 완전한 일치를 보장하지 않는다. |
| 구도·카메라 | 인물 위치와 카메라 좌표로 180° 축을 계산하고 선택 컷에 반영한다. 기존 3D 배경/포저 진입과 연결한다. | 자유 3D 장면 편집 전체를 새로 구현한 기능은 아니다. |
| 컷 이미지 생성 | 실제 이미지 공급자 어댑터에 원본 참조를 전달한다. 소재 우선·24컷 묶음·동시 실행 3개·실패 항목 재시도·Esc 취소를 지원한다. | 브라우저가 유지되는 직접 호출 경로다. 외부 공급자 생성 품질·비용은 별도다. |
| 서버 이미지 생성 | SDXL·IP-Adapter 개인 런타임에 소재→컷 의존 순서로 제출한다. 탭 종료 후에도 서버가 작업하고 동일 요청 기록으로 재접속한다. | 실행 중인 GPU 서버·검토된 모델이 필요하다. CPU fixture 시험은 GPU 품질 승인과 다르다. |
| LoRA | 실제 학습 제출·조회·응답 유실 복구, 계정 분리, 검증된 완료 아티팩트 등록, 원고 디렉터의 모델 선택을 연결한다. | 실제 유료 학습은 실행하지 않았다. 검증된 공급자 결과 없이 가짜 완료 모델을 만들지 않는다. |
| 이미지 내보내기 | 긴 PNG/JPG, 컷·정사각·여러 2×2 시트 ZIP, PDF, 실제 이미지·효과·식자 레이어 PSD를 만든다. | PSD 식자는 래스터 레이어다. 생성 그림의 선화·밑색을 원래 레이어처럼 역분리하지 않는다. |
| 원본 보존 | 생성 원본·병합 전 원본을 바이트 그대로 ZIP에 넣고 SHA-256 manifest를 제공한다. | C2PA 서명 검증·재서명은 하지 않는다. 재인코딩한 이미지의 SynthID 보존을 보장하지 않는다. |
| 기존 2D 편집기 | 검증된 원본 이미지, 편집 가능한 말풍선, 숨김 대사/구도 메모를 새 페이지로 추가한다. 기존 페이지를 보존하고 인계 토큰 중복을 차단한다. | 실제 `StudioEditorRoute`에 연결됐으나 격리 브라우저 시험이 전체 2D Host의 렌더러·undo·권한·저장을 대신하지는 않는다. |
| 모션 인계 | 실제 컷 원본 또는 명시적인 구도 미리보기 PNG와 대사를 모션 회차로 전달한다. SQLite/CAS 저장 성공 뒤 링크를 제공한다. | 원고·모션 양쪽을 실시간 동기화하는 기능은 아니다. |
| 대사 오디오 | PCM을 실제 WAV로 만들고 음악·효과음과 영상 오디오에 혼합한다. 동일 입력 저장본 재사용·저장 실패 복구·계정 전환 차단을 지원한다. | 음성 공급자 실행과 로컬 파일 혼합은 서로 다른 검증 경로다. |
| 자기 목소리 등록 | 실제 ElevenLabs 등록·조회·TTS·동의 철회·삭제 API와 DB 원장, 화자별 음색 선택기를 연결한다. | 실제 유료 호출은 하지 않았다. 사용자 동의 확인은 생체 본인 인증을 의미하지 않는다. 지갑 크레딧 차감은 연결하지 않았다. |
| 2D 립싱크 | 기준 그림·WAV/MP3·입 모양 PNG를 넣고 파형 기반 입 모양을 편집한 뒤 실제 오디오 포함 WebM을 만든다. | 2D 합성이며 얼굴 재연 모델의 추론이 아니다. 출력 상한은 1,280px·24fps다. |
| 영상 클립 편집 | 로컬 MP4/WebM 가져오기, trim·split·reverse·0.25~4배속·재배치·fade·연속 구간 합치기·클립 및 전체 시간 자막, 별도 WAV/MP3 배치·음량·혼합 미리듣기, Opus 오디오 WebM과 지원 브라우저의 H.264 MP4를 연결했다. | 원본 영상 소리는 자동 추출하지 않는다. 현재 검증 브라우저는 AAC 인코딩과 MP4 PCM 재생을 지원하지 않아 MP4는 무음만 출력하며, 오디오 요청을 임의로 버리지 않고 오류로 알린다. 최종 6조건 UI는 검증 중이다. |

자동채색·그림체 변경에 대응하는 기존 참조 이미지 수정/재생성 경로는 재사용한다. 특정 서비스의 자동채색 알고리즘·부분 수정 정확도·요금제·팀 권한·클라우드 정책을 동일하게 구현했다고 주장하지 않는다. 기존 공유·리뷰·프로젝트 권한은 기존 제품 경로를 계속 사용한다.

## 데이터 보호와 실패 처리

### 원고와 결과

문서 계약은 깊게 검증하며 저장 원고 JSON 상한은 64 MiB다. 전체 템플릿 교체·재분석·공간 구도 반영 전에 이전 원고의 저장을 확인한다. 저장 실패를 성공 표시로 바꾸지 않는다. 이미지 생성과 AI 대본 응답은 요청 당시 원고·프로젝트·계정과 현재 상태를 비교한 뒤 반영한다.

병합 전 이미지·대사·컷 메모를 보존한다. 내보내기에 생성 이미지가 없으면 구도 미리보기임을 분명하게 표시한다. 원본 ZIP은 원래 바이트를 보존하지만 PNG/PDF/PSD와 영상 합성은 새로운 결과 파일이다.

### 서버 작업과 과금 경계

서버 이미지 생성은 SQLite에 요청 기록을 먼저 저장한다. 브라우저 재접속은 GET 조회만 하며, 응답 유실은 같은 키로 복구한다. 프록시 503을 확정 접수 거절로 취급하지 않는다. 서버가 `INFERENCE_NOT_ADMITTED`와 같은 요청 키를 반환한 경우에만 거절로 기록한다. 취소 응답이 늦어도 이전 계정이나 원고에 결과를 적용하지 않는다.

결과 반영은 React props가 재렌더되기 전이어도 `useStoryDocument.read`의 최신 원고를 읽어 검증한다. 이전 props가 남은 동안 다른 편집이 먼저 커밋되는 회귀를 수정 전 재현했으며, 변경된 입력 거절·같은 입력의 최신 메타데이터 보존·프로젝트 전환 차단을 확인했다.

자기 목소리 등록·합성은 기존 paid admission의 인증·중복·일일 한도를 사용한다. 등록 공급자의 응답을 잃으면 자동 재등록하지 않는다. 동의 철회는 원장에 먼저 기록하고 공급자 삭제 결과를 확인한다. 합성 중 또는 분산 영수증 완료 중 동의를 철회하면 늦은 결과도 사용자에게 반환하지 않는다. 이미 만들어 저장한 WAV는 새 합성 동의와 분리해 보존한다.

운영 상세는 [콘티 이미지 런타임](../operations/story-image-runtime.md)과 [복제 음성 등록·모션 대사](../operations/custom-voice.md)를 따른다.

## 검증 결과

실행 환경은 Node 24.22.3·pnpm 11.25.0·TypeScript 6.0.3·Vitest 4.1.12다. 정본 `pnpm-lock.yaml`로 새로 설치했다. lock SHA-256은 `8a2eee45a4aa224bc460b7c38e42229e9f5abf89b62512a53b9e2eb3e0590308`이며 의존성 범위를 낮추거나 lock을 바꾸지 않았다.

시험 파일 목록, 실제 매체 수치, 조건별 화면 결과와 원본 보고서 SHA-256은 [검증 기록](./storyboard-production-validation.json)에 보존한다. 실패한 전체 실행과 수정 후 부분 재검증을 별도 항목으로 기록한다.

### 자동 시험·타입·DB

| 범위 | 실행 결과 |
| --- | --- |
| 최종 고정 웹 회귀 | 32개 시험 파일·261개 시험 통과. 콘티 저장·대본·컷·인계·내보내기, 개인 런타임 계약, LoRA, 모션 대사·복제 음성, 립싱크, 실제 `StudioEditorRoute`의 로컬 문서 인계 연결을 포함한다. 새 영상 오디오·컨테이너 시험은 별도 범위다. |
| 백그라운드 이미지의 프런트 계약 | manager·기존 client·신규 client 3개 파일·32개 시험 통과. |
| 재렌더 전 이미지 반영 경합 | 실제 Controls·hook의 신규 3개 회귀를 포함해 manager·Workbench 3개 파일·21개 시험 통과. 수정 전 최신 대본 덮어쓰기를 재현했다. |
| 신규 Python 콘티 계약 | 26개 시험 통과. 순서·참조·SQLite·동일 요청·소유자·취소·507 공간 제한·GPU 승인 요청 형식 포함. |
| 기존 Python runtime까지 포함한 검사 | 새 GPU 승인 요청 시험 추가 전 실행: 71개 통과·2개 실패·1개 skip. 실패는 변경하지 않은 의존성 하한 기대값과 현재 requirements의 불일치다. skip은 설치되지 않은 모델 의존성이 필요한 기존 시험이다. |
| 복제 음성의 PostgreSQL | 실제 격리 PostgreSQL 17.12에서 11개 경계 통과. migration 반복·동시 등록·소유자·중복·철회 경합·한도 rollback 포함. |
| 빈 DB bootstrap의 마이그레이션 계약 | 이번 `0157_custom_voice` 추가를 고정 기대 목록에 반영한 뒤 `scripts/bootstrap-empty-production-database.test.mjs` 35개 시험 통과. 기존 마이그레이션 기대값은 유지했다. |
| 복제 음성·모션 focused 타입 | 정본 tsconfig를 상속한 API 4개 진입점·웹 20개 진입점 TypeScript 6 검사 통과. |
| 영상·오디오 focused 타입 | 실제 `StudioGenerativePage`·편집기·오디오/자막·공유 WebM mux와 새 시험을 포함한 18개 진입점 TypeScript 6 검사 통과. 이후 실제 브라우저에서 확인한 raw Opus와 0.1ms 시간 눈금 보정까지 포함한 최종 재검사는 최신 main 통합 뒤 수행한다. |
| 콘티 focused 타입 | 실제 `PlotrStoryAtelierWorkbench`·`PersonalRuntimeWorkspace`·`StudioAiStoryboardDirectorSection`을 포함한 제품 진입점 54개를 정본 tsconfig·strict·실제 의존성으로 검사해 통과. sparse checkout에서 빠진 Vello 선언은 HEAD의 원본 그대로 복원했다. 이후 원고 authority 보정과 최신 main 통합을 포함해 재검사한다. 전체 `StudioEditorRoute`·2D Host 타입 검사 통과를 뜻하지 않는다. |
| 전체 웹·API 타입 | 환경 메모리 제한에서 SIGKILL/137로 중단. 오류 0 또는 통과로 기록하지 않는다. 별도 TS 7 보조 시도도 중단됐으며 정본 게이트의 대체 증거로 사용하지 않는다. |

중복되는 부분 집합 시험 수를 더해 전체 통과 수로 표시하지 않는다. 최종 통합 시험과 화면 검증의 확정 수치는 아래 실행 기록과 PR에 기록한다.

### 실제 브라우저·출력 파일

화면 조건은 데스크톱 1,440×900·모바일 375×812 각각 light/dark/contrast다. 하네스는 실제 제품 컴포넌트·CSS와 실제 SQLite/OPFS를 사용하되, 공급자 응답이나 이미지 fixture를 쓴 부분을 보고서의 `scope`에 명시한다. 생성 모델 품질이나 전체 앱 라우트 통과로 바꾸어 해석하지 않는다.

| 하네스 | 검증 대상·현재 증거 |
| --- | --- |
| `scripts/story-image-generation-browser.mjs` | 실제 PNG 입력, 소재 우선 배치, 실패 컷 재시도, Esc·늦은 응답 차단, SQLite 보존, 6조건 통과. |
| `scripts/story-image-export-browser.mjs` | 실제 이미지 출력·원본 ZIP·PSD/PDF와 6조건. 생성 모델 호출 없음. |
| `scripts/story-durable-images-browser.mjs` | 6조건 통과. 브라우저 새로고침 전후 POST 1회, 실제 SQLite gateway, 소재 1개·컷 2개 원고 저장, 원본 ZIP 3개 PNG+manifest, 서버 취소 확인. 모델은 CPU 이미지 fixture. |
| `scripts/generated-video-browser.mjs` | 6조건과 실제 5개 영상 출력 통과. 2배속 1초/24프레임, 역재생·재배치 3초/72프레임, fade·MP4 입력, 원본 해시 보존·취소·미지원 처리 포함. |
| `scripts/audio-lip-sync-browser.mjs` | 6조건 통과. VP9+Opus 파일을 실제 디코딩해 입 모양 4개 프레임과 음성을 확인했다. 2초 입력의 마지막 50ms 신호 RMS는 원본 0.424256·출력 0.423974다. 꼬리 무음을 실제 버퍼에 추가한 후 영상 2.145초·디코딩 오디오 2.1초로 끝 신호 보존을 확인했다. |
| `scripts/motion-dialogue-browser.mjs` | 최종 음성 패널·hook·제품 CSS의 6조건 모두 통과. 조건당 기능/복구 8개, 최저 대비 16.02(light)·16.11(dark)·19.23(contrast), 넘침·겹침·접근성·콘솔 오류 0. 별도 격리 `MotionWebtoonPage` 실행은 기능 13개와 실제 오디오 포함 영상 확인까지 통과했지만 당시 누락 이미지 때문에 전체 보고서는 실패했다. 전체 Page/route가 최종 6조건을 통과했다고 해석하지 않는다. |
| `scripts/story-workbench-browser.mjs` | 실제 Workbench 간편 모드의 SQLite 저장→재로딩과 인계 기능 10개, 6조건의 2D 인계 소비자 검증을 통과했다. 기존 전체 보고서는 SVG 글자 대비 때문에 실패로 남겼다. 실제 컴포넌트의 색과 이름 배경을 수정하고 6조건·24개 SVG 글자를 별도로 재검증해 모두 4.5:1 이상임을 확인했다. 전체 2D Host의 read/apply는 어댑터이며 렌더러·undo·권한·저장 검증을 대신하지 않는다. |

다음 명령은 저장소 루트에서 실행한다. 브라우저에는 해당 환경에서 설치한 Chromium 실행 경로를 `STORYBOARD_CHROMIUM_PATH`로 지정한다. 자기 목소리 DB 시험은 격리된 로컬 PostgreSQL만 허용한다.

```sh
pnpm harness:verify
pnpm exec vitest run apps/web/src/domains/creator/planning/plotr --maxWorkers=1
python -m pytest services/creator-inference/test_story_images.py -q
node --import tsx scripts/verify-custom-voice-storage.mts
node scripts/story-durable-images-browser.mjs
node scripts/story-workbench-browser.mjs
node scripts/audio-lip-sync-browser.mjs
node scripts/generated-video-browser.mjs
MOTION_DIALOGUE_ISOLATED_PAGE=1 node scripts/motion-dialogue-browser.mjs
MOTION_DIALOGUE_PANEL_ONLY=1 node scripts/motion-dialogue-browser.mjs
```

Python 환경은 `requirements-test.txt` 설치가 필요하다. 브라우저 큐 하네스에는 그 Python 경로를 `CREATOR_TEST_PYTHON`으로 전달한다. `STORY_DURABLE_DATA_DIR`은 시험용 큐를 둘, 실제 여유 공간 2 GiB 이상인 파일시스템을 선택할 때 사용한다. 제품의 디스크 제한은 비활성화하지 않는다.

## 원격 상태와 남은 게이트

초기 복구 PR의 첫 원격 체크포인트는 `beaa89c22e3e6f2678e7f5eff7bb8066b34c70b3`, 두 번째는 `7929ce974184fe8710e5db56259dfd9e040f1942`, 세 번째는 `b51e35f85749723de32006fa9dd22d2ddb1f021a`다. 로컬과 원격의 커밋 메타데이터는 다르지만 각 체크포인트의 동일한 tree SHA를 대조했다.

후속 검증 중 GitHub에서 PR #3403이 2026-12-09 13:21:27(KST)에 병합됐음을 확인했다. 병합 SHA는 `dcb5377c8f88b5543f7eb0a05023eed7c4a831d0`이며 이 작업에서는 병합 명령을 호출하지 않았다. 아직 미게시였던 음성 끝부분·원고 경합·오디오/자막 내보내기 보정은 최신 main 기반의 별도 후속 PR로 보존한다. 초기 복구 PR의 병합을 최종 검증 성공이나 운영 배포로 해석하지 않는다.

두 번째 체크포인트의 원격 session goals에서는 3,223개 통과·3개 실패가 보고됐다. 이 작업에 관련된 LoRA 모달 시험은 실제 완료 아티팩트 계약에 맞춰 보정했다. 나머지 두 실패는 변경하지 않은 `studio-surface-meeting-brief.test.tsx`와 `GrandAtelierWave1.test.tsx`의 기대 문구 불일치이며 해당 파일을 임의로 고치지 않았다. 최종 head의 원격 CI는 별도로 확인해야 한다.

세 번째 체크포인트에서는 architecture boundaries·collaboration document sync·competitor replacement certification이 통과했다. Creator hiring 시험은 667개 통과·1개 실패로, 이번에 추가한 `0157_custom_voice`가 빈 DB bootstrap의 고정 기대 목록에 빠진 문제였다. 해당 목록의 누락 한 줄을 추가한 뒤 로컬 35개 시험이 모두 통과했다. 나머지 원격 실행의 대기·진행 상태는 성공으로 간주하지 않는다.

같은 head의 marketplace 실행은 1,929개 통과·3개 실패였다. 위 bootstrap 누락 외 두 건은 변경하지 않은 `home-nav-create-vivid.contract.test.tsx`와 `market-vivid-clarity.test.tsx`의 UI 계약 불일치다. 최신 main에는 별도 병렬 작업의 음성 생성 API와 모션 메타데이터 변경도 포함돼 있어 후속 통합 시 호환성을 다시 검사한다.

운영 반영에는 전체 타입·빌드·필수 CI, 전체 Studio/2D Host의 통합 시험, 실제 GPU 생성과 공급자 계정의 명시적 실호출, `0157_custom_voice.sql`의 운영 적용·환경 설정이 남아 있다. 미실행 항목을 완료로 표시하거나 게이트를 우회하지 않는다. GPU 호스팅·유료 공급자·모델 라이선스의 운영 승인과 배포는 기존 저장소 절차를 따른다.
