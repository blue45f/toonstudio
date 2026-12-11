# 창작 작업실 기능 대조 및 검증 범위

- 상태: migration
- 기준일: 2026-12-11 (한국 시각)
- 조사 대상: Adobe Firefly 웹앱과 Adobe 공식 공개 도움말·API 문서
- 최초 구현 기반: 870b574896c296ad09012ff099d083c00e500c72
- 후속 통합 기준 main: 5f45d082f7fef8175a846aa210520dacf68ecfbb
- 2026-12-11 통합 기준 main: 694fcec24ffd72a38298a3c0f2a2500b13d67ea7
- 진입점: /studio/generate?view=creative
- 소유 경로: apps/web/src/domains/creator/generative/creative-workspace/
- 소스 상태: [PR #3437](https://github.com/blue45f/toonstudio/pull/3437), [#3445](https://github.com/blue45f/toonstudio/pull/3445), [#3449](https://github.com/blue45f/toonstudio/pull/3449), [#3454](https://github.com/blue45f/toonstudio/pull/3454), [#3470](https://github.com/blue45f/toonstudio/pull/3470)이 main에 병합됐다. #3470의 최종 source는 c3a6eee0a911621ec1d0734c33aebb4b5a2163be, 병합은 2165270a1ff59466c03a198483e0fb36426be1e2다. 로컬 정상 통합 커밋 deb9f87055d8ab14d6a4b4345f9190dec075d008과 두 원격 커밋의 전체 tree는 88f2f554def5117fc9bb2940587e09d080c8763e로 같다. 이 메인의 변경 범위 하네스는 통과했다. 전용 CI의 단위 검사 네 단계는 통과했지만 실제 브라우저는 Graph 결과 캡처에서 실패했으며 후속 수정·검증을 진행했다. 운영 배포와 공급자 실호출은 완료하지 않았다.

## 1. 구현 원칙과 조사 제한

공식 문서에서 관찰한 사용자 동작을 ToonStudio의 기존 모델·저장·전송 권위에 맞춰 독립 구현한다. Adobe의 소스 코드·모델 가중치·비공개 인증 흐름을 가져오는 작업이 아니다. 메뉴나 합성 결과를 실제 기능 구현으로 계산하지 않는다.

초기 조사에서는 REA·연결된 Mac에 접근하지 못해 공식 문서를 사용했다. 2026-12-10 후속 조사에서는 Mac에 설치된 **REA 6.9.0**의 `capture-browser-scenario`를 실제로 실행해 공개 홈, 이미지 생성·편집 진입, Graph를 관찰했다. 공개 홈의 이미지·영상·음성·Boards·Graph·Builder·Custom Models·Creative Production 메뉴와 Graph의 템플릿 목록을 확인했다. 이미지 생성·편집은 비로그인 셸까지만 보였으므로 내부 조작을 검증한 것으로 계산하지 않는다.

REA 증거 식별자는 홈 `ev_af7f62265d3dc15eb6f6f0e09b0a4359d2ce361f292225939f74416bd763f5d2`, 이미지 생성 `ev_bc769a9c8c50b0a54d6621bfd814681b34ff249cc215abad8bb9b6df54d8d03e`, 이미지 편집 `ev_54c34b8df9675bcb1adeb03d7be2326cf6c9cd927c7e7ab8c8004a2218031880`, Graph `ev_329658558d0e6a135535d3d391c3f4a0eb8205fc6b76524b29e91e618398024c`다. 이들은 관찰 기록이며 생성 성공·계정 이용 권한·서버 구현의 증거가 아니다. 2026-12-10 사용자가 로그인한 뒤 같은 Chrome 프로필로 추가 대조했다. 홈의 계정 버튼을 확인했고, 새 빈 보드의 실제 편집 도구와 Graph 템플릿 진입을 관찰했다. 유료 생성·공유·계정 설정 변경은 수행하지 않았다.

### 로그인 후 관찰 범위

| 화면 | 실제 관찰 | REA 증거 |
| --- | --- | --- |
| 홈 | 계정 버튼, AI 어시스턴트·이미지·비디오 선택, 최근 항목, 빠른 작업 | `ev_fae9d75744edfbbdfaa046e7662936990142aefad2c0ec5c3bfea4c97b4cc0fe` |
| 이미지 편집 진입 | 로그인된 탐색 셸을 관찰했다. 내부 편집 조작은 아직 확인하지 못했다. | `ev_97057b3b102c89200c99f715a14468fcc6a90ac541de7cd469c4526e1e43522c` |
| 보드 목록 | 새 보드, 스타터 워크플로와 11개 추천 용도 | `ev_8300dacb64692c2d5b2184275649f86c141ba03d6c6855114836ee4cf5703ee2` |
| 새 빈 보드 편집기 | 선택·아트보드·컬렉션·텍스트·모양·주석·콘텐츠 추가, 속성·작업 이력·검색·댓글, 이미지/비디오 생성, AI 어시스턴트의 첨부·에이전틱 설정 | `ev_93099a98a7656c719ecd2924ee0629874e18e35c70d92971ac160b00d2477f27` |
| Graph 목록 | 새 그래프 링크와 20개 템플릿. 합성·스토리보드·캐릭터 일관성·이미지/영상 생성·스케치→3D·셰이더 등을 포함 | `ev_e13582a4e0935e79912daf0cfa7ec32f784837241683eac567696b255cd9cb36` |

후속 재접속에서는 로그인된 Graph 생성 URL이 목록으로 돌아가며 Pro Plus/Premium 이용 안내를 표시하는 것을 관찰했다. 증거 `ev_ad307ed06c1b5bcc07770ca1be41570e4470bf01bdd08a0eb76bc92d6dad77bf`의 URL·접근성 캡처는 완료됐지만 내부 노드 편집 검증은 아니다. 이벤트·네트워크는 선택하지 않아 해당 전체성은 주장하지 않는다. 이미지 편집 재관찰 `ev_f60d859b130a0461ec020670a7112c78dc76bdf30c244ea99355b6bdc5ebb502`도 탐색 셸과 비활성 공유 버튼만 확인했으므로 내부 편집 기능 완료 근거에서 제외한다.

보드 내부 버튼의 존재와 AI 생성 성공은 별개다. Graph 편집기 직접 진입에서는 관찰 대상 탭이 사라져 내부 캡처가 완성되지 않았다. 해당 시도 `ev_94b32cf3391d588ff947e63357b2c71362b9f63fcfb3ada1e1b11fc64855fa87`은 기능 확인 근거에서 제외한다. 브라우저 연결의 불안정성과 미관찰 범위를 그대로 유지한다.

실행기가 두 차례 초기화되면서 로컬 작업본과 의존성이 사라졌다. 소스·테스트를 GitHub blob으로 먼저 보존하고 격리 실행기를 재구성했다. 원격 저장 성공, 로컬 검사 통과, 필수 CI 통과, 운영 반영은 서로 다른 상태다.

## 2. 이번 변경의 사용자 동작

| 영역 | 작성한 동작 | 데이터·실행 경계 |
| --- | --- | --- |
| 통합 진입 | 기존 생성 화면에 지연 로드되는 창작 작업실 탭, 생성·편집·보드·일괄 작업·보관함 | 기존 레이어/영상 작업은 유지. 계정·작품별 세션 분리 |
| 이미지 생성 | 현재 허용된 이미지 모델 경로 하나 선택, 후보 1~4개 순차 생성, 지원하는 종횡비, 스타일·구도·인물·소품·공간 참조 | 기존 userAiJson의 전송·비용 가드 유지. 자동 유료 재시도·다른 경로 전환 없음 |
| 모델 비교 | 사용자가 2~4개 모델 경로를 직접 선택하고 같은 설명·참조로 경로당 후보 1개 요청. 요청·실제 응답 모델과 경로별 상태 표시 | 모든 경로의 참조·크기·전송·비용 정책을 첫 요청 전에 검사. 실패·취소·계정/설정 변경 시 후속 요청 중단, 완료 후보 보존. 참조 Blob·디코딩 공유 |
| 생성 결과 | 실제 출력 디코딩, 부분 실패/취소에서 완료 결과 보존, PNG/JPEG/WebP 다운로드, 즐겨찾기, 보관함 저장·원본 재저장 | 공급자별 미지원 옵션은 보내지 않음. 시드 미지원 명시. 보관 상한 초과 결과는 원본 다운로드를 유지 |
| 결과 출처 | 생성 후보와 보드에서 모델명 300자·공급자 호스트 253자의 같은 한도 적용 | 정상 응답 모델명은 그대로 보존. 한도를 넘긴 응답 메타데이터는 이유를 표시하고 제외하며 이미지 원본·다운로드는 유지 |
| 로컬 편집 | 자르기, 90도 회전, 좌우/상하 반전, 크기 변경, 노출·대비·채도, 단색 투명화/페더, 원본 비교, undo/redo | 실제 RGBA 연산. 단색 투명화를 AI 객체 분리라고 표시하지 않음 |
| 이미지 표시 | 화살표·사각형 테두리·직선을 드래그하거나 좌표로 지정하고 색과 선 굵기를 조절한다. | 적용하면 픽셀에 합친다. 원본 비교, 되돌리기·다시 실행, PNG 다운로드, 보드 저장에 반영한다. |
| 이미지 원본 | PNG/JPEG/WebP 시그니처·헤더·실제 크기 검사 | 원본당 12MiB, 4,194,304픽셀, 한 축 4096px |
| 보드 | 이미지·메모·도형·아트보드, 이동·크기·색·내용, 다중 선택·정렬·앞뒤 순서, 항목 제거, 로컬 댓글 | 자유 배치의 키보드 대체 조작 제공. 본문·댓글 초안은 항목별로 보존. 공동 편집·원격 댓글로 표시하지 않음 |
| 보드 검색 | 저장된 항목 본문과 로컬 댓글 검색, 일치 항목·댓글 수 표시, 이전/다음·Enter/Shift+Enter로 결과 선택, Esc로 해제 | 한글 조합 도중 Enter는 이동하지 않는다. 검색어만 바꿀 때는 다중 선택과 배치를 유지하며, 검색 밖의 선택도 표시한다. 미저장 초안은 보존하되 검색하지 않는다. 메모 글자 뒤에 항목 색을 채우고 상대 휘도에 따라 흑백 글자를 선택한다. |
| 갤러리 | 이름·프롬프트 검색, 즐겨찾기, 결과 크기·모델·프롬프트 표시, 보드 배치, 다운로드, 확인 후 자산 삭제 | 생성 결과는 사용자가 저장한 뒤에 지속됨 |
| 저장 | SQLite 메타데이터와 기존 OPFS 내용주소 원본 저장소, 원본 pin, 불변 revision, 포인터 커밋, 재읽기 확인 | 새 localStorage/IndexedDB 원고 정본을 만들지 않음. 소유자·작품 튜플 분리 |
| 실패·동시 편집 | 저장 실패 시 성공 안내 금지, 다른 탭 revision 충돌 시 거절, 이전 저장본·원본 보존, 계정 변경 후 늦은 응답 차단 | 저장 Promise 완료 후에만 성공 표시. Web Locks 없는 환경은 안전 저장 실패 안내 |
| 부분 편집 마스크 | 사각형 선택·칠하기·지우개, 실행 취소·다시 실행, 키보드 조작, 원본 위 별도 마스크 합성 | 지우개는 선택 영역에만 적용. 비어 있는 선택은 마스크 파일로 보내지 않음. 잠금·원본 변경 시 미완성 획 취소, 마지막 포인터 좌표 보존 |
| 제작 작업 이력 | 계정·작품·연결별 작업 요약, 복구용 요청 ID, 원본·결과 열기, 명시적 이전 기록 가져오기 | SQLite 원자 포인터와 OPFS 내용주소 파일 사용. 목록 조회는 바이너리를 다시 읽지 않고 제출/열기에서 원본 검증. 이전 IndexedDB는 읽기 전용이며 재접수하지 않음 |
| 모션 제작 흐름 저장 | 같은 계정·작품의 흐름을 SQLite에 저장하고 revision 대조. 읽기 실패·경합 시 초안 보존과 JSON 내보내기 | 이전 localStorage는 명시적으로 초안에 가져오기만 허용. 저장 중 편집·계정 전환·응답 유실을 구분하며 공유 DB를 닫지 않음 |
| 스토리 초안 저장 | 기존 원고의 스토리·컷 분할 UI에 비동기 SQLite 저장·revision CAS·readback·실패 세대 재시도 연결 | 실제 수정과 초기 로드 placeholder 구분, 저장 중 새 입력·이전 scope의 늦은 응답 차단. 이전 localStorage는 명시적 읽기만 허용 |
| 스토리 충돌·복구 | 현재 편집과 손상 원본의 별도 다운로드, 백업 후 최신본 열기, 원본 보관을 확인한 뒤 같은 손상 raw만 교체 | 강제 충돌 덮어쓰기 금지. main의 v12 영수증 API와 내용 해시별 불변 복구 원장·목록·복원을 유지한다. 미확정 초안은 탭 메모리와 종료 경고로 추가 보호 |
| 편집 가능한 선화 전달 | 제작 도구 이미지 결과에서 기존 작품 라이브러리로 이동하고, 대상 원고의 현재 페이지에서 확인 후 기존 Worker·기본 네이티브 선택 런타임의 lineart→DrawEl 경로로 추가 | 단색 채움 조각·최대 1024px 분석. 계층 조립 전 512윤곽·65,536점 예산 검사. 실제 Worker의 선화 변환은 브라우저에서 확인했다. 원고 화면에서의 편집·저장·복원 검사는 6절에서 별도로 다룬다. |
| 파일 교환 | 보드 JSON 내보내기·가져오기, 가져올 때 기존 보드에 합치고 식별자 재발급 | 외부 URL·SVG·미지원 필드·과대 파일·중복 참조 거절. 모든 이미지를 순차 디코드·치수 대조한 뒤 한 번 저장 |
| 작업 그래프 | 원본→로컬 변환 또는 AI 이미지→출력, 연결 선택·분기·복수 출력, 모델·지시문을 포함한 템플릿 JSON | 출력 조상만 실행하고 공유 AI 노드는 한 번 요청한다. 기존 generateCreativeCandidates→userAiJson 사용 |
| 부분 그래프 재사용 | 원본에서 선택 단계까지 연결된 한 경로를 JSON으로 내려받고 파일이나 텍스트로 다른 그래프의 지정한 단계 앞에 삽입한다. | 다른 분기와 실행 결과는 내보내지 않는다. 파일에는 선택 경로의 프롬프트·모델이 포함된다. 삽입 전에 구조·모델·예산을 검사하며 삽입만으로 생성을 요청하지 않는다. |
| 일괄 실행 | 원본 1~8개, 최대 32노드, 실행당 AI 요청 최대 8회, 연결·픽셀·받을 후보 용량·모든 모델 사전 검사 | 첫 실패·취소·인증/설정 변경 뒤 추가 AI 요청 중단. 받은 원본은 후속 실패에도 같은 탭의 계정·프로젝트별 메모리에 보존하며 저장·다운로드·명시적 비우기를 제공 |

Graph 결과는 같은 탭의 메모리에서 계정·프로젝트 이동을 넘어 보존한다. 전역 동시 실행 1개·최대 8범위, 범위별 256/전역 512단계와 고유 이미지 기준 픽셀·문자 예산을 적용한다. 이미 받은 과대 원본은 유지하고 다음 요청을 차단한다. 정상 원본을 자동 축출하지 않으며, 결과를 비우기 전에는 페이지 이탈 경고를 유지한다. 새로고침·탭 종료 이후 자동 복원하는 영구 이력은 아니다.

보드 전체 이미지 원본 합계는 48MiB, 자산 48개, 보드 항목 160개로 제한한다. 프롬프트는 24,000자를 보존한다. 보드 파일 가져오기·내보내기는 같은 96MiB 상한을 사용하며, UTF-8 댓글·프롬프트와 base64 이미지 용량을 함께 고려한다. 가져오기는 기존 내용을 지우지 않는다. 보드의 항목 제거는 원본을 유지한다. 보관함의 자산 삭제는 이미지 이름과 연결된 배치 개수를 확인한 뒤 자산과 해당 배치를 함께 제거하며, 되돌리기로 복원할 수 있다. 이전 revision의 원본 pin은 저장소 안전망 정책대로 유지하므로 즉시 물리 공간 회수를 약속하지 않는다.

## 3. 기존 실제 구현과 연결

아래 경로는 apps/web/src/domains/creator/를 기준으로 한다. '기존'은 코드와 소비 경로를 확인했다는 뜻이며 이번 변경에서 운영 실호출을 새로 검증했다는 뜻은 아니다.

| 기능 | 실제 소스·진입 | 판정 |
| --- | --- | --- |
| 생성 채우기·제거·확장·재조명 | ai/StudioFreeImageLayerEditDialog.tsx, ai/useStudioFreeImageLayerEdit.ts → Studio 이미지 inspector | 기존 실제 document authority 사용. 독립 편집 화면에서 원고를 직접 덮어쓰지 않음 |
| 객체 배경 제거 | studio-onnx-foreground.ts의 U2Netp 경로 | 기존 로컬 모델·런타임 준비 상태에 의존 |
| 4배 업스케일 | studio-onnx-upscale.ts, studio-onnx-realesrgan.ts | 기존 실제 ONNX/알파 처리, 준비 상태 확인 필요 |
| 레이어 작화·캐릭터 시트 | generative/StudioLayeredStageWorkbench.tsx, /studio/generate?view=layers | 기존 연결 |
| 이미지→영상 | generated-video-provider.ts, generated-video-provider-manager.ts | 기존 fal Veo/Kling/Seedance 제출·poll·취소·결과 검증 |
| 2D→3D·3D→2D | generative/media-inference-client.ts | 기존 추론 서버 준비 상태에 의존 |
| 타임라인 | generative/GeneratedClipEditor.tsx, /studio/generate?view=media | 기존 trim/split/join/속도/reverse/fade/오디오/자막/실제 export |
| 음악 | music/StudioMusicPage.tsx, /studio/assets/audio | 기존 서버 status/generate 및 라이브러리 |
| 음성·전사·모션 | motion-webtoon 계열, /studio/motion-webtoon | 기존 서버 TTS·사용자 음성 합성→WAV 경로와 전사·모션 연결. 브라우저 미리듣기와 실제 파일 출력을 구분하며 공급자 실출력은 미검증 |
| 사용자 모델 학습 | ai/StudioAiLoraTrainingPanel.tsx, studio-lora-job-manager.ts | 기존 fal 학습 ZIP 업로드·제출·조회·취소·모델 원장 |
| 참조 보드 | StudioReferencePanel.tsx, studio-reference-board.ts | 기존 원고 내부 reference panel |
| 제작 도구 | generative/creative-tools/CreativeMediaWorkbench.tsx, /studio/generate?view=tools | 최신 main의 생성·마스크·결과 전달 흐름을 보존. 세부 범위는 [제작 도구 대조](../creator/creative-tools-capability-matrix.md) 참조 |
| 미디어 제작 | generative/MotionProductionWorkspace.tsx, /studio/generate?view=media | 최신 main의 원본 복구·미디어 제작·출력 인계를 함께 유지 |
| AI 설정 | /settings/ai | 연결·모델·전송·비용 정책의 기존 권위 |

기존 dynamic-workflow-ecosystem 일부 adapter는 C2PA 검증·게시 결과를 합성한다. 이를 실제 서명·배포·생성 그래프 완료의 근거로 사용하지 않는다. 실제 소비자를 찾지 못한 studio-linked-reference-board.ts도 완료 범위에서 제외한다.

## 4. 아직 동등 구현으로 볼 수 없는 범위

| Firefly 공개 기능 | 현재 차이와 필요한 다음 증거 |
| --- | --- |
| Adobe Firefly/Image5 자체 모델 | Adobe Developer Console 서버 인증·entitlement·실호출 검증 없음. 웹 로그인만으로 API 권한이 생기지 않음 |
| 모든 외부 이미지·영상 모델 | 현재 기존 경로 및 검증된 설정 계약만 재사용. Adobe 파트너 모델 전체 호출권한 미확인 |
| Markup·객체 회전·생성형 텍스트 편집 | 로컬 표시를 이미지에 그려 저장할 수 있다. 표시를 해석한 생성형 편집·개별 객체 회전·모델별 실제 출력은 미검증 |
| Restyle의 강도별 변형 스트립 | 일반 색 보정과 구별. 실제 스타일 변형 모델 및 마스크 보존 검증 필요 |
| 텍스트→임의 벡터 | 생성 이미지의 기존 lineart 트레이싱과 원고 요소 전달을 추가했다. 임의 프롬프트를 벡터로 해석하는 모델과 일반 SVG의 fill·transform·미지원 명령 보존은 별도 범위다. |
| 텍스트→영상·카메라 참조·첫/끝 프레임 전체 | 최신 main에 PixVerse 텍스트→영상·전환, fal Veo 첫/끝 프레임 등 실제 요청 경로가 존재한다. 공급자별 실출력 및 Firefly 전체 제어와의 동등성은 미검증 |
| 영상 프롬프트 편집·프레임 수정·업스케일·배경 제거 | 최신 main의 PixVerse 업스케일·restyle·확장과 fal LTX 영상 마스크 편집을 보존했다. 영상별 실제 결과와 잔여 편집 기능 검증 필요 |
| 음성/영상 번역·더빙·립싱크·가상 아바타 | 서버 TTS→WAV, fal/PixVerse 립싱크·아바타 요청 경로가 존재한다. 번역·화자 보존·음성 합성·립싱크를 묶은 전체 더빙과 공급자 실출력은 미검증 |
| 목소리 가이드 효과음·영상 맞춤 음악 | 기존 음악 생성과 차이가 있음. 별도 입력·타이밍·권한 계약 필요 |
| Firefly Timeline 전체 | 현행 타임라인의 8클립·240초 등 제약 존재. 자유 멀티트랙·자동 자막/텍스트 기반 컷·Quick/Voice Cut 전체와 동등하지 않음 |
| 원격 Boards 공동 편집·권한·댓글 | 새 보드는 기기 로컬. 공유 JSON은 실시간 협업이 아님 |
| AI Assistant 실행·기억·브랜드 관리 | 기존 제안형 디렉터와 구별. 사용자 기억 편집/삭제와 실행 도구 권한 필요 |
| Graph의 모델 비교·서브그래프·원격 실행 | 생성 화면의 명시적 2~4개 모델 비교는 추가했다. 작업 graph에 기존 이미지 생성 경로의 참조 입력 AI 노드를 추가했다. 단일 경로 재사용을 지원한다. 다중 입출력 중첩 그래프·비디오 노드·원격 실행·영구 실행 이력과의 통합은 남음 |
| Custom Models 전체·Style IDs | 기존 fal LoRA는 Adobe 모델 학습·Design Intelligence의 동등 구현이 아님 |
| Enterprise Production·Capsules·데이터 병합 | 별도 workflow 실행·권한·템플릿·batch artifact 검증 필요 |
| Content Credentials·C2PA·Adobe 앱 연동 | 실제 서명/검증/인계 증거 없음. 합성 상태로 성공 처리하지 않음 |

## 5. 검증 계약

실행 결과는 PR과 CI 로그의 정확한 SHA로 확인한다. 작성된 테스트 개수와 통과한 테스트 개수를 섞지 않는다.

필수 확인:
- 새 도구 전용 Vitest: 입력 검증·픽셀 결과·알파·원본 불변·DAG·취소·부분 결과·저장 실패·원본 pin·동시 탭·계정 전환.
- 기존 StudioGenerativePage 테스트: 레이어·이미지 제작·제작 도구·영상·창작 작업실 다섯 영역의 키보드 탐색·선택·지연 로드·레이어/영상 상태 유지.
- pnpm harness:verify 및 변경 파일 lint·Secretlint·타입 검사.
- 데스크톱 1440×900, 모바일 375×812의 light/dark/contrast: 가로 넘침, 깨진 이미지, 겹침, 키보드, 조작 영역, 대비, 콘솔·네트워크 오류.
- 실제 사용 가능한 모델을 통한 별도 수동 생성 검증. 공급자 키가 없거나 비용이 허용되지 않으면 기능이 준비된 것으로 표시하지 않음.
- 운영 반영은 녹색 필수 CI, 정확한 main SHA, 빌드 메타데이터, 배포 후 스모크를 모두 만족한 뒤에만 기록.

## 6. 검증 실행 환경과 재실행

### 2026-12-11 후속 변경

메인 694fcec2의 사각형 마스크와 보드 재개방·이미지 디코딩 검사를 유지한다. 스토리 선택 상자는 편집·게시 화면에서 시스템 메뉴를 사용한다. 원고 저장 모듈은 메인 구현을 유지한다.

- 이미지 표시는 원본과 표시 적용본을 각각 PNG로 저장한다. 선 위와 바깥의 픽셀을 읽고, 되돌리기와 다시 실행 때 파일 해시가 해당 단계와 일치하는지 검사한다.
- 부분 그래프의 JSON을 실제로 내려받은 뒤 기존 회전 단계와 출력 사이에 삽입한다. 실행 전 결과 개수가 바뀌지 않는지 확인하고, 재실행 후 두 출력 파일의 가로와 세로를 검사한다.
- 보드 검색으로 댓글을 찾고 해제한 뒤 내보낸 데이터와 다시 연 데이터를 대조한다. 항목 색에 따라 글자 대비가 전환되는 경계값도 검사한다.
- CI에서 창작 작업실과 실제 원고 검사를 순서대로 실행한다. 개발 서버가 같은 의존성 캐시를 병렬로 갱신하면 이전 화면의 모듈이 무효화될 수 있다.

### 2026-12-11 로컬 확인 결과

- Chromium 158.0.8127.0에서 1440×900과 375×812 각각 밝게·어둡게·고대비의 12개 상태를 확인했다. 6개 조합에서 모두 화면 검사와 동작 검사를 통과했다. 각 조합에서 PNG 픽셀, 실행 취소와 다시 실행의 해시, 보드 검색·복원, 첫 회전과 재사용한 두 번째 회전의 실제 출력 크기를 대조했다. 이 결과는 게스트 상태의 창작 작업실 검증에 한정된다.
- 위 브라우저 실행본 이후 편집 이력 24단계에서의 표시 시작과 원본을 고르기 전 부분 그래프 픽셀 하한 검사를 보완했다. 보완한 코드에서 창작 작업실·생성·저장 23파일 463개를 통과했다. 마스크·영상 27파일 385개, 스토리·저장 10파일 152개, 선화·Worker 5파일 113개와 별도로 발표 자료·정적 청크 경계 2파일 63개를 확인했다.
- 실제 원고 검사와 외부 모델 생성, 실시간 공동 편집 및 운영 배포는 이 화면 검사와 별개다.

### 2026-12-10 Mac의 후속 검증

- 후속 진단에서 이름만 입력한 새 프로젝트의 빈 페이지는 ‘아직 저장 전’이었다. SQLite·OPFS가 열린 상태에서 60초 동안 두 저장본 모두 없었다. 이 단계의 실패는 기존 원고 소실을 의미하지 않는다. 최신 검사는 실제 레이어 메뉴로 PNG를 한 장 추가한 뒤 최초 저장을 요구한다. 선화를 덧붙이거나 점을 편집하고 undo/redo·재열기를 할 때 원래 이미지 레이어까지 대조한다. 이 변경 뒤의 전체 동선은 검증이 남아 있다.
- 선택 상자의 비표준 속성을 제거한 뒤 Story 2파일·29개를 다시 통과했다. 별도 Linux 작업본에서는 보드 검색과 기존 조작을 포함한 `CreativeBoard.test.tsx` 14개와 두 보드 파일의 ESLint가 통과했다.
- 데스크톱 실제 원고 진단에서 새 원고를 만들고, 192×144 PNG를 96×72로 바꿔 원고 선택 화면을 거쳐 같은 페이지에 추가했다. 실제 Worker 전송·완료, 원본 해시와 추가 원고 내보내기를 통과했다. 첫 점 편집 시도는 ‘도형 스타일’이 접힌 상태에서 하위 버튼을 찾으려 해 실패했다. 후속 명세는 선택한 선화의 설정 섹션을 먼저 열고 최초 자동 저장과 계정 준비를 확인한다.
- `63f40310`의 마스크 관련 19개 검사와 `ca9b8660`의 선화 관련 3파일·28개 검사가 통과했다. 한 작업이 끝나면 종료하는 전용 Worker에서만 비동기 Wasm 예열을 생략했다. 동기 선화 계산과 메인 스레드의 가속 설정은 유지된다.
- `ca9b8660`에서 Mac Chrome 158의 데스크톱·모바일 × 밝게·어둡게·고대비 조합으로 9개 상태씩 54개를 실행했다. 실제 출력 마스크의 실행 취소 후 픽셀 차이는 6개 조합 모두 0이었다. 96×72 실제 Worker 변환, 별도 호스트의 선화 표시와 Story의 SQLite 저장·새로고침 복원을 확인했다. 이 실행은 실제 원고 점 편집 검사가 아니다.
- 이때 기능 단계는 모두 끝났지만 Story 12개 화면의 선택 상자 대비를 axe가 판정하지 못했고 모바일 고대비에서 배경 이미지 요청 1건이 취소돼 전체 판정은 실패였다. 선택 상자는 브라우저 기본 화살표를 사용하고, 장면 배경을 끄면 가상 요소를 만들지 않도록 변경했다. 요청 시작과 실패 시점의 문서 번호를 따로 기록한다.

### 병합 버전과 재현 과정

- 병합 main의 [Creative CI 48486721451](https://github.com/blue45f/toonstudio/actions/runs/48486721451)는 생성·편집·저장·보드·Graph **21파일·416개**, 마스크·원본·영상 **20파일·293개**, Story·저장·권한 **10파일·144개**, 선화 전달·Worker **5파일·108개**를 각각 통과했다. 서로 중복될 수 있어 합산하지 않는다. Chromium 159.0.8154.6의 6프로필은 생성·모델 선택·편집·보드 24화면과 실제 Graph PNG 다운로드를 완료했지만 `recipes` 캡처의 이미지 준비 대기에서 모두 실패했다. 이 실행은 마스크·실제 원고 E2E 통과의 증거가 아니다.
- 같은 main의 Mac Chrome 158.0.8127.108에서도 동일한 캡처 실패를 재현했다. 닫힌 `details` 안의 lazy 이미지를 실제 표시 콘텐츠와 구분하고, 열린 이미지는 실제 스크롤로 로드하며, Graph의 중간 결과 패널을 열어 이미지 디코딩을 확인하도록 캡처를 수정했다. 후속 source `8ed353f2d1cee9f042d9eae52d8ce8840d384828`의 desktop-light 진단에서는 앞의 다섯 상태가 통과했다. 이 단일 프로필 결과를 6프로필 전체 통과로 확대하지 않는다.
- 실제 PNG callback을 관찰하는 검증을 추가한 `65af91df6362b2bd71f2b7f2400844922bafaa9a`에서는 6프로필 모두 마스크 실행 취소 후 경계 4픽셀, RGB 12바이트 차이를 검출했다. 표시 RGB 반올림과 실제 마스크 차이는 별개다. 제품 선택 레이어의 최초 context를 `willReadFrequently: true`로 생성하도록 수정했으며, 출력 마스크 전체 RGBA·크기·불투명도·흑백·원본 복원의 정확 비교를 유지해 재검증한다. 브라우저 내부 렌더러 전환은 직접 계측하지 않았으므로 확정 원인으로 기록하지 않는다.
- 병합 main `2165270a1ff59466c03a198483e0fb36426be1e2`의 격리된 Mac checkout에서 `pnpm harness:verify --base=5f45d082f7fef8175a846aa210520dacf68ecfbb`가 종료 코드 0으로 완료됐다. 잠금파일 기준 정상 설치 뒤 lint·Secretlint·문서·경계·크기·정적 진입 그래프, 변경 범위에서 연결되는 의미 타입 **14,769/14,769개·진단 0개**, 선택 회귀 **10파일·89개**를 통과했다. 전체 저장소의 일반 CI·실제 브라우저·운영 배포 결과로 확대하지 않는다.
- 원고 Playwright spec은 desktop 1440×900과 mobile 375×812에서 새 원고 생성(입력 800×600, 논리 좌표 720×540), 실제 PNG 크기 변경, 선화 전달·native Worker run/success, 실제 포인터 점 편집, 두 단계 undo/redo, 기본 SQLite와 OPFS 각각의 저장본, 실제 reload 뒤 복원을 검사한다. 초기 desktop 진단에서 입력 픽셀과 편집 좌표를 혼동한 높이 단언을 바로잡고 두 값을 각각 검사하도록 했다.
- 로그인 상태의 원고 전달을 검사하기 위해 합성 인증·상태 조회와 전역·현재 작품의 빈 작업 역할 설정 GET만 고정한다. 계정 병합·협업 티켓 POST와 작품 목록 GET에는 명시적 503만 응답하고 해당 요청과 실제 응답을 연결해 별도 보고한다. 목록 PUT을 포함한 다른 API는 차단한다. 서버에 성공 티켓·원고·저장소·생성 결과를 주입하지 않는다. 계정 병합이 라우팅 전에 취소된 경우 같은 문서에서 그 뒤 시작한 별도 요청의 확인된 503과 일대일로 연결되는 경우만 구분한다. 개발 진입 중 한국어 메뉴·캔버스 번역 GET 취소는 같은 문서의 새 요청이 실제 200으로 끝나고 응답 JSON 해시가 checkout과 같을 때만 회복으로 분리한다. 원고를 다시 여는 중 취소된 기능 조회 GET은 동일 문서의 후속 요청에서 fixture ID, 상태 200, 완료 이벤트와 본문 해시를 각각 대조한다. 그 외 미분류 콘솔·네트워크 실패, 외부 통신 또는 예기치 않은 API 호출은 실패다.
- 새 원고 검증은 Creative CI에 별도 단계로 연결하고 결과 JSON·원고 내보내기·PNG·스크린샷·실패 trace를 기존 화면 증거와 함께 보존한다. 실행 checkout의 HEAD/tree, spec SHA-256, 실제 browser version을 기록한다. 일반 CI와 Mac 보조 실행의 브라우저 버전·source를 구분한다.

- 최종 Graph 결과 보존·반복 실행 예산·템플릿 회귀를 포함한 창작 작업실 **14파일·316개 검사**를 통과했다. 실제 Workspace 계정/프로젝트 remount의 3개 회귀는 Testing Library 타입 옵션 수정 뒤 재실행해 모두 통과했다. Graph 11개 진입점과 의존 프로그램의 의미 타입 검사도 **2,422/2,422개·진단 0개**를 확인했다. 이 수치는 뒤의 별도 검사와 중복될 수 있어 합산하지 않는다.
- 최신 통합 하네스는 lint·Secretlint·문서·앱 경계·소스 크기 검사를 통과한 뒤 정적 진입 그래프에서 중단됐다. 후속으로 팔레트 저장과 프로젝트 제출 기록 모듈을 실제 저장 동작 시점에 불러오게 바꾸어 기준선 변경 없이 실제 게이트를 통과했다. 정적 합계는 18,370,587바이트, 앱 셸은 1,099,533바이트다. 전체 빌드 번들 측정과는 구분한다.
- 지연 모듈을 기다리는 동안 계정·경로 변경과 프레임 unmount를 차단하고 StrictMode 재실행 뒤 정상 저장을 유지하는 회귀를 포함해 **4파일·28개 검사**가 통과했다. CI 구성 계약도 **41개**를 재통과했다. 이 3개 진입점의 클라우드 타입 검사 시도는 메모리 압박에서 SIGKILL로 중단됐으므로 통과로 계산하지 않는다. 전체 하네스와 실제 브라우저 검증을 계속한다.

- Story·선화의 7개 진입점 및 해당 의존 프로그램 의미 타입 검사 **2,619/2,619개·진단 0개**를 통과했다. 새 선화 계약의 거대 ViewSession type import를 동일한 18필드의 기존 타입으로 좁혔으며 실행 JavaScript는 동일하다. 이는 편집기 부모를 포함한 전체 하네스 검사와 구분한다.

- 후속 선화 로컬 원고 전달·Graph 어댑터/UI 집중 검사 **8파일·147개**가 통과했다. 이후 독립 리뷰에서 확인한 실제 Workspace remount 시 결과 유실, 실행 간 픽셀 예산 누락, 한국어 템플릿 UTF-8 파일 왕복을 수정했다. 최종 창작 작업실 전체 **14파일·316개**를 한 명령에서 통과했다(36.70초). 실제 Workspace의 계정·프로젝트 remount 및 늦은 원본 보존 3개 회귀를 포함하며 공급자 유료 실호출 증거는 아니다.
- Story의 실제 UI 저장과 SQLite 영수증 확인, 실제 페이지 reload 뒤 다른 초기값을 이기는 본문·수정 컷·원래 컷·raw hash 복원 검사를 추가했다. 기본 DB를 대체하지 않는 고립 컴포넌트 검증이며 6프로필의 저장/복원 12화면은 새 CI에서 실행할 예정이다.

- 최신 main `0fe3b4e153fcc1b85b998ffb9c5bf82048e98c7b` 통합 뒤 제작 도구·모션·선화 관련 **25파일·358개**, CI 구성 계약 **41개**를 통과했다. 이 결과 뒤에 추가한 로컬 문서 전달·Graph AI 노드·스토리 영수증 통합은 별도 최종 검사 대상으로 유지한다.
- 같은 main의 [Creative CI](https://github.com/blue45f/toonstudio/actions/runs/48471748260)는 359개·276개 회귀를 통과한 뒤 실제 브라우저에서 새 작업 전 이전 기록 확인 요구로 실패했다. 저장 fixture가 실제 `importLegacy`로 빈 범위의 확인 영수증을 만들고 reload 뒤에도 확인하도록 수정했다. 제품의 선행 확인 조건을 제거하지 않았다.
- 통합된 Story 저장·수명·UI·close queue, 3D 설정, Easy Comic 복구·재시도, 전체 저장 권한 경계 **10파일·144개**를 한 명령에서 통과했다(48.15초). 앞선 메모리 압박 시점의 강제 종료(137)는 통과 수치에 포함하지 않았다. 저장 assertion 실패와 구분한다.
- Graph 실행 엔진의 최종 집중 검사 **1파일·31개**가 통과했다. 실제 공급자 생성, UI 및 인증 갱신 검사는 별도다. 완료 결과에는 토큰을 저장하지 않으며 A→B에서 숨기고 A 재인증 시 해당 계정 결과를 다시 제공한다. 게스트 결과는 익명 세대 종료 시 해제한다.

- 병합 source `a661be50dd3b84142e88596dd37012a442794481`의 [Creative attempt 2](https://github.com/blue45f/toonstudio/actions/runs/48465784586/attempts/2)는 두 회귀 단계 359개·262개를 통과했다. 실제 Chromium 159.0.8154.6에서 6프로필의 기능·SQLite/OPFS 새로고침·마스크·모델 선택을 완료했으며 36개 화면의 넘침·깨진 이미지·44px 미만 대상과 콘솔·페이지·HTTP·요청 실패가 0이다. 전체 결과는 **실패**다. mask-edit 6화면의 카테고리 래퍼가 `aria-prohibited-attr` 미판정으로 남았다. 실제 화면과 [artifact 16365312043](https://github.com/blue45f/toonstudio/actions/runs/48465784586/artifacts/16365312043)을 확인했고, 제품 래퍼에 `role="group"`을 추가했다. 수정 후 별도 새 실행을 확인하기 전에는 통과로 바꾸지 않는다.
- 스토리 저장·수명·기존 UI, 3D 북마크, Easy Comic 제품 저장 경로, 전체 browser-KV 경계를 한 명령으로 검사해 **7파일·88개 통과**했다. 전체 저장 경계는 26개 모두 통과했다. 기존 263개 허용 항목은 그대로 분리해 보존했고, SQLite 모양의 포트·세션 복구·제한된 설정 북마크 3개만 파일·키·종류·횟수·제품 wiring과 mutation 검사로 고정했다. 스토리의 실제 원고 저장 위반은 SQLite로 제거했다.
- 선화 전달의 최초 집중 검사는 **7파일·75개 통과**했다. 이 결과는 lease·계정/문서/페이지 변경·명시적 확인·단일 commit·실패 보존과 직접 실행 트레이싱 경계의 단위 검사다. 실제 Chromium Worker·원고 화면·저장 재열기를 검증한 것으로 확대하지 않는다.
- 윤곽 조립 전 예산·완료 안내의 대상 일치 보강 뒤, 기존 트레이싱·Worker 계약을 포함한 **10파일·108개**를 한 명령으로 통과했다. 파일 배치를 기능 디렉터리로 이동한 이후와 최신 main 통합 이후 검사는 별도 결과로 확인한다.
- 선화 브라우저 helper는 작은 실제 PNG를 기본 Worker 트레이싱에 전달하고 기존 점 편집 함수·SVG exporter의 path 변경을 확인하도록 연결했다. 현재 `maskToPathIR`의 기본 구현은 네이티브 선택 런타임이며 외부 OpenCV/WASM 로드 증거로 표시하지 않는다. 수신 Host는 명시적인 고립 화면에서 1440×900·375×812·375×320의 위치·스크롤·Tab·44px 버튼을 검사한다. 원고 추가는 trial click만 사용하므로 실제 원고 commit·저장 재열기 증거가 아니다. 새 CI 실행 전에는 작성된 검사로만 기록한다.
- 브라우저 저장 helper에는 Story 기본 SQLite 저장 revision 1→2, 실제 page.reload 뒤 원문 SHA/revision, 다른 계정·문서 격리, 정확한 이전 raw CAS 거부를 추가했다. 작성된 검증이며 새 실행 결과를 별도로 확인한다.
- #3454의 [기존 전용 CI](https://github.com/blue45f/toonstudio/actions/runs/48424033501)는 source `01ac1cfab015fb1572aa4f3ec7fa672d1e5fb22c`, checkout `4369183bf2f834093a8eaf7623bf58a14af2408e`에서 17파일·310개 검사와 6프로필·24화면을 통과했다. 두 커밋의 tree는 `47441fffe2c989a1637ebca55845e7d963a09a0b`으로 같다. artifact `16344601247`의 보고서와 화면을 직접 확인했다. 모델 비교·마스크·저장 후속 변경의 검증 결과로 이 실행을 재사용하지 않는다.
- 후속 집중 검사는 모델 비교·메타데이터 3파일·123개, 제작 도구 전체·영상 편집·모션 저장 17파일·262개가 각각 한 명령에서 통과했다. 진행 관찰자 실패 뒤 완료 후보 보존, 참조 Blob 공유, 응답 모델명 보드 왕복, 실제 CAS sweep 경합·MIME 중복·원자 커밋 직후 취소를 포함한다. 저장 경계 검사에서는 창작 도구의 기존 위반 4건이 없어졌지만 다른 기능의 6건이 남아 전체 검사는 실패했다. 일반 CI·새 브라우저 결과는 따로 확인한다.
- 후속 `pnpm harness:verify --base=origin/main`은 lint·Secretlint·구조·문서·도메인 경계·파일 크기·정적 진입 그래프를 통과했고, 변경 범위 타입 2,980/2,980개·진단 0개, 하네스 선택 회귀 5파일·71개로 종료 코드 0을 확인했다. 경량 하네스가 선택하지 않은 검사와 일반 CI의 전체 core/verify 결과까지 성공으로 확대하지 않는다.
- 후속 브라우저 스크립트에는 명시적 모델 비교의 선택·크기 호환성, 실제 마스크 픽셀·지우개·undo/redo, 제작 작업과 모션 흐름의 기본 SQLite/OPFS 저장 및 실제 페이지 reload 뒤 원본·지문·revision 검증을 연결했다. 저장 fixture는 `explicit-browser-storage-fixture`로 표시하며 공급자 생성은 호출하지 않는다. 검사 작성·lint 통과만으로 Chromium 실행 통과를 주장하지 않는다.
- 전용 테스트는 `scripts/ci-required-vitest-targets.txt`에 포함했다. 창작 작업실 디렉터리와 기존 생성 페이지 테스트를 필수 core 회귀 검사에서 함께 실행한다.
- `.github/workflows/creative-workspace.yml`은 같은 테스트와 실제 생성 경로 브라우저 검사를 별도로 실행하고 결과 JSON·스크린샷을 artifact로 올린다. 검사 실패를 성공으로 처리하지 않는다.
- `scripts/creative-workspace-browser.mjs`는 기존 Vite 앱과 명시적인 guest 오프라인 fixture를 사용한다. 실제 Canvas 픽셀, OPFS 저장·재로드, 보드·레시피를 검사하고 외부 AI 실행 요청은 차단한다. backend 미가용 오류도 숨기지 않는다.
- 로컬에서 Vite 서버는 기동했으나 Chromium wrapper의 대상 실행 파일이 없었다. Playwright 1.65.2가 요구한 headless shell의 공식 다운로드도 HTTP 403으로 차단됐다. 실제 화면·상호작용·스크린샷 검증은 이 실행에서 완료되지 않았다.
- 30d4eedd 기준 통합본의 관련 Vitest 14개 파일, 247개 검사가 모두 통과했다. 기존 이미지 제작 화면 16개, 창작 작업실 209개, 생성 페이지·내보내기·미디어 조회 수명 22개를 포함한다.
- 31f0ddef 통합 후 관련 테스트는 18개 파일·299개다. 합동 실행에서 17개 파일 284개가 통과했지만 페이지 검사가 중단되어 프로세스는 실패했다. 해당 페이지를 별도 실행해 15개 모두 통과했다. 299개 전체가 한 명령에서 통과했다고 기록하지 않는다.
- PR 원본 08c706956b5cbea1a75cb926467b10c5d6ecbc3b의 [전용 CI](https://github.com/blue45f/toonstudio/actions/runs/48401680013)에서도 247개 회귀 검사가 통과했다. Chromium 159.0.8154.6의 두 viewport에서 이미지 편집·PNG 출력·저장 및 생성/편집 화면의 넘침·터치·axe 검사는 통과했다. 보드 내용 label에 textarea 본문이 포함되는 문제와 배경음악 목록 요청 중단으로 전체 브라우저 검사는 실패했다. 후속 수정·재검증 결과는 해당 PR의 정확한 SHA로 기록한다.
- #3445 후속 하네스는 구조·문서·경계·린트·시크릿과 변경 범위 타입 367개·회귀 72개를 통과했다. 이어 창작 작업실 전체·생성 페이지·미디어 수명·공유 자산 버튼을 지정한 타입 검사도 3,050/3,050개·진단 0개·종료 코드 0으로 완료했다. 지정한 파일과 그 의존 프로그램의 결과이며 저장소 전체 타입 검사로 확대하지 않는다.
- [#3445의 원격 재실행](https://github.com/blue45f/toonstudio/actions/runs/48405955427/attempts/2)은 15개 파일·299개 회귀 테스트를 통과했다. desktop/mobile × light/dark/contrast 6개 프로필 모두 픽셀 편집·PNG 출력·OPFS 보드 저장/재로드 동일성·메모/댓글·일괄 변환을 완료했고 콘솔·HTTP·요청 오류가 0개다. 총 24개 화면의 넘침·작은 클릭 영역·깨진 이미지는 0개였다.
- 해당 실행의 전체 접근성 판정은 실패했다. 모바일 보드의 스크롤 초점 부족 3건과 레시피 위/아래 문자 버튼의 대비 판정 불가 6개 그룹을 확인했다. 화면을 직접 확인하면서 reduced-motion의 전역 transform 해제가 보드의 정적인 축소까지 없애는 문제도 찾았다. 후속 변경은 키보드 초점·아이콘·독립 scale을 적용하고 실제 Fit 폭과 확대 후 키보드 스크롤까지 검사한다. 이 수정의 최종 결과는 후속 PR과 정확한 CI SHA로 기록한다.
- [#3449의 전용 CI](https://github.com/blue45f/toonstudio/actions/runs/48411195499)는 15개 파일·299개 회귀 검사와 Chromium 159.0.8154.6의 여섯 프로필을 모두 통과했다. source `7b17f399510d64976bc75b083ebebc446fb645a4`, 실제 PR 통합 checkout `e44fae99ecc490b583ec3bafee2c19bdf5a2a01a`의 tree는 `3fe6e454c7a4246b2f697fa46110205288b9ec13`으로 같고 작업 트리는 깨끗했다. 총 24화면의 가로 넘침·깨진 이미지·44px 미만 조작 영역·axe 위반·판정 불가가 모두 0이며 콘솔·페이지·HTTP·요청 실패도 0이다. Fit 폭은 데스크톱 1080px, 모바일 약 317px로 viewport와 일치하고 확대 후 Tab·방향키 이동과 Fit 복귀를 확인했다. 실제 픽셀·PNG·보드 저장/재로드 동일성·로컬 댓글·일괄 변환도 통과했다. [24장 스크린샷과 보고서](https://github.com/blue45f/toonstudio/actions/runs/48411195499/artifacts/16336869449)를 직접 검토했으며, 공통 오프라인 알림이 일부 하단 링크를 덮는 상태는 화면 겹침 0으로 확대 보고하지 않는다.
- 같은 source의 [Architecture 검사](https://github.com/blue45f/toonstudio/actions/runs/48411195474)는 통과했으나 [일반 CI](https://github.com/blue45f/toonstudio/actions/runs/48411195311)의 Secretlint는 기존 영상 제작 테스트의 인증 URL 더미 fixture를 검출했다. 앞선 main `35e6db4c05649f700d1160bf147c03bd5b96d6db`의 [foundation 검사](https://github.com/blue45f/toonstudio/actions/runs/48406153612/job/148669154617)도 라우트 목록·번역 사전 등록·브라우저 저장 경계·말풍선 도구·마켓 소셜 경계에서 6개 실패를 보고했다. 공유 버튼의 번역은 실제로 존재하며 지연 사전 모듈을 coverage 검사에서 평가하지 않은 기존 누락임을 확인했다. 전용 브라우저 성공을 일반 core/verify나 운영 반영 성공으로 확대하지 않는다. 후속 사전 모듈 분리와 테스트 더미 URL 구성 변경은 정확한 새 source의 결과로 구분한다.
- 후속 정상 런타임 준비로 Chromium 158.0.8127.0 실행 파일을 확보했다. 지정된 CI Chromium 159와 버전 차이가 있어 별도 보조 실행으로 기록한다. 실제 앱 route 진입 뒤 실행기가 메모리 부족으로 종료(137)되어 이 실행도 화면 검증 통과로 계산하지 않는다.
- 전체 번들 검사는 빌드된 `dist/.vite/manifest.json`이 필요하다. 진입 그래프 정적 검사를 전체 빌드·번들 검사 통과와 혼동하지 않는다.

저장소 루트에서 잠금파일 기준 의존성과 Playwright Chromium을 준비한 뒤 실행한다. 공급자 키 없이 로컬 편집·저장 경로를 검사하며 운영 데이터는 사용하지 않는다.

```bash
pnpm exec vitest run apps/web/src/domains/creator/generative/creative-workspace apps/web/src/domains/creator/generative/StudioGenerativePage.test.tsx apps/web/src/domains/creator/generative/StudioGenerativePage.export.test.tsx apps/web/src/domains/creator/generative/use-media-inference.test.tsx apps/web/src/domains/creator/generative/StudioCreativeImageWorkspace.test.tsx --maxWorkers=1
pnpm harness:verify
pnpm exec playwright install chromium --only-shell
node scripts/creative-workspace-browser.mjs
CI=1 PLAYWRIGHT_CHANNEL= pnpm exec playwright test e2e/studio-creative-lineart-durable.spec.ts --project=chromium --workers=1 --retries=0 --trace=retain-on-failure
```

보고서의 `functionalPass`는 로컬 상호작용 범위이고, `strictErrorsZero`와 실제 테마·한국어 줄바꿈·화면·접근성 항목까지 통과해야 스크립트가 전체 PASS를 반환한다. 자동 접근성 검사에서 판정하지 못한 항목도 기록하며 전체 통과로 처리하지 않는다. 이 결과만으로 공급자 실호출·운영 배포를 주장하지 않는다.

## 7. 공식 조사 근거

- [전체 Firefly 도움말](https://helpx.adobe.com/firefly/web.html)
- [워크스페이스 구성](https://helpx.adobe.com/firefly/web/get-started/access-the-app/firefly-workspace-overview.html)
- [통합 생성·편집](https://helpx.adobe.com/firefly/web/unified-generation-and-editing-experience/generate-and-edit-content.html)
- [이미지 생성](https://helpx.adobe.com/firefly/web/work-with-images/generate-images/generate-images-from-text-descriptions.html)
- [텍스트 이미지 편집](https://helpx.adobe.com/firefly/web/work-with-images/edit-images/edit-an-image-using-text.html)
- [Markup](https://helpx.adobe.com/firefly/web/work-with-images/edit-images/use-ai-markup.html)
- [Restyle](https://helpx.adobe.com/firefly/web/work-with-images/edit-images/restyle-images.html)
- [벡터 생성](https://helpx.adobe.com/firefly/web/generate-vectors/text-to-vector/generate-vectors-using-text-prompts.html)
- [영상 생성](https://helpx.adobe.com/firefly/web/work-with-audio-and-video/work-with-video/generate-videos-using-text-prompts.html)
- [음성 생성](https://helpx.adobe.com/firefly/web/work-with-audio-and-video/work-with-audio/generate-speech-from-text.html)
- [음악 생성](https://helpx.adobe.com/firefly/web/work-with-audio-and-video/work-with-audio/generate-music.html)
- [Boards](https://helpx.adobe.com/firefly/web/create-mood-boards/firefly-boards/about-firefly-boards.html)
- [Timeline](https://helpx.adobe.com/firefly/web/firefly-video-editor/about-firefly-video-editor/about-firefly-video-editor.html)
- [Graph](https://helpx.adobe.com/firefly/web/firefly-graph/firefly-graph-overview.html)
- [AI Assistant](https://helpx.adobe.com/firefly/web/firefly-ai-assistant/firefly-ai-assistant-overview.html)
- [Creative Production](https://helpx.adobe.com/firefly/web/work-with-enterprise-features/creative-production/creative-production-overview.html)
- [공식 이미지 API·인증](https://developer.adobe.com/firefly-services/docs/firefly-api/getting-started/)
- [비동기 생성 API](https://developer.adobe.com/firefly-services/docs/firefly-api/guides/how-tos/using-async-apis)
- [공식 기술 제한](https://developer.adobe.com/firefly-services/docs/firefly-api/getting-started/usage-notes/)
- [음성·영상 API](https://developer.adobe.com/audio-video-firefly-services/)

Image5 문서에는 feature guide와 migration guide 사이 입력 스키마 차이가 관찰됐다. 확정 스키마와 실호출 증거 없이 새 Adobe adapter를 넣지 않았다. Boards의 2D→3D 문서는 3D 보기·스냅샷을 설명하며 다운로드 가능한 GLB까지 검증된 것으로 확대 해석하지 않았다.

