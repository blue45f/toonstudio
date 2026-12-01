# Clip Studio Paint `.clip` 문서 읽기 코덱: 제3자 공개 명세 기반 (2026-10-29)

- **상태**: `current` — 구현, 합성 단위 테스트 1,078종(2026-12-01 19차 개정 기준. 이와 별도로 로컬 실샘플 게이트 시험 1종), 변이 시험 2,576종(2026-10-30, 3차 개정 코드 기준)과 4~6차 개정에서 바뀐 줄의 변이 시험 265종(2026-11-29, 6.2절), 7차 개정의 바뀐 줄·새 모듈 변이 시험(6.3절), 독립 검토 2회(두 번째의 지적 반영까지)를 마쳤고, 그 뒤 세 번째·네 번째 독립 검토에서 확인된 지적을 4~6차 개정에서, 명세 원문을 장마다 대조한 분석의 지적을 7차 개정에서 반영했다. 7차 개정 초안에 대한 독립 검토 2회(명세 충실도·견고성)의 지적도 같은 개정에서 반영했다(반영하지 않은 것과 그 이유는 8절). 8차 개정(2026-11-30)은 8절에 미뤄 둔 항목 가운데 색조 보정 레이어의 설정과 레이어 효과 표지(3.10절), 기본값으로 읽은 값의 진단(3.3절)을 더했다. 9차 개정(2026-11-30)에서 **처음으로 실제 파일을 열었다**: CELSYS가 공식 다운로드 페이지에서 배포하는 샘플 `.clip` 26개(R0)로 가져오기 전체를 돌려 검증했고(7.1절), 사용자의 요청으로 CLIP STUDIO PAINT 5.1.5(macOS)의 실행 파일을 Ghidra로 정적 분석했다(R1, 2절). 그 결과로 1비트 마스크·단색 레이어를 읽고(3.6절) 레이어 효과 설정을 푼다(3.11절). 10차 개정(2026-12-01)은 R0에서 드러난 나머지 둘, 덮임 정도만 저장된 렌더(표현색, 3.3·3.6절)와 애니메이션 키프레임 레이어(3.3절)를 읽는다. 11차 개정(같은 날)은 레이어를 하나씩 넘겨받는 가져오기(`pixelSink`, 5.4절)를 더해 R0 26개를 진단 없이(의도된 미지원만) 모두 읽는다. 12차 개정(같은 날)은 R1을 넓혀 블록 체크섬 검사(3.6절), `InitColor`의 뜻(3.5절), 그라데이션·단색 채움 설정(`ClipLayer.gradient`, 3.12절), 톤 효과 설정(3.11절)을 더했다(R0의 출력은 11차 개정과 바이트까지 같다, 7.1절). 13차 개정(같은 날)은 색조 보정 설정을 종류별 값(`adjustment.parameters`)으로 풀고 종류 번호 10~12를 더했다(3.10절). 14차 개정(같은 날)은 레벨·커브 기록과 채널의 대응을 R1로 확정했다(3.10절). 다른 포맷 사실은 여전히 제3자가 공개한 명세 문서에서 왔으며, R0·R1로 맞춰 본 항목만 그렇게 표시했다. 실제 파일로 검증하는 절차와 도구는 7절에 있다.
- **작성일**: 2026-10-29 (같은 날 2차 개정: 첫 독립 검토 지적 반영. 2026-10-30 3차 개정: 두 번째 독립 검토 지적 반영. 2026-11-29 4차 개정: 세 번째·네 번째 독립 검토 지적 일부 반영 — DEFLATE 블록 작업량 선청구(5.3절), 진단 문구의 제어 문자 이스케이프와 외부 ID·절 이름 노출 제한, 판독기·검사 도구의 일반 표 한정(5.2절), 검사 도구의 경로 비노출·출력 이스케이프·종료 코드(7절), 앱 연결 서술 정정. 같은 날 5차 개정: 청크 라벨 검증, 마지막 청크 뒤 남은 바이트의 알림과 그때 "데이터 없음"으로 단정하지 않기, 외부 ID 끝 NUL의 양쪽 처리, 숫자형 `BlockData` 구분(3.1절), 검사 도구의 `-` 옵션 오타·`--`·심볼릭 링크 진입점, 시험 소스의 보이지 않는 문자 정정. 같은 날 6차 개정: 컨테이너 진단 문구 한글화, 공개 명세에 없는 종류의 청크·되풀이된 `CHNKHead`를 한 번만 알리고 낯선 종류가 있으면 "데이터 없음"으로 단정하지 않기, 문서 검사 도구의 SIGINT·SIGTERM 처리(7절), 코퍼스 게이트의 경고 허용 목록, 바뀐 줄 변이 시험(6.2절). 같은 날 7차 개정: 컨테이너 검사 도구가 문서 DB를 메모리에서 열기(Node 24.16 이상, 7절), 종류 판정 전에 `LayerType`의 마스크 비트 떼기(3.3절), 텍스트·작품 정보 레이어의 글자 묶음(`ClipLayer.text`, 3.8절)과 벡터 목록의 객체·점(`ClipLayer.vector`, 3.9절) 읽기, 판정 표에 맞지 않은 `other` 레이어의 `clip-layer-kind-unknown`, 벡터 저장 픽셀을 "S1과 S2가 어긋남"으로 적은 귀속 오류와 명세 원문 대조로 찾은 귀속·사실 정정(3·4절), 7차 변이 시험과 그때 찾은 TEXT 본문 잘림 표시 결함 수정(6.3절), 다른 팀 모듈 `clip-vector-layer.ts`의 명세 불일치 표시(8절). 같은 날 7차 개정 초안의 독립 검토 반영: 벡터의 문서 객체 수 한도·같은 외부 블록 한 번 풀기·목록마다 양보(3.9·5.3절), 점 수 손상을 한도보다 먼저 판정, 말풍선·꼬리·컷 틀의 `closed`, `listsTruncated`, 첫 묶음 자리 지키기와 레코드 한도 전용 코드·묶음 수 문서 한도(3.8절), 같은 `MainId` 행이 밀어낸 id 다시 묻기(5.2절), WAL 머리 DB의 메모리 열기(7절), 실샘플 관문의 벡터 단언, 레코드 50 귀속 문구, 바뀐 줄 변이 시험(6.3절). 병합 뒤 독립 검토 반영(후속 개정): 다시 묻기 횟수 상한과 `clip-layer-rows-crowded`, 다른 캔버스의 같은 `MainId` 행 거르기, 텍스트를 레이어 배열 순서로 읽기(5.2·3.8절), 개수 한도를 바이트 확인 뒤에 보기(3.8·3.9절), 빈 점 묶음을 목록마다 만들기, `clip-vector-list-columns-missing`, WAL 우회가 `Buffer` 원본을 바꾸지 않고 2인 바이트만 고치기(7절), 텍스트 저장 픽셀의 출처 귀속 되돌림(3.3·4·8절), 최악 메모리 계산값 정정(5.3절). 수정분 재검토 반영: 텍스트 칸·벡터 연결 열을 행 ID(`_PW_ID`)로 읽기(5.2·3.8·3.9절), 텍스트 칸을 쥐는 양과 마지막 레이어의 글자 수 서술(5.3절). 행 ID 판 검토 반영: 행 ID를 레이어 행을 읽을 때 함께 받아 칸을 그 행에서 읽기(위치 조회를 없앰)와 되풀이된 행 ID의 다시 묻기(5.2절), 판독기의 TEXT 바이트 상한과 `textLimit`(5.2·5.3절), 묶음의 행을 놓는 시험(6절). 레이어 행 판 검토 반영: 텍스트 칸을 다시 읽을 때 레이어 행의 `CanvasId` 셀과 견주기와 가려낼 수 없는 행 알리기, 벡터 연결 열을 레이어 행과 함께 읽기(5.2·3.9절), 판독기가 TEXT를 바이트로만 자르기·빈 BLOB·가져오기의 셀 길이 확인(5.2절), 결과에 자른 글자열의 사본만 남기기(5.3절), 미리보기 값의 크기 상한(3.7절). 2026-11-30 다섯째 판 검토 반영: 이름·UUID의 TEXT를 BLOB과 같은 바이트 수까지만 받기(5.3·8절), 정수·실수 열과 `Offscreen.Attribute`의 TEXT를 옮기지 않기, 판독기 계약의 셀 형식·빈 값·표지 값과 `length` 모드의 바이트 길이, 셀 길이 진단 문구(5.2절), `_PW_ID`가 없는 표의 되풀이된 `MainId`(5.2절), 3.1·3.7·3.9·6·6.3절의 서술). 같은 날 8차 개정: 색조 보정 레이어의 머리와 설정 바이트(`adjustment`), 레이어 효과 표지(`effectsAttached`, 3.10절), 기본값으로 읽은 `Layer` 값의 진단(3.3절), 사전 점검 변환기에 보정 종류와 효과 넘기기(3.10절). 2026-11-30 9차 개정: CELSYS 공식 샘플 26개(R0)로 첫 실파일 검증(7.1절), CSP 5.1.5 Ghidra 정적 분석(R1, 2절), 1비트 마스크·단색 해독(3.6절), 레이어 효과 설정 해석(3.11절), 실파일에서 드러난 한계 기록(8절). 2026-12-01 10차 개정: 표현색(`expressionColor`)과 덮임 정도만 저장된 렌더 읽기, 키프레임 레이어(`keyframe`) 판정(3.3·3.6·7.1절). 같은 날 11차 개정: 레이어를 하나씩 넘기는 `pixelSink`와 잘라 담기, 스트리밍 작업량 한도, 픽셀 해독 모듈 분리(`chunked-sqlite-pixels.ts`, 5.4·7.1절). 같은 날 12차 개정: 블록 체크섬 검사와 `InitColor` 해석 정정(3.5·3.6절), 채움 설정(`chunked-sqlite-gradient.ts`, 3.12절), 톤 효과 설정(3.11절). 같은 날 13차 개정: 색조 보정 설정의 종류별 값(`chunked-sqlite-adjustment-parameters.ts`, 3.10절). 같은 날 14차 개정: 레벨·커브 기록과 채널의 대응(3.10절). 같은 날 15차 개정: 2값 트레이스 설정(3.10절), `LayerFolder` 비트 4 확정과 `folderCollapsed`(4절), `LayerLock` 비트 5·6 추정(3.3절). 같은 날 16차 개정: 캔버스 픽셀 환산의 반올림·계산 순서·단위 4·6·7·8(3.2절), 렌더 오프셋 규칙 확정(3.4·4절), 텍스처·수채 경계·톤 부속 설정(3.11절), 텍스트 서식·레이어 오프스크린 크기의 R0 실측(3.8·4절). 같은 날 17차 개정: `Layer` 열의 NULL 규칙 확정과 경고 문구(3.3·3.11·8절), 텍스트 서식 레코드 찾기·용지 그리기의 R1 확인과 외부 ID·오프스크린 속성의 R0 확인(3.8·4·7.1·8절), 개정 이력의 문장 구분 정리). 같은 날 18차 개정: 벡터 곡선 종류(`curve`)와 104·120바이트 점의 구간 조종점(`points.controls`)(3.9·4·5.3·6.8·7.1·8절). 같은 날 19차 개정: CSP의 내보내기 이름 표로 레이어 비트(잠금 비트 5·6 정정과 `positionLocked`·`imageLocked`, 자 표시, 클리핑 비트 0)와 효과 칸 이름(텍스처의 강도·평균 농도 정정, 테두리 종류, 선 추출·톤·끝 칸)을 확정하고, `MonochromeFillInfo`·`BlockStatus`의 뜻을 밝히고, NULL 해상도를 CSP처럼 72 dpi로 읽음(2·3.2·3.3·3.6·3.11·4·6.9·7.1·8절))
- **분석 도구**: 9차 개정(2026-11-30)은 사용자의 요청으로 CELSYS가 공식 배포하는 CLIP STUDIO PAINT 5.1.5 맥 설치 파일에서 실행 파일을 꺼내 Ghidra 12.2(Arch Linux 공식 패키지, 서명 확인)로 **정적 분석했다**(CSP는 실행하지 않았다). AGENTS.md 74절의 도구 규칙(역공학 분석 엔진은 Ghidra)을 따랐고 REA 자체는 이 환경에 없어 Ghidra를 직접 썼다. `.clip`을 읽는 코드 경로(`Layer` 표 열 이름의 정적 초기화, `LayerEffectInfo` 읽기·쓰기 함수, `Layer` 객체 생성자)만 보았고 라이선스·인증·통신 코드는 보지 않았다. 디컴파일한 코드는 저장소에 옮기지 않았고 사실(배치·기본값)만 함수 주소와 함께 적었다(2절 R1). 1~8차 개정의 서술은 다음과 같다: 그때까지는 REA(`reverse-engineer-anything`)를 실행하지 않았고, CELSYS 바이너리(Clip Studio Paint)를 실행·디컴파일·분석하지 않았으며, 제3자 코드를 내려받아 실행하지도 않았다. 구현자가 한 일은 공개 저장소의 **명세 문서를 읽은 것**뿐이다. 다만 구현을 마친 뒤 독립 검토를 맡긴 에이전트는 명세의 진술을 확인하려고 S1 저장소의 소스 파일 일부도 읽었다(2절 "하지 않은 일"의 정정 참조). 두 번째 독립 검토 에이전트는 허용된 명세 문서(md)만 읽었고 제3자 소스는 열지 않았다. 7차 개정에서는 명세 문서를 원문 마크다운으로 받아(2026-11-29: S1 `docs/spec/`의 01~10장과 `schema-catalog`, S2 `CLIP_FORMAT.md`, S3 `SPEC.md`. 라이선스를 다시 확인했다: S1 MIT, S2 MIT, S3 BSD-2-Clause) 분석 에이전트 여덟이 분야를 나눠 장마다 우리 코드·문서와 대조했다. 그래서 2절의 "웹 조회 도구의 발췌만 읽었다"는 한계는 7차 개정에서 적거나 고친 사실에는 해당하지 않는다. 이때도 제3자 코드는 읽지 않았고, REA·Ghidra를 쓰지 않았으며, CELSYS 바이너리에 손대지 않았다. 분석 에이전트 하나는 이 저장소 자신의 `clip-vector-layer.ts`(다른 팀이 쓴 우리 코드이며 제3자 코드가 아니다)에 명세 배치의 바이트를 넣어 보는 일회용 스크립트를 돌렸다(8절). 클린룸이라고 주장하지 않는 점은 그대로다(2절). 12차 개정은 같은 실행 파일에서 오프스크린 속성의 `InitColor`, 블록 꼬리 절·레코드·초기화, 그라데이션 채움 설정, 단색 채움 설정을 읽고 쓰는 함수를 더 디컴파일했고(2절 R1), 칸의 뜻은 S1 저장소의 검증 기록 V6·V6b(같은 MIT 저장소의 문서)에서 가져왔다. CSP 설치본에 딸린 기본 그라데이션 세트 파일은 스톱 위치의 척도를 확인하려고 값만 훑었다. 15차 개정은 같은 실행 파일을 `llvm-objdump`로 역어셈블해 2값 트레이스 설정의 읽기·쓰기·적용 함수와 레이어 잠금·폴더 접힘 비트를 쓰는 함수를 보았고, 칸의 이름은 설치본의 영어 UI 문자열 표(`Resources/english`)에서 확인했다. 16차 개정은 같은 방법으로 캔버스 픽셀 함수와 단위 변환 표, `Layer` 객체의 오프셋 합산 함수, 레이어 효과의 쓰기 함수와 조회표 함수를 보았고, 수채 경계 칸의 이름은 같은 실행 파일의 브러시 설정 이름 문자열과 맞춰 보았다. 17차 개정은 같은 방법으로 텍스트 서식의 해석·레코드 찾기 함수, 용지 레이어의 그리기 함수, CSP의 DB 틀(PWDB)이 행과 칸을 읽는 함수와 `Layer` 열을 묶는 함수를 보았다. 실행 파일에 정적으로 링크된 SQLite의 함수는 SQLite 공개 소스의 값 형 조회표와 같은 바이트를 찾아 가려냈다. 18차 개정은 같은 방법으로 벡터 곡선 클래스의 형 정보 이름과 구간 계산 함수를 보았다. 19차 개정은 실행 파일의 내보내기 트라이(`LC_DYLD_INFO_ONLY`)에 뿌리에서 닿지 않는 채로 남은 노드를 풀어 C++ 함수 이름 약 18만 6천 개(주소 약 15만 9천 곳)를 되살렸고, 이 이름으로 작은 접근 함수가 읽고 쓰는 객체 칸과 비트를 짝지었다. 이름과 주소, 칸 자리만 적었고 코드는 옮기지 않았다.
- **구현 모듈**: [`chunked-sqlite-container.ts`](../../packages/studio-format-gateway/src/chunked-sqlite-container.ts)(컨테이너, 별도 문서), [`zlib-inflate.ts`](../../packages/studio-format-gateway/src/zlib-inflate.ts)(제한이 있는 zlib 해제), [`chunked-sqlite-blocks.ts`](../../packages/studio-format-gateway/src/chunked-sqlite-blocks.ts)(오프스크린 속성·블록 레코드·픽셀 환원), [`chunked-sqlite-layer-model.ts`](../../packages/studio-format-gateway/src/chunked-sqlite-layer-model.ts)(`Layer` 행 해석·종류 판정·트리 평탄화), [`chunked-sqlite-document-reader.ts`](../../packages/studio-format-gateway/src/chunked-sqlite-document-reader.ts)(주입한 SQLite 판독기로 읽는 표), [`chunked-sqlite-layer-cells.ts`](../../packages/studio-format-gateway/src/chunked-sqlite-layer-cells.ts)(레이어 칸 묶음 조회: 텍스트 칸·벡터 연결 열·색조 보정 설정, 5.2절), [`chunked-sqlite-adjustment.ts`](../../packages/studio-format-gateway/src/chunked-sqlite-adjustment.ts), [`chunked-sqlite-effects.ts`](../../packages/studio-format-gateway/src/chunked-sqlite-effects.ts)(레이어 효과 설정, 9차 개정), [`chunked-sqlite-pixels.ts`](../../packages/studio-format-gateway/src/chunked-sqlite-pixels.ts)(픽셀·마스크 해독과 레이어 넘기기, 11차 개정), [`chunked-sqlite-gradient.ts`](../../packages/studio-format-gateway/src/chunked-sqlite-gradient.ts)(그라데이션·단색 채움 설정, 12차 개정), [`chunked-sqlite-adjustment-parameters.ts`](../../packages/studio-format-gateway/src/chunked-sqlite-adjustment-parameters.ts)(색조 보정 설정의 종류별 값, 13차 개정)(색조 보정 설정의 머리, 3.10절), [`chunked-sqlite-text.ts`](../../packages/studio-format-gateway/src/chunked-sqlite-text.ts)(텍스트·작품 정보 레이어의 글자 묶음, 3.8절), [`chunked-sqlite-vector.ts`](../../packages/studio-format-gateway/src/chunked-sqlite-vector.ts)(벡터 목록의 객체·점, 3.9절), [`chunked-sqlite-document.ts`](../../packages/studio-format-gateway/src/chunked-sqlite-document.ts)(가져오기 진입점), [`chunked-sqlite-document-types.ts`](../../packages/studio-format-gateway/src/chunked-sqlite-document-types.ts)(타입·오류·한도·판독기 인터페이스), [`chunked-sqlite-issues.ts`](../../packages/studio-format-gateway/src/chunked-sqlite-issues.ts)(진단 목록), [`chunked-sqlite-pacing.ts`](../../packages/studio-format-gateway/src/chunked-sqlite-pacing.ts)(이벤트 루프 양보·중단 확인)
- **테스트**(파일별 개수는 2026-12-01 로컬 실행 기준): [`zlib-inflate.test.ts`](../../packages/studio-format-gateway/src/__tests__/zlib-inflate.test.ts) 51, [`zlib-inflate-streams.test.ts`](../../packages/studio-format-gateway/src/__tests__/zlib-inflate-streams.test.ts) 68, [`chunked-sqlite-blocks.test.ts`](../../packages/studio-format-gateway/src/__tests__/chunked-sqlite-blocks.test.ts) 155, [`chunked-sqlite-container.test.ts`](../../packages/studio-format-gateway/src/__tests__/chunked-sqlite-container.test.ts) 61, [`chunked-sqlite-layer-model.test.ts`](../../packages/studio-format-gateway/src/__tests__/chunked-sqlite-layer-model.test.ts) 53, [`chunked-sqlite-document-reader.test.ts`](../../packages/studio-format-gateway/src/__tests__/chunked-sqlite-document-reader.test.ts) 112, [`chunked-sqlite-document.test.ts`](../../packages/studio-format-gateway/src/__tests__/chunked-sqlite-document.test.ts) 152, [`chunked-sqlite-document-structure.test.ts`](../../packages/studio-format-gateway/src/__tests__/chunked-sqlite-document-structure.test.ts) 49, [`chunked-sqlite-document-budget.test.ts`](../../packages/studio-format-gateway/src/__tests__/chunked-sqlite-document-budget.test.ts) 24, [`chunked-sqlite-document-input.test.ts`](../../packages/studio-format-gateway/src/__tests__/chunked-sqlite-document-input.test.ts) 18, [`chunked-sqlite-document-abort.test.ts`](../../packages/studio-format-gateway/src/__tests__/chunked-sqlite-document-abort.test.ts) 8, [`chunked-sqlite-document-unexpected.test.ts`](../../packages/studio-format-gateway/src/__tests__/chunked-sqlite-document-unexpected.test.ts) 3, [`chunked-sqlite-issues.test.ts`](../../packages/studio-format-gateway/src/__tests__/chunked-sqlite-issues.test.ts) 24, [`chunked-sqlite-pacing.test.ts`](../../packages/studio-format-gateway/src/__tests__/chunked-sqlite-pacing.test.ts) 11, [`chunked-sqlite-text.test.ts`](../../packages/studio-format-gateway/src/__tests__/chunked-sqlite-text.test.ts) 27, [`chunked-sqlite-vector.test.ts`](../../packages/studio-format-gateway/src/__tests__/chunked-sqlite-vector.test.ts) 20, [`chunked-sqlite-document-text.test.ts`](../../packages/studio-format-gateway/src/__tests__/chunked-sqlite-document-text.test.ts) 32, [`chunked-sqlite-document-vector.test.ts`](../../packages/studio-format-gateway/src/__tests__/chunked-sqlite-document-vector.test.ts) 26, [`chunked-sqlite-adjustment.test.ts`](../../packages/studio-format-gateway/src/__tests__/chunked-sqlite-adjustment.test.ts) 37, [`chunked-sqlite-effects.test.ts`](../../packages/studio-format-gateway/src/__tests__/chunked-sqlite-effects.test.ts) 26, [`chunked-sqlite-document-expression.test.ts`](../../packages/studio-format-gateway/src/__tests__/chunked-sqlite-document-expression.test.ts) 4, [`chunked-sqlite-document-streaming.test.ts`](../../packages/studio-format-gateway/src/__tests__/chunked-sqlite-document-streaming.test.ts) 10, [`chunked-sqlite-gradient.test.ts`](../../packages/studio-format-gateway/src/__tests__/chunked-sqlite-gradient.test.ts) 31, [`node-sqlite-clip-reader.test.ts`](../../tests/format-gateway/node-sqlite-clip-reader.test.ts) 23(이와 별도로 `DatabaseSync#deserialize`가 없는 Node 22에서만 도는 시험 1), 검사 도구 [`inspect-chunked-document.test.ts`](../../scripts/inspect-chunked-document.test.ts) 27 · [`inspect-chunked-container.test.ts`](../../scripts/inspect-chunked-container.test.ts) 18 · [`inspect-chunked-common.test.ts`](../../scripts/inspect-chunked-common.test.ts) 8(두 도구가 함께 쓰는 출력 안전 장치). `.clip` 사전 점검 변환기의 글꼴 전달과 보정 종류·효과 넘기기는 [`format-compatibility-preflight.test.ts`](../../packages/studio-format-gateway/src/__tests__/format-compatibility-preflight.test.ts)의 시험 둘이 확인한다(이 문서의 개수에 넣지 않았다). 합성 빌더는 [`chunked-sqlite-block-fixtures.ts`](../../tests/corpus/formats/chunked-sqlite-block-fixtures.ts)·[`deflate-writer.ts`](../../tests/corpus/formats/deflate-writer.ts)(DEFLATE를 비트 단위로 직접 쓰는 빌더)·[`chunked-sqlite-document-fixtures.ts`](../../tests/corpus/formats/chunked-sqlite-document-fixtures.ts)·[`chunked-sqlite-document-test-kit.ts`](../../tests/corpus/formats/chunked-sqlite-document-test-kit.ts)·[`chunked-sqlite-text-fixtures.ts`](../../tests/corpus/formats/chunked-sqlite-text-fixtures.ts)(본문·서식 레코드·배열 칸)·[`chunked-sqlite-vector-fixtures.ts`](../../tests/corpus/formats/chunked-sqlite-vector-fixtures.ts)(명세 배치의 벡터 객체·점), 테스트·검사용 `node:sqlite` 판독기는 [`node-sqlite-clip-reader.ts`](../../tests/corpus/formats/node-sqlite-clip-reader.ts), 로컬 실샘플 검사는 [`local-samples-corpus.test.ts`](../../tests/format-gateway/local-samples-corpus.test.ts)
- **관련 문서**: [컨테이너 파서](chunked-sqlite-container-parser-2026-10-29.md)(`CSFCHUNK` 틀, 헤더 필드 순서와 `CHNKHead` 교차 확인), [Krita 문서 읽기 코덱](krita-kra-reader-observed-2026-10-29.md)(같은 방식의 선행 사례. 단 Krita 쪽은 실제 프로그램을 블랙박스로 실행해 검증했고 이 문서의 대상은 그렇지 않다)

---

## 1. 목적과 범위

창작자가 보유한 Clip Studio Paint 문서(`.clip`)에서 캔버스 크기, 레이어 트리와 속성, 래스터 레이어의 픽셀, 레이어 마스크 값, 저장된 미리보기 PNG, 텍스트·작품 정보 레이어의 글자 묶음(본문과 서식 일부), 벡터 목록의 객체와 점을 읽을 수 있게 한다.

- 하는 것: `CSFCHUNK` 컨테이너 검증, 임베디드 SQLite 문서 DB에서 `Canvas`·`Layer`·`Mipmap`·`MipmapInfo`·`Offscreen`·`VectorObjectList`·`CanvasPreview` 읽기, 레이어 트리 평탄화(순환·끊긴 연결·깊이 방어), 레이어 종류 판정, 래스터·화상 소재·3D 레이어와 레이어 마스크의 블록 해독(zlib)과 RGBA8(직선 알파) 환원, 텍스트 열 넷의 글자 묶음 해석(3.8절, 7차 개정), `VectorObjectList.VectorData`가 가리키는 외부 블록의 벡터 객체·점 해석(3.9절, 7차 개정), 읽지 못한 항목의 진단.
- 하지 않는 것: 레이어 합성과 블렌드 모드 계산, **글자 조판과 그리기**(글꼴로 글자를 놓는 일, CSP가 그려 둔 글자 이미지를 붙이는 일), **벡터 획·말풍선 그리기**(브러시 엔진), 그라데이션·단색 채움의 그리기(설정은 `gradient`로 읽는다, 12차 개정)와 3D·화상 소재 레이어의 편집 정보 해석, 색조 보정 설정의 해석과 적용(종류와 설정 바이트만 싣는다), 뜻을 모르는 서식 레코드와 벡터 점의 나머지 값 해석, **텍스트·벡터·채움 레이어의 저장 픽셀 읽기**(3.3절 정책), 컷 틀 폴더의 마스크(칸 모양은 벡터 목록으로 읽지만 마스크로 만들지 않는다), 마스크를 레이어 알파에 적용하는 일, 16비트·CMYK 오프스크린, 애니메이션 타임라인, 작품 파일(`.cmc`), 썸네일, 레이어 효과의 적용(종류·켜짐과 테두리 설정을 싣는다(9차 개정), 톤 설정도 싣는다(12차 개정)), ICC 색 변환, **쓰기**.
- SQLite를 번들하지 않는다. 호출자가 `openSqlite`로 읽기 전용 판독기를 넘긴다(이 저장소에서 쓰는 판독기는 시험과 검사 도구의 `node:sqlite`뿐이다). **앱에 연결하는 일은 이 변경에 없다(범위 밖).** 연결할 때는 출처·라이선스 운용에 대한 소유자·법무 확인과 `AGENTS.md` 5절의 앱 경계·패키지 구조 검증(`pnpm validate:architecture`)이 필요하고, 운영 배포는 `AGENTS.md` 8절과 `DEPLOY.md`의 정책을 따른다.

---

## 2. 출처와 이용 조건

| 기호 | 자료 | 이용 조건 | 이 변경에서 한 일 |
| --- | --- | --- | --- |
| S1 | `nanikasheila/CLIP_STUDIO_PAINT_Format`의 `docs/spec/`(장 목록 README, `01-container` ~ `10-spread`, `schema-catalog`) | MIT(2026-11-29 다시 확인) | 명세 문서를 읽고 **필드 위치·값의 의미·규칙이라는 사실만** 자체 표현으로 구현했다. 문서의 문장, 표, 코드를 복사하지 않았다. 저자는 실제 파일(`.clip` 719개·`.cmc` 42개)과 CSP로 만든 시험 파일로 대조했다고 적었고 항목마다 확신 수준(확인됨/추측/미해명)을 표시했다. 합성 모드 표는 저자가 CSP와 대조했다고 적었다. 6차 개정까지는 01~04장과 `schema-catalog`를 읽었고 7차 개정에서 05~10장을 더해 모든 장을 원문으로 대조했다. 12차 개정에서 같은 저장소의 검증 기록 `docs/validation/V6-made-files.md`(4·6장)와 `V6b-generated-layers.md`(문서만)를 더 읽어 톤 효과 칸과 그라데이션 칸의 뜻을 가져왔다. |
| S2 | `wamsoft/clipparse`의 `docs/CLIP_FORMAT.md` | MIT(2026-11-29 다시 확인) | 같은 방식으로 사실만 구현했다. 저자는 실제 파일 4개(블록 164,562개)로 측정했다고 적었고 항목마다 `[실측]`/`[추정]`을 표시했다. §6은 다른 도구(clip-tools)의 해석을 다시 확인하지 않고 옮겼다고 스스로 표시한 절이다(4절). |
| S3 | `Inochi2D/clip-d`의 `SPEC.md` | BSD-2-Clause(저장소의 `COPYING`으로 2026-10-30 확인, 2026-11-29 다시 확인. `SPEC.md`·README에는 라이선스 표기가 없다) | 컨테이너 틀(빅엔디언, 청크 머리 8바이트, 파일 머리의 두 필드 순서, 청크 순서)과 `CHNKExta`가 zlib으로 압축된 이미지·레이어 데이터라는 것만 적은 문서. `CHNKHead`는 "아직 모른다"고 적었다. 컨테이너 문서에서 쓴다. |
| R0 | CELSYS 공식 다운로드 페이지(`clipstudio.net/en/dl/`)의 샘플 묶음 19개(`vd.clipstudio.net/clipcontent/sample/*.zip`): `.clip` 26개, `.cmc` 3개 | CELSYS가 CSP 사용자에게 배포하는 학습용 샘플. 저장소에 넣지 않고 컨테이너 안에서만 열었다 | 9차 개정에서 가져오기 전체를 돌려 결과를 집계했고(7.1절), 1비트 배치·`Parameter`의 알파 행 바이트 수·`LayerVisibility` 값 분포·`LayerEffectInfo` 배치를 실측했다. 이름·픽셀·바이트는 문서와 시험에 옮기지 않았다(시험의 BLOB은 관찰한 배치대로 새 값으로 만들었다) |
| R1 | CLIP STUDIO PAINT 5.1.5 맥 판(`CSP_515m_app.pkg`, CELSYS 공식 배포)의 실행 파일 x86_64 조각 | 사용자 소유자 요청에 따른 상호운용 목적의 정적 분석(사용자는 정품 사용자다). 법적 판단은 2절 끝의 단서와 같다 | 9차 개정에서 Ghidra 12.2로 함수 몇 개만 디컴파일했다: `Layer` 표 열 이름 정적 초기화(0x10280342a), 효과 키 정적 초기화(0x1027f0730), `LayerEffectInfo` 읽기(0x1027e4028)·쓰기(0x1027e5184), `Layer` 객체 생성자(0x1027c4b3a). 12차 개정에서 더 본 함수: `InitColor` 읽기(0x1039fac2c)·쓰기(0x1039fa8d6), 블록 초기화(0x1039f28e2)와 그 호출부(0x1039f6bca), 초기 알파 값(0x1039f312c), 블록 꼬리 절 읽기(0x1039f8dc6. `BlockStatus` 0x1039f8e52, `BlockCheckSum` 0x1039f8ef6)와 블록 불러오기(0x1039f8bc8), 블록 레코드 읽기(0x103a1133e)·쓰기(0x103a110fa)와 체크섬 계산(0x103a419a8, zlib `adler32`), `GradationFillInfo` 읽기(0x1027a6f30)와 키 초기화(0x1027aa00c), `GradationData` 해석(0x1027a5ad2)·쓰기(0x1027a570c), `MonochromeFillInfo` 읽기(0x102852478)·쓰기(0x10285270c). 13차 개정에서 더 본 함수: `FilterLayerInfo` 해석(0x102771610)과 종류별 객체 만들기(0x10277104c, 종류 1~12), 종류별 설정 읽기(1 0x10277201f, 2 0x1022cfe48·기록 0x1022cfdfb, 3 0x1022d0282·기록 0x1022d0233, 4 0x102772085, 5 0x102772162, 6 0x1027721ed, 7 0x10277220d, 8 0x102772244, 9 0x1027723c9, 10 0x10277272e, 11 0x102772740, 12 0x1027734ac)와 기본값 함수, `LayerVisibility` 비트 2를 꺼내는 함수(0x1027c80f4). 14차 개정에서 더 본 함수: 레벨·커브의 준비(0x1027663f4·0x102766976)와 조회표 만들기(0x1027664ba·0x102766a3c), 적용(0x1027664b0·0x102766a32)과 픽셀 함수(0x1027699f6). CSP를 실행하지 않았고 패킹·암호화는 없었으며 보호 장치를 우회하지 않았다. 디컴파일 결과는 컨테이너 안 임시 폴더에만 두고 저장소에 옮기지 않았다 |

**하지 않은 일(투명성)**

