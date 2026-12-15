# 작화 도구 기능 대응과 구현 범위

- 상태: `migration`
- 기준일: `2026-12-11`
- 대상: `/studio/generate`의 작화 도구, 원고 편집기 연결, EasyComic 왕복, 사용자 LoRA 연결
- 1절과 12~15절은 복구 이력과 당시 실행 기록이다. 최신 저장 방식과 통합 기준은 7절과 16절을 참고한다.

이 문서는 공개 기능 설명과 현재 통합 소스를 대조한 구현 기록이다. 15개 도구의 실행 경로가 연결되어 있다는 사실과, 비교 대상의 모델·품질·전체 작업 흐름을 동일하게 구현했다는 주장은 구분한다. 운영 배포 여부를 판정하는 문서는 아니다.

## 1. 복구 출처와 판단 기준

- 확보되어 있던 원문 세 파일인 `illustration-caption.ts`, `illustration-caption.test.ts`, `illustration-raster.ts`를 유지하여 연결했다. 정확한 경로는 S8에 적었다.
- 초기 재구성에서는 그 외 카탈로그·생성 어댑터·UI·로컬 처리·원고 연결을 현재 소스 계약에 맞춰 구현했다. 이후 Git 이력에서 원본 `fc2747ede974da875c750a0b2f31415c1bbc92b6`과 후속 안정화 브랜치 `11e55a099c`를 직접 찾았다. 해당 Git 이력을 조상으로 보존하고 main `4f91d6fc1796019939a8012f42f3b9092db56b13` 및 이번 확장을 합친 복구 체크포인트가 `4de1da6f76e1ce82c5f8d6a3ba52ede576a1e0bf`다. 이어 main `edd944f67059f3dc80bd0cb37c97e5bcff327734`의 실제 LoRA 작업 관리자와 통합했다.
- 원본의 캡션·도구 흐름 회귀와 첫 진입 대기·SDK 사전 번들 설정을 현재 계약에 맞춰 복구했다. 최종 통합본은 원본 바이트 그대로가 아니라 복구 이력 위에 최신 API·기능·검증을 반영한 코드다.
- 기존 ToonStudio의 관리형 생성·비전, Canvas, PSD, ONNX, 학습 패널과 저장 경로는 재사용했다. 재사용한 기존 기능 전체를 이번에 새로 구현했다고 계산하지 않는다.
- 공개 웹페이지·공식 안내만 기능 조사에 사용했다. 비교 서비스의 비공개 API·가중치·독점 구현을 확보하거나 동일 알고리즘을 확인한 것은 아니다.
- 아래의 “연결”은 실제 제품 소스에 호출 경로가 있다는 뜻이다. 외부 제공자 실호출, 학습 품질, 운영 설정 및 배포 성공은 별도 검증 사항이다.

## 2. 실행 방식

| 기호 | 현재 경로 | 범위와 조건 |
| --- | --- | --- |
| G | 기존 `generateStudioServerFreeImage` 관리형 생성 | 참조가 없으면 기본 `@cf/black-forest-labs/flux-1-schnell`, 참조가 있으면 기본 `@cf/black-forest-labs/flux-2-klein-4b`. 실제 이용 가능 여부는 서버 상태·설정·예산에 따른다. |
| T | 사용자가 선택한 실제 fal LoRA | `fal-ai/flux-lora` 또는 `fal-ai/flux-lora/image-to-image`. 현재 계정에 등록된 FLUX.1 dev 계열 학습 결과와 사용자 fal 키가 필요하다. |
| L | 브라우저 로컬 처리 | 픽셀 알고리즘 또는 지연 로드한 기기 내 ONNX 모델. 로컬이라는 이유로 모두 신경망 추론인 것은 아니다. |

11개 도구는 G를 기본 생성 경로로 쓰고, 4개는 L로 실행한다. T는 생성 도구에서 선택할 수 있지만 입력이 텍스트 또는 이미지 한 장일 때만 허용한다. 반환된 실제 모델명과 이미지 크기를 결과에 유지하며, 생성 요청 실패를 성공한 기본 이미지나 다른 모델 결과로 위장하지 않는다.

## 3. 공개 15개 도구 대응표

표의 이름은 ToonStudio 표시 이름이다. 공식 링크는 비교한 공개 도구를 가리키며 S 번호는 11절의 실제 구현 근거다.