- (1~8차 개정) CSP 또는 CELSYS 바이너리를 실행·디컴파일·분석하지 않았다. REA(`reverse-engineer-anything`)와 Ghidra를 사용하지 않았다. 9차 개정은 R1의 범위에서 정적 분석을 했다(CSP 실행은 여전히 하지 않았다).
- 구현자는 제3자 저장소의 코드를 읽지도 가져오지도 실행하지도 않았다. 명세 문서만 읽었다. **정정(2차 개정)**: 구현을 마친 뒤 독립 검토를 맡긴 에이전트(별도 컨텍스트)는 명세의 진술이 맞는지 확인하려고 S1 저장소의 Rust 소스 파일 일부를 읽었다. 읽기만 했고 가져오거나 실행하지 않았으며 구현은 그보다 먼저 작성됐다. 검토 보고서의 지적은 사실(필드 위치·값의 의미·대소문자)로만 옮겨 반영했고 코드는 옮기지 않았다. 그래도 "제3자 코드를 전혀 보지 않았다"고는 말할 수 없으므로 이 구현을 클린룸이라고 주장하지 않는다(법적 결론도 아니다). 7차 개정의 분석 에이전트도 제3자 코드를 읽지 않았다. 그중 하나는 이 저장소의 `clip-vector-layer.ts`(다른 팀이 쓴 우리 코드)에 명세 배치의 바이트를 넣어 보는 일회용 스크립트를 돌렸다(결과는 8절).
- (1~8차 개정) 실제 `.clip` 파일을 입수하거나 열어 보지 않았다. 아래 "일치"는 **독립된 문서가 같게 적었다**는 뜻이지 우리가 확인했다는 뜻이 아니다. 9차 개정에서 R0로 맞춰 본 항목은 "R0 실측"으로, R1로 알아낸 항목은 "R1"로 따로 적었다.
- **6차 개정까지는 명세 문서를 웹 조회 도구의 발췌와 요약을 거쳐 읽었다.** 문서 전문을 한 줄씩 대조한 것이 아니다. 그래서 그때 적은 "S2는 적지 않았다" 같은 표현은 "내가 읽은 범위에서 확인하지 못했다"는 뜻이었다(7차 개정에서 원문으로 다시 봤다, 아래). **이 한계가 실제 오류를 만들었다**: 두 번째 독립 검토(2026-10-30)는 출처 귀속 오류를 여섯 건 찾았다(컷 틀 폴더가 S1 전용인데 S2로 적음, 외부 청크 부재 처리와 `CanvasDefaultColorTypeIndex`·`CanvasChannelBytes`가 "한쪽만"이 아니라 일치였음, 텍스트·벡터 정책이 S1의 서술과 반대 방향인데 어긋남 목록에 없었음, 0.5% 허용 오차의 출처 오인, `Attribute` 값 배치의 "일치" 과장). 구현자가 해당 문서를 다시 발췌해 확인했고(2026-10-30) 아래 표와 소스 주석을 바로잡았다. **7차 개정(2026-11-29)에서는 원문 마크다운을 받아(맨 위 "분석 도구") 분석 에이전트들이 3·4절의 행을 장마다 원문과 대조했다.** 이 대조가 앞선 판의 귀속 오류를 더 찾았다: 벡터 저장 픽셀을 "S1과 S2가 어긋남"으로 적은 것(벡터는 두 명세가 같은 방향을 적었다. 텍스트를 같은 갈래로 묶은 것은 7차 개정의 잘못이라 병합 뒤 검토로 되돌렸다, 3.3·4절), 두 명세가 함께 적은 규칙(없는 표·열, 용지의 데이터 없음, `Parameter` 값)을 한쪽 출처로 적은 것, S1만 적은 zlib 수준을 "일치"에 넣은 것, S3이 적지 않은 청크 길이 필드·SQLite 본문을 S3에 돌린 것(컨테이너 문서). 고친 행에는 "7차 개정이 정정"을 붙였다. 고치지 않은 행은 대조에서 어긋남이 나오지 않은 행이다.
- 법적 결론이 아니다. "사실만 자체 표현으로 옮긴다"는 운용이 충분한지는 앱에 연결하기 전에 소유자·법무가 확인하는 것이 바람직하다(ADR-0008 §4의 reference-only 운용과 같은 접근).

---

## 3. 근거 수준: 항목별 교차 확인

기호: **일치** = S1과 S2가 같게 적음(독립 출처 둘). **S1만** = S1만 적음(S2에 없음. 6차 개정까지는 "S2에서 확인하지 못함"이었고 7차 개정에서 원문으로 다시 봤다). **S2만** = S2만 적음. **어긋남** = 둘이 다르게 적음. **가정** = 출처가 정하지 못해 구현이 규칙을 골랐음. 컨테이너 항목은 [컨테이너 문서 2.2절](chunked-sqlite-container-parser-2026-10-29.md)에 있다.

### 3.1 SQLite 문서 DB

| 항목 | 구현 | 근거 |
| --- | --- | --- |
| `CHNKSQLi` 본문은 표준 SQLite 3 | 주입한 판독기가 연다 | 일치 |
| `MainId`가 행 식별자이고 연결은 모두 `MainId`를 가리키며 0은 "없음" | 연결 값 0 = 끝 | S1(`02-database`). S2의 연결 목록 서술과 같음 |
| 없는 표·열은 "값 없음"이지 오류가 아니다 | 필수 열(아래)만 요구하고 나머지는 기본값 | 일치: S1 02(표·열은 처음 필요할 때 만들어진다), S2 §2.1(스키마 판 차이로 표·열이 없을 수 있어 조용히 건너뛰어야 한다). 이유의 설명만 다르다. 7차 개정이 "S1만"을 정정 |
| `ExternalChunk.ExternalID`는 BLOB로 선언됐지만 TEXT로 저장된다 | 외부 ID는 `Offscreen.BlockData`에서 읽고 문자열·BLOB를 모두 받는다(끝의 NUL은 DB 쪽과 컨테이너 쪽 모두 떼고 맞춘다. 5차 개정 전에는 DB 쪽만 뗐다). **`ExternalChunk` 표는 읽지 않는다**: S2는 "실체의 유무는 `ExternalChunk`에 실렸는지로만 판정하라"고 적었으나 이 구현은 컨테이너의 `CHNKExta`가 있는지로 판정한다. 두 판정이 어긋나는 파일(표에는 있는데 청크가 없음)은 조용히 투명하게 읽히므로 실샘플 검증 항목이다(7절) | 일치(S2도 같은 점을 적음). 판정 방식은 구현의 선택 |
| `Offscreen.BlockData`가 가리키는 데이터 청크가 컨테이너에 없으면 그 오프스크린은 **저장된 데이터가 없는 것**이다. 블록 크기(`BlockSize`)는 데이터 유무를 알려 주지 않는다 | 모든 블록이 초기 색을 따른다(`clip-offscreen-external-absent` 경고). 외부 ID가 없는 오프스크린도 같다(조용히). 단 컨테이너를 끝까지 읽지 못했거나, 마지막 청크 뒤에 읽지 않은 바이트가 남았거나(`clip-trailing-bytes`, 5차 개정), 공개 명세에 없는 종류의 청크가 있거나(`clip-chunk-type-unknown`, 6차 개정), 해석하지 못한 외부 블록이 있으면 청크가 사라졌을 수 있어 단정하지 않고 `clip-offscreen-external-missing`으로 실패시킨다. `BlockData`가 글자·BLOB가 아닌 숫자면 데이터 없음으로 읽지 않고 `clip-offscreen-external-invalid`로 실패시킨다(5차 개정). 벡터 목록의 `VectorData`도 같은 규칙이다(3.9절) | 일치: S2(측정한 파일에서 확인)와 S1 `01-container`("열이 외부 ID를 가리켜도 그 청크가 없는 경우가 있고 읽는 쪽은 '데이터 없음'으로 취급한다"). 3차 개정이 "S2만"을 정정. 단 S2는 다른 도구의 보고로 "CSP가 저장할 때 부모 그룹의 캐시에 구워 넣고 비운" 경우도 적었다(S2 표본에서는 재현하지 못함, 4절. 7차 개정이 보충) |
| 외부 ID의 16진 글자 대소문자 | DB의 ID(`Offscreen.BlockData`, 7차 개정부터 `VectorObjectList.VectorData`도)와 컨테이너의 ID를 **소문자로 맞춰** 비교한다. 대소문자만 달라 짝을 못 찾으면 모든 래스터 레이어가 조용히 투명해지기 때문이다. 대소문자만 다른 두 청크 ID는 같은 ID로 보고(`clip-external-duplicate-id`) 처음 것만 쓴다. 결과의 `layer.storedBlocks`(마스크는 `mask.storedBlocks`)는 실제로 푼 블록 수라서 전부 0이면 이 대조를 의심한다 | S2: `extrnlid` + 32자리 **대문자** 16진(§2.2.1). S1: 대소문자를 적지 않음. 두 곳(DB·청크)이 같은 글자를 쓴다는 근거는 없다 → 가정 |
| 열 이름 | `Canvas`: `MainId` `CanvasUnit` `CanvasWidth` `CanvasHeight` `CanvasResolution` `CanvasRootFolder` (필수), `CanvasDefaultColorTypeIndex` `CanvasChannelBytes` (선택). `Layer`: 필수는 `MainId` `LayerFirstChildIndex` `LayerNextIndex`, 읽는 열은 `CLIP_LAYER_COLUMNS`(37개; 이름·UUID는 판독기가 BLOB도 TEXT도 앞 4,096바이트만 가져오게 요청하고, `TextLayerString` `GradationFillInfo` `FilterLayerInfo` `ResizableImageInfo`는 바이트 길이만 묻고, 나머지 31개는 정수 열이라 수만 받는다. 벡터 연결 열 셋 `VectorNormalStrokeIndex` `VectorNormalFillIndex` `VectorNormalBalloonIndex`(3.9절)와 레이어 효과 표지 `LayerEffectAttached`(3.10절)도 여기 들어 레이어 행과 함께 읽는다)와 행 ID(`_PW_ID`)·`CanvasId`다(5.2절). 텍스트 열 넷은 텍스트·작품 정보 레이어에서만(3.8절), `FilterLayerInfo`의 값은 색조 보정 레이어에서만(3.10절) 따로 읽는다. `Mipmap`: `MainId` `BaseMipmapInfo`. `MipmapInfo`: `MainId` `Offscreen` `ThisScale`. `Offscreen`: `MainId` `Attribute`(1 MiB까지, BLOB만) `BlockData`(4,096바이트까지). `VectorObjectList`: `LayerId`(종류 판정), `MainId` `LayerId` `VectorData`(4,096바이트까지, 3.9절). `CanvasPreview`: `ImageData` | S1의 `schema-catalog`. S2는 `Layer`·`Mipmap` 계열의 이름을 적었고 `Canvas`의 크기 열 이름은 적지 않았다. `ResizableImageInfo`가 BLOB 열이라는 점은 독립 검토가 바로잡았다. `VectorNormal*Index` 셋은 `VectorObjectList.MainId`를 가리키는 **정수** 연결 열이다(S1 스키마 목록, 확인됨. BLOB인 것은 접미사 없는 옛 열 `VectorNormalStroke` 등이다. 앞선 판의 5.2절은 이 열을 BLOB 열로 잘못 적었다. 7차 개정이 정정) |

### 3.2 캔버스

| 항목 | 구현 | 근거 |
| --- | --- | --- |
| `CanvasRootFolder` = 루트 `Layer.MainId` | 트리 순회의 시작 | 일치 |
| 단위 코드 0 px, 2 mm는 S1이 확인된 값으로 적었고 **1 cm, 3 inch, 5 pt는 S1이 추측으로 표시했다** | **16차 개정(R1)**: CSP의 단위 변환 함수(0x102448888)가 쓰는 표(1인치당 단위 수)대로 0 px, 1 cm(2.54), 2 mm(25.4), 3 inch(1), 4 파이카(6), 5 pt(72), 6 Q(101.6), 7 JIS 포인트(72.28114285714285), 8 디도 포인트(67.57116254322958)를 받는다. 9 이상, 음수, 정수가 아닌 코드는 `database-invalid`다. 4·6·7·8의 이름은 같은 표의 mm 값(4.2333, 0.25, 0.3514, 0.3759)으로 붙였다 | S1(일부 추측) + **R1**. R0의 캔버스 26개는 0·2·3이었다 |
| 픽셀 크기 = `값 × 해상도 / 단위 길이`를 "偶数丸め"한다. 예: 297 mm, 600 dpi → 7016 px | **16차 개정(R1)**: CSP의 캔버스 픽셀 함수(폭 0x1027329aa, 높이 0x1027329ec)대로 `값 × dpi / (1인치당 단위 수)`를 이 순서로 계산하고, 0 이상이면 0.50000001을 더해(음수면 빼서) 0 쪽으로 자른다(`roundClipCanvasPixel`). 곧 사사오입(S1 07)이고 x.49999999 이상도 올린다. 15차 개정까지는 정확히 .5면 짝수 쪽으로 읽었다(S1 03의 偶数丸め). 계산 순서도 CSP와 같게 바꿨다(나누고 곱하면 끝자리가 달라 .5 근처에서 결과가 갈릴 수 있다. 예: 8.593666665819999 mm, 300 dpi는 CSP 순서로 102, 반대 순서로 101). CSP는 읽은 뒤 높이의 단위를 `CanvasUnit`으로 맞추므로 폭과 높이는 같은 단위다 | **R1**. S1 03과 07의 어긋남은 07이 맞다. R0의 캔버스 26개는 두 규칙의 결과가 같았다 |
| 단위 셀이 NULL이면 픽셀(0)로, 해상도 셀이 NULL이면 72 dpi로 읽고 `clip-canvas-resolution-default`로 알린다(19차 개정. 앞선 판은 해상도 없음으로 읽어 픽셀 단위만 받았다) | **19차 개정(R1)**: CSP의 `PWCanvas::LoadGeneralParameter`는 `CanvasUnit`을 폭 단위 칸(0xE8)에, 폭·높이·해상도를 0xE0·0xF0·0x100에 묶고, 생성자는 그 칸들을 0·0·0·72로 채운다. DB 행 읽기는 NULL 칸을 덮지 않으므로(3.3절) NULL은 이 값이 된다. 폭·높이가 NULL이면 0이라 이 구현은 앞선 판처럼 database-invalid로 거부한다 | R1 |
| `CanvasChannelBytes`는 8비트 채널이면 1, `CanvasDefaultColorTypeIndex`는 0 컬러·1 회색·2 단색 | 값을 그대로 노출만 하고 해석에 쓰지 않는다 | 일치: S1, 그리고 S2 §3.2.1(`CanvasDefaultColorTypeIndex` 0 컬러·1 회색·2 단색)·§7(`CanvasChannelBytes`가 모든 표본에서 1. 단 S2는 의미를 미확정으로 표시). 3차 개정이 "S1만"을 정정 |

크기 환산을 직접 검증할 방법: 같은 문서에서 캔버스 전체를 덮는 래스터 레이어의 오프스크린 크기와 환산 결과를 대조한다(7절의 `extentEqualsCanvas`). 단 S1 10은 레이어 렌더 오프스크린 가운데 루트 폴더만 캔버스와 같은 크기이고 나머지 레이어는 256의 배수로 올린 크기라고 적었다. S2가 측정한 파일(test000)의 레이어 100% 오프스크린은 1400×700으로 256의 배수가 아니다(4절, 7차 개정이 보충). 그래서 전면 레이어의 크기는 환산 결과와 같거나(S2) 환산 결과를 256의 배수로 올린 값과 같다(S1 10). 가장 곧은 대조 대상은 루트 폴더 100% 오프스크린의 `Attribute` 크기인데 지금의 검사 도구는 이 값을 내지 않는다(8절).

### 3.3 레이어 트리와 속성

| 항목 | 구현 | 근거 |
| --- | --- | --- |
| 트리는 `LayerFirstChildIndex`(첫 자식) + `LayerNextIndex`(다음 형제)의 연결 목록이고 0으로 끝난다. 형제는 **아래에서 위** 순서(첫 자식이 가장 아래) | 결과는 같은 폴더 안에서 위쪽이 먼저 오는 깊이 우선 순서 | 일치 |
| `LayerType` 256 = 루트, 1584 = 용지 | 루트는 결과에 넣지 않는다 | 일치 |
| `LayerType` 비트 0 = 래스터, 4096(비트 12) = 색조 보정 | 종류 판정에 쓴다 | 일치 (S2: 1 래스터, 2 = 마스크, 4096 필터, 4098 보정) |
| `LayerType` 비트 1(2) = 레이어 마스크가 있다는 표지. 마스크를 붙이면 폴더·벡터는 2, 래스터는 3이 되고, 읽을 때는 이 비트를 떼고 종류를 정한다 | 값을 비교하기 전에 비트 1을 뗀다(7차 개정. 앞선 판은 값을 그대로 비교해 마스크가 붙은 빈 벡터 레이어(2)를 `other`로, 비트 1이 선 1586·802를 용지·작품 정보가 아닌 것으로 판정했다) | 비트의 뜻은 일치(S2: 2 = 마스크 있음). 떼고 판정한다는 규칙과 2·3이라는 값은 S1만(03 마스크 절, CSP로 만든 마스크로 확인) |
| `LayerType` 800 = 작품 정보 | `story-info`. 글자 묶음은 텍스트 레이어와 같이 `text`로 읽는다(3.8절, 7차 개정) | S1만 |
| `LayerType` 512 = 2D 카메라 폴더 | 따로 가르지 않는다: 폴더 비트가 있으면 일반 폴더로 읽는다(폴더가 아닌 512는 다른 표지가 없으면 `other`). 카메라 변형은 정지 화면 범위 밖이라 적용하지 않는다 | 일치(S1 08, S2 §2.2). 7차 개정이 보충 |
| `LayerFolder` 비트 0 = 폴더 | 폴더 판정 | 일치 |
| `LayerOpacity` 0~256 (256 = 100%) | `opacity = clamp(raw / 256, 0, 1)`, 원본도 노출 | 일치 |
| `LayerClip` ≠ 0이면 아래 레이어에 클리핑 | `clipToBelow`. 19차 개정부터 CSP의 `IsBelowClip`처럼 비트 0만 본다(R0의 값은 0·1뿐이라 결과는 같다) | 일치(명세). 비트 0만 보는 것은 R1 |
| `LayerComposite` 값 → 모드 | 29개 값을 ID로 옮긴다(`normal` `multiply` … `pass-through` `divide`). 모르는 값은 `null` + 원본 | 일치: S2 §9의 표도 29개 값이 같다(독립 검토가 대조). S1은 저자가 CSP와 대조했다고 적음 |
| `LayerLock` 비트 0 = 편집 잠금, 비트 4 = 투명 픽셀 잠금, 비트 5 = 위치 잠금, 비트 6 = 화상 픽셀 잠금(19차 개정) | `editLocked` `transparencyLocked` `positionLocked` `imageLocked` + 원본 `lockRaw`(나머지 비트는 해석하지 않음). 앞선 판의 `locked`(0이 아니면 잠김)는 비트를 구분하지 못해 없앴다 | 뜻은 S2만(S1은 비트 의미를 적지 않음). **13차 개정(R1·R0)**: CSP는 이 열을 `Layer` 객체의 한 칸(0x194)에 묶고 비트 0·4·5·6을 저마다의 함수로 읽고 쓴다(비트 0은 레이어를 그릴 수 있는지 정하는 함수 0x1027c541c도 본다). R0의 값은 0이 3,245개, 16(비트 4)이 72개, 1(비트 0)이 6개였고 비트 5·6은 없었다. **15차 개정(R1, 추정)**: 잠금을 바꾸는 명령(0x1004602d6)은 받은 구조체의 칸 0x18·0x1C·0x20·0x24를 차례로 비트 0·4·5·6의 설정 함수에 넘기고, CSP의 UI 문자열도 같은 순서로 "Lock Layer", "Lock transparent pixels", "Lock Image Pixels", "Lock Position"이다. 그래서 비트 5는 화상 픽셀 잠금, 비트 6은 위치 잠금으로 보인다(비트 5를 읽는 함수 28곳, 비트 6은 10곳). 근거가 순서뿐이라 확정하지 않고 원본 값만 실었다. **19차 개정(R1, 확정)**: 실행 파일의 내보내기 이름 표(2절)에 남은 `PWLayer` 접근 함수 이름으로 비트 5는 `IsMoveLocked`·`SetMoveLock`(위치 잠금), 비트 6은 `IsImageLocked`·`SetImageLock`(화상 픽셀 잠금)이다. 15차 개정의 추정은 거꾸로였다. 비트 4는 `IsAlphaLocked`·`SetAlphaLock`, 비트 0은 `IsLockedThis`가 본다 |
| `LayerMasking`·`LayerSelect`·`LayerType`의 비트(19차 개정, R1 이름 표) | 읽지 않는다 | `LayerMasking`(객체 0x19C): 비트 0 `IsInnerMask`, 비트 1 `IsShowMaskArea`(마스크 범위 표시), 비트 4 `IsCannotRemoveMask`, 비트 5 `IsCannotApplyMask`, 비트 6 `IsLinkRulerMask`. `LayerSelect`(0x18C): 비트 0 선택, 비트 1 마스크 선택, 비트 2 자 선택, 비트 8 `IsLinkMoveLayerMask`, 비트 9 `IsLinkMoveRuler`. `LayerType`(0x180): 비트 9가 켜지면 레이어 마스크를, 비트 13이 켜지면 자를 붙일 수 없다(`IsCapableLayerMask`·`IsCapableRuler`가 그 비트가 꺼졌는지 본다). R0의 값은 `LayerMasking` 0·1·2·32·33·114, `LayerSelect` 0·1·2·256·257·258·512·768·770이었다 |
| 레이어 종류 판정 순서 | (비트 1을 뗀 `LayerType`으로) 용지 → 작품 정보 → 폴더(`ComicFrameLineMipmap`이 있으면 **컷 틀 폴더** `frame-folder`) → 텍스트(`TextLayerString`) → 채움(`GradationFillInfo`) → 보정(`FilterLayerInfo` 또는 비트 12) → 3D(`FirstLayerObject`) → 화상 소재(`ResizableImageInfo`) → 벡터(`VectorObjectList`에 든 레이어) → 래스터(비트 0) → 그린 것이 없는 벡터(`LayerType` 0 + `VectorNormalStrokeIndex`가 NULL이 아님) → 그 밖(`other`). 표지 열이 "있다"는 기준(BLOB는 길이 > 0, 정수는 > 0)은 구현의 가정이다(S1은 NULL이 아니면 그 종류라고만 적음). `VectorNormalStrokeIndex`는 0도 "있음"으로 보는데, S1 02는 연결 값 0을 "없음"으로 적었고 03은 "열이 있다"고만 적어 0의 취급은 가정이다. `other`는 7차 개정부터 `clip-layer-kind-unknown`으로 알린다(판정 표 어디에도 맞지 않았다는 뜻이라 의도된 미지원 목록에 넣지 않는다. S1 코퍼스에서 이 행은 0개다) | 순서는 S1만(저자 코퍼스의 분포 표 포함). 컷 틀 폴더 표지(`ComicFrameLineMipmap`)도 **S1만**이다(S2는 컷 틀 폴더를 서술하지 않음. 3차 개정이 "S2"를 정정) |
| 종류별 픽셀 읽기 정책 | 래스터·화상 소재·3D는 저장된 픽셀을 읽는다(화상 소재·3D는 `clip-layer-cache-only`로 "편집 정보를 해석하지 않고 렌더 캐시만 읽는다"고 알림. S1은 화상 소재의 렌더 캐시가 저장되지 않은 경우가 많다고 적어 빈 버퍼로 읽히는 일이 잦을 수 있다). **텍스트·벡터·채움 레이어는 저장 픽셀이 있어도 읽지 않고** `clip-layer-kind-not-rendered`로 알린다. 대신 텍스트는 글자 묶음을 `text`로(3.8절), 벡터 목록이 있는 레이어는 객체를 `vector`로(3.9절) 읽되 그리지 않는다. 보정·작품 정보·`other`도 픽셀을 읽지 않는다 | **벡터: 일치** — 벡터 레이어는 보통 화소를 저장하지 않고 CSP가 열 때 `VectorData`로 다시 그린다(S1 05 첫머리, S2 §2.3: 측정한 벡터 레이어에는 썸네일뿐). **텍스트** — CSP가 그린 글자 이미지가 묶음마다 외접 사각형 크기(S1 06은 1 px 크다고 적음)의 오프스크린에 있다는 것은 일치(S1 03·06, S2 §2.3). 그 오프스크린을 서식 레코드 50이 가리킨다는 것은 S1만이다(S2는 외래 키 열이 없어 `Offscreen.LayerId`로만 찾는다고 적었다. 둘은 양립한다). 캔버스 전면 래스터가 없다는 것은 **S2만**이다(§2.3, 표본 `text.clip`). S1 03·06은 텍스트 레이어에 저장된 화소가 있으면 그것을 쓰고 없을 때만 레코드 50 이미지를 놓는다고 적었다(4절의 어긋남). **채움**: 저장된 화소가 있어도 낡았을 수 있어 쓰지 않는다(S1 03). S1 09는 기본 저장에서는 이 단계에 블록 데이터가 없고, 버전 호환 정보를 저장한 파일(`Canvas.CanvasRenderMipmapForceSaved` = 1)에만 CSP의 렌더가 들어 있다고 적었다. 앞선 판은 이 행을 "텍스트·벡터는 두 출처가 어긋난다"로 적었는데 벡터 쪽은 원문을 줄 단위로 대조하지 않아 생긴 귀속 오류였다(7차 개정이 정정). 7차 개정은 텍스트 쪽도 일치로 바꿨으나 S1 03·06의 "저장된 화소가 있으면 쓴다"를 놓친 잘못이라 병합 뒤 검토로 되돌렸다. 더 앞선 판은 이 레이어들의 캐시를 캔버스 좌표에 붙여 읽었는데 틀린 위치·낡은 내용을 낼 수 있어 바로잡았다 |
| 컷 틀 폴더는 마스크를 저장하지 않는다 | 마스크 연결 값이 있어도 레이어 마스크로 읽지 않고 `clip-layer-frame-mask-not-stored`로 알린다. 칸 모양(폴더의 `VectorNormalBalloonIndex` 목록에 있는 머리 96·종류 0x410 객체)은 7차 개정부터 `vector`로 읽지만 마스크로 만들지는 않는다(칠하는 일이라 범위 밖, 8절) | **S1만**(03). S2에는 컷 틀 폴더 서술이 없다. 3차 개정이 "S2만"을 정정 |
| 레이어 색은 `DrawColorMain{Red,Green,Blue}`의 32비트 값 상위 8비트 | `drawColor` + `drawColorEnabled`(용지의 색도 여기 든다고 S1이 적음) | S1만 |
| 표현색: `LayerColorTypeIndex` 0 컬러, 1 그레이, 2 모노크롬. `LayerColorTypeBlackChecked`·`LayerColorTypeWhiteChecked`는 검정·흰색을 그리는지 | `expressionColor`(모드, 원본 번호, 검정·흰색. 체크 값이 없으면 켜짐으로 본다). 열이 없으면 null(10차 개정) | **R0 실측**: 두 명세는 열 이름만 적었다(S1 목록). 번호의 뜻은 저장 형식과 1:1로 맞았다(컬러는 색 오프스크린, 그레이는 8비트, 모노크롬은 1비트). 레이어 이름은 "Dappled cloud", "Sea urchin flash" 같은 효과선·톤 소재였다 |
| 애니메이션 키프레임 레이어: `LayerType` 0(마스크 비트를 뗀 값), `LayerFolder` 0, `TimeLineLayerKeyFrameEnabled` 1, `TimeLineOriginalMipmap`과 `LayerRenderMipmap`이 있다 | 앞선 판정이 모두 빠지면 `keyframe`. 키프레임은 해석하지 않고 저장된 렌더 캐시만 읽어 `clip-layer-cache-only`로 알린다. 래스터·벡터·폴더에 켜진 키프레임은 종류를 바꾸지 않는다(10차 개정) | **R0 실측**(2개). S1 08은 키프레임 레이어가 `LayerRenderMipmap`을 저장하지 않는다고 적었지만 R0의 두 레이어에는 있었다. 사전 점검에는 래스터로 넘긴다 |
| 정수 열의 값이 없거나 형식이 맞지 않을 때 | 값이 없으면(NULL·없는 열) 기본값(표시 1, 불투명도 256, 나머지 0, 색·연결 열은 null)을 쓴다. 값이 있는데 안전 정수가 아니면 기본값을 쓰고 열마다 세어 `clip-layer-value-invalid`로 한 번 알린다. `LayerVisibility`가 없으면 보임으로 읽고 `clip-layer-visibility-missing`으로 알린다(8차 개정. 그 전에는 둘 다 알리지 않았다) | 기본값은 구현의 선택이었다. S1 02는 참/거짓 값의 NULL을 0과 같다고 적었지만 `LayerVisibility`는 비트 필드라 그 규칙을 따르지 않았다(해석. S1 코퍼스에서는 모든 파일에 값이 있다). **17차 개정(R1)**: CSP의 DB 행 읽기 함수(0x1039d1a15)는 칸마다 읽기 함수(0x1039d3e16)를 부르고, 이 함수는 칸의 SQLite 형이 NULL이면 묶인 변수를 건드리지 않고 돌아온다(형은 SQLite의 `sqlite3_column_type`에 해당하는 함수 0x103a4ab2f로 본다). `Layer` 행의 정수 열은 묶는 함수(0x1027d09a2)가 객체 칸에 바로 묶고 객체 생성자(0x1027c4b3a)가 표시 칸을 1, 불투명도 칸을 256, 나머지 정수 칸을 0으로 채워 두므로 NULL을 읽은 결과는 이 구현의 기본값과 같다. 열이 아예 없을 때는 확인하지 못했다. 값이 있으면 CSP는 칸에 든 형과 상관없이 묶인 변수의 형대로 바꿔 읽는다(정수 칸은 SQLite의 64비트 정수 읽기). 정수가 아닌 값을 기본값으로 읽는 이 구현과 다르지만 CSP는 정수 열에 정수를 쓰므로 정상 파일에서는 일어나지 않는다 |

### 3.4 위치

| 항목 | 구현 | 근거 |
| --- | --- | --- |
| 픽셀의 왼쪽 위 = `LayerOffset + LayerRenderOffscrOffset`. 많은 레이어에서 `LayerRenderOffscrOffset = −LayerOffset`라 픽셀이 캔버스 좌표 그대로다 | 이 합을 쓴다. 원본 여덟 개 값을 `placement`에 남긴다 | S1(확인됨) |
| 마스크의 왼쪽 위 = `LayerOffset + LayerMaskOffset + LayerMaskOffscrOffset` | 이 합을 쓴다 | S1만 |
| **어긋남**: S2는 다른 도구(clip-tools)의 경고를 옮겨 "`DrawToRenderOffscreenType`이 NULL이 아닌 레이어에서는 렌더 오프셋이 이미 래스터에 반영돼 있어 다시 더하면 안 된다"고 적었다(S2 자신의 측정이 아니라고 표시). S1은 그런 규칙을 적지 않았고, 이 열을 포함한 여덟 열이 레이어 종류마다 정해진 값의 묶음(내부 처리 번호로 추정, 값 0~61, 값의 뜻은 미해명)이라고 적었다(03). S1 스키마 목록에서는 이 열이 있는 파일 717개 가운데 715개에 값이 있다(10~61, 7종). 그러면 S2의 규칙은 대부분의 레이어에 걸릴 것으로 보이는데(추론) S1은 합산을 확인됨으로 적었으므로 둘은 함께 맞기 어렵다(7차 개정이 S1 쪽 서술을 보충). 독립 검토도 이 어긋남이 풀리지 않았다고 확인했다 | S1의 합산을 따르고, `DrawToRenderOffscreenType` 원본 값을 `placement.drawToRenderOffscreenType`로 노출한다. **16차 개정에서 R1로 확정했다**: CSP의 `Layer` 객체는 렌더 오프스크린의 원점을 `LayerOffset + LayerRenderOffscrOffset`(0x1027c4a22), 마스크 오프스크린의 원점을 `LayerOffset + LayerMaskOffset + LayerMaskOffscrOffset`(0x1027c4a48)으로 계산하고, 오프스크린과 캔버스 사이의 사각형 변환(0x1027c49ad·0x1027c4a79)도 이 합을 쓴다. `DrawToRenderOffscreenType`은 레이어 종류마다의 읽기 함수가 자기 상수(그라데이션 채움 60 0x1027aa870, 용지 61 0x102853604 등)와 비교해 같으면 그 종류의 그리기 루틴을 등록하는 번호이고(0x102879c6e) 원점 계산에는 쓰지 않는다. R0에서 이 값이 0이 아닌 레이어 351개 가운데 94개는 `LayerOffset`이 0이 아니고 렌더 오프셋이 그 반대 값이어서, S2의 규칙을 따르면 이 레이어들이 레이어 오프셋만큼 어긋난다 | S1 + **R1**·R0로 확정 |

### 3.5 래스터 경로와 오프스크린 속성

| 항목 | 구현 | 근거 |
| --- | --- | --- |
| `Layer.LayerRenderMipmap` → `Mipmap.MainId` → `BaseMipmapInfo` → `MipmapInfo.MainId`(첫 단계) → `MipmapInfo.Offscreen` → `Offscreen.MainId` | 이 순서로 따른다. 마스크는 `LayerLayerMaskMipmap`에서 같은 방식 | 일치 (S2는 `LayerId`·`ThisScale`로 찾지 말고 연결을 따라가라고 경고) |
| 첫 단계가 원본 크기(`ThisScale` 100)이고 아래 단계는 절반씩 | 첫 단계만 읽고(`BaseMipmapInfo`가 가리키는 행. `NextIndex`로 이어진 아래 단계는 쓰지 않는다), 배율이 100에서 절댓값 0.5(=0.5%)를 넘게 벗어나면 읽지 않고 `unsupported`로 알린다(99.5와 100.5는 읽고 그 너머는 읽지 않는다) | 첫 단계가 원본 크기라는 점은 일치. **0.5라는 허용 오차는 구현의 선택**이다(S1의 "0.5% 이내면 단계 화소를 그대로 쓴다"는 문장은 미리보기 배율과 단계 배율을 비교하는 것이라 이 용도의 근거가 아니다. 3차 개정이 "일치"를 정정) |
| 종이(용지) 레이어의 100% 밉맵은 `Offscreen` 행은 있지만 블록 데이터(외부 청크)가 없고, `InitColor`가 불투명이라 전면이 그 색이다 | 용지 레이어는 픽셀을 읽지 않고 `drawColor`만 노출한다 | 일치: S2 §2.3·§3.2(측정한 용지 오프스크린 행에 외부 청크가 없음), S1 09(기본 저장 설정에서 용지·채움·보정 레이어의 100% 단계에는 블록 데이터가 없음)·S1 04(알파 0xFFFFFFFF = 불투명). "흰색"은 S2의 RGBA 묶음 읽기이고 S1은 용지의 색을 `DrawColor` 열에 둔다(03). 예외: `Canvas.CanvasRenderMipmapForceSaved` = 1이면 CSP의 렌더가 저장된다(S1 09만). 앞선 판은 "실체(오프스크린)가 없다, S2만"으로 적었다(7차 개정이 정정) |
| `Offscreen.Attribute` BLOB: 머리 `u32 16` + 세 절 길이, 이어서 `Parameter`·`InitColor`·`BlockSize` 절(각각 `u32 9` + UTF-16BE 이름 + u32 BE 값 열) | `parseClipOffscreenAttribute`. 필드 배치는 `chunked-sqlite-blocks.ts` 머리말. 값 열의 모양은 **S2의 튜플과 길이 산식**을 따른다: `InitColor` = `(20, 초기화 여부, 묶음 RGBA, 추가 값 개수, 채널 수, 추가 값…)`이고 절 길이는 42 + 4 × 추가 값 개수, `BlockSize` = `(12, 블록 수, 채널 수, 블록마다 레코드 길이…)`이고 절 길이는 34 + 4 × 블록 수 | 틀(머리·세 절·이름)은 일치. **값 열은 S2만 세부를 적었다**: S1은 값 개수를 적지 않았고 `BlockSize`를 "개수, 크기들"로, `InitColor`를 "초기화 여부·알파 값·색의 값 10개"로 더 느슨하게 적어(S2의 앞쪽 `12`·채널 수나 `추가 값 개수`·`채널 수`가 없다) 직접 대조할 수 없다. 구현은 S2의 측정 산식에 맞춰 개수를 엄격히 검사하므로 S1의 서술이 글자 그대로 맞다면 모든 오프스크린이 `clip-offscreen-attribute`로 실패한다(조용하지 않다). 실샘플로 확인할 항목(3차 개정이 "일치"를 정정) |
| `Parameter`: 폭, 높이, 가로 블록 수, 세로 블록 수, 채널 순서(0x21 색 / 0x11 회색·1비트 / 0x01 알파), 채널 수, 바이트 코드(색 5, 회색 2, 1비트 1, 알파 1) | 블록 격자가 크기에서 올림해 계산한 값과 같아야 한다 | 일치: S1 04의 표와 S2 §3.1·§3.2.1(실측 네 조합 33/4/5, 17/1/2, 17/1/1, 1/0/1)이 같은 자리·같은 값이다. 이름은 S1이 `VOffscreen` 열 이름, S2가 추정 표시를 단 이름으로 다르다. 올림은 S1이 명시했고 S2의 예(1400×700 → 6×3)와 맞는다. 회색과 1비트는 채널 순서가 같아 바이트 코드로만 갈린다. 7차 개정이 "S1"을 정정. **R0 실측(9차 개정)**: 실제 속성의 `Parameter`는 값이 20개이고 열셋째 값이 블록 알파 평면의 행 바이트 수다(8비트 256, 1비트 32). 알파 한 평면(1/0/1) 마스크는 앞 네 값이 같아도 이 값으로 8비트(해제 후 65,536바이트)와 1비트(8,192바이트)가 갈린다. 구현은 이 값을 `alphaRowBytes`로 읽어 형식을 가른다(값이 13개보다 적으면 8비트로 본다) |
| `InitColor`(12차 개정): 머리 크기(20, 그 칸부터 센다), 초기화 여부, 알파 값, 채널 값 개수, 채널 값 크기(4), 그리고 머리 뒤에 채널 값들 | 데이터 없는 블록의 값. 초기화가 꺼져 있으면 0(투명, 마스크는 가림), 켜져 있으면 알파(마스크) 평면은 알파 값의 상위 바이트, 색·회색 평면은 채널 값(메모리 순서: 색은 B·G·R·X, 회색은 하나)의 상위 바이트다. 채널 값 개수가 채널 수와 다르면 색은 0이다. 1비트 평면은 그 바이트로 채운다(0x00·0xFF가 아니면 8픽셀 무늬). 채널 값은 머리 크기·값 크기 간격으로 읽고 절이 남아도 받는다 | **R1**(읽기 0x1039fac2c. 블록 초기화 0x1039f28e2는 호출부 0x1039f6bca가 초기화가 켜져 있을 때만 부르고, 8비트 평면에는 상위 바이트를 쓴다. 초기 알파 값 함수 0x1039f312c도 같다) + **R0**: 초기화가 켜진 색 오프스크린 431개(밉맵 단계 포함, 전체 24,589개)는 모두 채움·용지·보정 레이어의 것이었고 채널 값은 채움 색(B·G·R 순으로, `GradationFillInfo`의 첫 스톱 R·G·B를 거꾸로 놓은 값)·흰색·0이었다. 래스터 레이어는 모두 꺼져 있었다. 알파 한 평면(마스크 형식) 오프스크린은 켜진 614개가 모두 알파 0xFFFFFFFF였다. **S1의 "알파 값, 색의 값"이 맞고 S2의 RGBA 묶음 해석은 틀렸다.** 11차 개정까지 S2를 따랐지만 R0에서 쓰인 값이 0xFFFFFFFF뿐이라 출력은 같았다(7.1절) |
| 외부 ID로 컨테이너의 `CHNKExta` 외부 블록을 찾는다 | `Offscreen.BlockData`의 ID → 컨테이너 `externalBlocks` | 일치 |

### 3.6 블록 레코드와 픽셀 배치

| 항목 | 구현 | 근거 |
| --- | --- | --- |
| 블록은 256×256, 가로 우선, zlib. CSP는 zlib 수준 1·`windowBits` 15·`memLevel` 9로 압축한다(소재에서 들여온 브러시 끝 이미지만 기본값) | 한 변 256 고정. 해제기는 압축 수준과 무관하다 | 256×256·가로 우선·zlib은 일치. 압축 설정은 S1만(04). 7차 개정이 나눠 적음 |
| 레코드 = 길이 + `BlockDataBeginChunk` + 번호·해제 후 크기·256·256·데이터 있음 + (압축 길이 구간) + `BlockDataEndChunk`. 데이터 없는 레코드 104바이트, 있는 레코드 압축 길이 + 112바이트 | `parseClipBlockRecords` | 일치 |
| **압축 길이 필드만 리틀 엔디언**, 나머지는 빅엔디언 | 같음 | 일치 |
| 색 블록(해제 후 327,680바이트): 알파 평면 65,536바이트 뒤에 BGRA 262,144바이트(넷째 바이트는 쓰지 않음). 직선 알파 | R,G,B 순서로 뒤집어 RGBA8 | 일치 |
| S2는 알파를 "4×4 슈퍼픽셀 64×64 격자로 접어 폭 64 타일 넷으로" 저장한다고 적었다 | 색인식 `((y>>2)·256 + 64·(y&3) + (x>>2))·4 + (x&3)`을 풀면 `y·256 + x`라서 **행 우선 평면과 같은 바이트**다. 테스트가 이 대수 항등식과 S2의 색인으로 배치한 블록의 해독을 모두 확인한다 | 일치(대수적으로 확인) |
| 회색 8비트(해제 후 131,072바이트): 알파 평면 뒤에 회색 평면 | `colorMode: "gray"`, R=G=B | 일치(S2는 clip-tools가 순서를 거꾸로 적었다고 정정: 알파가 먼저) |
| 마스크(해제 후 65,536바이트): 한 평면, 0 = 가림, 255 = 보임 | `mask.values`. 저장되지 않은 블록과 격자 밖은 `InitColor`에서 온 값으로 채운다 | 일치(S2도 한 평면이라고 적음). 저장되지 않은 블록의 값은 S1 안에서 갈릴 수 있다(4절, 7차 개정이 보충) |
| 1비트 단색(해제 후 16,384바이트): 알파 1비트 평면(8,192바이트) 뒤에 값 1비트 평면, 행 32바이트. 색은 `Layer.MonochromeFillInfo`의 흑·백 | 9차 개정부터 읽는다: 바이트 안에서 상위 비트가 왼쪽 픽셀이고, 알파 비트 1은 255, 값 비트 0은 검정·1은 흰색인 회색(`colorMode: "gray"`)으로 펼친다 | 평면 배치는 일치(S1 04, S2 §3.2.1). 비트 순서와 값의 뜻은 두 명세가 적지 않아 **R0 실측**으로 정했다: 1비트 평면 410개에서 바이트 경계의 값 바뀜 비율이 상위 비트 우선이면 바이트 안의 1.5배, 하위 비트 우선이면 12.9배였다. 단색 레이어의 불투명 픽셀 약 1억 489만 개 가운데 90.1%가 값 0이라 선화의 검은 잉크가 0이다. `MonochromeFillInfo`는 R0에서 용지 레이어 25개에만 있었고(단색 레이어에는 없었다) 값은 모두 R·G·B 0과 마지막 값 1이었다. R1(읽기 0x102852478·쓰기 0x10285270c)의 배치는 `u32 전체 길이`, `u32 판`(1), `MonochromeSetting` 절, `i32` R·G·B, `u32` 하나다. 1비트 단색 레이어의 색과 이어지는 근거가 없어 쓰지 않는다(12차 개정이 "단색 레이어의 설정"이라는 앞선 서술을 정정). **19차 개정(R1 이름 표)**: 이 정보의 객체는 `PWMonochromeFillInfo`이고 RGB는 `GetFillColor`·`SetFillColor`(채움 색), 마지막 `u32`는 `IsForPaper`·`SetForPaper`(용지용 표지)다. R0의 값은 "용지용, 채움 색 검정"이고, 용지의 그리기는 채움 색 대신 렌더 오프스크린의 `InitColor`로 칠한다(17차 개정) |
| 1비트 마스크(해제 후 8,192바이트, 알파 행 32바이트): 한 평면 | 9차 개정부터 상위 비트 우선으로 0·255 값으로 펼친다 | **R0 실측만**: 두 명세는 마스크를 8비트 한 평면으로만 적었다. R0의 마스크 오프스크린 가운데 1비트가 있고(블록 2,484개), 앞선 판은 이것을 8비트로 보고 "해제 후 크기 8192가 형식의 65536와 다르다"(`clip-offscreen-stream`)로 읽지 못했다(77건) |
| 렌더 오프스크린이 알파 한 평면(마스크 형식, 8비트 또는 1비트)인 레이어 | 표현색이 그레이·모노크롬이고 검정·흰색 가운데 하나만 켜졌으면 그 색(검정 0, 흰색 255)의 회색 RGBA로 펼친다(`colorMode: "gray"`, 알파는 평면 값). 그 밖에는 형식 불일치(`clip-offscreen-format`)로 남긴다(10차 개정) | **R0 실측 규칙**: 알파 한 평면 렌더는 표현색이 그레이·모노크롬이고 하나만 켜진 레이어 21개에서만 나왔고(그레이 + 검정만은 8비트, 모노크롬은 1비트), 둘 다 켜진 레이어는 회색 평면을 따로 저장했다. 9차 개정까지는 이 15건을 읽지 못했다 |
| `BlockCheckSum`(12차 개정) — 블록마다 `u32le 압축 길이` + zlib 바이트의 Adler-32이고 데이터 없는 블록은 0이다(S1). 꼬리 절은 `BlockStatus` 다음 `BlockCheckSum`이고, 각 절은 이름 뒤에 `u32 머리 크기`(12, 그 칸부터 센다)·`u32 값 수`·`u32 값 크기`(4)와 값들이다 | 검사한다: 값이 0이 아닌 데이터 블록마다 계산해 다르면 CSP처럼 그 블록의 데이터를 버리고(초기 값으로 둔다) 레이어마다 `clip-block-checksum-mismatch`(경고, resource)로 알린다. `BlockStatus`가 없거나 절 모양이 맞지 않으면 검사하지 않는다(CSP도 알리지 않고 검사하지 않는다). 값은 블록 수만큼만 읽고, 검사한 바이트는 작업량에 센다 | **R0**: 데이터 블록 128,895개 모두 S1의 식과 맞았고 데이터 없는 블록 353,970개는 모두 0이었다. **R1**: 레코드 읽기(0x103a1133e)가 값이 0이 아니면 zlib `adler32`(0x103a419a8)로 계산해 비교하고, 다르면 데이터를 버리고 불러오기 결과에 오류 코드를 남긴다(0x1039f8bc8). 꼬리 절 읽기(0x1039f8dc6)는 `BlockStatus`를 읽지 못하면 체크섬도 버린다. `BlockStatus`는 데이터 유무와 1:1이 아니었고(R0: 데이터 있음·상태 0이 13,102개, 데이터 없음·상태 1이 318,034개) CSP는 비트 0이 켜진 블록마다 따로 처리하며 체크섬이 틀린 블록에 이 비트를 켠다. 뜻은 모른다(S2의 "0이면 검사하지 않는다"는 맞다). **19차 개정(R1 이름 표)**: 비트 0이 켜진 블록이 넘어가는 함수(0x103a10ada)는 블록 객체의 캐시 상태 비트(`PWVOffscreenBlock::IsCachedStatus`가 보는 칸 0x14의 비트 28~30)와 그 밖의 상태 칸을 지우고 수정 표시 칸(`IsModified`가 보는 0x30)을 고칠 뿐, 픽셀 데이터(`IsBlockExist`가 보는 칸 0x38)는 건드리지 않는다. 블록의 편집·캐시 상태로 보며 가져오기에는 쓰지 않는다 |

### 3.7 미리보기

`CanvasPreview` 한 행의 `ImageData`가 PNG(전체 레이어를 합성해 줄인 이미지)라는 것은 S1과 S2가 모두 적었다(`ImageType` 1). 구현은 PNG 서명을 확인한 뒤 바이트를 복사해 돌려주고 크기 한도를 넘으면 읽지 않는다. 바이트 길이를 먼저 묻고, 값도 한도까지만 BLOB으로 받는다(PNG는 BLOB이라 TEXT는 옮기지 않는다. 레이어 행 판 검토가 더함: 그 판까지는 길이가 TEXT에서 글자 수라 잘못된 UTF-8 TEXT가 크기 한도를 지나 셀 전체가 왔다. 길이를 바이트로 묻게 한 것은 다섯째 판 검토). 디코드는 하지 않는다. 예외(S1 08, 7차 개정이 보충): 애니메이션 파일의 미리보기에는 화면 표시용인 어니언 스킨이 들어 있을 수 있어 합성 결과와 대조하는 기준으로 쓸 수 없다.

### 3.8 텍스트 글자 묶음 (7차 개정)

텍스트 레이어와 작품 정보 레이어(`LayerType` 800)의 글자 묶음을 `ClipLayer.text`(`{ groups }`)로 읽는다(`chunked-sqlite-text.ts`). 묶음 하나는 말풍선 하나에 든 글자, 또는 말풍선 없는 글자 덩어리다. 글자를 조판하거나 그리지 않고 묶음의 캔버스 위치도 계산하지 않는다(값만 노출한다). S1 06은 이 장의 형식을 확인됨으로 표시했다(S1 코퍼스의 텍스트 레이어 2,401개·레코드 430,335개에서 해석→직렬화가 바이트 일치).

| 항목 | 구현 | 근거 |
| --- | --- | --- |
| 첫 묶음은 `TextLayerString`(본문, UTF-8)과 `TextLayerAttributes`(서식) | 두 칸이 NULL이고 배열에도 묶음이 없으면 묶음 0개. 두 칸이 NULL이어도 배열에 묶음이 있으면 첫 묶음 자리(`groups[0]`)를 빈 본문·서식 없음으로 채운다(묶음의 뜻이 위치로 정해지므로 작품 정보 레이어의 작가명이 작품명 자리로 올라오지 않게. 독립 검토 지적). 본문은 UTF-8로 엄격히 풀고, 안 되면 잘못된 바이트만 대체 문자로 바꾼다. TEXT로 저장된 본문도 받는다(S1 06은 CSP가 본문을 BLOB으로 써야 하고 TEXT로 쓰면 글자가 깨진다고 적었다. 받는 것은 구현의 관대한 선택) | 본문 열과 UTF-8은 일치(S1 06, S2 §6. S2는 그 절을 미검증으로 표시) |
| 둘째 묶음부터는 `TextLayerStringArray`·`TextLayerAttributesArray`에 묶음마다 `u32le 길이` + 내용 | 두 배열을 앞에서부터 짝짓는다. 짝이 없는 본문은 서식 없이, 짝이 없는 서식은 빈 본문으로 넣는다. 두 배열 모두에 묶음이 있는데 수가 다를 때만 `clip-text-group-count-mismatch` | S1만(06: 배열이 있는 133개 레이어로 확인). 작품 정보 레이어는 작품명·화수를 `TextLayerString`에, 작가명을 `TextLayerStringArray`에 둔다(S1만). 그래서 한쪽 배열만 있어도 알리지 않는다 |
| 서식은 리틀 엔디언 `u32 ID, u32 길이, 길이만큼의 바이트`의 열 | BLOB 처음부터 레코드로 읽는다. 머리나 길이가 남은 바이트를 넘으면 거기서 멈추고(`clip-text-attributes-malformed`) 앞의 레코드는 쓴다. 같은 ID가 되풀이되면 처음 것을 쓰고, 모든 레코드의 ID·길이는 `records`에 남긴다 | 레코드 틀(LE 태그·길이·값)은 일치(S1 06, S2 §2.3 실측). BLOB 전체가 레코드라는 점은 S1만이고 S2는 앞에 다른 절이 있다고 적었다(**어긋남**, 4절). **17차 개정(R1)**: CSP의 서식 해석 함수(0x102989bf6)는 레코드를 ID로 하나씩 찾고, 찾기 함수(0x10298bd34)는 BLOB의 처음부터 (`u32` LE ID, `u32` LE 길이, 값)을 길이만큼 건너뛰며 처음 맞는 ID를 쓴다. S1과 이 구현(같은 ID면 처음 것)이 CSP와 같다 |
| 레코드 42 = 외접 사각형 `i32 × 4`(레이어 화소. 레코드 45가 0이 아니면 그 말풍선의 중심 기준) | `bounds` `{left, top, right, bottom}` | ID·형식은 일치(S1 06, S2 §2.3 실측). 값의 순서 x0·y0·x1·y1은 S2만 적었다. 말풍선 중심 기준은 S1만 |
| 레코드 32 = 글꼴 크기 × 100(pt, u32), 45 = 말풍선 번호(u32, 1부터, 0 = 없음. 꼬리를 뺀 말풍선 객체를 목록 순서로 센다), 50 = CSP가 이 묶음을 그린 이미지의 `Offscreen.MainId`(u32, 0이면 CSP가 다시 그린다), 57 = 글꼴(`u16 ?`, `u16 길이`, UTF-8 이름, `u16 길이`, PostScript 이름), 63 = 묶음의 폭·높이(px, `i32 × 2`), 64 = 네 모서리(1/100 px, 글자 기준점에서 잰 `i32 × 8`. 세로쓰기는 기준점이 오른쪽 위) | `fontSizePt`(값 ÷ 100), `balloonIndex`, `renderedOffscreenId`, `fontName`·`fontPostScriptName`, `size`, `cornersCentipixels`(원본 정수 그대로) | S1만(06, 모두 확인됨) |
| 레코드 11(범위별 글꼴 크기)은 추측, `TextLayerAddAttributesV01`은 미해독, `TextLayerType`·`TextLayerVersion`·`TextLayerAttributesVersion`은 값의 뜻이 미해명 | 레코드 11과 뜻을 모르는 레코드는 ID·길이만 남긴다. 나머지 열은 읽지 않는다 | S1만(06의 확신 표시를 따랐다) |
| 레코드 길이 | 길이가 정해진 레코드(32·45·50은 4, 42는 16, 63은 8, 64는 32바이트)는 길이가 다르면 그 값만 null로 두고 `clip-text-record-length-unexpected`. 57은 안쪽 길이 필드가 레코드 밖을 가리킬 때만 null이다(뒤에 남은 바이트는 따지지 않는다) | 길이는 S1의 형식 서술에서 계산했다(가정). **R0(16차 개정)**: 서식 BLOB 70개에서 32·45·50은 4, 42는 16, 63은 8, 64는 32바이트로 모두 같았고, 57은 18~68바이트였다 |
| 캔버스 위치 | 계산하지 않는다(8절). 말풍선 번호를 벡터 객체에 잇지도 않는다. S1의 규칙: 말풍선이 없으면 외접 사각형 + `LayerOffset`, 있으면 그 말풍선 객체 외접 사각형의 중심(내림) + 외접 사각형 + `LayerOffset` | S1만(06: 2파일 14묶음에서 미리보기와 ±2 px) |

**읽는 방법과 한도.** 대상은 종류가 `text`·`story-info`인 레이어다. `Layer`에 있는 텍스트 열만 요청하고(없는 열은 null, 넷 다 없으면 조회하지 않는다) 레이어 16개씩 묶어 묻고, 묶음의 행을 다 푼 뒤 다음 묶음을 묻기 전에 버린다. 칸마다 판독기에 `칸 한도 + 1`을 요청해 넘친 칸을 길이로 알아챈다(5.3절의 `CLIP_TEXT_LIMITS`). 본문 칸이 한도를 넘으면 앞부분만 읽고(끝에서 끊긴 글자는 버린다) `textTruncated`를 세운다. 서식·배열 칸이 한도를 넘거나 BLOB이 아니면 그 칸을 읽지 않는다. 레이어당 묶음 수(첫 묶음 자리 포함)와 묶음당 레코드 수의 한도를 넘는 것도 읽지 않는다. 문서 전체의 글자 수, 레코드 수, 묶음 수(빈 묶음도 센다) 가운데 하나가 `CLIP_TEXT_DOCUMENT_LIMITS`를 넘으면 그 레이어까지 읽고 멈추며, 그 레이어의 경로와 함께 한 번 알린다(뒤의 레이어는 `text`가 null). 레이어는 결과 배열 순서로 읽는다. 7차 개정 병합본은 16개 묶음 안을 `MainId` 순서로 읽어, 멈춘 레이어보다 배열에서 앞의 레이어가 null일 수 있었다(병합 뒤 검토가 정정). 묶음 수·레코드 수 한도는 길이와 내용이 다 있는 묶음·레코드에만 적용하므로, 한도 뒤의 망가진 꼬리는 한도가 아니라 형식 진단(`clip-text-array-malformed`·`clip-text-attributes-malformed`)으로 알린다. 칸은 레이어 속성을 읽은 행에서 그 행의 행 ID(`_PW_ID`)로 읽고 돌아온 행의 `MainId`·행 ID·캔버스를 그 행과 견주므로, 행 ID가 행 ID 별칭인 표(S1 목록의 모든 `.clip`)에서는 되풀이된 `MainId` 행이나 다른 캔버스의 행이 칸 조회에 들지 않는다(`Layer`에 `_PW_ID`가 없는 표와 행 ID가 되풀이된 표에서 읽는 방법과 알리는 경우는 5.2절). 서식·배열 칸이 TEXT면 판독기가 내용을 옮기지 않는다(`textLimit` 0, 5.2절). 문서 글자 수에는 본문과 함께 글꼴 이름(레코드 57의 두 이름)도 센다(수정분 검토: 이름은 어느 문서 한도에도 세지 않아 입력 크기로만 묶였다).

**진단.** 한도 때문에 생긴 진단(`clip-text-truncated` `clip-text-groups-exceeded` `clip-text-records-exceeded` `clip-text-cell-oversized` `clip-text-document-limit`)은 파일이 틀렸다는 뜻이 아니므로 `unsupported`(resource)로, 형식 진단(`clip-text-cell-type-unexpected` `clip-text-array-malformed` `clip-text-attributes-malformed` `clip-text-record-length-unexpected` `clip-text-group-count-mismatch`)은 `warnings`(semantic)로 레이어 경로와 함께 보낸다. 묶음당 레코드 한도는 7차 개정 초안이 형식 진단(`clip-text-attributes-malformed`)으로 `warnings`에 보냈는데, 독립 검토 지적으로 전용 코드 `clip-text-records-exceeded`(resource)로 바꿨다. 판독기가 실패하면 `clip-text-unreadable` 경고만 남기고 그때까지 읽은 묶음으로 가져오기를 계속한다(남은 레이어의 `text`는 null, 중단 신호는 그대로 던진다). `.clip` 사전 점검 변환기(`buildPreflightInputFromClipLayers`)는 묶음의 글꼴 이름을 중복 없이 처음 나온 순서로 `fontFamily`·`fontFamilies`에 넘긴다(PostScript 이름은 같은 글꼴의 다른 이름이라 넣지 않는다).

### 3.9 벡터 목록 (7차 개정)

`VectorObjectList`에 행이 있는 레이어의 벡터 목록을 `ClipLayer.vector`(`{ lists }`)로 읽는다(`chunked-sqlite-vector.ts`). 벡터 레이어의 획뿐 아니라 텍스트 레이어의 말풍선·꼬리, 컷 틀 폴더의 칸 모양도 여기 든다(S1 05·03). 획을 그리지 않는다(S1 05는 CSP의 브러시 엔진이 공개되지 않아 그리기는 근사라고 적었다). S1 05는 형식을 확인됨으로 표시했다(S1 코퍼스의 객체 1,171,055개·점 11,096,846개에서 해석→직렬화가 바이트 일치).

| 항목 | 구현 | 근거 |
| --- | --- | --- |
| `VectorObjectList` 한 행이 목록 하나다. `LayerId`가 레이어, `VectorData`가 외부 청크의 ID | 대상 레이어의 행을 `MainId` 순으로 읽는다(`VectorData`는 4,096바이트까지). 외부 ID는 `Offscreen.BlockData`와 같은 방식으로 풀어 컨테이너의 외부 블록과 소문자로 맞춘다(3.1절) | `VectorData`가 외부 ID 열이라는 점은 일치(S1 01·05, S2 §2.1). 한 행이 목록 하나라는 점은 S1만 |
| `Layer.VectorNormalStrokeIndex`·`VectorNormalFillIndex`·`VectorNormalBalloonIndex` = 획·채움·말풍선 목록의 `VectorObjectList.MainId` | 목록의 `role`(`stroke`·`fill`·`balloon`, 어느 것도 아니면 `other`). 정수만 연결로 보고, 레이어 행과 함께 수만 받도록 요청해(BLOB은 16바이트, 글자는 옮기지 않는다) 잘못 든 큰 글자·BLOB 셀이 올라오지 않게 한다 | S1만(05, 스키마 목록 확인됨) |
| 데이터의 시작: S1 05는 `VectorData`가 `u32 0, u32 객체 길이의 합`으로 시작한다고, S1 04는 픽셀 블록 영역이 `u64 남은 길이`로 시작한다고, S2 §1.4는 `CHNKExta` 머리에 `u64 데이터 길이`가 있다고 적었다 | 셋을 같은 8바이트로 보아(컨테이너 문서 H4) 컨테이너 파서가 이미 뗀 뒤의 데이터를 첫 객체부터 읽는다. 8바이트가 남아 있는 입력(첫 u32가 0이고 둘째 u32가 정확히 나머지 길이)도 받는다. 머리 크기는 0일 수 없어 두 경우가 헷갈리지 않는다 | 같은 필드라는 판단은 세 서술을 맞춘 해석 |
| 객체 머리(빅엔디언): +0 머리 크기, +4 72, +8 점 크기, +12 88, +16 점 수, +20 플래그, +24 외접 사각형 `i32 × 4`(레이어 화소), +40 주 색·+52 보조 색(R·G·B 각 u32의 상위 8비트), +64 불투명도(f64). 머리 뒤에 점이 점 수만큼 온다 | +4·+12가 72·88이 아니거나, 머리 크기가 76·88·92·96이 아니거나, 점 크기가 88·104·120이 아니면 그 객체에서 멈추고(`clip-vector-header-unexpected`) 앞의 객체는 쓴다. 바이트가 모자라면 `clip-vector-data-truncated` | 배치는 S1만(05). 앞 네 값 (88, 72, 점 크기, 88)은 S2 §6도 적었지만 머리 88만 알고 미검증이다(4절) |
| 머리 크기별 +72 뒤: 88(자유 곡선) = `BrushStyle.MainId`(u32)와 브러시 크기(반지름 px, +76 f64), 96(도형) = 도형 종류(+72: 0x130 말풍선, 0x111·0x311 꼬리, 0x410 컷 틀)·브러시 설정 둘(+76·+80)·선 크기(+84 f64). 둘 다 확인됨. 92·76은 추측 | 88·96만 푼다(`brushStyleId`·`brushSize`, `shapeType`·`shapeBrushStyleIds`·`lineSize`). 92·76은 그 칸이 null이다 | S1만(05의 확신 표시를 따랐다) |
| 점(빅엔디언): +0 x·+8 y(f64), +16 구간 외접 사각형, +32 플래그, +36 필압(f32. 뒤의 f32 12개는 추측). 104바이트 점은 +88에 좌표쌍(f64 x·y) 하나, 120바이트 점은 +88·+104에 둘이 더 있다 | x·y·플래그·필압을 열마다 타입 배열 하나(`Float64Array`·`Uint32Array`·`Float32Array`)로 읽고, 104·120바이트 점이면 덧붙은 좌표쌍을 `points.controls`(`Float64Array`, 점마다 실수 둘 또는 넷)에 싣는다(18차 개정). 다음 점은 점 크기만큼 건너뛴 곳에서 읽는다 | 앞 40바이트는 S1만. **18차 개정(R1·R0)**: 덧붙은 좌표쌍은 점 i에서 다음 점(닫힌 모양의 마지막 점이면 첫 점)으로 가는 구간의 베지에 조종점이다. CSP의 구간 계산 함수(0x1029ddad8)는 2차 베지에면 구간에서 조종점 하나를, 3차면 둘(0번·1번)을 꺼내 쓴다. R0의 2차 베지에 객체 53개에서 조종점은 닫힌 말풍선의 286구간 모두, 열린 획의 116구간 가운데 107구간에서 앞 구간보다 이 구간에 가까웠고, 3차 베지에 100구간은 모두 첫 조종점이 구간 시작점에 더 가까웠다. 열린 획 29개의 마지막 점 조종점은 모두 0이었고 닫힌 말풍선 36개의 마지막 점에는 첫 점으로 돌아가는 구간의 값이 있었다. S1이 뜻 모를 둘째 좌표쌍으로 적은 것과 S2 §6의 "CURVE 16B·BEZIER 32B"가 이것이다 |
| 좌표는 레이어 화소이고 캔버스 위치는 `LayerOffsetX/Y`를 더한 곳. 객체 플래그 0x1000 = 닫힌 도형, 점 플래그 0x2 = 모서리. 객체 플래그 0x10·0x20·0x40·0x80은 곡선 종류다(아래 행, 18차 개정). 나머지 비트는 미해명 | 좌표는 바꾸지 않는다. `closed`는 플래그 0x1000이 있거나 머리 96의 도형 종류가 말풍선(0x130)·꼬리(0x111·0x311)·컷 틀(0x410)이면 참이다: S1 05는 말풍선이 0x1000 없이도(타원 0x188) 모두 닫힌 모양이고 같은 레이어의 말풍선·꼬리를 합쳐 안쪽을 채운다고, 말풍선의 0x80은 3차 스플라인(없으면 꺾은선)이라고 적었다(18차 개정: 0x80이 없어도 베지에일 수 있다. 아래 행). S1 03은 컷 틀 마스크가 틀 경로의 안쪽이라고 적었다. 플래그 원본도 노출한다(7차 개정 초안의 `flags & 0x1000`은 타원 말풍선을 열린 모양으로 냈다. 독립 검토 지적) | S1만(05·03) |
| 곡선 종류(18차 개정): 객체 플래그 0x10 직선, 0x20 2차 베지에, 0x40 3차 베지에, 0x80 스플라인 | `curve`(`polyline`·`quadratic-bezier`·`cubic-bezier`·`spline`). CSP처럼 0x80, 0x40, 0x10, 0x20 순서로 보아 처음 있는 비트를 따르고 넷 다 없으면 null이다. 곡선을 계산하지는 않는다 | R1: 구간 계산 함수(0x1029ddad8)가 이 순서로 비트를 보고 스플라인 함수, 3차 베지에(조종점 둘), 직선, 2차 베지에(조종점 하나)로 갈라진다. 실행 파일에는 곡선 클래스 `PWVectorSplineCurve`·`PWVectorCubicBezierCurve`·`PWVectorBezierCurve`도 있다(비트와 클래스의 짝은 따라가지 않았다). R0: 객체 77,581개가 모두 넷 가운데 하나만 가졌다(스플라인 76,805, 직선 711, 2차 53, 3차 12). 2차는 모두 점 크기 104, 3차는 모두 120, 나머지는 88이었다. 말풍선 156개는 0x80 116개, 0x40 12개, 0x20 24개, 0x10 4개라서 S1 05의 "0x80이 없으면 꺾은선"은 0x10일 때만 맞다 |
| 외부 블록이 없을 때 | `VectorData`가 NULL·빈 값이면 조용히 빈 목록, 숫자면 `clip-vector-external-invalid`. 외부 블록이 없으면 컨테이너를 끝까지 읽었을 때만(3.1절과 같은 조건) 저장된 데이터가 없는 것으로 보고 `clip-vector-external-absent`, 아니면 판정할 수 없어 `clip-vector-external-missing` | 없음 = 데이터 없음은 3.1절과 같은 근거(S1 01, S2 §2.1) |

**한도와 진단.** 목록 하나의 객체 수, 객체 하나의 점 수, 문서 전체의 목록 수·객체 수·점 수에 상한을 둔다(5.3절의 `CLIP_VECTOR_LIMITS`·`CLIP_VECTOR_DOCUMENT_LIMITS`). 객체마다 머리와 점의 바이트가 다 있는지를 한도·몫보다 먼저 본다. 그래서 손상된 점 수나 한도·몫에 닿은 뒤의 망가진 꼬리는 한도 진단이 아니라 `clip-vector-data-truncated`·`clip-vector-header-unexpected`(경고)로 알린다(독립 검토 지적. 객체 수 한도·몫까지 바이트 확인 뒤로 옮긴 것은 병합 뒤 검토). 객체 수나 점 수가 문서 한도에 닿으면 그 객체부터 읽지 않고 뒤의 목록은 객체 없이 `truncated`로 남긴다. 점 없는 객체도 객체 수에 센다. 점 없는 객체들은 목록을 풀 때마다 만든 빈 점 묶음 하나를 함께 쓴다(7차 개정 병합본은 모듈 전역 하나를 써서, 한 결과의 버퍼를 `transfer`로 넘기면 그 뒤 모든 결과의 빈 점 묶음이 떨어져 나갔다. 병합 뒤 검토가 정정). 한 결과 안에서는 점 배열과 객체 배열(같은 외부 블록을 가리키는 목록)을 함께 쓸 수 있으므로 버퍼를 넘길 때는 중복 없이 모아야 한다. 같은 외부 블록(외부 ID를 소문자로 맞춘 값)을 가리키는 목록이 여럿이면 한 번만 풀고 결과(같은 객체 배열)를 함께 쓰며 몫도 한 번만 쓴다. 목록 하나를 풀기 전마다 `pace()`를 불러 중단 신호를 보고 이벤트 루프에 양보한다(5.3절). 목록 행이 `maxLists`를 넘었거나 다 읽었는지 알 수 없으면(id가 정수가 아닌 행이 요청 한도를 채운 경우 포함) 그 묶음(레이어 id 500개)부터의 레이어는 `listsTruncated`가 참인 값을 받는다(행을 하나도 읽지 못한 레이어는 빈 `lists`). 한도 진단(`clip-vector-objects-exceeded` `clip-vector-points-exceeded` `clip-vector-object-budget-exceeded` `clip-vector-point-budget-exceeded` `clip-vector-document-limit`)은 `unsupported`(resource)로, 형식·외부 블록 진단은 `warnings`(semantic)로 레이어·목록 경로와 함께 보낸다. 목록의 `truncated`는 객체를 끝까지 읽지 못했다는 뜻이고(한도, 손상, 외부 블록을 판정할 수 없음) 저장된 데이터가 없어 빈 목록이면 거짓이다. 판독기가 실패하면 `clip-vector-lists-unreadable` 경고만 남기고 가져오기를 계속한다(모든 레이어의 `vector`는 null, 중단 신호는 그대로 던진다). `VectorObjectList`에 `MainId`·`LayerId`·`VectorData` 열이 모자라면 `clip-vector-list-columns-missing`을 남긴다(병합 뒤 검토가 더함: 전에는 진단 없이 null이었다. `LayerId`가 없을 때는 종류 판정 단계에서 벡터 레이어를 가려내지 못했다고 알린다). 몫이 바닥난 뒤에도 몫이 들지 않는 목록은 그대로 읽는다: 저장된 데이터가 없는 목록은 `truncated`가 거짓이고, 이미 푼 블록을 가리키는 목록은 그 결과를 함께 쓴다(수정분 검토가 정정). 이 경고는 종류 판정에 쓰는 `VectorObjectList`를 읽다 실패했을 때의 `clip-vector-list-unreadable`과 다른 코드다. 연결 열 셋은 정수 칸이라 레이어 행을 읽을 때 함께 읽는다(16에서 자른다. 따로 묻지 않으므로 다른 행이 끼어들지 않는다, 5.2절).


### 3.10 색조 보정 레이어와 레이어 효과 (8차 개정)

| 항목 | 구현 | 근거 |
| --- | --- | --- |
| `Layer.FilterLayerInfo`는 `u32 BE 종류`, `u32 BE 설정 크기`, 설정 바이트다 | 색조 보정 레이어의 칸을 레이어 행에서 다시 읽어(레이어 16개씩, 65,536 + 1바이트까지, TEXT는 옮기지 않는다. 5.2절) 머리를 푼다. 설정 크기가 BLOB 길이에서 머리를 뺀 값과 맞으면 설정 바이트의 사본을 `adjustment.settings`로 싣는다. 설정은 해석하지 않고 보정도 적용하지 않는다 | 머리 모양은 일치(S1 스키마 목록: 종류·크기·설정, S2 10절: `filter_type`·`payload_bytes`). S1 목록의 가장 긴 값 4,168바이트는 S2 10.1절의 톤 커브 설정 4,160바이트에 머리 8바이트를 더한 값과 같다 |
| 종류 번호 1~9 = 밝기·대비, 레벨 보정, 톤 커브, 색상·채도·명도, 컬러 밸런스, 계조 반전, 포스터화, 2값화, 그라데이션 맵. 10~12 = 텍스처 맵, 그레이스케일, 2값 트레이스(13차 개정) | `adjustment.kind`(`brightness-contrast` … `gradient-map`, `texture-map`·`grayscale`·`binary-trace`)와 번호(`typeCode`). 모르는 번호는 `kind`를 null로 두고 `clip-adjustment-kind-unknown`으로 알린다 | 1~9는 S2(10절)와 **R1**(종류별 객체를 만드는 함수 0x10277104c의 분기와 설정 구조체 이름 `SAdjustmentBrightnessAndContrast` … `SAdjustmentGradientMap`)이 같다. 10~12는 **R1만**(같은 분기의 `SAdjustmentTextureMap`·`SAdjustmentGrayscale`·`SAdjustmentBinaryTrace`). R0에는 2·3·4·5만 있었다 |
| 설정의 모양(13차 개정): 종류마다 아래 표 | 바이트(`settings`)와 함께 종류별 값(`parameters`)을 싣는다(보정은 적용하지 않는다) | **R1**(종류별 읽기 함수) + R0(2·3·4·5) + S1 V6b(칸의 뜻). S2 10절의 "대개 `i32` 배열, 톤 커브는 `u16` 점 묶음 32개"와 맞는다 |
| `LayerEffectAttached` = 1이면 레이어 효과(`LayerEffectInfo`)가 켜진다. 효과에는 테두리·톤 등이 있고, `LayerEffectInfo`는 이름 붙은 절로 된 BLOB이다 | `effectsAttached`(값이 1일 때만 참). 효과는 적용하지 않고 `clip-layer-effect-not-applied`(의도된 미지원)로 알린다. `pixels`는 효과 전 픽셀이다. 9차 개정부터 `LayerEffectInfo`의 효과 종류와 테두리 설정을 읽는다(3.11절) | **S1만**(03 합성 규칙. 스키마 목록: 이 열이 있는 파일 461개 가운데 434개에 값이 있고 값은 1이다). S2·S3에는 레이어 효과 서술이 없다 |