| ID / 표시 이름 | 공개 근거 | 입력·주요 옵션 | 현재 결과와 정밀도 차이 | 소스 |
| --- | --- | --- | --- | --- |
| `assistant` / 작화 도우미 | [AI 어시스턴트](https://www.copainter.ai/ko/aiAssistant) | 설명 필수, 원본 선택, 추가 참고, 스타일·충실도·색 유지·seed | G 이미지 생성. 원본 포함 최대 4장으로 공개 v2의 14장과 다르다. T는 최대 1장이다. | S1·S2·S7 |
| `rough-color` / 러프 채색 | [러프 채색](https://www.copainter.ai/ko/rough2color) | 러프 필수, 스타일·충실도·세부·색 유지 | G로 구도와 색을 지시한다. 선·구도·색의 정확한 보존은 모델 출력에 달려 있다. | S1·S2 |
| `image-edit` / 이미지 편집 | [이미지 편집](https://www.copainter.ai/ko/img2img) | 원본·편집 설명 필수, 스타일·충실도 | G 이미지 편집. 선택 영역 캡처를 입력으로 쓸 수 있으나 전용 마스크 인페인팅 API는 아니다. | S1·S2·S5 |
| `text-image` / 텍스트로 그리기 | [텍스트 이미지](https://www.copainter.ai/ko/txt2img) | 설명 필수, 이미지 입력 없음, 스타일·세부·seed | G 텍스트 생성 또는 T 생성. 제공자별 실제 크기를 검증하고 기록한다. | S1·S2·S7 |
| `lineart` / 선화 만들기 | [선화](https://www.copainter.ai/ko/lineart) | 원본 필수, 충실도·세부·선 굵기·강약·투명 출력 | G 선화와 선택적 흰 배경→알파 추출. 굵기와 강약은 물리적인 펜 제어가 아닌 생성 지시다. | S1·S2·S3 |
| `inking` / 펜선 정리 | [펜입히기](https://www.copainter.ai/ko/inking) | 원본 필수, 충실도·선 조절·투명 출력 | G 선 정리 후 선택적 알파 추출. 원래 벡터 스트로크나 필압을 복원하지 않는다. | S1·S2·S3 |
| `flat-color` / 밑색 칠하기 | [밑색](https://www.copainter.ai/ko/underColoring) | 선화 + 색 참고 필수, 설명·충실도·색 유지·seed | G 생성 후 실제 색상군별 편집 레이어로 분해한다. 최대 8장이며 입력 크기에 따라 감소한다. 인물 파츠를 의미적으로 나누는 기능은 아니다. | S1·S2·S4 |
| `coloring` / 채색 완성 | [채색](https://www.copainter.ai/ko/coloring) | 선화 + 채색 참고 이미지 필수, 스타일·충실도·세부 | G 채색 이미지 한 장을 만든다. 공개 기능이 설명하는 채색 과정별 PSD 구조와 같은 출력은 아니다. | S1·S2 |
| `shading` / 명암 넣기 | [그림자](https://www.copainter.ai/ko/shadowing) | 원본, 방위·고도·강도, 부드러운/셀 명암 | L 실루엣 형태 필드로 밝음·그림자·원본 3개 레이어를 만든다. 단일 광원 근사이며 신경망 깊이·실제 3D 재조명·복수 광원이 아니다. | S4 |
| `camera-angle` / 시점 바꾸기 | [카메라 각도](https://www.copainter.ai/ko/cameraAngleControl) | 원본, 수평·수직 각도·확대·충실도 | G에 시점 지시를 보낸다. 3D 카메라의 정확한 회전·투영이나 가려진 면의 정답을 보장하지 않는다. | S1·S2 |
| `pose-transfer` / 포즈 옮기기 | [포즈 변경](https://www.copainter.ai/ko/poseTransfer) | 캐릭터 원본 + 포즈 참고 필수, 포즈 강도 | G 다중 참조 생성. 골격 추출·관절 제약을 직접 적용하는 전용 포즈 제어는 아니다. | S1·S2 |
| `photo-lineart` / 사진을 선화로 | [사진 선화](https://www.copainter.ai/ko/photo2illust) | 사진 필수, 세부·선 조절·투명 출력 | G 선화 생성과 선택적 알파 추출. 건물·원근·문자의 픽셀 단위 보존은 확인하지 않았다. | S1·S2·S3 |
| `remove-background` / 배경 지우기 | [배경 제거](https://www.copainter.ai/ko/removeBg) | 원본 필수 | L U-2-Netp 마스크로 원본 RGB를 유지하고 알파를 줄인다. 실제 피사체 분리 모델이며 경계 품질은 입력에 따라 다르다. | S4 |
| `separate-layers` / 레이어 나누기 | [레이어 분리](https://www.copainter.ai/ko/separateLayers) | 원본, 배경 별도 분리 여부 | L 색·명도·어두운 경계 기반 4층, 배경 별도 시 U-2-Netp + 전경/배경 8층. 원래 PSD나 가려진 배경은 복원하지 않는다. | S4 |
| `upscale` / 해상도 높이기 | [업스케일](https://www.copainter.ai/ko/upscaling) | 원본, 2배/4배 | L 2배는 nanopixel 보간, 4배는 Real-ESRGAN. 4배 모델 실패 시 보간으로 전환했다는 설명과 실제 모델명을 표시한다. | S4 |

## 4. 입력과 생성 계약

- 원본·두 번째 참고·추가 참고의 역할을 유지한다. `flat-color`, `coloring`, `pose-transfer`는 두 입력이 모두 필수이며 누락 시 텍스트 생성으로 대체하지 않는다.
- 추가 참고는 `assistant`만 받는다. 원본과 추가 참고를 합쳐 4장 이하이며, 원본 없이 참고 4장을 사용한 뒤 원본까지 더하는 경우도 차단한다.
- PNG/JPEG/WebP의 인코딩·이미지 헤더·실제 디코드 크기를 검사한다. 관리형 참고 원본은 한 장 16MiB, 합계 32MiB 이하로 제한한다.
- G 전송 참고는 기존 준비 함수를 사용하여 JPEG, 긴 변 최대 504px, 장당 768KiB 이하로 만든다. 원본 해상도의 미세한 선·알파 정보까지 모델에 전달하는 경로가 아니다.
- 사용자 설명과 자동 구성 지시를 합친 G 프롬프트는 2,000자 이하로 검증하며 초과분을 몰래 자르지 않는다. T는 검증된 지시 앞에 학습 모델의 trigger word를 덧붙인다.
- 빈 seed는 `null`, `0`은 유효한 정수로 유지한다. 입력·참고·옵션·요청 ID를 실행 시점에 고정하여 같은 요청 재확인에 사용한다.
- 스타일은 원본·웹툰·애니메이션·흑백 만화·수채화·유화·사실적 표현 7종이며, 개별 전용 모델 7개를 뜻하지 않는다.
- 충실도·세부·강약·포즈 강도는 0~1, 선 굵기는 -1~1, 수평각은 -180~180°, 수직각은 -90~90°, 확대는 0~2로 검증한다.
- G의 수치 옵션은 실제 프롬프트에 반영된다. 제공자 전용 수치 제어와 동등하다고 표시하지 않으며, T의 단일 이미지 경로만 충실도를 `strength = Math.max(0.01, 1 - fidelity)`에도 반영한다.
- 필수 입력·서버 상태·참고 생성 가능 여부·계정별 모델·fal 키를 확인하여 실행 버튼과 오류를 연결한다. 미설정 상태에서 성공한 결과를 만들지 않는다.

## 5. 미리보기·적용·취소·예산

- 생성·로컬 처리 결과는 먼저 미리보기에 남긴다. 사용자가 “원고에 레이어로 적용”을 누른 뒤에만 기존 원고에 새 폴더와 자식 레이어를 추가한다.
- 요청 시 계정·문서 ID·문서 객체·revision·영역을 고정한다. 계정이나 원고가 바뀐 늦은 응답은 적용하지 않으며, 계정 전환 시 이전 요청·결과 기록을 비운다.
- 적용은 기존 레이어를 덮어쓰지 않는 단일 원고 편집이다. 기존 실행 취소, 레이어 혼합·불투명도, PNG/PSD 저장 경로를 그대로 사용한다.
- 결과는 선택 영역에 종횡비를 유지하여 중앙 배치된다. 다운로드한 결과의 실제 픽셀 크기와 원고 영역에 맞추어 배치된 래스터 크기는 다를 수 있다.
- 작화 처리 취소와 조회 대기 중단은 준비·조회·디코드·후처리 및 늦은 UI 반영을 중단한다. 접수된 fal 작업의 “제공자 작업 취소”는 별도 명시적 PUT 요청으로 연결하며, 취소 요청 접수와 실제 취소 확인을 구분한다. 이미 완료된 작업의 취소나 과금 환불을 보장하지 않는다. 자세한 응답 계약은 15절에 적었다.
- 최근 결과는 현재 세션의 최대 4개이며 문자열 메모리 예산도 적용한다. 프로젝트 저장이나 클라우드 생성 이력으로 간주하지 않는다.

| 경계 | 코드상 한도 | 근거 |
| --- | --- | --- |
| 로컬 원본·업로드 디코드 | 4,194,304픽셀, 축당 8,192px, 인코딩 16MiB | S3·S4 |
| 확대 및 로컬 출력 | 출력 16,777,216픽셀 이내; 분리 레이어 합계에도 픽셀 예산 적용 | S4 |
| 밑색 색상군 분리 | 원본 + 출력 레이어 합계 16,777,216픽셀, 최대 8층 | S4 |
| 출력 PNG 및 적용 입력 | 레이어 인코딩 합계 72MiB; 헤더와 실제 디코드 크기 확인 | S4·S5 |
| 원고 전체 | Canvas 16,777,216픽셀, 래스터 합계 33,554,432픽셀, 노드 512개 및 PSD 사전 용량 검사 | S5 |
| 최근 결과 | 최대 4개, 중복 URL을 제외한 문자열 추정 합계 32MiB | S3 |
| EasyComic 이동·JSON | 작품 이미지 합계 48,000,000바이트; 휴대용 JSON 64,000,000문자 | S6 |

## 6. 로컬 처리와 편집 가능한 PSD의 정확한 의미

- 밑색 분리는 색상 히스토그램과 기존 색 거리 함수를 사용한다. 원본 RGB·알파 픽셀을 한 레이어에만 배정하므로 순수 픽셀 함수의 재합성 계약은 premultiplied RGBA 완전 보존이다.
- 1,024×1,024 입력은 최대 8층, 2,048×1,024는 최대 7층, 2,048×2,048는 최대 3층이다. 실제 색상군 수가 적으면 더 적은 층을 반환하며 결과 설명에 실제 개수를 적는다.
- 밑색 미리보기는 생성된 원본 이미지이며, 색상군 분해가 새 색을 그려 넣지 않는다. 인물의 머리·피부·옷을 인식하는 의미 분할로 표시하지 않는다.
- 밑색과 레이어 나누기(4층·8층) 결과는 `resampling: "nearest"`를 함께 전달한다. 원고 크기에 맞출 때 모든 레이어가 같은 원본 좌표를 최근접 샘플링한다. 각 층을 따로 부드럽게 보간하면 색상군·반투명 경계·전경/배경의 합성 알파가 달라지므로 이 두 도구는 픽셀 보존을 우선한다. 다른 도구는 기존 부드러운 보간을 유지하며, 개별 PNG 다운로드는 원래 처리 크기를 유지한다.
- 일반 레이어 분리는 선화·하이라이트·음영·밑색의 편집용 근사다. 순수 픽셀 재합성은 채널 오차 1 이하를 검사하는 계약이며 원래 제작 순서나 숨겨진 픽셀을 알아내지 않는다.
- 명암은 긴 변 256px의 실루엣 필드에서 계산한 단일 광원 초안이다. 원본 해상도로 출력하고 반투명 경계를 유지하지만 공개 서비스의 다중 광원·AI 깊이와 같은 기능은 아니다.
- 배경 제거와 전경/배경 분리의 U-2-Netp 실패는 현재 작화 경로에서 명시적 오류가 된다. 기존 독립 배경 제거 버튼의 MediaPipe 대체 처리를 이 패널까지 구현했다고 주장하지 않는다.
- 4배 확대의 Real-ESRGAN 실패만 명시적으로 nanopixel로 전환한다. 2배 보간 결과에 신경망 세부 복원이라는 설명을 붙이지 않는다.
- 투명 선화는 생성된 흰 배경을 알파로 분리하는 후처리다. 원본 선을 추적한 벡터 데이터나 채색 아래에 가려진 선을 복원한 결과는 아니다.

## 7. Canvas 재사용과 EasyComic 영속 왕복

기존 `StudioLayeredStageWorkbench`의 원고·선택 영역·그리기·레이어·실행 취소·PNG/PSD를 재사용한다. “작화 도구 15종” 버튼이 패널을 열고 내부 선택 상자에서 도구를 고른다. 결과 PNG와 개별 레이어를 확인·저장한 뒤 명시적으로 원고에 적용한다. 공개 Canvas의 화면 구성과 도구 전체를 복제한 범위는 아니다. [공식 Canvas 안내](https://blog.copainter.ai/canvas_release/)

- EasyComic 프로젝트와 적용 기록은 기존 계정별 SQLite 보관함에 저장한다. IndexedDB에는 그림 바이트와 이동 패킷을 저장한다. 게스트와 로그인 계정의 기록을 구분한다.
- `/studio/easy-comic?project=<id>`에서 대사·캡션·효과음을 제외한 컷 그림을 내보내고, 저장 성공 뒤 별도 문서 ID의 `/studio/generate`로 이동한다.
- 원고 화면에서 미리보기와 명시적 적용을 거쳐 컷 원고를 만든다. `easyComicOrigin` 영수증이 원고와 함께 저장된 후 이동 패킷을 ACK한다.
- 저장과 ACK 사이에 중단되어도 저장된 영수증을 확인하여 같은 컷을 다시 넣지 않는다. 관계없는 기존 원고나 이미 편집한 목적지는 덮어쓰지 않는다.
- 작업한 원고를 저장한 뒤 합성 그림을 미리보고 “돌려보내기”를 수행한다. 결과 바이트가 저장된 다음 원래 프로젝트·컷으로 복귀한다.
- EasyComic에서 반환 그림을 확인하고 적용하면 SQLite에서 작품 버전을 대조해 그림 참조와 적용 영수증을 함께 저장한다. 이어서 IndexedDB의 이동 패킷을 처리 완료로 바꾼다. 이 마지막 단계만 실패하면 사용자에게 알리고, 재시도할 때 영수증으로 중복 적용을 막는다. 대사·등장인물·다른 컷은 보존한다.
- revision 비교로 오래된 탭의 충돌을 거절하고, 저장 공간 부족·손상·계정 불일치를 오류로 표시한다. 충돌한 결과를 자동 덮어쓰기 하지 않는다.
- 프로젝트 JSON에는 실제 그림 바이트가 포함되며 새 프로젝트 ID로 가져올 수 있다. 일반 원고나 관계없는 PSD를 가져오는 작업에 과거 컷 연결을 잘못 유지하지 않는다.
- 복귀한 그림은 합성 이미지다. 대사 편집은 계속 가능하지만 기존 장면의 인물 포즈·배경 변경을 그 합성 그림에 의미적으로 다시 적용하지는 않는다.
- 이 범위는 같은 브라우저의 영속 왕복이다. 기기 간 클라우드 동기화·공동 편집·기획부터 완성까지 전체 만화 자동 제작은 포함하지 않는다.

## 8. 실제 LoRA 학습·선택·추론

- main의 `StudioAiLoraTrainingPanel`, 실제 작업 관리자와 `studio-lora-fal.ts`의 `fal-ai/flux-lora-fast-training` 제출·조회·가중치 URL 경로를 사용한다. 로컬 스타일 예시를 학습 완료 모델로 취급하지 않는다. 학습 요청 ID의 저장·재조회·복구·명시적 취소는 main의 작업 관리 구조를 유지한다.
- 로그인 사용자와 fal 키의 SHA-256으로 구분한 현재 원장에서 완료된 결과만 등록한다. 실제 fal 제공자·FLUX.1 학습 모델 ID·요청 ID·검증 시각·가중치 URL·trigger word를 함께 확인한다. 이전 actor 전용 기록과 검증하지 않은 완료 기록에 현재 키의 소유권이나 검증 시각을 임의로 부여하지 않는다.
- 선택 모델과 scale 0~2에는 같은 계정·키 범위를 기록한다. 키 변경·모델 삭제 후 이전 선택을 기본 모델로 자동 대체하지 않으며, 실행 전·조회·결과 수신·원고 적용 시 현재 원장과 범위를 다시 확인한다. 계정이나 키가 바뀐 진행 중 작업은 중단하고 요청 기록은 보존한다.
- T 요청에는 실제 `loras: [{path, scale}]`와 trigger word를 넣는다. 텍스트는 `fal-ai/flux-lora`, 단일 참고는 `fal-ai/flux-lora/image-to-image`에 보낸다.
- 현재 사용하는 fal FLUX.1 LoRA 경로의 단일 이미지 제한 때문에 두 참고가 필수인 밑색·채색·포즈 도구는 T에서 실행할 수 없다. 참고를 버리거나 관리형 모델로 몰래 바꾸지 않는다.
- 사용자 fal 키는 기존 현재 탭의 키 설정 경로를 사용한다. 제공자 생성 비용은 해당 fal 계정에 발생하며, 결과 CDN 다운로드에 인증 키를 전달하지 않는다.
- 제출 전에 계정·fal 키 범위·operationId·본문 해시를 영수증에 저장한다. 키 원문은 저장하지 않는다. 기존 계정·operationId 저장 키를 유지하므로 다른 fal 키로 같은 요청을 재확인해도 별도 유료 요청으로 접수하지 않는다. 범위 없는 구형 영수증과 접수 응답이 유실된 상태도 보존하며 중복 POST를 차단한다.
- 같은 요청 재확인은 기록된 request ID로 상태·결과를 조회한다. 요청 내용이 달라졌거나 기록을 읽거나 쓸 수 없으면 새 유료 요청을 막는다.
- 로컬 대기 중단과 원격 취소를 별도 버튼으로 제공한다. “제공자 작업 취소”는 기존 fal 취소 API를 명시적으로 호출하며, 취소 확인·취소 요청 접수·이미 완료·요청 없음 상태를 구분한다. 환불 처리는 연결하지 않는다.
- “접수된 fal 작업” 패널은 새로고침 뒤에도 현재 계정의 저장 영수증을 읽고, 현재 fal 키 범위가 맞는 요청만 수동 조회·취소한다. 결과 복구는 기존 요청 ID의 GET만 사용하며 자동 재제출하지 않는다. 복구한 PNG는 조회를 시작할 때의 현재 원고·영역을 대상으로 미리보기에 열고 사용자의 명시적 적용을 기다린다. 원본 입력·문서·학습 모델 메타데이터가 없는 영수증에서 해당 정보를 추정하지 않는다. 구현 근거는 S9다.
- 전용 학습·추론 HTTP 경로가 구현되었다는 것과 학습된 캐릭터 일관성·화풍 재현 품질을 실측했다는 것은 다르다. 이번 검증표가 채워져도 외부 학습을 실행하지 않았다면 품질은 미검증이다.

## 9. 이미지에서 설명 만들기

- 유지한 캡션 어댑터는 실제 이미지 + 텍스트를 관리형 `assistCreate` 경로로 전송한다. 새로 연결한 설명 UI에서 호출하며 `/studio-ai/messages`의 로그인·예산·동시 요청·멱등 제어를 재사용한다.
- 참고는 긴 변 최대 1,024px·4MiB 이내로 준비하며, 반환 설명은 비어 있지 않고 1,200자 이하인지 검증한다. 설명은 사용자가 편집 가능한 프롬프트에 반영한다.
- 입력 이미지 없이 텍스트만으로 캡션을 추측하거나 실패를 임의 설명으로 대체하지 않는다. 이미지 안의 지시문은 시각 자료로만 다루도록 요청한다.
- 비로그인·다른 작업 중에는 UI를 비활성화한다. 관리형 비전 제공자가 동작하지 않으면 오류를 표시하며 실제 캡션 품질은 별도 실호출 검증이 필요하다.

## 10. 남는 차이와 미검증 사항

| 항목 | 현재 범위 | 남은 차이 |
| --- | --- | --- |
| 참고 수 | G 최대 4장, T 최대 1장 | [어시스턴트 v2 공식 안내](https://blog.copainter.ai/aiassistant-v2/)의 최대 14장과 다름. 도구 페이지의 예전 수치와 섞지 않는다. |
| 생성 품질·정밀 제어 | 현재 제공자에 실제 요청을 구성 | 동일 캐릭터·구도·선·포즈·각도·한글 문자·색 유지의 품질과 재현성을 실측하지 않았다. |
| 편집 레이어 | 밑색 색상군, 일반 명도 층, 명암 층 | 원본 PSD의 의미 구조·채색 과정·가려진 배경 복원과 동등하지 않다. |
| 조명 | 실루엣 단일 광원과 미리보기 갱신 | 복수 광원, 실제 깊이 추정, 재질을 고려한 3D 조명은 구현 범위 밖이다. |
| 전용 학습 | 실제 fal LoRA 학습·등록·선택·추론 | [Enterprise 안내](https://blog.copainter.ai/enterprise_release/)의 조직 운영·전용 모델 제품 전체와 동일하지 않다. |
| 전체 만화 에이전트 | EasyComic 저장·컷 왕복·부분 수동 편집 | [Manga Agent 안내](https://blog.copainter.ai/manga-agent/)의 기획·시나리오·캐릭터·전 컷 생성·완성 자동화 전체는 미구현이다. |
| 생성 영수증 | 계정·fal 키 범위의 저장 목록, 새로고침 후 GET 복구, 명시적 원격 취소 | 원본 입력·문서·도구·학습 모델 메타데이터를 복원하지 않는다. 범위 없는 구형 기록·요청 ID 없는 접수는 원격 작업을 차단하며, 제공자에서 만료·삭제된 결과는 재생성으로 대체하지 않는다. EasyComic 영수증 복구와는 별개다. |
| 운영 이용 가능성 | 설정·상태에 따른 실행 분기 | 실제 계정 권한·제공자 용량·외부 모델 다운로드·실서비스 지연·운영 배포는 이 문서만으로 확인되지 않는다. |

## 11. 구현 근거

아래 경로는 저장소 루트 기준이다. 표에서 묶은 파일은 각각 해당 호출·검증·저장 경계를 구성한다.

| 번호 | 실제 소스 경로 |
| --- | --- |
| S1 | `apps/web/src/domains/creator/illustration/illustration-tool-catalog.ts`, `apps/web/src/domains/creator/illustration/illustration-option-controls.ts`, `apps/web/src/domains/creator/illustration/IllustrationToolControls.tsx` |
| S2 | `apps/web/src/domains/creator/illustration/illustration-generation.ts`, `apps/web/src/domains/creator/workspace/server-ai-client.ts`, `apps/web/src/domains/creator/ai/studio-ai-free-image-reference.ts` |
| S2 서버 | `apps/api/src/modules/studio-ai/studio-ai-capabilities.ts`, `apps/api/src/modules/studio-ai/studio-ai-cloudflare-media.ts`, `apps/api/src/modules/studio-ai/studio-ai-image.service.ts` |
| S3 | `apps/web/src/domains/creator/illustration/IllustrationToolsPanel.tsx`, `apps/web/src/domains/creator/illustration/IllustrationResultPreview.tsx`, `apps/web/src/domains/creator/illustration/use-illustration-tool-runner.ts`, `apps/web/src/domains/creator/illustration/use-illustration-shading-preview.ts`, `apps/web/src/domains/creator/illustration/illustration-result-assets.ts` |
| S4 | `apps/web/src/domains/creator/illustration/illustration-local-operations.ts`, `apps/web/src/domains/creator/illustration/illustration-raster.ts`, `apps/web/src/domains/creator/illustration/illustration-output-validation.ts` |
| S4 픽셀 | `apps/web/src/domains/creator/illustration/illustration-color-layers.ts`, `apps/web/src/domains/creator/illustration/illustration-layer-separation.ts`, `apps/web/src/domains/creator/illustration/illustration-shading.ts` |
| S4 재사용 | `apps/web/src/domains/creator/wasm64/onnx-foreground.ts`, `apps/web/src/domains/creator/wasm64/onnx-upscale.ts`, `apps/web/src/domains/creator/export/studio-nanopixel-browser-runner.ts`, `apps/web/src/domains/creator/workspace/restricted-palette.ts` |
| S5 | `apps/web/src/domains/creator/illustration/illustration-workbench-bridge.ts`, `apps/web/src/domains/creator/generative/StudioLayeredStageWorkbench.tsx`, `apps/web/src/domains/creator/generative/use-layered-stage-document.ts` |
| S5 한도·PSD | `apps/web/src/domains/creator/generative/layered-stage-export-budget.ts`, `apps/web/src/domains/creator/generative/layered-stage-storage-and-psd.ts`, `packages/studio-format-gateway/src/layered-psd-types.ts` |
| S6 | `apps/web/src/domains/creator/easy-comic/EasyComicProjectControls.tsx`, `apps/web/src/domains/creator/easy-comic/LayeredStageEasyComicHandoff.tsx`, `apps/web/src/domains/creator/easy-comic/easy-comic-project-storage.ts` |
| S6 데이터 | `apps/web/src/domains/creator/easy-comic/easy-comic-project-model.ts`, `apps/web/src/domains/creator/easy-comic/easy-comic-artwork-assets.ts`, `apps/web/src/domains/creator/easy-comic/easy-comic-layered-document.ts`, `apps/web/src/domains/creator/easy-comic/easy-comic-portable-project.ts` |
| S7 | `apps/web/src/domains/creator/illustration/IllustrationTrainedModelSelector.tsx`, `apps/web/src/domains/creator/illustration/illustration-trained-models.ts`, `apps/web/src/domains/creator/illustration/illustration-trained-generation.ts`, `apps/web/src/domains/creator/illustration/illustration-fal-queue.ts` |
| S7 재사용 | `apps/web/src/domains/creator/ai/StudioAiLoraTrainingPanel.tsx`, `apps/web/src/domains/creator/ai/studio-lora-training.ts`, `apps/web/src/domains/creator/ai/studio-lora-fal.ts` |
| S8 유지 원문 | `apps/web/src/domains/creator/illustration/illustration-caption.ts`, `apps/web/src/domains/creator/illustration/illustration-caption.test.ts`, `apps/web/src/domains/creator/illustration/illustration-raster.ts` |
| S8 신규 UI | `apps/web/src/domains/creator/illustration/IllustrationCaptionControl.tsx` |
| S9 영수증·복구 | `apps/web/src/domains/creator/illustration/illustration-fal-receipts.ts`, `apps/web/src/domains/creator/illustration/illustration-fal-recovery.ts`, `apps/web/src/domains/creator/illustration/illustration-fal-queue.ts`, `apps/web/src/domains/creator/illustration/illustration-trained-generation.ts` |
| S9 UI·적용 | `apps/web/src/domains/creator/illustration/use-illustration-fal-requests.ts`, `apps/web/src/domains/creator/illustration/IllustrationFalRequestsPanel.tsx`, S3의 `IllustrationToolsPanel.tsx`와 `use-illustration-tool-runner.ts` |

## 12. 제공자 공식 근거와 복구 체크포인트 검증

- 관리형 기본 모델: [Cloudflare FLUX.1-schnell](https://developers.cloudflare.com/workers-ai/models/flux-1-schnell/), [Cloudflare FLUX.2 klein 4B](https://developers.cloudflare.com/workers-ai/models/flux-2-klein-4b/).
- 실제 학습·가중치 추론: [fal FLUX LoRA 학습](https://fal.ai/models/fal-ai/flux-lora-fast-training/api), [텍스트 생성](https://fal.ai/models/fal-ai/flux-lora/api), [단일 이미지 생성](https://fal.ai/models/fal-ai/flux-lora/image-to-image/api).
- 기능 조사 시작점: [공식 한국어 도구 목록](https://www.copainter.ai/ko). 개별 도구 URL과 Canvas·Manga Agent·Enterprise·어시스턴트 v2 근거는 위 각 절에 연결했다.

아래는 2026-12-09 Mac 복구 체크포인트 `4de1da6f76e1ce82c5f8d6a3ba52ede576a1e0bf`에서 실제 실행한 결과다. 원본 작업의 과거 성공 수치는 승계하지 않았다. 뒤에 합친 main의 계정·키 원장 통합, 전체 타입·번들·CI 검증이 끝나기 전에는 최종 통합본이나 운영 완료의 증거로 확대하지 않는다.

| 검증 항목 | 실제 결과와 근거 |
| --- | --- |
| 소스 기준 | `feat/illustration-recovered-continuation`: 원본 `fc2747ede974da875c750a0b2f31415c1bbc92b6`과 후속 `11e55a099cd095fd49eea05a53e50290508723d8` 이력을 보존한 복구 커밋 `4de1da6f76e1ce82c5f8d6a3ba52ede576a1e0bf`. main `edd944f67059f3dc80bd0cb37c97e5bcff327734` 통합 검증은 진행 중이다. |
| 정적 검증 | `pnpm run validate:architecture` 통과. `pnpm run harness:verify --staged`의 무결성·네이밍·문서·151개 파일 ESLint·155개 텍스트 Secretlint 단계 통과. 변경 범위 타입 14,199/14,199개(진단 0), API 타입, 하네스 추가 회귀 10개 파일·28개 테스트까지 통과했다. 이 추가 테스트는 324개와 겹치므로 합산하지 않는다. 전체 `pnpm run typecheck`는 8GiB 워커의 초기 프로그램 검사에서 SIGABRT로 중단되어 통과로 계산하지 않았다. |
| 생성·캡션·계정·요청 계약 | 관련 31개 Vitest 파일을 한 번에 실행하여 324개 테스트 전부 통과. 원본의 캡션 5개·도구 흐름 15개와 빈 문서 ID 회귀를 포함한다. `unit-tests-integrated.log` 및 JSON 보고서. |
| 로컬 처리·색상군·원고 연결 | 위 324개에 색상군·레이어·알파·메모리 한도·취소·단일 편집 적용 검사가 포함된다. 실제 브라우저에서 개별 레이어 배치 픽셀 오차 0, 그룹/PNG/PSD RGBA 오차 ≤1, 실행 취소 픽셀 오차 0 기준 통과. |
| LoRA·큐 영수증 | 위 단위 검사에서 계정 분리·실제 가중치 요청 구성·trigger/scale·seed 0·재조회·중복 POST 차단 통과. 외부 유료 제공자 실호출 결과는 아니다. |
| EasyComic 영속 왕복 | IDB·revision 충돌·저장 실패·영수증·휴대용 JSON 단위 검사와 공식 브라우저 왕복 1개 통과. 실제 저장/재열기 후 기본 원고, 편집 픽셀, 대사·등장인물·다른 컷, JSON 이미지 바이트 보존을 검사했다. |
| 공식 E2E | `pnpm exec playwright test --config config/playwright/playwright.layered-stage.config.ts`: 6개 통과. `pnpm exec playwright test --config config/playwright/playwright.easy-comic-artwork-roundtrip.config.ts`: 1개 통과. Mac의 공식 Playwright 1.65.2 / Chromium 159.0.8154.6 사용. |
| 시각·모바일 | 작화 패널 1440×900·375×812, light/dark/contrast에서 가로 넘침 0, 깨진 이미지 0, 활성 조작 영역 ≥44px, 대비 ≥4.5:1 기준 통과. 콘솔·페이지 오류 및 금지된 외부 모델 요청 0. EasyComic 모바일 가로 넘침 0과 반환 이미지 정상 표시 확인. 화면 기록은 `test-results/layered-stage`, `test-results/easy-comic-artwork-roundtrip`에 남겼다. |
| 번들·CI | 정적 Studio 진입 그래프 래칫 통과(17.42MiB, 허용 17.53MiB). production build·산출물 번들 검사·원격 CI는 아직 미완료다. |
| 외부 실추론·학습 | 미실행·품질 미검증. 캡션은 실제 UI→HTTP→편집 가능한 설명 경로를 응답 fixture로 검사했다. 유료 학습·생성 품질이나 외부 ONNX 모델 다운로드 성공을 주장하지 않는다. |
| 운영 반영 | 아직 배포하지 않았다. 필수 전체 검사·CI 및 정확한 main SHA 배포 후 스모크가 별도로 필요하다. |

첫 개발 서버 실행에서 초기 모듈 준비와 저장 완료를 한 제한 시간에 넣어 발생한 시간 초과는 분리했다. 최초 Workbench 준비만 최대 120초, 긴 작화 파일 왕복 테스트 전체는 240초이며, 개별 저장·조작 assertion의 20초 제한과 픽셀·알파·원본 보존 기준은 유지했다.
브라우저 회귀의 기존 layered-stage fixture는 인증과 네트워크를 모킹한다. 로컬 픽셀 처리·원고 적용·PNG/PSD 내보내기는 실제 제품 경로로 검사하되, 이 결과를 실제 로그인·관리형 생성·비전·유료 학습 품질의 증거로 확대하지 않는다.

## 13. 최신 main의 학습 원장 통합 검증 (2026-12-09)

복구 체크포인트 위에 main `edd944f67059f3dc80bd0cb37c97e5bcff327734`의 학습 작업 관리자를 합쳤다. 현재 계정·fal 키의 검증된 완료 원장, 선택 기록, 생성 영수증, 원고 적용이 같은 소유 범위를 사용한다. 원본과 복구 커밋의 이력은 유지한다.

실제 브라우저 검사에서 계정 ID만을 의존성으로 캐시한 외부 scope 읽기 때문에 새 학습 모델이 목록에서 빠지는 문제를 발견했다. 계정·키·원장을 구독 시점의 상태 스냅샷으로 함께 읽고, 모델 선택·실행 버튼·결과 적용 상태가 그 스냅샷에 의존하도록 수정했다. 실행과 적용 직전의 실시간 원장·키 검증은 유지한다.

공식 [FLUX.1 image-to-image OpenAPI](https://fal.ai/api/openapi/queue/openapi.json?endpoint_id=fal-ai/flux-lora/image-to-image)의 `strength` 허용 범위는 0.01~1이다. 충실도 0·0.75·1을 각각 강도 1·0.25·0.01로 보내며 HTTP 본문의 seed 0·가중치·원본 이미지도 함께 검사한다. 중첩 모델의 조회 URL은 [공식 Queue 안내](https://fal.ai/docs/documentation/model-apis/inference/queue)에 따라 owner/app 경로를 사용한다.

| 통합본 검증 | 실제 실행 결과 |
| --- | --- |
| 단위 검사 | 관련 34개 Vitest 파일을 단일 워커로 다시 실행해 **405개 통과, 실패·skip 0**. 이전 403개에 강도 경계 회귀 2개를 추가한 최종 실행이며, 과거 결과와 합산하지 않는다. `scope-unit-final.log`와 JSON 보고서. |
| 모델 선택 브라우저 회귀 | 공식 layered 설정에서 `--grep '검증된 학습 모델 선택'`로 **1개 통과**. 완료 모델 추가·선택, 기록 삭제·복원, 키 전환, 새로고침 후 선택 보존, 학습 입력 초기화, embedded 학습의 생성 우회 차단을 확인했다. `scope-browser-model-fixed.log`. |
| 기존 작화 브라우저 회귀 | 같은 설정의 `--grep-invert '검증된 학습 모델 선택'`로 **6개 통과**. 공통 runner 수정 뒤 원본·픽셀·PSD/PNG·실행 취소·저장·세 테마를 다시 검사했다. `scope-browser-layered-existing-final.log`. |
| EasyComic 브라우저 왕복 | 공식 `playwright.easy-comic-artwork-roundtrip.config.ts` 설정으로 **1개 통과**. 실제 저장·컷 원고 왕복·재열기 후 픽셀과 대사·등장인물·다른 컷 및 JSON 그림 바이트를 보존한다. `scope-browser-easy-comic-final.log`. |
| 화면·오류 | 위 브라우저 검사에서 1440×900·375×812 가로 넘침 0, 조작 영역 44px 이상, 기존 패널 세 테마 가독성을 확인했다. 모델 선택 검사에서는 외부 모델 요청·페이지 오류·콘솔 오류가 모두 0이며 모바일 학습 화면을 직접 확인했다. |

브라우저 검사는 위 세 실행에서 서로 다른 **8개가 모두 통과**했으며 실패·skip·flaky는 0이다. 이 절은 위 통합본의 단위·브라우저 실행 기록이다. 전체 타입·빌드 산출물·원격 CI 및 운영 반영은 해당 SHA의 PR·릴리스 기록으로 별도 판정한다. 외부 유료 학습·생성 품질과 실제 모델 다운로드는 이 회귀의 검증 범위에 포함하지 않는다.

## 14. 원고 복구·저장 경계와 후속 UI 통합 검증 (2026-12-09)

13절은 앞선 학습 원장 통합 체크포인트의 기록이다. 이후 main `81bd4eff7ac80d3ed500f73b57d980e659aa7221`과 `b650397fd748cd483f1388f0fa8e6ecb9d6d15e1`을 순서대로 합쳤다. 통합 커밋 `75600b1b61121cc7d801a26cfd4f3d798fb84715` 위에 아래 지연 복원 보완을 적용한 소스로 최종 검사를 실행했다. 원본 `fc2747e`·`11e55a0`의 Git 조상 이력은 유지한다.

- 실제 브라우저 trace에서 SQLite WASM 요청의 403과 HTML 응답을 확인했다. 명시적 `sqlite3.wasm?url` 자산과 고정 버전 부트스트랩을 연결해 개발 서버의 허용 자산과 배포 해시 경로를 사용한다. 저장소의 VFS·권위 계약과 복구 타임아웃은 완화하지 않았다.
- 모바일 CSS가 화면 낭독기용 숨김 제목까지 flex 항목으로 바꾸던 여섯 선택자에서 `.sr-only`를 제외했다. 기존 44px 터치 영역·문자 경계·캔버스 원점 검사를 유지했다.
- 레시피·실행 지표 보조 저장소는 쓰기 전에 기존 원문을 검증하고, 손상 또는 읽기 실패 때 원문을 보존한다. 128·240건 상한과 세션 반환 계약은 유지한다.
- 브라우저 KV 검토 목록에 7개 파일의 기존 호출 19개를 키·소유 파일·종류·횟수와 회귀 근거로 등록했다. Workbench와 EasyComic은 실제 로컬 원고·프로젝트 저장소이며, 서버 원장이나 주 편집기의 저장 권위를 대체하지 않는다. 새 키·호출·소유 파일·종류 변경을 탐지하는 검사도 유지한다.
- 협업 번들은 파일 읽기 뒤 실제 저장 helper를 호출하기 전에 계정·문서 ID·문서 수명·잠금·복원 상태와 실행 번호를 다시 확인한다. 전환 후 원래 값으로 돌아오거나 화면이 닫힌 경우에도 이전 읽기를 버린다. 최신 파일 선택이 우선하고, 정상 복원은 읽는 동안 추가한 최신 레시피를 보존한다.
- 새 main의 접힌 도구함을 실제로 열어 `/create → 쉬운 웹툰 → /studio/easy-comic` 진입을 검사한다. 발표 자료는 병합본의 실제 E2E 스펙 118개·CI 큐레이션 대상 1,118개와 맞췄다. 이 두 수치는 실행 통과 수가 아니다.

| 검증 | 실제 실행 결과 |
| --- | --- |
| 최종 단위·컴포넌트 | 59개 파일 **793개 전부 통과**, 실패·skip 0. `scope-final-unit.log` 및 JSON 보고서. |
| 보조 저장 원문 보존 | 수정 전 22개 중 12개 실패로 손상 원문 덮어쓰기·읽기 실패 뒤 쓰기를 재현했고, 수정 후 22개 모두 통과했다. 최종 793개에 포함된다. |
| 협업 번들 지연 복원 | 제품 수정 전 18개 중 14개 실패: 오래된 범위에 실제 저장 10개, 최신 레시피 누락 1개, 이전 파일의 덮어쓰기 1개, 오래된 오류 전달 2개. 동일 테스트를 유지한 수정 후 18개 전부 통과했으며 최종 793개에 포함된다. |
| 최종 작화 브라우저 | 공식 `playwright.layered-stage.config.ts`의 **7개 통과**. 15종 도구·원본·RGBA·명시적 적용·PSD/PNG·실행 취소·계정 저장·학습 모델 선택과 세 테마를 다시 검사했다. |
| 최종 컷 원고 왕복 | 공식 `playwright.easy-comic-artwork-roundtrip.config.ts`의 **1개 통과**. 그림 바이트·대사·등장인물·다른 컷·재열기·휴대용 JSON 보존을 확인했다. |
| 후속 공동작화 UI | 공식 `playwright.conti-collab-dubbing.config.ts`의 **1개 통과**. 투시 가이드·팔레트·협업 번들·순차 큐·실행 결과 처방·SRT 인계의 실제 UI와 데스크톱·모바일 가독성을 검사했다. |
| 원고 복구·모바일 경계 | 앞선 `0d2104afe364025c72a209ed882499fe64ea3775` 체크포인트에서 공식 production-workflows의 offline 2개와 pigment-product의 실제 V1/V2 원고 2개가 모두 통과했다. 저장 후 재열기·원본 다운로드·명시적 전환·undo/redo·내보내기와 1440·1280·390px 상단바 경계를 포함한다. |

최종 브라우저 실행은 서로 다른 **9개**이며 실패·skip·flaky 0이다. 앞선 원고 복구 4개와 합산할 때는 체크포인트 차이를 구분한다. 실제 화면의 1440×900·375×812 및 390px 검증, 저장 실패·계정 전환·픽셀 보존은 실행했지만, 제공자 인증·응답 fixture를 사용한 경로를 실제 유료 학습·생성 품질이나 외부 ONNX 다운로드 검증으로 확대하지 않는다. 전체 타입·프로덕션 번들·원격 필수 CI와 운영 반영은 해당 SHA의 PR·릴리스 실행 기록으로 별도 판정한다.


## 15. fal 추론 영수증 복구·원격 취소와 최종 통합 범위 (2026-12-09)

12~14절은 각각의 과거 체크포인트에서 실행한 기록이다. 이후 로컬 병합 `2b20c63ba2f1468de10cb39b549109d5dd2ce3f3`에서 검증 체크포인트 `145258d140b4b9f7eb60989b16c2703b4af47f46`과 main `7795b6be1406f59a2a00cb79f7d9a392e6cbbcaa`를 부모로 보존했다. 원본 Mac 작업 `fc2747e`·후속 `11e55a0`의 Git 조상 이력도 유지한다. 이 절은 그 병합 위에 연결한 추론 영수증 복구와 아래 단위·변경 타입·브라우저 검증의 범위를 기록한다.

### 새로고침 뒤 복구와 명시적 적용

- 목록은 현재 로그인 actor의 영수증만 읽는다. 현재 fal 키 범위와 다른 기록은 차단된 항목으로, 범위 없는 v1 기록은 소유권을 확인하지 못한 항목으로 표시한다. 계정·키를 바꿔 현재 범위로 소유권을 다시 기록하지 않는다.
- 목록 열기·새로 읽기·재마운트는 기기 기록만 읽으며 자동 네트워크 조회나 유료 생성을 시작하지 않는다. 사용자가 “상태·결과 조회”를 누르면 기존 요청 ID의 상태를 한 번 GET하고, 완료된 경우에만 결과 JSON과 PNG를 GET한다. 새 POST나 관리형 생성으로 대체하는 경로는 없다.
- 큐 조회 주소는 허용된 모델과 요청 ID로 구성하고 저장된 주소도 검증한다. 큐 인증과 CDN 다운로드를 분리하여 CDN에 키·쿠키를 보내지 않으며 리다이렉트를 허용하지 않는다. 응답 크기·PNG 헤더·실제 디코드 크기를 기존 생성 검증과 함께 확인한다.
- 영수증에 없는 원본 이미지·프롬프트·원 문서·도구 옵션·학습 모델 이름을 현재 UI 선택값에서 가져오지 않는다. 원 PNG와 실제 제공자 모델 ID를 일반 복구 결과로 표시한다. 이전 도구의 투명 선화나 색상별 분리 후처리를 임의로 다시 적용하지 않는다.
- 복구 클릭 시 현재 actor·fal 키 범위·문서 객체·문서 ID·revision·영역을 캡처한다. 결과는 미리보기에만 남고, “원고에 레이어로 적용”을 눌러야 새 폴더·래스터가 추가된다. 계정·키·문서·영역이 바뀌었다가 원래 값으로 돌아와도 진행 중 응답은 무효화한다. 적용을 위한 디코드 중 변경도 검사한다.
- 복구 클릭 전에 예약된 자동 음영 미리보기를 취소하고 해당 예약을 소비한다. 복구가 끝나 busy가 해제되었다는 이유만으로 이전 음영 작업을 재실행하여 복구 결과를 덮지 않는다.

### 취소 응답과 원문 보존

“조회 대기 중단”은 이 화면의 대기와 늦은 결과 반영만 중단한다. “제공자 작업 취소”는 사용자가 누른 기존 요청에만 별도 PUT를 보내며, 기존 `cancelStudioFalJob` 계약의 HTTP 상태와 본문을 함께 판정한다.

| 취소 응답 | 기록·표시와 후속 처리 |
| --- | --- |
| `200` + `OK` | 제공자 취소 확인. 재로드 뒤에도 확인 상태를 유지하고 같은 요청을 다시 제출하지 않는다. |
| `202` + `CANCELLATION_REQUESTED` | 취소 요청 접수. 실제 취소 완료로 표시하지 않으며 후속 수동 조회로 상태를 확인한다. |
| `400` + `ALREADY_COMPLETED` | 이미 완료된 작업. 결과는 별도 GET·PNG 검증을 거쳐 미리보기로 복구할 수 있다. |
| `404` + `NOT_FOUND` | 제공자에서 요청을 찾지 못함. 기기 영수증을 보존하며 취소 완료나 새 생성 성공으로 바꾸지 않는다. |

- 상태 쓰기는 시작 시 읽은 정확한 원문과 현재 저장값을 비교하고, 쓰기 뒤 다시 읽어 저장을 확인한다. 새 복구 조회뿐 아니라 기존 생성 큐의 늦은 실패 응답도 새 취소 기록을 덮어쓰지 못한다. 삭제·동시 변경·손상·quota·무시된 쓰기를 성공한 상태 저장으로 보고하지 않는다.
- 목록은 현재 actor의 영수증 200건, 기기 저장소 전체 키 열거 10,000개를 상한으로 둔다. 상한 초과·읽기 실패·손상은 오류로 알리고 원문을 보존한다. 일부 목록이나 빈 목록을 정상 전체 목록으로 표시하거나 자동 삭제하지 않는다.
- 새 목록의 `getItem`·`key`·`length` 읽기는 현재 browser-KV authority 검사의 쓰기 finding이 아니다. 원장 쓰기는 기존 `illustration-fal-queue.ts`의 `storage.setItem(key, raw)` 한 호출을 유지한다. 기존 중앙 검토 목록의 7개 파일·19개 호출 및 새 키·소유자·종류·횟수 검사는 변경하지 않았다.

### 이번 통합본에서 확인한 검증

| 검증 | 실제 결과와 범위 |
| --- | --- |
| 관련 단위·컴포넌트 | **64개 파일·908개 테스트 통과**, 실패·skip 0. 과거 59개 파일·793개 결과와 합산하지 않는다. 목록·GET 복구·원격 취소·UI·실행기 경계와 기존 작화·왕복 회귀를 포함한다. |
| 변경 범위 의미 타입 | **19개 검사 시작점·1,132개 파일 통과**, 타입 진단 0. 전체 저장소 타입 검사 통과를 대신하지 않는다. |
| 공식 브라우저 | `playwright.layered-stage.config.ts` **8개**, `playwright.easy-comic-artwork-roundtrip.config.ts` **1개**, `playwright.conti-collab-dubbing.config.ts` **1개**, 합계 **10개 통과**. 실패·skip·flaky 0. |
| 영수증 실제 UI | 위 layered 8개에 `e2e/studio-illustration-request-recovery.spec.ts`를 포함한다. 재로드 후 저장 목록, GET만으로 PNG 디코드·미리보기, 적용 전 원고 보존, 명시적 적용 뒤 실제 래스터 픽셀, 202/200 취소 상태와 재로드 보존, 키 변경 시 미리보기 제거·조회/취소 차단을 검사했다. |
| 화면·호출 경계 | 새 영수증 브라우저 회귀의 1440×900·375×812에서 가로 넘침 0과 활성 버튼 44px 이상을 확인했다. 새 POST·허용하지 않은 제공자 요청·페이지 오류·콘솔 오류는 0이다. HTTP·인증은 고정 fixture를 사용하므로 실제 fal 계정의 취소 성공이나 유료 생성 품질의 증거는 아니다. |
| 필수 CI 수집 | 최신 main과 합친 목록에 누락된 관련 테스트 **39개**를 명시 등록해 `scripts/ci-required-vitest-targets.txt`가 **1,167개 대상**이 됐다. E2E 스펙은 **120개**이며, CI 목록의 Node 계약 검사가 통과했다. 등록 수와 실제 실행 통과 수를 구분한다. |

추가된 단위 증거는 `apps/web/src/domains/creator/illustration/`의 `illustration-fal-receipts.test.ts`, `illustration-fal-recovery.test.ts`, `use-illustration-fal-requests.test.tsx`, `use-illustration-tool-runner.recovery.test.tsx`, `IllustrationFalRequestsPanel.test.tsx`다. 기존 `illustration-fal-queue.test.ts`에는 저장 확인 전 POST 차단과 빈 손상 영수증 보존 회귀를 추가했다. 공식 브라우저 설정은 새 영수증 스펙을 실제 수집한다.

최종 커밋 전체 타입 검사·빌드·산출물 번들 검사의 결과는 별도 실행 기록에서 해당 SHA와 함께 확인한다. 이 절은 908개 단위 검사와 10개 브라우저 검사 및 명시한 변경 범위 타입 검사의 증거이며, 과거 체크포인트의 전체 검사 결과를 새 커밋의 성공으로 승계하지 않는다.

원격 병합과 배포 이력은 해당 커밋의 PR과 배포 기록에서 확인한다. 10절의 참고 수·의미 분할·정밀 포즈/시점·3D 광원·전체 Manga Agent 자동화 차이와 외부 유료 제공자 품질 미검증도 유지한다.

## 16. 최신 원고 저장과 작화 도구 통합 (2026-12-11)

복구 커밋 `74475c5fe9`에 `main`의 `694fcec24f`를 통합했다. 12~15절에 적힌 테스트 수와 브라우저 저장 방식은 각 절을 작성한 시점의 기록이다.

- 기존 ‘기기에서 작화’와 ‘작화 도구 15종’ 중 한 패널만 열 수 있다. 결과 적용 직전에 계정과 세션, 원고와 편집 버전을 확인한다.
- 학습 모델 선택과 추론 요청 조회·취소에 기존 영수증 검사를 유지했다. 현재 요청과 다른 기록을 선택했거나 조회 도중 기록이 바뀌면 다시 확인해야 한다.
- 원고는 기존 SQLite·OPFS 저장 경로를 사용한다. 컷 전용 원고와 기본 원고를 구분하며, 저장이 확인된 뒤에만 다음 편집기로 이동한다. 협업 파일은 내용을 검토한 뒤 사용자가 직접 반영한다.
- 쉬운 웹툰은 기존 보관함과 복구 초안을 유지한다. 휴대용 JSON은 기존 형식과 그림을 포함한 형식을 지원한다. 초기 개발판의 IndexedDB `projects`는 자동 이관하거나 삭제하지 않는다.
- 공식 브라우저 검사에서 원고와 보관함은 제품의 저장소를 통해 읽고, 그림 바이트와 이동 상태는 IndexedDB에서 확인한다. 인증과 외부 제공자 응답을 고정한 검사는 실제 유료 생성·학습 품질을 측정하지 않는다.