**종류별 설정 값(13차 개정).** 설정 바이트의 처음부터 빅엔디언으로 읽는다. CSP의 읽기 함수는 설정 크기를 보지 않고 정해진 만큼 읽으므로, 바이트가 모자라거나 모양이 맞지 않으면 `parameters`를 null로 두고 `clip-adjustment-settings-invalid`(경고)로 알린다. 남는 바이트는 보지 않는다.

| 종류 | 설정(R1 읽기 함수) | `parameters` |
| --- | --- | --- |
| 1 밝기·대비 | `i32` 둘(0x10277201f), 기본 (0, 0) | `brightness`, `contrast`(구조체 이름의 순서로 정했다) |
| 2 레벨 보정 | 10바이트 기록 32개(0x1022cfe48, 기록 0x1022cfdfb): `u16` 다섯, 기본 (0, 0x7FFF, 0xFFFF, 0, 0xFFFF) | `channels` 32개(0 마스터, 1·2·3 빨강·초록·파랑): `inputBlack`, `gamma`, `inputWhite`, `outputBlack`, `outputWhite`(기본값의 모양과 S1 V6b의 "입력의 검정·흰색, 감마점, 출력의 검정·흰색"으로 정했다) |
| 3 톤 커브 | 130바이트 기록 32개(0x1022d0282, 기록 0x1022d0233): `u16 점 수`, (`u16` 입력, `u16` 출력) 32자리. 기본은 두 점 (0, 0)·(0xFFFF, 0xFFFF) | `curves` 32개(0 마스터, 1·2·3 빨강·초록·파랑. 점 수만큼의 `{x, y}`). 점 수가 32를 넘으면 invalid |
| 4 색상·채도·명도 | `i32` 셋(0x102772085), 기본 (0, 0, 0) | `hue`, `saturation`, `value` |
| 5 컬러 밸런스 | `i32` 열(0x102772162), 기본 밝기 유지 1 | `preserveLuminosity`, `shadows`·`midtones`·`highlights`의 R·G·B(순서는 S1 V6b) |
| 6 계조 반전, 10 텍스처 맵, 11 그레이스케일 | 읽지 않는다(0x1027721ed, 0x10277272e, 0x102772740) | `{ kind }`만 |
| 7 포스터화 | `i32`(0x10277220d) | `levels` |
| 8 2값화 | `i32`(0x102772244), 기본 127 | `threshold` |
| 9 그라데이션 맵 | `u32 길이`와 그만큼의 `GradationData`(0x1027723c9가 3.12절의 해석 함수 0x1027a5ad2를 부른다). 길이 칸이 들어갈 자리가 없거나 길이가 0이면 기본 그라데이션 | `gradient`(스톱·혼색·밝기 보정, 3.12절과 같다) 또는 null |
| 12 2값 트레이스 | `u32` 첫 값, `i32` 주선 있음, 있으면 `u32` 명도 문턱과 색 `u32` 셋, `i32` 색 선 수, 색 선마다 `u32` 색상 시작·끝, 최소 채도, 최소 명도와 색 `u32` 셋(28바이트). 읽기 0x1027734ac, 쓰기 0x10277324a(15차 개정) | `firstValue`, `mainLine`(`threshold`, `color`) 또는 null, `colorLines`(`hueFrom`·`hueTo`·`minSaturation`·`minValue`·`color`). 값은 32비트로 펼친 원본이고 색은 상위 8비트다. 주선 칸은 0이 아니면 있다고 읽는다(CSP와 같다). 색 선 수가 음수거나 설정이 모자라면 invalid |

R0에서는 레벨 보정 4개가 모두 0번 기록만 기본값이 아니었고(입력 검정 0x2164, 감마점 0xA0E2), 톤 커브 3개는 0번·3번 기록에 점 3~5개가 있었다. 톤 커브 기록의 점 수 뒤 자리에는 초기화되지 않은 값(메모리 주소처럼 보이는 값)이 들어 있었다. CSP가 배열 전체를 그대로 쓰기 때문으로 보이며, 이 판은 점 수만큼만 읽는다. **기록 번호와 채널(14차 개정, R1)**: 레벨·커브 모두 0번이 마스터, 1·2·3번이 빨강·초록·파랑이다. CSP는 레이어를 그리기 전에 0번으로 마스터 조회표를, 1~3번으로 채널 조회표를 만들어 채널 표 다음에 마스터 표를 합성하고(레벨 0x1027664ba, 커브 0x102766a3c), 픽셀 함수(0x1027699f6)가 메모리 순서 B·G·R 바이트에 3·2·1번의 표를 쓴다. 4~31번은 RGB 적용에 쓰지 않는다. R0의 톤 커브 3번 기록은 파랑 채널이다. 색상·채도·명도 7개와 컬러 밸런스 2개는 S1 V6b가 적은 범위(−100~100)의 값이었다.

**2값 트레이스(15차 개정, R1만).** CSP의 PaintMan·OpenToonz 내보내기 설정(UI 문자열 "Main lines", "Color trace lines %d", "Export settings for PaintMan")이 만드는 보정이다. 칸의 뜻은 CSP가 이 보정을 픽셀에 적용하는 코드에서 알아냈다.
- 픽셀 함수(0x102768c2f)는 불투명도가 0이 아닌 픽셀을 HSV(32비트로 펼친 값, 변환 함수 0x1024491dd)로 바꿔 비교 함수(0x102760403)에 넘긴다.
- 비교 함수는 색 선마다(0x102772be6) 색상이 시작~끝 범위 안에 있는지(시작이 끝보다 크면 0도를 넘어 감긴 범위), 채도와 명도가 최솟값 이상인지 본다. 맞는 선이 여럿이면 색상 거리, 명도 거리, 채도 거리 순으로 가장 가까운 선의 색으로 바꾼다.
- 맞는 선이 없고 주선이 있으면 명도가 문턱 이하인 픽셀을 주선 색으로 바꾼다. 나머지 픽셀은 흰색이 되고, 처리한 픽셀은 모두 불투명해진다.
- CSP의 내보내기 기본값(0x102c3ff64): 첫 값 0xD2D2D2D2, 주선 검정·문턱 0x96969696(150/255). 색 선은 빨강(색상 0xE1E1E1E2~0x1E1E1E1E), 파랑(0x8C8C8C8D~0xC8C8C8C9), 초록(0x37373737~0x73737373) 순이고, 셋 다 최소 채도 0x60606060, 최소 명도 0x96969696이다(기본 선을 만드는 함수 0x102772fde·0x10277304a·0x102773014).
- 첫 값은 비교 함수와 픽셀 함수가 읽지 않아 뜻을 모른다. 객체에는 내보내기 중에만 채우는 칸(선마다의 불투명도 문턱 목록 등)이 더 있지만 파일에는 저장하지 않는다.
- R0에는 이 종류가 없어 실측하지 못했다(R0의 보정 종류는 2·3·4·5뿐이다).

**진단.** 다음 경우에 알린다(칸을 다시 집어 오는 방법과 그때 알리는 경우는 텍스트 칸과 같다. 5.2절).
- 설정 칸이 없다(`LayerType` 비트 12만 서 있거나 열이 없는 표): `clip-adjustment-info-missing`.
- BLOB이 아니거나 머리보다 짧거나 설정 크기가 맞지 않는다: `clip-adjustment-info-invalid`. 설정 크기만 맞지 않으면 종류는 싣는다.
- 한도를 넘는다: `clip-adjustment-info-too-large`(`unsupported`의 resource). 종류는 싣는다.
- 결과에 싣는 설정 바이트의 합이 문서 상한(16 MiB)을 넘는다: `clip-adjustment-document-limit`(`unsupported`의 resource, 처음 넘은 레이어에서 한 번). 그 레이어부터는 설정과 값 없이 종류만 싣는다.
- 설정을 종류에 맞게 풀지 못한다(13차 개정): `clip-adjustment-settings-invalid`. 설정 바이트는 싣고 `parameters`는 null이다.
- 판독기가 실패한다: `clip-adjustment-unreadable`. 남은 레이어의 `adjustment`는 null이다.

**사전 점검과의 연결.** 같은 패키지의 사전 점검 변환기(`buildPreflightInputFromClipLayers`)는 보정 종류를 사전 점검의 보정 이름(`tone-curve`는 `curves`, `hue-saturation-value`는 `hue-saturation` 등)으로 넘긴다. 13차 개정에서 더한 셋은 같은 이름(`texture-map`·`grayscale`·`binary-trace`)으로 넘기며 사전 점검이 지원하는 보정 목록에는 없다. 켜진 레이어 효과는 가져오기가 적용하지 않으므로, 래스터로 유지되는 효과가 아니라 빠지는 효과(`clip-layer-effect`)로 넘긴다. 앞선 판은 보정 종류를 넘기지 않아 `.clip`의 모든 보정 레이어가 "미지원 보정(unknown)"으로 잡혔다.


### 3.11 레이어 효과 설정 (9차 개정)

`LayerEffectAttached` = 1인 레이어의 `Layer.LayerEffectInfo`를 레이어 행에서 다시 읽어(레이어 16개씩, 65,536 + 1바이트까지, TEXT는 옮기지 않는다) 켜진 효과의 종류와 테두리 효과의 굵기·색을 `ClipLayer.effects`에 싣는다. 효과는 적용하지 않는다. 두 공개 명세는 이 BLOB의 배치를 적지 않았다(S1은 절 이름 `EffectTone` 하나만 적었다). 아래 배치는 **R1**(CSP의 읽기 함수 0x1027e4028·쓰기 함수 0x1027e5184, 키 목록 0x1027f0730)에서 알아냈고 **R0**의 실제 BLOB 33개(모두 판 2, 610바이트)와 바이트 단위로 맞춰 보았다.

| 항목 | 구현 | 근거 |
| --- | --- | --- |
| 머리: `u32 BE 전체 길이`(BLOB 시작부터), `u32 BE 판` | 전체 길이가 8보다 작거나 BLOB보다 길면 `clip-layer-effect-info-invalid`. 전체 길이 뒤의 바이트는 보지 않는다. 판이 3 이상이면 `clip-layer-effect-version-unknown`(CSP의 읽기 함수도 판 3 이상은 읽지 않는다) | R1, R0 |
| 절 이름: `u32 BE 글자 수` + UTF-16BE. 키는 `EffectEdge`, `EffectTone`, `EffectTextureMap`, `EffectApplyOpacity`, `EffectToneAreaColor`, `EffectToneRenderToneAppVersion`, `EffectTonePosterize`, `EffectWaterEdge`, `EffectLine` | 정해진 순서로 이름을 맞춰 보고, 맞지 않으면 그 절이 없는 것으로 보고 다음 이름을 맞춘다(모르는 이름에서는 더 읽지 않는다) | R1(키 목록의 정적 초기화). `EffectToneRenderToneAppVersion`은 R1의 키 목록에만 있고 R0의 BLOB과 읽기 함수의 이 판 경로에는 없다 |
| `EffectEdge`(테두리, 길이 칸 없음): `u32 켜짐`, `f64 굵기`, 색 `u32` 셋(R·G·B) | `effects.edge`: 켜짐, 굵기(원본 값), 색은 각 값의 상위 8비트(0xFFFFFFFF → 255) | R1(읽기·쓰기 함수), R0(굵기 4~14.5, 흰색·검정) |
| `EffectTone`(톤, 길이 칸 없음): `u32 켜짐` 뒤에 판 0은 48바이트(f64, u32 셋, f64, u32 다섯), 판 1은 u32 둘, 판 2는 f64 둘이 더 붙는다(76바이트) | 켜짐만 읽고 판에 맞는 길이를 건너뛴다. 이 절이 없으면 뒤의 절은 읽지 않는다(CSP의 읽기 함수도 그렇다) | R1, R0(판 2의 76바이트) |
| 그 뒤의 절은 `u32 BE 길이`(그 칸부터 센 절 길이)를 앞에 단다: `EffectTextureMap`(`u32 켜짐`…), `EffectApplyOpacity`, `EffectToneAreaColor`(쓰기 함수는 상수 색 (111, 215, 241)을 쓴다), `EffectTonePosterize`, `EffectWaterEdge`(`u32` 테두리 종류, f64 넷, 새 판은 u32·f64 둘을 더), `EffectLine`(`u32 켜짐`…) | 켜짐 칸이 있는 절(텍스처, 선 추출)은 켜짐을 읽는다(19차 개정 전에는 수채 경계 절의 첫 칸도 켜짐으로 읽었다. 아래). 16차 개정부터 텍스처·수채 경계의 값과 톤의 부속 절(불투명도 반영, 포스터화)도 읽는다(아래). `EffectToneAreaColor`(톤 영역의 표시 색)는 CSP의 읽기 함수도 읽고 버리므로 읽지 않는다. 길이를 따라 건너뛰므로 새 판이 늘린 칸이 있어도 다음 절을 읽는다. 길이가 남은 바이트보다 길거나 필요한 칸보다 짧으면 invalid | R1. 수채 경계는 R0의 BLOB(40바이트)이 R1의 쓰기 함수(60바이트)보다 짧아 길이로 건너뛰는 방식이 실제로 필요하다 |
| `LayerEffectAttached`와 켜진 효과 | 켜진 효과가 있으면 그 이름을 실어 `clip-layer-effect-not-applied`로 알리고(예: "레이어 효과(테두리)"), 설정을 읽지 못했으면 이름 없이 알린다. 설정을 읽었는데 켜진 효과가 없으면 알리지 않는다 | R0: `LayerEffectAttached` = 1인 레이어 15개는 모두 테두리가 켜져 있었고, 설정이 있지만 `LayerEffectAttached`가 NULL인 레이어 18개는 모두 꺼져 있었다 |

**텍스처·수채 경계·톤 부속 설정(16차 개정, R1·R0).** 배치는 R1의 쓰기 함수(0x1027e5184)와 읽기 함수(0x1027e4028)이고 R0의 BLOB 33개(모두 같은 값)와 맞춰 보았다. 자리는 절의 길이 칸에서 센다.
- `EffectTextureMap`(UI "Overlay texture"): +4 `u32` 켜짐, +8 `i32` 강도(R0 30), +12 평균 농도(32비트로 펼친 값, R0 0x80808080). `effects.textureMap`에 켜짐, 강도(`effectRate`), 평균 농도의 상위 8비트(`averageDensity`)를 싣는다. 절이 16바이트보다 짧으면 두 값은 null이다. **19차 개정(정정)**: 16차 개정은 +12를 강도, +8을 뜻 모를 칸(`word1`)으로 읽었다. 쓰기 함수가 두 칸에 쓰는 객체 칸(0x18C, 0x190)의 접근 함수 이름이 `GetCompositeTextureMapEffectRate`·`GetCompositeTextureMapAverageDensity`라서 바로잡았다. UI의 "Strength"는 레이어 속성 이름 표의 `rate`, 곧 `EffectRate`다.
- `EffectApplyOpacity`: +4 `u32`(R0 1). CSP는 톤 칸들 사이(객체의 칸 0x154)에 넣고, UI의 톤 항목 "Reflect layer opacity"에 맞는다. `effects.tone.reflectLayerOpacity`(0이 아니면 참).
- `EffectTonePosterize`: +4 `u32` 켜짐, +8 `i32` 쌍 수, 그 뒤 (`i32` 밝기 문턱 0~255, `i32` 농도 %) 쌍. CSP는 절 길이가 12 + 8 × 쌍 수일 때만 쌍을 읽고(아니면 기본값), 이 쌍으로 256칸 농도 조회표를 만든다(0x1027e6430, 농도 × 0xFFFFFFFF / 100). R0: 꺼짐, (60, 50%)·(120, 30%). `effects.tone.posterize`, 길이가 맞지 않으면 null.
- `EffectWaterEdge`: +4 `u32` 테두리 효과의 종류, +8 `f64` 범위, +16 `f64` 불투명도, +24 `f64` 어둡기, +32 `f64` 흐림 폭. 새 판(절 60바이트)은 +40 `i32` 스타일, +44 `f64` 강도, +52 `f64` 선명도를 더 쓴다. CSP는 새 칸이 없으면 스타일 0, 강도 100, 선명도 50으로 읽는다. 칸의 이름은 CSP의 효과 객체의 칸 순서(0x58 범위, 0x60 스타일, 0x68 불투명도, 0x70 어둡기, 0x78 흐림 폭, 0x80 강도, 0x88 선명도)가 레이어 속성 UI의 순서("Area", "Style", "Opacity", "Darkness", "Blurring width", "Strength", "Vividness")와 같고 브러시의 같은 설정 이름(`WaterEdgeRadius`, `WaterEdgeAlphaPower`, `WaterEdgeValuePower`, `WaterEdgeBlur`, `WaterEdgeStrength`, `WaterEdgeVividness`)과도 맞아 붙였다. 스타일 값은 원본이다(UI 순서로 보아 0 Standard, 1 Vivid로 보인다). R0: 40바이트 절, 종류 0, (5, 50, 20, 10). `effects.waterEdge`, 절이 40바이트보다 짧으면 null. **19차 개정(정정)**: +4는 켜짐이 아니라 객체 칸 0x2C(`GetEdgeType`)다. CSP의 테두리 그리기(0x1027ee9d0)는 테두리가 켜져 있을 때(0x28, `IsEdgeUse`) 종류가 1이면 수채 경계를, 아니면 테두리를 그린다. 그래서 수채 경계는 따로 켜지는 효과가 아니라 테두리 효과의 한 종류이고, `effects.enabled`에는 테두리가 켜졌을 때 종류에 따라 `edge`나 `water-edge` 하나만 넣는다(16차 개정까지는 이 칸을 켜짐으로 읽어, 테두리가 꺼져 있어도 수채 경계가 켜졌다고 알릴 수 있었다). 종류는 `effects.waterEdge.edgeType`에 싣는다. 절이 8바이트 이상 40바이트 미만이면 종류만 읽고, 절이 없으면 CSP처럼 0이다. 나머지 칸의 이름(`GetEdgeWaterRadius`·`AlphaPower`·`ValuePower`·`BlurPower`·`Style`·`Strength`·`Vividness`)은 16차 개정의 이름과 맞았다.
- `EffectLine`(선 추출)은 켜짐만 읽는다. 절 안에는 `u32` 일곱, `f64` 둘, 방향 표(`i32` 수와 (`i32` 방향 0~3, `u32` 값) 쌍), 포스터화 쌍 목록(톤과 같은 꼴, 0x1027e64e4가 조회표를 만든다)이 있다. **19차 개정**: 쓰기 함수가 이 절에 쓰는 객체 칸과 그 접근 함수 이름으로 칸이 정해졌다: +4 켜짐(`IsLineUse`), +8 검정 문턱 사용(`GetLineUseBlackThreshold`), +12 검정 문턱(`GetLineBlackThreshold`), +16 앞 포스터화 사용(`GetLineUsePrePosterize`), +20 다듬기 사용(`GetLineUseSmoothing`), +24 선 굵기 조정(`GetLineWidthTune`), +28 알고리즘(`GetLineAlgorism`), +32 경계 찾기 문턱(`GetLineFindEdgesThreshold`), +36·+44 `f64` 캐니 높은·낮은 문턱(`GetLineCannyHighThreshold`·`GetLineCannyLowThreshold`), 그 뒤 방향 표(`GetLineSearchDirection`)와 앞 포스터화 쌍 목록(`GetLinePrePosterizeData`). 효과를 그리지 않아 값은 싣지 않는다. 효과 BLOB의 끝(선 추출 절 뒤)의 이름 없는 칸에는 쓰기 함수가 객체 칸 0x30(테두리의 미리보기 표지, `IsPreviewBeforeRenderEffect`가 테두리 켜짐과 함께 본다), 0x4C(테두리 앤티에일리어싱, `IsEdgeAntiAlias`), 0x184(톤 계산 판, `GetToneRenderToneAppVersion`. 200이 최신), 0x50(테두리의 내용 불투명도 반영, `IsEdgeApplyContentOpacity`), 0x8(효과 판, `GetLayerEffectVersion`)을 차례로 쓴다(R0의 BLOB에는 앞쪽 일부만 있었다). 읽지 않는다.

**톤 효과의 설정(12차 개정).** `effects.tone`에 켜짐, 기준 해상도(+4 `f64`), 망점 모양(+12: 1 원, 2 사각, 4 선), 농도 방식(+16: 0 이미지에서, 2 고정), 고정 농도(+20, %), 선 수(+24 `f64`, 선/인치), 각도(+40, 도, 부호 있는 값으로 읽는다)를 싣는다(자리는 켜짐 칸에서 센다). 뜻은 S1의 검증 기록 V6 6장(CSP의 출력과 비교해 확인했다고 적은 칸)이고 자리와 형은 R1의 읽기 함수와 같다. 싣지 않는 칸의 이름은 19차 개정에서 R1의 이름 표로 알았다: +32 `GetToneLineAdjust`, +36 쓰기 함수가 늘 0을 쓰는 칸, +44 `GetToneNoiseSize`, +48 `GetToneNoiseDW`, 판 1의 둘 `GetToneOffset`(x, y), 판 2의 `f64` 둘 `GetToneUserOffset`(x, y). 싣는 칸의 이름도 같은 표와 맞았다(+4 `GetToneResolution`, +12 `GetToneScreeningType`, +16 `GetToneDensityType`, +20 `GetToneDensity`, +24 `GetToneLine`, +40 `GetToneAngle`). R0의 톤 절 15개는 모두 꺼져 있었고 값은 기준 해상도 300 또는 600(캔버스 해상도), 원, 이미지에서, 고정 농도 20, 선 수 60, 각도 45였다.

**진단.** 설정 칸이 없다(`clip-layer-effect-info-missing`), 구조가 맞지 않는다(`clip-layer-effect-info-invalid`), 한도를 넘는다(`clip-layer-effect-info-too-large`, `unsupported`의 resource), 판을 모른다(`clip-layer-effect-version-unknown`), 판독기가 실패한다(`clip-layer-effect-unreadable`, 남은 레이어의 `effects`는 null). 칸을 다시 집어 오지 못한 레이어는 `clip-layer-rows-crowded`(5.2절)와 함께 이름 없는 `clip-layer-effect-not-applied`로 남는다.

**사전 점검과의 연결.** 사전 점검 변환기는 켜진 효과마다 빠지는 효과 하나(`clip-layer-effect-edge` 등, 이름은 "CSP 레이어 효과(테두리)")를 넘긴다. 설정을 읽지 못했으면 8차 개정과 같이 종류 없는 효과 하나를 넘긴다.

**`LayerVisibility`(R1·R0, 9차 개정).** `Layer` 객체 생성자(0x1027c4b3a)는 표시 칸(객체 0x190)을 1로, 불투명도 칸(0x1C0)을 256으로 초기화하고, 레코드를 읽는 함수(0x1027d22c0)는 `LayerVisibility` 열을 그 칸에 묶는다. **17차 개정**: 열을 객체 칸에 묶는 함수는 0x1027d09a2다(정적 초기화 함수가 만든 열 이름 `LayerVisibility`를 객체 0x190에 묶는다). CSP의 DB 행 읽기는 NULL 칸의 변수를 덮지 않으므로(3.3절) NULL이면 생성자의 1(보임)이 남아 지금의 선택과 같다. `clip-layer-visibility-missing` 경고는 NULL과 열이 없는 경우를 함께 세므로 그대로 두고 문구만 이 사실에 맞췄다. R0의 값 분포는 1이 3,050개, 3이 149개, 0이 80개, 5가 29개, 7이 14개, 2가 1개였고 NULL은 없었다. **비트 2(13차 개정, 미확정)**: R1에서 비트 2만 꺼내는 함수(0x1027c80f4)를 찾았고, 이 함수는 선택한 레이어들을 훑어 메뉴의 켜짐 상태를 정하는 코드(예: 0x1004552d8)가 쓴다. R0에서 비트 2가 켜진 레이어 43개 가운데 35개가 `RulerRange` 2, 17개가 `SpecialRulerManager`를 가졌다(나머지 3,280개에서는 각각 7개, 13개). 레이어의 자(定規) 표시와 관련된 비트로 보이지만 확정하지 않고 원본 값(`visibilityRaw`)만 실었다. **19차 개정(확정)**: R1의 이름 표에서 0x1027c80f4는 `PWLayer::IsRulerVisible`, 0x1027c8104는 `SetRulerVisible`이다. 비트 2는 자 표시다(원본 값으로만 싣는다). 비트 0은 `SetVisible`·`IsVisibleThis`, 비트 1은 `SetLayerMaskVisible`·`IsLayerMaskVisibleOnData`가 본다.
### 3.12 그라데이션·단색 채움 설정 (12차 개정)

채움 레이어(`fill`, `GradationFillInfo`가 있는 레이어)의 설정을 `ClipLayer.gradient`에 싣는다. 채움은 그리지 않는다. 두 공개 명세의 장(章)은 이 BLOB의 배치를 적지 않았고, S1의 검증 기록 V6b가 칸의 뜻(혼색 방법, 모양, 단색 채움 표지)을 적었다. 아래 배치는 **R1**(읽기 함수 0x1027a6f30, 그라데이션 데이터 해석 0x1027a5ad2·쓰기 0x1027a570c, 키 초기화 0x1027aa00c)에서 알아냈고 **R0**의 실제 BLOB 26개(모두 판 2, 292바이트)와 맞춰 보았다.

| 항목 | 구현 | 근거 |
| --- | --- | --- |
| 머리: `u32 전체 길이`, `u32 판` | 전체 길이가 8보다 작거나 BLOB보다 길면 `clip-layer-gradient-info-invalid`. 판이 3 이상이면 판 2처럼 읽고 `clip-layer-gradient-version-unknown`으로 알린다(CSP의 읽기 함수는 판을 거르지 않는다) | R1, R0 |
| `GradationData`: `u32 길이` 뒤에 그만큼의 바이트. 안은 `u32 머리 크기`(16 또는 24), `u32 스톱 크기`(28), `u32 스톱 수`, `u32 곡선 점 크기`(16)이고, 머리가 16바이트보다 크면 `u32 혼색 방법`·`u32 밝기 보정` | 머리가 16바이트면 혼색 0·보정 3으로, 혼색이 4 이상이면 1·3으로 읽는다(CSP와 같다). 크기 칸이 최소보다 작거나 스톱·곡선 점이 절 밖으로 나가면 invalid | R1. R0는 모두 16바이트 머리였고 CSP 5.1.5의 쓰기 함수는 24바이트 머리를 쓴다. 혼색 번호의 뜻(0 보통, 1 지각적, 2 Oklab, 3 선형)은 S1 V6b |
| 스톱(머리 뒤, 스톱 크기 간격): `i32` R·G·B·A, `i32 색 종류`, `u32 위치`, `u32 곡선 점 수` | 색은 32비트 값의 상위 8비트이고 위치는 원본과 원본 / 32768을 싣는다. 곡선 점(`f64 x`·`f64 y`)은 모든 스톱 뒤에 스톱 순서로 곡선 점 크기 간격으로 읽는다 | R1. 위치의 끝 값 32768은 CSP 설치본의 기본 그라데이션 세트 파일에서 확인했다(끝 스톱 32768, 가운데 16384). R0: 단색 채움 19개는 스톱이 (색 종류 1, 위치 0)·(2, 32768), 그라데이션 7개는 (0, 0)·(0, 32640, 알파 0)이었다. 색 종류의 뜻은 확인하지 않았다 |
| `GradationSetting`(길이 칸 없음, 68바이트): `u32` 셋(둘째가 모양), `f64` 일곱(타원 폭·높이·회전, 시작점 x·y, 끝점 x·y) | `shape`. 모양 0 직선, 1 원(S1 V6b), 그 밖은 null. 첫째·셋째 값은 원본만 싣는다. 시작·끝점은 레이어 오프셋에서 센 값이다 | R1(절이 없을 때 CSP의 기본값: 직선, 100x100, 시작 (0, 0), 끝 (0, 100). 레이어를 옮기는 함수가 두 점에 같은 양을 더한다), S1 V6b(오프셋 기준), R0(모두 직선 100x100) |
| `GradationSettingAdd0001`(판이 0이 아니고 `GradationSetting`이 있을 때만): `u32 길이`(20), `u32 단색 채움`, `i32` R·G·B, (판 2 이상이고 길이가 20 이하면) `i32` 하나 | 표지가 0이 아니면 `solidFill`에 색을, 마지막 값은 `extra`에 싣는다(뜻 모름) | R1. R0의 단색 19개는 표지 1이고 색이 첫 스톱과 같았으며 마지막 값은 모두 1이었다. 단색 채움이 첫 스톱의 색으로 칠한다는 것은 S1 V6b |

**채움 레이어의 저장 픽셀.** R0의 채움 레이어 26개는 렌더 오프스크린에 블록 데이터가 없었고(외부 청크 없음), 단색 채움의 `InitColor` 채널 값이 그 채움 색이었다(3.5절). CSP는 열 때 설정에서 다시 그린다(S1 V6b). 그래서 이 판도 픽셀을 읽지 않고 `clip-layer-kind-not-rendered`로 알린다(문구는 설정을 `gradient`로 읽는다고 바뀌었다).

**진단.** 설정이 없다(`clip-layer-gradient-info-missing`), 구조가 맞지 않는다(`clip-layer-gradient-info-invalid`), 한도(65,536바이트)를 넘는다(`clip-layer-gradient-info-too-large`, `unsupported`의 resource), 판을 모른다(`clip-layer-gradient-version-unknown`), 판독기가 실패한다(`clip-layer-gradient-unreadable`, 남은 레이어의 `gradient`는 null). 설정 칸은 레이어 16개씩 한도 + 1바이트로 레이어 행에서 다시 읽는다(5.2절). 그라데이션 맵 보정(`FilterLayerInfo` 종류 9)도 같은 `GradationData`를 쓴다고 S1 V6b가 적었다. 해석 함수(`parseClipGradationData`)는 내보내 두었지만 보정 설정은 아직 바이트로만 싣는다(3.10절).

---

## 4. 출처 사이의 어긋남과 이 구현의 선택

| 항목 | S1 | S2 | 선택 |
| --- | --- | --- | --- |
| `LayerVisibility` 비트 | 비트 0 표시, 비트 1 마스크 사용, 비트 2 자 표시(19차 개정, R1 이름 `SetRulerVisible`) | 0/1만 적음 | 비트 0을 `visible`로, 비트 1을 `mask.enabled`로 쓰고 원본 값을 노출. R0의 값은 0·1·2·3·5·7이었다(3.11절 끝) |
| `LayerFolder` 비트 4 | 팔레트에서 열림 | 접힘 | **15차 개정에서 R1로 확정: 접힘(S2가 맞다).** CSP는 이 열을 `Layer` 객체의 칸 0x1DC에 묶는다. 레이어 팔레트의 행 목록을 만드는 함수(0x100956182)는 비트 0(폴더)과 비트 4가 켜진 레이어의 아래 레이어를 목록에 넣지 않는다. 비트 4의 설정 함수(0x1027cdfa2)는 폴더일 때만 바꾼다. `folderCollapsed`(두 비트가 모두 켜짐)와 원본 `folderFlags`를 싣는다(합성과 무관한 표시 상태). R0의 폴더 352개(루트 포함) 가운데 262개가 17(접힘), 90개가 1이었고, 폴더가 아닌 레이어에는 비트 4가 없었다 |
| `InitColor`의 두 번째 값 | "알파 값"(0xFFFFFFFF = 불투명) | 빅엔디언 RGBA를 한 u32로 묶은 값. 측정한 것은 0xFFFFFFFF 하나뿐이고 추가 값은 모두 0 | **12차 개정에서 R1로 확정**: 알파 값이고 색은 뒤따르는 채널 값이다(S1이 맞다). 마스크의 초기 값은 알파 값의 상위 바이트다(3.5절). 11차 개정까지는 RGBA 묶음으로 읽었다(R0의 값이 0xFFFFFFFF뿐이라 출력은 같았다) |
| 렌더 오프셋 | 픽셀 원점 = 레이어 오프셋 + 렌더 오프셋(확인됨). `DrawToRenderOffscreenType`은 레이어 종류마다 정해진 값이고 코퍼스의 거의 모든 파일에 값이 있다 | 다른 도구의 경고: `DrawToRenderOffscreenType`이 있으면 이미 반영됨 | S1을 따르고 `drawToRenderOffscreenType`를 노출(3.4절). **16차 개정에서 R1·R0로 S1이 맞다고 확정**(3.4절) |
| `BlockCheckSum` | 블록마다 `u32le 압축 길이` + zlib 바이트의 Adler-32, 데이터 없는 블록은 0 | 식은 찾지 못함(시도한 입력에 S1의 입력은 없다). 0 ⇔ 데이터 없음, 0이면 CSP가 검사하지 않음 | **12차 개정**: R0(데이터 블록 128,895개)와 R1로 S1의 식을 확인했고, CSP처럼 맞지 않는 블록의 데이터를 버린다(3.6절) |
| 마스크 바깥 값 | 보통 보임(255)이며 `InitColor`로 정함 | 단일 평면 면(마스크·선택 범위)의 `InitColor`를 (1, 0xFFFFFFFF, 0, 4)로 측정(§3.2) | **12차 개정에서 R1로 확정**: 초기화가 켜져 있으면 알파 값의 상위 바이트, 꺼져 있으면 0이다(CSP의 블록 초기화 함수는 켜져 있을 때만 채운다). R0의 알파 한 평면(마스크 형식) 오프스크린은 켜진 614개가 모두 0xFFFFFFFF(보임)였다 |
| 마스크 격자 **안의** 저장되지 않은 블록(S1 안의 긴장) | 04: 저장되지 않은 블록의 초기 값은 `InitColor`이고 마스크의 "모두 보임"은 0xFFFFFFFF. 03: CSP가 만든 마스크는 값이 모두 0인 블록을 저장하지 않고 그 자리는 가려진다(그 마스크들의 `InitColor`는 적지 않음) | 측정한 마스크 면의 `InitColor`가 0xFFFFFFFF | `InitColor`로 채운다(04). **12차 개정에서 R1로 확정**: 저장되지 않은 블록은 그 오프스크린의 `InitColor`로 채운다. 03의 서술은 초기화가 꺼진 마스크(R0의 알파 한 평면 오프스크린 1,571개 가운데 957개가 꺼져 있었다)와 맞아 모순이 아니다 |
| 레이어 오프스크린의 크기 | 루트 폴더만 캔버스 크기이고 나머지 레이어는 256의 배수로 올린 크기(10) | 측정 파일의 레이어 100% 오프스크린이 1400×700(256의 배수가 아님, §2.3·§3.2) | 해독은 오프스크린 크기 그대로 쓰므로 영향이 없다. 검증 기준(3.2·7절)만 두 경우를 함께 본다. CSP 판의 차이일 수 있다(7차 개정이 보충). **16차 개정(R0)**: 렌더 오프스크린 첫 단계의 크기는 루트 26개와 폴더 326개가 모두 캔버스 크기였고, 그 밖의 레이어 2,968개는 캔버스 크기 1,268개, 256의 배수 1,687개, 그 밖 13개로 같은 종류 안에서도 섞였다. 두 명세의 관찰이 모두 실제로 있다 |
| 외부 청크 없는 오프스크린의 뜻 | 데이터 없음(01). 루트·폴더의 합성 결과는 저장하지 않는다(03) | 데이터 없음, 또는 "CSP가 저장할 때 부모 그룹의 캐시에 구워 넣고 비운" 경우(다른 도구의 보고, S2 표본에서 재현 못 함, §2.1·§2.3) | 데이터 없음으로 읽는다(3.1절). S2의 예외가 실재하면 그런 그룹 아래 잎 래스터가 투명하게 읽힌다(7차 개정이 보충) |
| `TextLayerAttributes`의 구조 | BLOB 처음부터 LE 레코드(`u32 ID, u32 길이, 값`)의 열(06, 확인됨: 바이트 일치 왕복) | 끝부분이 같은 꼴의 TLV 열이고 그 앞에 다른 절들이 있다(§2.3. TLV의 시작을 찾으려면 앞 절을 모두 풀어야 해서 "태그 42·길이 16·폭이 오프스크린과 같음"으로 찾았다고 적었다). §6(미검증)은 "글꼴 스타일 블록 열 + 청크 열 + TLV 묶음, 미해결 필드 다수"로 적었다 | S1을 따른다(3.8절). S2가 맞다면 처음부터 레코드로 읽다가 길이가 어긋나 `clip-text-attributes-malformed`·`clip-text-record-length-unexpected` 경고가 날 가능성이 크지만 보장은 아니다(7차 개정이 보충). **16차 개정(R0)**: R0의 서식 BLOB 70개(텍스트 64, 작품 정보 6)가 모두 처음부터 끝까지 LE 레코드로 남김없이 나뉘었고 첫 레코드는 모두 ID 11이었다. 서식 배열 14개도 그랬다. S2가 적은 앞 절은 R0에 없었다. **17차 개정(R1)**: CSP의 레코드 찾기 함수(0x10298bd34)도 BLOB의 처음부터 레코드를 훑는다(3.8절). S1이 맞다 |
| `VectorData`의 머리·점 크기 | 머리 76·88·92·96(88·96은 확인됨, 92·76은 추측), 점 88·104·120(104의 둘째 좌표쌍은 미해명, 120은 미해독) | 머리 88, 점 88바이트 + "CURVE 16B / BEZIER 32B"(§6, 미검증) | S1을 따른다(3.9절). 7차 개정은 점의 앞 40바이트만 읽었다. **18차 개정(R1·R0)**: 104바이트 점의 좌표쌍은 2차 베지에, 120바이트 점의 둘은 3차 베지에의 구간 조종점이라 `points.controls`로 싣는다. S2의 이름이 맞고 곡선 종류는 객체 플래그로 정해진다(3.9절) |
| 텍스트 글자 이미지의 크기와 놓는 곳 | 외접 사각형보다 1 px 큰 이미지를 레코드 42의 왼쪽 위(+ 말풍선 중심 + `LayerOffset`)에 놓는다(06) | 태그 42의 (x0, y0)에 그대로 놓으면 미리보기와 화소 단위로 같았고, 폭은 x1 − x0 + 1과 같았지만 높이는 다를 수 있다(§2.3) | 이미지를 붙이지 않으므로 아직 고르지 않았다(8절) |
| 텍스트 레이어의 저장 픽셀 | 저장된 화소가 있으면 그것을 쓰고, 없을 때만 말풍선 모양을 그리고 레코드 50 이미지를 놓는다(03 합성 규칙, 06) | 측정한 `text.clip`의 텍스트 레이어는 원본 크기 밉맵에 데이터가 없고 글자 이미지는 외접 사각형 크기의 오프스크린에만 있었다(§2.3, 표본 하나) | 읽지 않는다(3.3절 정책). 저장된 화소가 있는 실제 파일이 있다면 S1의 규칙과 어긋난다(8절). 앞선 판의 "텍스트·벡터 레이어의 저장 픽셀" 행에서 벡터 쪽은 귀속 오류라서 지웠고, 7차 개정이 함께 지운 텍스트 쪽은 병합 뒤 검토로 되살렸다 |
| `Offscreen.Attribute`의 값 열 | 개수 미기재, `BlockSize`는 "개수, 크기들", `InitColor`는 "초기화 여부, 알파 값, 색의 값 10개" | `InitColor` 튜플 `(20, 여부, 묶음, 추가 개수, 채널 수, 추가…)`, `BlockSize` 튜플 `(12, 블록 수, 채널 수, 크기…)`, 길이 산식(실측) | `BlockSize`는 S2를 따른다. `InitColor`는 12차 개정부터 R1의 읽기(머리 크기·채널 값 크기 간격)를 따른다. S2가 "채널 수"라고 적은 다섯째 값은 채널 값 크기(4)다(3.5절). **17차 개정(R0)**: R0의 오프스크린 속성 27,108개가 모두 머리 16에 세 절 길이를 더한 값이 전체 길이와 같았고 절 이름 순서도 같았다. `Parameter` 값은 모두 20개, `InitColor`는 5개(26,677) 또는 9개(431)에 첫 값 20, `BlockSize`는 첫 값 12와 블록 수(= 값 수 − 3 = 가로 블록 수 × 세로 블록 수)였다 |

---

## 5. 구현

### 5.1 진입점과 결과

```ts
importChunkedSqliteDocument(source: Blob | Uint8Array | ArrayBuffer, options: {
  openSqlite: ClipSqliteOpener;   // 필수
  limits?: Partial<ClipDocumentLimits>;
  signal?: AbortSignal;
  decodePixels?: boolean;         // false면 픽셀·마스크를 풀지 않는다(미리보기·글자 묶음·벡터 목록은 읽는다)
}): Promise<ClipDocumentImportResult>
```

결과(`format: "clip-document"`, `specProfile: "clip-secondary-spec"`)는 `canvas`, `layers`, `previewPng`, `warnings`, `unsupported`, `diagnosticCounts`(진단 코드별 총 건수), `source`(길이, SHA-256)를 담는다. `warnings`·`unsupported` 목록은 코드마다 50건에서 접히지만(아래) `diagnosticCounts`는 접히기 전의 건수라서 레이어가 수천 개인 문서에서도 코드별 분포를 그대로 보여 준다. 레이어의 `storedBlocks`(마스크는 `mask.storedBlocks`)는 압축 데이터가 있어 실제로 푼 블록 수이고, 0이면 그 레이어 전체가 초기 색이다. `specProfile`은 이 구현이 따른 근거가 제3자 문서뿐임을 값으로 남긴 것이다. 레이어는 깊이 우선·위쪽 먼저의 `index`, `parentIndex`, `depth`, `kind`, 속성(원본 값과 환산 값), `placement`, `extent`, `pixels`(RGBA8 직선 알파), `mask`, `text`, `vector`, `effectsAttached`, `effects`(9차 개정, 3.11절), `adjustment`, `expressionColor`(10차 개정, 3.3절)를 가진다. 종류에는 10차 개정에서 `keyframe`을 더했다. 11차 개정의 `pixelSink` 옵션을 주면 `pixels`·`mask.values`는 null이고 버퍼는 넘겨받는 함수로 간다(5.4절). 7차 개정에서 더한 `text`는 텍스트·작품 정보 레이어의 글자 묶음(`groups`: 본문, `textTruncated`, 서식 값, 레코드 ID·길이 목록, 3.8절)이다. 다른 종류이거나, 텍스트 열이 없거나, 문서 한도 뒤이거나, 판독기가 실패하면 null이다. `vector`는 `VectorObjectList`에서 그 레이어에 딸린 목록(`lists`: `id`, `role`, `objects`, `pointCount`, `truncated`. 목록 행을 다 읽었는지 모르면 참인 `listsTruncated`, 3.9절)이다. 목록 행이 없거나, 목록을 읽지 못했거나, 목록 열이 모자라면 null이다. 둘 다 좌표를 바꾸지 않고(레이어 화소) 그리지 않는다. 8차 개정에서 더한 `effectsAttached`는 레이어 효과가 켜졌는지, `adjustment`는 색조 보정 레이어의 종류와 설정 바이트다(3.10절).

**실패 정책**: 구조적으로 읽을 수 없는 문서(컨테이너가 `CSFCHUNK`가 아니거나(`CSFCHUNK`로 감싸지 않은 SQLite 단독 파일은 `.lip` 소재나 `.cmc` 작품 파일이라는 문구로 거부한다. `.cmc`가 SQLite 단독이라는 점은 S1 07, 7차 개정) SQLite 구역이 없음, `Canvas`·`Layer` 표나 필수 열·루트 폴더가 없음, 판독기 실패, 한도 초과, 중단)는 `ClipDocumentError`(코드 `aborted` `source-invalid` `options-invalid` `source-too-large` `container-invalid` `database-invalid` `reader-failed` `limit-exceeded` `limit-invalid`)로 던진다. **레이어 하나의 픽셀·마스크를 읽지 못한 것은 던지지 않고** `unsupported`에 레이어 위치와 이유 코드(`clip-offscreen-*`, `clip-layer-pixels-unreachable`, `clip-layer-pixels-scale` …)를 남기고 나머지를 계속 읽는다. 의도적으로 읽지 않는 종류·형식(`clip-layer-kind-not-rendered`, `clip-layer-cache-only`, `clip-layer-adjustment-not-applied`, `clip-layer-effect-not-applied`, `clip-layer-kind-unsupported`, `clip-layer-frame-mask-not-stored`)도 같은 목록에 남는다(1비트 단색을 알리던 `clip-offscreen-mono-unsupported`는 9차 개정에서 1비트를 읽게 되어 없앴다). 이 코드들은 `CLIP_BY_DESIGN_UNSUPPORTED_CODES`로 내보내며, 실파일 검증은 `diagnosticCounts.unsupported`의 코드에서 이 집합을 뺀 나머지가 비어 있는지 본다(목록을 보면 접힘 요약 `clip-issues-collapsed`가 끼어 거짓으로 실패한다. 1비트 단색은 `clip-offscreen-format`이 아니라 `clip-offscreen-mono-unsupported`로 알려 일반적인 형식 불일치와 구분한다). 작품 정보 레이어는 글자 묶음을 읽으면서도 작품명·화수·작가를 가르지 않으므로 `clip-layer-kind-unsupported`(의도된 미지원)로 남는다. 판정 표 어디에도 맞지 않은 `other` 레이어는 7차 개정부터 `clip-layer-kind-unknown`으로 알리며 이 코드는 의도된 미지원 집합에 넣지 않았다(실파일 검증이 판정 실패를 가려내게 하려는 것이다). 글자 묶음·벡터 목록의 한도 진단도 `unsupported`(resource)에 남는다(3.8·3.9절). 읽기 실패 문구는 "픽셀 읽기 실패: …" / "마스크 읽기 실패: …" 꼴이다.

경고 쪽에는 `clip-offscreen-external-absent`·`clip-vector-external-absent`(데이터 청크가 없어 초기 색을 썼거나 빈 목록으로 읽었다), `clip-vector-list-unreadable`·`clip-vector-lists-unreadable`·`clip-text-unreadable`·`clip-adjustment-unreadable`·`clip-layer-effect-unreadable`·`clip-preview-unreadable`(보조 표·열을 읽지 못했지만 가져오기를 계속한다), `clip-layer-value-invalid`·`clip-layer-visibility-missing`(기본값으로 읽은 값, 3.3절), `clip-layer-effect-info-missing`·`clip-layer-effect-info-invalid`·`clip-layer-effect-version-unknown`(레이어 효과 설정, 3.11절), `clip-layer-gradient-info-missing`·`clip-layer-gradient-info-invalid`·`clip-layer-gradient-version-unknown`·`clip-layer-gradient-unreadable`(채움 설정, 3.12절), `clip-block-checksum-mismatch`(체크섬이 맞지 않아 블록의 데이터를 버렸다, 3.6절), `clip-external-duplicate-id`(같은 외부 ID가 둘 이상이면 처음 것만 쓴다), 글자 묶음·벡터 목록의 형식 진단(3.8·3.9절) 등이 남는다. 진단 목록은 전체 길이(`maxIssues`)와 **코드별 길이(50건)**를 모두 제한하고, 코드별로 넘친 건수는 `clip-issues-collapsed` 요약 한 건으로 붙는다(요약은 한도에 세지 않는다).

### 5.2 주입하는 SQLite 판독기의 약속

`ClipSqliteDatabase`는 `tableColumns(table)`(없으면 null)와 `select({table, columns, where?, distinct?, orderBy?, limit})`, `close()` 셋뿐이다. 가져오기는 일반 SQL을 만들지 않고 이 구조화된 요청만 보낸다.

- 표·열 이름은 상수와 `tableColumns` 결과에서만 온다. 판독기는 식별자를 검증해 인용하고, 값(`where.in`, 최대 500개)은 매개변수로 바인딩해야 한다.
- 열 모드 `length`는 큰 BLOB 열(`TextLayerString` `GradationFillInfo` `FilterLayerInfo` `ResizableImageInfo`)의 내용을 옮기지 않고 바이트 길이만 묻는다(TEXT도 DB 인코딩의 바이트 수이고, 판독기는 `octet_length(열)`로 묻는다. 다섯째 판까지는 TEXT를 글자 수로 세어, 맨 앞이 NUL인 TEXT 표지가 0으로 읽혀 종류 판정에서 빠지고 판독기가 셀을 엔진에 올렸다. 다섯째 판 검토). 벡터 연결 열 셋(`VectorNormalStrokeIndex` `VectorNormalFillIndex` `VectorNormalBalloonIndex`)은 S1 스키마 목록에서 `VectorObjectList.MainId`를 가리키는 정수 연결 열이라 레이어 행과 함께 수만 받는다(아래의 정수 열). 종류 판정은 획 연결 열이 NULL이 아닌지로 한다(레이어 행 판까지는 그 NULL 여부만 `present` 모드로 묻고 연결 값은 따로 물었다). 앞선 판은 이 열을 "큰 BLOB 열"에 넣었는데 틀린 서술이었다(7차 개정이 정정).
- 열의 `limit`은 판독기가 TEXT·BLOB 셀을 데이터베이스 안에서 앞부분만 잘라 돌려 달라는 요청이다. BLOB은 앞의 `limit`바이트, TEXT는 앞의 `(textLimit ?? limit) × 4`바이트(DB 인코딩의 바이트)다. 이름·UUID(4,096. TEXT도 4,096바이트까지만 받도록 `textLimit` 1,024), `Offscreen.Attribute`(1 MiB + 1. BLOB만 쓰므로 `textLimit` 0), `Offscreen.BlockData`·`VectorObjectList.VectorData`(4,096. 외부 ID는 ASCII라 TEXT도 4,096바이트까지만 받도록 `textLimit` 1,024), 텍스트 칸(칸 한도 + 1: 본문 65,537, 서식 65,537, 두 배열 1,048,577. 16행씩 묶어 요청한다), 미리보기 `ImageData`(한도), 색조 보정 설정 `FilterLayerInfo`(65,536 + 1, BLOB만 쓰므로 `textLimit` 0), 정수·실수 열(16, `textLimit` 0: 수는 그대로 오고 잘못 든 BLOB은 16바이트, TEXT는 빈 글자로 온다)에 쓴다. 정수 열에는 `Layer`의 정수 열 30개(벡터 연결 열 셋 포함)와 행 ID(`_PW_ID`), 칸 조회의 `MainId`, `Canvas`·`VectorObjectList`·`Mipmap`·`MipmapInfo`·`Offscreen`의 정수·실수 열이 든다. 이 열들은 수만 읽으므로 결과는 같다. `CanvasId`는 칸을 다시 읽을 때 레이어 행의 셀과 그대로 견주므로 TEXT도 받는다(16, TEXT는 64바이트까지). 다섯째 판 검토가 앞의 둘을 더했다: 그 판까지 정수 열은 `limit` 없이 셀 그대로 받아 정수 열에 든 24 MiB TEXT 하나가 레이어 행 조회에서 +48 MiB로 왔고, 이름·UUID와 `Attribute`는 TEXT가 BLOB의 4배 바이트까지 왔다. 그 전의 이력: 행 ID 판의 위치 조회는 `_PW_ID`·`CanvasId`를 자르지 않아 다른 캔버스 행의 큰 셀이 칸 조회 동안 남았고(행 ID 판 검토의 측정: 1 MiB `CanvasId`를 가진 행 200개로 +200 MiB), 칸 조회의 `MainId`는 레이어 행 판 검토가 더했다(행 ID가 되풀이된 표에서는 큰 BLOB `MainId`의 행이 칸 조회로 왔다). **이 요청이 막는 것은 큰 셀이 JavaScript 힙으로 옮겨지는 것뿐이다.** SQLite 엔진은 `substr`을 계산하려고 셀 전체를 엔진 메모리에 올릴 수 있다(2차 독립 검토의 측정, 2026-10-30: `node:sqlite`에서 96 MiB BLOB 한 칸에 `substr(열, 1, 16)`을 적용하자 프로세스 메모리가 약 48에서 143 MiB로 늘었고 `length(열)`은 늘지 않았다). 앞선 판은 "수백 MB짜리 셀이 메모리에 올라오지 않게 한다"고 적었는데 틀린 주장이었다. 32비트 wasm 힙 같은 곳의 판독기는 바이트 길이(`octet_length(열)`, SQLite 3.43 이상. 셀을 엔진에 올리지 않는다. TEXT의 `length(열)`은 글자 수라 잘못된 UTF-8에서 크기를 막지 못하고 셀도 엔진에 올린다. 레이어 행 판 검토의 측정)로 크기를 먼저 보고 상한보다 크면 셀을 읽지 않고 셀과 같은 형식의 표지 값(BLOB은 `limit`바이트 이하, TEXT는 UTF-16 `(textLimit ?? limit) × 4`단위 이하. `textLimit`이 0이면 빈 글자)을 돌려주는 식으로 만들어도 된다. 다만 앞부분을 값으로 쓰는 열(`TextLayerString`, 레이어 이름·UUID)에는 표지 값이 아니라 실제 앞부분을 돌려줘야 한다(표지 값을 돌려주면 그 값이 본문·이름으로 읽힌다. 병합 뒤 검토가 계약에 더함). 이 저장소의 테스트용 판독기는 늘 실제 앞부분을 돌려준다. 숫자 셀은 자르지 않고 그대로 돌려줘야 한다. 넘침을 알리는 `limit`(허용 상한 + 1)은 `Offscreen.Attribute`와 텍스트 칸에 쓴다(TEXT로 저장된 본문은 판독기가 `limit × 4`바이트로 자르므로 구현은 돌려받은 글자열의 UTF-16 길이가 칸 한도를 넘으면 넘친 것으로 판정한다. 그 바이트 안에는 늘 칸 한도보다 많은 UTF-16 단위가 든다). TEXT를 글자로 세지 않는 것은 SQLite의 글자 수가 첫 NUL에서 멈추고(`substr`·`length`), 잘못된 UTF-8에서는 첫 바이트 뒤의 이어짐 바이트(0x80~0xBF)를 몇 개든 한 글자로 세기 때문이다. 행 ID 판까지는 TEXT를 글자로 잘라 잘못된 UTF-8이면 셀 전체가 왔고(행 ID 판 검토의 측정: 8 MiB 칸 16행에서 조회 하나가 256 MiB), 행 ID 판은 글자로 자른 뒤 바이트도 잘랐지만 NUL이 든 글자는 첫 NUL에서 진단 없이 끊었다(레이어 행 판 검토. 그 전 판들도 같았다). 올바른 UTF-8이면 `limit`글자는 늘 `limit × 4`바이트 안에 든다. 잘린 끝의 불완전한 글자는 대체 문자로 읽힌다. 열의 `textLimit`은 셀이 TEXT일 때 `limit` 대신 쓰는 수다(TEXT는 이 수 × 4바이트). BLOB만 뜻이 있는 텍스트 서식·배열 칸, 미리보기 `ImageData`, `Offscreen.Attribute`와 정수 열은 0을 넘겨 TEXT 내용을 옮기지 않는다(형식을 알 수 있게 빈 글자가 온다). 판독기는 셀의 형식을 바꾸지 않는다: TEXT는 글자열로, BLOB은 BLOB으로 돌려주고, 빈 TEXT·빈 BLOB은 NULL이 아니라 빈 값으로 돌려준다(획 연결 열의 종류 판정이 NULL 여부에 기댄다). 빈 BLOB에 `substr`을 쓰면 NULL이 나오므로 테스트용 판독기는 `coalesce`로 빈 글자·빈 BLOB으로 되돌린다(레이어 행 판까지는 빈 BLOB을 NULL로 돌려줘, 빈 본문 BLOB이 묶음 0개로 읽혔다). 이것을 판독기의 의무로 계약에 적은 것은 다섯째 판 검토다: 그 판의 계약 예시 식 `substr(CAST(열 AS BLOB), …)`는 TEXT를 BLOB으로, 빈 값을 NULL로 돌려줘, 그대로 만든 판독기에서는 긴 TEXT 이름 하나로 가져오기가 멈추거나 획 연결 열이 빈 레이어의 종류가 바뀌었다. 가져오기는 돌려받은 셀이 이 약속보다 길면(BLOB은 `limit`바이트, TEXT는 `(textLimit ?? limit) × 4` UTF-16 단위 초과) `reader-failed`로 멈춘다(레이어 행 판 검토가 더함: 옛 계약대로 TEXT를 글자로만 자르는 판독기는 진단 없이 5.3절의 상한을 넘었다). 진단 문구는 셀의 형식과 길이, 상한을 적는다(다섯째 판 검토: 그 판은 TEXT에도 BLOB 상한 `limit`을 적어, `textLimit` 0인 칸의 세 글자 TEXT를 65,537보다 길다고 적었다). 이름·UUID는 허용 문자 수(`maxTextCharacters`, 기본 1,024)가 아니라 그 4배인 4,096바이트를(TEXT는 `textLimit` 1,024 × 4), 외부 ID는 4,096바이트를 요청하며 넘침을 따로 알리지 않는다(기본 한도 + 1개의 UTF-16 단위는 UTF-8로 3,075바이트 이하라 늘 이 안에 든다).
- 레이어 칸의 묶음 조회(`chunked-sqlite-layer-cells.ts`). 텍스트 칸은 레이어 id 16개씩 칸을 한 번에 읽는다. 색조 보정 설정도 같은 방법으로 레이어 16개씩 읽는다(8차 개정, 3.10절). 레이어 효과 설정도 같다(9차 개정, 3.11절. 칸마다 65,536 + 1바이트). `Layer`에 `_PW_ID` 열이 있으면 `readClipLayerRows`가 레이어 행을 읽을 때 행 ID와 `CanvasId` 셀도 함께 받아 두고(`ClipLayerRow.rowId`·`canvasCell`), 칸은 그 행 ID로 묻는다(`where: { column: "_PW_ID", in: 행 ID }`, 한도는 레이어 수). `_PW_ID`는 S1 02가 적은 SQLite 행 ID(AUTOINCREMENT)이고, S1의 스키마 목록에서 `.clip` 719개 모두의 `Layer`에 있다. 돌아온 행은 `MainId`·행 ID가 그 레이어 행과 같고 `CanvasId` 셀이 그 행의 셀과 같은 값일 때만 받으며, 같은 레이어의 행이 두 번 오면 처음 것만 쓴다. 캔버스는 레이어 행의 셀과 그대로 견주므로 `CanvasId`가 TEXT 친화도인 표의 '1.0'처럼 SQL 비교로만 그 캔버스인 값도 맞는다. 그래서 행 ID가 행 ID 별칭인 표에서는 칸이 레이어 속성을 읽은 바로 그 행에서 오고(같은 `MainId`의 행을 판독기가 어느 순서로 주는지에 기대지 않는다), 되풀이된 `MainId`나 다른 캔버스의 행은 이 조회에 들지 않으며, 묶음마다 조회는 한 번이다. 행 ID가 안전 정수가 아니거나, 같은 캔버스에 `MainId`와 행 ID가 모두 같은 행이 또 있어 가려낼 수 없는 레이어(`rowId` null)는 칸을 읽지 않고 알린다. 행 ID가 되풀이된 표(`_PW_ID`가 행 ID 별칭이 아닌, S1 목록 밖의 표)에서 같은 행 ID의 다른 행이 한도를 채우면 받지 못한 레이어만 `MainId`로 한 번 더 묻는다(한도는 그 수, 같은 조건의 행만 받는다). 행이 한도보다 적게 왔으면 다른 행에 밀린 것이 아니므로 다시 묻지 않는다. 그래서 묶음마다 조회는 2번 이하다. 끝내 받지 못한 레이어는 `clip-layer-rows-crowded`(semantic, 레이어 수)로 알린다. 열 하나의 조건과 한도로 묻는 한, 손상 행이 두 조회의 한도를 모두 채우는 것은 막을 수 없다(손상 행이 놓친 레이어의 `MainId`와 다른 레이어의 행 ID를 함께 가지면 그 레이어들은 알리고 읽지 않는다. 레이어 행 판 검토. S1 목록 밖의 조작된 표에서만 생긴다). `Layer`에 `_PW_ID` 열이 없으면(S1의 목록에는 그런 파일이 없다) 칸을 `MainId`로 한 번만 묻고(한도는 id 수), `CanvasId`(16)를 레이어 행의 셀과 견주어 다른 캔버스의 행은 받지 않는다. 이때는 한도에 닿았을 때 경계와 그보다 큰 id 가운데 행을 받지 못한 것과 다른 캔버스의 행만 온 id를 알린다. 같은 캔버스에 `MainId`가 되풀이된 레이어는 어느 행의 칸인지 가려낼 수 없어 묻지 않고 알린다(다섯째 판 검토: 그 판까지는 레이어 속성은 처음 행에서, 칸은 `MainId` 순서로 처음 온 행에서 읽어, 파일이 둔 색인이 두 조회의 순서를 갈라 놓으면 이름과 칸이 다른 행에서 왔다. 행 ID가 있는 표는 넷째 판이 풀었다). 레이어 행 없이 부르면(시험·도구의 직접 호출) 캔버스를 정수로 읽어 견준다. 벡터 연결 열 셋은 정수 칸이라 레이어 행을 읽을 때 함께 읽고 따로 묻지 않는다(레이어 행 판까지는 텍스트 칸처럼 500개씩 따로 물었다).

  지난 판들은 `MainId`로 묻는 조회를 다시 물었다. 7차 개정 병합본은 남은 id가 없어질 때까지 되물어 손상된 표가 묶음마다 조회를 묶음 크기만큼(연결 열 500번, 텍스트 칸 16번) 늘릴 수 있었다(병합 뒤 검토의 측정: 6.8 MB 파일에서 가져오기가 28 ms에서 4.1초로). 후속 개정의 첫 판은 남은 id를 모두 한 번 다시 물어, 다른 캔버스 행이 많이 붙은 id 하나가 둘째 조회에서도 맨 앞에 와 묶음 전체를 밀어냈다(수정분 검토). 둘째 판은 경계로 나눠 다시 물었지만, 첫 조회에 경계가 없을 때와 경계 id를 다시 묻는 한도에 결함이 남았다(수정분 재검토). 셋째 판(행 ID 판)은 `MainId`·`_PW_ID`·`CanvasId`만 읽는 위치 조회로 행 ID를 골라 칸을 읽었다. 행 ID 판 검토가 그 판에서 결함 다섯을 더 확인했다.
  - 같은 `MainId` 행의 순서는 판독기 계약이 정하지 않는다. 그래서 파일이 둔 색인(`Layer(MainId DESC)` 등)이 있으면 레이어 속성과 칸이 다른 행에서 왔다(지난 판들도 같았다).
  - 위치 조회의 한도(id 수 × 64행)는 묶음이 함께 쓰는 몫이었다. 그래서 앞 id가 몫을 다 쓰면 경계의 이웃 레이어가 빠졌다.
  - 위치 조회가 `_PW_ID`·`CanvasId`를 자르지 않아 큰 셀이 칸 조회 동안 남았다.
  - 행 ID가 되풀이된 표에서 칸 조회의 한도를 다른 행이 채우면 다시 묻지 않았다(레이어 16개 묶음에서 15개, 500개 묶음에서 499개를 잃었다).
  - `CanvasId`가 TEXT 친화도인 표에서는 SQL과 JS의 캔버스 판정이 갈려 칸이 진단 없이 빠졌다.

  그래서 행을 고르는 일을 `readClipLayerRows` 한 곳에 두었다(넷째 판, 레이어 행 판). 레이어 행 판 검토가 그 판에서 다음을 더 확인했다.
  - 행 ID로 읽을 때 캔버스를 다시 보지 않아, 행 ID가 되풀이된 표에서 다른 캔버스의 행이 `MainId`·행 ID까지 같으면 그 칸을 진단 없이 읽었다.
  - 같은 캔버스에 `MainId`·행 ID가 같은 행이 둘이고 색인이 순서를 바꾸면 이름과 칸이 다른 행에서 왔다(지난 판들도 같았다).
  - 칸 조회의 `MainId`를 자르지 않았고, 벡터 연결 열 조회도 텍스트 칸과 같은 한도 문제를 안고 있었다.

  그래서 캔버스를 레이어 행의 셀과 견주고, 가려낼 수 없는 행은 알리며, 연결 열은 레이어 행과 함께 읽게 했다. 래스터 연결(`Mipmap`·`MipmapInfo`·`Offscreen`)의 조회는 아직 이렇게 읽지 않지만, 빠진 레이어는 픽셀 연결 실패로 `unsupported`에 남아 조용히 빠지지는 않는다.
- 정수 셀은 `bigint`로 돌려줘도 된다(권장: 2^53을 넘는 값이 조용히 뭉개지지 않는다). 가져오기는 안전 정수로 환산하고, 안전 범위를 벗어나면 "값 없음"으로 본다(8절의 한계).
- 판독기는 읽기 전용·방어 모드로 열어야 한다(신뢰할 수 없는 파일). 테스트·검사용 `node:sqlite` 판독기는 읽기 전용으로 열고 `PRAGMA trusted_schema = OFF`를 건다. DB 구간은 복사하지 않고 비공개 사본의 **보기**로 넘기므로 판독기는 열기 전에 필요한 만큼 가져가야 하고 그 보기를 고치면 안 된다. 가져오기는 돌려받은 행 수(`limit` 이하)와 행마다 열 수를 확인하고 어기면 `reader-failed`로 던진다.
- 판독기는 **일반 표만** 읽어야 한다(4차 개정에서 계약에 적었다): `tableColumns`는 같은 이름이 뷰나 가상 표면 표가 없는 것으로 보고 null을 돌려준다. 뷰를 읽으면 파일이 정한 질의(재귀 CTE 등)가, 가상 표를 읽으면 그 모듈의 코드가 실행되고 그 시간은 가져오기의 한도와 중단 신호 밖이다. 테스트·검사용 `node:sqlite` 판독기는 `sqlite_master`의 정의 글자가 `CREATE TABLE`로 시작하는 표만 표로 보고(SQLite는 일반 표의 정의 글자를 이 접두사로 정규화해 적는다. 정의 글자에 주석을 끼운 가상 표도 표가 아니다), 이름은 SQLite처럼 ASCII 대소문자만 무시해 비교하며, 일반 표가 아닌 이름의 `select`는 던진다. 종류를 `PRAGMA table_list`로 묻지 않는다(그 질의는 가상 표의 모듈을 연결한다).
- **한계**: SQLite 엔진 안의 자원(뷰·재귀 CTE로 만든 느린 질의 등)은 판독기가 제한해야 한다. 가져오기는 엔진이 돌려준 뒤의 행 수·바이트만 제한한다. 앱에서는 작업자(worker)에서 시간 제한과 함께 쓰는 것을 권한다.

### 5.3 자원 한도

기본값은 `CLIP_DOCUMENT_LIMITS`(호출자는 낮추기만 할 수 있다). 2차 개정에서 `maxSourceBytes`를 2,147,483,647에서 1 GiB로 낮췄고(입력을 비공개 사본으로 한 번 복사하므로 그만큼의 연속 메모리가 필요하다), `maxLayerPixels`를 67,108,864에서 134,217,728로 올렸다(A3·600 dpi는 약 69.7 M 픽셀이다). `maxInflatedBytes`로 새로 생겼던 해제 작업량 한도는 3차 개정에서 레코드 순회·출력 버퍼 만들기·공유 복사본까지 세는 **`maxWorkBytes`**(기본 4 GiB)로 바뀌었다. 입력 복사 이야기를 보태면, SHA-256을 `crypto.subtle.digest`로 구하는 동안 플랫폼이 입력을 한 번 더 복사하므로 `maxSourceBytes`급 입력의 최고 메모리는 입력 크기의 약 2배다(2차 독립 검토의 측정: 200 MiB 입력에서 프로세스 메모리가 약 203 MiB 늘었다). 레이어 이름·UUID 열은 `maxTextCharacters`로 자르기 전에 칸마다 4,096바이트, 곧 UTF-16 코드 단위 4,096개까지 일시적으로 올라온다(최악 약 330 MB: 2바이트 글자열 8 KiB × 2열 × 20,001행. 잘못된 UTF-8이면 바이트마다 대체 문자 하나가 되어 이 최악에 닿고, 행의 다른 칸까지 더하면 조회 하나가 약 380 MB다. 2026-11-30 Node 24.22.3에서 잰 값: 레이어 1,000개의 두 칸을 20,000바이트 TEXT로 채우면 레이어 행 조회가 GC 뒤 힙으로 잘못된 UTF-8 +18.3 MiB, ASCII +10.6 MiB, BLOB이면 +3.0 MiB다 — 파일 크기에 비례해 증폭은 아니지만 어느 예산에도 잡히지 않는다). 정수 열은 수만 받는다(잘못 든 BLOB은 셀마다 16바이트, TEXT는 빈 글자. `CanvasId`의 TEXT는 64바이트까지). 다섯째 판까지는 이름·UUID의 TEXT를 16,384바이트까지 받아 최악이 약 1.3 GB였고(다섯째 판 검토의 측정: 레이어 1,000개의 두 칸을 20,000바이트 TEXT로 채우면 레이어 행 조회가 ASCII +34.0 MiB, 잘못된 UTF-8 +65.1 MiB. 잘못된 UTF-8의 한 꼴(C0 80…)은 넷째 판도 같았다), 정수 열은 셀 그대로 받아 입력 크기로만 묶였다.

| 한도 | 기본값 | 넘으면 |
| --- | --- | --- |
| `maxSourceBytes` | 1,073,741,824 | `source-too-large` |
| `maxLayers`(루트 제외) | 20,000 | `limit-exceeded` |
| `maxGroupDepth` | 64 | 그 아래를 읽지 않고 경고 |
| `maxCanvasDimension` | 262,144 | `limit-exceeded` |
| `maxLayerPixels`(오프스크린 하나) | 134,217,728 | 그 오프스크린만 `unsupported` |
| `maxDecodedBytes`(출력 버퍼 합계) | 1,073,741,824 | 이후 오프스크린은 `unsupported` |
| `maxWorkBytes`(디코드 작업량 누계, 되돌려 주지 않음) | 4,294,967,296 | 이후 오프스크린은 `unsupported` |
| `maxPreviewBytes` | 33,554,432 | 미리보기를 읽지 않고 경고 |
| `maxTextCharacters` | 1,024 | 이름·UUID를 자름 |
| `maxIssues` | 500 | 목록을 자르고 건수를 한 건으로 요약 |

실제 파일과 기본값(7차 개정이 보충): S1 스키마 목록의 `ExternalChunk.Offset`(파일 처음에서 `CHNKExta`까지의 바이트 수) 최댓값이 1,415,379,549라서 1 GiB보다 큰 실제 `.clip`이 있다. 기본 `maxSourceBytes`로는 그런 파일을 `source-too-large`로 거부한다. 또 S1 10의 펼침 예(폭 297 mm 쪽 둘을 이은 600 dpi 펼침, 폭 14031 px)는 높이를 미리보기 크기(1753×1240, 캔버스의 약 1/8)에서 역산하면 약 9,920 px라서 전면 레이어가 약 1.39억 픽셀로 기본 `maxLayerPixels`를 넘는다(계산값). 둘 다 8절의 남은 일이다.

블록 수준의 고정 상한(`chunked-sqlite-blocks.ts`): 오프스크린 하나의 블록 수 16,384(`CLIP_BLOCK_LIMITS.maxBlocks`), 레코드 하나의 압축 길이 ≤ 해제 후 크기 + 1/8 + 1,024바이트(zlib이 만드는 스트림은 `compressBound` 안이므로 정상 파일은 닿지 않는다), 블록 하나를 푸는 zlib 스트림의 DEFLATE 블록 수 256(정상 스트림은 수십 개 안쪽).

**CPU·메모리 방어(3차 개정)**
- 검증 순서: 레코드 표식·길이, 해제 후 크기의 형식 일치, 압축 길이 상한을 먼저 모두 확인한 뒤에야 출력 버퍼를 예약·할당한다. **레코드 구조가 깨진 입력은 버퍼를 잡지 않는다.** 블록 안의 zlib 본문이 깨진 입력은 풀어 봐야 알 수 있어 버퍼가 이미 잡힌 뒤 실패한다. 앞선 판의 "손상된 스트림이 큰 버퍼를 잡았다 버리지 않는다"는 구조가 깨진 경우에만 맞는 말이었고(2차 독립 검토 지적), `chunked-sqlite-document-budget.test.ts`의 "압축을 풀다 실패한…" 시험이 그 동작을 보여 준다.
- 예산은 둘이다. ① 출력 예산 `maxDecodedBytes` = **지금 살아 있는** 출력 버퍼의 합. 풀다 실패한 버퍼와 레이어에 붙이지 못한 버퍼의 몫은 돌려준다. ② 작업량 예산 `maxWorkBytes` = **돌려주지 않는 누계**(바이트로 환산): 오프스크린마다 `레코드 수 × 1,024`(`CLIP_RECORD_COST_BYTES`), 출력 버퍼 크기(할당과 초기 색 채움), 데이터가 있는 블록마다 `해제 후 크기`, 그 블록을 푸는 동안 DEFLATE 블록마다 그 머리를 읽기 전에 8,192(`CLIP_DEFLATE_BLOCK_COST_BYTES`. 해제기의 `onBlock` 훅으로 센다), 공유 오프스크린의 복사본 크기. 3차 개정까지는 해제가 성공한 뒤 `DEFLATE 블록 수 × 8,192`를 한꺼번에 세어, 도중에 실패하는 스트림은 표를 만드는 데 쓴 CPU가 작업량에 잡히지 않았다(세 번째 독립 검토 지적). 4차 개정부터는 실패하는 스트림도 실패한 블록까지 세고, 성공한 스트림의 합계는 같다. ②가 없던 앞선 판은 ①이 환급돼 되풀이를 막지 못했다: 레이어 20,000개가 서로 다른 거대한(1.3억 픽셀, 512 MiB) 오프스크린을 가리키고 모두 실패하거나 위치 때문에 버려지는 약 175 MB 입력이 오프스크린마다 큰 버퍼를 만들고 채웠다 버려 CPU 시간이 사실상 무제한이었다(2차 독립 검토의 외삽: 512 MiB 채움 약 0.3~1초 × 20,000회). 이제 작업량이 4 GiB에서 멈추므로 그런 입력은 큰 버퍼 몇 개(8개 안팎)를 만들고 끝난다. 정상 문서가 쓰는 작업량은 출력 크기의 약 2.3~2.9배다(2026-10-30 로컬 측정, 스크래치 스크립트로 Node zlib 수준 1이 만든 327,680바이트 블록 4종을 풀어 `(출력 262,144 + 해제 후 크기 327,680 + DEFLATE 블록 수 × 8,192 + 레코드 1,024) / 출력`을 계산: 무작위 2.91, 그라데이션+잡음 2.79, 단색 띠 2.29, 알파 평면 255 + 무작위 색 2.79; DEFLATE 블록은 1~21개). 그래서 기본값 4 GiB는 출력 예산(1 GiB)을 가득 채운 정상 문서(약 2.9 GiB)도 받는다.
- **작업량과 걸리는 시간(실측)**: 비용 상수는 최악 입력이 작업량 1바이트당 잡음 블록과 비슷한 시간을 쓰도록 맞췄다. 2026-10-30 이 환경(Node 22.22.0, 4 vCPU, 가벼운 다른 프로세스 하나가 도는 상태, 각 3회 실행, 스크래치 스크립트)에서 ① 무작위 RGBA 블록(허프만 부호화된 리터럴을 푸는 데 약 5.5 ms, 복사에 약 0.5 ms) 한 블록 해독 6.8~8.2 ms, 작업량 754,688바이트(약 9~11 ns/바이트), ② DEFLATE 블록 256개를 모두 15비트 동적 부호로 채운 블록 31~36 ms, 작업량 2,688,000바이트(약 12~13 ns/바이트. 15비트 표 하나를 만드는 데 약 100~150 µs, 보통 크기의 표는 약 12 µs), ③ 데이터 없는 블록 16,384개의 띠(출력 16 MiB) 31 ms, 작업량 33,554,432바이트(약 0.9 ns/바이트. 레코드 하나를 훑는 데 약 1.1 µs, 초기 색 채움은 바이트당 약 0.8 ns라 이 두 상수는 시간보다 넉넉하다). 이 속도로 기본 예산 4 GiB를 다 쓰는 데 ①은 약 39~47초, ②는 약 50~57초, ③은 약 4초가 걸린다. 압축이 잘 되는 정상 그림은 이보다 빠르다. 수치는 이 환경의 것이고 기기마다 다르다.
- 얇은 띠 하나가 블록 수천 개를 푸는 입력은 출력 크기(가장자리 블록을 잘라 센다)가 작아 ①로 막을 수 없는데, ②의 `해제 후 크기` 항이 막는다.
- 초기 색 채움은 첫 픽셀을 쓴 뒤 이미 쓴 구간을 두 배씩 복사해 가므로 픽셀마다 쓰는 반복보다 훨씬 빠르다(그래도 비용은 작업량에 센다).
- 같은 오프스크린을 가리키는 레이어들은 **한 번만 풀고** 첫 레이어가 원본 버퍼를, 나머지가 출력 예산을 잡은 복사본을 받는다. 복사본을 만들었다가 위치가 범위를 벗어나 버려도 출력 예산은 돌려주지만 작업량은 돌려주지 않는다.
- 데이터 없는 블록만 있는 오프스크린(블록 16,384개 포함)은 풀지는 않지만 레코드 순회와 출력 버퍼 비용(`레코드 수 × 1,024 + 출력 크기`)은 센다. 앞선 판의 "해제 작업량이 0이다"는 CPU가 0이라는 뜻이 아니었다.

출력 버퍼는 만들기 직전에 바이트 수를 출력 예산에 반영한다. 레이어를 모두 먼저 풀고 마스크 값은 그 뒤에 풀어 마스크가 레이어의 몫을 줄이지 않는다. 블록 해독기(`stepClipOffscreenDecode`)는 generator라서 데이터가 있는 블록 64개마다 `yield`하고, 가져오기는 그때마다 `pace()`를 부른다. 오프스크린 하나를 시도할 때마다(**성공이든 실패든**) 그리고 레이어 하나를 읽은 뒤에도 `pace()`를 부른다(앞선 판은 성공한 뒤에만 불러, 실패하는 오프스크린이 줄줄이 이어지면 중단 신호를 16개마다 한 번만 봤다). `pace()`는 부를 때마다 중단 신호를 확인하고 마지막 양보 뒤 25 ms 이상 지났을 때만 이벤트 루프에 양보한다(시계를 주입할 수 있어 24/25/26 ms 경계를 시험한다).

zlib 해제기(`inflateZlib`)는 `DecompressionStream` 대신 순수 구현이다: 출력 상한(`maxOutputBytes`)·기대 크기(`expectedBytes`)·DEFLATE 블록 수 상한(`maxBlocks`)을 강제하고, 헤더·FDICT·Adler-32를 확인하며, 잘림·압축 폭탄에 정해진 오류만 낸다. 불완전한 부호 집합과 EOB만 있는 부호 같은 드문 경우도 zlib과 같게 받아들이거나 거부한다. Node `zlib`과 수준·전략·`memLevel`·`windowBits`(9, 12, 15)를 바꿔 가며 같은 결과를 내는지 대조하고, DEFLATE를 비트 단위로 직접 쓰는 빌더(`deflate-writer.ts`)로 Node `zlib`이 만들지 못하는 스트림(과다 구독·불완전 부호·15비트 부호·범위를 벗어난 개수·반복 부호의 경계)을 시험한다.

**글자 묶음·벡터 목록의 고정 한도(7차 개정).** `ClipDocumentLimits`에 없는 고정값이라 호출자가 바꿀 수 없고, 디코드 예산(`maxDecodedBytes`·`maxWorkBytes`)에도 세지 않는다.

| 한도 | 값 | 넘으면 |
| --- | ---: | --- |
| `CLIP_TEXT_LIMITS.maxGroupCharacters`(묶음 하나의 본문, UTF-16 코드 단위) | 16,384 | 자르고 `clip-text-truncated` |
| `CLIP_TEXT_LIMITS.maxGroups`(레이어당 묶음) | 256 | 넘는 묶음을 읽지 않고 `clip-text-groups-exceeded` |
| `CLIP_TEXT_LIMITS.maxRecordsPerGroup` | 1,024 | 나머지 레코드를 읽지 않고 `clip-text-records-exceeded` |
| `CLIP_TEXT_LIMITS.maxStringCellBytes`(`TextLayerString`) | 65,536 | 앞부분만 본문으로 읽고 `clip-text-truncated` |
| `CLIP_TEXT_LIMITS.maxAttributesCellBytes`(`TextLayerAttributes`) | 65,536 | 서식을 읽지 않고 `clip-text-cell-oversized` |
| `CLIP_TEXT_LIMITS.maxArrayCellBytes`(두 배열 칸 각각) | 1,048,576 | 그 배열을 읽지 않고 `clip-text-cell-oversized` |
| `CLIP_TEXT_DOCUMENT_LIMITS.maxCharacters`(본문과 글꼴 이름) · `maxRecords` · `maxGroups`(문서 전체, 빈 묶음도 셈) | 4,194,304 · 262,144 · 262,144 | 넘긴 레이어까지 읽고 멈추며 `clip-text-document-limit` |
| `CLIP_VECTOR_LIMITS.maxObjectsPerList` | 262,144 | 나머지 객체를 읽지 않고 `clip-vector-objects-exceeded` |
| `CLIP_VECTOR_LIMITS.maxPointsPerObject` | 1,048,576 | 그 객체부터 읽지 않고 `clip-vector-points-exceeded` |
| `CLIP_VECTOR_DOCUMENT_LIMITS.maxLists`(문서 전체 목록) | 65,536 | 그 뒤 목록을 읽지 않고 `clip-vector-document-limit`. 다 읽지 못한 레이어는 `listsTruncated` |
| `CLIP_VECTOR_DOCUMENT_LIMITS.maxObjects`(문서 전체 객체, 점 없는 객체 포함) | 262,144 | 그 객체부터 읽지 않고 뒤의 목록은 비우며 `clip-vector-object-budget-exceeded` |
| `CLIP_VECTOR_DOCUMENT_LIMITS.maxPoints`(문서 전체 점) | 4,194,304 | 그 객체부터 읽지 않고 뒤의 목록은 비우며 `clip-vector-point-budget-exceeded` |

점 하나는 결과에서 24바이트(타입 배열 넷)라 문서 한도까지 약 96 MiB다. 18차 개정부터 104·120바이트 점은 조종점 16·32바이트(객체마다 타입 배열 하나)가 더해져 각각 약 160·224 MiB다. 같은 개정에서 문서 한도를 채운 입력(객체 262,144개 × 점 16개)으로 결과가 붙잡는 메모리를 쟀다(Node 24.22.3, GC 뒤 힙과 배열 버퍼): 점 크기 88이 407 MiB, 104가 521 MiB, 120이 585 MiB였다. 입력도 점 크기만큼 커서(약 392·459·526 MB) 입력 바이트당 결과는 1.1~1.2배로 비슷하다. 텍스트 칸은 조회 하나에 16행 이하만, 칸마다 `칸 한도 + 1`로 요청한다(BLOB은 바이트라 배열 칸 둘이 각각 1 MiB까지). TEXT 칸은 판독기가 앞의 `(칸 한도 + 1) × 4`바이트로만 자르고(글자로 세지 않는다), 서식·배열 칸의 TEXT는 옮기지 않는다(5.2절). 묶음의 행은 다 푼 뒤 다음 묶음을 묻기 전에 버린다(시험이 약한 참조로 고정한다: 버리지 않으면 첫 묶음의 행 16개가 다음 칸 조회 동안 남는다). 그래서 한꺼번에 들고 있는 칸 데이터는 칸이 BLOB이면 약 34 MiB(16행)이고, 본문 칸이 잘못된 UTF-8의 TEXT면 행마다 약 0.5 MiB가 더해져 약 41 MiB 이하다. 2026-11-29 Node 24.22.3에서 잰 값(텍스트 레이어 48개, 칸 조회마다 GC 뒤 그 조회가 돌려준 행의 힙과 배열 버퍼, `_PW_ID`가 없는 표에서도 같다): 칸 넷을 칸 한도 + 1바이트의 BLOB으로 채우면 최대 +34.0 MiB, 그 가운데 본문을 이어짐 바이트로 채운 8 MiB TEXT로 바꾸면 +41.0 MiB, 칸 넷을 모두 4바이트 글자의 TEXT로 채우면 +4.0 MiB였다. 행 ID 판까지는 TEXT 칸을 글자로만 잘랐다. 그래서 본문이 잘못된 UTF-8이면 칸 전체가 왔다(같은 입력에서 조회 하나가 +289 MiB). 경계로 나눠 다시 묻던 판은 묶음의 행을 다음 묶음의 조회 동안에도 쥐고 있었다(수정분 재검토의 측정: 정상 파일에서 약 68 MiB(32행), 손상 입력에서 약 100 MiB(47행)). 결과에는 자른 본문만 남는다. V8에서는 잘라 낸 글자열이 원래 글자열을 붙잡으므로(측정: 8 MiB 글자열 여덟 개를 16,384자로 자른 결과만 쥐어도 원래 글자열 144 MiB가 남았다) 자른 본문·이름은 사본으로 만든다(`truncateClipText`). 레이어 행 판까지는 그렇게 하지 않아, 텍스트 레이어마다 본문 칸과 배열 칸의 묶음 글자열이 결과와 함께 남았다(레이어 행 판 검토의 계산: 레이어당 약 2 MiB까지. 측정: 약 1 MiB의 잘못된 UTF-8 묶음을 가진 텍스트 레이어 32개에서 결과를 쥔 채 +32.6 MiB가 +1.7 MiB로). 사본을 만드는지는 기능 시험으로 가려낼 수 없어 이 측정으로만 확인했다. 색조 보정 설정(8차 개정)은 조회 하나에 16행 × 64 KiB(약 1 MiB) 이하이고, 결과에는 설정 바이트의 사본이 문서 전체 16 MiB까지 남는다(S1 목록의 가장 긴 값은 4,168바이트다. 3.10절). 레이어 효과 설정(9차 개정)도 조회 하나에 16행 × 64 KiB 이하이고, 결과에는 효과 종류와 테두리 설정 값만 남아 바이트 사본이 없다(R0의 BLOB은 610바이트다). 1비트 오프스크린의 출력은 8비트와 같은 크기(회색은 RGBA8, 마스크는 한 바이트)이고 디코드 예산(`maxDecodedBytes`)에 같게 센다. **객체·묶음 하나의 크기(측정)**: 2026-11-29 Node 24.22.3에서 스크래치 스크립트로 잰 힙 증가(배열 버퍼 포함)는 점 없는 벡터 객체(입력 76바이트) 약 330바이트, 점 1개짜리 객체(입력 164바이트) 약 1.3 KB(객체마다 타입 배열 넷을 따로 만든다), 빈 글자 묶음(입력 4바이트) 약 150바이트였다. 7차 개정 초안은 문서 전체의 객체 수와 묶음 수에 상한이 없었고 같은 외부 블록을 가리키는 목록 행을 행마다 다시 풀었다. 그래서 점 없는 객체 262,144개(약 20 MB)로 채운 블록 하나를 행 N개가 가리키면 N × 약 310 MB가 늘었다(독립 검토의 측정: N = 4에서 힙 1.2 GB, 진단 없음). 독립 검토 뒤 객체 수(262,144)와 묶음 수(262,144)에 문서 상한을 두고 같은 블록은 한 번만 풀도록 고쳤다. 점 없는 객체는 얼린 빈 점 묶음 하나를 함께 쓴다. 이제 입력 대비 증폭이 가장 큰 경우는 점 1개짜리 객체로 객체 상한을 채운 약 340 MB(262,144 × 1.3 KB, 입력 약 43 MB)와 빈 묶음 상한의 약 39 MB다. 여러 상한을 함께 채운 최악은 이보다 크다(병합 뒤 검토의 측정과 계산값): 벡터는 점 16개짜리 객체 262,144개로 객체·점 상한을 함께 채우면 약 420 MB(객체당 약 1.6 KB, 입력 약 390 MB)이고, 텍스트는 묶음마다 글자 16자와 레코드 하나를 두면 글자·레코드·묶음 상한을 함께 채우며, 레코드 종류에 따라 뜻을 모르는 레코드의 약 110 MB(묶음당 약 420바이트)에서 네 모서리 레코드 64의 약 170 MB(묶음당 약 656바이트, 입력 약 25 MB)까지다(수정분 검토의 측정). 글꼴 이름은 수정분 검토 전에는 어느 문서 한도에도 세지 않아 입력 크기로만 묶였다(긴 이름이면 입력의 약 2배). 이제는 문서 글자 수에 센다. 텍스트 문서 한도는 레이어를 다 푼 뒤에 보므로 마지막 레이어 하나만큼 더 넘을 수 있다(칸 한도 때문에 묶음 256개, 레코드 약 13만 개, 글자 약 218만 자까지: 본문 약 106만 자와 글꼴 이름 약 111만 자. 수정분 재검토의 측정). 목록 하나에 타입 배열 넷을 두고 객체가 그 구간을 가리키게 하면 벡터 쪽 값을 줄일 수 있다(8절). 벡터 목록은 하나를 풀기 전마다 `pace()`를 부른다. 목록 하나(객체 262,144개까지)를 푸는 동안에는 양보하지 않는다.


### 5.4 레이어를 하나씩 넘기기(`pixelSink`, 11차 개정)

R0의 큰 문서는 렌더 오프스크린의 첫 단계만 더해도 0.27~16.9 GiB라서, 모든 픽셀을 결과 하나에 담는 가져오기는 `maxDecodedBytes`(1 GiB)를 넘는다(7.1절). 그래서 넘겨받는 함수를 주면 픽셀과 마스크 값을 풀자마자 레이어마다 넘기고 결과에는 싣지 않는 길을 더했다. 주지 않으면 앞선 판과 같다.

| 항목 | 넘겨받는 함수가 없을 때(앞선 판과 같다) | 넘겨받는 함수가 있을 때 |
| --- | --- | --- |
| 결과의 `pixels`·`mask.values` | 버퍼 | null. 같은 버퍼를 `ClipPixelDelivery`(`index`, `id`, `target: "pixels" \| "mask"`, `extent`, `data`)로 넘긴다. 레이어 순서대로 픽셀을 모두 넘긴 뒤 마스크를 넘기고, 함수가 끝나야(약속이면 풀려야) 다음 레이어를 푼다 |
| `maxDecodedBytes` | 모든 출력 버퍼의 합 | 아직 넘기지 않은 버퍼의 합(넘긴 버퍼의 몫은 되돌려 받는다). R0에서 가장 큰 버퍼는 271 MiB였다 |
| `maxWorkBytes` 기본값 | 4 GiB | `CLIP_STREAMING_MAX_WORK_BYTES` 16 GiB(호출자는 낮추기만 할 수 있다). R0의 큰 문서는 잘라 담아도 작업량이 최대 9.8 GiB였다. 작업량은 남는 메모리가 아니라 누적 계산량이고 중단 신호로 멈출 수 있다 |
| 잘라 담기 | 하지 않는다(`extent`는 오프스크린 전체) | 초기 값이 비어 있으면(색·회색은 알파 0, 마스크는 255 = 보임. 마스크 바깥은 보통 보임이라는 명세 서술과 같은 값) 저장된 블록이 덮는 사각형(블록 격자 단위)으로 잘라 담고 `extent`도 그 사각형이다. 저장된 블록이 없으면 크기 0의 `extent`이고 넘기지 않는다. R0에서 출력이 0.12~0.77배로 줄었다 |
| 같은 오프스크린을 함께 쓰는 레이어 | 첫 레이어가 원본, 나머지가 복사본 | 마지막 레이어가 원본, 앞 레이어가 원본에서 만든 복사본을 받는다(함수가 넘겨받은 버퍼를 바꾸거나 넘겨도 다음 복사본이 온전하다) |
| 함수가 던지면 | — | 가져오기를 멈추고 그 오류를 그대로 던진다(DB는 닫는다). 넘긴 뒤마다 중단 신호를 확인한다 |

R0 26개를 넘겨받는 함수로 가져온 결과는 7.1절 끝에 있다.

---

## 6. 검증

- 합성 문서 단위 테스트(7절의 표본이 없을 때 가능한 전부): 트리 평탄화(순환·끊긴 연결·깊이·형제), 속성 환산, 위치 합산(경계 ±(2^31−1) 포함, 마스크는 x만·y만·합), 색 형식·초기 색, 마스크(초기 값 0·1·128·255), 종류 판정(우선순위 조합과 표지 열의 값 형식), 컷 틀 폴더, 캔버스 단위 환산(필드별 오류 문구 포함), 미리보기(길이 물음 `limit` 1, 서명 8바이트 각각, 한도 경계, 읽기 실패 시 경고), 컨테이너·DB 오류, 판독기 약속 위반과 실패(오류 문구와 200자 자름), 열기·조회·열기 직후·해독 도중의 중단, 레이어 하나의 픽셀 실패, 같은 오프스크린을 가리키는 레이어의 한 번 풀기와 복사본 예산, 실패한 해독의 출력 예산 되돌리기, 디코드 작업량 예산(레코드·출력·풀기·복사본 각 항의 경계, 얇은 띠 사례, **버퍼를 잡았다 버리기를 되풀이하는 입력과 복사본을 만들었다 버리기를 되풀이하는 입력이 작업량 누계에서 멈춤**), 외부 ID 대소문자(DB는 소문자·청크는 대문자, 그 반대, 대소문자만 다른 청크 둘), 레이어·마스크의 `storedBlocks`, 진단 코드별 총계(`diagnosticCounts`)가 목록의 접힘과 무관함, 실패하는 오프스크린이 이어질 때 중단 신호를 하나마다 확인함, 블록 130개짜리 레이어와 16,384개 빈 블록, 40개 레이어의 조회 묶음(16·16·8), 자원 한도의 경계(같은 값은 통과, 하나 모자라면 실패), 한도 옵션 검증, 입력 읽기 실패·SHA-256 대체 구현·DB 구간 보기, 진단 목록의 코드별 한도, 컨테이너의 외부 블록 순서(해석하지 못한 블록이나 중복 ID가 앞에 있어도 뒤의 유효한 블록이 연결됨), 마스크 복사본의 예산 경계, 출력 버퍼를 잡기 전에 실패한 해독이 예산을 되돌려 주지 않는 것, 복사본을 만들 메모리가 없을 때의 변환(`slice`를 대체해 `RangeError`는 레이어 실패로, 다른 예외는 그대로 던짐), 블록 해독기가 프로그램 오류를 던질 때의 전파(모듈을 대체해 확인).
- 손으로 적은 바이트 벡터와 인코더 출력의 대조, 바이트 하나를 바꾼 3,000건(속성·레코드 각각)의 퍼징(정해진 오류 외의 예외가 없음), 무작위 크기·종류·빈 블록 60건과 입력 픽셀의 일치, 절단 퍼징(속성 BLOB은 모든 길이, 블록 스트림은 7바이트 간격의 길이로 자른 입력에서 정해진 오류 외의 예외가 없음. 올바른 zlib 스트림 7종은 길이 0부터 전체 길이 − 1까지 모든 접두가 `truncated`).
- 7차 개정에서 더한 시험: 글자 묶음 해석(본문 BLOB·TEXT, 뜻을 아는 레코드와 모르는 레코드, u32·i32의 부호, 되풀이된 ID, 배열 칸의 짝짓기와 수 불일치, 한쪽 배열만 있는 작품 정보, 묶음·레코드 길이가 남은 바이트를 넘는 경우, 머리뿐인 마지막 레코드, 길이가 다른 고정 길이 레코드, 글꼴 레코드의 길이 필드와 빈 PostScript 이름, 칸 형식, 글자 수·칸 바이트·묶음·레코드 한도의 경계, 서로게이트 쌍을 반으로 자르지 않음), 벡터 목록 해석(머리 88·96·92·76, 점 88·104·120, 길이 접두가 남은 입력과 그 판별 경계, 명세와 다른 머리, 바이트 부족, 객체·점 한도, 바이트 하나를 바꾸거나 자른 입력에서 정해진 진단 외의 예외가 없음), 가져오기 경로(텍스트 칸을 `칸 한도 + 1`로 16행씩 요청, 없는 텍스트 열, 진단의 `unsupported`/`warnings` 갈래, 판독기 실패는 경고로 남기고 중단은 삼키지 않음, 문서 한도, 같은 id의 대상·id 없는 행, 연결 열로 정하는 목록 역할과 길이 16 요청, 외부 블록의 `absent`/`missing`, 숫자 `VectorData`, 읽지 못한 목록 뒤의 목록), `LayerType` 마스크 비트를 뗀 판정(1586·802·4098 포함), 컨테이너 검사 도구의 메모리 열기(임시 폴더 없이 읽음, 메모리 경로와 임시 파일 경로의 요약이 같음, 빈 DB), `node:sqlite` 판독기의 메모리 열기(쓰기 거부·`trusted_schema` 끔·원본 바이트를 바꿔도 영향 없음·빈 바이트·손상 바이트는 첫 질의에서 실패), 사전 점검 변환기의 글꼴 이름 전달. 독립 검토 뒤에 더한 시험: 말풍선·꼬리·컷 틀의 닫힘(타원 말풍선 0x188, 머리 88의 +72가 말풍선 값과 같아도 도형이 아님), 점 없는 객체의 빈 점 묶음 공유, 손상된 점 수(0x01000001)를 잘린 데이터로 알림, 문서 객체 몫(점 없는 객체 포함), 같은 외부 블록을 가리키는 목록(대소문자만 다른 ID 포함)의 한 번 풀기·결과 공유·`pace` 한 번, 목록 수 한도 뒤 레이어의 `listsTruncated`, id 없는 목록 행이 요청 한도를 채운 경우와 둘째 묶음(레이어 id 500개 뒤)에서 한도에 닿은 경우, 같은 `MainId` 행이 텍스트 칸·연결 열 조회의 한도를 채운 경우(텍스트 칸은 행 ID로 읽게 바꾸며 지금은 행 ID가 되풀이된 표의 다시 묻기 시험이 맡는다. 연결 열은 레이어 행과 함께 읽어 따로 묻지 않는다), 첫 칸이 NULL인 첫 묶음 자리, 문서의 묶음 수 한도, 레코드 한도 전용 코드, WAL 머리 DB의 메모리 열기(바이트 19만 2인 경우 포함, 원본 바이트 불변). 병합 뒤 검토로 더한 시험: 되풀이된 `MainId` 행이 두 번 물어도 한도를 채우는 경우(조회 2번, `clip-layer-rows-crowded`. 행 ID로 읽게 바꾸며 지금은 다른 캔버스 행이 아무리 많이 붙어도 한 번에 읽는 시험과 행 ID가 되풀이된 표의 시험이 맡는다), 다른 캔버스의 같은 `MainId` 행(텍스트 칸·연결 열), 배열 순서와 `MainId` 순서가 다른 대상에서 문서 한도에 닿는 경우, 객체 수 한도·몫과 레코드·묶음 한도 뒤의 망가진 꼬리, 호출마다 따로 만드는 빈 점 묶음, `VectorObjectList`의 모자란 열, `Buffer` 입력과 읽기 판 3인 머리의 WAL 우회. 수정분 재검토와 행 ID 판 검토로 더하거나 고친 시험: 레이어 행을 읽을 때 행 ID(16)를 함께 요청, 텍스트 칸 조회의 모양(조건 열·값 수·한도, 행 ID 16, 서식·배열 칸의 `textLimit` 0. 연결 열 조회는 레이어 행 판 검토 뒤 없어졌다), 행 ID 열이 없는 표(한 번만 묻기, `CanvasId` 16, 경계와 그 뒤 id 알리기), 다른 캔버스 행이 아무리 많이 붙어도 묶음마다 한 번에 읽기, 같은 `MainId` 행이 있을 때 레이어 속성과 칸·연결 열이 같은 행에서 오기(파일이 둔 색인이 순서를 바꾸는 경우 포함), 돌아온 행의 `MainId`·행 ID가 레이어 행과 다른 경우, 엉뚱한 행이 한도를 채운 경우의 다시 묻기, 같은 레이어의 행이 두 번 온 경우(처음 행), 행이 한도보다 적게 온 경우(다시 묻지 않음), 안전 정수가 아닌 행 ID, 행 ID가 되풀이된 표(`CREATE TABLE … AS`로 다시 만든 표, 같은 행 ID의 다른 행이 한도를 채운 경우와 두 레이어가 같은 행 ID를 가진 경우), `CanvasId`가 TEXT 친화도인 표, 묶음의 행을 다음 묶음 전에 놓기(약한 참조와 GC), `node:sqlite` 판독기의 TEXT 바이트 상한(잘못된 UTF-8, 4바이트 글자, 빈 글자)과 `textLimit`. 레이어 행 판 검토로 더하거나 고친 시험: 행 ID가 되풀이된 표에서 다른 캔버스의 행이 `MainId`·행 ID까지 같은 경우와 같은 캔버스에 그런 행이 또 있는 경우, `CanvasId`가 TEXT 친화도인 표(행 ID로·`MainId`로·레이어 행 없이), 벡터 연결 열을 레이어 행과 함께 읽기(연결 열 조회 없음, 직접 부를 때의 `MainId` 조회와 캔버스 거르기), 판독기가 약속보다 긴 셀을 돌려주는 경우, 미리보기 값의 크기 상한, 외부 ID의 `textLimit`, `node:sqlite` 판독기의 바이트 자르기(NUL, 잘린 끝 글자, 빈 BLOB), 자른 글자열(`truncateClipText`). 다섯째 판 검토로 더하거나 고친 시험: 요청 모양(이름·UUID의 `textLimit` 1,024, 정수 열의 `limit` 16·`textLimit` 0, `Offscreen.Attribute`의 `textLimit` 0, 값을 읽는 열은 모두 자름), 셀 길이 확인의 `textLimit` 갈래와 진단 문구, `_PW_ID`가 없는 표에서 같은 캔버스에 되풀이된 `MainId`(색인이 두 조회의 순서를 가르는 경우, 친화도 없는 `CanvasId`의 정수·실수), 행 ID가 되풀이되고 `CanvasId`가 TEXT 친화도인 표에서 다른 캔버스('2.0')의 행, `length` 모드의 바이트 길이(맨 앞이 NUL인 TEXT 표지 포함). 8차 개정에서 더한 시험: 보정 설정의 머리(종류 1~9, 모르는 번호, 없음·TEXT·짧음·크기 불일치·한도, 사본), 가져오기 경로의 보정 설정(요청 모양과 16개씩 묶음, 진단과 경로, 열이 없는 표, 판독기 실패, 문서 상한), 레이어 효과 표지(1만 참, 열이 없는 표), 기본값으로 읽은 값(정수가 아닌 값의 열 목록, 없는 `LayerVisibility`, 판독기의 경고 문구), 사전 점검 변환기의 보정 이름과 빠지는 효과. 9차 개정에서 더한 시험: 속성의 알파 행 바이트 수 읽기와 형식 가르기(1비트 마스크, 형식과 맞지 않는 값은 null), 손으로 적은 비트로 정한 1비트 마스크·회색의 알려진 정답(상위 비트 우선, 값 0 검정), 여러 블록과 가장자리의 1비트 되살리기, 1비트 블록의 초기 값과 해제 후 크기 불일치, 가져오기 경로의 1비트 단색 레이어·1비트 마스크, `LayerEffectInfo`의 판별 배치(판 0·1·2의 톤 길이, 빠진 절, 길이를 따라 건너뛰기, 모르는 절, 전체 길이 뒤의 바이트, 구조 오류 열 가지, 한도·판·없음), 가져오기 경로의 효과 설정(대상 레이어, 요청 모양과 16개씩 묶음, 켜진 효과가 없으면 알리지 않음, 판독기 실패), 사전 점검의 효과 종류별 항목. 10차 개정에서 더한 시험: 표현색 열의 투영(없는 열·체크 기본값), 키프레임 표지와 판정(다른 판정이 이기는 경우), 표현색 모드와 덮임 회색의 진리표, 덮임 정도의 8비트·1비트 알려진 정답과 초기 값, 알파 한 평면이 아닌 형식에서 쓰지 않음, 가져오기 경로의 검정·흰색 덮임 레이어와 둘 다 켜진·컬러 레이어, 키프레임 레이어의 렌더 캐시, 사전 점검의 키프레임→래스터. 11차 개정에서 더한 시험: 블록 단위의 잘라 담기(외접 사각형과 원점, 저장된 블록 없음, 초기 값이 비어 있지 않으면 자르지 않음), 가져오기 경로의 넘기기(넘긴 버퍼와 넘기지 않은 가져오기의 버퍼 대조, 결과에서 빠짐, 잘라 담기와 위치, 빈 레이어·빈 보임 마스크, 레이어 하나 크기의 예산, 같은 오프스크린 공유와 넘겨받은 버퍼 지우기, 함수가 끝나야 다음 레이어, 던진 오류와 DB 닫기, 중단, 옵션 검증, 스트리밍 작업량 한도).
- 명세 교차 확인 테스트: S2의 접힌 알파 색인식이 행 우선 평면과 같다는 항등식(65,536개 위치)과 그 색인으로 배치한 블록의 해독.
- 해독 도중 중단: 블록 해독기의 `next()` 호출 수를 세어(모듈 대체) 첫·둘째 양보 뒤 중단이 그 지점에서 멈추는지 확인한다. 양보 간격은 가짜 타이머로 `performance.now()`(없으면 `Date.now()`)와 `setTimeout(…, 0)`이 실제로 쓰이는지 확인한다.
- 시험이 약했던 곳(2차 독립 검토 지적)을 고쳤다: 진단 문구 자르기가 "한도에 비례하는 비용"인지는 문자열 반복자의 `next()` 호출 수(원문 41번과 자른 결과의 이스케이프 42번)로 확인하고, 벽시계 시간 단언은 없앴다. 판독기 시험의 임시 디렉터리 개수 비교는 시험 파일 전용 루트로 옮겨 병렬로 도는 다른 시험 파일의 판독기가 끼어들지 못하게 했다.
- 출처 없는 선택을 정답처럼 못박은 시험에는 그렇다고 주석을 달았다: 표지 열의 빈 BLOB 처리, 297 mm @ 600 dpi 밖의 반올림 기대값(4961 등).
- 변이 시험: 2,576개 변이 중 2,533개 검출(98.33%), 생존 43개는 모두 동치로 판정(6.1절, 3차 개정 코드 기준). 4~6차 개정에서 바뀐 줄은 따로 돌려 265개 변이 중 252개 검출, 생존 13개는 모두 동치로 판정(6.2절). 7차 개정은 기존 파일의 바뀐 줄과 새 모듈 둘의 모든 줄을 따로 돌렸고, 독립 검토 뒤 고친 줄도 다시 돌렸다(6.3절).
- **한계**: 합성 문서는 읽기 코드와 같은 이해에서 나온 인코더가 만든다. 통과는 "코드가 우리의 이해대로 동작한다"는 증거이지 "이해가 실제 포맷과 같다"는 증거가 아니다. 이해가 틀렸다면 테스트도 같이 틀린다. 독립 검토가 찾은 오류 가운데 하나(외부 ID의 대소문자)가 바로 이런 경우였다: 코드와 테스트가 같은 오해를 공유해 통과하고 있었다.


### 6.1 변이 시험 (2026-10-30)

이 절의 수치는 3차 개정 코드의 것이다. 4~6차 개정(2026-11-29)에서 바뀐 줄은 6.2절에서, 7차 개정은 6.3절에서 따로 돌렸다(이 절의 표를 다시 만들지는 않았다).

**방법.** 원본 소스는 건드리지 않고 임시 복사본에서 한 번에 한 곳씩 고쳐 대응하는 시험 파일을 돌렸다(연산자 뒤집기, `<`↔`<=` 같은 경계 이동, `if` 조건을 `true`/`false`로 고정, `break`↔`continue`, 숫자 상수 ±1, 불리언 반전. 문자열·주석·정규식 안은 건드리지 않음). 시험이 하나라도 실패하면 "검출", 60초 안에 끝나지 않으면(고친 반복문이 끝나지 않는 경우) "시간 초과"로 세고 이것도 검출로 본다. 끝까지 통과한 변이는 "생존"이며 하나씩 읽어 동치(관찰할 수 있는 동작이 같음)인지 진짜 시험 구멍인지 가렸다. 구멍은 시험을 더하거나 필요 없는 코드를 지워 없앴고, 소스가 바뀐 파일은 변이를 다시 만들어 처음부터 다시 돌렸다. 변이 도구는 일회용이라 저장소에 넣지 않았다(재현하려면 이 절의 방법대로 도구를 다시 만들어야 한다).

**결과.** 마지막 소스 기준이다. 해제기는 소스가 그대로이고, 나머지는 소스를 마지막으로 고친 뒤 다시 만든 변이로 돌렸다.

| 파일 | 변이 | 검출(시험 실패) | 시간 초과 | 생존(동치) |
| --- | ---: | ---: | ---: | ---: |
| `zlib-inflate.ts` | 780 | 728 | 18 | 34 |
| `chunked-sqlite-blocks.ts` | 576 | 561 | 13 | 2 |
| `chunked-sqlite-container.ts` | 316 | 314 | 2 | 0 |
| `chunked-sqlite-layer-model.ts` | 248 | 246 | 0 | 2 |
| `chunked-sqlite-document-reader.ts` | 320 | 320 | 0 | 0 |
| `chunked-sqlite-document.ts` | 287 | 282 | 0 | 5 |
| `chunked-sqlite-issues.ts` | 41 | 41 | 0 | 0 |
| `chunked-sqlite-pacing.ts` | 8 | 8 | 0 | 0 |
| **합계** | **2,576** | **2,500** | **33** | **43** |

검출률은 98.33%(2,533/2,576)다. 생존 43건은 모두 아래 표의 동치 변이다.

**동치로 판정한 생존 변이.** 판정은 코드를 읽은 분석이고, 해제기 34건은 추가로 무작위 차분 시험으로 확인했다: 원본과 변이가 같은 입력에 같은 출력·소비 바이트·DEFLATE 블록 수·오류 코드를 내는지 32,947건에서 대조했고 다른 것이 없었다. 입력은 Node `zlib`이 여러 수준·전략·창 크기로 만든 스트림, 비트 단위 빌더로 만든 고정·동적·저장 블록 스트림, 거기에 비트 뒤집기·자르기·덧붙이기를 가한 것, 출력이 초기 용량 65,536바이트와 131,072바이트 안팎인 스트림과 상한을 출력 길이·그보다 하나 적게 준 경우다. 이 대조가 힘이 있는지 보려고 시험이 이미 검출한 변이 40개를 무작위로 골라 같은 대조를 돌렸고 38개를 다르다고 가려냈다. 나머지 둘은 단위 시험만 아는 관찰로 검출된 것이다(거리 부호 표의 먼 거리 항목은 대조 입력의 거리가 닿지 않고, 버퍼 성장은 결과 바이트에 나타나지 않는다). 그래서 이 대조는 동치 분석을 보강하는 증거이지 증명이 아니다.

| 파일 | 변이 | 동치인 이유 |
| --- | --- | --- |
| `zlib-inflate.ts` | `MAX_CODE_BITS` 15→16; `buildDecodeTable`의 길이 개수·다음 부호 배열, `getFixedTables`의 고정 표 배열, `readDynamicTables`의 코드 길이 배열 크기 +1 또는 −1 | 부호 길이는 코드 길이 알파벳이 만들어 0~15라 16번째 칸과 반복에 닿지 않는다. 늘어난 칸은 쓰이지 않고, 줄어든 칸(`+1`)도 15까지의 색인을 덮는다 |
| `zlib-inflate.ts` | 초기 출력 용량 `INITIAL_GROWTH_BYTES = 1 << 16`의 네 상수; `ensure`의 성장 배수 2→3 | 출력 버퍼를 언제 몇 번 키우는지만 바뀐다. 결과 바이트와 상한(`maxOutputBytes`)은 용량과 무관하고, 반환 버퍼가 상한을 넘지 않는 것은 용량을 상한으로 자르는 코드와 시험이 따로 보증한다 |
| `zlib-inflate.ts` | `buildDecodeTable`의 표 크기 `1 << maxLength`를 `2 <<`로 | 위쪽 절반은 `readSymbol`의 색인 마스크(`(1 << bits) - 1`)가 닿지 않는다 |
| `zlib-inflate.ts` | `buildDecodeTable`의 `symbol < symbolCount`→`<=`, `length > maxLength`→`>=`, `fill < size`→`<=`; `adler32`의 `start < byteLength`→`<=` | 한 번 더 도는 반복이 아무것도 바꾸지 않는다: 배열 밖 읽기는 `undefined`라 개수에 반영되지 않고, 배열 밖 쓰기는 무시되며, 같은 값을 다시 대입하고, 빈 구간의 Adler 갱신은 나머지 연산만 한다 |
| `zlib-inflate.ts` | 비트 버퍼 채우기(`fill`)의 `bitCount < count`→`<=` | 비트를 한 바이트 더 미리 읽을 뿐이고 `alignToByte`가 완전한 바이트를 입력으로 되돌린다. 오류 판정은 부족한 비트 수로만 한다 |
| `zlib-inflate.ts` | `buildDecodeTable`이 부호가 없는 표에 돌려주는 `{ entries: new Uint16Array(2), bits: 1 }`의 네 상수 | 이 표에서 심볼을 읽으면 어느 경우든 같은 "잘못된 허프만 부호" 오류가 입력을 더 쓰기 전에 난다 |
| `zlib-inflate.ts` | `buildDecodeTable`의 `lengthCounts[0] = 0`→`1`, `code = 0`→`1`, 다음 부호 합산 반복의 시작 1→2 또는 0 | 정규 부호의 시작 값에 2^길이의 배수가 얹혀도 `reverseBits`가 아래 길이 비트만 쓴다. `lengthCounts[0]`이 0이라 시작을 1이나 2로 옮겨도 첫 걸음이 같은 0이다 |
| `zlib-inflate.ts` | `getFixedTables`의 캐시 조건 `fixedTables === null`→`true`; 고정 표 둘의 `allowIncomplete` false→true | 캐시를 없애면 매번 다시 만들 뿐이다. 고정 표는 완전한 부호라 불완전 허용이 쓰이지 않는다 |
| `zlib-inflate.ts` | `getFixedTables`의 `literalLengths.fill(...)` 끝 상수 4건 +1 | 다음 `fill`이 그 칸을 덮어쓰거나 배열 끝에서 잘린다 |
| `zlib-inflate.ts` | `readBits`의 `count === 0` 조기 반환 제거 | 0비트를 읽는 일반 경로도 0을 돌려주고 상태를 바꾸지 않는다 |
| `chunked-sqlite-blocks.ts` | `fillWithPattern`의 `filled < output.byteLength`→`<=` | 끝에서 길이 0인 `copyWithin`을 한 번 더 부를 뿐이다 |
| `chunked-sqlite-blocks.ts` | `parseClipBlockRecords`가 `hasContent`를 읽는 바이트 순서 false→true | 0인지 아닌지만 보며, 같은 4바이트는 어느 순서로 읽어도 0일 때만 0이다 |
| `chunked-sqlite-document.ts` | `DecodedOffscreen`·`FailedOffscreen` 인터페이스의 리터럴 타입 `ok: true`, `ok: false` 2건 | 타입 선언이라 컴파일 때 지워진다 |
| `chunked-sqlite-document.ts` | `decodeLayerMasks`의 `defaultValue: pixels.initial[0] ?? 0`의 대체값 0→1 | 마스크 오프스크린의 `initial`은 항상 한 원소라 대체값에 닿지 않는다(`noUncheckedIndexedAccess`가 요구하는 문장) |
| `chunked-sqlite-document.ts` | `readSourceBytes`의 `source instanceof Uint8Array` 분기 제거 | `ArrayBuffer` 경로(`new Uint8Array(source.slice(0))`)도 같은 내용의 사본을 만든다. 한 번 더 복사할 뿐이다 |
| `chunked-sqlite-document.ts` | `sha256Hex`의 `subtle !== undefined`→`true` | `subtle`이 없으면 `subtle.digest` 호출이 던지고 바로 아래 `catch`가 순수 구현으로 돌아간다 |
| `chunked-sqlite-layer-model.ts` | `readClipInteger`의 `typeof value === "bigint"`→`true` | bigint가 아닌 값은 `BigInt(converted) === value`가 항상 거짓이라 어느 쪽이든 null이다 |
| `chunked-sqlite-layer-model.ts` | `readClipText`의 바이트 상한 `maxCharacters * 4`→`* 5` | UTF-8은 UTF-16 코드 단위당 최대 3바이트라 4배로 충분하고, 더 읽어도 뒤의 `slice`가 `maxCharacters`에서 자른다 |

**분석이 틀렸던 사례.** 해제기 `ensure`의 `while (capacity < needed)`→`<=`를 처음에는 "성장 배수와 같은 종류의 용량 변이"로 보아 동치라고 적었다. 다시 따져 보니 용량이 필요한 크기와 같아지는 순간(`capacity == needed == maxOutputBytes`)에 한 번 더 도는데, 상한에서는 더 자랄 수 없어 **끝나지 않는다**. 초기 용량(65,536바이트)을 처음 넘는 한 걸음이 곧바로 상한에 닿는 입력(출력 65,537바이트, 상한 65,537)에서만 일어나 기존 시험이 놓쳤다. 직접 돌려 무한 반복을 확인하고 그 입력의 시험을 더했다(`zlib-inflate.test.ts`). 동치 판정은 틀릴 수 있으므로, 이 표의 항목도 읽는 사람이 다시 따져 볼 수 있게 이유를 적었다.

**한계.** 이 변이들은 시험이 "코드가 우리의 이해대로 동작하는가"를 얼마나 촘촘히 확인하는지를 잴 뿐이다. 이해가 실제 포맷과 같은지는 재지 못한다(위 6절 한계).

---

### 6.2 바뀐 줄 변이 시험 (2026-11-29)

**방법.** 4~6차 개정 직전의 main(`894a792e`)과 6차 개정 커밋 사이에서 바뀐 줄만 골라, 6.1절과 같은 종류의 변이(비교·논리 연산자 뒤집기, 경계 이동, `if` 조건을 참·거짓으로 고정, 숫자 상수 ±1, `!` 지우기, `break`↔`continue`, 호출문 지우기)를 일회용 도구로 만들었다. 문자열·템플릿·정규식·주석 안은 건드리지 않았다. 필요한 폴더만 담은 저장소 사본(sparse worktree) 셋에서 변이마다 대응 시험 파일을 `--bail=1`로 돌렸다(120초 안에 끝나지 않으면 시간 초과, 없었다). 도구는 저장소에 넣지 않았다.

| 파일 | 변이 | 검출 | 생존(동치) |
| --- | ---: | ---: | ---: |
| `zlib-inflate.ts` | 1 | 1 | 0 |
| `chunked-sqlite-blocks.ts` | 3 | 3 | 0 |
| `chunked-sqlite-issues.ts` | 94 | 90 | 4 |
| `chunked-sqlite-document.ts` | 7 | 7 | 0 |
| `chunked-sqlite-document-reader.ts` | 3 | 3 | 0 |
| `chunked-sqlite-container.ts` | 30 | 30 | 0 |
| `tests/corpus/formats/node-sqlite-clip-reader.ts` | 17 | 16 | 1 |
| `scripts/inspect-chunked-common.mts` | 17 | 16 | 1 |
| `scripts/inspect-chunked-container.mts` | 46 | 39 | 7 |
| `scripts/inspect-chunked-document.mts` | 47 | 47 | 0 |
| **합계** | **265** | **252** | **13** |

첫 실행에서는 32개가 살아남았다. 그중 19개는 시험의 빈틈이어서 시험을 더해 모두 잡았다. 더한 시험은 검사 도구의 오류 문구 200자 경계, 표 목록의 이름순 정렬과 색인·뷰·`sqlite_` 내부 표 제외, 명령줄 직접 실행과 가져오기만 할 때의 무출력(하위 프로세스), 경고 예시 문구와 외부 ID 가림, 문서 검사 도구의 예상 밖 오류(종료 코드 4), 중단 신호를 가져오기 자체가 받았는지(열기 뒤 질의 0건)다. 나머지 13개는 동치다.

- `chunked-sqlite-issues.ts` 4건: `>= 0x202a`→`>= 0x2029`(U+2029는 바로 앞 조건이 이미 받는다), BMP/보충 평면 표기 경계 `<= 0xffff`를 `< 0xffff`·`<= 0x10000`·`<= 0xfffe`로 바꾼 것(U+FEFF 위로 U+FFFF까지 위험한 문자가 없어 이 분기에 닿는 값이 없다).
- `inspect-chunked-common.mts` 1건: `argv1 === undefined` 검사를 없앤 것(`realpathSync(undefined)`가 던져 같은 `false`가 된다).
- `node-sqlite-clip-reader.ts` 1건: `trusted_schema` 설정이 실패했을 때 연결을 닫는 줄을 지운 것(그 PRAGMA는 실패하지 않아 닿지 않는 경로다).
- `inspect-chunked-container.mts` 7건: 표 이름 비교의 `<`→`<=`, `>`→`>=`, 같을 때 돌려주는 `0`→`1`(표 이름은 서로 다르다), 비교 결과 `-1`·`1`의 크기를 `-2`·`2`로 바꾼 것, 큰 쪽의 `1`→`0`(V8 정렬은 비교 결과가 음수인지만 본다), `row.sql ?? ""`→`||`(값은 글자나 null이다).

### 6.3 7차 개정 변이 시험 (2026-11-29)

**방법.** 6.2절과 같은 일회용 도구와 같은 종류의 변이(비교·논리 연산자 뒤집기, 경계 이동, `if` 조건을 참·거짓으로 고정, 숫자 상수 ±1, `!` 지우기, `break`↔`continue`, 호출문 지우기. 문자열·템플릿·정규식·주석 안은 건드리지 않음)를 썼다. 기존 파일은 7차 개정 직전의 main(`6a86b0a2`) 이후 바뀐 줄만, 새 모듈 둘(`chunked-sqlite-text.ts`·`chunked-sqlite-vector.ts`)은 모든 줄을 대상으로 했다. 대상 파일은 그 둘과 `chunked-sqlite-document-reader.ts`·`chunked-sqlite-document.ts`·`chunked-sqlite-layer-model.ts`·`format-preflight-font-and-export.ts`·`scripts/inspect-chunked-container.mts`·`tests/corpus/formats/node-sqlite-clip-reader.ts`다. 변이마다 대응 시험 파일을 `--bail=1`로 돌렸고 120초 안에 끝나지 않으면 시간 초과로 세어 검출로 본다. 도구는 저장소에 넣지 않았다.

**첫 실행.** 변이 738개(새 모듈 546개: 텍스트 271·벡터 275, 기존 파일의 바뀐 줄 192개) 가운데 663개 검출, 시간 초과 1개, 생존 74개였다. 생존 변이를 하나씩 읽어 동치와 시험의 빈틈으로 가렸고, 빈틈은 시험을 더해 메웠다(한도 경계, 묶음 길이 판정, 빈 PostScript 이름, 머리뿐인 레코드, 중단 오류를 경고로 삼키지 않음, id 없는 행·중복 행, 연결 열이 하나뿐인 표, 읽지 못한 목록 뒤의 목록, 1바이트 DB). 그 과정에서 진짜 결함 하나를 찾아 고쳤다: TEXT로 저장된 본문이 칸 한도에서 잘렸는데 글자 수 한도가 칸 한도 이상이면 `textTruncated`가 거짓이었고 끝의 서로게이트 쌍이 반으로 잘릴 수 있었다(기본 한도에서는 글자 수 한도 16,384가 칸 한도 65,536보다 작아 가져오기 경로에서는 드러나지 않았다). 고친 뒤의 소스로 변이를 다시 만들어 돌린 결과와 동치로 판정한 생존 변이는 아래와 같다.

시험의 빈틈을 메우고 고친 소스(`e59e4d2b`)에서 변이를 다시 만들어 처음부터 돌린 결과다(이 실행은 120초가 아니라 180초 안에 끝나지 않으면 시간 초과로 셌고, 1건이었다).

| 파일 | 대상 | 변이 | 검출 | 시간 초과 | 생존(동치) |
| --- | --- | ---: | ---: | ---: | ---: |
| `chunked-sqlite-text.ts` | 모든 줄 | 277 | 273 | 0 | 4 |
| `chunked-sqlite-vector.ts` | 모든 줄 | 275 | 271 | 1 | 3 |
| `chunked-sqlite-document-reader.ts` | 바뀐 줄 | 103 | 99 | 0 | 4 |
| `chunked-sqlite-document.ts` | 바뀐 줄 | 15 | 13 | 0 | 2 |
| `chunked-sqlite-layer-model.ts` | 바뀐 줄 | 25 | 25 | 0 | 0 |
| `format-preflight-font-and-export.ts` | 바뀐 줄 | 13 | 10 | 0 | 3 |
| `scripts/inspect-chunked-container.mts` | 바뀐 줄 | 27 | 19 | 0 | 8 |
| `tests/corpus/formats/node-sqlite-clip-reader.ts` | 바뀐 줄 | 10 | 8 | 0 | 2 |
| **합계** | | **745** | **718** | **1** | **26** |

검출률은 96.5%(719/745)다. 생존 26건은 모두 동치로 판정했다.

- `??`→`||` 7건(`chunked-sqlite-document.ts` 2, `chunked-sqlite-text.ts` 1, `chunked-sqlite-vector.ts` 1, `format-preflight-font-and-export.ts` 2, `inspect-chunked-container.mts` 1): 왼쪽 값이 `Map`의 객체, 배열, `Uint8Array`처럼 늘 참이거나, 대체값이 같은 빈 글자다.
- 이른 반환 2건: 연결 열이 하나도 없을 때의 반환을 없애도 `MainId`만 조회해 모든 연결이 null이 되어 결과가 같고(`readClipVectorLinks`), 대상이 없을 때의 반환을 없애도 아래 두 판독 함수가 같은 확인으로 빈 결과를 낸다(`readClipLayerVectors`). 조회가 한 번 늘 뿐이다.
- id 확인 2건: id 없는 행을 건너뛰는 조건을 없애도 그 행은 대상에 없는 id라 무시되고(`readClipTextCells`), 연결 열의 조건은 연산자 우선순위 때문에 중복 행 확인이 그대로 남으며 null 키는 조회되지 않는다(`readClipVectorLinks`).
- 목록 행 요청 크기 1건(`maxRows - rows.length + 1`의 `-`→`+`): 둘째 묶음(대상 레이어 500개 초과)부터 요청 행 수만 커지고, 읽는 행은 안쪽의 `maxRows` 확인이 막는다.
- 0의 바이트 순서 1건(`chunked-sqlite-vector.ts`): 길이 접두의 첫 u32가 0인지는 어느 바이트 순서로 읽어도 같다.
- 디코더의 `fatal` 1건(`chunked-sqlite-text.ts`): 엄격하지 않은 디코더도 같은 대체 문자를 낸다.
- 글꼴 레코드 최소 길이 2건(`< 4`→`<= 4`·`< 5`): 4바이트 레코드는 둘째 길이 필드를 담을 수 없어 어느 쪽이든 null이다.
- 자원 해제 2건(`node-sqlite-clip-reader.ts`의 실패 시 `close`, `inspect-chunked-container.mts`의 메모리 DB `close`): 출력으로 관찰되지 않는다.
- Node 22 경로 1건(`deserialize`가 없을 때의 반환): 변이 시험은 Node 24에서 돌렸고, 이 경로는 Node 22에서만 도는 시험이 따로 확인한다.
- 정렬 비교 6건(`inspect-chunked-container.mts`): 6.2절의 같은 줄과 같은 이유다(표 이름은 서로 다르고 V8 정렬은 비교 결과의 부호만 본다).
- 빈 글꼴 목록 1건(`format-preflight-font-and-export.ts`의 `{}` 대신 `{ fontFamily: undefined }`): 값이 같다.

**독립 검토 반영분.** 독립 검토 뒤 고친 소스(`ce9d2aa4`)에서 `e59e4d2b` 이후 바뀐 줄로 변이 162개를 만들어 같은 방법으로 돌렸다(180초 안에 끝나지 않으면 시간 초과). 첫 실행은 검출 138개, 시간 초과 1개, 생존 23개였다. 생존 가운데 11개는 시험의 빈틈이었다: 텍스트 문서 한도에 닿은 뒤 다음 묶음을 조회하지 않음, 행이 없는 id가 든 묶음, 빈 점 묶음 배열 넷의 길이, 레이어 하나만 목록 수 한도에 걸린 경우, 함께 쓴 외부 블록의 진단과 그 뒤 목록, 앞 목록이 쓴 객체 몫. 시험을 더한 소스(`efcc9efc`)로 남은 24개를 다시 돌려 12개를 더 잡았다(시간 초과였던 1개도 검출로 바뀌었다).

| 파일 | 변이 | 검출 | 생존(동치) |
| --- | ---: | ---: | ---: |
| `chunked-sqlite-document-reader.ts` | 50 | 48 | 2 |
| `chunked-sqlite-text.ts` | 29 | 29 | 0 |
| `chunked-sqlite-vector.ts` | 63 | 60 | 3 |
| `tests/corpus/formats/node-sqlite-clip-reader.ts` | 20 | 13 | 7 |
| **합계** | **162** | **150** | **12** |

- `chunked-sqlite-document-reader.ts` 2건: id 없는 행을 건너뛰는 조건(`id === null`)을 없애도 null은 기다리는 id 집합에 없어 같은 줄에서 건너뛴다. 목록 행 한도에 닿은 뒤의 `break`→`continue`는 남은 행을 넣지 않고 훑기만 한다.
- `chunked-sqlite-vector.ts` 3건: `??`→`||`(왼쪽이 객체·배열이거나 undefined다).
- `node-sqlite-clip-reader.ts` 7건: WAL 머리 우회의 값과 경계다. 바이트 18을 고치지 않는 것(18만 2인 머리는 그대로도 읽힌다), 1 대신 0을 쓰는 것(SQLite는 2만 WAL로 본다), 머리 길이 확인의 경계를 99·101바이트나 `<=`로 바꾸는 것과 길이 확인을 없앤 것(`false &&`, 쓸 수 있는 DB는 512바이트 이상이다)은 결과로 관찰되지 않는다. **정정(병합 뒤 검토)**: `||`→`&&`(M0062, 늘 사본을 만들어 두 바이트를 1로 바꾸는 변이)는 동치가 아니었다. 바이트 19가 3(SQLite가 거부하는 읽기 판)인 머리에서 원래 코드는 첫 질의에서 거부하는데 변이는 읽어 냈다. 그 소스의 우회 자체도 2가 아닌 바이트까지 1로 바꿔 같은 어긋남을 품고 있었다. 후속 개정은 2인 바이트만 바꾸도록 고치고 바이트 19가 3인 머리가 메모리 경로에서도 거부되는 시험을 더했다. 그래서 위 표의 생존(동치) 12개는 동치 11개와 시험의 빈틈 1개로 읽어야 한다.

**병합 뒤 후속 개정.** 7차 개정 병합본에 대한 독립 검토(네 갈래 검토와 갈래마다 반박 검증)가 결함 15건을 확인했고 후속 개정이 모두 고쳤다(5.2·3.8·3.9·7절의 "병합 뒤 검토"). 그 수정분을 다시 검토(두 갈래 검토와 반박 검증)해 9건을 더 확인했고 같은 개정에서 고쳤다("수정분 검토"). 그중 하나는 수정분이 들인 회귀였다(다른 캔버스 행이 많이 붙은 id 하나가 묶음 전체를 밀어냄). 후속 개정의 바뀐 줄에는 변이 시험을 다시 돌리지 않았다. 고친 동작마다 회귀 시험을 더했고, 그중 캔버스 거르기 시험 둘은 거르기를 끄면 실패하고, 묶음을 밀어내는 경우의 시험 둘은 수정분의 첫 판에서 실패하는 것을 확인했다. 수정분 재검토(두 갈래 검토와 반박 검증)는 4건을 더 확인했다(다시 묻기 둘, 메모리·글자 수 서술 둘). 다시 묻기는 위치 조회로 행 ID를 골라 읽게 바꿨다(행 ID 판). 그 판의 바뀐 판독 경로에 표적 변이 19개를 넣어 17개가 바로 잡혔다. 남은 둘 가운데 행 ID 열이 없을 때 경계 id를 알리는 비교(`>=`를 `>`로)는 시험을 더해 잡았고, 칸 조회의 정렬은 결과가 같다고 보고 코드에서 뺐다. 행 ID 판 검토(세 갈래 검토와 지적마다 반박 검증)는 15건 가운데 14건을 확인하고 1건을 반박했다(반박된 것: 행 ID가 NULL·글자인 레이어를 `MainId`로 다시 읽지 않는 것은 문서와 시험이 정한 동작이다). 확인된 14건에는 갈래마다 같은 결함을 따로 센 것이 있다(행 순서의 단정은 세 갈래가 따로 짚었다). 묶으면 다음과 같다.
  - 위치 조회의 결함 다섯(5.2절).
  - TEXT 칸의 메모리 상한이 BLOB에만 맞던 서술(5.3절, medium).
  - 칸 조회의 정렬을 뺀 판단: 행 ID가 되풀이된 표에서는 한도 안에 남는 행이 정렬에 따라 달라지므로 같은 결과가 아니었다.
  - 위치 조회의 경계 id를 이미 고른 경우와 `rows.clear()`를 잡는 시험이 없었던 것.
  - 행 ID 판의 서술 다섯: 행 순서의 단정, "레이어당 64행", 위치 조회가 작은 정수 칸만 읽는다는 주석, 조건 없이 "행 ID로 고른 행만 읽는다"고 쓴 곳, `ClipLayer.text`의 null 조건.

  넷째 판(레이어 행 판)이 고쳤다. 행 ID를 레이어 행에서 받게 바꾸어 위치 조회와 그 경계 판정은 없어졌다. 다만 행 순서의 단정은 행 ID가 행 ID 별칭인 표에서만 풀렸고, 행 ID가 되풀이된 표는 레이어 행 판 검토가 다시 짚었다(아래). 정렬이 정하던 것은 `MainId`로 다시 묻기가 맡는다. `rows.clear()`는 약한 참조 시험이 잡는다. 넷째 판의 바뀐 줄(칸 묶음 조회, 레이어 행의 행 ID, `textLimit`, `node:sqlite` 판독기의 TEXT 바이트 상한)에 표적 변이 25개를 넣었다. 21개가 바로 잡혔다. 남은 넷 가운데 셋은 시험을 더해 잡았다: 같은 레이어의 행이 두 번 오면 처음 행 쓰기, 한도가 차지 않았으면 다시 묻지 않기, 첫 조회의 한도를 레이어 수로 잡기. 남은 하나는 동치다. 행 ID가 없는 경로의 경계 비교(`>=`를 `>`로)인데, 경계 id를 받지 못했다면 그 id의 행은 캔버스 판정에 걸린 것이라 어느 쪽이든 그 id를 알린다.

  레이어 행 판 검토(세 갈래 검토)는 18건을 지적했다. 반박 검증은 둘을 확인한 뒤 멈췄다: 지적을 모두 고친 판을 처음부터 다시 검토하는 편이 낫다고 보았다. 같은 결함을 갈래마다 따로 센 것을 묶으면 다음과 같다.
  - 행 ID로 읽을 때 캔버스를 다시 보지 않은 회귀(medium)와, 같은 캔버스에 `MainId`·행 ID가 같은 행이 둘일 때 이름과 칸이 다른 행에서 오는 것(5.2절).
  - 손상 행이 행 ID 조회와 `MainId` 다시 묻기의 한도를 모두 채우는 경우(5.2절에 한계로 적었다).
  - 칸 조회의 `MainId`를 자르지 않은 것.
  - 결과에 남는 본문이 원래 칸 글자열을 붙잡아 레이어마다 약 2 MiB까지 남는 것(medium, 5.3절).
  - 가져오기가 판독기의 셀 길이 약속을 확인하지 않은 것, 계약이 권한 `length(열)` 선검사, 미리보기 값의 크기(3.7절), 첫 NUL에서 끊기는 TEXT, 빈 BLOB이 NULL로 오는 것(뒤의 넷은 그 전 판들부터 있었다).
  - 시험이 행 ID 경로의 캔버스·되풀이된 행을 고정하지 않은 것, 문서와 주석의 서술(16바이트, 3.9절, 6절 목록, 이 절의 셈과 판 이름).

  이 판(다섯째 판)이 모두 고쳤다. 손상 행이 두 조회의 한도를 모두 채우는 경우만 막지 못한다(열 하나의 조건과 한도로 묻는 한 막을 수 없어 알린다). 이 판의 바뀐 줄에 표적 변이 18개를 넣어 17개가 바로 잡혔다. 남은 하나는 자른 글자열의 사본을 만드는 줄이다. 메모리만 바뀌어 기능 시험으로 가려낼 수 없으므로 측정(5.3절)으로만 확인했다. 레이어 행의 캔버스 셀이 BLOB일 때와 두 셀의 정수 형식(number·bigint)이 갈릴 때의 견주기에는 변이를 넣지 않았다. BLOB은 SQL 비교를 지난 레이어 행에서 생기지 않는다. 정수 형식도 생기지 않는다고 적었지만 틀렸다(아래).

  다섯째 판 검토(세 갈래 검토와 지적마다 반박 검증)는 20건을 지적했다. 반박 검증은 19건을 확인하고 1건을 일부만 맞다고 보았으며(진단 문구는 맞고, 표지 값의 개수는 `textLimit` 설명과 함께 읽으면 정해져 있다) 반박한 것은 없다. 모두 low로 매겼다(medium으로 올라온 셋은 같은 결함이었고, 최악값의 천장은 그 전 판에도 같았으며 실제 파일의 이름은 짧아 검증이 낮췄다). 같은 결함을 갈래마다 따로 센 것을 묶으면 다음과 같다.
  - 이름·UUID의 TEXT를 BLOB의 4배 바이트(16,384)까지 받아 레이어 행 조회의 일시 메모리가 보통 TEXT에서도 2~4배로 늘었고, 5.3·8절의 최악 약 330 MB가 틀렸다(잘못된 UTF-8의 한 꼴은 그 전 판도 같았다). `Offscreen.Attribute`의 TEXT도 같았다.
  - 정수 열을 `limit` 없이 셀 그대로 받았다(그 전 판들부터).
  - `_PW_ID`가 없는 표에서 같은 캔버스에 `MainId`가 되풀이되면 이름과 칸이 다른 행에서 올 수 있었다(그 전 판들부터). 친화도 없는 `CanvasId`에 같은 캔버스의 정수·실수 행이 섞이면 위의 정수 형식 견주기가 결과를 정했다.
  - 계약의 예시 식이 TEXT를 BLOB으로, 빈 값을 NULL로 돌려줬다. 이 판의 셀 길이 확인과 값 모드로 바꾼 획 표지 때문에 그 식대로 만든 판독기에서는 가져오기가 멈추거나 종류 판정이 바뀌었다.
  - `length` 모드가 TEXT를 글자 수로 세어, 판독기가 셀을 엔진에 올리고 맨 앞이 NUL인 TEXT 표지를 0으로 읽었다(그 전 판들부터). 시험용 판독기의 머리 주석은 여전히 `length()`를 권했다.
  - 셀 길이 진단 문구가 TEXT에도 BLOB 상한을 적었고, 셀 길이 확인의 `textLimit` 갈래를 고정하는 시험이 없었다.
  - 문서·주석의 서술: 3.1절 표(34개, NULL 여부만, 연결 열을 따로), 5.3절의 `글자 수 × 4`, 6절 시험 목록의 연결 열, 이 절의 정수 형식 문장, `ClipLayer.text`·`ClipVectorList.role`·`ClipReaderContext.canvasId`·가져오기 주석, 시험 제목 둘과 시험 파일의 JSDoc 자리.

  이 판(여섯째 판)이 모두 고쳤다(5.2·5.3절). 정수 형식 견주기가 결과를 정하던 입력은 이제 가려낼 수 없다고 알리고 칸을 읽지 않는다. 가져오기에 넘기던 캔버스 번호는 쓰이지 않아 뺐다(캔버스는 레이어 행의 셀과 견준다). 이 판의 바뀐 줄에 표적 변이 20개를 넣어 19개가 바로 잡혔고, 남은 하나(묶음의 레이어가 모두 가려낼 수 없을 때 알릴 수를 0으로)는 시험을 더해 잡았다. 새 시험 가운데 되풀이된 `MainId`와 `length` 모드의 시험은 그 수정을 되돌린 코드에서 실패한다.

### 6.4 12차 개정 변이 시험 (2026-12-01)

바뀐 줄과 새 모듈(`chunked-sqlite-gradient.ts`)에 손으로 고른 변이 42개를 하나씩 넣어 관련 시험 파일만 돌렸다(`--bail=1`). 처음에 37개를 잡았다. 살아남은 5개 가운데 4개(꼬리 절 머리 크기 하한 8, 혼색 번호 4의 경계, 둘째 스톱의 간격, 곡선 점 간격)는 시험을 보강해 잡았고, 남은 하나는 동작이 같은 변이(식이 같은 값을 돌려준다)다. 변이는 `InitColor` 해석(초기화 여부, 알파 값 자리, 머리·값 크기 하한, 채널 값 자리), 채움 값(상위 바이트, 채널 순서, 채널 수 비교, 1비트 비트 순서와 무늬 판정, 잘라 담기 조건), 꼬리 절(순서, 머리·값 크기 하한, 값 수 경계, 값 자리), 체크섬(0 건너뛰기, 비교, 계산 범위, 작업량, 버리기), 경고 조건, 그라데이션(위치 척도, 상위 바이트, 판 조건 둘, 길이 조건, 혼색 경계, 머리 조건, 곡선·스톱 간격, 첫째 값 자리, 판 경계, 스톱 수 경계), 채움 대상 선택, 톤(각도 부호, 선 수·망점 모양·고정 농도 자리)에 넣었다.

### 6.5 13차 개정 변이 시험 (2026-12-01)

새 모듈(`chunked-sqlite-adjustment-parameters.ts`)과 바뀐 줄에 변이 26개를 넣어 보정 시험 파일만 돌렸고(`--bail=1`) 모두 잡았다. 변이는 종류별 칸의 자리와 순서(밝기·대비, 레벨 기록의 다섯 칸, 커브 점의 입력·출력, HSV, 컬러 밸런스의 영역과 R·G·B), 기록 간격(레벨·커브), 종류마다 읽는 바이트 수, 그라데이션 맵의 길이 칸 경계와 길이 0, 커브 점 수 경계, 종류 번호 10·12, 진단 코드, 문서 한도에서 값 지우기, 빈 설정 처리에 넣었다.

### 6.6 15차 개정 변이 시험 (2026-12-01)

바뀐 줄에 변이 23개를 넣어 보정·가져오기 시험 파일만 돌렸다(`--bail=1`). 처음에 21개를 잡았다. 살아남은 둘(주선 칸을 마지막 바이트만 보는 변이, 색 선 수의 상한식에서 앞 칸 길이를 빼지 않는 변이)은 시험을 보강해 잡았다. 변이는 2값 트레이스의 크기 하한 둘, 주선 칸 판정, 주선이 있을 때와 없을 때의 개수 칸 자리, 문턱·주선 색 자리, 음수 판정, 개수 상한, 선 간격과 칸 순서, 색 채널 자리, 첫 값 자리, 종류 분기, 폴더 접힘 비트(셋)에 넣었다.

### 6.7 16차 개정 변이 시험 (2026-12-01)

바뀐 줄에 변이 30개를 넣어 판독기·효과 시험 파일만 돌렸고(`--bail=1`) 29개를 잡았다. 남은 하나(반올림 함수의 0 판정 `>=`를 `>`로)는 동작이 같은 변이다(값이 0이면 음수 쪽 식도 −0을 내고 이를 0으로 정리한다). 변이는 반올림 상수와 부호 처리, −0 정리, 폭·높이의 계산 순서, 단위 표의 항목·값·코드, 픽셀 단위의 반올림, 텍스처·포스터화·수채 경계의 길이 경계와 칸 자리·순서, 불투명도 반영과 켜짐의 길이 조건, 톤 칸의 기준 자리, 부속 절을 읽지 않는 변이에 넣었다.

### 6.8 18차 개정 변이 시험 (2026-12-01)

바뀐 줄(`chunked-sqlite-vector.ts`)에 변이 19개를 넣어 벡터 시험 파일 둘만 돌렸고(`--bail=1`) 모두 잡았다. 변이는 조종점의 자리·점당 실수 수·엔디언·칸 순서·반복 범위, 조종점이 없을 때의 null(빈 점 묶음 포함), 곡선 비트 넷의 값과 이웃한 비트의 순서, 비트 검사의 반전, 비트가 없을 때의 값, 곡선 칸 빠뜨리기다.

### 6.9 19차 개정 변이 시험 (2026-12-01)

바뀐 줄(`chunked-sqlite-effects.ts`·`chunked-sqlite-document.ts`·`chunked-sqlite-document-reader.ts`)에 변이 15개를 넣어 효과·가져오기·판독기 시험 파일만 돌렸고(`--bail=1`) 모두 잡았다. 변이는 테두리 종류의 길이 경계·값 비교·자리·기본값과 짧은 절에서 읽지 않기, 테두리 켜짐 무시와 종류의 순서, 수채 경계 절을 켜짐 칸으로 보기, 텍스처 강도·평균 농도 자리 바꿈, 위치·화상 픽셀 잠금 비트, 클리핑의 비트 0, NULL 해상도의 기본값·알림·null이다.

## 7. 실제 샘플 검증 절차

회차별 샘플 선정, CSP 기준본 작성, 레이어 대조와 판정은 [실제 원고 호환성 검증 절차](../qa/clip-manuscript-compatibility.md)를 따른다.

사용자가 소유하거나 사용 허락을 받은 `.clip` 파일을 `tests/corpus/formats/local-samples/`에 둔다(Git이 무시한다).

```bash
pnpm exec tsx scripts/inspect-chunked-container.mts tests/corpus/formats/local-samples/<파일>.clip
pnpm exec tsx scripts/inspect-chunked-document.mts tests/corpus/formats/local-samples/<파일>.clip
pnpm exec vitest run tests/format-gateway/local-samples-corpus.test.ts
```

두 도구는 이름·UUID·픽셀·미리보기 바이트·경로를 출력하지 않는다(문서 도구는 코드마다 싣는 예시 문구의 외부 블록 ID도 가린다). 출력만 공유하면 샘플은 공유하지 않아도 된다. 4차 개정부터 두 도구는 파일에서 나온 문자열(파일명, 표·열 이름, 진단 문구)의 제어 문자를 `\uXXXX`로 이스케이프해 쓰고, 읽기 실패는 경로 없이 오류 코드(`ENOENT` 등)로만 알리며, 파일 하나에서 난 예상 밖 예외는 이름만 알리고 나머지 파일을 계속 검사한다. 종료 코드는 컨테이너 도구 0·1·2·4, 문서 도구 0·1·2·3·4이고 파일이 여럿이면 가장 큰 코드를 쓴다. 컨테이너 도구는 7차 개정부터 문서 DB를 메모리에 불러와(`DatabaseSync#deserialize`, Node 24.16 이상) 연다. 그렇게 불러온 DB는 쓸 수 있고 `readOnly` 옵션도 적용되지 않으므로 `PRAGMA query_only = ON`으로 쓰기를 막고 `trusted_schema = OFF`를 건다. 메모리 DB는 WAL을 쓸 수 없어 WAL 모드 머리(바이트 18·19가 2)를 그대로 불러오면 첫 질의가 `SQLITE_CANTOPEN`으로 실패하므로, 바이트 18·19 가운데 하나가 2이면 사본에서 2인 바이트만 1로 바꿔 연다(SQLite의 `sqlite3_deserialize` 설명이 권하는 우회. 독립 검토 지적: 임시 파일 경로는 이 DB를 읽어 두 경로의 결과가 달랐다. 실패하는 것은 바이트 19가 2인 경우이고 18만 2이면 그대로도 읽히지만 같이 고친다). 사본은 늘 새 메모리에 만든다. 7차 개정 병합본은 `slice()`로 사본을 만들어, `readFileSync`가 돌려준 `Buffer`(그 `slice`는 같은 메모리를 가리킨다)에서는 원본을 바꿨고 그래서 검사 도구가 파일과 다른 SHA-256을 출력했다. 또 2가 아닌 바이트(3 이상)까지 1로 바꿔, 파일 경로가 거부하는 DB를 메모리 경로만 열었다(병합 뒤 검토가 정정). `deserialize`가 없는 Node에서는 전처럼 OS 임시 폴더의 복사본(소유자만 읽는 파일)을 읽기 전용 + `trusted_schema = OFF`로 열고 끝나면 지운다. 어느 쪽이든 일반 표만 열과 행 수를 읽는다(가상 표는 읽지 않는다). 5차 개정부터 `-`로 시작하는 알 수 없는 인자(`-json` 같은 오타)는 사용법 오류(2)이고, `--` 뒤의 인자는 모두 파일로 보며, 도구를 심볼릭 링크로 실행해도 진입점을 알아본다. 6차 개정부터 문서 도구는 가져오는 동안 SIGINT·SIGTERM을 받으면 가져오기를 멈추고 임시 복사본을 지운 뒤 남은 파일은 검사하지 않고 종료 코드 130으로 끝난다. 처리기는 가져오는 동안에만 걸어 두고, SQLite 질의 하나가 오래 걸리면 그 질의가 끝난 뒤에 멈춘다. 컨테이너 도구는 스키마를 동기로 읽어 신호 처리기가 돌 수 없지만, 7차 개정부터 지원하는 Node(24.16 이상)에서는 디스크에 복사본을 만들지 않으므로 Ctrl-C로 끊어도 남는 파일이 없다. `deserialize`가 없는 더 낮은 Node에서는 임시 파일 경로가 남아 있어 Ctrl-C 때 `chunked-container-*` 임시 폴더가 남을 수 있다(직접 지운다).

| 출력 | 확인하는 가정 |
| --- | --- |
| 컨테이너 도구의 `headerLayout`, `head`, `external … idLengths`, `issues` | 컨테이너 문서 2.2절의 모든 항목 |
| 컨테이너 도구의 SQLite 테이블·컬럼 목록 | 3.1절의 열 이름. 없는 열은 코드가 기본값을 쓴다 |
| 문서 도구의 `canvas … -> W×H px (unit-conversion)` | 3.2절의 환산·반올림 규칙 |
| 문서 도구의 `extent: equalsCanvas / insideCanvas / outsideCanvas` | 캔버스 전체를 덮는 레이어의 크기와 환산 결과의 일치(3.2), 위치 합산(3.4). S1 10대로 루트 밖 레이어의 오프스크린이 256의 배수로 올린 크기라면 `equalsCanvas`가 거의 0이고 전면 레이어가 `outsideCanvas`로 세어진다. 이때는 그 범위가 원점에서 시작하고 폭·높이가 환산 결과를 256의 배수로 올린 값과 같은지 본다(도구는 아직 이 칸을 따로 세지 않는다, 4절) |
| 문서 도구의 `placement`·`drawToRenderType` | 3.4절의 어긋남(렌더 오프셋을 더해야 하는가). S1 03대로라면 `drawToRenderType` 값은 레이어 종류마다 정해져 있다. 두 규칙은 렌더 오프셋이 0이 아닌 레이어에서 다른 위치를 내므로(상쇄하는 레이어라면 레이어를 옮긴 경우) 그런 레이어의 값 분포를 따로 본다. 최종 판정에는 미리보기 대조가 필요하다 |
| 문서 도구의 `composite`·`visibility`·`lock`·`folderFlags` 분포 | 3.3절의 비트·합성 모드 표, 4절의 어긋난 비트 |
| 문서 도구의 `warnings`·`unsupported` 코드별 건수 | 접히기 전의 총계(`diagnosticCounts`). 텍스트 레이어가 수천 개여도 `clip-layer-kind-not-rendered×N`의 N이 50에서 포화하지 않는다 |
| 문서 도구의 `clip-layer-kind-unknown`, `clip-text-*`, `clip-vector-*` 건수 | 3.3절의 종류 판정 표(`clip-layer-kind-unknown`은 0이어야 한다), 3.8·3.9절의 배치(형식 진단은 0이어야 한다. `clip-vector-external-absent`는 정상 상태) |
| 문서 도구의 `pixels … (color/gray)`, `unsupported` | 3.5·3.6절의 블록 배치. 알파·색이 어긋났다면 결과가 깨져 보인다 |
| 문서 도구의 `storedBlocks: layersWithStoredBlocks / layersAllInitial / totalBlocks`, `warnings`의 `clip-offscreen-external-absent` 건수 | 외부 ID 대조 가정(3.1절: 대소문자, `ExternalChunk` 판정). **그림이 있는 문서인데 `layersWithStoredBlocks=0`이면 대조가 어긋난 것이다** — 모든 레이어가 조용히 투명하게 읽혔다는 뜻이다 |
| 컨테이너 도구의 SQLite 표 목록의 `ExternalChunk`와 문서 도구의 외부 블록 수 | S2의 "`ExternalChunk`에 실려 있는 것만 실체가 있다"와 이 구현의 "`CHNKExta`가 있는 것"이 같은 ID 집합을 가리키는지(행 수와 ID가 맞아야 한다) |
| 문서 도구의 `preview … aspectMatchesCanvas` | 캔버스 크기 환산(가로세로비) |
| 코퍼스 테스트 | 위 가정이 한꺼번에 어긋나지 않았는지(구조 진단 없음 — 경고는 `clip-offscreen-external-absent`와 7차 개정에서 더한 `clip-vector-external-absent`만 허용, 읽지 못한 레이어 없음 — 코드별 총계로 보고 의도적으로 읽지 않는 코드만 허용(`clip-layer-kind-unknown`과 글자 묶음·벡터 목록의 한도 진단은 허용하지 않는다), 범위와 픽셀 길이 일치, 미리보기 비율, **외부 블록이 있고 픽셀을 읽은 래스터 레이어가 있으면 저장된 블록을 푼 레이어가 하나 이상 있을 것**, **외부 블록이 없다고 본 벡터 목록(`clip-vector-external-absent`)이 있으면 객체를 읽은 목록이 하나 이상 있을 것**(7차 개정, 독립 검토 지적: 없으면 `VectorData`와 `CHNKExta`의 대조가 모두 어긋나도 통과했다)). 두 단언은 그림이 없는 문서나 외부 블록이 벡터·텍스트용뿐인 문서에서 틀릴 수 있으므로 실패하면 먼저 샘플을 확인한다 |

**다음 단계(아직 하지 않음)**: S2는 레이어를 합성한 결과가 `CanvasPreview`와 오차 0으로 일치한다고 보고했다. 일반 합성기를 만들어 같은 대조를 하면 픽셀 환원(알파·색 순서·직선 알파)을 가장 직접 검증할 수 있다. 실제 샘플이 있어야 의미가 있어 보류했다. 애니메이션 파일은 미리보기에 어니언 스킨이 들어 있을 수 있어 이 대조에서 뺀다(S1 08, 3.7절).


### 7.1 실제 샘플 검증 결과 (9차 개정, R0)

R0의 `.clip` 26개(10.2~162.5 MB, 같은 그림의 EX·PRO·debut 판 포함)를 컨테이너 안에서 위 두 검사 도구와 가져오기(픽셀 해독 포함)로 돌렸다. 파일은 저장소에 넣지 않았고, 아래 수는 도구의 집계 출력에서 왔다.

| 항목 | 결과 |
| --- | --- |
| 컨테이너 | 26개 모두 `csfchunk`, 머리 배치 length-then-offset, 진단 0건. 청크는 `Head`·`SQLi`·`Foot` 하나씩과 `Exta` 24~1,501개 |
| 가져오기 | 26개 모두 성공. 레이어 3,302개: folder 305, frame-folder 21, paper 25, raster 2,601, text 64, vector 215, image-material 13, model3d 3, story-info 6, adjustment 16, fill 26, other 2 |
| 외부 ID 대조(3.1절) | 픽셀을 읽은 레이어 794개 가운데 773개가 저장된 블록을 풀었다(29,734블록). 대소문자 가정이 맞다. **17차 개정**: `CHNKExta`의 외부 ID 7,463개와 DB의 `Offscreen`·`VectorObjectList`·`LayerThumbnail` 칸이 가리키는 외부 ID 27,392개가 모두 대문자 16진이었고, 26개 모두 `ExternalChunk` 표의 외부 ID 집합이 `CHNKExta` 청크 집합과 같았다(표에만 있거나 청크에만 있는 ID 0개). DB가 가리키지만 청크가 없는 외부 ID는 20,172개였다(데이터 없는 오프스크린 등, 3.1절) |
| 색조 보정(3.10절) | 16개 모두 `FilterLayerInfo`를 경고 없이 읽었다(모르는 종류 번호 없음) |
| 레이어 효과(3.11절) | `LayerEffectAttached` = 1인 15개 모두 설정을 읽었다(판 2, 켜진 효과는 모두 테두리) |
| 기본값 진단(3.3절) | `clip-layer-value-invalid`·`clip-layer-visibility-missing` 0건 |
| 9차 개정 전에 읽지 못한 것 | 1비트 마스크 77건(`clip-offscreen-stream`), 1비트 단색 25건(`clip-offscreen-mono-unsupported`). 9차 개정 뒤 0건이고 마스크 40개 모두 값을 읽었다 |
| 남은 진단 | 9차 개정 뒤: `clip-offscreen-limit` 1,908건(디코드 예산, 아래), `clip-offscreen-format` 15건(알파 한 평면인 렌더 오프스크린), `clip-layer-kind-unknown` 2건(애니메이션 키프레임 레이어), 경고 `clip-offscreen-external-absent` 1건. **10차 개정 뒤**: 형식 불일치·종류 미상 0건, `keyframe` 2개(렌더 캐시를 읽음), 덮임 정도 렌더를 회색으로 읽어 회색 레이어 25개. 의도된 미지원이 아닌 진단은 `clip-offscreen-limit` 1,933건뿐이고, 새로 읽은 레이어에서 저장된 데이터가 없는 외부 블록 경고가 5건으로 늘었다 |

**디코드 예산이 실파일의 가장 큰 한계다.** 가져오기는 레이어마다 오프스크린 전체 크기의 RGBA8 버퍼를 만들고 문서 전체에서 `maxDecodedBytes`(1 GiB)까지만 잡는다. R0에서 렌더 오프스크린의 첫 단계만 더해도 문서 하나가 0.27~16.9 GiB였고 26개 가운데 24개가 1 GiB를 넘었다. 초기 색이 투명한 오프스크린을 저장된 블록의 외접 사각형으로 잘라 담는 방법을 계산해 보았지만(전체의 0.12~0.77배) 18개는 여전히 1 GiB를 넘었다. 그래서 예산을 늘리거나 잘라 담는 것으로는 풀리지 않고, 레이어를 하나씩 넘겨 받는 쪽이 자기 타일 저장소에 쓰고 버퍼를 놓게 하는 스트리밍 API가 필요하다.

**11차 개정의 넘기기(5.4절)로 R0를 다시 가져온 결과**: 26개 모두 의도된 미지원이 아닌 진단 0건(`clip-offscreen-limit` 포함), 넘긴 버퍼 2,507개·39.5 GiB, 가장 큰 버퍼 271 MiB, 26개를 모두 가져오는 데 120초, 프로세스의 최대 상주 메모리(1초마다 표본) 약 1 GiB였다. 넘겨받는 함수 없이 가져오면 앞선 판과 같이 예산에 걸린다.
**12차 개정 뒤 R0를 다시 가져온 결과**(넘기기): 26개 모두 의도된 미지원이 아닌 진단 0건이고, 경고는 `clip-offscreen-external-absent` 14건뿐이었다(체크섬 불일치 0건, 0이 아닌 체크섬을 가진 데이터 블록이 모두 맞았다). 채움 레이어 26개 모두 `gradient`를 읽었고(단색 19, 스톱 52개, 모두 직선·혼색 0·보정 3), 톤 절이 있는 레이어는 15개(모두 꺼짐)였다. 넘긴 버퍼 2,507개(순서·대상·범위·바이트)와 레이어마다의 초기 값·저장 블록 수·마스크 바깥 값을 합친 SHA-256이 11차 개정 코드(별도 작업 트리)와 같았다. 곧 `InitColor` 해석의 정정과 체크섬 검사는 R0의 출력을 바꾸지 않는다. 26개를 가져오는 데 122초가 걸렸다(11차 개정 120초).

**13차 개정 뒤**: R0의 색조 보정 레이어 16개(레벨 보정 4, 톤 커브 3, 색상·채도·명도 7, 컬러 밸런스 2) 모두 `parameters`를 경고 없이 읽었다. 레벨 보정은 모두 0번 기록만, 톤 커브는 0번 또는 3번 기록만 기본값이 아니었다(3.10절). 의도된 미지원이 아닌 진단은 그대로 0건이다.

**15차 개정 뒤**(픽셀은 풀지 않음): 26개에서 레이어 3,297개를 읽었고 의도된 미지원이 아닌 진단과 경고는 0건이었다. 폴더 326개(폴더 305, 칸 틀 폴더 21. 루트 제외) 가운데 262개가 `folderCollapsed`(`LayerFolder` 17)였고 64개는 펼쳐져 있었다(1). 2값 트레이스 보정은 없었다. 위 가져오기 행의 "레이어 3,302개"는 같은 칸의 종류별 수의 합(3,297)과 맞지 않아, 이번에 센 수(3,297)와 함께 적어 둔다.

**16차 개정 뒤**(픽셀은 풀지 않음): 캔버스 26개(px 14, mm 11, inch 1)의 픽셀 크기는 앞선 판과 같았다(R0에는 환산값이 .5 경계에 걸리는 캔버스가 없었다). 의도된 미지원이 아닌 진단과 경고는 0건이었다. `LayerEffectAttached`가 1인 레이어 15개 모두 텍스처(꺼짐, 19차 개정의 이름으로 강도 30·평균 농도 128), 톤의 불투명도 반영(참)과 포스터화(꺼짐, (60, 50%)·(120, 30%)), 수채 경계(19차 개정의 이름으로 테두리 종류 0, 범위 5·불투명도 50·어둡기 20·흐림 폭 10, 새 칸 없음)를 읽었다.

**18차 개정 뒤**(픽셀은 풀지 않음): 벡터 객체 77,581개의 곡선 종류는 스플라인 76,805개, 직선 711개, 2차 베지에 53개, 3차 베지에 12개였고, 조종점 배열의 길이가 모두 점 수와 점 크기에 맞았다(88바이트 점은 null). 열린 2차 베지에 획 29개의 마지막 조종점은 모두 0이었다. 의도된 미지원이 아닌 진단과 경고는 0건이었다.

**19차 개정 뒤**(픽셀은 풀지 않음): 효과 레이어 15개 모두 `enabled`가 `edge` 하나였고(테두리 종류 0), 텍스처는 강도 30·평균 농도 128이었다. 잠금 비트 5·6이 켜진 레이어는 없었고 아래 레이어에 클리핑되는 레이어는 344개로 앞선 판과 같았다. 캔버스 26개 모두 해상도가 있어 `clip-canvas-resolution-default`는 나오지 않았다. 의도된 미지원이 아닌 진단과 경고는 0건이었다.

---

## 8. 알려진 한계와 하지 않은 것

- **미해결**(3·4절): `BlockStatus`의 정확한 뜻(12차 개정, 3.6절. 19차 개정: 픽셀과 무관한 블록의 편집·캐시 상태로 보인다), `Canvas` 행이 둘 이상인 파일(S1 03은 `Project.ProjectCanvas`가 쓸 캔버스를 가리킨다고 적었지만 구현은 `Project`를 읽지 않고 `MainId`가 가장 작은 행을 쓴다), 외부 청크 없는 오프스크린의 그룹 캐시 예외(S2가 옮긴 보고), 텍스트 글자 이미지의 높이와 `LayerOffset` 가산, 텍스트 레이어의 저장 픽셀(S1 03·06은 있으면 쓰라고, S2 §2.3은 측정한 파일에 없었다고 적었다. 4절. 19차 개정 R0: 텍스트 레이어 70개 가운데 66개는 렌더 오프스크린의 데이터가 없었고 4개만 있었다). 앞선 판이 여기 둔 "텍스트·벡터 레이어의 저장 픽셀(S1과 S2가 어긋남)" 가운데 벡터 쪽은 귀속 오류라서 지웠다(3.3절). 19차 개정에서 `LayerVisibility` 비트 2(자 표시), `LayerLock` 비트 0·4·5·6(비트 5·6은 15차 개정의 추정과 반대), 용지 레이어의 `MonochromeFillInfo`(채움 색과 용지용 표지), NULL 단위·해상도(CSP의 생성자 값 픽셀·72 dpi)를 R1로 확정했다(3.2·3.3·3.6·3.11절). 벡터 점 104·120바이트의 뒤쪽은 18차 개정에서 베지에 조종점으로 확정했다(3.9절).
- **읽지 않는 것**: 16비트·CMYK·실수 오프스크린, 표현색 규칙에 맞지 않는 알파 한 평면 렌더 오프스크린, 텍스트·벡터·채움 레이어의 저장 픽셀(3.3절 정책), 글자 조판과 CSP가 그려 둔 글자 이미지(서식 레코드 50), 뜻을 모르는 서식 레코드의 내용(ID와 길이만 남긴다), 벡터 획 그리기(스플라인·베지에 곡선의 계산 포함)와 점의 나머지 값(+40~+87)·머리 92·76의 브러시 칸, 그라데이션·3D·화상 소재의 편집 정보, 색조 보정의 적용(설정 값은 13차 개정부터 `parameters`로 싣고, 2값 트레이스는 15차 개정부터 싣는다. 레벨·커브의 4~31번 기록은 RGB 적용에 쓰지 않는다), 컷 틀 폴더의 마스크(칸 모양은 `vector`로 읽는다), 애니메이션, `.cmc`, 썸네일, 레이어 효과의 적용과 테두리·톤 밖 효과의 설정 값(톤의 뜻 모를 칸 포함), 그라데이션·단색 채움의 그리기(설정은 `gradient`로 읽는다)·타임랩스 같은 부속 정보, 마스크의 적용.
- **기본값으로 읽는 것**: 안전 정수 범위를 벗어나거나 정수가 아닌 정수 열 값(좌표 포함)은 "값 없음"으로 보고 0 같은 기본값을 쓴다. 8차 개정부터는 열마다 세어 `clip-layer-value-invalid`로 알린다(그 전에는 좌표가 뭉개져도 진단이 남지 않았다). 정상 파일에서는 일어나지 않을 것으로 보지만 실파일로 확인하지 못했다. `LayerVisibility`가 NULL이거나 열이 없으면 보임(1)으로 읽고 `clip-layer-visibility-missing`으로 알린다. S1 02는 참/거짓 값의 NULL을 0과 같다고 적었지만, 17차 개정에서 R1로 CSP가 NULL 칸을 읽지 않고 레이어의 기본값(표시 1, 불투명도 256, 나머지 0)을 둔다는 것을 확인했다(3.3절). 열이 아예 없을 때는 확인하지 못했다.
- **CPU**: 작업량 누계 기본값 4 GiB는 적대적 입력이 이 환경에서 약 40~60초의 CPU를 쓰게 할 수 있다(5.3절 실측: 허프만 부호화 블록 약 39~47초, 15비트 표를 가득 채운 DEFLATE 블록 약 50~57초. 대부분 해제와 복사). 이벤트 루프 양보와 중단 신호 확인은 유지되지만 확인 간격은 데이터 블록 64개(또는 오프스크린 하나)라서 최악의 블록(31~36 ms)이 이어지면 약 2.2초(64 × 35 ms, 계산값)가 걸릴 수 있다. 앱은 작업자에서 시간 제한과 함께 쓰고 필요하면 `maxWorkBytes`를 낮춘다(작업량 1 GiB가 최악 약 10~14초에 해당).
- **판독기의 엔진 메모리**: `limit`이 막는 것은 JS 힙뿐이다(5.2절). 큰 셀이 엔진 메모리에 올라오는 것은 판독기가 막아야 하며 이 저장소의 테스트용 판독기는 막지 않는다. 레이어 이름·UUID 열은 자르기 전에 최악 약 330 MB가 일시적으로 올라올 수 있다(5.3절. 다섯째 판까지는 TEXT를 16,384바이트까지 받아 약 1.3 GB였다). 텍스트 배열 칸(1 MiB + 1까지 요청)도 같은 방식으로 자른다.
- **글자 묶음·벡터 목록의 메모리와 CPU**(7차 개정, 독립 검토 뒤 고침): 두 결과는 디코드 예산 밖이고 고정 한도만 받는다. 초안에 없던 문서 전체의 객체 수·묶음 수 상한을 두고, 같은 외부 블록은 한 번만 풀며, 목록마다 양보하도록 고쳤다(5.3절). 남은 것: 상한을 함께 채운 최악 벡터 약 420 MB(18차 개정의 측정은 88바이트 점 407 MiB, 조종점이 있는 120바이트 점 585 MiB)·텍스트 약 170 MB(5.3절, 벡터는 객체마다 타입 배열 넷, 조종점이 있으면 다섯), 목록 하나를 푸는 동안의 무양보, 래스터 연결 조회의 중복 `MainId` 재질의(5.2절).
- **환원이 아닌 것**: `pixels`는 레이어 자체의 직선 알파 RGBA8이고 마스크·클리핑·불투명도·합성 모드는 적용하지 않는다.
- **쓰기**: 하지 않는다. `encodeClipContainer` 등은 합성 테스트 픽스처용이며 CSP가 여는 파일을 만든다고 보증하지 않는다.
- **앱 연결**: 하지 않았다(이 변경의 범위 밖). 앱 코드가 이 코덱을 호출하는 곳은 없다(같은 패키지의 다른 팀 모듈 `clip-vector-layer.ts`는 앱의 등록표가 이름으로 올려 두었다. 아래 항목). 연결할 때는 출처·라이선스 운용에 대한 소유자·법무 확인과 `AGENTS.md` 5절의 앱 경계·패키지 구조 검증(`pnpm validate:architecture`)이 필요하고, 운영 배포는 `AGENTS.md` 8절과 `DEPLOY.md`의 정책을 따른다.
- **다른 팀 모듈 `clip-vector-layer.ts`**(7차 개정에서 대조): 이 모듈의 `.clip` 벡터·스크린톤 복원은 공개 명세에 없는 표와 형식을 읽는다. `VectorNormal` 표와 그 셀 안의 인라인 획 BLOB(`TSV4` 형식과 "레거시 빅엔디언" 형식)은 S1·S2 어디에도 없고, 명세에서 벡터 목록은 `VectorObjectList.VectorData`가 가리키는 외부 청크다(S1 05, 3.9절). 스크린톤 복원이 읽는 `LayerUseEffect`·`LayerTone*` 열도 명세에 없다(S1의 레이어 효과는 `LayerEffectAttached`·`LayerEffectInfo`다). 분석 에이전트의 일회용 스크립트로 명세 배치의 객체(머리 88, 점 88바이트)를 넣어 보니 앞에 8바이트 길이가 있을 때는 획 0개, 없을 때는 뜻 없는 값의 획 1개를 경고와 함께 돌려줬다. 7차 개정은 이 사실을 모듈의 주석과 `@deprecated`로 밝혔고 동작은 바꾸지 않았다. 앱 쪽에서는 지연 로딩 등록표(`apps/web/src/domains/creator/studio-cuttoon-editor/studio-ecosystem-lazy-registry.ts`)가 내보내기 이름 `parseClipVectorStrokeBlob`로 올려 두었을 뿐이다. 명세에 기반한 판독은 `ClipLayer.vector`다. 모듈을 고치거나 등록을 내리는 결정은 그 모듈을 맡은 쪽의 일이다.
- **실파일(R0)에서 드러나 미룬 것**(9차 개정. 7.1절):
  - (11차 개정에서 해결) 디코드 예산: 레이어를 하나씩 넘기는 `pixelSink`(5.4절)로 R0 26개를 모두 읽는다. 넘겨받는 함수 없이 결과 하나에 모든 픽셀을 담는 길은 앞선 판처럼 1 GiB에서 멈춘다(의도한 상한). 앱 연결 때 넘겨받는 쪽(타일 저장소·작업자로 넘기기)을 정한다.
  - (10차 개정에서 해결) 알파 한 평면인 렌더 오프스크린(R0 15건): 표현색 규칙으로 읽는다(3.6절). 규칙은 R0 실측이고 CSP의 그리기 코드로 확인하지는 않았다.
  - (10차 개정에서 해결) 애니메이션 키프레임 레이어(R0 2개): `keyframe`으로 판정해 렌더 캐시를 읽는다(3.3절). 키프레임 자체(변형 전 픽셀과 시간에 따른 값)는 읽지 않는다.
- **명세 원문 대조에서 나왔지만 미룬 것**(2026-11-29, 분석 여덟 갈래의 제안. 이유는 한 줄씩):
  - `.cmc` 작품 판독기(쪽 순서·작품 설정): S1 07만 적었고 진입점과 쪽 파일 연결이 따로 필요하다. 지금은 SQLite 단독 입력을 `.cmc`를 가리키는 문구로 거부한다.
  - 컷 틀 폴더의 칸 마스크 만들기: 칸 모양은 `vector`로 읽지만 마스크로 만들려면 경로를 칠해야 해서 그리지 않는 이 코덱의 범위 밖이다.
  - 텍스트 렌더 이미지 붙이기(서식 레코드 50 + 레코드 42 + 말풍선 중심): 놓는 규칙은 S1만이고 S2와 세부가 다르다(4절). 실샘플로 먼저 확인한다.
  - 화상 소재의 원본 픽셀(`ResizableOriginalMipmap`)과 배치 변환(`ResizableImageInfo`): S1이 배치를 추측으로 표시했고 변형에는 그리기가 필요하다.
  - 레이어 썸네일(`LayerThumbnail`): 두 명세가 같게 적었지만 가져오기 결과에서 쓸 곳이 아직 없다.
  - 레이어 효과의 나머지 설정(선 추출의 값, BLOB 끝의 이름 없는 칸, 톤의 뜻 모를 칸. 19차 개정에서 이름은 모두 알았다, 3.11절): 9차 개정은 효과 종류·켜짐과 테두리의 굵기·색을, 12차 개정은 톤의 칸 일곱을, 16차 개정은 텍스처·수채 경계와 톤의 불투명도 반영·포스터화를 싣는다(3.11절). 남은 칸은 R1의 읽기·쓰기 함수에 자리만 있고 뜻이 이름으로 드러나지 않아, 효과를 그리게 될 때 함께 정한다. 17차 개정: CSP의 레이어 속성 이름 표(0x104e87580부터)에 선 추출 설정 이름 13개(`linequality`·`lineblackthreshold`·`linewidthtune` 등)가 있지만, 이름과 저장 칸을 잇는 코드는 속성 창 쪽이라 `.clip`을 읽는 코드만 본다는 이 분석의 범위에서 따라가지 않았다.
  - 라이트 테이블 참조 레이어(`LayerType` 10016, S1 08): 그리지 않는 레이어인데 지금은 표지 열에 따라 다른 종류(예: `ResizableImageInfo`가 있으면 화상 소재)로 판정될 수 있다. S1만 적어 판정 규칙을 실샘플로 확인한 뒤 넣는다.
  - 키프레임 레이어의 변형 전 픽셀(`TimeLineOriginalMipmap`, S1 08): S1은 키프레임 레이어가 `LayerRenderMipmap`을 저장하지 않는다고 적었지만 R0의 키프레임 레이어 2개에는 그 열이 있었다(위 "실파일에서 드러나 미룬 것"). 애니메이션은 범위 밖이다.
  - 타임라인 메타데이터(프레임레이트·재생 범위·트랙): S1 08만 자세히 적었고 쓸 곳이 정해지지 않았다.
  - `ParamScheme`로 저장한 판을 가리기(S1 09): S1만이고 일부가 추측이다. 진단에 판을 싣는 이점이 작다.
  - (17차 개정에서 확인) `ExternalChunk` 표와 `CHNKExta`의 교차 확인: R0 26개 모두 두 집합이 같았다(7.1절). 판정은 지금처럼 `CHNKExta`로 하고 표는 읽지 않는다.
  - `maxSourceBytes` 기본값(1 GiB)과 1 GiB를 넘는 실제 파일(5.3절): 입력 전체를 한 번 복사하는 구조라 한도를 올리기 전에 필요한 청크만 읽는 방식을 먼저 정해야 한다. 펼침 페이지가 `maxLayerPixels`를 넘는 문제도 같다.
  - (12차 개정에서 해결) 마스크 격자 안 저장되지 않은 블록의 값: R1(CSP의 블록 초기화 함수)로 `InitColor`를 따른다는 것을 확인했다(4절).
  - (17차 개정에서 해결) `LayerVisibility` NULL 규칙: CSP의 DB 행 읽기는 NULL 칸의 변수를 덮지 않아 생성자의 1(보임)이 남는다(3.3절). 열이 아예 없는 파일은 확인하지 못했다(DB 틀에 빠진 열을 `DEFAULT 0`·`DEFAULT NULL`로 더하는 함수 0x1039d6368이 있지만 파일을 열 때 부르는지는 따라가지 않았다). R0에는 NULL도 빠진 열도 없었다.
  - 그 밖의 작은 제안(클리핑 바탕 레이어 색인, 레이어 컬러(표현색은 10차 개정이 읽는다), 캔버스 부가 정보, 블록 꼬리 절 확인, `Parameter` 나머지 값 대조, 미리보기 크기 열, 2D 카메라 폴더 표시, `CanvasRenderMipmapForceSaved` 파일의 채움 렌더 읽기, 루트 폴더 오프스크린 크기와 256 배수 범위를 세는 검사 도구 칸)은 값이 작거나 실샘플이 먼저라서 미뤘다.
- **검토 지적 가운데 다르게 처리했거나 남은 것**(세 번째·네 번째 독립 검토, 2026-11-29 6차 개정 기준): 컨테이너는 첫 `CHNKFoot` 뒤의 바이트를 청크로 읽지 않는다. 공개 명세 세 종 모두 `CHNKFoot`을 청크 순서의 끝에 두었으므로(S1·S2는 빈 마지막 청크로, S3은 "footer"로 적었다) 그 뒤를 읽어 외부 블록을 찾는 대신, 남은 바이트를 `clip-trailing-bytes`로 알리고 그때는 없는 외부 블록을 "데이터 없음"으로 단정하지 않는 쪽을 택했다. 변이 시험은 바뀐 줄과 새 모듈만 다시 돌렸다(6.2·6.3절). 6.1절 표 전체를 다시 만들지는 않았다.
