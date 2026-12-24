# Clip Studio Paint `.clip` 문서 읽기 코덱: 제3자 공개 명세 기반 (2026-10-29)

- **상태**: `current` — 구현, 합성 단위 테스트 1,137종(2026-12-01 24차 개정 기준. 이와 별도로 로컬 실샘플 게이트 시험 1종), 변이 시험 2,576종(2026-10-30, 3차 개정 코드 기준)과 4~6차 개정에서 바뀐 줄의 변이 시험 265종(2026-11-29, 6.2절), 7차 개정의 바뀐 줄·새 모듈 변이 시험(6.3절), 독립 검토 2회(두 번째의 지적 반영까지)를 마쳤고, 그 뒤 세 번째·네 번째 독립 검토에서 확인된 지적을 4~6차 개정에서, 명세 원문을 장마다 대조한 분석의 지적을 7차 개정에서 반영했다. 7차 개정 초안에 대한 독립 검토 2회(명세 충실도·견고성)의 지적도 같은 개정에서 반영했다(반영하지 않은 것과 그 이유는 8절). 8차 개정(2026-11-30)은 8절에 미뤄 둔 항목 가운데 색조 보정 레이어의 설정과 레이어 효과 표지(3.10절), 기본값으로 읽은 값의 진단(3.3절)을 더했다. 9차 개정(2026-11-30)에서 **처음으로 실제 파일을 열었다**: CELSYS가 공식 다운로드 페이지에서 배포하는 샘플 `.clip` 26개(R0)로 가져오기 전체를 돌려 검증했고(7.1절), 사용자의 요청으로 CLIP STUDIO PAINT 5.1.5(macOS)의 실행 파일을 정적 분석했다(R1, 2절). 그 결과로 1비트 마스크·단색 레이어를 읽고(3.6절) 레이어 효과 설정을 푼다(3.11절). 10차 개정(2026-12-01)은 R0에서 드러난 나머지 둘, 덮임 정도만 저장된 렌더(표현색, 3.3·3.6절)와 애니메이션 키프레임 레이어(3.3절)를 읽는다. 11차 개정(같은 날)은 레이어를 하나씩 넘겨받는 가져오기(`pixelSink`, 5.4절)를 더해 R0 26개를 진단 없이(의도된 미지원만) 모두 읽는다. 12차 개정(같은 날)은 R1을 넓혀 블록 체크섬 검사(3.6절), `InitColor`의 뜻(3.5절), 그라데이션·단색 채움 설정(`ClipLayer.gradient`, 3.12절), 톤 효과 설정(3.11절)을 더했다(R0의 출력은 11차 개정과 바이트까지 같다, 7.1절). 13차 개정(같은 날)은 색조 보정 설정을 종류별 값(`adjustment.parameters`)으로 풀고 종류 번호 10~12를 더했다(3.10절). 14차 개정(같은 날)은 레벨·커브 기록과 채널의 대응을 R1로 확정했다(3.10절). 31차 개정(2026-12-22)은 앱이 가져온 쪽을 CSP의 미리보기에 맞추려고 CSP가 그리는 규칙을 옮겼다: 타임라인과 키프레임, 클리핑의 기준, 레이어 컬러와 표현색, 합성 모드의 식, 이미지 소재, 끝 모양 그림과 리본, 종이 질감(3.14~3.20절), 글자의 서식 레코드(3.8절), 벡터와 채움을 그리는 식(3.9·3.12절), 레이어 효과의 테두리(3.11절). 앱의 변환기와 쪽 그림의 대조는 5.5절과 7.2절에 있다. 32차 개정(2026-12-23)은 레이어 효과의 톤을 옮겼다(3.21절). 36차 개정(같은 날)은 저장된 획을 CSP가 찍는 대로 그린다(3.25절). 37차 개정(같은 날)은 작품 파일(`.cmc`)을 읽어 여러 쪽을 차례대로 가져온다(3.26·5.6절). 38차 개정(같은 날)은 레이어의 특수 자를 읽어 페이지의 자로 옮긴다(3.27·5.5절). 39차 개정(2026-12-24)은 재단 설정을 읽고(3.28절), 타원인 동심원자를 옮기고, 큰 그림을 화면에 보이는 만큼만 풀어 그린다(5.5절). 다른 포맷 사실은 여전히 제3자가 공개한 명세 문서에서 왔으며, R0·R1로 맞춰 본 항목만 그렇게 표시했다. 실제 파일로 검증하는 절차와 도구는 7절에 있다.
- **작성일**: 2026-10-29 (같은 날 2차 개정: 첫 독립 검토 지적 반영. 2026-10-30 3차 개정: 두 번째 독립 검토 지적 반영. 2026-11-29 4차 개정: 세 번째·네 번째 독립 검토 지적 일부 반영 — DEFLATE 블록 작업량 선청구(5.3절), 진단 문구의 제어 문자 이스케이프와 외부 ID·절 이름 노출 제한, 판독기·검사 도구의 일반 표 한정(5.2절), 검사 도구의 경로 비노출·출력 이스케이프·종료 코드(7절), 앱 연결 서술 정정. 같은 날 5차 개정: 청크 라벨 검증, 마지막 청크 뒤 남은 바이트의 알림과 그때 "데이터 없음"으로 단정하지 않기, 외부 ID 끝 NUL의 양쪽 처리, 숫자형 `BlockData` 구분(3.1절), 검사 도구의 `-` 옵션 오타·`--`·심볼릭 링크 진입점, 시험 소스의 보이지 않는 문자 정정. 같은 날 6차 개정: 컨테이너 진단 문구 한글화, 공개 명세에 없는 종류의 청크·되풀이된 `CHNKHead`를 한 번만 알리고 낯선 종류가 있으면 "데이터 없음"으로 단정하지 않기, 문서 검사 도구의 SIGINT·SIGTERM 처리(7절), 코퍼스 게이트의 경고 허용 목록, 바뀐 줄 변이 시험(6.2절). 같은 날 7차 개정: 컨테이너 검사 도구가 문서 DB를 메모리에서 열기(Node 24.16 이상, 7절), 종류 판정 전에 `LayerType`의 마스크 비트 떼기(3.3절), 텍스트·작품 정보 레이어의 글자 묶음(`ClipLayer.text`, 3.8절)과 벡터 목록의 객체·점(`ClipLayer.vector`, 3.9절) 읽기, 판정 표에 맞지 않은 `other` 레이어의 `clip-layer-kind-unknown`, 벡터 저장 픽셀을 "S1과 S2가 어긋남"으로 적은 귀속 오류와 명세 원문 대조로 찾은 귀속·사실 정정(3·4절), 7차 변이 시험과 그때 찾은 TEXT 본문 잘림 표시 결함 수정(6.3절), 다른 팀 모듈 `clip-vector-layer.ts`의 명세 불일치 표시(8절). 같은 날 7차 개정 초안의 독립 검토 반영: 벡터의 문서 객체 수 한도·같은 외부 블록 한 번 풀기·목록마다 양보(3.9·5.3절), 점 수 손상을 한도보다 먼저 판정, 말풍선·꼬리·컷 틀의 `closed`, `listsTruncated`, 첫 묶음 자리 지키기와 레코드 한도 전용 코드·묶음 수 문서 한도(3.8절), 같은 `MainId` 행이 밀어낸 id 다시 묻기(5.2절), WAL 머리 DB의 메모리 열기(7절), 실샘플 관문의 벡터 단언, 레코드 50 귀속 문구, 바뀐 줄 변이 시험(6.3절). 병합 뒤 독립 검토 반영(후속 개정): 다시 묻기 횟수 상한과 `clip-layer-rows-crowded`, 다른 캔버스의 같은 `MainId` 행 거르기, 텍스트를 레이어 배열 순서로 읽기(5.2·3.8절), 개수 한도를 바이트 확인 뒤에 보기(3.8·3.9절), 빈 점 묶음을 목록마다 만들기, `clip-vector-list-columns-missing`, WAL 우회가 `Buffer` 원본을 바꾸지 않고 2인 바이트만 고치기(7절), 텍스트 저장 픽셀의 출처 귀속 되돌림(3.3·4·8절), 최악 메모리 계산값 정정(5.3절). 수정분 재검토 반영: 텍스트 칸·벡터 연결 열을 행 ID(`_PW_ID`)로 읽기(5.2·3.8·3.9절), 텍스트 칸을 쥐는 양과 마지막 레이어의 글자 수 서술(5.3절). 행 ID 판 검토 반영: 행 ID를 레이어 행을 읽을 때 함께 받아 칸을 그 행에서 읽기(위치 조회를 없앰)와 되풀이된 행 ID의 다시 묻기(5.2절), 판독기의 TEXT 바이트 상한과 `textLimit`(5.2·5.3절), 묶음의 행을 놓는 시험(6절). 레이어 행 판 검토 반영: 텍스트 칸을 다시 읽을 때 레이어 행의 `CanvasId` 셀과 견주기와 가려낼 수 없는 행 알리기, 벡터 연결 열을 레이어 행과 함께 읽기(5.2·3.9절), 판독기가 TEXT를 바이트로만 자르기·빈 BLOB·가져오기의 셀 길이 확인(5.2절), 결과에 자른 글자열의 사본만 남기기(5.3절), 미리보기 값의 크기 상한(3.7절). 2026-11-30 다섯째 판 검토 반영: 이름·UUID의 TEXT를 BLOB과 같은 바이트 수까지만 받기(5.3·8절), 정수·실수 열과 `Offscreen.Attribute`의 TEXT를 옮기지 않기, 판독기 계약의 셀 형식·빈 값·표지 값과 `length` 모드의 바이트 길이, 셀 길이 진단 문구(5.2절), `_PW_ID`가 없는 표의 되풀이된 `MainId`(5.2절), 3.1·3.7·3.9·6·6.3절의 서술). 같은 날 8차 개정: 색조 보정 레이어의 머리와 설정 바이트(`adjustment`), 레이어 효과 표지(`effectsAttached`, 3.10절), 기본값으로 읽은 `Layer` 값의 진단(3.3절), 사전 점검 변환기에 보정 종류와 효과 넘기기(3.10절). 2026-11-30 9차 개정: CELSYS 공식 샘플 26개(R0)로 첫 실파일 검증(7.1절), CSP 정적 분석(R1, 2절), 1비트 마스크·단색 해독(3.6절), 레이어 효과 설정 해석(3.11절), 실파일에서 드러난 한계 기록(8절). 2026-12-01 10차 개정: 표현색(`expressionColor`)과 덮임 정도만 저장된 렌더 읽기, 키프레임 레이어(`keyframe`) 판정(3.3·3.6·7.1절). 같은 날 11차 개정: 레이어를 하나씩 넘기는 `pixelSink`와 잘라 담기, 스트리밍 작업량 한도, 픽셀 해독 모듈 분리(`chunked-sqlite-pixels.ts`, 5.4·7.1절). 같은 날 12차 개정: 블록 체크섬 검사와 `InitColor` 해석 정정(3.5·3.6절), 채움 설정(`chunked-sqlite-gradient.ts`, 3.12절), 톤 효과 설정(3.11절). 같은 날 13차 개정: 색조 보정 설정의 종류별 값(`chunked-sqlite-adjustment-parameters.ts`, 3.10절). 같은 날 14차 개정: 레벨·커브 기록과 채널의 대응(3.10절). 같은 날 15차 개정: 2값 트레이스 설정(3.10절), `LayerFolder` 비트 4 확정과 `folderCollapsed`(4절), `LayerLock` 비트 5·6 추정(3.3절). 같은 날 16차 개정: 캔버스 픽셀 환산의 반올림·계산 순서·단위 4·6·7·8(3.2절), 렌더 오프셋 규칙 확정(3.4·4절), 텍스처·수채 경계·톤 부속 설정(3.11절), 텍스트 서식·레이어 오프스크린 크기의 R0 실측(3.8·4절). 같은 날 17차 개정: `Layer` 열의 NULL 규칙 확정과 경고 문구(3.3·3.11·8절), 텍스트 서식 레코드 찾기·용지 그리기의 R1 확인과 외부 ID·오프스크린 속성의 R0 확인(3.8·4·7.1·8절), 개정 이력의 문장 구분 정리). 같은 날 18차 개정: 벡터 곡선 종류(`curve`)와 104·120바이트 점의 구간 조종점(`points.controls`)(3.9·4·5.3·6.8·7.1·8절). 같은 날 19차 개정: CSP의 내보내기 이름 표로 레이어 비트(잠금 비트 5·6 정정과 `positionLocked`·`imageLocked`, 자 표시, 클리핑 비트 0)와 효과 칸 이름(텍스처의 강도·평균 농도 정정, 테두리 종류, 선 추출·톤·끝 칸)을 확정하고, `MonochromeFillInfo`·`BlockStatus`의 뜻을 밝히고, NULL 해상도를 CSP처럼 72 dpi로 읽음(2·3.2·3.3·3.6·3.11·4·6.9·7.1·8절). 같은 날 20차 개정: 표현색 고르기, `LayerType` 비트 0·1·8·12, 불투명도 환산과 없는 열의 기본값을 R1의 이름 표로 확인하고(경고 문구), 그룹 캐시 예외의 약한 반증을 적음(2·3.3·3.6·3.11·4·8절). 같은 날 21차 개정: `Canvas` 행이 여럿일 때 CSP처럼 `Project.ProjectCanvas`가 가리키는 행을 읽고(`clip-canvas-project-invalid`), 라이트 테이블 참조 판정을 R1로 보고 적음(3.2·6.10·7.1·8절). 같은 날 22차 개정: 텍스트 레이어의 픽셀을 CSP가 묶음마다 그려 둔 글자 이미지(서식 레코드 50)로 합성하고 그 자리를 R1·R0로 확정함(`imageOrigin`, `layout`, 1·3.3·3.8·4·5.3·6.11·7.1·8절). 같은 날 23차 개정: 회전·기울기·뒤집기가 있는 묶음도 CSP의 변환 식으로 놓고(R1, R0 미리보기 대조) 정렬 오프셋이 있는 묶음만 남김(`clip-text-image-aligned`, 3.8·6.12·7.1·8절). 같은 날 24차 개정: 정렬 오프셋(레코드 53·55·64와 세로쓰기 33)도 CSP의 식으로 놓고(R1) 서식 적용 순서와 `TextLayerAddAttributesV01`을 R1·R0로 적음(`clip-text-image-aligned` 없앰, `layout.alignmentMode`·`vertical`, 3.8·6.13·7.1·8절). 같은 날 25차 개정(문서만): 레이어의 그리기 함수 종류(`DrawToRenderOffscreenType`)와 CSP 함수의 대응, 텍스트 열(`TextLayerType`·`TextLayerVersion`)의 뜻, 글자 뒤 배경의 그리기, 작품 정보 레이어를 캔버스 합성에 넣지 않는다는 R0 근거를 적음(3.3·3.8·7.1·8절). 같은 날 26차 개정(문서만): 합성 모드 표(29개 값)를 R1·R0로 확인함(3.3절). 2026-12-03 27차 개정: 벡터 점의 나머지 칸(+40~+87)·점 플래그·객체 불투명도의 뜻을 R1·R0로 정하고, 나머지 칸을 요청할 때만 싣기(`vectorPointDetails`, 3.9·5.3·6.14·8절). 같은 날 28차 개정: 브러시 설정(`BrushStyle`)의 효과 칸, 효과 그래프(`BrushEffectorGraphData`), 관리자 사슬의 배치와 CSP의 크기·흐름·두께 효과 식을 R1·R0로 정하고, 벡터 객체가 가리키는 설정을 요청할 때만 싣기(`vectorBrushStyles`·`brushStyles`, 1·3.9·3.13·5.1·5.3·6.15·7.1·8절). 2026-12-10 29차 개정(문서는 2026-12-17): 브러시 표의 행을 CSP처럼 열쇠(`MainId`, `CanvasId`)와 `Canvas.BrushStyleManager`로 찾고, 없는 열과 NULL 칸에 CSP의 생성자 기본값을 싣고, R1에만 있는 열 일곱과 둘째 설정(`DualStyleIndex`·`dualStyle`)을 더하고, 효과 BLOB이 끊길 때와 그래프 칸이 NULL일 때의 CSP 동작을 R1로 확인하고, 저장된 획을 다시 그릴 때 CSP가 찍기마다 부르는 계산을 옮기고(`clipBrushStamp`), 머리 96의 +80이 채움 설정 번호임을 바로잡음(1·3.9·3.13·4·5.1·5.3·6.16·7.1·8절). 2026-12-17 문서 정정: 앱이 2026-12-01부터 이 코덱을 부르는 것을 반영함(1·2·8절). 2026-12-22 30차 개정: 벡터 목록을 CSP처럼 레이어 행의 열(`VectorNormalType`, 연결 열 셋, 옛 BLOB 목록 열 셋)로 찾고, 외부 블록 말고 칸에 바로 든 목록 데이터도 읽고, 객체 머리를 크기 넷과 목록이 정하는 종류별 칸(획·채움·말풍선)으로 다시 맞춰 CSP 5.1.5가 쓰는 공통 머리 76도 읽고, 닫힌 모양의 비트와 곡선 비트의 순서를 바로잡고, 점의 구간 사각형을 더함(1·3.1·3.3·3.8·3.9·3.13·4·5.1~5.3·6·6.17·7.1·8절). 같은 날 31차 개정: 그리는 규칙을 옮기고 앱의 변환기를 다시 맞춤(1·3.1·3.3·3.8·3.9·3.11~3.20·5.1~5.3·5.5·6·6.18·7.2·8절). 2026-12-23 32차 개정: 레이어 효과의 톤을 옮김(1·3.11·3.21·5.5·6.19·7.1·8절). 같은 날 33차 개정: 레이어 효과의 수채 경계를 옮기고, 테두리의 조건 셋에서 선 추출로 잘못 읽은 것을 톤으로 바로잡음(1·3.11·3.22·5.5·6.20·8절). 같은 날 34차 개정: 레이어 효과의 오버레이 텍스처를 옮김(1·3.11·3.23·5.5·6.21·8절). 같은 날 35차 개정: 레이어 효과의 선 추출을 읽고 옮기며, 톤을 켠 레이어에도 오버레이 텍스처가 걸리는 것을 바로잡음(1·3.11·3.23·3.24·5.5·6.22·8절). 같은 날 36차 개정: 벡터 획을 CSP의 찍기로 그림(3.25·5.5·6.23·8절). 같은 날 37차 개정: 작품 파일을 읽어 여러 쪽을 가져오고, 한도를 넘는 그림을 줄여 담음(1·3.26·5.6·6.24·7.1·8절). 같은 날 38차 개정: 특수 자를 읽어 페이지의 자로 옮기고, 페이지 밖의 소실점에서도 안내선이 페이지를 지나게 함(1·3.27·5.1·5.5·6.25·7.1·8절). 2026-12-24 39차 개정: 재단 설정을 읽어 페이지의 안내선으로 옮기고, 타원인 동심원자와 눈높이의 방향을 빠뜨리지 않고 옮기고, 무한히 먼 소실점이 있을 때의 눈높이 각도를 바로잡고, 읽지 않던 열 넷의 뜻을 정하고, 큰 그림을 화면에 보이는 만큼만 풀어 그림(1·3.3·3.27·3.28·5.1·5.5·6.26·7.1·8절))
- **분석 도구**: 1~8차 개정은 공개 명세(S1·S2·S3)의 문서만 읽었다. 구현을 마친 뒤 독립 검토 에이전트 하나가 명세의 진술을 확인하려고 S1 저장소의 소스 일부를 읽은 일이 있다(2절 "하지 않은 일"의 정정). 7차 개정은 명세 문서를 원문 마크다운으로 받아(라이선스: S1 MIT, S2 MIT, S3 BSD-2-Clause) 장마다 코드·문서와 대조했고, 이때 분석 에이전트 하나가 이 저장소의 `clip-vector-layer.ts`에 명세 배치의 바이트를 넣어 보는 일회용 스크립트를 돌렸다(8절). 9차 개정(2026-11-30)부터는 사용자의 요청으로 상호운용 목적의 정적 분석(R1)을 더해, CLIP STUDIO PAINT가 `.clip`을 읽고 그리는 동작에서 형식 사실(배치·기본값·계산 규칙)만 확인했다. CSP는 실행하지 않았고 보호 장치를 우회하지 않았으며, 라이선스·인증·통신 코드는 보지 않았다. 분석 결과물(디컴파일·역어셈블한 코드, 실행 파일 안의 주소·객체 칸 위치·내부 함수와 클래스 이름)은 저장소와 이 문서에 두지 않는다(2026-12-01 정리. 이 문서와 코드 주석의 "R1"은 이렇게 확인한 사실이라는 표시일 뿐이다). 클린룸이라고 주장하지 않는다(2절).
- **구현 모듈**: [`chunked-sqlite-container.ts`](../../packages/studio-format-gateway/src/chunked-sqlite-container.ts)(컨테이너, 별도 문서), [`zlib-inflate.ts`](../../packages/studio-format-gateway/src/zlib-inflate.ts)(제한이 있는 zlib 해제), [`chunked-sqlite-blocks.ts`](../../packages/studio-format-gateway/src/chunked-sqlite-blocks.ts)(오프스크린 속성·블록 레코드·픽셀 환원), [`chunked-sqlite-layer-model.ts`](../../packages/studio-format-gateway/src/chunked-sqlite-layer-model.ts)(`Layer` 행 해석·종류 판정·트리 평탄화), [`chunked-sqlite-document-reader.ts`](../../packages/studio-format-gateway/src/chunked-sqlite-document-reader.ts)(주입한 SQLite 판독기로 읽는 표), [`chunked-sqlite-layer-cells.ts`](../../packages/studio-format-gateway/src/chunked-sqlite-layer-cells.ts)(레이어 칸 묶음 조회: 텍스트 칸·벡터 관리자 열과 옛 벡터 목록 열·색조 보정 설정, 5.2절), [`chunked-sqlite-adjustment.ts`](../../packages/studio-format-gateway/src/chunked-sqlite-adjustment.ts), [`chunked-sqlite-effects.ts`](../../packages/studio-format-gateway/src/chunked-sqlite-effects.ts)(레이어 효과 설정, 9차 개정), [`chunked-sqlite-effect-types.ts`](../../packages/studio-format-gateway/src/chunked-sqlite-effect-types.ts)(레이어 효과 타입, 31차 개정에서 옮김), [`chunked-sqlite-edge-paint.ts`](../../packages/studio-format-gateway/src/chunked-sqlite-edge-paint.ts)(테두리를 두르는 식, 31차 개정, 3.11절), [`chunked-sqlite-tone-screen.ts`](../../packages/studio-format-gateway/src/chunked-sqlite-tone-screen.ts)·[`chunked-sqlite-tone-noise.ts`](../../packages/studio-format-gateway/src/chunked-sqlite-tone-noise.ts)·[`chunked-sqlite-tone-paint.ts`](../../packages/studio-format-gateway/src/chunked-sqlite-tone-paint.ts)(톤의 망점과 그림에 거는 식, 32차 개정, 3.21절), [`chunked-sqlite-water-edge-paint.ts`](../../packages/studio-format-gateway/src/chunked-sqlite-water-edge-paint.ts)·[`chunked-sqlite-water-edge-standard.ts`](../../packages/studio-format-gateway/src/chunked-sqlite-water-edge-standard.ts)·[`chunked-sqlite-water-edge-vivid.ts`](../../packages/studio-format-gateway/src/chunked-sqlite-water-edge-vivid.ts)(수채 경계의 설정과 두 스타일의 식, 33차 개정, 3.22절), [`chunked-sqlite-overlay-texture.ts`](../../packages/studio-format-gateway/src/chunked-sqlite-overlay-texture.ts)(오버레이 텍스처의 식, 34차 개정, 3.23절), [`chunked-sqlite-line-paint.ts`](../../packages/studio-format-gateway/src/chunked-sqlite-line-paint.ts)·[`chunked-sqlite-line-canny.ts`](../../packages/studio-format-gateway/src/chunked-sqlite-line-canny.ts)(선 추출의 설정과 두 가지 방법의 식, 35차 개정, 3.24절), [`chunked-sqlite-posterize.ts`](../../packages/studio-format-gateway/src/chunked-sqlite-posterize.ts)(톤과 선 추출이 같이 쓰는 농도 표, 35차 개정), [`chunked-sqlite-pixels.ts`](../../packages/studio-format-gateway/src/chunked-sqlite-pixels.ts)(픽셀·마스크 해독과 레이어 넘기기, 11차 개정), [`chunked-sqlite-gradient.ts`](../../packages/studio-format-gateway/src/chunked-sqlite-gradient.ts)(그라데이션·단색 채움 설정, 12차 개정), [`chunked-sqlite-adjustment-parameters.ts`](../../packages/studio-format-gateway/src/chunked-sqlite-adjustment-parameters.ts)(색조 보정 설정의 종류별 값, 13차 개정)(색조 보정 설정의 머리, 3.10절), [`chunked-sqlite-text.ts`](../../packages/studio-format-gateway/src/chunked-sqlite-text.ts)(텍스트·작품 정보 레이어의 글자 묶음, 3.8절), [`chunked-sqlite-text-types.ts`](../../packages/studio-format-gateway/src/chunked-sqlite-text-types.ts)(글자 묶음 타입, 22차 개정), [`chunked-sqlite-text-glyphs.ts`](../../packages/studio-format-gateway/src/chunked-sqlite-text-glyphs.ts)(글자 이미지의 자리와 합성, 22차 개정, 3.8절), [`chunked-sqlite-vector.ts`](../../packages/studio-format-gateway/src/chunked-sqlite-vector.ts)(벡터 목록 찾기와 객체·점 해석, 3.9절), [`chunked-sqlite-vector-types.ts`](../../packages/studio-format-gateway/src/chunked-sqlite-vector-types.ts)(벡터 목록 타입, 28차 개정에서 옮김), [`chunked-sqlite-brush.ts`](../../packages/studio-format-gateway/src/chunked-sqlite-brush.ts)(브러시 설정의 효과 칸·그래프와 효과 식, 28차 개정, 3.13절), [`chunked-sqlite-brush-reader.ts`](../../packages/studio-format-gateway/src/chunked-sqlite-brush-reader.ts)(브러시 표의 행 찾기와 설정 읽기, 29차 개정), [`chunked-sqlite-brush-defaults.ts`](../../packages/studio-format-gateway/src/chunked-sqlite-brush-defaults.ts)(수 열의 목록과 기본값, 29차 개정), [`chunked-sqlite-brush-stamp.ts`](../../packages/studio-format-gateway/src/chunked-sqlite-brush-stamp.ts)(한 번 찍는 값의 식, 29차 개정), [`chunked-sqlite-brush-types.ts`](../../packages/studio-format-gateway/src/chunked-sqlite-brush-types.ts)(브러시 설정 타입, 28차 개정), [`chunked-sqlite-text-format.ts`](../../packages/studio-format-gateway/src/chunked-sqlite-text-format.ts)(글자의 서식 레코드, 31차 개정, 3.8절), [`chunked-sqlite-vector-path.ts`](../../packages/studio-format-gateway/src/chunked-sqlite-vector-path.ts)(벡터의 곡선과 다각형, 31차 개정, 3.9절), [`chunked-sqlite-vector-paint.ts`](../../packages/studio-format-gateway/src/chunked-sqlite-vector-paint.ts)(채움과 말풍선을 그리는 규칙, 31차 개정, 3.9절), [`chunked-sqlite-vector-pen.ts`](../../packages/studio-format-gateway/src/chunked-sqlite-vector-pen.ts)(구간 안의 점 값, 31차 개정, 3.9절), [`chunked-sqlite-vector-stroke.ts`](../../packages/studio-format-gateway/src/chunked-sqlite-vector-stroke.ts)(획의 폭과 진하기, 31차 개정, 3.9절), [`chunked-sqlite-style-chain.ts`](../../packages/studio-format-gateway/src/chunked-sqlite-style-chain.ts)(브러시·채움·끝 모양 표가 함께 쓰는 사슬, 31차 개정), [`chunked-sqlite-fill-style.ts`](../../packages/studio-format-gateway/src/chunked-sqlite-fill-style.ts)(채움 설정 표, 31차 개정, 3.9절), [`chunked-sqlite-gradient-paint.ts`](../../packages/studio-format-gateway/src/chunked-sqlite-gradient-paint.ts)(채움을 칠하는 식, 31차 개정, 3.12절), [`chunked-sqlite-adjustment-paint.ts`](../../packages/studio-format-gateway/src/chunked-sqlite-adjustment-paint.ts)(색조 보정의 식, 31차 개정, 3.10절), [`chunked-sqlite-timeline.ts`](../../packages/studio-format-gateway/src/chunked-sqlite-timeline.ts)(타임라인, 31차 개정, 3.14절), [`chunked-sqlite-motion.ts`](../../packages/studio-format-gateway/src/chunked-sqlite-motion.ts)(동작 문서와 값의 계산, 31차 개정, 3.14절), [`chunked-sqlite-keyframe.ts`](../../packages/studio-format-gateway/src/chunked-sqlite-keyframe.ts)(키프레임의 변환, 31차 개정, 3.14절), [`chunked-sqlite-layer-clipping.ts`](../../packages/studio-format-gateway/src/chunked-sqlite-layer-clipping.ts)(클리핑의 기준과 통과 폴더, 31차 개정, 3.15절), [`chunked-sqlite-layer-color.ts`](../../packages/studio-format-gateway/src/chunked-sqlite-layer-color.ts)(레이어 컬러와 표현색, 31차 개정, 3.16절), [`chunked-sqlite-material.ts`](../../packages/studio-format-gateway/src/chunked-sqlite-material.ts)(이미지 소재의 놓기 정보, 31차 개정, 3.18절), [`chunked-sqlite-material-paint.ts`](../../packages/studio-format-gateway/src/chunked-sqlite-material-paint.ts)(이미지 소재 그리기, 31차 개정, 3.18절), [`chunked-sqlite-picture.ts`](../../packages/studio-format-gateway/src/chunked-sqlite-picture.ts)(RGBA 그림과 줄이기, 31차 개정), [`chunked-sqlite-brush-tip-reader.ts`](../../packages/studio-format-gateway/src/chunked-sqlite-brush-tip-reader.ts)(끝 모양 표와 질감 그림, 31차 개정, 3.19절), [`chunked-sqlite-brush-tips.ts`](../../packages/studio-format-gateway/src/chunked-sqlite-brush-tips.ts)(끝 모양을 고르는 차례, 31차 개정, 3.19절), [`chunked-sqlite-ribbon.ts`](../../packages/studio-format-gateway/src/chunked-sqlite-ribbon.ts)(리본의 토막, 31차 개정, 3.19절), [`chunked-sqlite-ribbon-paint.ts`](../../packages/studio-format-gateway/src/chunked-sqlite-ribbon-paint.ts)(리본 칠하기, 31차 개정, 3.19절), [`chunked-sqlite-brush-texture.ts`](../../packages/studio-format-gateway/src/chunked-sqlite-brush-texture.ts)(종이 질감, 31차 개정, 3.20절), [`chunked-sqlite-stamp-path.ts`](../../packages/studio-format-gateway/src/chunked-sqlite-stamp-path.ts)·[`chunked-sqlite-stamp-round.ts`](../../packages/studio-format-gateway/src/chunked-sqlite-stamp-round.ts)·[`chunked-sqlite-stamp-image.ts`](../../packages/studio-format-gateway/src/chunked-sqlite-stamp-image.ts)·[`chunked-sqlite-paper-grain.ts`](../../packages/studio-format-gateway/src/chunked-sqlite-paper-grain.ts)·[`chunked-sqlite-stroke-outline.ts`](../../packages/studio-format-gateway/src/chunked-sqlite-stroke-outline.ts)·[`chunked-sqlite-stroke-sheet.ts`](../../packages/studio-format-gateway/src/chunked-sqlite-stroke-sheet.ts)(획 찍기, 36차 개정, 3.25절), [`chunked-sqlite-degree-sine.ts`](../../packages/studio-format-gateway/src/chunked-sqlite-degree-sine.ts)·[`chunked-sqlite-quad-rows.ts`](../../packages/studio-format-gateway/src/chunked-sqlite-quad-rows.ts)(1도 간격의 사인 표와 사각형을 줄마다 자르는 법. 찍기와 리본이 같이 쓴다, 36차 개정), [`chunked-sqlite-work-pages.ts`](../../packages/studio-format-gateway/src/chunked-sqlite-work-pages.ts)(작품 파일의 쪽 차례와 번호, 37차 개정, 3.26절), [`chunked-sqlite-rulers.ts`](../../packages/studio-format-gateway/src/chunked-sqlite-rulers.ts)(특수 자, 38차 개정, 3.27절), [`chunked-sqlite-print-frame.ts`](../../packages/studio-format-gateway/src/chunked-sqlite-print-frame.ts)(재단 설정, 39차 개정, 3.28절), [`chunked-sqlite-document.ts`](../../packages/studio-format-gateway/src/chunked-sqlite-document.ts)(가져오기 진입점), [`chunked-sqlite-document-types.ts`](../../packages/studio-format-gateway/src/chunked-sqlite-document-types.ts)(타입·오류·한도·판독기 인터페이스), [`chunked-sqlite-issues.ts`](../../packages/studio-format-gateway/src/chunked-sqlite-issues.ts)(진단 목록), [`chunked-sqlite-pacing.ts`](../../packages/studio-format-gateway/src/chunked-sqlite-pacing.ts)(이벤트 루프 양보·중단 확인)
- **테스트**(파일별 개수는 2026-12-24 로컬 실행 기준): [`zlib-inflate.test.ts`](../../packages/studio-format-gateway/src/__tests__/zlib-inflate.test.ts) 51, [`zlib-inflate-streams.test.ts`](../../packages/studio-format-gateway/src/__tests__/zlib-inflate-streams.test.ts) 68, [`chunked-sqlite-blocks.test.ts`](../../packages/studio-format-gateway/src/__tests__/chunked-sqlite-blocks.test.ts) 155, [`chunked-sqlite-container.test.ts`](../../packages/studio-format-gateway/src/__tests__/chunked-sqlite-container.test.ts) 61, [`chunked-sqlite-layer-model.test.ts`](../../packages/studio-format-gateway/src/__tests__/chunked-sqlite-layer-model.test.ts) 67, [`chunked-sqlite-document-reader.test.ts`](../../packages/studio-format-gateway/src/__tests__/chunked-sqlite-document-reader.test.ts) 122, [`chunked-sqlite-document.test.ts`](../../packages/studio-format-gateway/src/__tests__/chunked-sqlite-document.test.ts) 154, [`chunked-sqlite-document-structure.test.ts`](../../packages/studio-format-gateway/src/__tests__/chunked-sqlite-document-structure.test.ts) 49, [`chunked-sqlite-document-budget.test.ts`](../../packages/studio-format-gateway/src/__tests__/chunked-sqlite-document-budget.test.ts) 24, [`chunked-sqlite-document-input.test.ts`](../../packages/studio-format-gateway/src/__tests__/chunked-sqlite-document-input.test.ts) 18, [`chunked-sqlite-document-abort.test.ts`](../../packages/studio-format-gateway/src/__tests__/chunked-sqlite-document-abort.test.ts) 8, [`chunked-sqlite-document-unexpected.test.ts`](../../packages/studio-format-gateway/src/__tests__/chunked-sqlite-document-unexpected.test.ts) 3, [`chunked-sqlite-issues.test.ts`](../../packages/studio-format-gateway/src/__tests__/chunked-sqlite-issues.test.ts) 24, [`chunked-sqlite-pacing.test.ts`](../../packages/studio-format-gateway/src/__tests__/chunked-sqlite-pacing.test.ts) 11, [`chunked-sqlite-text.test.ts`](../../packages/studio-format-gateway/src/__tests__/chunked-sqlite-text.test.ts) 31, [`chunked-sqlite-text-glyphs.test.ts`](../../packages/studio-format-gateway/src/__tests__/chunked-sqlite-text-glyphs.test.ts) 33, [`chunked-sqlite-document-glyphs.test.ts`](../../packages/studio-format-gateway/src/__tests__/chunked-sqlite-document-glyphs.test.ts) 16, [`chunked-sqlite-vector.test.ts`](../../packages/studio-format-gateway/src/__tests__/chunked-sqlite-vector.test.ts) 29, [`chunked-sqlite-vector-lists.test.ts`](../../packages/studio-format-gateway/src/__tests__/chunked-sqlite-vector-lists.test.ts) 20, [`chunked-sqlite-text-format.test.ts`](../../packages/studio-format-gateway/src/__tests__/chunked-sqlite-text-format.test.ts) 51, [`chunked-sqlite-vector-path.test.ts`](../../packages/studio-format-gateway/src/__tests__/chunked-sqlite-vector-path.test.ts) 39, [`chunked-sqlite-vector-paint.test.ts`](../../packages/studio-format-gateway/src/__tests__/chunked-sqlite-vector-paint.test.ts) 22, [`chunked-sqlite-vector-stroke.test.ts`](../../packages/studio-format-gateway/src/__tests__/chunked-sqlite-vector-stroke.test.ts) 69, [`chunked-sqlite-vector-pen.test.ts`](../../packages/studio-format-gateway/src/__tests__/chunked-sqlite-vector-pen.test.ts) 9, [`chunked-sqlite-fill-style.test.ts`](../../packages/studio-format-gateway/src/__tests__/chunked-sqlite-fill-style.test.ts) 22, [`chunked-sqlite-gradient-paint.test.ts`](../../packages/studio-format-gateway/src/__tests__/chunked-sqlite-gradient-paint.test.ts) 28, [`chunked-sqlite-motion.test.ts`](../../packages/studio-format-gateway/src/__tests__/chunked-sqlite-motion.test.ts) 25, [`chunked-sqlite-timeline.test.ts`](../../packages/studio-format-gateway/src/__tests__/chunked-sqlite-timeline.test.ts) 28, [`chunked-sqlite-keyframe.test.ts`](../../packages/studio-format-gateway/src/__tests__/chunked-sqlite-keyframe.test.ts) 22, [`chunked-sqlite-layer-clipping.test.ts`](../../packages/studio-format-gateway/src/__tests__/chunked-sqlite-layer-clipping.test.ts) 10, [`chunked-sqlite-layer-color.test.ts`](../../packages/studio-format-gateway/src/__tests__/chunked-sqlite-layer-color.test.ts) 19, [`chunked-sqlite-material.test.ts`](../../packages/studio-format-gateway/src/__tests__/chunked-sqlite-material.test.ts) 37, [`chunked-sqlite-material-paint.test.ts`](../../packages/studio-format-gateway/src/__tests__/chunked-sqlite-material-paint.test.ts) 44, [`chunked-sqlite-brush-tip-reader.test.ts`](../../packages/studio-format-gateway/src/__tests__/chunked-sqlite-brush-tip-reader.test.ts) 23, [`chunked-sqlite-brush-tips.test.ts`](../../packages/studio-format-gateway/src/__tests__/chunked-sqlite-brush-tips.test.ts) 30, [`chunked-sqlite-ribbon.test.ts`](../../packages/studio-format-gateway/src/__tests__/chunked-sqlite-ribbon.test.ts) 38, [`chunked-sqlite-ribbon-paint.test.ts`](../../packages/studio-format-gateway/src/__tests__/chunked-sqlite-ribbon-paint.test.ts) 35, [`chunked-sqlite-brush-texture.test.ts`](../../packages/studio-format-gateway/src/__tests__/chunked-sqlite-brush-texture.test.ts) 41, [`chunked-sqlite-document-text.test.ts`](../../packages/studio-format-gateway/src/__tests__/chunked-sqlite-document-text.test.ts) 33, [`chunked-sqlite-document-vector.test.ts`](../../packages/studio-format-gateway/src/__tests__/chunked-sqlite-document-vector.test.ts) 23, [`chunked-sqlite-adjustment.test.ts`](../../packages/studio-format-gateway/src/__tests__/chunked-sqlite-adjustment.test.ts) 37, [`chunked-sqlite-adjustment-paint.test.ts`](../../packages/studio-format-gateway/src/__tests__/chunked-sqlite-adjustment-paint.test.ts) 33, [`chunked-sqlite-effects.test.ts`](../../packages/studio-format-gateway/src/__tests__/chunked-sqlite-effects.test.ts) 33, [`chunked-sqlite-edge-paint.test.ts`](../../packages/studio-format-gateway/src/__tests__/chunked-sqlite-edge-paint.test.ts) 85, [`chunked-sqlite-tone-screen.test.ts`](../../packages/studio-format-gateway/src/__tests__/chunked-sqlite-tone-screen.test.ts) 30, [`chunked-sqlite-tone-noise.test.ts`](../../packages/studio-format-gateway/src/__tests__/chunked-sqlite-tone-noise.test.ts) 7, [`chunked-sqlite-tone-paint.test.ts`](../../packages/studio-format-gateway/src/__tests__/chunked-sqlite-tone-paint.test.ts) 20, [`chunked-sqlite-water-edge-paint.test.ts`](../../packages/studio-format-gateway/src/__tests__/chunked-sqlite-water-edge-paint.test.ts) 17, [`chunked-sqlite-overlay-texture.test.ts`](../../packages/studio-format-gateway/src/__tests__/chunked-sqlite-overlay-texture.test.ts) 7, [`chunked-sqlite-line-paint.test.ts`](../../packages/studio-format-gateway/src/__tests__/chunked-sqlite-line-paint.test.ts) 28, [`chunked-sqlite-line-definition.test.ts`](../../packages/studio-format-gateway/src/__tests__/chunked-sqlite-line-definition.test.ts) 2(3.24절의 식을 화소마다 그대로 셈한 값과 무작위 그림에서 견준다), [`chunked-sqlite-document-expression.test.ts`](../../packages/studio-format-gateway/src/__tests__/chunked-sqlite-document-expression.test.ts) 4, [`chunked-sqlite-document-streaming.test.ts`](../../packages/studio-format-gateway/src/__tests__/chunked-sqlite-document-streaming.test.ts) 10, [`chunked-sqlite-gradient.test.ts`](../../packages/studio-format-gateway/src/__tests__/chunked-sqlite-gradient.test.ts) 31, [`chunked-sqlite-brush.test.ts`](../../packages/studio-format-gateway/src/__tests__/chunked-sqlite-brush.test.ts) 31, [`chunked-sqlite-brush-reader.test.ts`](../../packages/studio-format-gateway/src/__tests__/chunked-sqlite-brush-reader.test.ts) 56, [`chunked-sqlite-brush-stamp.test.ts`](../../packages/studio-format-gateway/src/__tests__/chunked-sqlite-brush-stamp.test.ts) 87, [`chunked-sqlite-stamp-path.test.ts`](../../packages/studio-format-gateway/src/__tests__/chunked-sqlite-stamp-path.test.ts) 31, [`chunked-sqlite-stamp-definition.test.ts`](../../packages/studio-format-gateway/src/__tests__/chunked-sqlite-stamp-definition.test.ts) 4(획을 걷는 차례를 무작위 획에서 따로 셈한 값과 견준다), [`chunked-sqlite-stamp-round.test.ts`](../../packages/studio-format-gateway/src/__tests__/chunked-sqlite-stamp-round.test.ts) 29, [`chunked-sqlite-stamp-image.test.ts`](../../packages/studio-format-gateway/src/__tests__/chunked-sqlite-stamp-image.test.ts) 12, [`chunked-sqlite-paper-grain.test.ts`](../../packages/studio-format-gateway/src/__tests__/chunked-sqlite-paper-grain.test.ts) 39, [`chunked-sqlite-stroke-outline.test.ts`](../../packages/studio-format-gateway/src/__tests__/chunked-sqlite-stroke-outline.test.ts) 22, [`chunked-sqlite-stroke-sheet.test.ts`](../../packages/studio-format-gateway/src/__tests__/chunked-sqlite-stroke-sheet.test.ts) 31, [`chunked-sqlite-stroke-definition.test.ts`](../../packages/studio-format-gateway/src/__tests__/chunked-sqlite-stroke-definition.test.ts) 6(쌓고 얹는 정수 식을 무작위 레이어에서 따로 셈한 값과 견준다), [`chunked-sqlite-quad-rows.test.ts`](../../packages/studio-format-gateway/src/__tests__/chunked-sqlite-quad-rows.test.ts) 8, [`chunked-sqlite-work-pages.test.ts`](../../packages/studio-format-gateway/src/__tests__/chunked-sqlite-work-pages.test.ts) 14, [`chunked-sqlite-rulers.test.ts`](../../packages/studio-format-gateway/src/__tests__/chunked-sqlite-rulers.test.ts) 17, [`chunked-sqlite-print-frame.test.ts`](../../packages/studio-format-gateway/src/__tests__/chunked-sqlite-print-frame.test.ts) 32, [`node-sqlite-clip-reader.test.ts`](../../tests/format-gateway/node-sqlite-clip-reader.test.ts) 23(이와 별도로 `DatabaseSync#deserialize`가 없는 Node 22에서만 도는 시험 1), 검사 도구 [`inspect-chunked-document.test.ts`](../../scripts/inspect-chunked-document.test.ts) 27 · [`inspect-chunked-container.test.ts`](../../scripts/inspect-chunked-container.test.ts) 18 · [`inspect-chunked-layers.test.ts`](../../scripts/inspect-chunked-layers.test.ts) 10(레이어 순서·본문 해시·고른 화소를 찍는 도구) · [`inspect-chunked-common.test.ts`](../../scripts/inspect-chunked-common.test.ts) 8(두 도구가 함께 쓰는 출력 안전 장치). 앱의 변환기(5.5절)는 `apps/web/src/domains/creator/workspace/clip-*.test.ts`가 확인한다(개수는 적지 않았다). `.clip` 사전 점검 변환기의 글꼴 전달과 보정 종류·효과 넘기기는 [`format-compatibility-preflight.test.ts`](../../packages/studio-format-gateway/src/__tests__/format-compatibility-preflight.test.ts)의 시험 둘이 확인한다(이 문서의 개수에 넣지 않았다). 합성 빌더는 [`chunked-sqlite-block-fixtures.ts`](../../tests/corpus/formats/chunked-sqlite-block-fixtures.ts)·[`deflate-writer.ts`](../../tests/corpus/formats/deflate-writer.ts)(DEFLATE를 비트 단위로 직접 쓰는 빌더)·[`chunked-sqlite-document-fixtures.ts`](../../tests/corpus/formats/chunked-sqlite-document-fixtures.ts)·[`chunked-sqlite-document-test-kit.ts`](../../tests/corpus/formats/chunked-sqlite-document-test-kit.ts)·[`chunked-sqlite-text-fixtures.ts`](../../tests/corpus/formats/chunked-sqlite-text-fixtures.ts)(본문·서식 레코드·배열 칸)·[`chunked-sqlite-vector-fixtures.ts`](../../tests/corpus/formats/chunked-sqlite-vector-fixtures.ts)(명세 배치의 벡터 객체·점)·[`chunked-sqlite-brush-fixtures.ts`](../../tests/corpus/formats/chunked-sqlite-brush-fixtures.ts)(브러시 표·효과 BLOB·그래프 점)·[`chunked-sqlite-stroke-fixtures.ts`](../../tests/corpus/formats/chunked-sqlite-stroke-fixtures.ts)(찍는 획과 브러시 설정)·[`chunked-sqlite-motion-fixtures.ts`](../../tests/corpus/formats/chunked-sqlite-motion-fixtures.ts)(타임라인 표와 동작 문서)·[`chunked-sqlite-work-fixtures.ts`](../../tests/corpus/formats/chunked-sqlite-work-fixtures.ts)(작품 파일)·[`chunked-sqlite-ruler-fixtures.ts`](../../tests/corpus/formats/chunked-sqlite-ruler-fixtures.ts)(특수 자)·[`chunked-sqlite-print-frame-fixtures.ts`](../../tests/corpus/formats/chunked-sqlite-print-frame-fixtures.ts)(재단 설정), 테스트·검사용 `node:sqlite` 판독기는 [`node-sqlite-clip-reader.ts`](../../tests/corpus/formats/node-sqlite-clip-reader.ts), 로컬 실샘플 검사는 [`local-samples-corpus.test.ts`](../../tests/format-gateway/local-samples-corpus.test.ts)
- **관련 문서**: [컨테이너 파서](chunked-sqlite-container-parser-2026-10-29.md)(`CSFCHUNK` 틀, 헤더 필드 순서와 `CHNKHead` 교차 확인), [Krita 문서 읽기 코덱](krita-kra-reader-observed-2026-10-29.md)(같은 방식의 선행 사례. 단 Krita 쪽은 실제 프로그램을 블랙박스로 실행해 검증했고 이 문서의 대상은 그렇지 않다)

---

## 1. 목적과 범위

창작자가 보유한 Clip Studio Paint 문서(`.clip`)에서 캔버스 크기, 레이어 트리와 속성, 래스터 레이어의 픽셀, 레이어 마스크 값, 저장된 미리보기 PNG, 텍스트·작품 정보 레이어의 글자 묶음(본문과 서식 일부), 벡터 목록의 객체와 점을 읽을 수 있게 한다.

- 하는 것: `CSFCHUNK` 컨테이너 검증, 임베디드 SQLite 문서 DB에서 `Canvas`·`Layer`·`Mipmap`·`MipmapInfo`·`Offscreen`·`VectorObjectList`·`CanvasPreview` 읽기, 레이어 트리 평탄화(순환·끊긴 연결·깊이 방어), 레이어 종류 판정, 래스터·화상 소재·3D 레이어와 레이어 마스크의 블록 해독(zlib)과 RGBA8(직선 알파) 환원, 텍스트 열 넷의 글자 묶음 해석(3.8절, 7차 개정), 레이어의 벡터 목록(`VectorObjectList.VectorData`가 가리키는 외부 블록, 칸에 바로 든 데이터, `Layer`의 옛 목록 열)의 객체·점 해석(3.9절, 7·30차 개정), 요청하면 벡터 객체가 가리키는 브러시 설정(`BrushStyleManager`·`BrushStyle`·`BrushEffectorGraphData`)의 효과 칸·효과 그래프·수 열 해석과 CSP의 효과 식·한 번 찍는 값의 식(3.13절, 28·29차 개정), 현재 프레임에 보일 레이어와 키프레임의 변환(3.14절), 클리핑의 기준과 표시 여부(3.15절), 요청하면 레이어의 특수 자(3.27절, 38차 개정)와 캔버스의 재단 설정(3.28절, 39차 개정), 읽지 못한 항목의 진단. 31차 개정은 그리는 쪽이 부를 함수도 둔다: 벡터의 곡선·다각형과 획의 폭·진하기(3.9절), 채움(3.12절), 레이어 컬러(3.16절), 이미지 소재(3.18절), 리본(3.19절), 종이 질감(3.20절). 32차 개정은 톤을(3.21절), 33차 개정은 수채 경계를(3.22절), 34차 개정은 오버레이 텍스처를(3.23절), 35차 개정은 선 추출을(3.24절) 더했다.
- 하지 않는 것: 레이어 합성(합치는 순서와 식은 3.15·3.17절에 적고 앱이 합친다, 5.5절), **글자 조판과 그리기**(글꼴로 글자를 놓는 일. CSP가 그려 둔 글자 이미지는 22차 개정부터 놓는다, 3.8절), **브러시 엔진**(찍기를 하나씩 놓아 화소를 칠하는 일. 획은 폭과 진하기가 있는 선으로 어림하고 리본만 화소로 칠한다, 3.9·3.19절), 3D 레이어의 편집 정보 해석, 색조 보정의 적용(설정 값은 `parameters`로 싣는다), 뜻을 모르는 서식 레코드의 해석, **텍스트·벡터·채움 레이어의 저장 픽셀 읽기**(3.3절 정책), 컷 틀 폴더의 마스크(칸 모양은 벡터 목록으로 읽고 앱이 컷으로 만든다), 마스크를 레이어 알파에 적용하는 일, 16비트·CMYK 오프스크린, 현재 프레임 밖의 애니메이션, 썸네일, 레이어 효과를 `pixels`에 적용하기(종류·켜짐과 테두리 설정을 싣는다(9차 개정), 톤 설정도 싣는다(12차 개정). 테두리와 톤은 거는 식을 함수로 둔다(31·32차 개정)), ICC 색 변환, **쓰기**.
- SQLite를 번들하지 않는다. 호출자가 `openSqlite`로 읽기 전용 판독기를 넘긴다(이 저장소의 판독기는 시험과 검사 도구의 `node:sqlite` 판독기와 앱의 sqlite-wasm 판독기 `clip-sqlite-reader.ts`다). 앱은 2026-12-01부터 `.clip` 가져오기에서 이 진입점을 부른다(8절). 운영 배포는 `AGENTS.md` 8절과 `DEPLOY.md`의 정책을 따른다.

---

## 2. 출처와 이용 조건

| 기호 | 자료 | 이용 조건 | 이 변경에서 한 일 |
| --- | --- | --- | --- |
| S1 | `nanikasheila/CLIP_STUDIO_PAINT_Format`의 `docs/spec/`(장 목록 README, `01-container` ~ `10-spread`, `schema-catalog`) | MIT(2026-11-29 다시 확인) | 명세 문서를 읽고 **필드 위치·값의 의미·규칙이라는 사실만** 자체 표현으로 구현했다. 문서의 문장, 표, 코드를 복사하지 않았다. 저자는 실제 파일(`.clip` 719개·`.cmc` 42개)과 CSP로 만든 시험 파일로 대조했다고 적었고 항목마다 확신 수준(확인됨/추측/미해명)을 표시했다. 합성 모드 표는 저자가 CSP와 대조했다고 적었다. 6차 개정까지는 01~04장과 `schema-catalog`를 읽었고 7차 개정에서 05~10장을 더해 모든 장을 원문으로 대조했다. 12차 개정에서 같은 저장소의 검증 기록 `docs/validation/V6-made-files.md`(4·6장)와 `V6b-generated-layers.md`(문서만)를 더 읽어 톤 효과 칸과 그라데이션 칸의 뜻을 가져왔다. |
| S2 | `wamsoft/clipparse`의 `docs/CLIP_FORMAT.md` | MIT(2026-11-29 다시 확인) | 같은 방식으로 사실만 구현했다. 저자는 실제 파일 4개(블록 164,562개)로 측정했다고 적었고 항목마다 `[실측]`/`[추정]`을 표시했다. §6은 다른 도구(clip-tools)의 해석을 다시 확인하지 않고 옮겼다고 스스로 표시한 절이다(4절). |
| S3 | `Inochi2D/clip-d`의 `SPEC.md` | BSD-2-Clause(저장소의 `COPYING`으로 2026-10-30 확인, 2026-11-29 다시 확인. `SPEC.md`·README에는 라이선스 표기가 없다) | 컨테이너 틀(빅엔디언, 청크 머리 8바이트, 파일 머리의 두 필드 순서, 청크 순서)과 `CHNKExta`가 zlib으로 압축된 이미지·레이어 데이터라는 것만 적은 문서. `CHNKHead`는 "아직 모른다"고 적었다. 컨테이너 문서에서 쓴다. |
| R0 | CELSYS 공식 다운로드 페이지(`clipstudio.net/en/dl/`)의 샘플 묶음 19개(`vd.clipstudio.net/clipcontent/sample/*.zip`): `.clip` 26개, `.cmc` 3개 | CELSYS가 CSP 사용자에게 배포하는 학습용 샘플. 저장소에 넣지 않고 컨테이너 안에서만 열었다 | 9차 개정에서 가져오기 전체를 돌려 결과를 집계했고(7.1절), 1비트 배치·`Parameter`의 알파 행 바이트 수·`LayerVisibility` 값 분포·`LayerEffectInfo` 배치를 실측했다. 이름·픽셀·바이트는 문서와 시험에 옮기지 않았다(시험의 BLOB은 관찰한 배치대로 새 값으로 만들었다) |
| R1 | CLIP STUDIO PAINT(CELSYS 공식 배포판, 정품) | 사용자 요청에 따른 상호운용 목적의 정적 분석. 법적 판단은 2절 끝의 단서와 같다 | `.clip`을 읽고 그리는 동작에서 형식 사실(배치·기본값·계산 규칙)만 확인했다. CSP를 실행하지 않았고 보호 장치를 우회하지 않았다. 분석 결과물(디컴파일·역어셈블한 코드, 주소·내부 이름)은 저장소에 두지 않는다 |

**하지 않은 일(투명성)**

- (1~8차 개정) CSP 또는 CELSYS 바이너리를 실행·디컴파일·분석하지 않았다. 역공학 도구를 사용하지 않았다. 9차 개정은 R1의 범위에서 정적 분석을 했다(CSP 실행은 여전히 하지 않았다).
- 구현자는 제3자 저장소의 코드를 읽지도 가져오지도 실행하지도 않았다. 명세 문서만 읽었다. **정정(2차 개정)**: 구현을 마친 뒤 독립 검토를 맡긴 에이전트(별도 컨텍스트)는 명세의 진술이 맞는지 확인하려고 S1 저장소의 Rust 소스 파일 일부를 읽었다. 읽기만 했고 가져오거나 실행하지 않았으며 구현은 그보다 먼저 작성됐다. 검토 보고서의 지적은 사실(필드 위치·값의 의미·대소문자)로만 옮겨 반영했고 코드는 옮기지 않았다. 그래도 "제3자 코드를 전혀 보지 않았다"고는 말할 수 없으므로 이 구현을 클린룸이라고 주장하지 않는다(법적 결론도 아니다). 7차 개정의 분석 에이전트도 제3자 코드를 읽지 않았다. 그중 하나는 이 저장소의 `clip-vector-layer.ts`(다른 팀이 쓴 우리 코드)에 명세 배치의 바이트를 넣어 보는 일회용 스크립트를 돌렸다(결과는 8절).
- (1~8차 개정) 실제 `.clip` 파일을 입수하거나 열어 보지 않았다. 아래 "일치"는 **독립된 문서가 같게 적었다**는 뜻이지 우리가 확인했다는 뜻이 아니다. 9차 개정에서 R0로 맞춰 본 항목은 "R0 실측"으로, R1로 알아낸 항목은 "R1"로 따로 적었다.
- **6차 개정까지는 명세 문서를 웹 조회 도구의 발췌와 요약을 거쳐 읽었다.** 문서 전문을 한 줄씩 대조한 것이 아니다. 그래서 그때 적은 "S2는 적지 않았다" 같은 표현은 "내가 읽은 범위에서 확인하지 못했다"는 뜻이었다(7차 개정에서 원문으로 다시 봤다, 아래). **이 한계가 실제 오류를 만들었다**: 두 번째 독립 검토(2026-10-30)는 출처 귀속 오류를 여섯 건 찾았다(컷 틀 폴더가 S1 전용인데 S2로 적음, 외부 청크 부재 처리와 `CanvasDefaultColorTypeIndex`·`CanvasChannelBytes`가 "한쪽만"이 아니라 일치였음, 텍스트·벡터 정책이 S1의 서술과 반대 방향인데 어긋남 목록에 없었음, 0.5% 허용 오차의 출처 오인, `Attribute` 값 배치의 "일치" 과장). 구현자가 해당 문서를 다시 발췌해 확인했고(2026-10-30) 아래 표와 소스 주석을 바로잡았다. **7차 개정(2026-11-29)에서는 원문 마크다운을 받아(맨 위 "분석 도구") 분석 에이전트들이 3·4절의 행을 장마다 원문과 대조했다.** 이 대조가 앞선 판의 귀속 오류를 더 찾았다: 벡터 저장 픽셀을 "S1과 S2가 어긋남"으로 적은 것(벡터는 두 명세가 같은 방향을 적었다. 텍스트를 같은 갈래로 묶은 것은 7차 개정의 잘못이라 병합 뒤 검토로 되돌렸다, 3.3·4절), 두 명세가 함께 적은 규칙(없는 표·열, 용지의 데이터 없음, `Parameter` 값)을 한쪽 출처로 적은 것, S1만 적은 zlib 수준을 "일치"에 넣은 것, S3이 적지 않은 청크 길이 필드·SQLite 본문을 S3에 돌린 것(컨테이너 문서). 고친 행에는 "7차 개정이 정정"을 붙였다. 고치지 않은 행은 대조에서 어긋남이 나오지 않은 행이다.
- 법적 결론이 아니다(ADR-0008 §4의 reference-only 운용과 같은 접근). 앱은 2026-12-01부터 이 코덱을 부른다(1·8절).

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
| `Offscreen.BlockData`가 가리키는 데이터 청크가 컨테이너에 없으면 그 오프스크린은 **저장된 데이터가 없는 것**이다. 블록 크기(`BlockSize`)는 데이터 유무를 알려 주지 않는다 | 모든 블록이 초기 색을 따른다(`clip-offscreen-external-absent` 경고). 외부 ID가 없는 오프스크린도 같다(조용히). 단 컨테이너를 끝까지 읽지 못했거나, 마지막 청크 뒤에 읽지 않은 바이트가 남았거나(`clip-trailing-bytes`, 5차 개정), 공개 명세에 없는 종류의 청크가 있거나(`clip-chunk-type-unknown`, 6차 개정), 해석하지 못한 외부 블록이 있으면 청크가 사라졌을 수 있어 단정하지 않고 `clip-offscreen-external-missing`으로 실패시킨다. `BlockData`가 글자·BLOB가 아닌 숫자면 데이터 없음으로 읽지 않고 `clip-offscreen-external-invalid`로 실패시킨다(5차 개정). 벡터 목록의 `VectorData`도 블록이 없을 때와 숫자일 때는 같은 규칙이고(진단 코드는 `clip-vector-*`), 40바이트가 아닌 BLOB은 칸에 바로 든 목록 데이터로 읽는다(30차 개정, 3.9절) | 일치: S2(측정한 파일에서 확인)와 S1 `01-container`("열이 외부 ID를 가리켜도 그 청크가 없는 경우가 있고 읽는 쪽은 '데이터 없음'으로 취급한다"). 3차 개정이 "S2만"을 정정. 단 S2는 다른 도구의 보고로 "CSP가 저장할 때 부모 그룹의 캐시에 구워 넣고 비운" 경우도 적었다(S2 표본에서는 재현하지 못함, 4절. 7차 개정이 보충) |
| 외부 ID의 16진 글자 대소문자 | DB의 ID(`Offscreen.BlockData`, 7차 개정부터 `VectorObjectList.VectorData`도)와 컨테이너의 ID를 **소문자로 맞춰** 비교한다. 대소문자만 달라 짝을 못 찾으면 모든 래스터 레이어가 조용히 투명해지기 때문이다. 대소문자만 다른 두 청크 ID는 같은 ID로 보고(`clip-external-duplicate-id`) 처음 것만 쓴다. 결과의 `layer.storedBlocks`(마스크는 `mask.storedBlocks`)는 실제로 푼 블록 수라서 전부 0이면 이 대조를 의심한다 | S2: `extrnlid` + 32자리 **대문자** 16진(§2.2.1). S1: 대소문자를 적지 않음. 두 곳(DB·청크)이 같은 글자를 쓴다는 근거는 없다 → 가정 |
| 열 이름 | `Canvas`: `MainId` `CanvasUnit` `CanvasWidth` `CanvasHeight` `CanvasResolution` `CanvasRootFolder` (필수), `CanvasDefaultColorTypeIndex` `CanvasChannelBytes` (선택). `Layer`: 필수는 `MainId` `LayerFirstChildIndex` `LayerNextIndex`, 읽는 열은 `CLIP_LAYER_COLUMNS`(70개; 이름·UUID는 판독기가 BLOB도 TEXT도 앞 4,096바이트만 가져오게 요청하고, `TextLayerString` `GradationFillInfo` `FilterLayerInfo` `ResizableImageInfo`와 옛 벡터 목록 열 `VectorNormalStroke` `VectorNormalFill` `VectorNormalBalloon`(30차 개정), `VoiceSpeakParam`(31차 개정)은 바이트 길이만 묻고, 나머지 60개는 정수 열이라 수만 받는다. 31차 개정은 원본 그림의 연결과 오프셋(`TimeLineOriginalMipmap` `ResizableOriginalMipmap` 등), `AnimationFolder`, 출력 속성(`OutputAttribute` `DraftLayer`), 선택 영역·오디오·보이스 표지, 보조 색(`DrawColorSub*`)과 표현색 미리보기(`PreviewColorType*`), 마스크를 효과보다 먼저 거는지(`EffectRangeType`, 3.11절)를 더했다. 벡터 관리자 표지 `VectorNormalType`(30차 개정)과 벡터 연결 열 셋 `VectorNormalStrokeIndex` `VectorNormalFillIndex` `VectorNormalBalloonIndex`(3.9절)와 레이어 효과 표지 `LayerEffectAttached`(3.10절)도 여기 들어 레이어 행과 함께 읽는다)와 행 ID(`_PW_ID`)·`CanvasId`다(5.2절). 텍스트 열 넷은 텍스트·작품 정보 레이어에서만(3.8절), `FilterLayerInfo`의 값은 색조 보정 레이어에서만(3.10절) 따로 읽는다. `Mipmap`: `MainId` `BaseMipmapInfo`. `MipmapInfo`: `MainId` `Offscreen` `ThisScale`. `Offscreen`: `MainId` `Attribute`(1 MiB까지, BLOB만) `BlockData`(4,096바이트까지). `VectorObjectList`: `LayerId`(종류 판정), `MainId` `CanvasId` `LayerId` `VectorData`(앞 4,096바이트와 바이트 길이, 3.9절). `CanvasPreview`: `ImageData` | S1의 `schema-catalog`. S2는 `Layer`·`Mipmap` 계열의 이름을 적었고 `Canvas`의 크기 열 이름은 적지 않았다. `ResizableImageInfo`가 BLOB 열이라는 점은 독립 검토가 바로잡았다. `VectorNormal*Index` 셋은 `VectorObjectList.MainId`를 가리키는 **정수** 연결 열이다(S1 스키마 목록, 확인됨. BLOB인 것은 접미사 없는 옛 열 `VectorNormalStroke` 등이다. 앞선 판의 5.2절은 이 열을 BLOB 열로 잘못 적었다. 7차 개정이 정정) |

### 3.2 캔버스

| 항목 | 구현 | 근거 |
| --- | --- | --- |
| `CanvasRootFolder` = 루트 `Layer.MainId` | 트리 순회의 시작 | 일치 |
| 쓸 캔버스는 `Project.ProjectCanvas`가 가리킨다(S1 03) | **21차 개정(R1)**: CSP의 프로젝트 읽기(CSP 내부 함수가 부른다)는 `Project`의 첫 행에서 `ProjectCanvas`를 읽어 CSP 내부 함수에 넘기고, CSP 내부 함수가 `MainId = 값` 조건으로 `Canvas` 행을 고른다(값이 0이면 고르지 않는다). 값이 0이면(NULL은 칸을 덮지 않아 0으로 남는다, 3.3절) 쪽 관리용 `ProjectRootCanvasNode`(CSP 내부 함수 나무)로 가고 그것도 0이면 열기에 실패한다. 열기 매개변수의 복사 표지(CSP 내부 함수의 0x3C, 생성자 기본값 0)가 켜진 때만 `ProjectCanvas`가 0이면 `CopiedCanvasIndex`(없으면 1)를 쓴다. 이 구현은 같은 행을 읽는다. 표나 열이 없으면 앞선 판처럼 `MainId`가 가장 작은 행을 알리지 않고 읽고, 값이 양의 정수가 아니거나(행이 없을 때 포함) 가리키는 행이 없으면 같은 행을 읽고 `clip-canvas-project-invalid`로 알린다. 행이 둘 이상이면 어느 행을 읽었는지 `clip-canvas-multiple`로 알린다 | S1 03 + **R1**. R0 26개는 모두 `ProjectCanvas` 1, `Canvas` 한 행(`MainId` 1), `ProjectRootCanvasNode` 0이었다 |
| 단위 코드 0 px, 2 mm는 S1이 확인된 값으로 적었고 **1 cm, 3 inch, 5 pt는 S1이 추측으로 표시했다** | **16차 개정(R1)**: CSP의 단위 변환 함수가 쓰는 표(1인치당 단위 수)대로 0 px, 1 cm(2.54), 2 mm(25.4), 3 inch(1), 4 파이카(6), 5 pt(72), 6 Q(101.6), 7 JIS 포인트(72.28114285714285), 8 디도 포인트(67.57116254322958)를 받는다. 9 이상, 음수, 정수가 아닌 코드는 `database-invalid`다. 4·6·7·8의 이름은 같은 표의 mm 값(4.2333, 0.25, 0.3514, 0.3759)으로 붙였다 | S1(일부 추측) + **R1**. R0의 캔버스 26개는 0·2·3이었다 |
| 픽셀 크기 = `값 × 해상도 / 단위 길이`를 "偶数丸め"한다. 예: 297 mm, 600 dpi → 7016 px | **16차 개정(R1)**: CSP의 캔버스 픽셀 함수(폭, 높이)대로 `값 × dpi / (1인치당 단위 수)`를 이 순서로 계산하고, 0 이상이면 0.50000001을 더해(음수면 빼서) 0 쪽으로 자른다(`roundClipCanvasPixel`). 곧 사사오입(S1 07)이고 x.49999999 이상도 올린다. 15차 개정까지는 정확히 .5면 짝수 쪽으로 읽었다(S1 03의 偶数丸め). 계산 순서도 CSP와 같게 바꿨다(나누고 곱하면 끝자리가 달라 .5 근처에서 결과가 갈릴 수 있다. 예: 8.593666665819999 mm, 300 dpi는 CSP 순서로 102, 반대 순서로 101). CSP는 읽은 뒤 높이의 단위를 `CanvasUnit`으로 맞추므로 폭과 높이는 같은 단위다 | **R1**. S1 03과 07의 어긋남은 07이 맞다. R0의 캔버스 26개는 두 규칙의 결과가 같았다 |
| 단위 셀이 NULL이면 픽셀(0)로, 해상도 셀이 NULL이면 72 dpi로 읽고 `clip-canvas-resolution-default`로 알린다(19차 개정. 앞선 판은 해상도 없음으로 읽어 픽셀 단위만 받았다) | **19차 개정(R1)**: CSP의 내부 함수는 `CanvasUnit`을 폭 단위 칸에, 폭·높이·해상도를 이웃한 칸들에 묶고, 생성자는 그 칸들을 0·0·0·72로 채운다. DB 행 읽기는 NULL 칸을 덮지 않으므로(3.3절) NULL은 이 값이 된다. 폭·높이가 NULL이면 0이라 이 구현은 앞선 판처럼 database-invalid로 거부한다 | R1 |
| `CanvasChannelBytes`는 8비트 채널이면 1, `CanvasDefaultColorTypeIndex`는 0 컬러·1 회색·2 단색 | 값을 그대로 노출만 하고 해석에 쓰지 않는다 | 일치: S1, 그리고 S2 §3.2.1(`CanvasDefaultColorTypeIndex` 0 컬러·1 회색·2 단색)·§7(`CanvasChannelBytes`가 모든 표본에서 1. 단 S2는 의미를 미확정으로 표시). 3차 개정이 "S1만"을 정정 |

크기 환산을 직접 검증할 방법: 같은 문서에서 캔버스 전체를 덮는 래스터 레이어의 오프스크린 크기와 환산 결과를 대조한다(7절의 `extentEqualsCanvas`). 단 S1 10은 레이어 렌더 오프스크린 가운데 루트 폴더만 캔버스와 같은 크기이고 나머지 레이어는 256의 배수로 올린 크기라고 적었다. S2가 측정한 파일(test000)의 레이어 100% 오프스크린은 1400×700으로 256의 배수가 아니다(4절, 7차 개정이 보충). 그래서 전면 레이어의 크기는 환산 결과와 같거나(S2) 환산 결과를 256의 배수로 올린 값과 같다(S1 10). 가장 곧은 대조 대상은 루트 폴더 100% 오프스크린의 `Attribute` 크기인데 지금의 검사 도구는 이 값을 내지 않는다(8절).

### 3.3 레이어 트리와 속성

| 항목 | 구현 | 근거 |
| --- | --- | --- |
| 트리는 `LayerFirstChildIndex`(첫 자식) + `LayerNextIndex`(다음 형제)의 연결 목록이고 0으로 끝난다. 형제는 **아래에서 위** 순서(첫 자식이 가장 아래) | 결과는 같은 폴더 안에서 위쪽이 먼저 오는 깊이 우선 순서 | 일치 |
| `LayerType` 256 = 루트, 1584 = 용지 | 루트는 결과에 넣지 않는다 | 일치. **20차 개정(R1)**: CSP 내부 함수를 부르는 345곳 가운데 비트 8(256)을 보는 곳은 폴더 열고 닫기·넣을 폴더 찾기·위아래 레이어 고르기에서 루트를 가려낸다 |
| `LayerType` 비트 0 = 래스터, 4096(비트 12) = 색조 보정 | 종류 판정에 쓴다 | 일치 (S2: 1 래스터, 2 = 마스크, 4096 필터, 4098 보정). **20차 개정(R1)**: `IsTypeFlag(1)`은 렌더 이미지를 다루는 곳(CSP 내부 함수·`RenderMipmap`·표현색 바꾸기 등)이, `IsTypeFlag(0x1000)`은 변형 때 래스터화 대상을 가리는 곳(CSP 내부 함수 등)만 부른다. 비트 4·5(0x10·0x20)는 레이어 이동 도구의 대상과 폴더 넣기·맨 위로 옮기기의 제한에 쓰인다(종류 판정에는 쓰지 않는다) |
| `LayerType` 비트 1(2) = 레이어 마스크가 있다는 표지. 마스크를 붙이면 폴더·벡터는 2, 래스터는 3이 되고, 읽을 때는 이 비트를 떼고 종류를 정한다 | 값을 비교하기 전에 비트 1을 뗀다(7차 개정. 앞선 판은 값을 그대로 비교해 마스크가 붙은 빈 벡터 레이어(2)를 `other`로, 비트 1이 선 1586·802를 용지·작품 정보가 아닌 것으로 판정했다) | 비트의 뜻은 일치(S2: 2 = 마스크 있음). 떼고 판정한다는 규칙과 2·3이라는 값은 S1만(03 마스크 절, CSP로 만든 마스크로 확인). **20차 개정(R1)**: `IsTypeFlag(2)`를 부르는 83곳이 모두 마스크 처리(CSP 내부 함수, `ChangeableMaskThreshold` 등)라서 비트 1이 레이어 마스크라는 뜻이 확인됐다 |
| `LayerType` 800 = 작품 정보 | `story-info`. 글자 묶음은 텍스트 레이어와 같이 `text`로 읽는다(3.8절, 7차 개정) | S1만 |
| `LayerType` 512 = 2D 카메라 폴더 | 따로 가르지 않는다: 폴더 비트가 있으면 일반 폴더로 읽는다(폴더가 아닌 512는 다른 표지가 없으면 `other`). 카메라 변형은 정지 화면 범위 밖이라 적용하지 않는다 | 일치(S1 08, S2 §2.2). 7차 개정이 보충 |
| `LayerFolder` 비트 0 = 폴더 | 폴더 판정 | 일치 |
| `LayerOpacity` 0~256 (256 = 100%) | `opacity = clamp(raw / 256, 0, 1)`, 원본도 노출 | 일치. **20차 개정(R1)**: CSP의 불투명도 칸은 정수이고, UI의 퍼센트는 round(값 × 100 / 256)(최댓값 0x100을 넘기는 호출을 확인)이다 |
| `LayerClip` ≠ 0이면 아래 레이어에 클리핑 | `clipToBelow`. 19차 개정부터 CSP의 내부 함수처럼 비트 0만 본다(R0의 값은 0·1뿐이라 결과는 같다) | 일치(명세). 비트 0만 보는 것은 R1 |
| `LayerComposite` 값 → 모드 | 29개 값을 ID로 옮긴다(`normal` `multiply` … `pass-through` `divide`). 모르는 값은 `null` + 원본 | 일치: S2 §9의 표도 29개 값이 같다(독립 검토가 대조). S1은 저자가 CSP와 대조했다고 적음. **26차 개정(R1·R0)**: CSP가 레이어에 고를 수 있게 내놓는 합성 모드 목록이 이 29개 값과 같다(0~26과 36, 그리고 폴더일 때만 30 통과). 값마다 붙는 영어 이름(앱의 문자열 자원)도 이 표의 ID와 하나씩 맞는다(26 = Brightness = `luminosity`). 그 밖의 값 27~29·31~35(지우기·디졸브·배경·알파 바꾸기·검은 굽기·흰 굽기·농도 비교·지우기(비교))는 도구(브러시) 전용 모드라 레이어 값으로는 표에 넣지 않는다. 브러시와 채움 설정의 `CompositeMode`에는 27(지우기)과 31(알파 바꾸기)이 쓰인다(3.9절). 모드마다의 식은 3.17절에 있다. R0: 26개 파일 3,297개 레이어의 값 17종이 모두 표 안에 있었고, 통과(30) 31개는 모두 폴더(`LayerFolder` 비트 0)였다 |
| `LayerLock` 비트 0 = 편집 잠금, 비트 4 = 투명 픽셀 잠금, 비트 5 = 위치 잠금, 비트 6 = 화상 픽셀 잠금(19차 개정) | `editLocked` `transparencyLocked` `positionLocked` `imageLocked` + 원본 `lockRaw`(나머지 비트는 해석하지 않음). 앞선 판의 `locked`(0이 아니면 잠김)는 비트를 구분하지 못해 없앴다 | 뜻은 S2만(S1은 비트 의미를 적지 않음). **13차 개정(R1·R0)**: CSP는 이 열을 `Layer` 객체의 한 칸에 묶고 비트 0·4·5·6을 저마다의 함수로 읽고 쓴다(비트 0은 레이어를 그릴 수 있는지 정하는 함수도 본다). R0의 값은 0이 3,245개, 16(비트 4)이 72개, 1(비트 0)이 6개였고 비트 5·6은 없었다. **15차 개정(R1, 추정)**: 잠금을 바꾸는 명령은 받은 구조체의 칸을 차례로 비트 0·4·5·6의 설정 함수에 넘기고, CSP의 UI 문자열도 같은 순서로 "Lock Layer", "Lock transparent pixels", "Lock Image Pixels", "Lock Position"이다. 그래서 비트 5는 화상 픽셀 잠금, 비트 6은 위치 잠금으로 보인다(비트 5를 읽는 함수 28곳, 비트 6은 10곳). 근거가 순서뿐이라 확정하지 않고 원본 값만 실었다. **19차 개정(R1, 확정)**: 실행 파일의 내보내기 이름 표(2절)에 남은 CSP 내부 함수 접근 함수 이름으로 비트 5는 CSP 내부 함수(위치 잠금), 비트 6은 CSP 내부 함수(화상 픽셀 잠금)이다. 15차 개정의 추정은 거꾸로였다. 비트 4는 CSP 내부 함수, 비트 0은 CSP 내부 함수가 본다 |
| `LayerMasking`·`LayerSelect`·`LayerType`의 비트(19차 개정, R1 이름 표) | 읽지 않는다 | `LayerMasking`: 합성에 쓰이는 것은 비트 0뿐이다. 마스크에 데이터가 없는 곳을 보일지(1) 가릴지(0) 정한다. CSP는 이 비트를 바꿀 때 마스크 오프스크린의 초기 값도 함께 바꾸므로, 이미 싣고 있는 `mask.defaultValue`와 같다(39차 개정. R0의 마스크 164개 모두). 비트 1은 고른 레이어의 마스크 범위를 화면에 덧그리는 표시이고, 비트 4~6은 마스크를 지우고 적용하고 자와 묶는 명령이 되는지를 정한다. `LayerSelect`(0x18C): 비트 0 선택, 비트 1 마스크 선택, 비트 2 자 선택, 비트 8 CSP 내부 함수, 비트 9 CSP 내부 함수. `LayerType`(0x180): 비트 9가 켜지면 레이어 마스크를, 비트 13이 켜지면 자를 붙일 수 없다(CSP 내부 함수가 그 비트가 꺼졌는지 본다). R0의 값은 `LayerMasking` 0·1·2·32·33·114, `LayerSelect` 0·1·2·256·257·258·512·768·770이었다 |
| `PreviewColorTypeApplyOpacityNewRender`·`MixSubColorForEveryPlot`(39차 개정, R1) | 읽지 않는다 | 파일에 저장된 렌더가 새 규칙으로 그려졌다는 표지다. 없거나 0이면 CSP가 그 렌더를 다시 그릴 뿐, 그리는 식은 늘 같다. 이 판독기는 폴더와 벡터의 저장된 렌더를 읽지 않으므로 결과가 달라지지 않는다. R0에서 값이 1인 레이어는 차례로 154개와 144개다 |
| `ReferLayer` ≠ 0이면 참조 레이어(39차 개정, R1) | `fillReference`. NULL이거나 열이 없으면 참조가 아니다 | 채우기·자동 선택·스포이트가 살필 레이어를 고르는 표지이고 합성에는 쓰이지 않는다. 폴더에 켜져 있으면 안의 레이어가 모두 참조다. R0에서는 레이어 6개(폴더 3, 래스터 3)가 켜져 있다 |
| 그리기 함수 종류(25차 개정, R1·R0) | 판정에는 쓰지 않는다(아래 판정 순서를 따른다) | **R1**: `Layer.DrawToRenderOffscreenType`·`DrawToRenderMipmapType` 값으로 CSP가 레이어의 그리기 함수를 등록한다(CSP 내부 함수의 호출 지점에서 짝지음: 10 벡터 CSP 내부 함수, 11 말풍선 CSP 내부 함수, 20 화상 소재 CSP 내부 함수, 40 텍스트 CSP 내부 함수, 60 그라데이션 CSP 내부 함수, 61 단색 채움 CSP 내부 함수, 70 타임라인 CSP 내부 함수, 그 밖에 30·50·52·80은 이름 없는 함수). 열 이름은 정적 초기화에서 이었다. **R0**: 이 코덱의 종류와 견주면 벡터 215개가 10, 말풍선 텍스트 52개가 11, 화상 소재 12개가 20, 말풍선 없는 텍스트 12개와 작품 정보 6개가 40, 채움 26개가 60, 용지 25개가 61, 키프레임 2개가 70으로 모두 맞았다. 화상 소재로 판정한 레이어 1개는 70(타임라인)이었다: 키프레임이 켜진 이미지 소재다(3.14·3.18절) |
| 레이어 종류 판정 순서 | (비트 1을 뗀 `LayerType`으로) 용지 → 작품 정보 → 폴더(`ComicFrameLineMipmap`이 있으면 **컷 틀 폴더** `frame-folder`) → 텍스트(`TextLayerString`) → 채움(`GradationFillInfo`) → 보정(`FilterLayerInfo` 또는 비트 12) → 오디오(`AudioLayer`가 NULL이 아님, 31차 개정. 앞선 판은 3D로 갈랐다) → 3D(`FirstLayerObject`) → 화상 소재(`ResizableImageInfo`) → 벡터(`VectorObjectList`에 든 레이어) → 래스터(비트 0) → 그린 것이 없는 벡터(`LayerType` 0 + `VectorNormalStrokeIndex`가 NULL이 아님)와 옛 목록 열만 쓰는 벡터(`LayerType` 0 + 벡터 관리자, 30차 개정, 3.9절) → 그 밖(`other`). 표지 열이 "있다"는 기준(BLOB는 길이 > 0, 정수는 > 0)은 구현의 가정이다(S1은 NULL이 아니면 그 종류라고만 적음). `VectorNormalStrokeIndex`는 0도 "있음"으로 보는데, S1 02는 연결 값 0을 "없음"으로 적었고 03은 "열이 있다"고만 적어 0의 취급은 가정이었다(**30차 개정(R1)**: CSP도 연결 열은 NULL인지만 보고, 셋 다 0이면 목록 없는 벡터 레이어다. R0에 4개 있다). `other`는 7차 개정부터 `clip-layer-kind-unknown`으로 알린다(판정 표 어디에도 맞지 않았다는 뜻이라 의도된 미지원 목록에 넣지 않는다. S1 코퍼스에서 이 행은 0개다) | 순서는 S1만(저자 코퍼스의 분포 표 포함). 컷 틀 폴더 표지(`ComicFrameLineMipmap`)도 **S1만**이다(S2는 컷 틀 폴더를 서술하지 않음. 3차 개정이 "S2"를 정정) |
| 종류별 픽셀 읽기 정책 | 래스터·3D는 저장된 픽셀을 읽는다(3D는 `clip-layer-cache-only`로 "편집 정보를 해석하지 않고 렌더 캐시만 읽는다"고 알림). 화상 소재와 키프레임 레이어는 31차 개정부터 놓기 전의 원본을 읽고 놓는 법을 `material`·`transform`에 싣는다(3.14·3.18절. 원본이 없을 때만 렌더 캐시를 읽는다). **텍스트·벡터·채움 레이어는 저장 픽셀이 있어도 읽지 않고** `clip-layer-kind-not-rendered`로 알린다(22차 개정부터 텍스트 레이어는 저장 픽셀 대신 CSP가 묶음마다 그려 둔 글자 이미지를 합성해 `pixels`로 싣고 `clip-layer-text-glyphs-only`로 알린다, 3.8절). 대신 텍스트는 글자 묶음을 `text`로(3.8절), 벡터 목록이 있는 레이어는 객체를 `vector`로(3.9절), 채움은 설정을 `gradient`로(3.12절) 읽고 그리는 식은 함수로 둔다. 보정·작품 정보·오디오·`other`도 픽셀을 읽지 않는다 | **벡터: 일치** — 벡터 레이어는 보통 화소를 저장하지 않고 CSP가 열 때 `VectorData`로 다시 그린다(S1 05 첫머리, S2 §2.3: 측정한 벡터 레이어에는 썸네일뿐). **텍스트** — CSP가 그린 글자 이미지가 묶음마다 외접 사각형 크기(S1 06은 1 px 크다고 적음)의 오프스크린에 있다는 것은 일치(S1 03·06, S2 §2.3). 그 오프스크린을 서식 레코드 50이 가리킨다는 것은 S1만이다(S2는 외래 키 열이 없어 `Offscreen.LayerId`로만 찾는다고 적었다. 둘은 양립한다). 캔버스 전면 래스터가 없다는 것은 **S2만**이다(§2.3, 표본 `text.clip`). S1 03·06은 텍스트 레이어에 저장된 화소가 있으면 그것을 쓰고 없을 때만 레코드 50 이미지를 놓는다고 적었다(4절의 어긋남). **채움**: 저장된 화소가 있어도 낡았을 수 있어 쓰지 않는다(S1 03). S1 09는 기본 저장에서는 이 단계에 블록 데이터가 없고, 버전 호환 정보를 저장한 파일(`Canvas.CanvasRenderMipmapForceSaved` = 1)에만 CSP의 렌더가 들어 있다고 적었다. 앞선 판은 이 행을 "텍스트·벡터는 두 출처가 어긋난다"로 적었는데 벡터 쪽은 원문을 줄 단위로 대조하지 않아 생긴 귀속 오류였다(7차 개정이 정정). 7차 개정은 텍스트 쪽도 일치로 바꿨으나 S1 03·06의 "저장된 화소가 있으면 쓴다"를 놓친 잘못이라 병합 뒤 검토로 되돌렸다. 더 앞선 판은 이 레이어들의 캐시를 캔버스 좌표에 붙여 읽었는데 틀린 위치·낡은 내용을 낼 수 있어 바로잡았다 |
| 컷 틀 폴더는 마스크를 저장하지 않는다 | 마스크 연결 값이 있어도 레이어 마스크로 읽지 않고 `clip-layer-frame-mask-not-stored`로 알린다. 칸 모양(폴더의 `VectorNormalBalloonIndex` 목록에 있는 말풍선 객체. 말풍선 플래그 0x400이 컷 틀이다, 3.9절)은 7차 개정부터 `vector`로 읽지만 마스크로 만들지는 않는다. 앱의 변환기가 이 모양을 컷으로 만든다(5.5절) | **S1만**(03). S2에는 컷 틀 폴더 서술이 없다. 3차 개정이 "S2만"을 정정. **31차 개정(R1·R0)**: CSP는 칸 목록의 안쪽을 폴더의 마스크 그림에, 테두리를 따로 둔 선 그림(`ComicFrameLineMipmap`)에 그린다. 내용은 모든 칸을 합친 모양에 보이고, 테두리는 내용 위에 얹혀 마스크에 잘리지 않으며, 칸의 안쪽 색은 나오지 않는다. 칸의 자리는 `LayerOffset` + `LayerMaskOffset`이다(R0의 21개 폴더 가운데 여섯에서 마스크 오프셋이 0이 아니다). 두 그림이 저장된 R0의 폴더 하나에서 칸 넷을 합친 모양과 저장된 마스크는 36,903,012화소가 같고 다른 15,117화소는 모두 가운데가 변 위에 놓인 화소다. 테두리는 719,736화소가 같고 1,502화소가 다르다 |
| 레이어 색은 `DrawColorMain{Red,Green,Blue}`의 32비트 값 상위 8비트 | `drawColor` + `drawColorEnabled`(용지의 색도 여기 든다고 S1이 적음). 31차 개정: 보조 색 `DrawColorSub*`를 `drawSubColor`에 싣는다. 색을 거는 식은 3.16절 | S1. 거는 식은 R1 |
| 표현색: `LayerColorTypeIndex` 0 컬러, 1 그레이, 2 모노크롬. `LayerColorTypeBlackChecked`·`LayerColorTypeWhiteChecked`는 검정·흰색을 그리는지 | `expressionColor`(모드, 원본 번호, 검정·흰색. 체크 값이 없으면 켜짐으로 본다). 열이 없으면 null(10차 개정) | **R0 실측**: 두 명세는 열 이름만 적었다(S1 목록). 번호의 뜻은 저장 형식과 1:1로 맞았다(컬러는 색 오프스크린, 그레이는 8비트, 모노크롬은 1비트). 대상은 효과선·톤 소재였다. 벡터·글자·채움에 거는 식과 미리보기는 31차 개정의 3.16절 |
| 애니메이션 키프레임 레이어: `LayerType` 0(마스크 비트를 뗀 값), `LayerFolder` 0, `TimeLineLayerKeyFrameEnabled` 1, `TimeLineOriginalMipmap`과 `LayerRenderMipmap`이 있다 | 앞선 판정이 모두 빠지면 `keyframe`. 31차 개정부터 변환 전 원본을 읽고 현재 프레임의 변환을 `transform`에 싣는다(3.14절. 30차 개정까지는 저장된 렌더 캐시만 읽었는데 R0의 두 레이어에는 그 블록이 없었다). 래스터·벡터·폴더에 켜진 키프레임은 종류를 바꾸지 않는다(10차 개정) | **R0 실측**(2개). S1 08은 키프레임 레이어가 `LayerRenderMipmap`을 저장하지 않는다고 적었지만 R0의 두 레이어에는 있었다. 사전 점검에는 래스터로 넘긴다 |
| 정수 열의 값이 없거나 형식이 맞지 않을 때 | 값이 없으면(NULL·없는 열) 기본값(표시 1, 불투명도 256, 나머지 0, 색·연결 열은 null)을 쓴다. 값이 있는데 안전 정수가 아니면 기본값을 쓰고 열마다 세어 `clip-layer-value-invalid`로 한 번 알린다. `LayerVisibility`가 없으면 보임으로 읽고 `clip-layer-visibility-missing`으로 알린다(8차 개정. 그 전에는 둘 다 알리지 않았다) | 기본값은 구현의 선택이었다. S1 02는 참/거짓 값의 NULL을 0과 같다고 적었지만 `LayerVisibility`는 비트 필드라 그 규칙을 따르지 않았다(해석. S1 코퍼스에서는 모든 파일에 값이 있다). **17차 개정(R1)**: CSP의 DB 행 읽기 함수는 칸마다 읽기 함수를 부르고, 이 함수는 칸의 SQLite 형이 NULL이면 묶인 변수를 건드리지 않고 돌아온다(형은 SQLite의 `sqlite3_column_type`에 해당하는 함수로 본다). `Layer` 행의 정수 열은 묶는 함수가 객체 칸에 바로 묶고 객체 생성자가 표시 칸을 1, 불투명도 칸을 256, 나머지 정수 칸을 0으로 채워 두므로 NULL을 읽은 결과는 이 구현의 기본값과 같다. **20차 개정(R1)**: 열이 아예 없을 때도 같게 읽힌다. CSP의 DB 틀에는 표에 없는 등록 열을 `ALTER TABLE … ADD COLUMN`으로 더하는 함수가 있고, 열 등록(CSP 내부 함수)에서 `DEFAULT 0` 표지가 켜진 정수 열만 0으로, 나머지는 NULL로 더한다. 그 표지는 생성자의 기본값이 0인 열(종류·잠금·클리핑·마스크·오프셋·폴더)에만 켜져 있고 `LayerVisibility`·`LayerOpacity`에는 꺼져 있어, 없는 열은 NULL이 되어 생성자의 1·256이 남는다(파일을 열 때 이 함수를 부르는 자리까지는 따라가지 않았지만 표지가 기본값에 맞게 갈린 것으로 보아 옛 판의 파일을 읽기 위한 것이다). 값이 있으면 CSP는 칸에 든 형과 상관없이 묶인 변수의 형대로 바꿔 읽는다(정수 칸은 SQLite의 64비트 정수 읽기). 정수가 아닌 값을 기본값으로 읽는 이 구현과 다르지만 CSP는 정수 열에 정수를 쓰므로 정상 파일에서는 일어나지 않는다 |

### 3.4 위치

| 항목 | 구현 | 근거 |
| --- | --- | --- |
| 픽셀의 왼쪽 위 = `LayerOffset + LayerRenderOffscrOffset`. 많은 레이어에서 `LayerRenderOffscrOffset = −LayerOffset`라 픽셀이 캔버스 좌표 그대로다 | 이 합을 쓴다. 원본 여덟 개 값을 `placement`에 남긴다 | S1(확인됨) |
| 마스크의 왼쪽 위 = `LayerOffset + LayerMaskOffset + LayerMaskOffscrOffset` | 이 합을 쓴다 | S1만 |
| **어긋남**: S2는 다른 도구(clip-tools)의 경고를 옮겨 "`DrawToRenderOffscreenType`이 NULL이 아닌 레이어에서는 렌더 오프셋이 이미 래스터에 반영돼 있어 다시 더하면 안 된다"고 적었다(S2 자신의 측정이 아니라고 표시). S1은 그런 규칙을 적지 않았고, 이 열을 포함한 여덟 열이 레이어 종류마다 정해진 값의 묶음(내부 처리 번호로 추정, 값 0~61, 값의 뜻은 미해명)이라고 적었다(03). S1 스키마 목록에서는 이 열이 있는 파일 717개 가운데 715개에 값이 있다(10~61, 7종). 그러면 S2의 규칙은 대부분의 레이어에 걸릴 것으로 보이는데(추론) S1은 합산을 확인됨으로 적었으므로 둘은 함께 맞기 어렵다(7차 개정이 S1 쪽 서술을 보충). 독립 검토도 이 어긋남이 풀리지 않았다고 확인했다 | S1의 합산을 따르고, `DrawToRenderOffscreenType` 원본 값을 `placement.drawToRenderOffscreenType`로 노출한다. **16차 개정에서 R1로 확정했다**: CSP의 `Layer` 객체는 렌더 오프스크린의 원점을 `LayerOffset + LayerRenderOffscrOffset`, 마스크 오프스크린의 원점을 `LayerOffset + LayerMaskOffset + LayerMaskOffscrOffset`으로 계산하고, 오프스크린과 캔버스 사이의 사각형 변환도 이 합을 쓴다. `DrawToRenderOffscreenType`은 레이어 종류마다의 읽기 함수가 자기 상수(그라데이션 채움 60, 용지 61 등)와 비교해 같으면 그 종류의 그리기 루틴을 등록하는 번호이고 원점 계산에는 쓰지 않는다. R0에서 이 값이 0이 아닌 레이어 351개 가운데 94개는 `LayerOffset`이 0이 아니고 렌더 오프셋이 그 반대 값이어서, S2의 규칙을 따르면 이 레이어들이 레이어 오프셋만큼 어긋난다 | S1 + **R1**·R0로 확정 |

### 3.5 래스터 경로와 오프스크린 속성

| 항목 | 구현 | 근거 |
| --- | --- | --- |
| `Layer.LayerRenderMipmap` → `Mipmap.MainId` → `BaseMipmapInfo` → `MipmapInfo.MainId`(첫 단계) → `MipmapInfo.Offscreen` → `Offscreen.MainId` | 이 순서로 따른다. 마스크는 `LayerLayerMaskMipmap`에서 같은 방식 | 일치 (S2는 `LayerId`·`ThisScale`로 찾지 말고 연결을 따라가라고 경고) |
| 첫 단계가 원본 크기(`ThisScale` 100)이고 아래 단계는 절반씩 | 첫 단계만 읽고(`BaseMipmapInfo`가 가리키는 행. `NextIndex`로 이어진 아래 단계는 쓰지 않는다), 배율이 100에서 절댓값 0.5(=0.5%)를 넘게 벗어나면 읽지 않고 `unsupported`로 알린다(99.5와 100.5는 읽고 그 너머는 읽지 않는다) | 첫 단계가 원본 크기라는 점은 일치. **0.5라는 허용 오차는 구현의 선택**이다(S1의 "0.5% 이내면 단계 화소를 그대로 쓴다"는 문장은 미리보기 배율과 단계 배율을 비교하는 것이라 이 용도의 근거가 아니다. 3차 개정이 "일치"를 정정) |
| 종이(용지) 레이어의 100% 밉맵은 `Offscreen` 행은 있지만 블록 데이터(외부 청크)가 없고, `InitColor`가 불투명이라 전면이 그 색이다 | 용지 레이어는 픽셀을 읽지 않고 `drawColor`만 노출한다 | 일치: S2 §2.3·§3.2(측정한 용지 오프스크린 행에 외부 청크가 없음), S1 09(기본 저장 설정에서 용지·채움·보정 레이어의 100% 단계에는 블록 데이터가 없음)·S1 04(알파 0xFFFFFFFF = 불투명). "흰색"은 S2의 RGBA 묶음 읽기이고 S1은 용지의 색을 `DrawColor` 열에 둔다(03). 예외: `Canvas.CanvasRenderMipmapForceSaved` = 1이면 CSP의 렌더가 저장된다(S1 09만). 앞선 판은 "실체(오프스크린)가 없다, S2만"으로 적었다(7차 개정이 정정) |
| `Offscreen.Attribute` BLOB: 머리 `u32 16` + 세 절 길이, 이어서 `Parameter`·`InitColor`·`BlockSize` 절(각각 `u32 9` + UTF-16BE 이름 + u32 BE 값 열) | `parseClipOffscreenAttribute`. 필드 배치는 `chunked-sqlite-blocks.ts` 머리말. 값 열의 모양은 **S2의 튜플과 길이 산식**을 따른다: `InitColor` = `(20, 초기화 여부, 묶음 RGBA, 추가 값 개수, 채널 수, 추가 값…)`이고 절 길이는 42 + 4 × 추가 값 개수, `BlockSize` = `(12, 블록 수, 채널 수, 블록마다 레코드 길이…)`이고 절 길이는 34 + 4 × 블록 수 | 틀(머리·세 절·이름)은 일치. **값 열은 S2만 세부를 적었다**: S1은 값 개수를 적지 않았고 `BlockSize`를 "개수, 크기들"로, `InitColor`를 "초기화 여부·알파 값·색의 값 10개"로 더 느슨하게 적어(S2의 앞쪽 `12`·채널 수나 `추가 값 개수`·`채널 수`가 없다) 직접 대조할 수 없다. 구현은 S2의 측정 산식에 맞춰 개수를 엄격히 검사하므로 S1의 서술이 글자 그대로 맞다면 모든 오프스크린이 `clip-offscreen-attribute`로 실패한다(조용하지 않다). 실샘플로 확인할 항목(3차 개정이 "일치"를 정정) |
| `Parameter`: 폭, 높이, 가로 블록 수, 세로 블록 수, 채널 순서(0x21 색 / 0x11 회색·1비트 / 0x01 알파), 채널 수, 바이트 코드(색 5, 회색 2, 1비트 1, 알파 1) | 블록 격자가 크기에서 올림해 계산한 값과 같아야 한다 | 일치: S1 04의 표와 S2 §3.1·§3.2.1(실측 네 조합 33/4/5, 17/1/2, 17/1/1, 1/0/1)이 같은 자리·같은 값이다. 이름은 S1이 CSP 내부 함수 열 이름, S2가 추정 표시를 단 이름으로 다르다. 올림은 S1이 명시했고 S2의 예(1400×700 → 6×3)와 맞는다. 회색과 1비트는 채널 순서가 같아 바이트 코드로만 갈린다. 7차 개정이 "S1"을 정정. **R0 실측(9차 개정)**: 실제 속성의 `Parameter`는 값이 20개이고 열셋째 값이 블록 알파 평면의 행 바이트 수다(8비트 256, 1비트 32). 알파 한 평면(1/0/1) 마스크는 앞 네 값이 같아도 이 값으로 8비트(해제 후 65,536바이트)와 1비트(8,192바이트)가 갈린다. 구현은 이 값을 `alphaRowBytes`로 읽어 형식을 가른다(값이 13개보다 적으면 8비트로 본다) |
| `InitColor`(12차 개정): 머리 크기(20, 그 칸부터 센다), 초기화 여부, 알파 값, 채널 값 개수, 채널 값 크기(4), 그리고 머리 뒤에 채널 값들 | 데이터 없는 블록의 값. 초기화가 꺼져 있으면 0(투명, 마스크는 가림), 켜져 있으면 알파(마스크) 평면은 알파 값의 상위 바이트, 색·회색 평면은 채널 값(메모리 순서: 색은 B·G·R·X, 회색은 하나)의 상위 바이트다. 채널 값 개수가 채널 수와 다르면 색은 0이다. 1비트 평면은 그 바이트로 채운다(0x00·0xFF가 아니면 8픽셀 무늬). 채널 값은 머리 크기·값 크기 간격으로 읽고 절이 남아도 받는다 | **R1**(읽기. 블록 초기화 함수는 호출부가 초기화가 켜져 있을 때만 부르고, 8비트 평면에는 상위 바이트를 쓴다. 초기 알파 값 함수도 같다) + **R0**: 초기화가 켜진 색 오프스크린 431개(밉맵 단계 포함, 전체 24,589개)는 모두 채움·용지·보정 레이어의 것이었고 채널 값은 채움 색(B·G·R 순으로, `GradationFillInfo`의 첫 스톱 R·G·B를 거꾸로 놓은 값)·흰색·0이었다. 래스터 레이어는 모두 꺼져 있었다. 알파 한 평면(마스크 형식) 오프스크린은 켜진 614개가 모두 알파 0xFFFFFFFF였다. **S1의 "알파 값, 색의 값"이 맞고 S2의 RGBA 묶음 해석은 틀렸다.** 11차 개정까지 S2를 따랐지만 R0에서 쓰인 값이 0xFFFFFFFF뿐이라 출력은 같았다(7.1절) |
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
| 1비트 단색(해제 후 16,384바이트): 알파 1비트 평면(8,192바이트) 뒤에 값 1비트 평면, 행 32바이트. 색은 `Layer.MonochromeFillInfo`의 흑·백 | 9차 개정부터 읽는다: 바이트 안에서 상위 비트가 왼쪽 픽셀이고, 알파 비트 1은 255, 값 비트 0은 검정·1은 흰색인 회색(`colorMode: "gray"`)으로 펼친다 | 평면 배치는 일치(S1 04, S2 §3.2.1). 비트 순서와 값의 뜻은 두 명세가 적지 않아 **R0 실측**으로 정했다: 1비트 평면 410개에서 바이트 경계의 값 바뀜 비율이 상위 비트 우선이면 바이트 안의 1.5배, 하위 비트 우선이면 12.9배였다. 단색 레이어의 불투명 픽셀 약 1억 489만 개 가운데 90.1%가 값 0이라 선화의 검은 잉크가 0이다. `MonochromeFillInfo`는 R0에서 용지 레이어 25개에만 있었고(단색 레이어에는 없었다) 값은 모두 R·G·B 0과 마지막 값 1이었다. R1(읽기·쓰기)의 배치는 `u32 전체 길이`, `u32 판`(1), `MonochromeSetting` 절, `i32` R·G·B, `u32` 하나다. 1비트 단색 레이어의 색과 이어지는 근거가 없어 쓰지 않는다(12차 개정이 "단색 레이어의 설정"이라는 앞선 서술을 정정). **19차 개정(R1 이름 표)**: 이 정보의 객체는 CSP 내부 함수이고 RGB는 CSP 내부 함수(채움 색), 마지막 `u32`는 CSP 내부 함수(용지용 표지)다. R0의 값은 "용지용, 채움 색 검정"이고, 용지의 그리기는 채움 색 대신 렌더 오프스크린의 `InitColor`로 칠한다(17차 개정) |
| 1비트 마스크(해제 후 8,192바이트, 알파 행 32바이트): 한 평면 | 9차 개정부터 상위 비트 우선으로 0·255 값으로 펼친다 | **R0 실측만**: 두 명세는 마스크를 8비트 한 평면으로만 적었다. R0의 마스크 오프스크린 가운데 1비트가 있고(블록 2,484개), 앞선 판은 이것을 8비트로 보고 "해제 후 크기 8192가 형식의 65536와 다르다"(`clip-offscreen-stream`)로 읽지 못했다(77건) |
| 렌더 오프스크린이 알파 한 평면(마스크 형식, 8비트 또는 1비트)인 레이어 | 표현색이 그레이·모노크롬이고 검정·흰색 가운데 하나만 켜졌으면 그 색(검정 0, 흰색 255)의 회색 RGBA로 펼친다(`colorMode: "gray"`, 알파는 평면 값). 그 밖에는 형식 불일치(`clip-offscreen-format`)로 남긴다(10차 개정) | **R0 실측 규칙**: 알파 한 평면 렌더는 표현색이 그레이·모노크롬이고 하나만 켜진 레이어 21개에서만 나왔고(그레이 + 검정만은 8비트, 모노크롬은 1비트), 둘 다 켜진 레이어는 회색 평면을 따로 저장했다. 9차 개정까지는 이 15건을 읽지 못했다. **20차 개정(R1)**: CSP가 레이어의 그리기 색을 고르는 CSP 내부 함수는 레이어 컬러가 켜져 있으면(CSP 내부 함수) 그 주·보조 색을 쓰고, 아니면 표현색(CSP 내부 함수)이 그레이·모노크롬이고 검정이 꺼지고 흰색이 켜졌을 때만 흰색을 고르며 그 밖은 기본(검정)으로 둔다. 이 구현의 규칙(검정만이면 검정, 흰색만이면 흰색)과 맞는다. 레이어 컬러는 표시 색이라 `pixels`에는 쓰지 않는다(`drawColor`로 싣는다) |
| `BlockCheckSum`(12차 개정) — 블록마다 `u32le 압축 길이` + zlib 바이트의 Adler-32이고 데이터 없는 블록은 0이다(S1). 꼬리 절은 `BlockStatus` 다음 `BlockCheckSum`이고, 각 절은 이름 뒤에 `u32 머리 크기`(12, 그 칸부터 센다)·`u32 값 수`·`u32 값 크기`(4)와 값들이다 | 검사한다: 값이 0이 아닌 데이터 블록마다 계산해 다르면 CSP처럼 그 블록의 데이터를 버리고(초기 값으로 둔다) 레이어마다 `clip-block-checksum-mismatch`(경고, resource)로 알린다. `BlockStatus`가 없거나 절 모양이 맞지 않으면 검사하지 않는다(CSP도 알리지 않고 검사하지 않는다). 값은 블록 수만큼만 읽고, 검사한 바이트는 작업량에 센다 | **R0**: 데이터 블록 128,895개 모두 S1의 식과 맞았고 데이터 없는 블록 353,970개는 모두 0이었다. **R1**: 레코드 읽기가 값이 0이 아니면 zlib `adler32`로 계산해 비교하고, 다르면 데이터를 버리고 불러오기 결과에 오류 코드를 남긴다. 꼬리 절 읽기는 `BlockStatus`를 읽지 못하면 체크섬도 버린다. `BlockStatus`는 데이터 유무와 1:1이 아니었고(R0: 데이터 있음·상태 0이 13,102개, 데이터 없음·상태 1이 318,034개) CSP는 비트 0이 켜진 블록마다 따로 처리하며 체크섬이 틀린 블록에 이 비트를 켠다. 뜻은 모른다(S2의 "0이면 검사하지 않는다"는 맞다). **19차 개정(R1 이름 표)**: 비트 0이 켜진 블록이 넘어가는 함수는 블록 객체의 캐시 상태 비트(CSP 내부 함수가 보는 칸 비트 28~30)와 그 밖의 상태 칸을 지우고 수정 표시 칸(CSP 내부 함수가 보는 칸)을 고칠 뿐, 픽셀 데이터(`IsBlockExist`가 보는 칸)는 건드리지 않는다. 블록의 편집·캐시 상태로 보며 가져오기에는 쓰지 않는다 |

### 3.7 미리보기

`CanvasPreview` 한 행의 `ImageData`가 PNG(전체 레이어를 합성해 줄인 이미지)라는 것은 S1과 S2가 모두 적었다(`ImageType` 1). 구현은 PNG 서명을 확인한 뒤 바이트를 복사해 돌려주고 크기 한도를 넘으면 읽지 않는다. 바이트 길이를 먼저 묻고, 값도 한도까지만 BLOB으로 받는다(PNG는 BLOB이라 TEXT는 옮기지 않는다. 레이어 행 판 검토가 더함: 그 판까지는 길이가 TEXT에서 글자 수라 잘못된 UTF-8 TEXT가 크기 한도를 지나 셀 전체가 왔다. 길이를 바이트로 묻게 한 것은 다섯째 판 검토). 디코드는 하지 않는다. 예외(S1 08, 7차 개정이 보충): 애니메이션 파일의 미리보기에는 화면 표시용인 어니언 스킨이 들어 있을 수 있어 합성 결과와 대조하는 기준으로 쓸 수 없다.

### 3.8 텍스트 글자 묶음 (7차 개정)

텍스트 레이어와 작품 정보 레이어(`LayerType` 800)의 글자 묶음을 `ClipLayer.text`(`{ groups }`)로 읽는다(`chunked-sqlite-text.ts`). 묶음 하나는 말풍선 하나에 든 글자, 또는 말풍선 없는 글자 덩어리다. 글자를 조판하지 않는다. 22차 개정부터 CSP가 묶음마다 그려 둔 글자 이미지(레코드 50)의 캔버스 자리를 `imageOrigin`으로 싣고, 종류가 `text`인 레이어는 그 이미지들을 합성해 `pixels`로 싣는다(아래 표의 캔버스 위치·픽셀 행). S1 06은 이 장의 형식을 확인됨으로 표시했다(S1 코퍼스의 텍스트 레이어 2,401개·레코드 430,335개에서 해석→직렬화가 바이트 일치).

| 항목 | 구현 | 근거 |
| --- | --- | --- |
| 첫 묶음은 `TextLayerString`(본문, UTF-8)과 `TextLayerAttributes`(서식) | 두 칸이 NULL이고 배열에도 묶음이 없으면 묶음 0개. 두 칸이 NULL이어도 배열에 묶음이 있으면 첫 묶음 자리(`groups[0]`)를 빈 본문·서식 없음으로 채운다(묶음의 뜻이 위치로 정해지므로 작품 정보 레이어의 작가명이 작품명 자리로 올라오지 않게. 독립 검토 지적). 본문은 UTF-8로 엄격히 풀고, 안 되면 잘못된 바이트만 대체 문자로 바꾼다. TEXT로 저장된 본문도 받는다(S1 06은 CSP가 본문을 BLOB으로 써야 하고 TEXT로 쓰면 글자가 깨진다고 적었다. 받는 것은 구현의 관대한 선택) | 본문 열과 UTF-8은 일치(S1 06, S2 §6. S2는 그 절을 미검증으로 표시) |
| 둘째 묶음부터는 `TextLayerStringArray`·`TextLayerAttributesArray`에 묶음마다 `u32le 길이` + 내용 | 두 배열을 앞에서부터 짝짓는다. 짝이 없는 본문은 서식 없이, 짝이 없는 서식은 빈 본문으로 넣는다. 두 배열 모두에 묶음이 있는데 수가 다를 때만 `clip-text-group-count-mismatch` | S1만(06: 배열이 있는 133개 레이어로 확인). 작품 정보 레이어는 작품명·화수를 `TextLayerString`에, 작가명을 `TextLayerStringArray`에 둔다(S1만). 그래서 한쪽 배열만 있어도 알리지 않는다 |
| 서식은 리틀 엔디언 `u32 ID, u32 길이, 길이만큼의 바이트`의 열 | BLOB 처음부터 레코드로 읽는다. 머리나 길이가 남은 바이트를 넘으면 거기서 멈추고(`clip-text-attributes-malformed`) 앞의 레코드는 쓴다. 같은 ID가 되풀이되면 처음 것을 쓰고, 모든 레코드의 ID·길이는 `records`에 남긴다 | 레코드 틀(LE 태그·길이·값)은 일치(S1 06, S2 §2.3 실측). BLOB 전체가 레코드라는 점은 S1만이고 S2는 앞에 다른 절이 있다고 적었다(**어긋남**, 4절). **17차 개정(R1)**: CSP의 서식 해석 함수는 레코드를 ID로 하나씩 찾고, 찾기 함수는 BLOB의 처음부터 (`u32` LE ID, `u32` LE 길이, 값)을 길이만큼 건너뛰며 처음 맞는 ID를 쓴다. S1과 이 구현(같은 ID면 처음 것)이 CSP와 같다 |
| 레코드 42 = 외접 사각형 `i32 × 4`(레이어 화소. 레코드 45가 0이 아니면 그 말풍선의 중심 기준) | `bounds` `{left, top, right, bottom}` | ID·형식은 일치(S1 06, S2 §2.3 실측). 값의 순서 x0·y0·x1·y1은 S2만 적었다. 말풍선 중심 기준은 S1만 |
| 레코드 32 = 글꼴 크기 × 100(pt, u32), 45 = 말풍선 번호(u32, 1부터, 0 = 없음. 꼬리를 뺀 말풍선 객체를 목록 순서로 센다), 50 = CSP가 이 묶음을 그린 이미지의 `Offscreen.MainId`(u32, 0이면 CSP가 다시 그린다), 57 = 글꼴의 목록(`i16 글꼴 수`, 글꼴마다 `u16 길이`, UTF-8 이름, `u16 길이`, PostScript 이름. 31차 개정에서 첫 칸이 수임을 확인했다), 63 = 묶음의 폭·높이(px, `i32 × 2`), 64 = 네 모서리(1/100 px, 글자 기준점에서 잰 `i32 × 8`. 세로쓰기는 기준점이 오른쪽 위) | `fontSizePt`(값 ÷ 100), `balloonIndex`, `renderedOffscreenId`, `fontName`·`fontPostScriptName`(31차 개정부터 기본 글꼴인 레코드 31, 없으면 목록의 첫 글꼴), `size`, `cornersCentipixels`(원본 정수 그대로) | S1만(06, 모두 확인됨) |
| 레코드 11(범위별 글꼴 크기)은 추측, `TextLayerAddAttributesV01`은 미해독, `TextLayerType`·`TextLayerVersion`·`TextLayerAttributesVersion`은 값의 뜻이 미해명 | 31차 개정부터 레코드 11을 포함한 서식 레코드를 `format`으로 푼다(아래 "글자의 서식 레코드"). 풀지 않는 레코드는 ID·길이만 남긴다. 나머지 열은 읽지 않는다 | S1만(06의 확신 표시를 따랐다). **24·25차 개정(R1·R0)**: `TextLayerAddAttributesV01`은 묶음마다 `u32 길이` + 같은 형식의 레코드이고 CSP가 마지막에 표지 1로 다시 적용한다(아래 서식 적용 순서 행). `TextLayerType`은 R0에서 0 = 말풍선 목록이 없는 텍스트(그리기 종류 40), 1 = 말풍선 레이어(11), 2 = 작품 정보(`LayerType` 800, 40)였다. CSP 내부 함수는 `TextLayerVersion`이 0x1009001(16814081)이 아니면 레이어에 임시 표지(`CSP 내부 함수(2, 1)`)를 세운다. R0는 NULL 또는 16814081이었다 |
| 레코드 길이 | 길이가 정해진 레코드(32·45·50은 4, 42는 16, 63은 8, 64는 32바이트)는 길이가 다르면 그 값만 null로 두고 `clip-text-record-length-unexpected`. 57은 안쪽 길이 필드가 레코드 밖을 가리킬 때만 null이다(뒤에 남은 바이트는 따지지 않는다) | 길이는 S1의 형식 서술에서 계산했다(가정). **R0(16차 개정)**: 서식 BLOB 70개에서 32·45·50은 4, 42는 16, 63은 8, 64는 32바이트로 모두 같았고, 57은 18~68바이트였다 |
| 캔버스 위치 | **22차 개정**: `imageOrigin`(글자 이미지의 왼쪽 위) = 말풍선 중심 + 레코드 42의 왼쪽 위 + `LayerOffset`. 말풍선 중심은 레코드 45번째 말풍선 객체(꼬리를 빼고 목록 순서로 센다. 꼬리는 말풍선 플래그 0x1로 가린다. 29차 개정까지는 값이 0x111·0x311인지로 가렸다)의 외접 사각형 중심 `((l + r) >> 1, (t + b) >> 1)`(내림)이고, 번호가 0이면 (0, 0), 번호에 맞는 객체가 없으면 CSP처럼 (0, 0)으로 놓고 `clip-text-balloon-missing`(경고)으로 알린다. **23차 개정**: 회전·기울기·뒤집기가 있으면 round(모서리 0) + floor(캐시 외접의 왼쪽 위)만큼 더 옮긴다(아래 행). **24차 개정**: 정렬 오프셋(레코드 53이 1)도 더한다(아래 행) | S1(06: 2파일 14묶음에서 미리보기와 ±2 px) + **R1**: 말풍선 레이어는 CSP 내부 함수가 묶음 i마다 `GetBalloonIndex(i)`(레코드 45 − 1)번째 비꼬리 객체(CSP 내부 함수: 본 말풍선이 자기가 아닌 객체)의 사각형 중심(산술 시프트)을 `GetFrameOffset(i)`(레코드 42의 왼쪽 위, CSP 내부 함수)에 더하고 CSP 내부 함수를 빼서 CSP 내부 함수에 넘긴다. 말풍선 없는 텍스트 레이어(CSP 내부 함수)는 중심이 없다. 묶음 그리기는 캐시를 CSP 내부 함수(보통 합성, 불투명도 256)로 (자리 + 변환한 모서리 0 + 정렬 오프셋 − 캐시 그리기 오프셋)에 놓는다. 회전·기울기·뒤집기·정렬이 없으면 뒤의 셋은 0이다 + **R0**: 저장된 렌더에 그림이 있는 텍스트 레이어 4개(모두 말풍선 1번)에서 글자 캐시의 진한 픽셀 표본이 이 자리에서 100% 맞았다 |
| 변환이 있는 묶음의 자리(23차 개정) | 모서리 0 = 단위 행렬에서 틀 중심(레코드 42 크기의 절반)을 빼고 뒤집기 부호(61·62)를 곱한 뒤, 기울기 [[1, tan x], [tan y, 1]](59·60. 판이 1002보다 크고 66이 1이면 건너뜀)와 회전 [[cos, −sin], [sin, cos]](58)을 앞에서 곱하고 중심을 더한 행렬의 이동 칸. 0.50000001 규칙으로 반올림한다. 캐시 외접 = 뒤집기 부호만 둔 행렬에 같은 기울기·회전을 곱해 (0, 0, 레코드 63의 폭·높이)를 옮긴 외접(왼쪽 위는 내림, 비면 0). 자리 = 22차의 자리 + round(모서리 0) + floor(외접 왼쪽 위). 변환이 없으면 더하는 값은 정확히 0이다 | **R1**: CSP 내부 함수, 모서리((i·w, j·h)를 행렬로 옮겨 둔다), CSP 내부 함수(sincos), CSP 내부 함수(tan 둘), CSP 내부 함수(왼쪽·위 floor, 오른쪽·아래 ceil, 비면 0). 덧셈·곱셈의 묶음도 명령 순서대로 옮겼다. **R0**: 변환이 있는 캐시 3종의 크기는 레코드 63의 사각형을 같은 행렬로 옮긴 외접의 정수 사각형과 같았다(72x26을 −12.9도 → 76x43, 130x42를 −9.7도 → 136x64, 758x273을 가로 −27.3도 기울이고 −0.3도 → 898x278). 저장된 렌더가 없어 자리는 미리보기(캔버스의 1/2·1/4)와 대조했다(7.1절) |
| 레코드 33·49·53~55·58~62·66 | `layout`: 렌더러 판(49), 정렬 오프셋(53이 1)과 그 방식(55, 없으면 0)·세로쓰기(33의 비트 0x10. 둘 다 24차 개정), 배경(54의 첫 값), 회전(58: 값 / 10 − 180도), 가로·세로 기울기(59·60: 값 / 10 − 90도), 좌우·상하 뒤집기(61·62), 새 배치(66이 1). 레코드가 없으면 변환 없음 | **R1**(22차 개정): 서식 처리 함수가 CSP 내부 함수의 칸에 넣는 값과 길이(54는 20바이트, 나머지 4바이트). 판이 1002보다 크고 66이 1이면 CSP는 기울기와 정렬 오프셋을 쓰지 않는다(CSP 내부 함수). 24차 개정: 55는 정렬 방식 칸, 33은 CSP 내부 함수가 값 그대로 글꼴 스타일에 넣는다. R0 127묶음: 판 1000, 53·54·55 0, 뒤집기 없음, 회전 0이 아닌 묶음 5개(1671·1703·1797), 가로 기울기 0이 아닌 묶음 1개(627), 33은 0이 120·1이 3·16(세로쓰기)이 4묶음 |
| 정렬 오프셋(24차 개정) | 레코드 53이 1이고 새 배치가 아니면(판이 1002 이하이거나 66이 1이 아님) 자리에 더한다. 틀 꼭짓점 C(레코드 42 크기의 (0, 0)·(w, 0)·(0, h)·(w, h)를 위 행의 행렬로 옮긴 점, 번호 0~3)와 글자 꼭짓점 T(레코드 64 ÷ 100: 왼쪽 위·오른쪽 위·오른쪽 아래·왼쪽 아래)로 여유를 잰다. 세로쓰기는 (C1 − C0) − (T1 − T0)를 방식(레코드 55) 0이면 전부·1이면 절반, 가로쓰기는 (C3 − C1) − (T2 − T1)을 방식 2면 전부·1이면 절반 옮기고 그 밖의 방식은 0이다(가로쓰기의 위·가운데·아래, 세로쓰기의 오른쪽·가운데·왼쪽 맞춤에 해당한다). 칸마다 0.50000001 규칙으로 반올림한다. 레코드 64가 없으면 네 점을 (0, 0)으로 본다 | **R1**: CSP 내부 함수(판이 1003 이상이고 66 칸이 0이 아니면 0, 53 칸이 1이 아니면 0, 55 칸과 CSP 내부 함수(글꼴 객체의 CSP 내부 함수 비트 4)로 갈래를 고른다), 상수 0.5와 ±0.50000001, 꼭짓점 배열 칸(번호 j·2 + i), 레코드 64(100.0으로 나눔), 생성자의 기본값(53·55·66 칸 0, 글꼴 스타일 0, 꼭짓점 배열 0). 묶음 그리기가 round(모서리 0) 다음에 더한다. **R0**: 53·55가 모두 0이라 정렬 오프셋은 확인하지 못했다. 레코드 64는 가로쓰기에서 왼쪽 위 점이 (0, 7~16) 근처, 세로쓰기에서 기준점이 오른쪽 위(x가 −폭~0)였고, 돌린 묶음은 돌린 좌표로 저장돼 C와 같은 공간이었다. 변환 없는 116묶음 모두 틀과 글자 범위가 같아 여유가 0이었다 |
| 서식 적용 순서(24차 개정, R1) | 이 코덱은 공통 칸과 배열 칸의 서식만 읽는다. CSP는 `TextLayerAddAttributesV01`(묶음마다 `u32 길이` + 같은 형식의 레코드)을 마지막에 한 번 더 적용하는데, R0에서 이 열은 20개 파일에 있고 19개에 값이 있었으며, 127묶음 모두 배치 레코드(42·45·49·50·53~55·58~64·66)가 본 서식과 바이트까지 같았다 | **R1**: CSP 내부 함수는 `TextLayerAttributes`(묶음 0)와 `TextLayerAttributesArray`(묶음 1부터)를 표지 0으로, `TextLayerAddAttributesV01`(묶음 수가 같을 때)을 표지 1로 CSP 내부 함수에 넘긴다(열 이름 객체는 정적 초기화에서 이었다). 레코드는 파일 순서가 아니라 CSP가 정한 ID 순서로 적용된다(… 42 … 53·55·52·54·56 → 49(판 올림: 판 1002 이하이면 66 칸을 0으로) → 50 … 58~62(꼭짓점 다시 계산) → 63 → 64 → 66 …). 그래서 꼭짓점은 66을 적용하기 전에 계산되지만, 두 번째 적용(표지 1)은 첫 적용의 66을 보므로 최종 66으로 판단하는 이 코덱과 같아진다. 두 번째 적용이 없는 파일에서 판이 1003 이상이고 66이 1이며 기울기가 있는 묶음은 모서리 0에 기울기가 들어간다(R0에 없어 반영하지 않았다) |
| 픽셀(22차 개정) | 종류가 `text`인 레이어는 묶음 순서대로 레코드 50의 오프스크린을 풀어(색·회색) 자리에 보통 합성으로 겹치고, 그 외접 사각형을 `extent`·`pixels`로 싣는다. 말풍선 모양과 글자 뒤 배경(54)은 그리지 않고, 저장된 렌더 픽셀은 읽지 않는다. 작품 정보 레이어는 그리지 않는다. 묶음 하나를 풀지 못하면 `unsupported`(`clip-text-image-unreachable`·`clip-offscreen-*`)로 알리고 나머지는 놓는다. 이미지가 없는 묶음(레코드 50이 없거나 0)은 `clip-text-image-absent`. 놓지 못한 까닭은 픽셀을 풀 때만 알린다 | **R1**(위) + **R0**: 레코드 50은 127묶음 모두 블록 데이터가 있는 오프스크린을 가리켰고(색 103, 회색 24), 크기는 레코드 63 + 1이었으며(변환이 있는 묶음은 위 행의 외접 정수 사각형) 불투명 픽셀은 모두 검정이었다(글자색이 캐시에 칠해져 있다) |

**읽는 방법과 한도.** 대상은 종류가 `text`·`story-info`인 레이어다. `Layer`에 있는 텍스트 열만 요청하고(없는 열은 null, 넷 다 없으면 조회하지 않는다) 레이어 16개씩 묶어 묻고, 묶음의 행을 다 푼 뒤 다음 묶음을 묻기 전에 버린다. 칸마다 판독기에 `칸 한도 + 1`을 요청해 넘친 칸을 길이로 알아챈다(5.3절의 `CLIP_TEXT_LIMITS`). 본문 칸이 한도를 넘으면 앞부분만 읽고(끝에서 끊긴 글자는 버린다) `textTruncated`를 세운다. 서식·배열 칸이 한도를 넘거나 BLOB이 아니면 그 칸을 읽지 않는다. 레이어당 묶음 수(첫 묶음 자리 포함)와 묶음당 레코드 수의 한도를 넘는 것도 읽지 않는다. 문서 전체의 글자 수, 레코드 수, 묶음 수(빈 묶음도 센다) 가운데 하나가 `CLIP_TEXT_DOCUMENT_LIMITS`를 넘으면 그 레이어까지 읽고 멈추며, 그 레이어의 경로와 함께 한 번 알린다(뒤의 레이어는 `text`가 null). 레이어는 결과 배열 순서로 읽는다. 7차 개정 병합본은 16개 묶음 안을 `MainId` 순서로 읽어, 멈춘 레이어보다 배열에서 앞의 레이어가 null일 수 있었다(병합 뒤 검토가 정정). 묶음 수·레코드 수 한도는 길이와 내용이 다 있는 묶음·레코드에만 적용하므로, 한도 뒤의 망가진 꼬리는 한도가 아니라 형식 진단(`clip-text-array-malformed`·`clip-text-attributes-malformed`)으로 알린다. 칸은 레이어 속성을 읽은 행에서 그 행의 행 ID(`_PW_ID`)로 읽고 돌아온 행의 `MainId`·행 ID·캔버스를 그 행과 견주므로, 행 ID가 행 ID 별칭인 표(S1 목록의 모든 `.clip`)에서는 되풀이된 `MainId` 행이나 다른 캔버스의 행이 칸 조회에 들지 않는다(`Layer`에 `_PW_ID`가 없는 표와 행 ID가 되풀이된 표에서 읽는 방법과 알리는 경우는 5.2절). 서식·배열 칸이 TEXT면 판독기가 내용을 옮기지 않는다(`textLimit` 0, 5.2절). 문서 글자 수에는 본문과 함께 글꼴 이름(레코드 57의 두 이름)도 센다(수정분 검토: 이름은 어느 문서 한도에도 세지 않아 입력 크기로만 묶였다).

**진단.** 한도 때문에 생긴 진단(`clip-text-truncated` `clip-text-groups-exceeded` `clip-text-records-exceeded` `clip-text-spans-exceeded` `clip-text-cell-oversized` `clip-text-document-limit`)은 파일이 틀렸다는 뜻이 아니므로 `unsupported`(resource)로, 형식 진단(`clip-text-cell-type-unexpected` `clip-text-array-malformed` `clip-text-attributes-malformed` `clip-text-record-length-unexpected` `clip-text-group-count-mismatch`)은 `warnings`(semantic)로 레이어 경로와 함께 보낸다. 묶음당 레코드 한도는 7차 개정 초안이 형식 진단(`clip-text-attributes-malformed`)으로 `warnings`에 보냈는데, 독립 검토 지적으로 전용 코드 `clip-text-records-exceeded`(resource)로 바꿨다. 판독기가 실패하면 `clip-text-unreadable` 경고만 남기고 그때까지 읽은 묶음으로 가져오기를 계속한다(남은 레이어의 `text`는 null, 중단 신호는 그대로 던진다). `.clip` 사전 점검 변환기(`buildPreflightInputFromClipLayers`)는 묶음의 글꼴 이름을 중복 없이 처음 나온 순서로 `fontFamily`·`fontFamilies`에 넘긴다(PostScript 이름은 같은 글꼴의 다른 이름이라 넣지 않는다).

#### 글자의 서식 레코드 (31차 개정)

글자 색·굵기·정렬·줄 간격과 구간마다의 서식을 묶음의 `format`에 싣는다(`chunked-sqlite-text-format.ts`). 레코드의 뜻은 R1에서 확인했고 R0의 127묶음에서 값을 모두 읽어 따로 만든 계산과 같음을 보았다.

| 레코드 | 뜻 | 읽는가 |
| --- | --- | --- |
| 11 · 17 | 구간마다의 글꼴(굵게·기울임·색·크기·이름) · 섞어 쓰는 글꼴 | 11 |
| 12 · 13 · 14 | 구간마다의 정렬 · 줄 간격 · 글자 간격 | 읽는다 |
| 16 · 18 · 20 | 구간마다의 밑줄 · 윤곽선 · 취소선 | 읽는다 |
| 19 · 15 | 루비 · 옛 루비 | 19 |
| 26 · 28 | 구간마다의 글자 폭과 높이의 비율 · 세로쓰기 안의 가로쓰기 | 읽는다 |
| 21~25 · 27 · 29 · 30 · 65 | 링크 · 책갈피 · 그림 · 반전 · 문단 · 자간 좁힘 · 표준 합자 · 문맥 대체 · 커닝(구간마다) | ID와 길이만 |
| 31 · 57 | 기본 글꼴의 이름(UTF-8) · 묶음에 쓰인 글꼴의 목록 | 읽는다 |
| 32 · 33 | 글꼴 크기 × 100(pt) · 모양 비트(0x1 굵게, 0x2 기울임, 0x4 밑줄, 0x8 취소선, 0x10 세로쓰기) | 읽는다 |
| 34 | 글자 색 `u32` × 3(맨 위 바이트) | 읽는다 |
| 35 · 37 | 기본 정렬 · 기본 줄 간격 × 100(pt) | 읽는다 |
| 56 | 글자 테두리 | 읽는다 |
| 10 · 39 · 44 · 46 · 47 · 48 · 51 · 52 · 67~74 | 본문 · 선택 범위 · 1pt의 화소 수 × 1000 · 세로 안 가로의 자릿수 · 루비의 모양 · 안티에일리어싱 종류 · 식별자 · 반각 대체 · 원형 배치 등 | ID와 길이만 |

**구간 레코드의 배치(리틀 엔디언).** `i32 구간 수` 뒤에 구간마다 `i32 시작, i32 길이, i32 크기`가 오고, 크기가 0이 아니면 값이 온다. 시작과 길이는 본문의 UTF-16 단위다(줄바꿈 CRLF는 둘). 크기 칸은 CSP가 메모리에 두는 크기라 저장된 바이트 수와 다를 수 있어, 판독기는 값의 구조로 끝을 찾는다.

- 글꼴: `u16 표지`, `u16` R·G·B, `f64 크기`, `i16 이름 길이`, 이름(UTF-16LE). 표지는 0x1 굵게, 0x2 기울임, 0x100 자기 색을 쓴다(없으면 기본 색), 0x200 크기가 기본 크기의 퍼센트다(없으면 pt, 0이면 기본 크기), 0x400 크기를 쓰지 않는다, 0x800 이름을 쓰지 않는다. 굵게와 기울임은 구간이 정하고 기본 모양을 이어받지 않는다. 빈 이름은 기본 글꼴이다.
- 정렬·밑줄·취소선·윤곽선·세로 안 가로: `i16`. 정렬은 0 왼쪽(세로쓰기는 위), 1 오른쪽(아래), 2 가운데이고 줄이 시작하는 자리의 구간을 따른다.
- 줄 간격: `i16 종류`, `f64 간격(pt)`, `f64 퍼센트`. 종류 0이면 줄의 원래 높이에 간격을 더하고, 1이면 줄 높이 × (퍼센트 − 100) ÷ 100을 더한다. 첫 줄에는 더하지 않는다. 종류는 글 전체에서 첫 글자의 구간을 따른다.
- 글자 간격 `f64`, 폭과 높이의 비율 `f64` × 2(퍼센트), 루비는 `i16` 일곱(여섯째가 읽는 글자의 길이, 일곱째가 글꼴 이름의 길이) 뒤에 두 문자열이다.
- 밑줄과 취소선은 글자를 덮는 구간이 정하고, 구간이 없을 때만 레코드 33의 비트를 본다.

**글꼴 목록(57).** `i16 글꼴 수` 뒤에 글꼴마다 이름과 PostScript 이름이 온다. 이름순이라 첫 글꼴이 기본 글꼴이 아닐 수 있다. 기본 글꼴은 31이다. 앞선 판은 첫 `u16`을 뜻 모를 값으로 두고 첫 글꼴을 기본으로 보아 2묶음에서 틀렸고, 빈 목록 3묶음에서 이름을 null로 두고 길이 경고를 잘못 냈다.

**테두리(56).** 20바이트면 켜짐, 굵기 × 1000, R, G, B이고 단위는 px다. 24바이트면 굵기 뒤에 단위 번호(캔버스 단위와 같은 번호)가 더 있다. 선을 글자의 바깥에 긋는지 가운데에 긋는지는 분석하지 않았고 R0에는 켜진 테두리가 없다.

**R0의 값.** 모양은 보통 120, 굵게 3, 세로쓰기 4묶음이고 색은 검정 124, 흰색 3이다. 기본 정렬은 가운데 114, 왼쪽 13이다. 줄 간격은 간격 1pt 62, 퍼센트 120% 61, 130% 4, 그 밖의 간격 4구간이다. 글꼴 이름은 다섯 가지다. 글자 간격·루비·세로 안 가로의 구간과 켜진 밑줄·취소선·윤곽선은 없다. 구간의 끝은 585개 가운데 575개가 본문의 끝과 같고 10개(정렬과 줄 간격)는 5~13단위 넘어간다. 쓰는 쪽은 본문의 끝에서 잘라야 한다.

**CSP가 글자를 놓는 자리(R0에서 잰 것, 121묶음).** 앱의 변환기가 다른 글꼴로 같은 자리에 놓을 때 쓴다.

- 그림의 높이는 (줄 수 − 1) × 줄 간격 + 1.05 × 줄의 원래 높이와 1% 안에서 맞는다. 끝의 빈 줄은 세지 않는다. 가장 많이 쓰인 글꼴의 줄 높이는 글꼴 크기와 거의 같다.
- 가운데로 맞출 때 줄 끝의 빈칸도 폭에 센다(빈칸이 있는 83묶음에서 잉크의 가운데가 글꼴 크기의 0.22배 왼쪽에 있다).
- 첫 줄의 잉크 위에는 글꼴 크기의 0.02배, 마지막 줄의 잉크 아래에는 0.26배가 비어 있다.
- 회전이나 기울기가 있는 묶음에서 레코드 63은 돌리기 전의 크기이고, 가운데는 놓인 그림의 외접 사각형의 가운데다.

구간 서식은 묶음마다 4,096개까지 읽는다(`CLIP_TEXT_LIMITS.maxSpansPerGroup`, 넘으면 `clip-text-spans-exceeded`). `TextLayerAddAttributesV01`의 서식은 읽지 않는다. R0의 70개 레이어에서 이 열에만 있는 값은 없었다.

### 3.9 벡터 목록 (7차 개정, 30차 개정에서 다시 맞춤)

레이어의 벡터 목록을 `ClipLayer.vector`(`{ vectorType, source, lists, listsTruncated }`)로 읽는다(`chunked-sqlite-vector.ts`). 벡터 레이어의 획뿐 아니라 텍스트 레이어의 말풍선·꼬리, 컷 틀 폴더의 칸 모양도 여기 든다(S1 05·03). 판독기는 획을 그리지 않는다(S1 05는 CSP의 브러시 엔진이 공개되지 않아 그리기는 근사라고 적었다). 31차 개정은 그리는 식을 함수로 옮겨 이 절 끝에 적었다. S1 05는 형식을 확인됨으로 표시했다(S1 코퍼스의 객체 1,171,055개·점 11,096,846개에서 해석→직렬화가 바이트 일치).

30차 개정은 CSP 5.1.5가 레이어 행에서 목록을 찾는 코드, 객체를 쓰고 읽는 코드, 그릴 때 플래그와 칸을 쓰는 코드를 정적 분석해(R1) 이 절을 다시 맞췄다. 분석이 낸 주장마다 역어셈블리를 다시 읽는 검증을 따로 거쳤고, 일부만 맞은 주장은 고친 내용으로 적었다. R0 26개는 이 구현의 결과와 따로 만든 계산을 견줘 확인했다(7.1절).

| 항목 | 구현 | 근거 |
| --- | --- | --- |
| 벡터를 읽는 레이어(30차 개정): `Layer.VectorNormalType`이 NULL이 아니고, 연결 열 셋(`VectorNormalStrokeIndex`·`VectorNormalFillIndex`·`VectorNormalBalloonIndex`)과 옛 BLOB 목록 열 셋(`VectorNormalStroke`·`VectorNormalFill`·`VectorNormalBalloon`) 가운데 하나라도 NULL이 아닌 레이어 | 이 조건을 갖춘 레이어(코드의 이름은 벡터 관리자)만 `vector`가 있다. `VectorNormalType`의 값은 `vectorType`(부호 있는 32비트)에 싣는다. 조건을 갖추지 못했는데 `VectorObjectList`에 행이 있는 레이어는 `vector`가 null이고, 그 수를 `clip-vector-type-missing`으로 한 번 알린다 | **R1**: CSP는 `VectorNormalType`이 NULL인지만 보고 값은 견주지 않는다. 캔버스에 브러시 관리자가 없을 때도 레이어의 벡터를 읽지 않는데, 판독기는 그 조건을 보지 않는다(3.13·8절). R0: 이 열들이 있는 17개 파일의 레이어 행 가운데 288개가 조건을 갖췄고, 1,088개는 `VectorNormalType`과 연결 열이 모두 NULL이었다. 값과 목록의 짝은 0과 획 208, 0과 목록 없음(연결 열이 셋 다 0) 4, 1과 말풍선 52, 2와 획 3, 3과 말풍선 21이었다 |
| 연결 열로 찾기: 연결 열 가운데 하나라도 NULL이 아니면(0이어도) 이 길이다. 값은 부호 없는 32비트이고 0은 목록 없음이다. 0이 아닌 열마다 `VectorObjectList`에서 `MainId` = 그 값, `CanvasId` = 캔버스의 `MainId`, `LayerId` = 레이어의 `MainId`인 행 하나가 목록 하나다 | `source`는 `index`다. 목록의 `role`(`stroke`·`fill`·`balloon`)은 가리킨 열이 정하고, 순서는 획·채움·말풍선이다. 같은 열쇠의 행이 여럿이면 행 ID 순서로 처음 행을 쓴다. 맞는 행이 없으면 그 목록이 없고, 그 수를 `clip-vector-list-missing`으로 묶어 알린다. 연결 열이 가리키지 않는 행은 읽지 않는다. `MainId`·`CanvasId`·`LayerId` 열이 모자라면 `clip-vector-list-columns-missing`으로 알리고 목록 없이 읽으며, `VectorData` 열이 없으면 같은 코드로 알리고 빈 목록으로 읽는다 | 연결 열이 `VectorObjectList.MainId`를 가리킨다는 점은 S1(05, 스키마 목록 확인됨). **30차 개정(R1)**: CSP는 정렬 없이 한 행만 청한다(판독기는 행 ID 순서로 본다). 표를 훑어 나머지 행을 읽는 코드는 없다. 29차 개정까지는 `LayerId`가 맞는 행을 모두 `MainId` 순으로 읽고, 어느 열도 가리키지 않는 목록을 `other`로 실었다. R0: 284행 모두 열쇠가 겹치지 않았고, 모두 연결 열이 가리켰다(획 211, 말풍선 73, 채움 0) |
| 옛 BLOB 목록 열(30차 개정): 연결 열이 모두 NULL이거나 없으면 접미사 없는 옛 열 셋의 칸이 목록 데이터다 | `source`는 `columns`다. 늘 목록 셋을 만들고(`id`는 null) 없거나 NULL이거나 빈 칸은 빈 목록이다. 칸의 뜻은 `VectorData`와 같다(아래 행). 칸의 내용은 레이어 하나씩 따로 읽는다(5.2절). `LayerType` 0에 이 길의 목록만 있는 레이어도 벡터로 판정한다(3.3절) | **R1**. 열의 이름은 S1 스키마 목록에도 있다. R0에는 이 열이 있는 파일이 없어 실파일로 확인하지 못했다 |
| 목록 데이터 칸(`VectorData`와 옛 BLOB 열) | 40바이트 BLOB은 외부 청크의 ID다. `Offscreen.BlockData`와 같은 방식으로 풀어 컨테이너의 외부 블록과 소문자로 맞춘다(3.1절). 글자 칸도 외부 ID로 읽는다. 그 밖의 BLOB은 칸의 바이트가 그대로 목록 데이터다(인라인, 30차 개정. 한도는 5.3절). NULL·빈 값이면 조용히 빈 목록, 수면 `clip-vector-data-invalid`다. 외부 블록이 없으면 컨테이너를 끝까지 읽었을 때만(3.1절과 같은 조건) 저장된 데이터가 없는 것으로 보고 `clip-vector-external-absent`, 아니면 판정할 수 없어 `clip-vector-external-missing`이다 | 외부 ID라는 점은 일치(S1 01·05, S2 §2.1). 없음 = 데이터 없음은 3.1절과 같은 근거(S1 01, S2 §2.1). **30차 개정(R1)**: CSP는 정확히 40바이트이고 `extrnlid`로 시작하며 그 표와 열이 파일의 외부 열 목록(`ExternalTableAndColumnName`)에 있는 BLOB만 외부 데이터로 바꾸고, 나머지 BLOB은 칸의 바이트로 목록을 만든다(1 MiB를 넘는 칸도 나눠 읽어 다 받는다). 40바이트로는 객체 하나(머리 72 이상)도 담을 수 없어 판독기는 길이만 본다. 행을 찾으면 칸이 비어도 빈 목록을 만든다. 외부 데이터로 알아본 참조를 불러오지 못하면 CSP는 빈 목록으로 두지 않고 문서 열기를 멈춘다(판독기는 알리고 계속 읽는다). 글자 칸을 CSP가 어떻게 받는지는 확인하지 않았다. R0: 284행 모두 `extrnlid`로 시작하는 40바이트 BLOB이고 외부 블록이 모두 있었다 |
| 데이터의 시작: S1 05는 `VectorData`가 `u32 0, u32 객체 길이의 합`으로 시작한다고, S1 04는 픽셀 블록 영역이 `u64 남은 길이`로 시작한다고, S2 §1.4는 `CHNKExta` 머리에 `u64 데이터 길이`가 있다고 적었다 | 셋을 같은 8바이트로 보아(컨테이너 문서 H4) 컨테이너 파서가 이미 뗀 뒤의 데이터를 첫 객체부터 읽는다. 8바이트가 남아 있는 입력(첫 u32가 0이고 둘째 u32가 정확히 나머지 길이)도 받는다. 머리 크기는 0일 수 없어 두 경우가 헷갈리지 않는다 | 같은 필드라는 판단은 세 서술을 맞춘 해석 |
| 객체의 공통 머리(빅엔디언): +0 머리 크기, +4 공통 머리 크기, +8 점 크기, +12 점 공통 크기, +16 점 수(다섯 다 i32), +20 플래그(u32), +24 외접 사각형 `i32 × 4`(레이어 화소), +40 주 색·+52 보조 색(R·G·B 각 u32의 상위 8비트), +64 불투명도(f64), 공통 머리가 72보다 크면 +72 다시 계산 표지(u32). 종류별 칸은 객체 시작 + 공통 머리 크기에, 첫 점은 객체 시작 + 머리 크기에 있다. 다음 객체는 머리 크기 + 점 수 × 점 크기만큼 뒤다 | 크기 넷을 `headerSize`·`commonSize`·`pointSize`·`commonPointSize`에 싣고 그 크기가 정하는 자리에서 읽는다. +72는 `redraw`에 싣고 공통 머리가 72면 null이다. 칸이 겹치거나 앞으로 나아가지 않는 크기면 그 객체에서 멈추고(`clip-vector-header-unexpected`, 표 아래) 앞의 객체는 쓴다. 바이트가 모자라면 `clip-vector-data-truncated`다 | 배치는 S1(05)이 먼저 적었다. S1이 늘 72와 88이라고 적은 +4와 +12가 공통 머리 크기와 점 공통 크기다. **30차 개정(R1)**: CSP 5.1.5는 공통 머리를 76으로 쓰고, 점이 없는 객체에는 점 크기와 점 공통 크기를 0으로 쓴다. 크기를 검사하는 코드는 없다. +72가 0이 아니면 CSP는 점에 저장된 찍기 상태(+76·+80·+84)를 버리고 시드부터 모든 구간을 다시 계산한 뒤 0으로 돌린다. R0의 객체 77,581개는 모두 공통 머리가 72였고 점이 없는 객체는 없었다. 앞 네 값 (88, 72, 점 크기, 88)은 S2 §6도 적었지만 머리 88만 알고 미검증이다(4절). 27차 개정(R1·R0): 객체 불투명도와 획 불투명도가 모두 +64의 f64이고 R0는 모두 1이었다 |
| 종류별 칸(30차 개정). 획 16바이트: `BrushStyle.MainId`(u32), 브러시 크기(f64, 반지름 px), 난수 시드(u32). 채움 4바이트: `FillStyle.MainId`(u32). 말풍선 24바이트: 말풍선 플래그(u32), 테두리의 `BrushStyle.MainId`(u32), 안쪽의 `FillStyle.MainId`(u32), 테두리 크기(f64, 반지름 px), 난수 시드(u32) | 객체의 종류(`kind`)는 목록의 `role`이다. 칸은 `brushStyleId`·`brushSize`·`fillStyleId`·`lineSize`·`balloonFlags`·`seed`에 싣고, 그 종류에 없는 칸은 null이다. 브러시 설정 번호가 가리키는 설정은 가져오기의 `vectorBrushStyles`로 읽는다(28차 개정, 3.13절. 번호 0은 설정 없음으로 본다: 사슬의 끝 표지가 0이다). 채움 설정 표는 읽지 않는다(8절). 29차 개정까지의 `shapeType`은 `balloonFlags`로, `shapeBrushStyleIds`의 둘은 `brushStyleId`와 `fillStyleId`로 바꿨다 | **R1·R0**: CSP는 목록마다 정해진 종류의 객체를 만들고 칸을 읽는다. 머리로 종류를 가리지 않는다. 머리 크기는 공통 머리 72에서 획 88·채움 76·말풍선 96, 76에서 획 92·채움 80·말풍선 100이다. 그래서 S1 05가 확인됨으로 적은 88(자유 곡선)과 96(도형)은 공통 머리 72의 획과 말풍선이고, 추측으로 적은 76과 92는 공통 머리 72의 채움과 76의 획이다. 96의 +72에 적은 도형 종류는 말풍선 플래그의 조합이다(아래 행). 96의 +80은 S1과 28차 개정이 둘째 브러시 설정으로 보았지만 채움 설정이다(29차 개정. R0에서 0이 아닌 값 17개가 모두 그 캔버스의 `FillStyle` 행이었다). 시드는 객체를 만든 순간의 밀리초 틱이고, 복사한 객체는 같은 시드를 가진다. R0: 획 77,325개 가운데 76,795개(99.3%)에서 시드가 첫 점의 난수 상태와 같았다 |
| 말풍선 플래그(30차 개정): 0x1 꼬리, 0x2 앞 말풍선과 함께 고르고 옮김, 0x10 테두리를 그림, 0x40 안쪽을 채우지 않음, 0x100 겹친 말풍선 합쳐 보이기, 0x200 자기 채움 설정, 0x400 컷 틀, 0x1000 맞춤 끄기 | `balloonFlags`에 그대로 싣고 비트 이름은 `CLIP_VECTOR_BALLOON_FLAG`에 둔다. 글자 묶음의 말풍선 번호는 꼬리(0x1)를 빼고 센다(3.8절). 앱의 변환기는 컷 틀을 0x400으로 가린다(29차 개정까지는 값이 0x410일 때만이었다) | **R1**: 꼬리의 주 말풍선은 목록에서 그 앞의 가장 가까운, 0x1이 없는 객체다. 테두리의 색·크기·브러시는 주 말풍선의 것을 쓴다. 0x100은 테두리의 찍기 가운데 같은 목록의 다른 닫힌 모양 안에 드는 것을 숨긴다(0x200은 이 판정을 뒤집는다). 0x400은 뒤의 컷 틀 안에 드는 앞 객체의 찍기를 숨긴다(앞 객체에 0x100이 없을 때). 말풍선 도구는 0x120(채움만)·0x170(선만)·0x130(둘 다), 꼬리 도구는 0x111, 컷 틀은 0x410을 만든다. 0x20은 도구가 붙이지만 시험하는 명령을 찾지 못했다. **31차 개정(R1)**: 테두리는 주 말풍선에 0x10이 있을 때만 긋고, 안쪽은 0x40이 없을 때 칠한다. 0x400은 차례로 이어진 뒤의 컷 틀에만 걸린다. R0의 말풍선 객체 256개는 0x130 156, 0x111 36, 0x410 34, 0x10 22, 0x1410 8개였다 |
| 점(빅엔디언): +0 x·+8 y(f64), +16 구간 외접 사각형(i32 × 4), +32 플래그, +36 필압(f32). +40~+87은 아래 행(27차 개정. 7차 개정까지는 "뒤의 f32 12개는 추측"으로 적었다). 점 시작 + 점 공통 크기(88)부터는 꼬리다: 2차 베지에는 좌표쌍(f64 x·y) 하나, 3차 베지에는 둘 | x·y·플래그·필압을 열마다 타입 배열 하나(`Float64Array`·`Uint32Array`·`Float32Array`)로 읽고, 꼬리의 좌표쌍을 `points.controls`(`Float64Array`, 점마다 실수 둘 또는 넷)에 싣는다(18차 개정). 담긴 수는 점 크기가 아니라 곡선 종류가 정한다(30차 개정). 다음 점은 점 크기만큼 건너뛴 곳에서 읽는다 | 앞 40바이트는 S1만. **18차 개정(R1·R0)**: 덧붙은 좌표쌍은 점 i에서 다음 점(닫힌 모양의 마지막 점이면 첫 점)으로 가는 구간의 베지에 조종점이다. CSP의 구간 계산 함수는 2차 베지에면 구간에서 조종점 하나를, 3차면 둘(0번·1번)을 꺼내 쓴다. R0의 2차 베지에 객체 53개에서 조종점은 닫힌 말풍선의 286구간 모두, 열린 획의 116구간 가운데 107구간에서 앞 구간보다 이 구간에 가까웠고, 3차 베지에 100구간은 모두 첫 조종점이 구간 시작점에 더 가까웠다. 열린 획 29개의 마지막 점 조종점은 모두 0이었고 닫힌 말풍선 36개의 마지막 점에는 첫 점으로 돌아가는 구간의 값이 있었다. S1이 뜻 모를 둘째 좌표쌍으로 적은 것과 S2 §6의 "CURVE 16B·BEZIER 32B"가 이것이다. **30차 개정(R1)**: CSP는 점마다 공통 88바이트를 읽은 뒤 점 시작 + 점 공통 크기로 옮겨 꼬리를 읽는다. +16의 사각형은 그 점에서 시작하는 구간이 그린 자리이고, 머리의 외접 사각형은 비지 않은 점 사각형들의 합이다(R0의 객체 모두) |
| 점의 나머지 칸(27차 개정): +40 펜 기울기(f32, 도 ÷ 90), +44 속도(f32, 0~1), +48 각도(f32, 도), +52 입·출 계수(f32, 기본 1), +56 폭 배율(f32, 기본 1), +60 불투명도(흐름) 배율(f32, 기본 1), +64 모서리 연장 길이(f32, px), +68·+72 모서리 연장 방향(f32 둘, 단위 벡터), +76 구간의 첫 찍기 자리(f32, px), +80 난수 상태(u32), +84 끝 모양 순서 카운터(i32). 점 플래그 0x1000·0x2000은 폭·불투명도 배율에 브러시 효과가 이미 곱해졌다는 표시(29차 개정에서 고침), 0x10·0x20은 구간 끝의 폭·불투명도를 이웃 점에서 다시 계산하라는 표시다 | 가져오기의 `vectorPointDetails`가 참일 때만 `points.details`에 싣는다(기본은 null. 메모리는 5.3절). 실수 열 칸은 점마다 이어 붙인 `Float32Array` 하나(칸 자리는 `CLIP_VECTOR_POINT_VALUE`), 정수 둘은 `Uint32Array`·`Int32Array`이고, 30차 개정부터 +16의 구간 사각형도 `segmentBounds`(`Int32Array`, 점마다 넷)에 싣는다. 바이트를 그대로 옮기되 CSP처럼 모서리 연장 길이가 1e-8보다 작으면 방향 둘을 0으로 둔다(30차 개정). 기본값을 지어내지 않는다. 그리지 않는다 | **R1**: CSP가 점을 저장할 때 x·y(f64), 사각형(i32 × 4), 플래그(하위 24비트), f32 11개, u32 하나, i32 하나를 이 순서로 쓰고, 구간을 그리는 코드가 각 칸을 쓰는 방식으로 뜻을 정했다. 구간 위 한 점의 값은 두 끝 점 값의 선형 보간이고 각도는 360도를 감아 도는 보간이다(각도 0은 없음). 브러시 크기·흐름 효과는 브러시 설정이 고른 입력(필압 0x10, 기울기 0x20, 속도 0x40, 난수 0x80, 입·출 0x100)마다 `(1 − 최소값) × 입력 + 최소값`을 곱하고 거기에 폭·불투명도 배율을 곱한다. 점 플래그 0x1000(폭)·0x2000(불투명도)이 구간의 두 끝에 다 있으면 효과 가운데 난수 항만 걸고 보간한 배율을 쓰고(29차 개정에서 고침: 효과를 배율로 굳히는 코드가 이 플래그를 켠다, 3.13절), 한 끝에만 있으면 그 구간은 표시가 없는 끝의 배율을 효과와 함께 쓴다. 0x10이 있는 점은 나가는 구간의 시작 폭·불투명도를 다음 점의 값으로, 0x20이 있는 점은 들어오는 구간의 끝 값을 앞 점의 값으로 객체가 다시 계산한다(식은 31차 개정이 옮겼다, 이 절 끝). 모서리 점(0x2)에서는 점에서 +68·+72 방향으로 +64 길이만큼 곧게 찍어 모서리를 뾰족하게 한다. +76·+80·+84는 그 점에서 시작하는 구간을 그리기 시작할 때의 찍기 상태다: 첫 찍기까지의 길이(구간마다 남은 간격을 다음 구간으로 넘긴다), 난수 상태(곱 0x41C64E6D·더하기 0x12D687의 선형 합동 생성기이고 획을 그리기 시작할 때 획의 난수 시드로 둔다), 여러 끝 모양을 고르는 방식(반복·왕복 등)이 쓰는 카운터(찍을 때마다 1씩 는다). 구간을 그리는 코드는 호출에 따라 이 셋을 점에 적어 두거나 점에서 되읽어, 획의 중간 구간부터 다시 그려도 같은 찍기가 나오게 한다. **R0**(26개 파일의 점 677,292개, 이 구현으로 읽어 셈): 기울기는 81%가 정수 도 ÷ 90(55도의 0.611 등), 각도는 1,095점, 입·출 계수는 1,182점, 폭 배율은 17,018점(0~2.2), 불투명도 배율은 1,262점(0.19~1)만 기본값과 달랐다. 점 플래그 0x1000은 14,799점에 있었고 0x2000은 없었다. 모서리 점 8,975개는 모두 연장 값이 있었고(모서리가 아닌 점 67개에도 있었다) 방향 9,042개는 모두 길이 1, 연장 길이는 획 브러시 크기의 0.009~2.78배(중앙값 0.37)였다. 연장 길이가 1e-8보다 작은 668,250점은 저장된 방향도 0이었다. 카운터는 모든 객체의 첫 점이 0이었고 음수가 없었다 |
| 좌표는 레이어 화소이고 캔버스 위치는 `LayerOffsetX/Y`를 더한 곳이다. 객체 플래그 0x100 = 닫힌 모양(30차 개정), 점 플래그 0x1 = 곡선이 끊기는 모서리(31차 개정), 0x2 = 모서리를 연장해 찍음. 객체 플래그 0x20·0x40·0x80은 곡선 종류다(아래 행). 점 플래그 0x1000·0x2000·0x10·0x20은 위의 27차 개정 행 | 좌표는 바꾸지 않는다. `closed`는 플래그 0x100이 있는지다. 플래그 원본은 32비트 그대로 노출한다(`CLIP_VECTOR_OBJECT_FLAG`) | **30차 개정(R1)**: CSP가 마지막 점에서 첫 점으로 가는 구간을 이을지는 0x100만 정한다. 0x1000은 편집할 때 모서리를 다시 만드는 방식의 표지이고, 0x2000은 그리기 도구가 붙이지만 시험하는 곳을 찾지 못했다. 0x1·0x2·0x4·0x8은 만들 때 붙는 종류 표지(획·채움·자·말풍선)이고 읽을 때는 보지 않는다. CSP는 플래그를 읽은 그대로 두고 저장할 때 하위 24비트만 쓴다(위 8비트는 편집 중의 선택 상태다). S1 05는 0x1000을 닫힌 도형으로 적었고, 29차 개정까지는 거기에 도형 종류를 더해 `closed`를 정했다. R0: 말풍선 256개는 모두 0x100이 있어 그대로 닫힌 모양이고, 획은 430개(0x3081)가 닫힘에서 열림으로, 21개(0x181 15개, 0x2181 6개)가 열림에서 닫힘으로 바뀌었다 |
| 곡선 종류(18차 개정, 30차 개정): 객체 플래그 0x20 2차 베지에, 0x40 3차 베지에, 0x80 스플라인, 셋 다 없으면 직선으로 잇는 꺾은선 | `curve`(`polyline`·`quadratic-bezier`·`cubic-bezier`·`spline`). CSP가 점의 종류를 고르는 순서(0x20, 0x40, 0x80)로 보아 처음 있는 비트를 따른다. 31차 개정은 곡선의 식을 `clipVectorSegmentCurve`로 옮겼다(이 절 끝) | **R1**: 목록을 읽을 때 이 순서로 점의 종류를 정하고 꼬리도 그 종류로 읽는다(0x10은 보지 않는다). 29차 개정까지는 구간 계산 함수의 순서(0x80, 0x40, 0x10, 0x20)를 따르고 넷 다 없으면 null이었다. R0: 객체 77,581개가 모두 0x10·0x20·0x40·0x80 가운데 하나만 가져 순서를 바꿔도 결과가 같다(스플라인 76,805, 직선 711, 2차 53, 3차 12). 2차는 모두 점 크기 104, 3차는 모두 120, 나머지는 88이었다. 플래그 0x130인 말풍선 156개는 0x80 116개, 0x40 12개, 0x20 24개, 0x10 4개라서 S1 05의 "0x80이 없으면 꺾은선"은 0x10일 때만 맞다 |
| 그리는 규칙(30차 개정. 31차 개정에서 함수로 옮김) | `chunked-sqlite-vector-paint.ts`가 목록의 차례, 안쪽의 색과 불투명도, 테두리의 보이는 토막을 돌려준다(이 절 끝) | **R1**: `vectorType`이 1이면 말풍선 목록만 그린다(안쪽을 목록 순서로 모두 채운 뒤 테두리를 모두 그린다). 그 밖에는 채움 목록 다음에 획 목록이다. 3의 말풍선 목록은 컷 틀이다. 보통의 벡터 그리기에는 들지 않고, 컷 테두리를 그리는 경로와 레이어 마스크를 그리는 경로가 쓴다(R0의 3인 레이어 21개는 모두 마스크 쪽이었다. S1 03이 컷 틀 마스크를 틀 경로의 안쪽이라고 적은 것과 맞는다). 획과 채움 객체는 주 색과 자기 불투명도를 쓴다. 말풍선은 주 말풍선의 주 색이 테두리, 보조 색이 안쪽이고, 안쪽의 불투명도는 자기 0x200이 있으면 1, 아니고 주 말풍선에 0x40이 있으면 0, 아니면 주 말풍선의 값이다. 채움 설정이 없는(번호 0이거나 사슬에 없는) 객체는 안쪽을 채우지 않는다. 채움은 객체마다 다각형 하나를 짝홀 규칙으로 칠한다. 다각형은 늘 닫고, 닫는 구간은 0x100이 있을 때만 곡선이다. 꼬리도 주 말풍선과 합치지 않고 따로 칠한다 |

**멈추는 머리**(`clip-vector-header-unexpected`, 30차 개정). 공통 머리가 72보다 작거나 72와 76 사이일 때, 머리가 공통 머리와 종류별 칸을 담지 못할 때, 점 수가 음수일 때, 점이 있는데 점 공통 크기가 88보다 작거나 점 크기가 점 공통 크기와 조종점을 담지 못할 때다. CSP는 이런 머리를 검사하지 않고 칸을 겹쳐 읽거나, 나아가는 길이가 0 이하면 같은 자리를 끝없이 다시 읽는다. 판독기는 그것을 따라 하지 않고 멈춰 알린다. 크기가 필요한 것보다 크면 CSP처럼 남는 바이트를 건너뛴다. 점이 없는 객체의 점 크기와 점 공통 크기는 보지 않는다. 데이터가 객체 도중에 끝날 때의 CSP 동작은 읽는 자리에 따라 다르다(끝에 걸친 읽기는 예외가 되고, 끝을 넘은 자리의 읽기는 검사하지 않는다). 판독기는 `clip-vector-data-truncated`로 알리고 앞의 객체를 쓴다.

**한도와 진단.** 목록 하나의 객체 수, 객체 하나의 점 수, 문서 전체의 목록 행 수·객체 수·점 수·인라인 데이터 바이트 수에 상한을 둔다(5.3절의 `CLIP_VECTOR_LIMITS`·`CLIP_VECTOR_DOCUMENT_LIMITS`). 객체마다 머리와 점의 바이트가 다 있는지를 한도·몫보다 먼저 본다. 그래서 손상된 점 수나 한도·몫에 닿은 뒤의 망가진 꼬리는 한도 진단이 아니라 `clip-vector-data-truncated`·`clip-vector-header-unexpected`(경고)로 알린다(독립 검토 지적. 객체 수 한도·몫까지 바이트 확인 뒤로 옮긴 것은 병합 뒤 검토). 객체 수나 점 수가 문서 한도에 닿으면 그 객체부터 읽지 않고 뒤의 목록은 객체 없이 `truncated`로 남긴다. 점 없는 객체도 객체 수에 센다. 점 없는 객체들은 목록을 풀 때마다 만든 빈 점 묶음 하나를 함께 쓴다(7차 개정 병합본은 모듈 전역 하나를 써서, 한 결과의 버퍼를 `transfer`로 넘기면 그 뒤 모든 결과의 빈 점 묶음이 떨어져 나갔다. 병합 뒤 검토가 정정). 한 결과 안에서는 점 배열과 객체 배열(같은 외부 블록을 가리키는 목록)을 함께 쓸 수 있으므로 버퍼를 넘길 때는 중복 없이 모아야 한다. 같은 외부 블록(외부 ID를 소문자로 맞춘 값)을 같은 종류로 가리키는 목록이 여럿이면 한 번만 풀고 결과(같은 객체 배열)를 함께 쓰며 몫도 한 번만 쓴다(종류가 다르면 칸의 뜻이 달라 따로 푼다). 목록 하나를 풀기 전마다 `pace()`를 불러 중단 신호를 보고 이벤트 루프에 양보한다(5.3절). 목록 행은 연결 열이 가리키는 `MainId` 500개씩 묻고, 열쇠가 맞지 않는 행까지 세어 `maxLists`를 넘으면 거기서 멈춘다. 그때 그 묶음부터 찾지 못한 목록이 있는 레이어만 `listsTruncated`가 참이다(30차 개정. 찾은 목록은 그대로 싣는다). 한도 진단(`clip-vector-objects-exceeded` `clip-vector-points-exceeded` `clip-vector-object-budget-exceeded` `clip-vector-point-budget-exceeded` `clip-vector-inline-budget-exceeded` `clip-vector-document-limit`)은 `unsupported`(resource)로, 형식·외부 블록 진단은 `warnings`(semantic)로 레이어·목록 경로와 함께 보낸다. 목록의 `truncated`는 객체를 끝까지 읽지 못했다는 뜻이고(한도, 손상, 읽지 못한 인라인 데이터, 외부 블록을 판정할 수 없음) 저장된 데이터가 없어 빈 목록이면 거짓이다. 판독기가 실패하면 `clip-vector-lists-unreadable` 경고만 남기고 가져오기를 계속한다(모든 레이어의 `vector`는 null, 중단 신호는 그대로 던진다). 인라인 데이터를 따로 읽다 실패하거나 다시 읽은 행이 처음 찾은 행과 맞지 않으면 그 목록만 `clip-vector-inline-unreadable`로 알린다. 몫이 바닥난 뒤에도 몫이 들지 않는 목록은 그대로 읽는다: 저장된 데이터가 없는 목록은 `truncated`가 거짓이고, 이미 푼 블록을 가리키는 목록은 그 결과를 함께 쓴다(수정분 검토가 정정). `clip-vector-lists-unreadable`은 종류 판정에 쓰는 `VectorObjectList`를 읽다 실패했을 때의 `clip-vector-list-unreadable`과 다른 코드다. 관리자 열은 레이어 행을 읽을 때 함께 읽는다(정수 열은 16에서 자르고 옛 BLOB 열은 길이만 묻는다. 따로 묻지 않으므로 다른 행이 끼어들지 않는다, 5.2절).

#### 벡터를 그리는 식 (31차 개정)

31차 개정은 위 표의 규칙을 함수로 옮겼다. 곡선과 안쪽은 `chunked-sqlite-vector-path.ts`, 채움과 말풍선은 `chunked-sqlite-vector-paint.ts`, 획의 폭과 진하기는 `chunked-sqlite-vector-stroke.ts`와 `chunked-sqlite-vector-pen.ts`에 있다. 화소를 칠하지는 않는다: 다각형과 꺾은선, 자리마다의 폭과 진하기를 돌려주고 앱의 변환기가 Studio의 선과 도형으로 바꾼다(5.5절).

**곡선(R1).** 2차·3차 베지에는 보통의 식이다. 스플라인 구간은 여섯 점(앞의 앞, 앞, 시작, 끝, 뒤, 뒤의 뒤)의 가중 평균이다. t < 0.5에서 가중치는 [(10 − 14t)t, (96t − 68)t, 99 − 164t², (96t + 68)t, −(16t + 12)t, (2t + 2)t] ÷ 99이고 뒤 절반은 대칭이다. 이웃 점은 다음처럼 고른다.

- 점 플래그 0x1이 있는 점에서는 곡선이 끊긴다. 그쪽 이웃 둘은 그 점 자신이다. 열린 획의 끝도 같다. 이웃이 처음과 끝을 넘어 이어지는 것은 객체 플래그 0x100이 있을 때뿐이다.
- 끝 점에서 이웃까지가 10px 이상이고 구간 길이의 2.5배 이상이면, 이웃을 max(10, 구간 길이 × 2.5)까지 당긴다. 먼 이웃은 당긴 가까운 이웃을 기준으로 한 번 더 당긴다.

**안쪽 채우기(R1).** 다각형은 점마다 그 점과 다음 점까지의 안쪽 자리를 넣어 만든다. 곡선 구간의 조각 수는 t = 0, ¼, ½, ¾, 1을 잇는 현 넷의 길이를 4로 나눠 버린 값(4~255)이다. 짝홀 규칙으로 채운다.

- 채움 설정은 `FillStyle` 표에서 온다. 브러시 관리자의 `FirstFillStyle`에서 이어진 사슬에 있는 것만 찾아지고, 찾지 못하면 채우지 않는다. 열은 `StyleFlag`(기본 0), `AntiAlias`(2), `CompositeMode`(0), `TextureDensity`(1.0)다. 가져오기의 `vectorFillStyles`가 참이면 결과의 `fillStyles`에 싣는다. 진단은 `clip-fill-*`이고 사슬의 규칙은 3.13절과 같다.
- `AntiAlias`가 0이면 화소의 (x + 0.499, y + 0.499)가 안에 드는지로만 칠하고, 아니면 화소마다 네 줄로 나눠 덮임을 구한다.
- 합성은 `CompositeMode`다. 0이고 객체 플래그 0x8이 있으면 31(알파 바꾸기)로 본다. 27은 지우기다(3.3절의 도구 전용 번호). 불투명도는 trunc(값 × 32768 + 0.50000001)로 자르고 0이면 건너뛴다.

**말풍선의 테두리(R1).** 주 말풍선의 주 색·크기·브러시로 긋고 불투명도는 늘 1이다. 브러시를 찾지 못하거나 크기가 1e-8보다 작으면 긋지 않는다. 플래그 0x100이 있으면 같은 목록의 다른 닫힌 모양 안에 드는 찍기를 감춘다. 안인지는 정수로 올림·내림한 외접 사각형과 짝홀 규칙으로 본다.

**획을 걷는 법(R1).** 구간마다 점에 저장된 첫 찍기 자리에서 시작해, 찍기마다의 간격만큼 선의 길이를 따라가며 찍고 남은 거리를 다음 구간으로 넘긴다. 열린 획의 마지막 점은 남은 거리가 1e-8 이하이고 플래그 0x20이 없을 때만 찍는다.

- 필압·기울기·속도·입출은 t로 곧게 잇는다. 폭 배율은 플래그 0x1000이 두 끝에 다 없으면 곧게 잇고, 다 있으면 곧게 잇되 크기 효과를 걸지 않으며, 한쪽에만 있으면 표시가 없는 끝의 값이 구간 전체에 쓰인다. 불투명도 배율과 0x2000도 같다.
- 뾰족한 끝(0x10·0x20): 굳기 h는 그림으로 찍는 브러시면 0, 아니면 `Hardness`다. 그 끝의 폭은 다른 끝의 폭 배율 × (1 − h) × 0.2이고, 불투명도는 다른 끝의 불투명도 배율 × h × 흐름이다(흐름은 난수를 뺀 효과 값이고, 흐름 효과가 켜져 있으면 점의 불투명도 배율이 한 번 더 곱해진다).
- 모서리 연장(0x2): 구간을 걷기 전에 점에서 연장의 끝까지 곧게 찍는다. 자리 u(0~1)에서 폭은 (1 − u)만큼 자기 값, u만큼 뾰족한 끝의 값이다. 연장의 끝에서 값이 뾰족한 끝과 같아져 모서리가 뾰족해진다. `StyleFlag` 0x200이 꺼져 있으면 섞은 값에 점의 배율이 한 번 더 곱해진다.
- 찍기가 겹치면 a + (O − a)·d로 쌓인다(d는 덮임 × 흐름, O는 불투명도). `StyleFlag` 0x1000이면 max(a, O·d)다. 객체의 불투명도는 다 쌓인 획에 한 번 곱한다.

**찍기 하나의 덮임(R1).**

- 안티에일리어싱이 켜진 원: (크기 − 거리) ÷ 가장자리 폭을 0~1로 자른 값이다. 가장자리 폭은 `AntiAlias` 1·2·3에서 1.5·2.5·3.5px(크기를 넘지 않는다)이고 안쪽으로 옅어진다. 꺼져 있으면 가장자리가 없다.
- 두께가 1이 아니면 타원이다. 두께가 1보다 크면 크기에 두께를 곱하고 역수를 다른 축에 건다. 각도는 정수 도다.
- 짧은 반지름이 가장자리 폭 ÷ 2 + 2보다 작은 타원은 회전한 직사각형으로 그린다: 짧은 쪽 max(짧은 반지름 − 0.5, 절반), 긴 쪽 max(긴 반지름 − 0.8, 0.8배), 긴 쪽의 끝만 옅어진다.
- 부드러운 끝(굳기 h < 1): 크기를 (1.5 − 0.5h)배로 넓히고, 끝을 1로 본 거리 d에서 h × 1.3 − 0.3까지는 1이다. 그 밖은 u를 0~1로 놓아 앞 절반에서 1 − 2u², 뒤 절반에서 2(1 − u)²이다.
- 질감이 없고 굳은 펜이면 찍지 않고 바깥 둘레를 다각형으로 만들어 채우는 길이 따로 있다(2px 간격, 가장자리는 계단). 결과의 폭은 같은 크기·두께 식에서 나온다. 조건은 3.25절에 있다.
- 화소 하나하나를 정하는 규칙(걸치는 화소, 반올림, 쌓는 정수 식)은 3.25절에 있다.

**이 코덱의 어림.** 36차 개정부터 이 코덱은 획을 CSP처럼 찍을 수 있고(3.25절), 어림은 앱이 고칠 수 있는 선으로 남기는 획에 쓴다(5.5절). 찍기를 놓지 않고 폭 있는 선 하나로 바꾼다. 꺾은선의 자리마다 획을 수직으로 자른 단면에 찍기가 겹친 결과를 수치로 적분해, 한가운데의 덮임을 진하기로, 칠한 양 ÷ 진하기를 폭으로 적는다. 그래서 폭 × 진하기는 CSP가 칠하는 양과 같다. 회전이 무작위인 타원의 폭은 평균에서 가장 넓은 쪽 사이로 어림한다. 난수 효과, 끝 모양 그림의 무늬, 겹친 둘째 브러시, 뾰족한 끝의 불투명도는 넣지 않았다. 종이 질감은 평균만 넣는다(3.20절).

**R0에서 확인한 것.**

- 안쪽: 렌더가 저장된 말풍선 레이어 네 장에서 안쪽 화소는 모두 같다(틀린 화소 0개). 테두리는 레이어마다 2~12화소가 다르고, 내가 그린 선 밖에 CSP가 검게 둔 화소가 78~229개 있다.
- 걷기: 저장된 난수 상태에서 구간 하나를 다시 걸으면 2,704개 구간 가운데 2,703개에서 찍은 수와 끝난 난수 상태가 저장된 값과 같다.
- 획: 렌더가 저장된 획 레이어 아홉 장에서 칠한 넓이의 차가 −2.4~+2.3%이고, 겹치는 비율(교집합 ÷ 합집합)은 0.733~0.822다. 굳은 선의 진하기는 미리보기와 1.00배(0.91~1.28)다.
- 쓰임: 획 77,325개 가운데 지우는 획이 1,271개(`CompositeMode` 27), 점 하나짜리가 543개, 폭 배율이 1이 아닌 획이 3,196개다. 부드러운 끝의 분포는 이렇게 확인할 만한 획이 거의 가려져 있어, 질감을 함께 쓰는 한 파일의 획 42곳으로만 견주었다.

### 3.10 색조 보정 레이어와 레이어 효과 (8차 개정)

| 항목 | 구현 | 근거 |
| --- | --- | --- |
| `Layer.FilterLayerInfo`는 `u32 BE 종류`, `u32 BE 설정 크기`, 설정 바이트다 | 색조 보정 레이어의 칸을 레이어 행에서 다시 읽어(레이어 16개씩, 65,536 + 1바이트까지, TEXT는 옮기지 않는다. 5.2절) 머리를 푼다. 설정 크기가 BLOB 길이에서 머리를 뺀 값과 맞으면 설정 바이트의 사본을 `adjustment.settings`로 싣는다. 설정을 해석하는 일은 아래 줄, 보정을 적용하는 식은 이 절의 끝에 있다 | 머리 모양은 일치(S1 스키마 목록: 종류·크기·설정, S2 10절: `filter_type`·`payload_bytes`). S1 목록의 가장 긴 값 4,168바이트는 S2 10.1절의 톤 커브 설정 4,160바이트에 머리 8바이트를 더한 값과 같다 |
| 종류 번호 1~9 = 밝기·대비, 레벨 보정, 톤 커브, 색상·채도·명도, 컬러 밸런스, 계조 반전, 포스터화, 2값화, 그라데이션 맵. 10~12 = 텍스처 맵, 그레이스케일, 2값 트레이스(13차 개정) | `adjustment.kind`(`brightness-contrast` … `gradient-map`, `texture-map`·`grayscale`·`binary-trace`)와 번호(`typeCode`). 모르는 번호는 `kind`를 null로 두고 `clip-adjustment-kind-unknown`으로 알린다 | 1~9는 S2(10절)와 **R1**(종류별 객체를 만드는 함수의 분기와 설정 구조체 이름 CSP 내부 함수 … CSP 내부 함수)이 같다. 10~12는 **R1만**(같은 분기의 CSP 내부 함수). R0에는 2·3·4·5만 있었다 |
| 설정의 모양(13차 개정): 종류마다 아래 표 | 바이트(`settings`)와 함께 종류별 값(`parameters`)을 싣는다(코덱은 보정을 적용하지 않는다) | **R1**(종류별 읽기 함수) + R0(2·3·4·5) + S1 V6b(칸의 뜻). S2 10절의 "대개 `i32` 배열, 톤 커브는 `u16` 점 묶음 32개"와 맞는다 |
| `LayerEffectAttached` = 1이면 레이어 효과(`LayerEffectInfo`)가 켜진다. 효과에는 테두리·톤 등이 있고, `LayerEffectInfo`는 이름 붙은 절로 된 BLOB이다 | `effectsAttached`(값이 1일 때만 참). 효과는 적용하지 않고 `clip-layer-effect-not-applied`(의도된 미지원)로 알린다. `pixels`는 효과 전 픽셀이다. 테두리는 앱이 두른다(31차 개정, 3.11절). 9차 개정부터 `LayerEffectInfo`의 효과 종류와 테두리 설정을 읽는다(3.11절) | **S1만**(03 합성 규칙. 스키마 목록: 이 열이 있는 파일 461개 가운데 434개에 값이 있고 값은 1이다). S2·S3에는 레이어 효과 서술이 없다 |

**종류별 설정 값(13차 개정).** 설정 바이트의 처음부터 빅엔디언으로 읽는다. CSP의 읽기 함수는 설정 크기를 보지 않고 정해진 만큼 읽으므로, 바이트가 모자라거나 모양이 맞지 않으면 `parameters`를 null로 두고 `clip-adjustment-settings-invalid`(경고)로 알린다. 남는 바이트는 보지 않는다.

| 종류 | 설정(R1 읽기 함수) | `parameters` |
| --- | --- | --- |
| 1 밝기·대비 | `i32` 둘, 기본 (0, 0) | `brightness`, `contrast`(구조체 이름의 순서로 정했다) |
| 2 레벨 보정 | 10바이트 기록 32개(기록): `u16` 다섯, 기본 (0, 0x7FFF, 0xFFFF, 0, 0xFFFF) | `channels` 32개(0 마스터, 1·2·3 빨강·초록·파랑): `inputBlack`, `gamma`, `inputWhite`, `outputBlack`, `outputWhite`(기본값의 모양과 S1 V6b의 "입력의 검정·흰색, 감마점, 출력의 검정·흰색"으로 정했다) |
| 3 톤 커브 | 130바이트 기록 32개(기록): `u16 점 수`, (`u16` 입력, `u16` 출력) 32자리. 기본은 두 점 (0, 0)·(0xFFFF, 0xFFFF) | `curves` 32개(0 마스터, 1·2·3 빨강·초록·파랑. 점 수만큼의 `{x, y}`). 점 수가 32를 넘으면 invalid |
| 4 색상·채도·명도 | `i32` 셋, 기본 (0, 0, 0) | `hue`, `saturation`, `value` |
| 5 컬러 밸런스 | `i32` 열, 기본 밝기 유지 1 | `preserveLuminosity`, `shadows`·`midtones`·`highlights`의 R·G·B(순서는 S1 V6b) |
| 6 계조 반전, 10 텍스처 맵, 11 그레이스케일 | 읽지 않는다 | `{ kind }`만 |
| 7 포스터화 | `i32` | `levels` |
| 8 2값화 | `i32`, 기본 127 | `threshold` |
| 9 그라데이션 맵 | `u32 길이`와 그만큼의 `GradationData`(3.12절의 해석 함수를 부른다). 길이 칸이 들어갈 자리가 없거나 길이가 0이면 기본 그라데이션 | `gradient`(스톱·혼색·밝기 보정, 3.12절과 같다) 또는 null |
| 12 2값 트레이스 | `u32` 첫 값, `i32` 주선 있음, 있으면 `u32` 명도 문턱과 색 `u32` 셋, `i32` 색 선 수, 색 선마다 `u32` 색상 시작·끝, 최소 채도, 최소 명도와 색 `u32` 셋(28바이트). 읽기, 쓰기(15차 개정) | `firstValue`, `mainLine`(`threshold`, `color`) 또는 null, `colorLines`(`hueFrom`·`hueTo`·`minSaturation`·`minValue`·`color`). 값은 32비트로 펼친 원본이고 색은 상위 8비트다. 주선 칸은 0이 아니면 있다고 읽는다(CSP와 같다). 색 선 수가 음수거나 설정이 모자라면 invalid |

R0에서는 레벨 보정 4개가 모두 0번 기록만 기본값이 아니었고(입력 검정 0x2164, 감마점 0xA0E2), 톤 커브 3개는 0번·3번 기록에 점 3~5개가 있었다. 톤 커브 기록의 점 수 뒤 자리에는 초기화되지 않은 값(메모리 주소처럼 보이는 값)이 들어 있었다. CSP가 배열 전체를 그대로 쓰기 때문으로 보이며, 이 판은 점 수만큼만 읽는다. **기록 번호와 채널(14차 개정, R1)**: 레벨·커브 모두 0번이 마스터, 1·2·3번이 빨강·초록·파랑이다. CSP는 레이어를 그리기 전에 0번으로 마스터 조회표를, 1~3번으로 채널 조회표를 만들어 채널 표 다음에 마스터 표를 합성하고(레벨, 커브), 픽셀 함수가 메모리 순서 B·G·R 바이트에 3·2·1번의 표를 쓴다. 4~31번은 RGB 적용에 쓰지 않는다. R0의 톤 커브 3번 기록은 파랑 채널이다. 색상·채도·명도 7개와 컬러 밸런스 2개는 S1 V6b가 적은 범위(−100~100)의 값이었다.

**2값 트레이스(15차 개정, R1만).** CSP의 PaintMan·OpenToonz 내보내기 설정(UI 문자열 "Main lines", "Color trace lines %d", "Export settings for PaintMan")이 만드는 보정이다. 칸의 뜻은 CSP가 이 보정을 픽셀에 적용하는 코드에서 알아냈다.
- 픽셀 함수는 불투명도가 0이 아닌 픽셀을 HSV(32비트로 펼친 값, 변환 함수)로 바꿔 비교 함수에 넘긴다.
- 비교 함수는 색 선마다 색상이 시작~끝 범위 안에 있는지(시작이 끝보다 크면 0도를 넘어 감긴 범위), 채도와 명도가 최솟값 이상인지 본다. 맞는 선이 여럿이면 색상 거리, 명도 거리, 채도 거리 순으로 가장 가까운 선의 색으로 바꾼다.
- 맞는 선이 없고 주선이 있으면 명도가 문턱 이하인 픽셀을 주선 색으로 바꾼다. 나머지 픽셀은 흰색이 되고, 처리한 픽셀은 모두 불투명해진다.
- CSP의 내보내기 기본값: 첫 값 0xD2D2D2D2, 주선 검정·문턱 0x96969696(150/255). 색 선은 빨강(색상 0xE1E1E1E2~0x1E1E1E1E), 파랑(0x8C8C8C8D~0xC8C8C8C9), 초록(0x37373737~0x73737373) 순이고, 셋 다 최소 채도 0x60606060, 최소 명도 0x96969696이다(기본 선을 만드는 함수).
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

#### 보정을 적용하는 식 (31차 개정)

코덱은 보정을 적용하지 않는다. 앱이 같은 색을 낼 수 있게 CSP가 화소에 거는 식을 R1로 읽어 `chunked-sqlite-adjustment-paint.ts`와 `chunked-sqlite-gradient-paint.ts`(`clipGradientMapColors`)에 옮겼다. 보정은 알파가 0이 아닌 화소의 8비트 R·G·B만 바꾸고 알파는 그대로 둔다. 바꾼 색은 원래 색과 불투명도 × 마스크로 곧게 섞는다.

표로 거는 보정은 입력 65,536칸의 16비트 표를 만들고, 입력 `i`에는 `i × 257`번째 값의 상위 8비트를 쓴다. 채널 표(1~3번 기록)를 먼저, 마스터 표(0번 기록)를 그다음에 건다.

| 종류 | 식 |
| --- | --- |
| 레벨 보정 | 검정점 이하는 출력 검정, 흰색점 이상은 출력 흰색이다. 사이는 `t = (입력 − 검정점) / (흰색점 − 검정점)`의 `e`제곱을 출력 범위로 편다. **감마점은 감마 값이 아니라 결과가 한가운데가 되는 입력의 자리다.** `e`는 감마점의 `t`를 0.5로 보내는 값이고(1/4096 단위, 최대 16) 흔히 말하는 감마는 `1/e`다 |
| 톤 커브 | 점이 둘이면 곧은 선이다. 셋 이상이면 균일 2차 B-스플라인이라 **양 끝 점만 지나고 안쪽 점에는 끌리기만 한다**. 점이 셋이면 가운데 점을 조종점으로 쓰는 2차 베지에와 같다. 안쪽 점마다 33자리를 찍어 곧은 선으로 잇고, 첫 점의 입력에서 끝 점의 입력까지를 표 전체에 편다 |
| 밝기·대비 | 밝기 `b`는 `b × 32767 / 127`을 더한다. 대비 `c`는 `q = c × 32767 / 100`이고, 양수면 입력의 양 끝을 `q`씩 당긴 곧은 선, 음수면 출력의 양 끝을 `|q|`씩 당긴 곧은 선이다. 대비가 음수면 대비를 먼저, 아니면 밝기를 먼저 건다. 둘 다 곧은 선이라 합치면 레벨 한 벌이 된다 |
| 색상·채도·명도 | HSV로 바꿔 명도 `V`, 채도 `S`, 색상 순으로 더한다. `V > 0`이면 `v += (1 − v)V`, `s ×= 1 − V`, `V < 0`이면 `v ×= 1 + V`다. `S < 0`이면 `d = |S|s`를 채도에서 빼고 명도에서 `v × d / 2`를 뺀다. `S > 0`이면(채도와 명도가 0이 아닐 때만) `d = (1 − s)S`를 채도에, `v × d`를 명도에 더하고, 명도가 1을 넘으면 넘지 않을 만큼 `d`를 줄인다. 정수로 계산해서 세 값이 모두 0이어도 색이 1단계쯤 바뀐다 |
| 컬러 밸런스 | 채널마다 레벨 한 벌이다(아래) |
| 계조 반전 | `255 − x` |
| 포스터화 | 단계 수를 2~20으로 자르고, 입력을 같은 너비의 구간으로 나눠 구간마다 `k / (n − 1)`을 준다 |
| 2값화 | 밝기 `0.298912R + 0.586611G + 0.114478B`를 내림해 문턱 이상이면 흰색, 아니면 검정이다 |
| 그라데이션 맵 | 3.12절의 식으로 256색을 만들고(자리 `i / 255`), 밝기를 반올림한 번호의 색을 쓴다. 스톱의 알파는 보지 않는다 |
| 그레이스케일 | 밝기를 반올림한 회색 |
| 텍스처 맵 | 적용하는 함수가 아무것도 하지 않는다 |

**컬러 밸런스.** 값 셋(어두운 영역 `s1`, 중간 `m1`, 밝은 영역 `h1`)에서 검정점·흰색점·감마점을 정하고 레벨 보정으로 건다. 감마점은 `검정점 + (흰색점 − 검정점) × g`다.

- 밝기를 유지하지 않으면 검정점은 `244.8 × max(0, −s1)`, 흰색점은 `65535 − 244.8 × max(0, h1)`이다. `g`는 0.5에서 `0.002 × m1`을 빼고, `s1`은 음수면 0.0012, 양수면 0.0008을, `h1`은 양수면 0.0012, 음수면 0.0008을 곱해 뺀다.
- 밝기를 유지하면 다른 두 채널(2·3)과의 차이만 본다. 검정점은 `255 × max(0, max(s2, s3) − s1)`, 흰색점은 `65535 − 255 × max(0, h1 − min(h2, h3))`, `g = 0.5 − 0.00075 × (2m1 − m2 − m3)`이다. 세 채널을 똑같이 바꾸면 그림이 그대로다.

**걸리는 범위.** 보정은 자기를 담은 폴더 가운데 따로 합치는 가장 안쪽 폴더 안에서 자기보다 아래에 있는 모든 것에 걸린다. 통과 폴더는 범위를 끊지 않는다. 통과 폴더는 바탕의 사본 위에 내용을 그리고 폴더의 불투명도 × 마스크로 섞으므로, 그 안의 보정에도 폴더의 불투명도와 마스크가 곱해진다. 클리핑된 보정은 기준의 색을 불투명하게 편 판에 걸린다(3.15절).

**맞춰 본 것.** 표본의 보정 16개를 정수로 계산하는 모형(CSP와 같은 차례와 자르기)으로 원래 크기에 걸어 저장된 미리보기와 견주었다. 화소마다 가장 많이 다른 채널의 차의 평균과, 채널별 부호 있는 차의 평균이다.

| 파일 | 보정 | 걸기 전 | 건 뒤 |
| --- | --- | --- | --- |
| 24 | 마스터 톤 커브(점 셋) | 8.453, +5.85 / +7.29 / +5.68 | 0.909, +0.13 / +0.61 / +0.07 |
| 23 | 컬러 밸런스, 색상·채도·명도 넷, 파랑 톤 커브 | 13.314, −6.09 / −3.93 / +3.32 | 6.600, +0.35 / +0.08 / −0.23 |
| 26 | 컬러 밸런스 | 11.153, −3.41 / −0.62 / −0.34 | 2.938, +0.61 / +0.60 / +0.65 |
| 25 | 색상·채도·명도 0/0/0(바뀐 화소만) | 1.005 | 0.123 |

레벨 보정은 9번 파일에서 바뀐 화소의 차가 23.12에서 15.45로 준 것으로만 보았다(모형이 획을 그리지 않아 다른 차이가 섞여 있다). 밝기·대비, 포스터화, 2값화, 그라데이션 맵, 그레이스케일, 계조 반전과 밝기를 유지하지 않는 컬러 밸런스는 표본에 없어 R1로만 확인했다. 패키지의 식은 실수로 계산하며, 임의 설정 400·200·200·300벌(밝기·대비, 컬러 밸런스, 레벨, 톤 커브)의 입력 256개에서 정수 모형과의 차가 각각 1·1·1·0단계 이하다.


### 3.11 레이어 효과 설정 (9차 개정)

`LayerEffectAttached` = 1인 레이어의 `Layer.LayerEffectInfo`를 레이어 행에서 다시 읽어(레이어 16개씩, 65,536 + 1바이트까지, TEXT는 옮기지 않는다) 켜진 효과의 종류와 테두리 효과의 굵기·색을 `ClipLayer.effects`에 싣는다. 코덱은 효과를 적용하지 않고, 테두리를 두르는 식(이 절의 끝), 톤을 거는 식(3.21절), 수채 경계를 거는 식(3.22절), 오버레이 텍스처의 식(3.23절), 선 추출을 거는 식(3.24절)만 함수로 둔다. 두 공개 명세는 이 BLOB의 배치를 적지 않았다(S1은 절 이름 `EffectTone` 하나만 적었다). 아래 배치는 **R1**(CSP의 읽기 함수·쓰기 함수, 키 목록)에서 알아냈고 **R0**의 실제 BLOB 33개(모두 판 2. 32개는 610바이트, 하나는 598바이트)와 바이트 단위로 맞춰 보았다.

| 항목 | 구현 | 근거 |
| --- | --- | --- |
| 머리: `u32 BE 전체 길이`(BLOB 시작부터), `u32 BE 판` | 전체 길이가 8보다 작거나 BLOB보다 길면 `clip-layer-effect-info-invalid`. 전체 길이 뒤의 바이트는 보지 않는다. 판이 3 이상이면 `clip-layer-effect-version-unknown`(CSP의 읽기 함수도 판 3 이상은 읽지 않는다) | R1, R0 |
| 절 이름: `u32 BE 글자 수` + UTF-16BE. 키는 `EffectEdge`, `EffectTone`, `EffectTextureMap`, `EffectApplyOpacity`, `EffectToneAreaColor`, `EffectToneRenderToneAppVersion`, `EffectTonePosterize`, `EffectWaterEdge`, `EffectLine` | 정해진 순서로 이름을 맞춰 보고, 맞지 않으면 그 절이 없는 것으로 보고 다음 이름을 맞춘다(모르는 이름에서는 더 읽지 않는다) | R1(키 목록의 정적 초기화). `EffectToneRenderToneAppVersion`은 R1의 키 목록에만 있고 R0의 BLOB과 읽기 함수의 이 판 경로에는 없다 |
| `EffectEdge`(테두리, 길이 칸 없음): `u32 켜짐`, `f64 굵기`, 색 `u32` 셋(R·G·B) | `effects.edge`: 켜짐, 굵기(원본 값), 색은 각 값의 상위 8비트(0xFFFFFFFF → 255). 두르는 법은 BLOB의 끝 칸이 정한다(아래) | R1(읽기·쓰기 함수), R0(굵기 4~14.5, 흰색·검정) |
| `EffectTone`(톤, 길이 칸 없음): `u32 켜짐` 뒤에 판 0은 48바이트(f64, u32 셋, f64, u32 다섯), 판 1은 u32 둘, 판 2는 f64 둘이 더 붙는다(76바이트) | 켜짐과 설정(아래)을 읽고 판에 맞는 길이를 건너뛴다. 이 절이 없으면 뒤의 절은 읽지 않는다(CSP의 읽기 함수도 그렇다) | R1, R0(판 2의 76바이트) |
| 그 뒤의 절은 `u32 BE 길이`(그 칸부터 센 절 길이)를 앞에 단다: `EffectTextureMap`(`u32 켜짐`…), `EffectApplyOpacity`, `EffectToneAreaColor`(쓰기 함수는 상수 색 (111, 215, 241)을 쓴다), `EffectTonePosterize`, `EffectWaterEdge`(`u32` 테두리 종류, f64 넷, 새 판은 u32·f64 둘을 더), `EffectLine`(`u32 켜짐`…) | 켜짐 칸이 있는 절(텍스처, 선 추출)은 켜짐을 읽는다(19차 개정 전에는 수채 경계 절의 첫 칸도 켜짐으로 읽었다. 아래). 16차 개정부터 텍스처·수채 경계의 값과 톤의 부속 절(불투명도 반영, 포스터화)도 읽는다(아래). `EffectToneAreaColor`(톤 영역의 표시 색)는 CSP의 읽기 함수도 읽고 버리므로 읽지 않는다. 길이를 따라 건너뛰므로 새 판이 늘린 칸이 있어도 다음 절을 읽는다. 길이가 남은 바이트보다 길거나 필요한 칸보다 짧으면 invalid | R1. 수채 경계는 R0의 BLOB(40바이트)이 R1의 쓰기 함수(60바이트)보다 짧아 길이로 건너뛰는 방식이 실제로 필요하다 |
| 마지막 절 뒤의 이름 없는 `u32` 칸(31차 개정): ① 표현색 미리보기를 건 그림에 두름, ② 테두리의 안티에일리어싱, ③ 톤 계산 판, ④ 그림의 불투명도를 따름, ⑤ 효과 판 | 전체 길이 안에 남은 칸만 차례로 읽어 `effects.edge`의 `followsPreviewColor`(①)·`antiAlias`(②)·`followsOpacity`(④)와 `effects.tone`의 `calculation`(③, 32차 개정)에 싣는다. 톤 절이 없어도 읽는다. 없는 칸은 ① 0, ② 1, ④ 0으로 보고, ③이 없거나 100·200·300이 아니면 선과 노이즈는 100, 나머지 모양은 200으로 본다 | R1(읽기 함수. ④가 없을 때 CSP는 테두리가 꺼져 있거나 수채 경계이고 ②가 켜져 있으면 1, 아니면 0을 쓴다. 켜진 테두리에서는 늘 0이다). R0: 610바이트 BLOB에는 앞의 세 칸만 있고 ②는 모두 1, ③은 모두 200이다. 598바이트 BLOB에는 끝 칸이 없다 |
| `LayerEffectAttached`와 켜진 효과 | 켜진 효과가 있으면 그 이름을 실어 `clip-layer-effect-not-applied`로 알리고(예: "레이어 효과(테두리)"), 설정을 읽지 못했으면 이름 없이 알린다. 설정을 읽었는데 켜진 효과가 없으면 알리지 않는다 | R0: `LayerEffectAttached` = 1인 레이어 15개는 모두 테두리가 켜져 있었고, 설정이 있지만 `LayerEffectAttached`가 NULL인 레이어 18개는 모두 꺼져 있었다 |

**텍스처·수채 경계·톤 부속 설정(16차 개정, R1·R0).** 배치는 R1의 쓰기 함수와 읽기 함수이고 R0의 BLOB 33개(모두 같은 값)와 맞춰 보았다. 자리는 절의 길이 칸에서 센다.
- `EffectTextureMap`(UI "Overlay texture"): +4 `u32` 켜짐, +8 `i32` 강도(R0 30), +12 평균 농도(32비트로 펼친 값, R0 0x80808080). `effects.textureMap`에 켜짐, 강도(`effectRate`), 평균 농도의 상위 8비트(`averageDensity`)를 싣는다. 절이 16바이트보다 짧으면 두 값은 null이다. **19차 개정(정정)**: 16차 개정은 +12를 강도, +8을 뜻 모를 칸(`word1`)으로 읽었다. 쓰기 함수가 두 칸에 쓰는 객체 칸의 접근 함수 이름이 CSP 내부 함수라서 바로잡았다. UI의 "Strength"는 레이어 속성 이름 표의 `rate`, 곧 `EffectRate`다.
- `EffectApplyOpacity`: +4 `u32`(R0 1). CSP는 톤 칸들 사이에 넣고, UI의 톤 항목 "Reflect layer opacity"에 맞는다. `effects.tone.reflectLayerOpacity`(0이 아니면 참).
- `EffectTonePosterize`: +4 `u32` 켜짐, +8 `i32` 쌍 수, 그 뒤 (`i32` 밝기 문턱 0~255, `i32` 농도 %) 쌍. CSP는 절 길이가 12 + 8 × 쌍 수일 때만 쌍을 읽고(아니면 기본값), 이 쌍으로 256칸 농도 조회표를 만든다(농도 × 0xFFFFFFFF / 100). R0: 꺼짐, (60, 50%)·(120, 30%). `effects.tone.posterize`, 길이가 맞지 않으면 null.
- `EffectWaterEdge`: +4 `u32` 테두리 효과의 종류, +8 `f64` 범위, +16 `f64` 불투명도, +24 `f64` 어둡기, +32 `f64` 흐림 폭. 새 판(절 60바이트)은 +40 `i32` 스타일, +44 `f64` 강도, +52 `f64` 선명도를 더 쓴다. CSP는 새 칸이 없으면 스타일 0, 강도 100, 선명도 50으로 읽는다. 칸의 이름은 CSP의 효과 객체의 칸 순서(0x58 범위, 0x60 스타일, 0x68 불투명도, 0x70 어둡기, 0x78 흐림 폭, 0x80 강도, 0x88 선명도)가 레이어 속성 UI의 순서("Area", "Style", "Opacity", "Darkness", "Blurring width", "Strength", "Vividness")와 같고 브러시의 같은 설정 이름(`WaterEdgeRadius`, `WaterEdgeAlphaPower`, `WaterEdgeValuePower`, `WaterEdgeBlur`, `WaterEdgeStrength`, `WaterEdgeVividness`)과도 맞아 붙였다. 스타일은 1이 비비드이고 나머지는 표준이다(33차 개정에서 그리기 함수로 확인, R1. 이름은 CELSYS의 5.1 안내 글에 있는 Standard·Vivid다). 그리는 식은 3.22절에 있다. R0: 40바이트 절, 종류 0, (5, 50, 20, 10). `effects.waterEdge`, 절이 40바이트보다 짧으면 null. **19차 개정(정정)**: +4는 켜짐이 아니라 객체 칸(CSP 내부 함수)다. CSP의 테두리 그리기는 테두리가 켜져 있을 때(CSP 내부 함수) 종류가 1이면 수채 경계를, 아니면 테두리를 그린다. 그래서 수채 경계는 따로 켜지는 효과가 아니라 테두리 효과의 한 종류이고, `effects.enabled`에는 테두리가 켜졌을 때 종류에 따라 `edge`나 `water-edge` 하나만 넣는다(16차 개정까지는 이 칸을 켜짐으로 읽어, 테두리가 꺼져 있어도 수채 경계가 켜졌다고 알릴 수 있었다). 종류는 `effects.waterEdge.edgeType`에 싣는다. 절이 8바이트 이상 40바이트 미만이면 종류만 읽고, 절이 없으면 CSP처럼 0이다. 나머지 칸의 이름(CSP 내부 함수·`AlphaPower`·`ValuePower`·`BlurPower`·`Style`·`Strength`·`Vividness`)은 16차 개정의 이름과 맞았다.
- `EffectLine`(선 추출). 절 안에는 `u32` 일곱, `f64` 둘, 방향 표(`i32` 수와 (`i32` 방향 0~3, `u32` 값) 쌍), 포스터화 쌍 목록(톤과 같은 꼴, CSP가 조회표를 만든다)이 있다. **19차 개정**: 쓰기 함수가 이 절에 쓰는 객체 칸과 그 접근 함수 이름으로 칸이 정해졌다: +4 켜짐(CSP 내부 함수), +8 검정 문턱 사용(CSP 내부 함수), +12 검정 문턱(CSP 내부 함수), +16 앞 포스터화 사용(CSP 내부 함수), +20 다듬기 사용(CSP 내부 함수), +24 선 굵기 조정(CSP 내부 함수), +28 알고리즘(CSP 내부 함수), +32 경계 찾기 문턱(CSP 내부 함수), +36·+44 `f64` 캐니 높은·낮은 문턱(CSP 내부 함수), 그 뒤 방향 표(CSP 내부 함수)와 앞 포스터화 쌍 목록(CSP 내부 함수). **35차 개정**부터 모두 읽어 `effects.line`에 싣는다. 검정 문턱은 32비트로 펼친 진한 정도이고, 방향 0~3은 아래·위·오른쪽·왼쪽이 더 진한 곳을 찾는지다. 표에 없는 방향은 켜진 것이다. 절이 짧거나 표가 절을 벗어나면 `line`은 null이고 켜짐만 남는다. R0의 33개는 모두 꺼져 있고 값도 같다: 검정 채우기 켜짐(240), 포스터화·다듬기 꺼짐, 굵기 0, 알고리즘 0, 문턱 15, 캐니 5와 5, 네 방향 켜짐, 포스터화 쌍 (64, 75%)·(128, 50%)·(192, 25%). 효과 BLOB의 끝(선 추출 절 뒤)의 이름 없는 칸에는 쓰기 함수가 객체 칸(표현색 미리보기를 테두리보다 먼저 거는 표지, CSP 내부 함수가 테두리 켜짐과 함께 본다), 칸(테두리 앤티에일리어싱, CSP 내부 함수), 칸(톤 계산 판, CSP 내부 함수. 200이 최신), 칸(테두리의 내용 불투명도 반영, CSP 내부 함수), 칸(효과 판, CSP 내부 함수)을 차례로 쓴다(R0의 BLOB에는 앞쪽 일부만 있었다). **31차 개정**부터 테두리에 쓰는 세 칸을 읽는다(위 표).

**톤 효과의 설정(12차 개정).** `effects.tone`에 켜짐, 기준 해상도(+4 `f64`), 망점 모양(+12: 1 원, 2 사각, 3 마름모, 4 선, 5 십자, 6 타원, 7 노이즈, 8~24 꽃·하트·별 같은 그림. 1·2·4는 S1, 나머지는 32차 개정, R1), 농도 방식(+16: 0 그림의 색, 1 그림의 밝기, 2 고정. 1은 32차 개정, R1), 고정 농도(+20, %), 선 수(+24 `f64`, 선/인치), 각도(+40, 도, 부호 있는 값으로 읽는다)를 싣는다(자리는 켜짐 칸에서 센다). 뜻은 S1의 검증 기록 V6 6장(CSP의 출력과 비교해 확인했다고 적은 칸)이고 자리와 형은 R1의 읽기 함수와 같다. 싣지 않는 칸의 이름은 19차 개정에서 R1의 이름 표로 알았다: +32 CSP 내부 함수, +36 쓰기 함수가 늘 0을 쓰는 칸, +44 CSP 내부 함수, +48 CSP 내부 함수, 판 1의 둘 CSP 내부 함수(x, y), 판 2의 `f64` 둘 CSP 내부 함수(x, y). 싣는 칸의 이름도 같은 표와 맞았다(+4 CSP 내부 함수, +12 CSP 내부 함수, +16 CSP 내부 함수, +20 CSP 내부 함수, +24 CSP 내부 함수, +40 CSP 내부 함수). R0의 톤 절 15개는 모두 꺼져 있었고 값은 기준 해상도 300 또는 600(캔버스 해상도), 원, 이미지에서, 고정 농도 20, 선 수 60, 각도 45였다. **32차 개정**: +44 노이즈의 크기와 +48 노이즈를 늘이는 정도를 `noise`에, 판 1의 둘과 판 2의 둘을 더해 소수를 버린 격자의 이동을 `offset`에, BLOB의 끝 칸 ③을 `calculation`에 싣는다. 판 1의 둘은 레이어의 그림 칸이 바뀌어도 망점이 제자리에 남도록 CSP가 고치는 값이고, 판 2의 둘은 사용자가 정한 값이다. 이제 싣지 않는 것은 줄여 볼 때만 쓰는 +32와 늘 0인 +36이다. 거는 식은 3.21절에 있다.

**진단.** 설정 칸이 없다(`clip-layer-effect-info-missing`), 구조가 맞지 않는다(`clip-layer-effect-info-invalid`), 한도를 넘는다(`clip-layer-effect-info-too-large`, `unsupported`의 resource), 판을 모른다(`clip-layer-effect-version-unknown`), 판독기가 실패한다(`clip-layer-effect-unreadable`, 남은 레이어의 `effects`는 null). 칸을 다시 집어 오지 못한 레이어는 `clip-layer-rows-crowded`(5.2절)와 함께 이름 없는 `clip-layer-effect-not-applied`로 남는다.

**사전 점검과의 연결.** 사전 점검 변환기는 켜진 효과마다 빠지는 효과 하나(`clip-layer-effect-edge` 등, 이름은 "CSP 레이어 효과(테두리)")를 넘긴다. 설정을 읽지 못했으면 8차 개정과 같이 종류 없는 효과 하나를 넘긴다.

**`LayerVisibility`(R1·R0, 9차 개정).** `Layer` 객체 생성자는 표시 칸을 1로, 불투명도 칸을 256으로 초기화하고, 레코드를 읽는 함수는 `LayerVisibility` 열을 그 칸에 묶는다. **17차 개정**: 열을 객체 칸에 묶는 함수를 확인했다(정적 초기화 함수가 만든 열 이름 `LayerVisibility`를 객체에 묶는다). CSP의 DB 행 읽기는 NULL 칸의 변수를 덮지 않으므로(3.3절) NULL이면 생성자의 1(보임)이 남아 지금의 선택과 같다. `clip-layer-visibility-missing` 경고는 NULL과 열이 없는 경우를 함께 세므로 그대로 두고 문구만 이 사실에 맞췄다(20차 개정: 없는 열도 CSP는 NULL로 더한다, 3.3절). R0의 값 분포는 1이 3,050개, 3이 149개, 0이 80개, 5가 29개, 7이 14개, 2가 1개였고 NULL은 없었다. **비트 2(13차 개정, 미확정)**: R1에서 비트 2만 꺼내는 함수를 찾았고, 이 함수는 선택한 레이어들을 훑어 메뉴의 켜짐 상태를 정하는 코드(예)가 쓴다. R0에서 비트 2가 켜진 레이어 43개 가운데 35개가 `RulerRange` 2, 17개가 CSP 내부 함수를 가졌다(나머지 3,280개에서는 각각 7개, 13개). 레이어의 자(定規) 표시와 관련된 비트로 보이지만 확정하지 않고 원본 값(`visibilityRaw`)만 실었다. **19차 개정(확정)**: R1의 이름 표로 비트 2가 자 표시임을 확인했다. 비트 2는 자 표시다(원본 값으로만 싣는다). 비트 0은 CSP 내부 함수, 비트 1은 CSP 내부 함수가 본다.
#### 테두리를 두르는 식 (31차 개정)

CSP는 레이어를 얹을 때마다 테두리를 새로 두른다. 파일에 저장된 그림에는 테두리가 없다. 코덱의 `pixels`에도 두르지 않고, 식만 `chunked-sqlite-edge-paint.ts`의 두 함수에 둔다: `clipLayerEdge`가 레이어의 설정으로 두르는 법과 색을 정하고, `paintClipEdge`가 알파 그림에 두른다. 앱이 이것을 쓴다(5.5절).

**두르는 법 둘(R1).** 칠한 화소마다 둥근 무늬를 찍고, 자리마다 가장 진한 값을 남긴다. 거리 `d`는 화소의 가운데끼리 잰다.

| | 둘레를 두르는 법 | 불투명도를 따르는 법 |
| --- | --- | --- |
| 쓰는 레이어 | 나머지 모두. 끝 칸 ④가 없는 파일은 늘 이쪽이다 | 끝 칸 ④가 켜져 있고, 톤이 꺼져 있고, 저장된 표현색과 표현색 미리보기가 모노크롬이 아닌 레이어 |
| 반지름 | R = (굵기 + 0.5) × 배율 | 같다 |
| 알파가 a인 화소가 남기는 값 | (`low`·a + `high`·(255 − a)) ÷ 255를 버림. `low`는 `d ≤ R`에서 255이고 R + 1까지 곧게 줄어 0이다. `high`는 `d ≤ R − 1`에서 255·k이고 R까지 곧게 줄어 0이다. k = min(1, 굵기 − 0.5) | (K·a + 127) ÷ 255를 버림. K는 `d ≤ R − 1`에서 255이고 R까지 곧게 줄어 0이다 |
| 무늬의 끝 | 반지름 ceil(R)인 정수 중점 원 | 줄마다 trunc(√(R² − dy²)) |
| 뜻 | 조금이라도 칠한 화소는 모두 불투명한 테두리를 갖는다. 화소의 알파는 테두리를 한 화소 안에서 안팎으로 옮길 뿐이다. 바깥은 그림의 둘레에서 굵기 + 0.5px 떨어진다 | 옅은 화소는 옅은 테두리를 갖는다. 바깥은 100%로 볼 때 굵기 − 0.5px 떨어진다 |

둘레를 두르는 법에서 안티에일리어싱(끝 칸 ②)이 꺼져 있거나, 톤이 켜져 있거나, 저장된 표현색이나 미리보기가 모노크롬이면 값을 절반에서 갈라 0이나 255로만 둔다(100%로 볼 때).

**33차 개정(정정).** 31차 개정은 위의 두 조건과 아래의 미리보기 조건에 든 표지를 선 추출의 켜짐으로 읽었다. 읽기 함수가 그 칸에 넣는 것은 톤의 켜짐이다. 톤을 켠 레이어의 테두리는 망점처럼 딱 자르고, 선 추출은 테두리를 바꾸지 않는다. R0에는 켜진 톤도 선 추출도 없어 앞선 대조의 결과는 그대로다.

**얹는 차례(R1).** 둘레를 두르는 법은 테두리를 먼저 얹고(그림 아래에도 깔린다) 그 위에 그림을 얹는다. 둘 다 레이어의 불투명도·합성 모드·클리핑으로 얹으므로, 옅은 레이어에서는 그림 아래의 테두리가 비친다. 불투명도를 따르는 법은 둘을 따로 합친 그림을 한 번에 얹는다. 클리핑의 기준은 테두리까지 기준의 그림에 들고, 효과가 켜진 통과 폴더는 따로 합친다(3.15절).

**마스크(R1).** `Layer.EffectRangeType`이 0이 아니면 마스크로 자른 그림에 두르고, 테두리는 마스크로 자르지 않는다. 0이거나 NULL이거나 열이 없으면 자르지 않은 그림에 두르고 테두리도 마스크로 자른다. 판독기는 이 값을 `masksBeforeEffects`에 싣는다. R0에서는 0인 레이어 하나 말고 모두 NULL이다.

**표현색과 레이어 컬러(R1).** 끝 칸 ①이 켜져 있고 표현색 미리보기가 걸려 있고 톤이 꺼져 있으면 미리보기를 건 그림에, 아니면 걸기 전의 그림에 두른다. 테두리의 색은 미리보기가 걸려 있을 때만 바뀐다. 그레이는 밝기, 모노크롬은 밝기를 이미지 기준값에서 가른 흑백이다(검정·흰색 체크는 보지 않는다). 저장된 표현색과 레이어 자신의 레이어 컬러는 테두리의 색을 바꾸지 않는다. 바깥 폴더의 레이어 컬러는 폴더를 합친 그림에 걸리므로 테두리의 색도 바꾼다.

**R0와의 대조.** 저장된 미리보기에서 테두리가 덮는 화소만 모아, 앱이 그린 쪽 그림에 식대로 테두리를 넣은 것과 견주었다. 반지름에 더하는 값을 −0.5부터 1.5까지 바꿔 보았고 두 레이어 모두 0.5에서 차이가 가장 작았다.

| 1번 파일의 레이어 | 굵기 | 견준 화소 | 테두리 없이 | 굵기 + 0.5 | 다른 값 여섯 |
| --- | --- | --- | --- | --- | --- |
| 첫째 래스터 | 10 | 6,619 | 24.689 / 17.99% | 0.637 / 0.03% | 0.745~2.372 |
| 둘째 래스터 | 7 | 6,410 | 42.176 / 33.84% | 1.806 / 0.19% | 2.060~5.768 |

R0에서 테두리가 켜진 레이어는 모두 둘레를 두르는 법을 쓴다. 모노크롬 레이어의 딱 자른 테두리는 20번 쪽 전체의 대조로만 보았다(7.2절). 불투명도를 따르는 법, 0이 아닌 `EffectRangeType`, 끝 칸 ①의 효과는 R1과 합성 시험으로만 확인했다.

### 3.12 그라데이션·단색 채움 설정 (12차 개정)

채움 레이어(`fill`, `GradationFillInfo`가 있는 레이어)의 설정을 `ClipLayer.gradient`에 싣는다. 31차 개정은 칠하는 식을 함수로 옮겼다(이 절 끝). 두 공개 명세의 장(章)은 이 BLOB의 배치를 적지 않았고, S1의 검증 기록 V6b가 칸의 뜻(혼색 방법, 모양, 단색 채움 표지)을 적었다. 아래 배치는 **R1**(읽기 함수, 그라데이션 데이터 해석·쓰기, 키 초기화)에서 알아냈고 **R0**의 실제 BLOB 26개(모두 판 2, 292바이트)와 맞춰 보았다.

| 항목 | 구현 | 근거 |
| --- | --- | --- |
| 머리: `u32 전체 길이`, `u32 판` | 전체 길이가 8보다 작거나 BLOB보다 길면 `clip-layer-gradient-info-invalid`. 판이 3 이상이면 판 2처럼 읽고 `clip-layer-gradient-version-unknown`으로 알린다(CSP의 읽기 함수는 판을 거르지 않는다) | R1, R0 |
| `GradationData`: `u32 길이` 뒤에 그만큼의 바이트. 안은 `u32 머리 크기`(16 또는 24), `u32 스톱 크기`(28), `u32 스톱 수`, `u32 곡선 점 크기`(16)이고, 머리가 16바이트보다 크면 `u32 혼색 방법`·`u32 밝기 보정` | 머리가 16바이트면 혼색 0·보정 3으로, 혼색이 4 이상이면 1·3으로 읽는다(CSP와 같다). 크기 칸이 최소보다 작거나 스톱·곡선 점이 절 밖으로 나가면 invalid | R1. R0는 모두 16바이트 머리였고 CSP 5.1.5의 쓰기 함수는 24바이트 머리를 쓴다. 혼색 번호의 뜻(0 보통, 1 지각적, 2 Oklab, 3 선형)은 S1 V6b |
| 스톱(머리 뒤, 스톱 크기 간격): `i32` R·G·B·A, `i32 색 종류`, `u32 위치`, `u32 곡선 점 수` | 색은 32비트 값의 상위 8비트이고 위치는 원본과 원본 / 32768을 싣는다. 곡선 점(`f64 x`·`f64 y`)은 모든 스톱 뒤에 스톱 순서로 곡선 점 크기 간격으로 읽는다 | R1. 위치의 끝 값 32768은 CSP 설치본의 기본 그라데이션 세트 파일에서 확인했다(끝 스톱 32768, 가운데 16384). R0: 단색 채움 19개는 스톱이 (색 종류 1, 위치 0)·(2, 32768), 그라데이션 7개는 (0, 0)·(0, 32640, 알파 0)이었다. 31차 개정에서 이 칸은 종류가 아니라 표지임을 확인했다(이 절 끝). 결과의 이름은 `flags`다 |
| `GradationSetting`(길이 칸 없음, 68바이트): `u32` 셋(둘째가 모양), `f64` 일곱(타원 폭·높이·회전, 시작점 x·y, 끝점 x·y) | `shape`. 모양 0 직선, 1 원(S1 V6b), 그 밖은 31차 개정부터 타원이다(R1). 첫째는 되풀이(`repeat`), 셋째는 안티에일리어싱(`antiAlias`)이다(31차 개정). 시작·끝점은 레이어 오프셋에서 센 값이다 | R1(절이 없을 때 CSP의 기본값: 직선, 100x100, 시작 (0, 0), 끝 (0, 100). 레이어를 옮기는 함수가 두 점에 같은 양을 더한다), S1 V6b(오프셋 기준), R0(모두 직선 100x100) |
| `GradationSettingAdd0001`(판이 0이 아니고 `GradationSetting`이 있을 때만): `u32 길이`(20), `u32 단색 채움`, `i32` R·G·B, (판 2 이상이고 길이가 20 이하면) `i32` 하나 | 표지가 0이 아니면 `solidFill`에 색을, 마지막 값은 디더링 여부라 `dither`에 싣는다(31차 개정에서 뜻을 확인. 앞선 판의 이름은 `extra`였다) | R1. R0의 단색 19개는 표지 1이고 색이 첫 스톱과 같았으며 마지막 값은 모두 1이었다. 단색 채움이 첫 스톱의 색으로 칠한다는 것은 S1 V6b |

**채움 레이어의 저장 픽셀.** R0의 채움 레이어 26개는 렌더 오프스크린에 블록 데이터가 없었고(외부 청크 없음), 단색 채움의 `InitColor` 채널 값이 그 채움 색이었다(3.5절). CSP는 열 때 설정에서 다시 그린다(S1 V6b). 그래서 이 판도 픽셀을 읽지 않고 `clip-layer-kind-not-rendered`로 알린다(문구는 설정을 `gradient`로 읽는다고 바뀌었다).

**진단.** 설정이 없다(`clip-layer-gradient-info-missing`), 구조가 맞지 않는다(`clip-layer-gradient-info-invalid`), 한도(65,536바이트)를 넘는다(`clip-layer-gradient-info-too-large`, `unsupported`의 resource), 판을 모른다(`clip-layer-gradient-version-unknown`), 판독기가 실패한다(`clip-layer-gradient-unreadable`, 남은 레이어의 `gradient`는 null). 설정 칸은 레이어 16개씩 한도 + 1바이트로 레이어 행에서 다시 읽는다(5.2절). 그라데이션 맵 보정(`FilterLayerInfo` 종류 9)도 같은 `GradationData`를 쓴다고 S1 V6b가 적었다. 해석 함수(`parseClipGradationData`)는 내보내 두었지만 보정 설정은 아직 바이트로만 싣는다(3.10절).

#### 채움을 칠하는 식 (31차 개정)

`createClipFillPainter`(`chunked-sqlite-gradient-paint.ts`)가 캔버스의 한 점의 색을 돌려준다. 식은 R1이고, 색을 섞는 식은 S1의 검증 기록 V6b가 잰 값과 맞춰 보았다. 단색 채움은 캔버스 전체를 한 색으로 칠한다. 아래는 그라데이션이다.

- **뜻이 밝혀진 칸.** `GradationSetting`의 첫 `u32`는 되풀이(0 끝 색으로 채움, 1 되풀이, 2 거울, 그 밖은 바깥을 그리지 않음), 셋째는 안티에일리어싱이다. `GradationSettingAdd0001`의 마지막 `i32`는 디더링 여부다. 스톱의 "색 종류"는 표지다: 0x1 주 색, 0x2 보조 색(도구가 쓰는 표지이고 채움 레이어는 저장된 색을 쓴다), 0x10 저장된 곡선을 쓴다.
- **없는 절의 기본값.** 설정 절이 없으면 되풀이 0, 직선, 안티에일리어싱과 디더링 켜짐, 타원 100 × 100, 회전 0, (0, 0)에서 (0, 100)이고 단색이 아니다. 데이터 절이 없으면 검정(0)에서 흰색(32768)이고 혼색 1, 보정 3이다.
- **자리 t.** 화소의 왼쪽 위 모서리에서 재고 시작·끝점은 레이어 오프셋을 기준으로 한다. 직선은 dot(p − 시작, 끝 − 시작) ÷ max(1, 길이²)다. 시작과 끝이 같으면 끝을 시작 아래 1px로 본다. 원은 시작점이 가운데이고 반지름이 타원 폭의 절반이다. 타원은 두 반지름이 폭과 높이의 절반(1 이상)이고 시계 방향으로 회전한다.
- **스톱 사이.** 비율은 앞 스톱의 곡선을 거친다. 표지 0x10이 없으면 점이 저장되어 있어도 기본 S자 곡선((0, 0), (¼, 0.1), (¾, 0.9), (1, 1))이다. 곡선의 값은 브러시 그래프(3.13절)와 같은 식이다. 첫 스톱의 앞과 마지막 스톱의 뒤는 그 스톱의 색이다.
- **색을 섞는 법.** 알파는 곧게 섞는다. 한쪽 알파가 0이면 다른 쪽의 색을 그대로 쓴다. 혼색 0은 sRGB 값, 3은 선형 빛에서 곧게 섞는다. 2는 Oklab이다. 1(지각적)은 RGB를 감마로 풀고 LMS(Hunt–Pointer–Estevez, D65)로 옮긴 뒤 최대 80nit로 본 PQ 곡선으로 편 공간에서 섞는다. 밝기 보정 0~4는 감마를 0·¼·½·¾·1만큼 푼다.
- CSP는 색을 표로 만들어 쓴다. 표의 칸 수는 그라데이션의 길이(화소)이고 안티에일리어싱이 꺼져 있으면 두 배이며, 켜져 있으면 칸 사이를 곧게 잇는다. 이 구현은 4,096칸으로 나눈다. 디더링은 8비트 한 단계보다 작은 차이라 넣지 않았다.

**맞춰 본 것.** 검정에서 흰색으로 가는 지각적 그라데이션의 가운데 값은 보정 0~3에서 14·27·41·55(t = 0.496)이고 S1이 잰 값은 13·27·41·55다. R0의 그라데이션 7개는 모두 직선이고 검정에서 투명으로 간다(혼색 0). 채움 26개 가운데 24개에 마스크가 있다. 채움을 마스크까지 칠하자 채움이 많은 파일의 쪽 전체 평균 차가 195.45에서 7.42로 줄었다. 원·타원, 되풀이, 색에서 색으로 가는 지각적 혼색은 R1과 S1의 기록으로만 확인했다.

### 3.13 브러시 설정과 브러시 효과 (28차 개정, 29차 개정)

가져오기의 `vectorBrushStyles`가 참이면 벡터 객체가 가리키는 브러시 설정(획과 말풍선 테두리의 `brushStyleId`, 3.9절)을 읽어 결과의 `brushStyles`(`BrushStyle.MainId` → `ClipBrushStyle`)에 싣는다(기본은 null). 칸의 해석과 효과 식은 `chunked-sqlite-brush.ts`(28차 개정)에 있고, 29차 개정에서 행 고르기(`chunked-sqlite-brush-reader.ts`), 수 열의 기본값(`chunked-sqlite-brush-defaults.ts`), 한 번 찍는 값의 식(`chunked-sqlite-brush-stamp.ts`)을 나눴다. 설정 하나에는 효과 칸 15개(`effectors`), 실수 열 33개(`values`), 정수 열 22개(`integers`), 둘째 설정(`dualStyleId`·`dualStyle`)이 든다(28차 개정은 실수 31개·정수 17개였고 둘째 설정이 없었다). 31차 개정의 `vectorBrushPictures`는 설정이 가리키는 끝 모양 묶음과 질감 그림도 싣는다(3.19·3.20절). 획은 그리지 않는다. 다만 CSP가 이 값으로 계산하는 식은 함수로 옮겨 두었다: 효과 식(`evaluateClipBrushGraph`, `applyClipBrushEffector`), 값 조회(`clipBrushSize`, `clipBrushFlow`, `clipBrushThickness`), 한 번 찍는 값(`clipBrushStamp`과 그 입력을 만드는 `interpolateClipBrushPenAngle`·`clipBrushLineDirection`·`clipBrushUsesLineDirection`·`wrapClipBrushAngle`, 29차 개정). 공개 명세는 이 표들의 BLOB 배치와 계산을 적지 않았다(S1 05는 머리 88의 +72가 `BrushStyle.MainId`라고만 적었다). 아래는 모두 **R1**(CSP가 캔버스와 브러시 관리자를 DB에서 읽는 코드, 효과·그래프 BLOB 해석, 효과 계산, 저장된 획을 다시 그릴 때 찍기마다 부르는 계산)에서 알아냈고 **R0**로 맞춰 보았다. 29차 개정의 R1 사실은 분석이 낸 주장마다 역어셈블리를 다시 읽는 검증과 식을 처음부터 다시 세우는 검증을 따로 거쳤다. 반박된 주장은 없었다. 일부만 맞은 주장은 고친 내용으로 적었고, 두 검증 모두 확인하지 못한 주장은 적지 않았다.

| 항목 | 구현 | 근거 |
| --- | --- | --- |
| 행 찾기(29차 개정): 브러시 표(`BrushStyleManager`·`BrushStyle`·`BrushEffectorGraphData`)의 행은 모두 열쇠 (`MainId` = 번호, `CanvasId` = 캔버스의 `MainId`)로 찾는다. 관리자 행의 번호는 `Canvas.BrushStyleManager`다 | 같은 열쇠의 행이 여럿이면 rowid 순서로 처음 행을 쓴다(관리자 행이면 `clip-brush-manager-ambiguous`, 설정·그래프 행이면 `clip-brush-chain-invalid`로 알린다). `Canvas.BrushStyleManager` 열이 없거나, 칸이 NULL·0이거나, `BrushStyleManager` 표나 열쇠에 맞는 행이 없으면 `clip-brush-manager-missing`이고 설정을 싣지 않는다. 번호 칸이 수가 아니거나(글자·BLOB) 관리자 표에 `MainId`·`CanvasId` 열이 없을 때도 읽지 않는데, 이것은 판독기의 규칙이라 진단 글에 그렇게 적는다 | R1: CSP는 캔버스를 읽을 때 `Canvas.BrushStyleManager`를 읽고, 관리자·설정·그래프 행을 이 열쇠로 한 행씩 찾는다. 정렬 없이 한 행만 청하는 조회라 같은 열쇠의 행이 여럿이면 SQLite가 먼저 내는 행이다(판독기는 rowid 순서로 본다). 관리자 행이 없으면 CSP는 브러시 관리자도, 레이어마다의 벡터 관리자도 만들지 않는다(그 캔버스의 벡터 목록을 읽지 않는다. 판독기는 그때도 벡터 목록을 읽는다, 8절). 28차 개정은 `Canvas.BrushStyleManager`를 보지 않고 이 캔버스의 관리자 행 가운데 `MainId`가 가장 작은 행을 따랐고, 설정·그래프 행의 `CanvasId`를 보지 않았다. R0: 브러시 표가 있는 17개 파일 모두 `Canvas.BrushStyleManager`(1)에 맞는 관리자 행이 하나였다. 브러시 표 다섯(설정 5,818행, 그래프 64행, 끝 모양 그림 102행, 끝 모양 91행, 채움 설정 23행)의 모든 행이 그 캔버스의 행이었고 열쇠가 겹치는 행은 없었다(28차와 같은 행을 읽는다). 나머지 9개 파일은 관리자 표와 `Canvas.BrushStyleManager` 열이 모두 없었고 벡터 목록 행도 없었다 |
| 사슬: 관리자 행의 `FirstBrushStyle`·`FirstGraphData`에서 시작해 행의 `NextIndex`를 따라간다. 번호는 칸의 아래 32비트(부호 없음)이고, 칸이 NULL이거나 열이 없으면 0이며 0은 사슬의 끝이다. 가리키는 행이 없어도 끝난다 | 표마다 열쇠 열(`MainId`·`CanvasId`·`NextIndex`, 설정 표는 `DualStyleIndex`도)을 rowid 순서로 `maxChainRows`까지 훑어 사슬을 만들고, 사슬에 든 행 가운데 벡터 객체가 가리키는 설정과 그 설정들이 쓰는 그래프만 읽는다. 사슬에 없거나 표에 없는 설정 번호는 `clip-brush-style-unresolved`다. 가리키는 행이 없으면 CSP처럼 거기서 끝내고 알린다. 사슬이 되돌아오거나 `NextIndex`가 수가 아니면 거기서 멈춘다(판독기의 규칙). 셋 다 `clip-brush-chain-invalid`다. `MainId`·`CanvasId` 열이 없는 표는 읽지 않는다(`clip-brush-table-missing`) | R1: CSP는 관리자를 읽을 때 사슬 여섯(`FirstGraphData`, `FirstPatternImage`, `FirstPattern`, `FirstFixedSpray`, `FirstBrushStyle`, `FirstFillStyle`)을 이 차례로 따라가며 사슬의 행을 모두 읽는다. 되돌아오는 사슬을 막는 검사와 행 수 한도는 없다(되돌아오면 읽기가 끝나지 않는다). R0: 사슬은 모두 0으로 끝났고 끊기거나 되돌아오는 사슬은 없었다. `BrushStyle` 5,818행 가운데 4,738행, 그래프 64행 모두가 사슬에 들었다. 파일마다 벡터 객체가 가리키는 설정 번호의 집합이 설정 사슬과 같았다(사슬에 있는데 쓰이지 않거나, 쓰이는데 사슬 밖인 설정이 없다). 사슬 밖의 1,080행은 지난 편집의 행으로 보인다: 그 행들이 가리키는 그래프 번호 가운데 589개는 표에 없었다 |
| 둘째 설정(29차 개정): `DualStyleIndex`가 0이 아니면 그 번호의 설정 행을 사슬과 상관없이 같은 열쇠로 바로 찾는다 | `dualStyleId`(열이 없거나 NULL이면 0)와 `dualStyle`(둘째 설정을 같은 규칙으로 푼 `ClipBrushStyle`. 그 설정의 `dualStyleId`는 0, `dualStyle`은 null)에 싣는다. 둘째 설정 행의 `NextIndex`·`DualStyleIndex`는 읽지 않는다. 행이 없으면 둘째 설정 없이 싣고 `clip-brush-style-unresolved`, 칸이 수가 아니면 `clip-brush-chain-invalid`다. 둘째 설정 객체는 그것을 가리키는 설정마다 따로 만든다 | R1: CSP는 설정 행을 읽은 뒤 이 번호의 행을 관리자 사슬과 상관없이 찾아 그 설정에 딸린 둘째 설정으로 만들고, 그 행의 연결 열은 읽지 않는다. 행이 없으면 둘째 설정 없이 쓴다. 이중 브러시는 획을 둘째 설정으로 한 번 더 찍고, 그때 찍는 크기는 둘째 설정의 `PenRadius`다(획 자신의 설정은 저장된 획을 그릴 때 `PenRadius`를 쓰지 않는다). R0: 17개 파일 모두 `DualStyleIndex` 열이 없다. `PenRadius`는 4개 파일의 68행에만 있었고 모두 0이었다 |
| 수 열(29차 개정): CSP는 설정을 생성자 기본값으로 만들고 행에서 읽은 칸만 덮어쓴다. 표에 없는 열은 조회에서 빠지고 NULL 칸은 대입을 건너뛰어 둘 다 기본값이 남는다 | `values`·`integers`는 늘 모든 열을 담는다. 없는 열과 NULL 칸의 값(`CLIP_BRUSH_VALUE_DEFAULTS`·`CLIP_BRUSH_INTEGER_DEFAULTS`): 실수는 `FlowBase`, `Hardness`, `IntervalBase`, `ThicknessBase`, `RotationRandom`, `RotationRandomInSpray`, `TextureScale`, `TextureDensityBase`, `MixColorBase`, `MixAlphaBase`, `SpraySizeBase`, `SprayDensityBase`, `SprayBias`, `WaterEdgeRadius`, `WaterEdgeStrength`가 1이고 나머지 18열이 0이다. 정수는 `StyleFlag` 0x1C600, `AntiAlias` 2, `AutoIntervalType` 2, `DualCompositeMode` 1, `ChangeDrawColorTarget` 1이고 나머지 17열이 0이다. 정수는 칸의 아래 32비트이고, 비트 묶음과 행 번호인 10열(`StyleFlag`, `RotationEffector`, `RotationEffectorInSpray`, `PatternStyle`, `TexturePattern`, `TextureFlag`, `UseWaterColor`, `SprayFlag`, `FixedSpray`, `WaterEdgeFlag`)은 부호 없이, 나머지는 부호 있게 읽는다. 정수 열의 실수 칸은 0 쪽으로 버리고 64비트 범위 밖(무한대 포함)은 끝 값으로 누른 뒤 아래 32비트다. 수가 아닌 칸(글자·BLOB)과 실수 열의 유한하지 않은 칸은 기본값을 싣고 `clip-brush-value-invalid`로 알린다. 28차 개정은 없는 열과 NULL 칸을 빼고 실었다 | R1: 설정 생성자가 두는 값, 행 읽기가 열을 이름으로 묶고(없는 열은 묶지 않는다) NULL이면 대입하지 않는 규칙, 정수 칸의 폭과 부호. R1에만 있는 열 일곱(`MipmapIndexToPlot`, `BrushColorMixingMode`, `BrushLMSLinearity`, `BlurKind`, `WaterEdgeStyle`, `WaterEdgeStrength`, `WaterEdgeVividness`)과 `DualStyleIndex`는 CSP가 읽지만 R0의 어느 표에도 없다. CSP는 수가 아닌 칸을 SQLite의 변환 규칙으로 수로 바꿔 읽고 실수 열의 무한대도 그대로 쓴다(정수 열의 무한대는 SQLite가 64비트 끝 값으로 눌러 판독기와 같다). 판독기는 그런 칸의 내용을 청하지 않고(글자·BLOB) 실수 열의 값을 유한한 수로 지키려고(무한대) 기본값을 둔다. R0(사슬에 든 4,738행): 일곱 열은 모든 행에 없었다. 옛 배치의 11열(`PenRadius`, `TextureBrightness`, `TextureContrast`, `HueChangeBase`, `SaturationChangeBase`, `ValueChangeBase`, `DualCompositeMode`, `ChangeDrawColorTarget`과 효과 칸 `HueChangeEffector`·`SaturationChangeEffector`·`ValueChangeEffector`)은 11개 파일의 4,670행에 없었고, 그 가운데 1개 파일의 5행은 `OpacityEffector`도 없었다. 없는 칸에는 기본값이 실렸고 따로 만든 계산과 모두 맞았다(7.1절). NULL 칸은 없었다 |
| 효과 칸 15개(`SizeEffector`, `OpacityEffector`, `FlowEffector`, `IntervalEffector`, `ThicknessEffector`, `TextureDensityEffector`, `MixColorEffector`, `MixAlphaEffector`, `BlurEffector`, `SubColorEffector`, `SpraySizeEffector`, `SprayDensityEffector`, `HueChangeEffector`, `SaturationChangeEffector`, `ValueChangeEffector`)는 같은 배치의 BLOB이다(빅엔디언). 길이가 0이면(NULL 포함) 읽지 않는다. 아니면 차례로 `u32 비트`, 비트 0x10이면 `f32 필압 최소`·`u32 그래프 번호`, 0x20이면 `f32 기울기 최소`·`u32 그래프 번호`, 0x40이면 `f32 속도 최소`, 0x80이면 `f32 난수 최소`, 0x100이면 `f32 입·출 최소`다. 그다음 바이트가 남았고 0x20이면 `f32 기울기 최대`, 그다음 0x40이고 바이트가 남았으면 `u32 속도 그래프 번호`다. 그 뒤의 바이트는 읽지 않는다 | `ClipBrushEffector`(원본 비트, 최소·최대, 그래프 번호, 계산에 쓸 그래프). 열이 없거나 칸이 NULL·빈 BLOB이면 효과 없는 기본값(비트 0, 최소 0, 기울기 최대 1, 그래프 없음)이다. 칸을 다 읽기 전에 바이트가 끝나거나 BLOB이 아니면 그 효과는 null이고 `clip-brush-effector-invalid`를 남긴다. 판독기에는 앞 64바이트만 요청한다(칸은 다 합쳐 40바이트이고 "바이트가 남았는가"는 앞 36바이트 안에서만 묻는다). `RotationEffector`·`RotationEffectorInSpray`는 이름과 달리 정수 열이라 `integers`에 든다 | R1: 열 15개를 같은 해석 함수로 푼다. 이 차례와 "남았는가" 조건은 그 함수의 것이다. 속도 그래프 번호 칸이 없는 BLOB(옛 배치)도 같은 함수가 읽는다. **29차 개정(R1)**: 바이트가 칸 도중에 끝나면(남은 바이트가 1~3이라 칸 하나에 모자란 경우도) CSP는 0이나 읽은 데까지의 값을 쓰지 않고 예외를 던진다. 효과 해석, 설정 행 읽기, 사슬 따라가기, 그래프 읽기, 관리자 읽기 어디에도 받는 곳이 없어 브러시 관리자 읽기 전체가 그 자리에서 끝난다(그 끝에서 문서가 열리는지는 8절). 판독기는 그 칸만 null로 두고 나머지를 읽으며, 끊기는 자리의 판정은 CSP와 같다. BLOB이 아닌 칸은 CSP가 거절하지 않고 SQLite가 그 값을 글자로 바꾼 UTF-16 바이트를 효과 칸으로 푼다. 1 MiB(0x100000바이트)보다 긴 BLOB은 CSP가 나눠 읽는 다른 길로 끝까지 받으므로 앞 64바이트만 읽어도 뜻이 같다. 정확히 40바이트이고 `extrnlid`로 시작하는 칸은 CSP가 외부 데이터를 다루는 읽기에서 외부 데이터 참조인지 먼저 시험한다(따라가지 않았다). R0: 효과 칸 87,270개(5,818행 × 15) 가운데 BLOB 69,998개를 모두 남는 바이트 없이 풀었다. 길이는 4바이트가 64,965개, 12바이트가 4,437개, 8~32바이트가 596개였다(40바이트 칸과 1 MiB를 넘는 칸은 없다). 나머지 17,272칸은 그 열이 없는 표의 칸이었다(NULL·빈 BLOB 없음). 비트는 0x1·0x10·0x20·0x40·0x80·0x100만 나왔다(각 28,633·5,001·466·114·58·330칸). 기울기 BLOB 466개는 모두 기울기 최대 칸이 있었고, 속도 BLOB 114개는 모두 속도 그래프 번호 칸이 없었다 |
| 그래프 행: `ControlNumber`(점 수), `ControlDataSize`(점 간격), `ControlPoints`(점 i는 i × 간격 자리의 `f64 x`·`f64 y`, 빅엔디언) | `ClipBrushGraph`(`x`·`y`의 `Float64Array`). 점 수와 간격은 칸의 아래 32비트(부호 있음)이고, NULL이거나 열이 없으면 0이다(29차 개정. 28차 개정은 그래프를 쓰지 않았다). 점 수가 16보다 크면 16으로 읽고, 0 이하면 점이 없는 그래프다. 점이 없거나 하나뿐인 그래프도 번호로 찾아지고 값은 0이다(기본 곡선으로 바뀌지 않는다). 간격이 0이면 모든 점이 첫 점과 같고, 점이 하나면 간격을 쓰지 않는다. 점이 둘 이상인데 간격이 음수이거나, 칸이 수가 아니거나, `ControlPoints`가 BLOB이 아니거나 마지막 점까지 닿지 않으면 그 그래프를 쓰지 않는다(`clip-brush-graph-invalid`). 판독기는 `ControlPoints`를 4,097바이트(한도 4,096 + 1)까지 받고, 칸이 4,096바이트보다 길며 마지막 점이 받은 4,097바이트 밖에서 끝나면 `clip-brush-graph-too-large`(resource)다. 그래프 표는 효과가 그래프를 가리킬 때만 읽는다 | R1: 그래프는 점을 16개까지 담는다. 29차 개정: CSP는 NULL 칸을 읽지 않아 0이 남고 칸의 아래 32비트를 부호 있게 쓴다. 끝에 걸친 점과 음수 자리는 예외를 던져 효과 칸처럼 브러시 관리자 읽기가 끝나고, BLOB 끝을 넘어 시작하는 점은 검사 없이 복사로 넘어간다(그 뒤는 따라가지 않았다). R0: 그래프 64개의 점 수는 2·3·4·5(각 13·26·13·12개)였고 간격은 모두 16, BLOB 길이는 모두 점 수 × 간격이었다 |
| 그래프 찾기: 효과의 그래프 번호를 읽은 그래프에서 찾는다 | 찾지 못하면(사슬 밖이거나 풀지 못한 그래프. 속도는 번호 칸이 없을 때도) 그 효과의 기본 곡선을 쓴다: 필압 (0, 0)·(1, 1), 기울기 (0, 1)·(0.5, 1)·(0.8, 0)·(1, 0), 속도 (0, 1)·(1, 0). 사슬에 없는 번호는 `clip-brush-graph-missing`으로 알린다 | R1: 번호로 찾지 못하면 효과마다 이 점들로 곡선을 만든다. R0: 사슬에 든 설정의 효과가 가리킨 그래프 번호(필압 4,298칸, 기울기 222칸)는 모두 그래프 사슬에 있었다. 속도 효과는 번호 칸이 없어 모두 기본 곡선을 쓴다 |
| 그래프 값 G(입력) | `evaluateClipBrushGraph`: 점이 둘이면 직선 보간(두 x가 1e-8 안이면 첫 y), 하나 이하면 0, 셋이면 2차 베지에 하나(시작·조종·끝점)다. 넷 이상이면 이웃 점의 중점을 이음매로 삼는 2차 베지에 조각들(첫 조각은 첫 점에서 시작하고 마지막 조각은 마지막 점에서 끝난다) 가운데 입력이 든 조각을 쓴다. 조각은 `x(t) = 입력`을 근의 공식으로 풀어 처음 [0, 1)에 든 근의 y(t)이고, 그런 근이 없으면 시작·끝점을 잇는 직선이다. 점이 넷 이상일 때 입력이 NaN이면 NaN이다 | R1: 비교 방향, 근의 차례, 판별식이 NaN이면 중근 쪽으로 가는 것, 2차 계수가 1e-8 이하면 1차식으로 푸는 것까지 CSP의 식을 따랐다. R0: 그래프 64개를 입력 −0.25~1.25의 151점과 NaN에서, 따로 만든 계산(R1의 식을 옮긴 Python)과 비트까지 맞췄다 |
| 효과 계산(`applyClipBrushEffector`, 배정밀도): 기준값에 차례로 곱한다. 필압(0x10) `(1 − 최소) × G(필압) + 최소`, 기울기(0x20) `f32(최대 − 최소) × G(기울기) + 최소`, 속도(0x40) `(1 − 최소) × G(속도) + 최소`, 난수(0x80, 호출자가 난수 상태를 줄 때만) `(1 − 최소) × 난수 + 최소`, 입·출(0x100) `(1 − 최소) × 입출 계수 + 최소` | 최소·최대는 f32로 반올림해 쓴다. 그래프가 없는 효과는 건너뛴다. 난수는 3.9절의 선형 합동 생성기(상태 × 0x41C64E6D + 0x12D687, 32비트)를 한 번 돌린 상태의 비트 16~30을 32,768로 나눈 값이다. 입력은 점 칸에서 온다: 필압 +36, 기울기 +40, 속도 +44, 입·출 계수 +52(3.9절). 난수를 켜는지는 부르는 쪽이 정한다: 값 조회 함수는 켜지 않고, `clipBrushStamp`는 스프레이가 아닌 설정에서 켠다(29차 개정) | R1: 효과 계산 함수의 차례와 식이다. 이 함수는 0x1을 보지 않는다 |
| 값 조회(28차 개정, 29차 개정에서 귀속 정정): `clipBrushSize`, `clipBrushFlow`, `clipBrushThickness` | `clipBrushSize`: 비트가 0x1뿐이거나 구간이 폭 배율을 바로 쓰면(양 끝 점 플래그 0x1000, 3.9절) 주어진 크기 그대로, 아니면 효과를 건다. `clipBrushFlow`: 비트가 0x1뿐이거나 구간이 불투명도 배율을 바로 쓰면(0x2000) `FlowBase` 그대로, 아니면 효과를 건 값을 1로 누른다(1보다 클 때만. NaN은 그대로). `clipBrushThickness`: 0x1이 없으면 1, 0x1뿐이면 `ThicknessBase`, 아니면 효과를 건다. 셋 모두 난수를 켜지 않는다 | R1: CSP의 설정 값 조회 함수가 이렇게 구한다. 28차 개정은 이것을 획을 찍는 코드의 식으로 적었지만, 29차 개정에서 보니 저장된 획을 찍는 경로는 이 함수들을 부르지 않고 같은 규칙을 난수를 켜고 다시 계산한다(아래 행들). 이 함수들은 외곽선으로 채워 그리는 경로, 편집 코드, 효과를 점의 배율로 굳히는 코드가 부른다. 굳히는 코드는 폭 배율을 f32(효과를 건 크기 × 폭 배율 ÷ 브러시 크기)로, 불투명도 배율을 f32(효과를 건 흐름 × 불투명도 배율 ÷ `FlowBase`)로 바꾸고 점 플래그 0x1000·0x2000을 켠다(3.9절의 두 플래그는 효과가 배율에 이미 곱해졌다는 표시다). 외곽선 경로는 (`StyleFlag` & 0x4012) = 0x4000, 둘째 설정 없음, `MipmapIndexToPlot` 0 같은 조건을 모두 갖춘 설정에서만 고르며, 반지름은 효과를 건 크기 × 폭 배율에 `StyleFlag` 0x8이면 0.51, 그다음 0.1의 하한을 둔다(옮기지 않았다) |
| 한 번 찍는 값(29차 개정, `clipBrushStamp`): 저장된 획을 다시 그릴 때 CSP가 찍기마다 부르는 계산. 입력은 설정, 찍는 자리의 점 값(`ClipBrushStampPoint`), 획의 브러시 크기(반지름, 획 객체의 `brushSize`. 둘째 설정은 자기 `PenRadius`), 획의 난수 상태다 | 크기·불투명도·흐름·두께·회전·다음 찍기까지 선을 따라가는 거리·안티에일리어싱 단계·두께 축 표지(`StyleFlag` 0x40)·종이 질감 농도·좌우 뒤집기·끝 표지를 돌려준다. 점 값은 부르는 쪽이 구간의 두 끝 점(3.9절의 점 칸)에서 만든다: 필압·기울기·속도·입출 계수는 구간 안의 자리 t로 곧게 보간하고, 각도는 `interpolateClipBrushPenAngle`(차이를 가까운 쪽으로 돌려 보간한 뒤 감는다), 선의 방향은 `clipBrushLineDirection`(접선의 아크탄젠트, 0은 +x, 90은 +y)이다. 폭·불투명도 배율은 두 끝 점에 점 플래그 0x1000(폭)·0x2000(불투명도)이 모두 없으면 t로 보간하고, 둘 다 있으면 같게 보간하되 효과에서 난수 항만 건다(`directSize`·`directFlow`). 한쪽에만 있으면 플래그가 없는 쪽 점의 배율을 구간 내내 쓴다. 계산 차례(난수를 쓰는 차례이기도 하다)는 크기, 끝 모양 고르기, 회전, 두께, 간격, 불투명도, 흐름, 크기 하한, 흐름 보정, 종이 질감 농도, 부드러운 끝의 확대다 | R1: 찍기 계산 함수의 식·비교 방향·계산 차례·상수와 그 입력(펜 각도 보간, 선의 방향)을 읽었다. 난수 상태의 시작 값은 구간 첫 점의 +80이고 찍을 때마다 나아간다(3.9절). CSP의 선의 방향은 운영체제 수학 라이브러리의 아크탄젠트라 마지막 자리가 다를 수 있다 |
| 크기와 끝의 굳기 | 스프레이(`SprayFlag` 0x1)면 크기에 획의 브러시 크기를 쓰지 않고 `SpraySizeBase`에 `SpraySizeEffector`를 건다(난수 없음). 아니면 브러시 크기에 `SizeEffector`를 건다(비트가 0x1뿐이면 그대로, `directSize`면 난수 항만). 그 뒤 점의 폭 배율을 곱한다. 끝 모양 그림(`StyleFlag` 0x10)이거나 `Hardness`가 0.99999999 이상(NaN 포함)이면 굳은 끝(굳기 1), 아니면 부드러운 끝이다. 부드러운 끝은 크기가 3보다 크고 (1 − 굳기) × 크기가 25보다 크면 안티에일리어싱을 끈다. `antiAliasOff`를 주면 처음부터 0이다 | R1. 스프레이 설정의 효과는 난수 항을 걸지 않는다(회전의 난수는 건다). CSP가 이 계산에 안티에일리어싱을 끄라고 넘기는 경우가 있다(2값으로 그리는 대상으로 보이지만 확인하지 못했다) |
| 회전(`RotationEffector`, 정수 열) | 0x1이 없으면 0이다. 있으면 `RotationBase`에 펜 각도(0x10·0x20 가운데 하나라도 있을 때) 또는 선의 방향(0x40, 앞의 둘이 없을 때)을 더하고, 0x80이면 (난수 − 0.5) × `RotationRandom` × 360을, 끝 모양을 세로로 뒤집으면 180을 더한 뒤 감는다: 360보다 크면 360 이하가 될 때까지 360을 빼고, 0보다 작으면 0 이상이 될 때까지 더한다(360과 0은 그대로, NaN도 그대로. 아주 작은 음수는 360을 더할 때 반올림되어 360이 된다). `wrapClipBrushAngle`은 같은 결과를 큰 걸음(360 × 2의 거듭제곱)으로 먼저 줄여 구하고(2^56보다 작은 각도에서는 그 뺄셈·덧셈이 모두 정확해 한 번씩 뺀 것과 같다), 절댓값이 2^56 이상이거나 무한대면 null이다(`clipBrushStamp`는 그때 계산하지 않고 이유를 돌려준다) | R1: 찍는 계산은 늘 감는다(28차 개정에 적은 "더했을 때만 감는다"는 설정 값 조회 함수의 것이다). CSP는 360을 한 번씩 빼고 더하므로 2^56 이상인 각도에서는 끝나지 않거나 2 × 10^14번 넘게 돈다. 선의 방향은 `clipBrushUsesLineDirection`(회전 효과 둘 가운데 하나에 0x40이 있거나 `StyleFlag`에 0x10과 0x20이 모두 있다)이 참인 설정에서만 구하고 아니면 0이다. 비트 0x2·0x4·0x8을 시험하는 명령은 찾지 못했다(0x2는 설정 편집 코드가 입력 비트 0x10·0x20·0x40이 모두 없을 때 0x12를 켜는 자리에만 나온다). R0(5,818행): 3(0x1·0x2) 5,279행, 131(0x80 더함) 384행, 19(0x10 더함) 53행, 1 34행, 147(0x10·0x80 더함) 33행, 67(0x40 더함) 24행, 0 11행 |
| 두께 | `ThicknessEffector`에 0x1이 없으면 1이다(아래 하한도 없다). 있으면 비트가 0x1뿐일 때 `ThicknessBase`, 아니면 효과를 건 값(난수 포함)이다. 크기 × 두께가 1보다 작을 때만, 크기가 1 이상이면 두께를 1 ÷ 크기로, 아니면 두께가 1보다 작을 때 1로 올린다. 두께는 끝 모양의 한 축에 거는 배율이고 그 축은 `StyleFlag` 0x40으로 고른다(`thicknessAxisFlag`) | R1 |
| 간격(`AutoIntervalType`) | 0이면 계수가 `IntervalBase`(비트가 0x1뿐) 또는 `IntervalEffector`를 건 값(난수 포함)이다. 4·5가 아닌 나머지는 계수 = (max(굳기, 0.2) × −2.5 + 3.5) × k(1이면 0.12, 3이면 0.04, 그 밖은 0.08)이고, 두께가 1보다 작으면 max(두께, 0.01)을 곱한다. `StyleFlag` 0x8000이 있고 `advance`가 거짓이면 계수를 0.25 이하로 누른다. 거리 = 2 × max(크기, 0.1) × 계수다. 하한 m은 안티에일리어싱이 켜져 있고 두께가 1보다 작으면 max(두께, 0.5), 아니면 1이고, 거리가 m보다 작으면 거리를 m으로, 계수를 m × 0.5 ÷ max(크기, 0.1)로 바꾼다. 4·5는 거리 1이고, 크기가 3보다 크고 (1 − 굳기) × 크기가 4보다 크면 그 값의 0.25배다(5는 `IntervalBase`를 넘지 않는다). 이때 계수는 1이다 | R1. `advance`는 CSP가 넘기는 "센다" 표지다: 선의 방향을 쓰는 설정에서 획의 첫 점에 놓이는 찍기는 찍지 않고 다음 거리만 정하는 호출이고 그때 거짓이다(색을 섞는 합성 방식에서 더 나오는 경우는 따라가지 않았다). `StyleFlag` 0x8000이 없는 설정은 이 표지를 보지 않는다 |
| 불투명도·흐름 | 불투명도: `OpacityEffector`에 0x1이 없거나 비트가 0x1뿐이면 1, 아니면 1에 효과를 건 값(난수 포함, 1보다 크면 1)이다. 흐름과 따로 나가며 점의 불투명도 배율은 들어가지 않는다. 흐름: `FlowEffector`에 0x1이 없으면 1이고 점의 배율도 곱하지 않는다. 비트가 0x1뿐이면 `FlowBase`, `directFlow`면 `FlowBase`에 난수 항만(스프레이면 `FlowBase` 그대로), 아니면 효과를 건 값이고 여기에 점의 불투명도 배율을 곱한다 | R1 |
| 크기 하한·흐름 보정·종이 질감·끝 | 크기 하한은 크기가 1보다 작을 때만 본다: `StyleFlag` 0x8이면 0.51까지 올리고, 안티에일리어싱이 꺼져 있고 굳은 끝인 경우가 아니면 흐름에 크기를 곱하고 크기를 1로 둔다(모자란 크기를 흐름으로 바꾼다. 이 규칙은 0x8과 상관없다). 크기의 상한은 없다. 흐름 보정(`StyleFlag`에 0x4가 있고 0x1000이 없을 때): 간격 계수가 0.33보다 작으면 흐름에 3 × 계수를 곱하고, 두께가 1보다 작으면 두께로 나눈다. 종이 질감 농도는 `TextureFlag`에 0x1과 0x10이 모두 있을 때만 값이 있다: 0x20이 있거나 효과 비트가 0x1뿐이면 `TextureDensityBase`, 아니면 효과를 건 값(난수 포함, 1보다 크면 1)이다(획에 한 번 거는 질감과 거는 식은 3.20절). 끝으로 부드러운 끝은 크기에 (1.5 − 0.5 × 굳기)를 곱하고, 흐름은 (끝과 상관없이) 1로 누른다 | R1(28차 개정 8절에 남긴 "폭 배율을 곱한 뒤의 하한"이 이것이다) |
| 계산하지 않는 설정 | 리본 설정(`StyleFlag` 0x20), 끝 모양 그림 설정(`StyleFlag` 0x10이고 스프레이가 아님)인데 `chooseTip`이 없을 때, 효과 칸 열다섯 가운데 null(풀지 못한 칸)이 하나라도 있을 때(이 계산이 쓰지 않는 칸이어도), 감을 수 없는 회전 값이면 이유를 문자열로 돌려준다. 끝 모양 고르기는 부르는 쪽이 `chooseTip`으로 주고(`ClipBrushTipChoice`: 세로 뒤집기, 좌우 뒤집기, 끝), 크기 계산 뒤 회전 앞에 한 번 부른다. 끝 모양이 하나이고 뒤집기가 없으며 차례 방식이 "한 번씩만"이 아니면 `() => ({ flip: false })`가 CSP와 같다 | R1: 리본은 CSP가 다른 계산으로 그린다. 효과 칸을 풀지 못한 행에서는 CSP가 브러시 관리자 읽기를 끝내므로 찍을 설정이 없다. 끝 모양 고르기는 끝 모양 표(`BrushPatternStyle`)의 차례 방식에 따라 같은 난수 상태를 쓸 수 있고(무작위 차례, 무작위 뒤집기), 세로 뒤집기는 좌우 뒤집기와 180도 회전으로 그린다. 끝 모양을 다 쓴 "한 번씩만" 방식에서는 뒤집기를 정하지 않고 값은 끝까지 계산하되(난수도 쓴다) 찍지 않는다. 31차 개정부터 끝 모양 표를 읽고(`vectorBrushPictures`) 고르는 차례를 `createClipBrushTipPicker`로 준다(3.19절) |
| 열의 뜻(29차 개정, 찍기·그리기 준비 코드가 값을 쓰는 방식에서 확인한 것만) | 값을 바꾸지 않고 싣는다 | R1. `StyleFlag`: 0x4 흐름 보정, 0x8 크기 하한 0.51, 0x10 끝 모양 그림(굳은 끝), 0x20 리본(획 예측도 끈다), 0x40 두께 축, 0x1000 흐름 보정 막기(합성에도 넘긴다), 0x4000 외곽선 경로의 조건, 0x8000 간격 계수 누르기를 고른다. 색 효과(보조 색·색조·채도·명도)는 (`StyleFlag` & 0x30000) = 0x10000일 때만 꺼진다. 생성자 기본값 0x1C600은 0x200·0x400·0x4000·0x8000·0x10000이다. `MipmapIndexToPlot` n: 그리는 배율 1 ÷ 2^n. `AutoIntervalType`: 0 고정, 1·2·3 계수 0.12·0.08·0.04, 4·5 굳기에 따른 거리. `PatternStyle`·`TexturePattern`·`FixedSpray`: 다른 표(`BrushPatternStyle`·`BrushPatternImage`·`BrushFixedSpray`)의 행 번호이고 0은 없음이다. `TextureFlag`: 0x1 종이 질감, 0x10 찍기마다 농도, 0x20 효과 없이 기준 농도이고, 종이 질감의 화소 값은 0x100이 없으면 뒤집어(255 − 값) 쓴다. 0x200은 농도 강조다(31차 개정, 3.20절). `SprayFlag`: 0x1 스프레이, 0x2 고정 점, 0x10 크기 맞춤((`SprayFlag` & 0x11) = 0x11이거나 둘째 설정의 `StyleFlag`에 0x80000이 있을 때). `UseWaterColor`는 0과만 견주는 참·거짓이다. `WaterColorType`은 0·1·2이고 2는 수채가 없는 것과 같지 않다. `BlurKind`는 1인지만 보고 `WaterColorType` 1에서만 쓴다. `WaterEdgeStyle` 0은 `WaterEdgeAlphaPower`·`WaterEdgeValuePower`(`WaterEdgeFlag` 0x100이면 `WaterEdgeBlur`도), 1은 `WaterEdgeStrength`·`WaterEdgeVividness`를 쓴다. `MixColorBase`·`MixAlphaBase`는 `UseWaterColor`가 0이 아닐 때만 쓰고(효과에 0x1이 없으면 1, 비트가 0x1뿐이면 기준값 그대로, 아니면 효과를 건 값을 1로 누른다), `ColorExtension`도 그 길에서만 넘긴다(아니면 1·1·0). `DualCompositeMode`는 브러시 전용 0~12, `TextureComposite`는 종이 질감 전용 0~9의 열거다(레이어 합성 모드 번호가 아니다). `CompositeMode`는 레이어 합성 모드 번호(3.3절)를 쓴다. R0: 값은 모두 코드가 가르는 범위 안이었다(`StyleFlag`는 0x4·0x8·0x10·0x20·0x40·0x1000·0x4000·0x8000·0x10000만, `AntiAlias` 0~3, `AutoIntervalType` 0~3, `CompositeMode` 0·27·31, `TextureComposite` 0·2·4, `TextureFlag` 0·1·0x11·0x301, `SprayFlag` 0·1, `DualCompositeMode` 1, `ChangeDrawColorTarget` 1) |

**진단.** 경고(semantic)는 다음과 같다:

- `clip-brush-manager-missing`: `Canvas.BrushStyleManager` 열이 없거나, 값이 NULL·0이거나, 관리자 표·행이 없다(판독기가 읽지 않기로 한 경우는 글에 적는다).
- `clip-brush-manager-ambiguous`: 열쇠에 맞는 관리자 행이 둘 이상이라 처음 행을 따랐다.
- `clip-brush-table-missing`: `BrushStyle`·`BrushEffectorGraphData` 표나 그 `MainId`·`CanvasId` 열이 없다.
- `clip-brush-chain-invalid`: 열쇠가 겹치는 행, 되돌아오는 사슬, 없는 행을 가리키는 번호, 수가 아닌 번호 칸.
- `clip-brush-style-unresolved`: 사슬 밖이거나 표에 없는 설정 번호, 읽지 못한 둘째 설정.
- `clip-brush-effector-invalid`
- `clip-brush-value-invalid`(29차 개정): 수가 아니거나 유한하지 않은 수 칸에 기본값을 실었다.
- `clip-brush-graph-missing`
- `clip-brush-graph-invalid`: 그래프를 풀지 못했다.
- `clip-brush-unreadable`: 판독기가 실패해 그때까지 만든 설정만 실었다. 중단 신호는 그대로 던진다.

판독기의 규칙으로 읽은 자리(수가 아닌 칸, 되돌아오는 사슬, 한도)는 진단 글에 "CSP처럼"이라고 적지 않는다. 한도 진단(`unsupported`의 resource)은 `clip-brush-chain-too-long`(표의 행이 `maxChainRows`를 넘어 그 표를 읽지 않았거나, 같은 번호의 행이 `maxSameIdRows`를 넘어 그 번호를 읽지 않았다)과 `clip-brush-graph-too-large`다. 설정·그래프는 번호를 `MainId`로 묶어 읽는다. 묶음은 번호 500개나, 번호마다 표에 있는 행 수(다른 캔버스의 행 포함)의 합이 2,048행을 넘기 전에서 끊고, 묶음의 행 한도가 그 합이라서 같은 `MainId` 행이 다른 번호의 행을 밀어내지 않는다. 묶음 조회 앞과 설정 500개를 만들 때마다 `pace()`로 양보한다(5.3절). `BrushStyleManager`에 `FirstGraphData` 열이 없으면 그래프 사슬이 비어, 그래프를 가리키는 효과는 모두 기본 곡선을 쓴다.

### 3.14 타임라인과 키프레임 (31차 개정)

애니메이션 폴더의 셀은 레이어 표에 모두 보이는 레이어로 저장된다. 현재 프레임에 어느 셀이 보이는지는 타임라인만 안다. 30차 개정까지는 타임라인을 읽지 않아 모든 셀이 겹쳐 나왔다. 이번 개정은 저장된 현재 프레임에서 보이는 레이어와 키프레임의 변환·불투명도를 정한다. 다른 프레임이나 재생은 다루지 않는다. 표를 읽고 셀을 고르는 일은 `chunked-sqlite-timeline.ts`, 동작 문서의 배치와 값의 계산은 `chunked-sqlite-motion.ts`, 변환과 읽을 그림을 정하는 일은 `chunked-sqlite-keyframe.ts`가 한다.

| 항목 | 구현 | 근거 |
| --- | --- | --- |
| 현재 타임라인: `Project.ProjectCutBank` → `AnimationCutBank`(`MainId`)의 `FirstTimeLine`에서 `TimeLine.NextTimeLine`으로 이어진 사슬의 `CurrentIndex`번째 | 결과의 `timeline`(`id` `frameRate` `currentFrame` `startFrame` `endFrame`). 표가 없거나 `Enable`이 0이면 null이고 아무것도 숨기지 않는다. 프레임은 0부터 센다 | 표의 연결은 S1 08, 차례와 `Enable`은 R1. R0: 26개 모두 `AnimationCutBank` 행이 있고, 타임라인은 6개에 하나씩 있다(`CurrentIndex` 0, `Enable` 1). 나머지 20개는 `FirstTimeLine`과 `Enable`이 0이다. 꺼진 타임라인이 있는 파일은 R0에 없다 |
| 항목: `TimeLine.FirstTrack`에서 `Track.TrackNextIndex`로 이어진다. `LayerUuidWithTrack`(16바이트)이 하이픈을 뺀 `Layer.LayerUuid`다. `TrackKind`는 1000 폴더, 2000·2002 애니메이션 폴더, 2001 레이어, 2003 용지, 2005 2D 카메라, 4001 오디오 | 레이어마다 `timeline`(`kind` `active` `values`) | 연결은 S1 08, 종류는 R1과 R0(여섯 파일의 124행이 모두 사슬에 있고 레이어와 맞았다). 2002는 R0에 없다 |
| 저장된 값 `Track.TrackValueMap`(빅엔디언): `u32 첫 항목의 자리`(8), `u32 항목 수`, 항목마다 `u32 항목 길이`(자신 포함), 이름과 글자표(각각 `u32 길이` + UTF-16BE), `u32 형`(0 f64, 2 i32, 3 f64 둘), 값 | 동작 문서가 정하지 않은 이름에만 쓴다 | R1, R0. 저장된 값은 저장할 때의 프레임을 따르지 않을 수 있다: R0의 두 파일은 저장된 셀 이름이 현재 프레임의 곡선 값과 달랐고, 미리보기는 곡선 값과 맞았다 |
| 동작 문서: `TrackActionMixer2`(배정도)가 있으면 그것을, 없으면 `TrackActionMixer`(단정도)를 쓴다. 외부 청크이고 `u32le 길이` 뒤에 zlib이다 | 푼 문서를 노드 나무로 읽는다(아래). 단정도 문서는 CSP처럼 길이가 1e-8 이하인 구간을 버리고, 1e-4프레임 안에 있는 구간 경계를 프레임에 맞춘다. 키의 자리를 프레임에 맞추는 규칙은 옮기지 않았다(1e-4프레임보다 작은 차이라 결과가 같다) | R1, R0(문서 240개: 단정도 124, 배정도 116) |
| 문서의 틀: `"cmt "`, 판 `"0100"`(단정도) 또는 `"0110"`(배정도), `"binc"`, `u32 CRC-32`, `u32 문자열 수`, 문자열(`u8 길이` + UTF-8), 노드. 처음 문자열 22개는 형의 이름이다(`null`, 정수 여섯, `Single`, `Double`, `String`, 2·3성분, `Quat`, `Matrix44`와 그 배열들) | 문자열 수·노드 수·깊이에 한도를 둔다. CRC-32는 맞는지 확인한다 | R1, R0(CRC-32 240개 모두 맞음) |
| 노드: (배정도 문서만 `u32` 셋: 16, 속성 수의 자리, 자식 수의 자리), `u32 이름`, `u32 형`, 값, `u32 속성 수`와 이름·형·값, `u32 자식 수`와 자식 | 구간(`TimeClip`의 시작·끝·배속, `MotionClip`), 문서의 `TimeInfo`, 값(`Param`)과 곡선(`FCurve`)을 읽는다 | R1, R0 |

**재생 규칙(R1).** 문서의 시각은 1/60초 단위이고 t = 프레임 × 60 ÷ `FrameRate`다.

- 구간은 시작 ≤ t < 끝일 때 켜진다. `TrackOptionFlag`의 비트 0x100이 켜진 항목은 구간 안에서만 보이고, 폴더면 그 안까지 보이지 않는다. 꺼진 항목은 `Visibility` 값을 따르며 값이 없으면 보인다.
- 어느 구간에도 들지 않으면 값은 앞에서 가장 가까운 구간(끝 ≤ t), 없으면 첫 구간에서 온다. 동작 안의 시각은 구간 안에서 선형으로 옮기고 양 끝에서 자른다.
- 값은 구간의 `Param`에서 시작하고(없으면 저장된 값) 곡선이 있으면 그 값이다. 곡선은 동작 시각 + 0.001에서 읽는다(두 성분 값은 0.001을 더하지 않는다).
- 키 사이: 상수, 직선, 에르미트. 에르미트는 v₀ + Δv·s²(3 − 2s) + Δ·s·(s − 1)·(오른쪽 기울기₀·(s − 1) + 왼쪽 기울기₁·s)이고 Δ는 두 키의 시간 간격이다.

**셀 고르기(R1, R0).** 애니메이션 폴더는 `ImageCelName` 값의 글자표와 이름(`LayerName`)이 같은 자식 하나만 보인다. 같은 이름이 여럿이면 가장 아래 레이어다. 맞는 자식이 없거나 글자표가 비면 셀이 모두 숨는다. 값의 수(셀의 차례)는 쓰지 않는다. `ImageCelName` 값이 아예 없으면 셀의 표시 값을 그대로 둔다(R1만). `Layer.AnimationCelCurrentUuid`는 지금 보이는 셀을 가리키지 않는다. 숨긴 레이어는 `timelineHidden`이고 `effectiveVisible`에 반영한다.

**키프레임의 변환.** `TimeLineLayerKeyFrameEnabled`가 1인 레이어는 자기 항목의 값으로 옮겨진다(식은 S1 08, 좌표와 대상은 R1).

- 점 p는 위치 + R(회전)·diag(배율 x, 배율 y)/100·(p − 중심)으로 간다. 회전은 화면에서 시계 방향의 도이고, 중심과 위치는 캔버스 좌표다. 값의 이름은 `ImageCenter` `ImagePosition` `ImageRotation`과, 폴더·카메라의 `ImageScale`(하나) 또는 레이어의 `ImageAspectScale`(둘)이다. 없는 값은 (0, 0), 100%, 0이다.
- 불투명도는 `Opacity`(퍼센트)를 round(값 × 256 ÷ 100)으로 바꾼 값이다.
- 그림은 변환 전 원본(`TimeLineOriginalMipmap`, 이미지 소재면 `ResizableOriginalMipmap`)에서 읽는다. 원본 화소의 캔버스 자리는 `LayerOffset` + `TimeLineRenderOriginalOffset` + 화소 번호다. 원본이 없으면 렌더 밉맵을 읽는데, 이미 변환된 그림이라 `transform`을 싣지 않는다.
- 벡터·텍스트·채움은 변환을 `transform`에 싣고 `clip-layer-transform-not-applied`로 알린다.
- 애니메이션 폴더 안의 레이어는 자기 항목이 아니라 폴더의 변환을 쓴다. 키프레임이 켜진 일반 폴더의 변환은 안의 모든 것에 걸린다.
- 마스크는 `Mask`로 시작하는 자기 값과 자기 원본(`TimeLineOriginalMaskMipmap`, `TimeLineMaskOriginalOffset`)을 갖는다. 애니메이션 폴더 안의 마스크는 폴더의 그림 변환을 쓴다(R1만).
- 2D 카메라 폴더의 값은 내보내기에만 쓰이고 캔버스의 그림을 옮기지 않는다(R0).

**R0에서 확인한 것.**

- 셀 규칙: 래스터만 합성해 CSP의 저장된 미리보기와 견주었다. 모든 셀을 그리면 100.262(평균 차)이던 파일이 0.000, 24.502이던 파일이 0.000, 14.450이던 파일이 0.065가 되었다. 나머지 세 파일(56.212 → 45.009, 86.336 → 77.064, 72.999 → 62.801)에 남은 차이는 그 비교가 그리지 않은 벡터·이미지 소재·색 때문이다. 현재 프레임에 보이는 잎은 여섯 파일에서 37 → 6, 674 → 47, 79 → 11, 506 → 15, 434 → 13, 101 → 7개다.
- 같은 규칙을 따로 만든 계산과 견주어 항목 124개가 모두 같았다.
- 변환이 있는 레이어는 이미지 소재 하나, 키프레임 레이어 둘, 키프레임 폴더 하나, 카메라 폴더 하나뿐이고 회전은 모두 0이다. 이미지 소재의 원점을 `LayerOffset`으로 놓으면 미리보기와의 중앙값 차가 0.00이고, 다른 원점 넷은 0.67~25.00이다.

**한도와 진단.** `TimeLine`·`Track` 표마다 65,536행(`CLIP_TIMELINE_LIMITS.maxRows`), 푼 문서의 합 64 MiB(`maxTotalBytes`), 문서 하나 4 MiB·문자열 65,536개·노드 65,536개·깊이 32(`CLIP_MOTION_LIMITS`), `TrackValueMap` 16 KiB. R0의 최대는 55행, 문서 하나 6,971바이트, 문자열 184개, 노드 53개, 깊이 6, 값 칸 272바이트다. 진단은 `clip-timeline-table-missing` `clip-timeline-chain-invalid` `clip-timeline-value-invalid` `clip-timeline-motion-unreadable` `clip-timeline-unreadable`(경고)과 `clip-timeline-too-long`(한도)이다. 읽지 못하면 셀을 숨기지 않는다.

**하지 않는 것.** 다른 프레임, 라이트 테이블, 어니언 스킨(저장된 미리보기에는 들어 있을 수 있다), 카메라의 내보내기 변환, 소리.

### 3.15 클리핑의 기준과 통과 폴더 (31차 개정)

`LayerClip` 비트 0이 켜진 레이어가 실제로 무엇에 잘리는지, CSP가 어떤 순서로 합치는지를 적는다. 규칙은 R1이고, 표에 R0로 확인한 것을 함께 적었다. 기준과 표시 여부는 `chunked-sqlite-layer-clipping.ts`가 정해 `clipBase`(기준 레이어의 차례, 없으면 null)·`effectiveVisible`·`passThrough`에 싣는다. 합치는 일은 앱의 변환기와 캔버스가 한다(5.5절).

| 항목 | 규칙 | 확인 |
| --- | --- | --- |
| 기준 찾기 | 같은 폴더에서 아래로 가며 처음 만나는, 클리핑이 꺼진 레이어다. 사이의 클리핑된 레이어는 모두 같은 기준을 쓴다 | R0: 클리핑된 레이어 344개 모두 기준이 있다 |
| 기준이 될 수 없는 레이어 | 색조 보정, 통과 폴더, 선택 영역 레이어, 오디오·보이스 레이어, 출력 속성이 보통이 아닌 레이어다. 처음 만난 레이어가 이 가운데 하나면 더 내려가지 않고 기준이 없는 것으로 본다 | R1만 |
| 잘리지 않는 레이어 | 애니메이션 셀(애니메이션 폴더 바로 아래의 레이어)과 출력 속성이 보통이 아닌 레이어는 클리핑이 켜져 있어도 기준이 없다 | R1만(R0에는 클리핑된 셀이 없다) |
| 기준이 없을 때 | 자르지 않고 그대로 그린다 | R1 |
| 기준이 숨었을 때 | 클리핑된 레이어도 그리지 않는다. 타임라인이 숨긴 기준도 같다 | R1만 |
| 기준이 비어 있을 때 | 클리핑된 레이어는 아무것도 그리지 않는다 | R0: 빈 폴더에 클리핑한 전면 레이어가 미리보기에 없다(앞선 판은 그 레이어가 쪽 전체를 덮었다) |
| 출력 속성 | `OutputAttribute`가 NULL이 아니면 그 값, 아니면 옛 열 `DraftLayer`가 0이 아닐 때 1, 그 밖은 0. 0이 보통, 1이 밑그림이다 | R1. R0: `DraftLayer`는 모두 NULL이고 `OutputAttribute` 3이 작품 정보 레이어 6개에 있다 |
| 선택 영역·오디오·보이스 | 각각 `SelectAreaLayerInfo`·`AudioLayer`·`VoiceSpeakParam`이 NULL이 아닌 레이어다. 종류는 `audio`를 더했다(앞선 판은 3D로 갈랐다) | R1. R0: 오디오 레이어 3개, 나머지는 없다 |
| 통과 폴더 | `LayerComposite`가 30이고, 레이어 효과가 모두 꺼져 있고, 표현색 미리보기가 꺼진 폴더다. 아니면 보통 합성의 폴더로 따로 합친다 | R1. R0의 통과 폴더에는 효과가 없다 |

**묶음을 합치는 순서(R1, R0).** 폴더의 자식을 아래에서 위로 그리다가, 보이는 기준 위에 보이는 클리핑 레이어가 하나라도 있으면 묶음을 시작한다.

1. 기준을 빈 버퍼에 불투명도 100%, 보통 합성으로 그린다. 기준의 레이어 컬러는 이때 걸린다.
2. 클리핑된 레이어를 아래부터 차례로 버퍼에 그린다. 저마다의 불투명도와 합성 모드를 쓴다. 이때 버퍼의 알파는 바뀌지 않고, 식은 버퍼를 불투명한 바탕으로 본다: 색 = B + α·(f(B, C) − B). 버퍼의 알파가 0인 화소는 그대로다. 그래서 결과는 "기준의 색으로 채운 불투명한 판에 차례로 섞고 마지막에 기준의 알파를 곱한 것"과 같다.
3. 묶음이 끝나면 버퍼를 기준의 불투명도와 합성 모드로 바탕에 얹는다.

톤 효과의 "불투명도 반영"이 켜진 기준은 3에서 불투명도 100%로 얹는다(R1만).

**폴더.** 통과가 아닌 폴더는 자식을 투명한 버퍼에 합친 다음 폴더 마스크 → 불투명도 → 합성 모드로 얹는다. 통과 폴더는 바탕을 베낀 버퍼에 자식을 그리고, 그 버퍼로 폴더의 불투명도와 마스크만큼 바탕을 갈음한다.

**R0에서 확인한 것.** 묶음이 기준의 합성 모드로 얹히는지는 한 파일의 오버레이 기준과 그 위의 레이어 둘로 확인했다. 레이어마다 따로 얹는 모형과 묶음 모형의 결과가 다른 27,572화소 가운데 98.1%에서 묶음 모형이 미리보기에 가까웠다(평균 차 12.86과 25.12). 저장된 렌더만으로 합성하면 파일 하나는 평균 차 0.030, 다른 하나는 0.000이다. 기준은 보이는 묶음 가운데 래스터 58개, 폴더 32개, 벡터 12개, 채움 6개이고 색조 보정은 없다. 폴더가 기준인 묶음도 같은 차례로 합친다. 곱하기 폴더에 흰 래스터를 클리핑한 파일은 폴더의 색과 래스터를 먼저 합친 그림을 곱해야 미리보기의 흰 자리가 나온다. 래스터를 따로 곱한 그림과 결과가 다른 5,630화소에서 미리보기와의 평균 차가 65.23에서 11.05로 줄었다(7.2절).

### 3.16 레이어 컬러와 표현색 (31차 개정)

CSP는 저장된 그림을 그대로 두고 캔버스에 얹을 때 색을 바꾼다. 레이어 컬러(`DrawColorEnable`과 `DrawColorMain`·`DrawColorSub`)와 표현색(`LayerColorTypeIndex`와 검정·흰색 체크), 표현색 미리보기(`PreviewColorType*`)가 여기 든다. 판독기는 값을 `drawColor` `drawColorEnabled` `drawSubColor` `expressionColor` `previewColor`에 싣고, 바꾸는 식은 `chunked-sqlite-layer-color.ts`에 함수로 둔다. 가져오기의 `pixels`에는 적용하지 않는다(부르는 쪽이 `recolorClipPixels`·`convertClipPreviewPixels`를 건다).

**밝기(R1).** Y = (0.298912·R + 0.586611·G + 0.114478·B) ÷ 255를 0~1로 자른 값이다. 아래의 "사상"은 밝기 0을 주 색에, 255를 보조 색에 놓고 그 사이를 섞는 것이다. 주 색의 기본값은 검정, 보조 색(`DrawColorSub*`)이 NULL이거나 없으면 흰색이다.

| 대상 | 규칙 | 근거 |
| --- | --- | --- |
| 화소 | v = 회색 값, 색이면 trunc(Y × 255). v가 0이면 주 색, 255면 보조 색, 아니면 u = (v × 0x101 + 1) >> 1로 (보조 색·u + 주 색·(0x8000 − u) + 0x4000) >> 15. 알파는 그대로다 | R1 |
| 색이 없는 화소(덮임만 저장된 그림) | 모두 주 색 | R1, R0(덮임만 있는 이미지 소재를 검정으로 칠한 결과의 평균 차 4.36, 회색으로 두면 51.30) |
| 벡터·글자·채움의 색, 표현색이 컬러 | 레이어 컬러가 켜졌을 때만 사상 | R1 |
| 표현색이 모노크롬이고 검정·흰색이 모두 켜짐 | Y ≥ 0.5면 보조 색, 아니면 주 색 | R1 |
| 표현색이 그레이이고 둘 다 켜짐 | 사상 | R1 |
| 흰색만 켜짐 | 레이어 컬러가 꺼져 있으면 모두 흰색, 켜져 있으면 모두 주 색 | R1 |
| 검정만 켜짐 | 모두 주 색(기본은 검정) | R1 |
| 채움 레이어 | 채움 설정의 색에 위 규칙을 건다. 용지는 `DrawColorMain`을 그대로 쓴다 | R1. R0: 분홍 단색에 흰 레이어 컬러를 건 채움이 미리보기에 흰색으로 보인다 |
| 폴더 | 안의 레이어로 물려지지 않는다. 폴더를 합친 그림에 한 번 건다 | R1, R0 |

사상은 Y에 대해 1차식이라, 보통 합성으로 겹친 자식마다 폴더의 사상을 걸어도 합친 그림에 건 것과 같다. 변환기는 이 성질로 폴더의 색을 안의 레이어마다 건다. 자식에 다른 합성 모드가 있으면 같지 않다. 폴더에 색이 있는 R0 파일에서 폴더의 색을 무시하면 달라지는 21,221화소의 평균 차가 168.12, 걸면 49.53이다(나머지는 그 비교가 그리지 않은 것). 클리핑 묶음의 기준은 버퍼에 그릴 때 자기 색이 걸리고, 버퍼를 얹을 때는 걸리지 않는다. 레이어 컬러가 켜진 통과 폴더는 R1로 보면 바탕을 베낀 버퍼 전체에 색이 걸리지만 R0에 없어 보통 폴더처럼 다룬다.

**표현색 미리보기(R1).** 폴더가 아닌 레이어에서 `UsePreviewColorType`이 0이 아니고, 여섯 열(`PreviewColorType`의 `Index` `BlackChecked` `WhiteChecked` `ApplyOpacity` `ThresholdImage` `ThresholdAlpha`)이 모두 NULL이 아니며, 번호가 1(그레이)이나 2(모노크롬)일 때 켜진다. 기준값은 32비트 값의 맨 위 바이트이고 0이면 1로 본다. 알파가 0인 화소는 그대로 두고 다음처럼 바꾼 뒤 레이어 컬러를 건다.

- 모노크롬: 불투명도 반영이 켜져 있으면 알파에 레이어의 불투명도를 곱해 알파 기준값과 견준다. 기준보다 작으면 투명하다. 검정과 흰색이 모두 켜져 있으면 trunc(Y × 255)가 이미지 기준값보다 작을 때 검정, 아니면 흰색이고 알파는 255다. 하나만 켜져 있고 "색을 알파로"가 켜져 있으면 그 색 쪽의 화소만 남고 나머지는 투명하다. "색을 알파로"가 꺼져 있으면 모두 켜진 색이다. 불투명도 반영이 켜진 레이어는 얹을 때 불투명도 100%다.
- 그레이: 둘 다 켜져 있으면 v, 하나만 켜져 있고 "색을 알파로"가 켜져 있으면 흰색만일 때 흰색에 알파 a·v ÷ 255, 검정만일 때 검정에 알파 a·(255 − v) ÷ 255다.

미리보기가 켜진 레이어는 통과 폴더 판정(3.15절)에서도 쓴다. 마스크의 표현색 미리보기(`UsePreviewMaskColorType`)는 R0에서 모두 NULL이고 분석하지 않았다.

**그리는 한계.** `clipDrawnLimits`는 표현색이 그림의 어떤 성질을 없애는지 알려 준다. 모노크롬은 계단 진 가장자리만 있고(`isAliased`), 검정이나 흰색 하나만 켜진 그레이·모노크롬은 색 없이 덮임만 있다(`isCoverageOnly`). 끝 모양 그림을 칠할 때 쓴다(3.19절).

**R0의 분포.** 캔버스의 기본 표현색은 다섯 파일이 모노크롬이고 나머지는 컬러다. 벡터 레이어는 대부분 컬러이고, 그 다섯 파일에 모노크롬 39개(검정만 켜진 6개 포함)와 그레이 3개가 있다. 레이어 컬러가 켜진 폴더는 세 파일의 13개, 보이는 래스터는 2개다. 미리보기가 켜진 레이어는 한 파일의 7개다. 용지는 흰색이고 하나만 (238, 237, 239)다.

### 3.17 합성 모드의 식 (31차 개정)

`LayerComposite` 번호마다 CSP가 레이어를 얹는 식이다(R1). 판독기는 번호와 이름만 싣는다(3.3절). 식은 앱의 변환기가 Studio의 모드를 고르고, Studio의 화면이 Canvas에 없는 모드를 섞을 때 쓴다(5.5절). B는 바탕, C는 위의 색이고 모두 0~1이다. α = 화소 알파 × 불투명도(0~256) ÷ 256 × 마스크다.

바탕이 불투명하면 결과 = B + α·(f(B, C) − B)다. 바탕이 반투명하면 f(B, C)와 C를 바탕의 알파로 섞는다(W3C 합성 명세의 분리형 식과 같다). 클리핑된 레이어를 묶음의 버퍼에 그릴 때는 바탕을 불투명하게 본다(3.15절).

| 모드 | f(B, C) |
| --- | --- |
| 어둡게 · 밝게 | min(B, C) · max(B, C) |
| 곱하기 · 스크린 | B·C · B + C − B·C |
| 색상 번 | 1 − (1 − B) ÷ C (B가 1이면 1, C가 0이면 0) |
| 선형 번 · 감산 | max(0, B + C − 1) · max(0, B − C) |
| 색상 닷지 | B ÷ (1 − C) (B가 0이면 0) |
| 발광 닷지 | 색상 닷지에 αC를 넣는다. 결과를 α로 다시 섞지 않는다 |
| 더하기 | min(1, B + C) |
| 더하기(발광) | min(1, B + αC). 결과를 α로 다시 섞지 않는다 |
| 하드 라이트 · 오버레이 | C가 0.5보다 작으면 곱하기, 아니면 스크린 · B와 C를 바꾼 하드 라이트 |
| 소프트 라이트 | W3C 식 |
| 비비드 라이트 | C < 0.5면 1 − (1 − B) ÷ 2C, 아니면 B ÷ (2 − 2C). B와 상관없이 C가 0이면 0, 1이면 1 |
| 선형 라이트 | B + 2C − 1 |
| 핀 라이트 | C < 0.5면 min(B, 2C), 아니면 max(B, 2C − 1) |
| 하드 믹스 | B + C ≥ 1이면 1, 아니면 0. B가 128/255보다 작으면 1/255만큼 더 밝아야 1이다(검은 바탕에는 흰색을 얹어도 0이다) |
| 차이의 절댓값 · 제외 | \|B − C\| · B + C − 2B·C |
| 색조 · 채도 · 색 · 명도 | W3C의 비분리형 식(가중치 0.30, 0.59, 0.11) |
| 어두운 색 · 밝은 색 | 그 가중치의 밝기를 0~255의 정수로 반올림해 견주고, 두 색 가운데 하나를 통째로 고른다. 같으면 C다 |
| 나누기 | B ÷ C (B가 0이면 0, C가 0이면 1) |

**Canvas와 견주면.** 어둡게·밝게·곱하기·스크린·색상 번·색상 닷지·오버레이·소프트 라이트·하드 라이트·차이·제외·색조·채도·색·명도는 Canvas의 같은 이름과 반올림만 다르다. 더하기(발광)은 Canvas의 `lighter`와 같다. 더하기, 선형 번, 감산, 나누기, 비비드·선형·핀 라이트, 하드 믹스, 어두운 색·밝은 색은 Canvas에 같은 모드가 없다. 이 열 가지는 Studio의 화면이 Canvas의 연산 여러 번으로 섞는다(5.5절). 발광 닷지도 Canvas에 없고, 색을 αC로 바꾸고 알파를 1로 한 색상 닷지와 같다.

**R0에서 확인한 것.** 이 식으로 래스터를 합성하면 더하기·선형 번·색상 닷지·하드 라이트가 든 파일의 결과가 미리보기와 평균 0.357 차이다. 변환기가 발광 계열을 따로 다루자 다른 파일의 쪽 전체 평균 차가 2.788에서 0.856으로 줄었다. 앞의 파일은 더하기를 화소를 보고 가까운 모드로 바꾸자 3.936에서 2.280으로, 화면이 더하기와 선형 번을 그대로 섞게 하자 0.734로 줄었다.

CSP에는 레이어 말고 다른 곳(채움과 획의 합성 등)에 쓰는 함수 묶음이 하나 더 있다. 분석하지 않았다.

### 3.18 이미지 소재의 놓기 정보와 그리기 (31차 개정)

이미지 소재 레이어는 원본 그림(`ResizableOriginalMipmap`)과 놓는 법(`ResizableImageInfo`)으로 저장되고 CSP가 열 때 캔버스 크기로 다시 그린다. R0의 소재 레이어 13개에는 그린 결과가 하나도 저장되어 있지 않아, 30차 개정까지는 이 레이어가 비어 나왔다. 이번 개정은 원본의 픽셀을 `pixels`로, 놓는 법을 `ClipLayer.material`로 싣고(`chunked-sqlite-material.ts`), 캔버스에 그리는 함수를 따로 둔다(`chunked-sqlite-material-paint.ts`의 `paintClipMaterial`). 배치와 식은 R1이고 R0의 BLOB 13개와 S1 03의 서술에 맞춰 보았다.

| `ResizableImageInfo`의 칸(빅엔디언) | 뜻 |
| --- | --- |
| +0 · +4 · +8 `u32` | 머리 길이(120), 점 하나의 길이(16), 점의 수 |
| +12 `u32` | 변형의 종류: 0·1 배율과 회전, 2 원근, 3 메시, 4 퍼펫 |
| +16 · +20 `u32` | 타일을 쓰는지, 타일 방식 비트: 0x2 가로로 되풀이, 0x1 세로로 되풀이, 0x10 되접기, 0x20 뒤집기 |
| +24 · +28 `u32` | 점의 가로·세로 개수(R0와 S1의 모든 파일에서 2 × 2) |
| +32 · +36 `u32` | 원본의 폭·높이 |
| +40 · +48 `f64` | 배율 x·y(1이 원본 크기, 음수면 뒤집힘) |
| +56 `f64` | 회전(도, 시계 방향) |
| +64 · +72 `f64` | 놓는 자리(레이어 화소. 캔버스는 `LayerOffset`을 더한다) |
| +80 · +88 `f64` | 그 자리에 오는 원본의 점 |
| +96 `u32` · +100 · +104 · +108 · +112 · +116 | 품질, 벡터의 굵기도 바꾸는지, 옛 타일 자리, 가로세로 비율 고정, 벡터 변형용, 원근에서 줄인 원본을 쓰는지. 머리 길이보다 앞에 있는 칸만 있고, 없으면 품질은 3, 나머지는 1이다 |
| 머리 뒤 | 점마다 `f64 x`·`f64 y`(윗줄부터 왼쪽에서 오른쪽으로) |

CSP는 이 칸들을 검사하지 않는다. 판독기는 길이·개수·유한한 값·점의 범위를 확인하고, 맞지 않으면 `clip-layer-material-info-invalid`로 알린다.

**놓는 식.** 원본의 점 p는 자리 + R(회전)·diag(배율)·(p − 기준점)에 놓인다. 레이어에 키프레임이 켜져 있으면 키프레임의 변환이 이 값을 갈음하고 변형의 종류·타일·품질은 그대로 쓴다. 애니메이션 폴더의 변환은 놓은 그림에 한 번 더 걸린다(3.14절). 원근 변형은 저장된 네 점을 쓴다. 키프레임이 있으면 네 점을 새 배율 ÷ 저장된 배율만큼 늘리고, 새 회전 − 저장된 회전만큼 돌린 다음 새 자리로 옮긴다.

**그리는 길.** 종류 0은 회전을 무시하고 축에 나란한 사각형으로 늘인다. 종류 1은 회전이 1e-8 이하면 같은 길, 아니면 돌려 그린다. 종류 2는 네 점의 원근이다. 메시와 퍼펫은 옮기지 않았다(`shape`는 알려 주고, 앱은 배율과 회전만 적용해 알린다).

- 축에 나란한 사각형은 네 변을 trunc(변 ± 0.50000001)로 화소에 맞춘다. 폭이나 높이가 0이면 그리지 않는다. 타일의 주기는 맞춘 크기다. 배율이 ±1이면 원본을 그대로 베낀다. 돌려 그리는 길은 맞추지 않는다.
- 타일은 원본의 축을 따라 정수 화소 좌표로 되풀이하고, 보간의 이웃 화소도 되풀이한 자리에서 읽는다. 되접기는 한 칸 건너 거울에 비춘 그림이다. 뒤집기는 모든 칸을 좌우로, 가로로 되풀이하지 않을 때만 상하로 뒤집는다. 타일을 쓰지 않으면 방식 비트를 보지 않는다.
- 품질(축에 나란한 길): 1 가까운 화소, 3 쌍선형, 4 바이큐빅(a = −1), 5 면적 평균, 0과 2 자동(두 축의 원본 ÷ 대상 비율의 평균이 0.5보다 작으면 가까운 화소, 2 이하면 쌍선형, 크면 줄이는 필터. 타일이나 뒤집기가 있으면 쌍선형). 돌리거나 원근인 길: 0·3 쌍선형, 1 가까운 화소, 2·4 바이큐빅, 5 면적 평균, 6 이상 가까운 화소.
- 줄여 그릴 때는 배율보다 작지 않은 가장 작은 밉맵 단계를 쓴다(최대 8단계, 긴 변 64px 이상, 타일은 4px 이상). R0에는 원본 단계의 블록만 저장되어 있어 줄인 단계를 2×2 평균으로 만든다.
- 보간은 알파로 가중한다. 원본에 덮임만 있으면 레이어의 주 색으로 칠한다(3.16절). 표현색 미리보기는 그린 뒤 캔버스 해상도에서 건다.
- +104가 0이 아닌 옛 타일 자리는 옮기지 않았다(R0는 모두 0). 음수 좌표에서 되접기가 1화소 어긋나는 CSP의 동작도 옮기지 않았다.

**R0에서 확인한 것.** 13개 모두 종류 0, 회전 0, 점 2 × 2다. 가로 타일이 켜진 소재 하나는 캔버스 왼쪽 끝(0~2열)과 오른쪽 끝(1497~1499열)이 되풀이된 그림과 중앙값 차 0.0이고, 흰색으로 비워 두면 111이다. 세로와 가로로 되풀이하는 250 × 250 소재는 검정으로 칠했을 때 평균 차 4.36, 회색은 51.30, 그리지 않으면 31.05다. 쪽 전체의 평균 차는 4.98에서 0.69로(소재 하나), 7.42에서 5.23으로(소재 다섯) 줄었다. 돌린 소재, 원근, 되접기, 뒤집기는 R0에 없어 R1과 합성 시험으로만 확인했다.

**한도와 진단.** BLOB은 65,536바이트까지 읽는다. 진단은 `clip-layer-material-info-invalid` `clip-layer-material-info-too-large` `clip-layer-material-unreadable`과, 넘긴 픽셀이 놓기 전의 원본임을 알리는 `clip-layer-material-not-placed`(의도된 것)다. 걸리는 시간(묶은 코드, 이 환경): 250 × 250 타일로 5598 × 7937을 채우는 데 83 ms, 2894 × 4093을 3000 × 1688로 쌍선형 484 ms·바이큐빅 551 ms, 4000 × 5000에 돌려 그리면 바이큐빅 3.1초·면적 평균 11.1초다.

### 3.19 끝 모양 그림과 리본 브러시 (31차 개정)

`StyleFlag` 0x10인 브러시는 원 대신 끝 모양 그림을 찍는다. 0x20까지 켜지면 리본이다: 그림을 이어 붙여 띠를 만든다. 가져오기의 `vectorBrushPictures`가 참이면 벡터 객체가 가리키는 브러시의 끝 모양 묶음과 종이 질감 그림(3.20절)을 결과의 `brushPictures`(`tips`·`textures`)에 싣는다. 표는 `chunked-sqlite-brush-tip-reader.ts`가 읽고, 고르는 차례는 `chunked-sqlite-brush-tips.ts`, 리본의 토막은 `chunked-sqlite-ribbon.ts`, 칠하기는 `chunked-sqlite-ribbon-paint.ts`에 있다. 규칙은 R1이다.

**표.** 브러시의 `PatternStyle`이 `BrushPatternStyle.MainId`를, 그 행의 `ImageIndex`가 `BrushPatternImage.MainId`들을 가리킨다. 두 표는 브러시 관리자의 `FirstPattern`·`FirstPatternImage`에서 `NextIndex`로 이어진 사슬이고(3.13절과 같은 규칙), 사슬에 있는 그림만 찾아진다.

| 열 | 뜻 |
| --- | --- |
| `ImageNumber` | 그림의 수. NULL이거나 열이 없으면 0 |
| `ImageIndex` | 그림 번호 `u32`(빅엔디언)가 `ImageNumber`개. 남는 바이트는 무시한다. 모자라거나 수가 음수면 CSP는 문서 읽기를 멈추고, 판독기는 그 묶음을 싣지 않는다(`clip-tip-images-invalid`). 찾지 못한 그림은 빈자리로 남고 차례에는 센다 |
| `OrderType` | 고르는 차례(아래). NULL이면 0 |
| `Reverse2` | 뒤집기. 아래 네 비트가 좌우, 위 네 비트가 상하다: 0x1 늘, 0x2 난수(반반), 0x4 되돌아가는 동안(0x1과 함께면 나아가는 동안). 옛 열 `Reverse`는 CSP 5.1.5가 읽지 않는다 |
| `BrushPatternImage.Mipmap` | 그림의 밉맵. 알파만 있는 그림, 회색, 색이 있다 |

| `OrderType` | 고르는 법(n은 그림 수, c는 획에서 고른 횟수) |
| --- | --- |
| 0 | c를 n으로 나눈 나머지 |
| 1 | 앞뒤로 오간다 |
| 2 | 차례로 가다가 마지막 그림에 머문다 |
| 3 | 난수: floor(n × 난수). 그림이 하나면 난수를 쓰지 않는다 |
| 4 | 차례로 한 번씩만. 다 쓰면 획이 끝난다 |
| 5 | 획을 시작할 때 섞은 차례로 한 번씩만 |
| 그 밖 | 늘 첫 그림 |

난수는 그림 번호, 좌우 뒤집기, 상하 뒤집기 차례로 쓴다. 상하로 뒤집는 그림은 180도 돌린 것을 좌우로 뒤집어 그린다.

**보통 획의 끝 모양(R1).** 그림의 배율은 2 × 크기 ÷ 긴 변이다. 두께는 그림의 가로(`StyleFlag` 0x40이면 세로)에 곱한다. 회전은 정수 도로 반올림한다. 화소마다 읽는 자리는 3.25절에 있다. 앱은 속이 찬 끝을 쓰는 획을 폭 있는 선으로 어림한다(3.9절 끝, 5.5절). 폭은 그림이 상자를 채우는 넓이로 정한다: `clipBrushTipRatio`는 칠해지는 넓이와 같은 원의 지름을 긴 변으로 나눈 값이고, R0에서 이런 획 26,474개가 쓰는 106 × 132 그림은 0.79다. 이 비율로 저장된 렌더 9개와 견준 넓이의 오차가 −2.4~+2.3%다.

**리본의 걷기(R1).** 저장된 점의 상태(난수·카운터·첫 자리)는 쓰지 않고 획의 처음부터 다시 센다.

- 선을 따라 4px마다 찍는다. 첫 찍기에서는 그림을 고르기만 하고, 다음 찍기부터 앞 찍기와의 사이에 사각형 하나를 칠한다. 열린 획의 마지막 점에는 찍지 않는다. 닫힌 획은 이음매에서 한 번 더 찍고 끝난다.
- 그림은 띠의 폭에 맞춰 늘고 줄며 같은 비율로 선을 따라 흐른다. 한 걸음에 그림 위를 4 × 가로지르는 변 ÷ (2 × 크기 × K)만큼 간다. `StyleFlag` 0x40이 꺼져 있으면 두께가 띠의 폭에 곱해지고 K는 1, 켜져 있으면 두께가 K가 되어 선 방향으로 늘린다.
- 그림의 끝을 넘으면 그 걸음을 그림의 끝까지만 가고, 다음 찍기에서 다음 그림을 골라 처음부터 이어 간다. 더 고를 그림이 없으면 그 찍기를 그리지 않고 끝난다.
- 그림이 놓이는 방향은 `RotationBase`가 정한다: 45도 미만과 315도 이상이면 그림의 위에서 아래로, 45~135는 왼쪽에서 오른쪽으로, 135~225는 아래에서 위로, 225~315는 오른쪽에서 왼쪽으로 선을 따라간다. 상하로 뒤집은 그림은 180도를 더한다. `RotationEffector`와 `RotationRandom`은 쓰지 않는다.
- 크기·불투명도·흐름은 한 번 찍는 값(3.13절)과 같은 식이고 난수를 쓰는 순서는 크기, (첫 찍기의 그림 고르기), 두께, 불투명도, 흐름, 질감 농도, 다음 그림 고르기다. 크기가 1보다 작으면 안티에일리어싱이 켜진 설정에서 흐름에 크기를 곱하고 크기를 1로 둔다.
- 사각형의 네 꼭짓점은 앞뒤 찍기의 자리에서 선의 방향에 수직으로 띠 폭의 절반만큼 떨어진 점이다. 방향의 사인·코사인은 1도마다 구한 값을 선형으로 이은 표에서 온다. 그래서 90도의 배수에서 정확히 0과 ±1이다.

**리본의 칠하기(R1).**

- 화소 줄마다 위쪽 가장자리의 y에서 네 변과의 교점을 구해 그 사이를 칠한다. 안티에일리어싱이 켜져 있으면 y + ½의 교점도 구해 옆 변(이음매가 아닌 두 변)만 바깥쪽으로 넓히고, 화소마다 네 점((x, y)와 가로·세로로 반 칸씩 옮긴 점)의 그림 값을 평균한다. 꺼져 있으면 한 점이다.
- 안티에일리어싱이 2 이상이면 띠의 폭에 맞춰 줄인 그림을 쓴다: 비율 2 × 크기 ÷ 변(3이면 그 절반)보다 작지 않은 가장 작은 밉맵 단계다. 그림의 단계는 100·50·25%다.
- 덮임 d = 표본의 평균 알파 × 흐름이다. 알파만 있는 그림은 주 색, 회색 그림은 주 색과 보조 색을 밝기로 섞은 색, 색 그림은 자기 색이다. 색 없이 덮임만 있는 레이어(3.16절)에서는 밝은 쪽이 옅어진다.
- 겹친 곳은 c + (O − c)·d로 쌓이고 O는 불투명도다. `StyleFlag` 0x1000이면 max(c, O·d)다.

**옮기지 않은 것.** 모서리 연장(점 플래그 0x2), 색 섞기를 켠 리본의 두 번째 칠하기, 리본에 거는 종이 질감. R0의 리본 획에는 모서리 연장이 없다.

**R0에서 확인한 것.** 리본 획은 170개이고 모두 스플라인, 열린 획, 불투명도 1이다. 보이는 리본 레이어 11개를 칠해 저장된 미리보기와 맞추면 가장 잘 맞는 정수 이동이 모두 (0, 0)이고, 화소보다 작은 이동도 0.27px 안이다. 쪽 전체의 평균 차는 12.22에서 8.20으로, 9.90에서 7.81로 줄었다. 끝 모양 그림은 모두 세 단계이고 원본 단계만 저장되어 있다. 차례는 0(그림 하나 26,474획, 둘 6획)과 3(하나 64획, 일곱 100획)만 쓰인다. 차례 1·2·4·5, 뒤집기, 닫힌 리본, 모노크롬·그레이 레이어의 리본은 R1과 합성 시험으로만 확인했다.

**진단.** 경고 `clip-tip-images-invalid` `clip-tip-image-unresolved` `clip-tip-texture-unresolved` `clip-tip-style-unresolved` `clip-tip-unreadable`과 사슬의 진단(3.13절과 같은 꼴), `unsupported`의 `clip-tip-too-many-images`(묶음 하나 4,096개, `CLIP_BRUSH_TIP_LIMITS`)·`clip-tip-image-unreadable`·`clip-tip-chain-too-long`이다.

### 3.20 종이 질감 (31차 개정)

브러시가 `TextureFlag` 0x1이면 질감 그림(`TexturePattern`이 바로 가리키는 `BrushPatternImage`)이 획의 덮임을 줄인다. 연필처럼 보이는 브러시가 원본보다 진하게 나오던 까닭이다. 식은 R1이고 `chunked-sqlite-brush-texture.ts`에 있다.

**언제 거는가.** `TextureFlag`의 0x10이 꺼져 있으면 다 쌓인 획에 한 번, 켜져 있으면 찍을 때마다 건다. 0x20은 찍을 때마다의 농도에 효과를 걸지 않는다는 뜻, 0x100은 그림 값을 뒤집지 않는다는 뜻, 0x200은 농도 강조다.

**질감 값 t.** 그림의 알파 평면 v를 쓴다. 0x100이 없으면 255 − v다. t = ((v × 0x101 + 1) >> 1) ÷ 0x8000이고 0~1이다.

- 밝기 b(`TextureBrightness`. 0x100이 없으면 부호를 바꾼다)와 대비 C(`TextureContrast`)가 0이 아니면 먼저 고친다. C ≥ 0: (t − (b + C) ÷ 2) ÷ (1 − C), C < 0: (1 + C)·t − (b + C) ÷ 2이고 0~1로 자른다. C가 1이면 t > (b + 1) ÷ 2인지로 0과 1을 가른다.
- 그림의 자리: 레이어의 왼쪽 위에서 (`TextureOffsetX`, `TextureOffsetY`)를 뺀 좌표를 360 − `TextureRotate`도 돌리고 배율로 나눈 뒤, 그림의 크기로 되풀이한다. 배율 `TextureScale`보다 작지 않은 가장 작은 밉맵 단계를 쓰고 남은 배율로 나눈다. 배율이 1 이하면 가까운 화소, 크면 쌍선형이다.

**농도 D.** 획에 한 번 걸 때는 `TextureDensityBase`, 찍을 때마다 걸 때는 `TextureDensityEffector`를 건 값(난수 포함, 최대 1)이다. 1/1024 단위로 자른다. 농도 강조이거나 모드가 9면 먼저 10을 곱한다. 이 농도로 w = t·D다. 농도 강조면 w = (t − m)·D + m을 0~1로 자른 값이고 m은 가장 작은 밉맵 단계의 평균이다.

**거는 식(`TextureComposite`).** c는 덮임, O는 덮임의 한도, m은 농도 강조일 때의 평균이다. 한도는 획에 한 번 걸 때 객체의 불투명도이고, 찍을 때마다 걸 때는 그 찍기의 흐름이다(36차 개정에서 바로잡았다). 결과는 0~1로 자른다.

| 값 | 결과 |
| --- | --- |
| 0 | c·(1.5 − w). 농도 강조면 c·(1 + m − w) |
| 1 | c·(1 − w) |
| 2 | c − w. 농도 강조면 c − O·w |
| 3 | min(c, 1 − w). 농도 강조면 min(c, O·(1 − w)) |
| 4 | (D + 1)·c − w. 농도 강조면 D·(c − ½) + ½ − O·w |
| 5 | n = 1 − w로 오버레이: c < ½이면 2nc, 아니면 2(n + c − nc) − 1 |
| 6 | w < c면 1, w가 0이면 0, 아니면 c ÷ w |
| 7 | c + 1 − w < 1이면 0, c가 1이거나 w가 1이면 1, 아니면 1 − (1 − c) ÷ (1 − w) |
| 8 | 2c − w |
| 9 | min(O, c·D − (1 − t)·O) |
| 그 밖 | c 그대로 |

**이 코덱의 어림.** 찍는 획에는 화소마다 건다(3.25절). 획을 폭 있는 선으로 옮길 때는 무늬를 되살리지 않는다. 그때(3.9절 끝) 그림 전체에서 평균한 결과로 폭과 진하기를 정한다. 찍을 때마다 거는 질감은 그림의 값을 넓이가 같은 여덟 무리로 나눠 무리마다 따로 쌓은 뒤 평균한다. 예순네 무리와 견주면 잉크의 양이 0.2% 안(농도 강조는 4.1%까지)이다. 40점짜리 획 하나에 질감이 없을 때 0.6 ms, 찍을 때마다 거는 질감에서 1.8~2.0 ms가 걸린다.

**R0에서 확인한 것.** 질감을 쓰는 획은 파일 하나에 8,023개, 다른 하나에 1,429개, 나머지 둘에 2개와 11개다(같은 그림의 다른 판은 빼고). 모드는 0과 2만 쓰인다.

- 자리: 저장된 연필 획의 상태로 하나씩 찍어 미리보기와 견주면, 질감의 원점이 캔버스 원점일 때 상관이 0.493이고 아무 곳이나 고른 원점의 상관은 표준편차 0.049다. 질감을 쓰는 9,465획 가운데 7,464획은 레이어가 옮겨져 있지 않아 캔버스와 레이어의 원점이 같다. 옮긴 레이어에서는 레이어의 원점이 맞다(3.25절).
- 진하기: 획을 가로지른 단면의 잉크를 미리보기에서 재어 예측과 견주었다. 찍을 때마다 빼는 질감 42곳은 질감을 무시하면 0.218배, 걸면 1.066배다. 획에 한 번 거는 질감은 한 파일의 774곳이 0.957 → 0.995배, 다른 파일의 2,957곳이 0.981 → 1.015배다. 배율이 다른 두 질감(283곳과 78곳)은 1.130 → 1.171배, 1.096 → 1.136배로 조금 멀어졌다. 예측의 0.4~2배 밖인 단면(가려진 획)은 뺐다.
- 나머지 여덟 모드, 밝기와 대비, 농도 강조, 1보다 큰 배율, 회전은 R1과 합성 시험으로만 확인했다.

리본 획에는 걸지 않는다(3.19절).

---

### 3.21 톤 (32차 개정)

CSP는 톤을 건 레이어를 얹을 때마다 그림을 망점으로 바꾼다. 파일에 저장된 그림에는 톤이 없다. 코덱의 `pixels`에도 걸지 않고 식만 함수로 둔다. 망점은 `chunked-sqlite-tone-screen.ts`(칸을 되풀이하는 망점)와 `chunked-sqlite-tone-noise.ts`(노이즈)가 만들고, `chunked-sqlite-tone-paint.ts`의 `clipLayerTone`이 레이어의 설정으로 톤을 정하고 `paintClipTone`이 그림에 건다. 앱이 이것을 쓴다(5.5절). 아래의 식은 100%로 볼 때와 내보낼 때의 것이고, 근거를 따로 적지 않은 것은 R1이다. 줄여 볼 때 CSP가 망점 대신 그리는 회색은 옮기지 않았다.

**칸.** 망점은 비스듬한 정사각형 칸을 되풀이한다.

- 간격은 기준 해상도 ÷ 선 수이고 3px보다 좁히지 않는다. 선 수는 5~85, 각도는 0~359°로 자른다.
- 칸의 한 변은 각도를 90°로 나눈 나머지만큼 돌린 (간격·cos, 간격·sin)을 정수로 반올림한 (w, h)이다(0.5는 0에서 먼 쪽으로). 그 뒤의 계산에서 간격은 이 변의 길이다. 그래서 칸마다 똑같은 화소가 찍히고, 실제 각도와 선 수는 설정과 조금 다르다.
- 칸은 꼭짓점이 (0, 0), (w, h), (w − h, w + h), (−h, w)인 정사각형이고 위와 왼쪽 변에 걸린 화소를 넣는다. 화소의 수는 w² + h²다.
- 격자는 레이어의 그림 칸(`LayerOffset` + `LayerRenderOffscrOffset`)에서 시작하고, 격자의 이동 두 칸을 더해 소수를 버린 만큼 옮긴다(3.11절). CSP는 그림 칸을 다시 잡을 때 렌더 오프셋이 바뀐 만큼 격자의 이동을 거꾸로 고친다. 그래서 레이어를 옮기면 망점도 함께 움직인다. R0에서 톤 설정이 있고 렌더 오프셋이 0이 아닌 레이어는 넷인데(겹치는 파일을 빼고 세면), 둘은 두 값이 크기가 같고 부호가 반대다. 나머지 둘은 다른 조작을 더 거친 것으로 보여 가릴 수 없다.

**문턱.** 농도는 0~4096이다. 화소마다 문턱이 있어 농도가 문턱보다 크면 찍고, 4096이면 모두 찍는다. 모양은 칸의 가운데에서 커진다. 원과 타원은 네 변의 가운데를 이은 안쪽 정사각형을 넘으면, 네 귀퉁이에 남은 구멍이 작아지는 모양이 된다.

| 간격 | 문턱을 정하는 법 |
| --- | --- |
| 20px까지 | 화소가 모양에 드는 차례. 모양을 (w + h)의 1%씩 키우면서(원과 타원은 반지름²을, 나머지는 거리를), 농도 i에서 칸의 화소 `round(i ÷ 4096 × 화소 수)`개가 찍히도록 새로 든 화소에 위에서 아래로, 왼쪽에서 오른쪽으로 문턱을 준다. 자리는 화소의 가운데가 아니라 왼쪽 위로 0.1px 당긴 곳으로 잰다. 칸이 작아 농도가 거칠게 나뉘므로 칸을 여럿 묶어 문턱을 조금씩 옮긴다: 간격이 6px을 넘으면 2×2, 5px을 넘으면 3×3, 그보다 좁으면 4×4다. 묶음의 칸이 진해지는 차례는 정해져 있다 |
| 20px 초과 | 화소가 모양에 들기 시작하는 농도를 식에서 구한다(P는 간격, L은 농도). 원의 반지름²은 P²·L ÷ (4094π)이고 절반을 넘으면 남은 농도의 구멍을 네 꼭짓점에 둔다. 타원은 0.75·P²·L ÷ (4096π)이고 긴 축을 0.75배로 잰다. 사각형의 반 변은 √(L ÷ 4096)·P ÷ 2, 마름모의 \|u\| + \|v\|는 L ÷ 4096·P, 선의 반 굵기는 L ÷ 4096·P ÷ 2다 |

십자는 사각형을 뒤집은 것이다: 농도가 남은 만큼인 사각형을 비운다. 선은 계산 번호(3.11절)가 200부터면 차례가 다르다. 좁은 간격에서는 한 걸음에 든 화소를 선의 한쪽 가장자리에서 다른 쪽으로, 같은 줄에서는 선을 따라 찍는다. 넓은 간격에서는 0.2px씩 굵어지는 띠를 한쪽부터 찍고 문턱을 16의 배수로 끊는다. CSP는 새로 만드는 선과 노이즈 톤에 100을, 나머지에는 200을 적는다.

**정해 둔 농도.** 농도를 그림에서 가져오지 않는 톤은 문턱을 쓰지 않고 칸마다 똑같은 점을 찍는다. 점의 크기는 덮는 화소가 `round(농도 × 화소 수)`개가 되도록 반씩 좁혀 찾는다(20번. 간격에서, 사각형과 선은 간격의 절반에서 시작한다). 딱 맞는 크기가 없어 넘치는 수가 되풀이되면 위에서부터 그 수만 남긴다. 선은 21번까지 찾고 줄을 끊지 않는다. 이 톤의 원은 절반을 넘어도 구멍 모양이 되지 않고 계속 커진다.

**노이즈.** 칸이 없다. 매끄럽게 오르내리는 기울기 노이즈(Ken Perlin, 1985)의 높이를 문턱으로 쓴다.

- 기울기를 둔 격자의 한 칸은 크기 × 0.06375px이다. 크기는 10~1000으로 자르고 해상도와 선 수는 보지 않는다. CSP의 코드에는 해상도로 나누는 식이 있지만 해상도가 0일 때만 지나간다.
- 늘이는 정도 s(0~1000)는 각도의 방향으로 (s + 10) ÷ 10배 늘인다. 격자는 각도를 90°로 나눈 나머지만큼만 돌리고, 나머지 각도는 늘이는 변을 바꿔 맞춘다. 한 칸은 1.002px보다 좁거나 500px보다 넓어지지 않고, 두 변이 모두 1.01px보다 좁으면 1.5배 촘촘하게 한다.
- 높이는 노이즈 × 1.5 + 0.5(1.5배 촘촘할 때는 노이즈 + 0.5)를 0~1로 자른 것이다. 농도(0~255)가 ⌊높이 × 255 − 0.5⌋보다 크면 찍는다. 그래서 농도와 찍히는 넓이가 같지 않다. 계산 번호가 200부터면 높이가 노이즈 ÷ 1.1414213 + 0.5이고, 512px 네모에서 잰 높이의 분포로 문턱을 고쳐 넓이를 농도에 맞춘다.
- **표.** 노이즈는 기울기 256개와 섞은 차례 256개의 표로 정해진다. CSP의 표는 데이터로 들어 있지만 옮기지 않았다. Perlin이 공개한 초기화 절차를 그대로 돌린 결과임을 확인했기 때문이다: 상태에 22695477을 곱하고 1을 더하는 선형 합동 난수를 씨앗 1로 시작해 위쪽 15비트를 쓰고, 한 번에 1차원 기울기 하나, 2차원 둘, 3차원 셋을 뽑은 뒤 차례를 섞는다. 길이의 역수를 단정도로 두고 곱해 소수 여섯 자리로 적으면 기울기의 값 512개와 차례 256개가 CSP의 표와 모두 같다. 모듈은 이 절차로 표를 만든다. 그래서 알갱이의 자리도 CSP와 같다.

**그림에 거는 식.** 톤을 건 화소는 검정, 흰색, 투명 가운데 하나다.

| 농도 방식 | 검정 | 흰색 |
| --- | --- | --- |
| 0 그림의 색 | 문턱 < ⌊D × a ÷ 255⌋이거나 D × a가 가장 크다 | 나머지 가운데 a가 255이거나 문턱 < ⌊a × 4096 ÷ 255⌋ |
| 1 그림의 밝기 | 위와 같다 | 없다(비운다) |
| 2 정해 둔 값 | 그림이 있는 곳의 점 | 없다(비운다) |

- a는 화소의 알파(0~255), D는 색의 농도 4096 − ⌊(28·R + 77·G + 151·B) × 16 ÷ 255⌋다. 밝기의 무게가 파랑부터 거꾸로 걸려 파랑이 가장 옅다. S1도 CSP의 출력에서 같은 무게를 쟀다.
- 포스터화는 어두운 정도 i(1~254)마다 i ≥ 256 − 밝기 문턱인 쌍의 농도 가운데 가장 진한 것을 쓰고, 0은 0, 255는 255로 둔다. 방식 0은 알파와 색의 어두운 정도(0.298912·R + 0.586611·G + 0.114478·B로 잰 밝기를 뺀 것)를 따로 바꾸고, 나머지는 둘을 곱한 것을 바꾼다.
- "레이어의 불투명도를 반영"이 켜져 있으면 알파나 정해 둔 농도에 불투명도를 곱하고, 톤을 건 그림은 불투명하게 얹는다.
- 마스크는 톤을 건 그림을 자른다. `Layer.EffectRangeType`이 0이 아니면(3.11절) 알파에 먼저 곱한다. 이때 정해 둔 농도는 그 농도와 마스크를 곱한 알파의 검정으로 보고 문턱으로 찍는다.
- 레이어의 그림은 표현색으로 그려져 있으므로 표현색은 톤보다 먼저 걸린 셈이다. 레이어 컬러, 표현색 미리보기, 불투명도, 합성 모드, 클리핑은 톤을 건 그림에 걸린다. 테두리는 톤을 걸기 전의 그림에 두르고, 그 위에 그림 대신 톤을 건 그림을 얹는다.

**S1의 측정과의 대조.** R0에는 켜진 톤이 없어 CSP가 그린 톤과 직접 견주지 못했다. 대신 S1의 검증 기록(V6 6장)과 맞춰 보았다. S1은 CSP의 출력에서 규칙을 세우고 그 규칙이 출력과 맞는 화소의 비율을 적었다. 그 규칙을 글만 보고 따로 구현해, 같은 조건(600dpi)에서 이 모듈의 그림과 견주었다.

| 조건 | 이 모듈과 S1의 규칙 | S1의 규칙과 CSP의 출력(S1의 기록) |
| --- | --- | --- |
| 원, 45°, 10·20·30·60선 | 99.5 · 99.2 · 98.6 · 97.8% | 98.0~99.5% |
| 원, 20선, 0°·30° | 99.0 · 99.2% | 위와 같다 |
| 사각형, 20선, 45° | 100.0% | 99.3% |
| 선, 20선, 0°·45° | 98.1 · 98.9% | 98.3 · 82% |
| 정해 둔 농도 20·51·80%, 원, 20선, 45° | 99.9 · 98.4 · 98.5% | 98.3~99.9% |
| 단색 넷, 원, 60선, 45° | 96.2% | 96.8% |
| 반투명한 그라데이션, 원, 20선, 45° | 96.8% | 99.2% |
| 격자를 (5, 7)만큼 옮긴 원, 20선, 45° | 71.5% | 62% |

S1이 조건을 적지 않은 줄은 S1이 기본으로 쓴 20선, 45°로 견주었다. 반투명한 그라데이션은 S1이 배치를 적지 않아 짐작해서 만들었다.

S1의 규칙은 칸을 넓이의 식으로 채우는 어림이고, 이 모듈은 화소의 차례를 CSP의 코드대로 따른다. 같은 그림이라면 이 모듈과 CSP의 출력이 어긋나는 화소는 두 어긋남을 더한 것을 넘지 않는다. 원에서는 많아야 4%쯤이다. 그보다 가까운지는 이 대조로 알 수 없다.

**확인하지 못한 것.** S1이 45° 선에서 잰 82%는 이 규칙으로 설명되지 않는다. 격자를 (5, 7)만큼 옮긴 톤에서 S1이 잰 62%도 그렇다(제자리에 옮긴 것으로 보면 71.5%다). 정해 둔 농도의 점은 알파가 0이 아닌 화소에만 찍는다. 이것은 S1의 측정이고, R1에서는 화소마다의 판정을 찾지 못했다. 노이즈 톤은 CSP의 출력과 견줄 자료가 없다. 모양 8~24(꽃·하트·별 같은 그림)의 윤곽은 실행 파일의 데이터라 옮기지 않았고 원으로 바꿔 찍는다.

### 3.22 수채 경계 (33차 개정)

수채 경계는 레이어 속성의 '경계 효과' 가운데 하나다. 물감이 가장자리에 고인 것처럼 그림의 둘레를 진하게 한다. CSP는 레이어를 얹을 때마다 그림을 새로 바꾸고, 파일에 저장된 그림에는 수채 경계가 없다. 코덱의 `pixels`에도 걸지 않고 식만 함수로 둔다: `clipLayerWaterEdge`가 레이어의 설정을 정하고 `paintClipWaterEdge`가 그림에 건다. 앱이 이것을 쓴다(5.5절). 아래의 식은 100%로 볼 때의 것이고 근거는 모두 R1이다. R0에는 수채 경계를 켠 레이어가 없다.

**거는 자리.**

- 테두리 효과가 켜져 있고 종류가 1일 때 건다(3.11절). 톤이 켜진 레이어에는 걸지 않는다. 선 추출은 수채 경계를 건 그림 위에 얹힌다.
- 결과가 그림을 대신한다. 테두리와 달리 그림을 다시 얹지 않는다. 불투명도, 합성 모드, 클리핑, 레이어 컬러는 그림에 걸리듯 결과에 걸린다.
- 마스크는 결과를 자른다. `Layer.EffectRangeType`이 0이 아니면(3.11절) 마스크로 자른 그림에 건다.
- 끝 칸 ①이 켜져 있고 표현색 미리보기가 걸려 있으면 미리보기를 건 그림에 건다. 모노크롬 미리보기도 이때는 회색으로만 바꾸고, 흑백으로 가르는 것은 수채 경계를 건 다음이다.
- 투명한 곳은 캔버스 안에서만 찾는다. 캔버스의 가장자리는 둘레가 아니다.

**표준.** 닿는 거리 ρ = 범위 × 배율, 세기 k = 불투명도(1~100%), 어둡기 D = `round(어둡기 × 2)`(어둡기 100%가 200)다.

- 칠한 화소마다 가장 가까운 투명한 화소까지의 거리 d를 화소의 가운데끼리 잰다. d가 ρ + 1을 넘으면 바꾸지 않는다.
- 더할 알파는 M × s × g다. M은 한 변이 2·ceil(ρ) + 1인 네모에서 가장 큰 알파, s는 d ≤ 1에서 3k이고 그 밖에서는 10k·(ρ + 1 − d) ÷ (ρ + 1)이다. g는 0.95 + 0.0004 × B로, B는 캔버스의 자리로 고르는 16×16 베이어 행렬의 값(0~255)이다. 색이 고른 곳에 옅은 결이 생긴다. 이 표도 실행 파일에 데이터로 들어 있지만, 널리 알려진 만드는 법으로 256칸이 모두 같은 값이 나와 옮기지 않았다.
- 알파는 a + 더할 알파를 1에서 자른 것이다. 색은 가장 밝은 채널에서 D × 더할 알파 ÷ (a + 더할 알파)를 빼고 나머지 채널을 같은 비율로 줄인다.
- 흐림 폭 b가 있으면 더할 것을 따로 그린다. 색은 가장 밝은 채널에서 D를 뺀 것이고 알파는 더할 알파를 1에서 자른 것이다. 이것을 가로와 세로로 흐려 그림에 겹친다. 무게는 거리 n에서 exp(−n²·ln 255 ÷ b²)이고 b에서 끊는다. 색에는 알파만큼 무게를 더 준다. 겹칠 때 알파는 더하고 색은 두 알파의 비율로 섞는다. 그래서 경계가 그림 밖으로 b만큼 번진다. b는 500에서 자른다.

**비비드.** 닿는 거리 R = ceil(ρ), 세기와 선명도 v는 0~1이다. 화소마다 한 변이 2R + 1인 네모를 본다. 캔버스 밖의 자리는 캔버스의 끝 화소와 같다고 본다.

- 고인 정도 w는 투명한 화소의 비율 ÷ 2에 4 × (a − 네모의 평균 알파)를 더해 0과 1 사이로 자른 것이다. 화소가 평균보다 옅으면 뒤의 것은 더하지 않는다. 그래서 둘레만이 아니라 안쪽의 진한 결도 또렷해진다.
- 고인 물감의 색은 흰 종이에 얹었을 때 어두워지는 정도로 정한다. a는 화소의 알파, max와 min은 가장 밝은 채널과 가장 어두운 채널이다.
  - 알파 A = a × (1.5 + max ÷ 2)를 1에서 자른 것.
  - 가장 밝은 채널(알파를 곱한 값) = A − a × (1.5 − (0.5 + 1.6v)·max − (1 − 1.6v)·min).
  - 가장 어두운 채널 = A − a × (2 + (1 − 0.8v)·max − (2.5 − 0.8v)·min). max와 min의 차이가 1 ÷ (5 − 1.6v)보다 작으면 A − a × (1.5 + (3.5 − 1.6v)·max − (5 − 1.6v)·min)이고, 두 식은 그 차이에서 이어진다.
  - 나머지 채널은 원래 색에서 max와 min 사이에 있던 비율대로 둘 사이에 둔다. 회색은 셋 다 가장 밝은 채널의 값이다.
- 화소와 고인 물감을 w × 세기로 섞는다. 섞는 것은 알파를 곱한 값이다.

회색에서는 어두운 정도가 1.5배가 된다. 흰색은 흰색으로, 검정은 검정으로 남는다. 선명도가 높을수록 가장 밝은 채널이 밝게 남아 색이 맑다.

**확인.** 분석한 계산 순서를 그대로 옮긴 확인용 코드와 이 모듈을 무작위 그림 398장(두 스타일, 범위 0.4~9.3, 흐림 폭 0~6, 그림과 어긋난 캔버스)에서 견주었고, 화소 값 425,418개가 모두 같았다. CSP가 그린 그림과는 견주지 못했다.

**다르게 둔 것.** CSP의 표준은 캔버스의 맨 아랫줄이 투명해도 그것을 보지 않는다. 비비드는 범위가 181px 이상이면 투명한 화소의 수를 32비트로 셈하다 넘친다. 둘 다 결함으로 보고 옮기지 않았다. 레이어를 옮긴 파일에서 g의 자리는 CSP와 어긋날 수 있다(CSP는 레이어의 그림 칸에서 센다).

브러시에도 같은 설정이 있고(3.13절) CSP는 같은 식을 획에 쓴다. 획에는 아직 걸지 않는다.

### 3.23 오버레이 텍스처 (34차 개정)

텍스처를 켠 레이어의 그림은 보이지 않는다. CSP는 그 그림의 짙은 정도가 평균에서 벗어난 만큼, 아래에 이미 그린 색을 밝게 하거나 어둡게 한다. 종이 결을 그린 이미지 소재를 맨 위에 두고 켜면 아래 그림 전체에 결이 비친다. 코덱의 `pixels`는 그림을 그대로 싣고, `clipLayerOverlayTexture`가 짙은 정도마다 더할 값의 표를 준다. 앱이 이것을 쓴다(5.5절). 아래의 식은 모두 R1에서 읽었다. R0에는 텍스처를 켠 레이어가 없다.

- **짙은 정도** v = 255 − ⌊(R + G + B) ÷ 3⌋에 알파를 곱해 버린 것(0~255)이다. 투명한 화소와 그림의 밖은 0이다. 색이 없고 덮은 정도만 있는 그림(표현색에서 검정이나 흰색 하나만 쓰는 것)은 255 − 알파다.
- **더할 값** δ = ⌊(v − 평균 농도) × 세기 ÷ 256⌋. 세기는 `round(강도% × 2.56)`이다. 강도와 평균 농도는 3.11절의 칸이다. 그림이 평균보다 어두운 곳에서 아래가 밝아진다.
- 아래의 색은 세 채널에 δ를 더해 0~255로 자른다. 이 결과를 레이어의 불투명도·합성 모드·마스크·클리핑으로 얹는다. 아래가 비어 있는 곳에는 그리지 않는다.
- 결은 레이어의 그림이 있는 곳만이 아니라 캔버스 전체에 걸린다. 그림이 캔버스를 다 덮지 않으면 나머지는 평균 농도만큼 어두워진다.
- 선 추출, 수채 경계, 불투명도를 따르는 테두리를 켠 레이어에는 걸지 않는다. 둘레를 두르는 테두리는 그리고 나서 결을 건다.
- 톤을 켠 레이어에서는 위의 셋과 상관없이, 톤을 건 그림이 결이 된다(35차 개정에서 바로잡음. 34차 개정은 톤을 켜도 걸지 않는다고 적었다). 그림의 색을 쓰지 않는 톤은 점만 있는 그림이라 짙은 정도가 거꾸로다: 점이 0이고 빈 곳이 255다.

**확인하지 못한 것.** CSP가 그린 결과와 견줄 자료가 없다. 평균 농도는 파일에 적힌 값을 쓰며, CSP가 그것을 어떻게 재는지는 읽지 않았다(값을 넣는 코드가 속성 창 쪽에 있다).

### 3.24 선 추출 (35차 개정)

선 추출은 그림에서 선을 찾아, 그림 대신 흰 바탕의 검은 선을 보인다. 사진이나 3D 레이어를 선화처럼 만들 때 쓴다. CSP EX에만 있고, 채움·그라데이션·폴더·색조 보정 레이어에는 걸 수 없다. 코덱의 `pixels`에는 걸지 않고 식만 함수로 둔다: `clipLayerLine`이 레이어의 설정을 정하고 `paintClipLine`이 그림을 바꾼다. 앱이 이것을 쓴다(5.5절).

**거는 자리.**

- 선 그림이 그림을 대신한다. 레이어 컬러, 표현색 미리보기, 불투명도, 합성 모드, 클리핑, 마스크는 선 그림에 걸린다. `Layer.EffectRangeType`이 0이 아니면 마스크로 자른 그림에서 선을 찾는다.
- 테두리 효과와 수채 경계와 톤은 선 그림 아래에 먼저 얹는다. 톤을 켰으면 선 그림은 합성 모드가 무엇이든 곱하기로 얹는다. 그래서 흰 바탕이 톤을 가리지 않는다.
- 이미지 소재는 놓은 그림의 네 변을 따라 선 그림을 지운다. 귀퉁이를 정수로 반올림해 이은 변의 점마다 왼쪽 위로 3px, 오른쪽 아래로 2px까지다. 사진의 테두리가 선으로 남지 않는다. 되풀이한 무늬에는 하지 않는다.
- 이미지 소재를 두 배 넘게 키웠으면 `floor(log2(배율))`번 반으로 줄인 그림에서 선을 찾아 다시 키운다. 가로와 세로 가운데 큰 배율을 본다.

**선 그림.** 화소의 진한 정도 s(0~255)에서 선의 진하기 k(0~255)를 구한다. s는 `⌊알파 × 어두운 정도 ÷ 255⌋`이고, 어두운 정도는 255 − ⌊0.298912R + 0.586611G + 0.114478B⌋다.

- 색이 있는 그림은 회색 255 − k와 원래 그림의 알파가 된다. 투명한 곳에는 선도 보이지 않는다.
- 색이 없고 덮은 정도만 있는 그림(표현색에서 검정이나 흰색 하나만 쓰는 것)은 s가 알파이고, 결과는 그 색의 알파 k다. 바탕이 없고, 선이 그림 밖으로 1px 나온다.
- 포스터화를 켰으면 먼저 그림을 톤의 포스터화와 같은 표로 바꾼다(3.21절). 어두운 정도와 알파에 모두 건다.

**방향마다 찾기**(알고리즘 0). 이웃 여덟 화소를 본다. 그림의 가장자리는 되풀이된 것으로 본다.

- 아래가 더 진한 곳을 찾는 값은 `(아랫줄 셋의 합 − 윗줄 셋의 합) + (2 × 가운데 − 왼쪽 − 오른쪽)`이다. 위는 앞의 괄호를 뒤집은 것이고, 오른쪽과 왼쪽은 가로와 세로를 바꾼 것이다. 0~255로 자른다.
- 켜진 방향을 아래, 위, 오른쪽, 왼쪽의 차례로 본다. 값이 문턱보다 크면 여태 찾은 것 가운데 가장 큰 값 m에 넣고, 방향 하나를 볼 때마다 m을 k에 한 번 겹친다: k ← k + ⌊((255 − k)·m + 127) ÷ 255⌋. 앞에서 찾은 선은 뒤의 방향에서도 다시 겹쳐 더 진해진다.
- 반으로 n번 줄인 그림에서는 값을 2ⁿ으로 나눈다.

**캐니**(그 밖의 알고리즘). 널리 알려진 방법이고, 차례와 끝수 처리는 Heath 등이 1996년에 공개한 구현과 같다. 먼저 흐리지는 않는다.

- s는 밝기의 끝수를 버리지 않고 32비트로 펼쳐 곱한 값의 위 8비트다. 위의 식과 1까지 다를 수 있다.
- 밝기의 차이 (dx, dy) = 양옆 화소의 차에서 크기 `⌊√(dx² + dy²) + 0.5⌋`를 구하고, 기울기를 따라 이웃 여덟의 네모에 닿는 자리와 견줘, 밝아지는 쪽보다 크고 어두워지는 쪽보다 작지 않은 화소만 남긴다. 그 자리의 크기는 두 이웃 사이에서 배정밀도로 잇는다. 그림의 밖은 비어 있는 것으로 본다.
- 남은 화소의 크기를 작은 것부터 세어 `높은 문턱 ÷ 10`의 비율에 닿는 크기에서 선을 시작하고, 그 크기 × `낮은 문턱 ÷ 10`보다 큰 이웃으로 잇는다. 선은 k = 255다.

**검은 곳과 굵기.** 검정 채우기를 켰으면 s가 문턱 이상인 곳은 k = 255다. 굵기 조정이 n이면 |n|번에 걸쳐, 조정하기 전의 k를 이웃 화소로 하나씩 옮겨 겹친다. 차례는 오른쪽, 아래, 왼쪽, 위, 왼쪽 아래, 오른쪽 아래, 오른쪽 위, 왼쪽 위이고 여덟 번을 넘으면 되풀이한다. 음수면 옮긴 만큼 지운다: k ← ⌊((255 − 옮긴 값)·k + 127) ÷ 255⌋. 줄인 그림에서는 횟수도 2ⁿ으로 나눈다.

**확인.** 분석한 차례를 한 단계씩 그대로 적은 확인용 코드와 이 모듈을 무작위 그림 900장(두 방법, 포스터화, 굵기 −2~9, 줄인 그림, 색이 없는 그림)에서 견주었고 화소 값 770,784개가 모두 같았다. 흰 바탕이 그림의 불투명도를 따르는 것과 검은 채우기는 CSP의 화면을 담은 [공개 강좌](https://tips.clip-studio.com/en-us/articles/8275)의 그림에서 눈으로 확인했다. R0에는 선 추출을 켠 레이어가 없다.

**다르게 둔 것.**

- CSP는 그림을 256px 블록으로 나눠 그린다. 캐니의 문턱을 정하는 셈은 효과를 켠 때에는 그림 전체에서, 파일을 연 뒤에는 먼저 그린 블록에서 한다. 이 모듈은 늘 그림 전체에서 센다.
- 캐니에 굵기 조정을 함께 쓰면 CSP는 그림의 왼쪽 끝과 위 끝에 닿은 블록에서 선을 1px 밀어 그린다. 옮기지 않았다.
- 캐니의 선을 다듬는 설정은 읽기만 하고 그리지 않는다. 방향마다 찾기에서는 CSP도 이 설정을 쓰지 않는다.
- 굵기 조정은 ±32에서 자른다.

### 3.25 획 찍기 (36차 개정)

저장된 획을 CSP는 끝 모양을 하나씩 찍어 다시 그린다. 31차 개정까지는 이것을 폭 있는 선으로 어림했다(3.9절 끝). 이제 같은 자리에 같은 값으로 찍어 화소까지 맞춘다. 식은 R1이고, 저장된 렌더와 미리보기(R0)로 맞춰 보았다. 걷는 법과 찍기 값은 3.9절과 3.13절에, 여기에는 화소를 정하는 규칙을 적는다.

| 모듈 | 하는 일 |
| --- | --- |
| `chunked-sqlite-stamp-path.ts` | 획을 걸으며 찍는 자리와 값을 차례로 넘긴다 |
| `chunked-sqlite-stamp-round.ts` | 원, 타원, 가는 타원, 부드러운 끝이 덮는 화소 |
| `chunked-sqlite-stamp-image.ts` | 끝 모양 그림을 놓을 때 화소마다 읽는 그림의 자리 |
| `chunked-sqlite-paper-grain.ts` | 화소마다 거는 종이 질감 |
| `chunked-sqlite-stroke-outline.ts` | 찍지 않고 채우는 펜 |
| `chunked-sqlite-stroke-sheet.ts` | 찍기를 쌓고, 다 쌓은 획을 레이어의 그림에 얹는다 |

**단위.** 덮임·흐름·불투명도는 0~32768의 정수다. 0~1인 값 v는 trunc(v × 32768 + 0.50000001)로 바꾼다. 아래에서 `>>`와 `÷`는 버리는 나눗셈이다.

**쌓기.** 획마다 빈 판에 쌓는다. 찍기의 불투명도가 O, 흐름이 F, 화소의 덮임이 c면 d = c·F >> 15이고, 부드러운 끝은 여기에 분포를 한 번 더 곱해 버린다.

- 판의 값 a는 O보다 작을 때만 a + ((O − a)·d >> 15)로 는다. `StyleFlag` 0x1000이면 a와 (O·d >> 15) 가운데 큰 값이다.
- 찍을 때마다 거는 질감은 d에 건다. 그 한도는 불투명도가 아니라 흐름 F다.

**얹기.** 다 쌓은 획의 u = a·(객체의 불투명도) >> 15를 레이어의 그림에 얹는다. 획에 한 번 거는 질감은 u에 걸고, 한도는 객체의 불투명도다.

- 일반: 레이어의 알파가 0이거나 u가 32768이면 색을 그대로 놓고 알파는 (u − 1) >> 7이다. 아니면 새 알파 A' = (u·255 + (32768 − u)·A + 0x4000) >> 15이고, 색은 (u·255) ÷ A'의 몫만큼 섞는다(레이어가 불투명하면 u만큼).
- 지우기(27): A' = ((32768 − u)·A + 0x4000) >> 15. 색은 그대로 둔다.
- 알파 바꾸기(31): 객체의 불투명도를 목표로 삼아 a만큼 그쪽으로 옮긴다. 질감은 목표에 건다. 목표가 0이면 색은 바뀌지 않는다.

**원.** 거리는 화소의 가운데에서 찍는 자리까지다.

- 안티에일리어싱이 켜졌으면 (크기 − 거리) ÷ 가장자리 폭을 0~1로 자른 값이다. 가장자리 폭은 단계마다 1.5·2.5·3.5px이고 크기를 넘지 않는다.
- 꺼졌으면 줄마다 반폭에서 0.4를 뺀 구간에 걸치는 화소를 모두 덮는다. 그 구간의 끝이 든 화소까지 덮으므로 지름보다 조금 넓다.

**타원.** 두께가 1과 1e-8 넘게 다르면 타원이다. 두께가 1보다 크면 긴 반지름을 그만큼 늘리고 축을 맞바꾼다. 각도는 정수 도로 반올림하고, 사인과 코사인은 1도마다 구한 표에서 읽는다.

- 줄의 가운데에서 바깥 타원과 안쪽 타원(두 반지름에서 가장자리 폭을 뺀 것)을 만나는 자리를 구해, 바깥에서 안쪽까지 곧게 진해진다.
- 안쪽 타원에 닿지 않는 줄은 타원의 위나 아래 끝까지의 거리 ÷ 가장자리 폭보다 진해지지 않는다. 안쪽 구간이 한쪽으로 쏠리면 폭을 둔 채 바깥 구간의 가운데 절반 쪽으로 옮긴다.
- 꺼졌으면 바깥 타원의 구간을 다 덮고, 오른쪽 끝에서 1.001을 뺀다.
- 짧은 반지름이 가장자리 폭의 절반 + 2보다 작으면 돌린 직사각형으로 찍는다. 반폭은 max(짧은 반지름 − 0.5, 절반), 반길이는 max(긴 반지름 − 0.8, 0.8배)다. 켜졌으면 옆은 화소에 걸친 만큼, 긴 쪽의 끝은 거리만큼 옅어진다.

**부드러운 끝.** 반지름을 1,024칸으로 나눈 분포 표(3.9절의 식)를 거리로 읽어 덮임에 곱한다. 거리는 안티에일리어싱이 켜졌으면 화소의 가운데에서, 꺼졌으면 왼쪽 위에서 잰다. 타원은 찌그러뜨린 거리로 읽는다.

**끝 모양 그림.** 배율은 2 × 크기 ÷ 긴 변이고, 두께는 가로(`StyleFlag` 0x40이면 세로)에 곱한다. 회전은 정수 도다.

- 안티에일리어싱이 2 이상이면 배율보다 작지 않은 단계로 줄인 그림을 쓴다. 3이면 배율을 반으로 보고 고른다.
- 돌리지도 뒤집지도 않은 그림은 칸마다 고른 걸음으로 읽는다. 꺼졌으면 화소의 가운데에서 하나, 켜졌으면 왼쪽 위에서 시작해 반 칸 간격으로 넷을 읽어 알파를 평균한다.
- 나머지는 네 귀퉁이를 놓고 줄마다 변과 만나는 자리를 구해 그 사이를 읽는다. 켜졌으면 반 줄 아래의 구간도 구해 둘을 합친다. 줄의 첫 칸은 변의 자리를 그대로 쓴다.
- 그림의 자리는 1/32768화소의 정수로 세고, 256화소 조각마다 다시 구한다.

**끝 모양의 색.** 칠하는 화소가 모두 검정이면 주색으로만 칠한다. 아니면 화소마다 색도 쌓는다.

- 회색 그림은 밝기만큼 주색에서 보조색으로 옮긴 색, 색이 있는 그림은 자기 색이다.
- 색은 이번 찍기의 몫 (O·d) ÷ (새 판의 값)만큼 섞는다. 안티에일리어싱의 네 표본 가운데 빈 화소는 색에 세지 않는다.
- 덮임만 남는 레이어(3.16절)에서는 어두운 만큼을 덮임에 곱한다. 색이 있는 그림의 밝기는 빨강 4,936, 초록 9,687, 파랑 1,891의 무게로 잰다.

**종이 질감의 자리.** 질감은 **레이어의** 왼쪽 위에서 시작한다. 31차 개정은 캔버스의 왼쪽 위로 적었다. (−93, −6)만큼 옮긴 레이어의 연필 획에서 레이어 기준은 미리보기와의 상관이 0.91~0.97, 캔버스 기준은 −0.20~0.33이다. 식은 3.20절의 것을 정수로 계산한다.

**찍지 않고 채우는 펜.** 다음을 모두 갖춘 획은 지나간 자리의 바깥 둘레를 채운다. 화소의 (0.501, 0.501)이 둘레 안에 있으면 다 덮는다.

- 굳은 둥근 끝이고 `StyleFlag` 0x4000이 있다. 0x2가 없고, 이중 브러시·분사·종이 질감이 없다.
- 안티에일리어싱이 꺼져 있고 `StyleFlag` 0x4가 없다. 흑백으로만 칠하는 레이어(3.16절)에서는 이 조건을 보지 않는다.
- 간격이 크기를 따르고(`AutoIntervalType`이 0이 아니다), 흐름과 불투명도가 늘 1이고, 크기와 회전에 난수가 없다.
- 첫 점에 플래그 0x10이, 마지막 점에 0x20이 없다. 끝이 뾰족한 획은 찍어서 그린다.

이 코덱은 둘레를 다각형으로 잇지 않고 폭 있는 선이 덮는 곳을 채운다. 납작한 펜은 찍어서 그린다.

**R0에서 확인한 것.**

- 저장된 렌더가 있는 획 레이어 아홉 장(획 4,865개, 칠한 화소 239만 개)에서 덮은 곳이 다른 화소는 모두 88개다. 일곱 장은 2개 이하이고 두 장이 27개와 59개다. 이 획들은 안티에일리어싱이 꺼진 끝 모양 그림이거나 굳은 둥근 펜이다.
- 나머지는 절반 크기로 저장된 미리보기와 견주었다. 이 미리보기는 레이어를 하나씩 반으로 줄인 다음 합친 것과 같다. 다른 레이어가 겹치지 않은 화소에서 잰 값이다.

| 획 | 화소 | 결과 |
| --- | --- | --- |
| 부드러운 끝에 질감을 한 번 건 연필(두 파일) | 1,589 | 1단계 안 83%, 평균 차 1.04단계. 질감을 되살린 값의 상관 0.998과 0.995 |
| 가장자리 1.5px의 굳은 타원 | 7,125 | 같음 87.1%, 1단계 안 98.9% |
| 찍을 때마다 거는 질감 | 113 | 상관 0.9989, 평균 차 0.004(0~1) |
| 가장자리 3.5px의 원 | 2,357 | 상관 0.995, 잉크의 비 0.994 |

- 리본이 아닌 획 77,155개를 모두 걸어 보았다. 찍을 수 없는 획은 없고, 획 하나가 많으면 11,157번 찍는다. 객체에 저장된 사각형 밖을 칠하는 획도 없다.
- 폭 있는 선으로 어림한 것과 견주면, 원본 크기에서 연필은 잉크의 16~18%, 끝 모양 그림은 22~26%가 다른 자리에 놓인다. 합은 비슷하지만 무늬와 가장자리가 다르다.
- R0에 없어 R1과 합성 시험으로만 확인한 것: 회색이나 색이 있는 끝 모양, 겹쳐 진해지지 않는 설정, 알파 바꾸기, 농도 강조와 높이로 거는 질감.

**옮기지 않은 것.** 분사, 이중 브러시, 구간마다 적어도 한 번 찍는 설정(`StyleFlag` 0x2), 색 효과와 색 섞기, 브러시의 수채 경계, 리본에 거는 종이 질감. 이런 획은 앞선 판처럼 폭 있는 선이나 리본으로 옮긴다.

### 3.26 작품 파일(`.cmc`) (37차 개정)

여러 쪽짜리 작품은 폴더 하나에 `.cmc` 하나와 쪽마다 하나씩의 `.clip`으로 저장된다. `.cmc`는 `CSFCHUNK`로 감싸지 않은 SQLite 파일이고 그림이 없다. 쪽의 차례와 쪽 파일의 자리, 책의 모양만 적는다. S1 07장의 배치를 R1로 확인했다. 읽는 모듈은 `chunked-sqlite-work-pages.ts`의 `readClipWork`다.

| 표.열 | 뜻 |
| --- | --- |
| `Project.ProjectRootCanvasNode` | 쪽 목록의 뿌리가 되는 `CanvasNode.MainId` |
| `Project.ComicBindPosition` | 묶는 쪽. 1이 오른쪽(우철) |
| `Project.ComicStartPage` | 첫 쪽이 놓이는 쪽. 1이 오른쪽 |
| `Project.ComicCoverExist` | 0이 아니면 표지 네 쪽이 들어 있다 |
| `Project.ComicShowStyle` | 1이면 세로로 이어 읽는 작품(웹툰) |
| `CanvasNode.Type` | 0 묶음, 1 이 파일 안의 캔버스, 2 다른 파일 |
| `CanvasNode.FirstChildIndex`, `NextIndex` | 첫 자식과 다음 형제의 `MainId`. 0이면 없다 |
| `CanvasNode.LinkPath` | 쪽 파일의 자리. 이름들을 `:`로 이은 문자열이다 |
| `CanvasNode.PageFlag` | 비트 0이 펼침면(두 쪽을 이은 캔버스) |

**쪽의 차례.** 뿌리의 첫 자식에서 시작해 `NextIndex`를 따라간다. 묶음을 만나면 그 자식들을 먼저 늘어놓고 다음 형제로 간다. `MainId`의 크기나 파일 이름의 번호는 차례와 관계가 없다. 쪽을 옮기거나 끼워 넣어도 파일 이름은 그대로이기 때문이다.

**쪽 파일의 자리.** 첫 이름이 `.`이나 `..`이면 `.cmc`가 든 폴더에서 시작하고, `..`은 위 폴더로 간다. 아니면 절대 경로다.

**쪽 번호.** 펼침면은 자리를 둘, 다른 쪽은 하나를 차지한다. 자리를 0부터 셀 때 표지가 없으면 번호는 자리 + 1이다. 표지가 있으면 네 자리가 표지이고, 그 자리는 책의 모양에 따라 두 가지다. 뒤쪽의 자리는 자리 수를 짝수로 올려 센다.

| 묶는 쪽과 시작하는 쪽 | 앞의 자리 | 뒤의 자리 | 본문의 번호 |
| --- | --- | --- | --- |
| 다르다 | 0 앞표지, 1 앞표지 안쪽 | 마지막 둘: 뒤표지 안쪽, 뒤표지 | 자리 − 1 |
| 같다 | 0 뒤표지, 1 앞표지, 2 앞표지 안쪽 | 마지막 하나: 뒤표지 안쪽 | 자리 − 2 |

**CSP와 일부러 다르게 둔 것.** CSP는 되돌아오는 목록을 끝없이 따라간다. 판독기는 이미 읽은 노드에서 멈추고 알린다(노드 10,000개까지). 묶는 쪽이나 시작하는 쪽이 적혀 있지 않으면 CSP는 번호를 매기지 않지만, 판독기는 새 작품의 처음 값(오른쪽에서 묶고 왼쪽에서 시작)으로 센다. 이 파일 안에 든 캔버스(종류 1)는 읽지 않고 알린다. S1은 종류 0과 2만 적었고 R0에도 1은 없다.

**R0.** `.cmc` 셋은 쪽이 둘씩이고, 세로로 이어 읽는 작품 하나는 오른쪽에서, 나머지 둘은 왼쪽에서 묶는다. 쪽 여섯의 자리가 실제 파일과 모두 맞았다. 표지와 펼침면이 있는 작품은 R0에 없어 R1과 합성 시험으로만 확인했다.

### 3.27 특수 자 (38차 개정)

CSP의 특수 자는 레이어가 지닌다. S1은 표와 열의 이름만 적었고(스키마 목록), 값의 뜻은 자를 읽고 그리고 획을 붙이는 함수에서 R1로 확인했다. 읽는 모듈은 `chunked-sqlite-rulers.ts`의 `readClipRulers`이고, 가져오기의 `specialRulers`가 참일 때만 읽는다.

**표.** `Layer.SpecialRulerManager`가 `SpecialRulerManager.MainId`를 가리킨다. 관리자 행의 `First…` 열이 종류마다 첫 자의 `MainId`이고, 같은 종류의 자는 `NextIndex`로 이어진다. 0이면 없다. `Snap`이 0이 아니면 획이 붙는 자다(원근 자는 `Flag`의 비트로 적는다).

| 표 | 열 | 뜻 |
| --- | --- | --- |
| `RulerParallel` 평행선 | `Rotate` | 선의 각도. `CenterX/Y`는 화면 가운데에서 잰 손잡이의 자리라 자의 뜻과 관계가 없다 |
| `RulerEmit` 방사선 | `CenterX/Y` | 선이 모이는 점 |
| `RulerConcentricCircle` 동심원 | `CenterX/Y`, `RadiusX/Y`, `Rotate` | 중심, 타원의 두 반지름, 첫째 반지름 축의 각도 |
| `RulerSymmetry` 대칭 | `CenterX/Y`, `Rotate`, `LineNumber`, `LineSymmetry` | 중심에서 `Rotate`부터 고르게 뻗는 선의 수. `LineSymmetry`가 0이 아니면 거울처럼 뒤집고, 0이면 돌리기만 한다 |
| `RulerGuide` 가이드 | `CenterX/Y`, `IsHorz` | 점을 지나는 가로선이나 세로선 |
| `RulerPerspective` 원근 | `PerspectiveType`, `Flag`, `FirstVanishIndex`, `EyeLevelHandleX/Y`, `Distortion`, `DistortionWeight` | 아래에 적는다 |
| `RulerVanishPoint` 소실점 | `VanishPointX/Y`, `ParallelAngle`, `Flag` | 아래에 적는다. `FirstVanishIndex`부터 `NextIndex`로 이어진다 |
| `RulerCurveParallel`·`RulerMultiCurve`·`RulerCurveEmit` | `CurveKind`, `PointData` | 곡선을 따르는 자. 종류만 싣고 점은 읽지 않는다 |

**자리와 각도.** 자리는 레이어의 이동량을 뺀 캔버스 좌표다. CSP는 자를 그릴 때 `LayerOffsetX/Y`만큼 옮기므로 판독기도 더해서 싣는다. R0에서 이동량이 (2115, 602)인 레이어의 소실점은 이 값을 더해야 그 컷의 투시와 맞았다(눈으로 보았다). 각도는 도이고, 오른쪽이 0이며 시계 방향으로 커진다(y가 아래로 커지는 좌표).

**원근 자의 비트.**

| 열 | 비트 | 뜻 |
| --- | --- | --- |
| `RulerPerspective.Flag` | 0x1 | 눈높이 고정 |
| | 0x10 | 획이 붙는다 |
| | 0x20 | 눈높이와 나란한 방향에도 붙는다(1점 투시에서만 쓴다) |
| | 0x40 | 눈높이에 수직인 방향에도 붙는다(1점과 2점 투시에서만 쓴다) |
| | 0x100 | 안내선에만 붙는다(싣지 않는다) |
| `RulerVanishPoint.Flag` | 0x1 | 무한히 먼 소실점. 그쪽으로 가는 선은 모두 `ParallelAngle`로 나란하다 |
| | 0x10 | 획이 붙는다. 칸이 비었을 때의 값이다 |
| | 0x20, 0x40 | 소실점 잠금, 눈높이 위에 있음(싣지 않는다) |

`PerspectiveType`은 1~3점 투시이고, 다른 값이면 소실점의 수로 정한다. 한 자에 소실점을 셋보다 많이 둘 수 있다. 눈높이 선은 1점 투시이거나 소실점이 하나면 소실점과 `EyeLevelHandleX/Y`를 잇고, 아니면 앞의 두 소실점을 잇는다. 잇는 점 하나가 무한히 멀면 그 `ParallelAngle`이 눈높이의 각도다(39차 개정). 둘 다 무한히 멀거나 같은 점이면 선이 하나로 정해지지 않아 수평으로 둔다. 이때 CSP가 눈높이를 어떻게 정하는지는 확인하지 않았다. 획은 처음 그은 방향과 각이 가장 가까운 방향에 붙는다. 후보는 붙는 소실점과 위의 두 방향이고, 앞뒤는 가리지 않는다. `Distortion`이 0이 아니고 `DistortionWeight`의 크기가 10⁻⁸보다 크면 어안 왜곡을 건 자라 선이 휜다.

**보이기와 범위.** `LayerVisibility`의 비트 2가 자 보이기다. `Layer.RulerRange`는 자가 듣는 곳이다: 0 캔버스의 모든 레이어, 1 같은 폴더, 2 그 레이어를 고칠 때만, 3 같은 컷.

**CSP와 다르게 둔 것.** CSP는 되돌아오는 목록을 끝없이 따라간다. 판독기는 이미 읽은 행이나 없는 행에서 멈추고 `clip-ruler-chain-broken`으로 알린다. 표마다 4,096행까지 읽고, 넘으면 `clip-ruler-rows-exceeded`로 알린다.

**R0.** 파일 일곱에 자가 32개 있고 진단은 0건이다: 원근 10(1점 투시 6, 2점 2, 3점 2), 평행선 7, 동심원 6, 방사선 5, 대칭 4. 3점 투시 둘은 소실점이 여섯씩이다. 가이드 자, 곡선을 따르는 자, 무한히 먼 소실점, 어안 왜곡은 R0에 없어 R1과 합성 시험으로만 확인했다.

### 3.28 재단 설정 (39차 개정)

인쇄용 원고의 재단선, 도련, 기본 틀은 `Canvas` 행의 `CropFrame…` 열에 있다. S1은 열의 이름만 적었고, 뜻과 식은 CSP가 이 설정으로 선을 긋고 내보낼 범위를 정하는 계산에서 R1로 확인했다. 읽는 모듈은 `chunked-sqlite-print-frame.ts`이고, 가져오기의 `printFrames`가 참일 때만 읽는다.

| 열 | 뜻 |
| --- | --- |
| `CropFrameOptionFlag` | 0x1 펼침면, 0x4 오른쪽 쪽, 0x10 두 쪽의 재단선을 책등에서 맞붙임, 0x10000 애니메이션용 틀. 칸이 비면 설정이 없는 것이다 |
| `CropFrameShow` | 0이면 선을 숨긴다 |
| `CropFrameUnitKind` | 아래 길이들의 단위. 번호는 캔버스의 단위와 같고(3.2절), 캔버스와 다른 단위를 쓸 수 있다 |
| `CropFrameWidth`, `CropFrameHeight` | 재단선의 크기 Tw, Th |
| `CropFrameDitch` | 도련의 폭 D |
| `CropFrameCropOffsetX`, `CropFrameCropOffsetY` | 재단선이 쪽의 가운데에서 어긋난 양 Cx, Cy |
| `CropFrameInnerWidth`, `CropFrameInnerHeight` | 기본 틀의 크기 Iw, Ih. 0이면 기본 틀이 없다 |
| `CropFrameInnerOffsetX`, `CropFrameInnerOffsetY` | 기본 틀이 재단선에 더해 어긋난 양 Ix, Iy |
| `CropFrameMergeDitch` | 맞붙인 두 재단선 사이의 폭 M. 음수면 겹친다 |

CW×CH는 반올림하기 전의 캔버스(px), P는 한 쪽의 폭(펼침면은 CW/2, 아니면 CW), m은 왼쪽 쪽에서 1이고, 오른쪽 쪽이거나 비트 0x4가 켜졌으면 −1이다. 가로로 어긋난 양은 책등 쪽이 양수라서 오른쪽 쪽에서 부호가 바뀐다.

- 쪽의 옮김 s: 왼쪽 쪽과 한 쪽짜리는 0, 펼침면의 오른쪽 쪽은 P다. 재단선을 맞붙이면 a = (P − Tw)/2 − M/2로 두고 왼쪽은 a, 오른쪽은 P − a다.
- 재단선의 왼쪽 위: x = (P − Tw)/2 + m·Cx + s, y = (CH − Th)/2 + Cy
- 도련선: 재단선을 사방으로 D만큼 넓힌 것
- 기본 틀의 왼쪽 위: x = (P − Iw)/2 + m·(Cx + Ix) + s, y = (CH − Ih)/2 + Cy + Iy

애니메이션용 틀은 읽지 않는다. 값이 수가 아니거나, 모르는 단위이거나, 크기가 음수이거나, 자리나 크기가 100,000px를 넘으면 재단선을 만들지 않고 `clip-print-frame-invalid`로 알린다. 맞붙인 펼침면에서 CSP는 두 재단선을 합친 바깥 선과 책등 선을 긋는다. 결과에는 쪽마다의 재단선을 싣는다.

**R0.** 26개 가운데 7개에 보이는 재단 설정이 있고, 따로 만든 계산과 10⁻¹²px 안에서 같다. 나머지 19개는 설정이 없거나(11개) 숨겼거나(4개) 애니메이션용이다(4개). 손상 알림은 0건이다. 펼침면은 R0에 없어 R1과 합성 시험으로만 확인했다.

## 4. 출처 사이의 어긋남과 이 구현의 선택

| 항목 | S1 | S2 | 선택 |
| --- | --- | --- | --- |
| `LayerVisibility` 비트 | 비트 0 표시, 비트 1 마스크 사용, 비트 2 자 표시(19차 개정, R1 이름 CSP 내부 함수) | 0/1만 적음 | 비트 0을 `visible`로, 비트 1을 `mask.enabled`로 쓰고 원본 값을 노출. R0의 값은 0·1·2·3·5·7이었다(3.11절 끝) |
| `LayerFolder` 비트 4 | 팔레트에서 열림 | 접힘 | **15차 개정에서 R1로 확정: 접힘(S2가 맞다).** CSP는 이 열을 `Layer` 객체의 칸에 묶는다. 레이어 팔레트의 행 목록을 만드는 함수는 비트 0(폴더)과 비트 4가 켜진 레이어의 아래 레이어를 목록에 넣지 않는다. 비트 4의 설정 함수는 폴더일 때만 바꾼다. `folderCollapsed`(두 비트가 모두 켜짐)와 원본 `folderFlags`를 싣는다(합성과 무관한 표시 상태). R0의 폴더 352개(루트 포함) 가운데 262개가 17(접힘), 90개가 1이었고, 폴더가 아닌 레이어에는 비트 4가 없었다 |
| `InitColor`의 두 번째 값 | "알파 값"(0xFFFFFFFF = 불투명) | 빅엔디언 RGBA를 한 u32로 묶은 값. 측정한 것은 0xFFFFFFFF 하나뿐이고 추가 값은 모두 0 | **12차 개정에서 R1로 확정**: 알파 값이고 색은 뒤따르는 채널 값이다(S1이 맞다). 마스크의 초기 값은 알파 값의 상위 바이트다(3.5절). 11차 개정까지는 RGBA 묶음으로 읽었다(R0의 값이 0xFFFFFFFF뿐이라 출력은 같았다) |
| 렌더 오프셋 | 픽셀 원점 = 레이어 오프셋 + 렌더 오프셋(확인됨). `DrawToRenderOffscreenType`은 레이어 종류마다 정해진 값이고 코퍼스의 거의 모든 파일에 값이 있다 | 다른 도구의 경고: `DrawToRenderOffscreenType`이 있으면 이미 반영됨 | S1을 따르고 `drawToRenderOffscreenType`를 노출(3.4절). **16차 개정에서 R1·R0로 S1이 맞다고 확정**(3.4절) |
| `BlockCheckSum` | 블록마다 `u32le 압축 길이` + zlib 바이트의 Adler-32, 데이터 없는 블록은 0 | 식은 찾지 못함(시도한 입력에 S1의 입력은 없다). 0 ⇔ 데이터 없음, 0이면 CSP가 검사하지 않음 | **12차 개정**: R0(데이터 블록 128,895개)와 R1로 S1의 식을 확인했고, CSP처럼 맞지 않는 블록의 데이터를 버린다(3.6절) |
| 마스크 바깥 값 | 보통 보임(255)이며 `InitColor`로 정함 | 단일 평면 면(마스크·선택 범위)의 `InitColor`를 (1, 0xFFFFFFFF, 0, 4)로 측정(§3.2) | **12차 개정에서 R1로 확정**: 초기화가 켜져 있으면 알파 값의 상위 바이트, 꺼져 있으면 0이다(CSP의 블록 초기화 함수는 켜져 있을 때만 채운다). R0의 알파 한 평면(마스크 형식) 오프스크린은 켜진 614개가 모두 0xFFFFFFFF(보임)였다 |
| 마스크 격자 **안의** 저장되지 않은 블록(S1 안의 긴장) | 04: 저장되지 않은 블록의 초기 값은 `InitColor`이고 마스크의 "모두 보임"은 0xFFFFFFFF. 03: CSP가 만든 마스크는 값이 모두 0인 블록을 저장하지 않고 그 자리는 가려진다(그 마스크들의 `InitColor`는 적지 않음) | 측정한 마스크 면의 `InitColor`가 0xFFFFFFFF | `InitColor`로 채운다(04). **12차 개정에서 R1로 확정**: 저장되지 않은 블록은 그 오프스크린의 `InitColor`로 채운다. 03의 서술은 초기화가 꺼진 마스크(R0의 알파 한 평면 오프스크린 1,571개 가운데 957개가 꺼져 있었다)와 맞아 모순이 아니다 |
| 레이어 오프스크린의 크기 | 루트 폴더만 캔버스 크기이고 나머지 레이어는 256의 배수로 올린 크기(10) | 측정 파일의 레이어 100% 오프스크린이 1400×700(256의 배수가 아님, §2.3·§3.2) | 해독은 오프스크린 크기 그대로 쓰므로 영향이 없다. 검증 기준(3.2·7절)만 두 경우를 함께 본다. CSP 판의 차이일 수 있다(7차 개정이 보충). **16차 개정(R0)**: 렌더 오프스크린 첫 단계의 크기는 루트 26개와 폴더 326개가 모두 캔버스 크기였고, 그 밖의 레이어 2,968개는 캔버스 크기 1,268개, 256의 배수 1,687개, 그 밖 13개로 같은 종류 안에서도 섞였다. 두 명세의 관찰이 모두 실제로 있다 |
| 외부 청크 없는 오프스크린의 뜻 | 데이터 없음(01). 루트·폴더의 합성 결과는 저장하지 않는다(03) | 데이터 없음, 또는 "CSP가 저장할 때 부모 그룹의 캐시에 구워 넣고 비운" 경우(다른 도구의 보고, S2 표본에서 재현 못 함, §2.1·§2.3) | 데이터 없음으로 읽는다(3.1절). S2의 예외가 실재하면 그런 그룹 아래 잎 래스터가 투명하게 읽힌다(7차 개정이 보충). **20차 개정(R1)**: 이름 표에서 저장 때 자식 레이어를 폴더 캐시에 구워 넣는 함수는 찾지 못했다(폴더와 관련된 캐시는 클리핑 캐시 CSP 내부 함수와 라이트 테이블·어니언 스킨용 CSP 내부 함수·`ForOnionSkin`뿐이다). 약한 반증이라 해석은 바꾸지 않는다 |
| `TextLayerAttributes`의 구조 | BLOB 처음부터 LE 레코드(`u32 ID, u32 길이, 값`)의 열(06, 확인됨: 바이트 일치 왕복) | 끝부분이 같은 꼴의 TLV 열이고 그 앞에 다른 절들이 있다(§2.3. TLV의 시작을 찾으려면 앞 절을 모두 풀어야 해서 "태그 42·길이 16·폭이 오프스크린과 같음"으로 찾았다고 적었다). §6(미검증)은 "글꼴 스타일 블록 열 + 청크 열 + TLV 묶음, 미해결 필드 다수"로 적었다 | S1을 따른다(3.8절). S2가 맞다면 처음부터 레코드로 읽다가 길이가 어긋나 `clip-text-attributes-malformed`·`clip-text-record-length-unexpected` 경고가 날 가능성이 크지만 보장은 아니다(7차 개정이 보충). **16차 개정(R0)**: R0의 서식 BLOB 70개(텍스트 64, 작품 정보 6)가 모두 처음부터 끝까지 LE 레코드로 남김없이 나뉘었고 첫 레코드는 모두 ID 11이었다. 서식 배열 14개도 그랬다. S2가 적은 앞 절은 R0에 없었다. **17차 개정(R1)**: CSP의 레코드 찾기 함수도 BLOB의 처음부터 레코드를 훑는다(3.8절). S1이 맞다 |
| `VectorData`의 머리·점 크기 | 머리 76·88·92·96(88·96은 확인됨, 92·76은 추측), 점 88·104·120(104의 둘째 좌표쌍은 미해명, 120은 미해독) | 머리 88, 점 88바이트 + "CURVE 16B / BEZIER 32B"(§6, 미검증) | S1을 따른다(3.9절). 7차 개정은 점의 앞 40바이트만 읽었다. **18차 개정(R1·R0)**: 104바이트 점의 좌표쌍은 2차 베지에, 120바이트 점의 둘은 3차 베지에의 구간 조종점이라 `points.controls`로 싣는다. S2의 이름이 맞고 곡선 종류는 객체 플래그로 정해진다(3.9절). **29차 개정(R1)**: 머리 96의 +80은 S1이 적은 둘째 브러시 설정이 아니라 채움 설정(`FillStyle.MainId`)이다(3.9절). 머리 +4는 공통 머리의 크기이고 종류별 칸은 그 뒤에 온다. R0의 객체는 모두 72였고, CSP 5.1.5는 76으로 저장한다. **30차 개정(R1·R0)**: 머리 크기는 공통 머리(72 또는 76)와 종류별 칸(획 16, 채움 4, 말풍선 24)의 합이고 종류는 목록이 정한다. 그래서 네 값 모두 뜻이 정해졌다: 72에서 획 88·채움 76·말풍선 96, 76에서 획 92·채움 80·말풍선 100이다. 점의 덧붙은 수는 점 크기가 아니라 곡선 종류가 정한다(3.9절) |
| 텍스트 글자 이미지의 크기와 놓는 곳 | 외접 사각형보다 1 px 큰 이미지를 레코드 42의 왼쪽 위(+ 말풍선 중심 + `LayerOffset`)에 놓는다(06) | 태그 42의 (x0, y0)에 그대로 놓으면 미리보기와 화소 단위로 같았고, 폭은 x1 − x0 + 1과 같았지만 높이는 다를 수 있다(§2.3) | **22차 개정에서 R1·R0로 확정: S1이 맞다.** 레코드 42는 말풍선이 있으면 그 중심 기준 좌표이고, CSP는 중심(내림)을 더해 놓는다. 말풍선이 없는 묶음에서는 S2의 규칙(태그 42의 왼쪽 위에 그대로)과 같다. 이미지 크기는 R0에서 레코드 63 + 1이었다 |
| 텍스트 레이어의 저장 픽셀 | 저장된 화소가 있으면 그것을 쓰고, 없을 때만 말풍선 모양을 그리고 레코드 50 이미지를 놓는다(03 합성 규칙, 06) | 측정한 `text.clip`의 텍스트 레이어는 원본 크기 밉맵에 데이터가 없고 글자 이미지는 외접 사각형 크기의 오프스크린에만 있었다(§2.3, 표본 하나) | 읽지 않는다(3.3절 정책). 앞선 판의 "텍스트·벡터 레이어의 저장 픽셀" 행에서 벡터 쪽은 귀속 오류라서 지웠고, 7차 개정이 함께 지운 텍스트 쪽은 병합 뒤 검토로 되살렸다. **22차 개정(R0·R1)**: R0의 텍스트 레이어 70개 가운데 저장된 렌더에 그림이 있는 것은 4개였고, 그 렌더는 말풍선 그림과 레코드 50 이미지를 3.8절의 자리에 놓은 것과 같았다(낡지 않았다). 그래도 대부분은 저장된 렌더가 비어 있어, 이 판은 레이어마다 뜻이 같도록 저장된 렌더 대신 레코드 50 이미지를 합성해 `pixels`로 싣는다(말풍선은 그리지 않는다) |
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
  pixelSink?: ClipPixelSink;      // 11차 개정. 레이어 픽셀·마스크를 풀자마자 넘긴다(5.4절)
  vectorPointDetails?: boolean;   // 27차 개정. 참이면 벡터 점의 구간 사각형과 나머지 칸(+16~+31, +40~+87)을 싣는다(3.9절, 기본 false)
  vectorBrushStyles?: boolean;    // 28차 개정. 참이면 벡터 객체가 가리키는 브러시 설정을 brushStyles에 싣는다(3.13절, 기본 false)
  vectorFillStyles?: boolean;     // 31차 개정. 참이면 채움·말풍선이 가리키는 채움 설정을 fillStyles에 싣는다(3.9절, 기본 false)
  vectorBrushPictures?: boolean;  // 31차 개정. 참이면 브러시의 끝 모양 묶음과 질감 그림을 brushPictures에 싣는다(3.19·3.20절, 기본 false)
  specialRulers?: boolean;        // 38차 개정. 참이면 레이어의 특수 자를 rulers에 싣는다(3.27절, 기본 false)
  printFrames?: boolean;          // 39차 개정. 참이면 캔버스의 재단 설정을 printFrames에 싣는다(3.28절, 기본 false)
}): Promise<ClipDocumentImportResult>
```

결과(`format: "clip-document"`, `specProfile: "clip-secondary-spec"`)는 `canvas`, `layers`, `previewPng`, `warnings`, `unsupported`, `diagnosticCounts`(진단 코드별 총 건수), `source`(길이, SHA-256), `brushStyles`(28차 개정. `vectorBrushStyles`가 참이면 벡터 객체가 가리키는 브러시 설정을 `MainId`로 찾는 맵, 아니면 null, 3.13절. 29차 개정에서 설정에 둘째 설정 `dualStyleId`·`dualStyle`과 R1에만 있는 열을 더했고, 없는 열과 NULL 칸도 기본값으로 싣는다), 31차 개정의 `fillStyles`·`brushPictures`(옵션을 켜지 않으면 null)와 `timeline`(3.14절), 38차 개정의 `rulers`(옵션을 켜지 않으면 null, 3.27절), 39차 개정의 `printFrames`(옵션을 켜지 않거나 보이는 재단 설정이 없으면 null, 3.28절)를 담는다. `warnings`·`unsupported` 목록은 코드마다 50건에서 접히지만(아래) `diagnosticCounts`는 접히기 전의 건수라서 레이어가 수천 개인 문서에서도 코드별 분포를 그대로 보여 준다. 레이어의 `storedBlocks`(마스크는 `mask.storedBlocks`)는 압축 데이터가 있어 실제로 푼 블록 수이고, 0이면 그 레이어 전체가 초기 색이다. `specProfile`은 이 구현이 따른 근거가 제3자 문서뿐임을 값으로 남긴 것이다. 레이어는 깊이 우선·위쪽 먼저의 `index`, `parentIndex`, `depth`, `kind`, 속성(원본 값과 환산 값), `placement`, `extent`, `pixels`(RGBA8 직선 알파), `mask`, `text`, `vector`, `effectsAttached`, `effects`(9차 개정, 3.11절), `adjustment`, `expressionColor`(10차 개정, 3.3절)를 가진다. 31차 개정은 `effectiveVisible`, `timeline`·`timelineHidden`·`transform`·`maskTransform`(3.14절), `clipBase`·`passThrough`·`outputAttribute`(3.15절), `drawSubColor`·`previewColor`(3.16절), `material`(3.18절)을 더했다. 종류에는 10차 개정에서 `keyframe`, 31차 개정에서 `audio`를 더했다. 11차 개정의 `pixelSink` 옵션을 주면 `pixels`·`mask.values`는 null이고 버퍼는 넘겨받는 함수로 간다(5.4절). 7차 개정에서 더한 `text`는 텍스트·작품 정보 레이어의 글자 묶음(`groups`: 본문, `textTruncated`, 서식 값, 레코드 ID·길이 목록, 3.8절)이다. 다른 종류이거나, 텍스트 열이 없거나, 문서 한도 뒤이거나, 판독기가 실패하면 null이다. `vector`는 그 레이어의 벡터 목록이다(30차 개정: `vectorType`, 목록을 찾은 길 `source`, `lists`: `id`, `role`, `objects`, `pointCount`, `truncated`. 목록 행을 다 읽었는지 모르면 참인 `listsTruncated`, 3.9절). CSP가 벡터를 읽지 않는 레이어(벡터 관리자 열이 없거나 NULL)이거나 판독기가 실패하면 null이고, 가리키는 행이 없으면 `lists`가 빈다. 둘 다 좌표를 바꾸지 않고(레이어 화소) 그리지 않는다. 8차 개정에서 더한 `effectsAttached`는 레이어 효과가 켜졌는지, `adjustment`는 색조 보정 레이어의 종류와 설정 바이트다(3.10절).

**실패 정책**: 구조적으로 읽을 수 없는 문서(컨테이너가 `CSFCHUNK`가 아니거나(`CSFCHUNK`로 감싸지 않은 SQLite 단독 파일은 `.lip` 소재나 `.cmc` 작품 파일이라는 문구로 거부한다. `.cmc`가 SQLite 단독이라는 점은 S1 07, 7차 개정. 작품 파일은 `readClipWork`로 읽는다, 3.26절) SQLite 구역이 없음, `Canvas`·`Layer` 표나 필수 열·루트 폴더가 없음, 판독기 실패, 한도 초과, 중단)는 `ClipDocumentError`(코드 `aborted` `source-invalid` `options-invalid` `source-too-large` `container-invalid` `database-invalid` `reader-failed` `limit-exceeded` `limit-invalid`)로 던진다. **레이어 하나의 픽셀·마스크를 읽지 못한 것은 던지지 않고** `unsupported`에 레이어 위치와 이유 코드(`clip-offscreen-*`, `clip-layer-pixels-unreachable`, `clip-layer-pixels-scale` …)를 남기고 나머지를 계속 읽는다. 의도적으로 읽지 않는 종류·형식(`clip-layer-kind-not-rendered`, `clip-layer-cache-only`, `clip-layer-adjustment-not-applied`, `clip-layer-effect-not-applied`, `clip-layer-kind-unsupported`, `clip-layer-frame-mask-not-stored`, 22차 개정의 `clip-layer-text-glyphs-only`·`clip-text-image-absent`)도 같은 목록에 남는다(1비트 단색을 알리던 `clip-offscreen-mono-unsupported`는 9차 개정에서 1비트를 읽게 되어 없앴다. 변환이 있는 글자 묶음을 알리던 22차의 `clip-text-image-transformed`와 정렬 오프셋이 있는 묶음을 알리던 23차의 `clip-text-image-aligned`는 23·24차 개정에서 그 묶음을 놓게 되어 없앴다). 이 코드들은 `CLIP_BY_DESIGN_UNSUPPORTED_CODES`로 내보내며, 실파일 검증은 `diagnosticCounts.unsupported`의 코드에서 이 집합을 뺀 나머지가 비어 있는지 본다(목록을 보면 접힘 요약 `clip-issues-collapsed`가 끼어 거짓으로 실패한다. 1비트 단색은 `clip-offscreen-format`이 아니라 `clip-offscreen-mono-unsupported`로 알려 일반적인 형식 불일치와 구분한다). 작품 정보 레이어는 글자 묶음을 읽으면서도 작품명·화수·작가를 가르지 않으므로 `clip-layer-kind-unsupported`(의도된 미지원)로 남는다. 판정 표 어디에도 맞지 않은 `other` 레이어는 7차 개정부터 `clip-layer-kind-unknown`으로 알리며 이 코드는 의도된 미지원 집합에 넣지 않았다(실파일 검증이 판정 실패를 가려내게 하려는 것이다). 글자 묶음·벡터 목록의 한도 진단도 `unsupported`(resource)에 남는다(3.8·3.9절). 읽기 실패 문구는 "픽셀 읽기 실패: …" / "마스크 읽기 실패: …" 꼴이다.

경고 쪽에는 `clip-offscreen-external-absent`·`clip-vector-external-absent`(데이터 청크가 없어 초기 색을 썼거나 빈 목록으로 읽었다), `clip-vector-list-unreadable`·`clip-vector-lists-unreadable`·`clip-text-unreadable`·`clip-adjustment-unreadable`·`clip-layer-effect-unreadable`·`clip-preview-unreadable`(보조 표·열을 읽지 못했지만 가져오기를 계속한다), `clip-layer-value-invalid`·`clip-layer-visibility-missing`(기본값으로 읽은 값, 3.3절), `clip-layer-effect-info-missing`·`clip-layer-effect-info-invalid`·`clip-layer-effect-version-unknown`(레이어 효과 설정, 3.11절), `clip-layer-gradient-info-missing`·`clip-layer-gradient-info-invalid`·`clip-layer-gradient-version-unknown`·`clip-layer-gradient-unreadable`(채움 설정, 3.12절), `clip-block-checksum-mismatch`(체크섬이 맞지 않아 블록의 데이터를 버렸다, 3.6절), `clip-external-duplicate-id`(같은 외부 ID가 둘 이상이면 처음 것만 쓴다), 글자 묶음·벡터 목록의 형식 진단(3.8·3.9절), 브러시 설정의 진단(`clip-brush-*`, 3.13절) 등이 남는다. 진단 목록은 전체 길이(`maxIssues`)와 **코드별 길이(50건)**를 모두 제한하고, 코드별로 넘친 건수는 `clip-issues-collapsed` 요약 한 건으로 붙는다(요약은 한도에 세지 않는다).

### 5.2 주입하는 SQLite 판독기의 약속

`ClipSqliteDatabase`는 `tableColumns(table)`(없으면 null)와 `select({table, columns, where?, distinct?, orderBy?, limit})`, `close()` 셋뿐이다. 가져오기는 일반 SQL을 만들지 않고 이 구조화된 요청만 보낸다.

- 표·열 이름은 상수와 `tableColumns` 결과에서만 온다. 판독기는 식별자를 검증해 인용하고, 값(`where.in`, 최대 500개)은 매개변수로 바인딩해야 한다.
- 열 모드 `length`는 큰 BLOB 열(`TextLayerString` `GradationFillInfo` `FilterLayerInfo` `ResizableImageInfo`, 30차 개정부터 옛 벡터 목록 열 `VectorNormalStroke` `VectorNormalFill` `VectorNormalBalloon`, 31차 개정부터 `VoiceSpeakParam`도)의 내용을 옮기지 않고 바이트 길이만 묻는다(TEXT도 DB 인코딩의 바이트 수이고, 판독기는 `octet_length(열)`로 묻는다. 다섯째 판까지는 TEXT를 글자 수로 세어, 맨 앞이 NUL인 TEXT 표지가 0으로 읽혀 종류 판정에서 빠지고 판독기가 셀을 엔진에 올렸다. 다섯째 판 검토). 벡터 연결 열 셋(`VectorNormalStrokeIndex` `VectorNormalFillIndex` `VectorNormalBalloonIndex`)은 S1 스키마 목록에서 `VectorObjectList.MainId`를 가리키는 정수 연결 열이라 레이어 행과 함께 수만 받는다(아래의 정수 열). 종류 판정은 획 연결 열이 NULL이 아닌지로 하고, 30차 개정부터 옛 목록 열만 있는 레이어도 본다(3.3절. 레이어 행 판까지는 그 NULL 여부만 `present` 모드로 묻고 연결 값은 따로 물었다). 앞선 판은 이 열을 "큰 BLOB 열"에 넣었는데 틀린 서술이었다(7차 개정이 정정).
- 열의 `limit`은 판독기가 TEXT·BLOB 셀을 데이터베이스 안에서 앞부분만 잘라 돌려 달라는 요청이다. BLOB은 앞의 `limit`바이트, TEXT는 앞의 `(textLimit ?? limit) × 4`바이트(DB 인코딩의 바이트)다. 이름·UUID(4,096. TEXT도 4,096바이트까지만 받도록 `textLimit` 1,024), `Offscreen.Attribute`(1 MiB + 1. BLOB만 쓰므로 `textLimit` 0), `Offscreen.BlockData`·`VectorObjectList.VectorData`(4,096. 외부 ID는 ASCII라 TEXT도 4,096바이트까지만 받도록 `textLimit` 1,024. 30차 개정부터 `VectorData`는 바이트 길이도 함께 묻고, 앞부분이 칸 전체가 아닌 데이터는 그 길이를 `limit`으로 같은 행만 다시 읽는다. 옛 벡터 목록 열은 레이어 행에서 잰 길이가 `limit`이다), 텍스트 칸(칸 한도 + 1: 본문 65,537, 서식 65,537, 두 배열 1,048,577. 16행씩 묶어 요청한다), 미리보기 `ImageData`(한도), 색조 보정 설정 `FilterLayerInfo`(65,536 + 1, BLOB만 쓰므로 `textLimit` 0), 정수·실수 열(16, `textLimit` 0: 수는 그대로 오고 잘못 든 BLOB은 16바이트, TEXT는 빈 글자로 온다)에 쓴다. 정수 열에는 `Layer`의 정수 열 36개(벡터 관리자 표지와 연결 열 셋 포함)와 행 ID(`_PW_ID`), 칸 조회의 `MainId`, `Canvas`·`VectorObjectList`·`Mipmap`·`MipmapInfo`·`Offscreen`의 정수·실수 열이 든다. 이 열들은 수만 읽으므로 결과는 같다. `CanvasId`는 칸을 다시 읽을 때 레이어 행의 셀과 그대로 견주므로 TEXT도 받는다(16, TEXT는 64바이트까지). 다섯째 판 검토가 앞의 둘을 더했다: 그 판까지 정수 열은 `limit` 없이 셀 그대로 받아 정수 열에 든 24 MiB TEXT 하나가 레이어 행 조회에서 +48 MiB로 왔고, 이름·UUID와 `Attribute`는 TEXT가 BLOB의 4배 바이트까지 왔다. 그 전의 이력: 행 ID 판의 위치 조회는 `_PW_ID`·`CanvasId`를 자르지 않아 다른 캔버스 행의 큰 셀이 칸 조회 동안 남았고(행 ID 판 검토의 측정: 1 MiB `CanvasId`를 가진 행 200개로 +200 MiB), 칸 조회의 `MainId`는 레이어 행 판 검토가 더했다(행 ID가 되풀이된 표에서는 큰 BLOB `MainId`의 행이 칸 조회로 왔다). **이 요청이 막는 것은 큰 셀이 JavaScript 힙으로 옮겨지는 것뿐이다.** SQLite 엔진은 `substr`을 계산하려고 셀 전체를 엔진 메모리에 올릴 수 있다(2차 독립 검토의 측정, 2026-10-30: `node:sqlite`에서 96 MiB BLOB 한 칸에 `substr(열, 1, 16)`을 적용하자 프로세스 메모리가 약 48에서 143 MiB로 늘었고 `length(열)`은 늘지 않았다). 앞선 판은 "수백 MB짜리 셀이 메모리에 올라오지 않게 한다"고 적었는데 틀린 주장이었다. 32비트 wasm 힙 같은 곳의 판독기는 바이트 길이(`octet_length(열)`, SQLite 3.43 이상. 셀을 엔진에 올리지 않는다. TEXT의 `length(열)`은 글자 수라 잘못된 UTF-8에서 크기를 막지 못하고 셀도 엔진에 올린다. 레이어 행 판 검토의 측정)로 크기를 먼저 보고 상한보다 크면 셀을 읽지 않고 셀과 같은 형식의 표지 값(BLOB은 `limit`바이트 이하, TEXT는 UTF-16 `(textLimit ?? limit) × 4`단위 이하. `textLimit`이 0이면 빈 글자)을 돌려주는 식으로 만들어도 된다. 다만 앞부분을 값으로 쓰는 열(`TextLayerString`, 레이어 이름·UUID)에는 표지 값이 아니라 실제 앞부분을 돌려줘야 한다(표지 값을 돌려주면 그 값이 본문·이름으로 읽힌다. 병합 뒤 검토가 계약에 더함). 이 저장소의 테스트용 판독기는 늘 실제 앞부분을 돌려준다. 숫자 셀은 자르지 않고 그대로 돌려줘야 한다. 넘침을 알리는 `limit`(허용 상한 + 1)은 `Offscreen.Attribute`와 텍스트 칸에 쓴다(TEXT로 저장된 본문은 판독기가 `limit × 4`바이트로 자르므로 구현은 돌려받은 글자열의 UTF-16 길이가 칸 한도를 넘으면 넘친 것으로 판정한다. 그 바이트 안에는 늘 칸 한도보다 많은 UTF-16 단위가 든다). TEXT를 글자로 세지 않는 것은 SQLite의 글자 수가 첫 NUL에서 멈추고(`substr`·`length`), 잘못된 UTF-8에서는 첫 바이트 뒤의 이어짐 바이트(0x80~0xBF)를 몇 개든 한 글자로 세기 때문이다. 행 ID 판까지는 TEXT를 글자로 잘라 잘못된 UTF-8이면 셀 전체가 왔고(행 ID 판 검토의 측정: 8 MiB 칸 16행에서 조회 하나가 256 MiB), 행 ID 판은 글자로 자른 뒤 바이트도 잘랐지만 NUL이 든 글자는 첫 NUL에서 진단 없이 끊었다(레이어 행 판 검토. 그 전 판들도 같았다). 올바른 UTF-8이면 `limit`글자는 늘 `limit × 4`바이트 안에 든다. 잘린 끝의 불완전한 글자는 대체 문자로 읽힌다. 열의 `textLimit`은 셀이 TEXT일 때 `limit` 대신 쓰는 수다(TEXT는 이 수 × 4바이트). BLOB만 뜻이 있는 텍스트 서식·배열 칸, 미리보기 `ImageData`, `Offscreen.Attribute`와 정수 열은 0을 넘겨 TEXT 내용을 옮기지 않는다(형식을 알 수 있게 빈 글자가 온다). 판독기는 셀의 형식을 바꾸지 않는다: TEXT는 글자열로, BLOB은 BLOB으로 돌려주고, 빈 TEXT·빈 BLOB은 NULL이 아니라 빈 값으로 돌려준다(획 연결 열의 종류 판정이 NULL 여부에 기댄다). 빈 BLOB에 `substr`을 쓰면 NULL이 나오므로 테스트용 판독기는 `coalesce`로 빈 글자·빈 BLOB으로 되돌린다(레이어 행 판까지는 빈 BLOB을 NULL로 돌려줘, 빈 본문 BLOB이 묶음 0개로 읽혔다). 이것을 판독기의 의무로 계약에 적은 것은 다섯째 판 검토다: 그 판의 계약 예시 식 `substr(CAST(열 AS BLOB), …)`는 TEXT를 BLOB으로, 빈 값을 NULL로 돌려줘, 그대로 만든 판독기에서는 긴 TEXT 이름 하나로 가져오기가 멈추거나 획 연결 열이 빈 레이어의 종류가 바뀌었다. 가져오기는 돌려받은 셀이 이 약속보다 길면(BLOB은 `limit`바이트, TEXT는 `(textLimit ?? limit) × 4` UTF-16 단위 초과) `reader-failed`로 멈춘다(레이어 행 판 검토가 더함: 옛 계약대로 TEXT를 글자로만 자르는 판독기는 진단 없이 5.3절의 상한을 넘었다). 진단 문구는 셀의 형식과 길이, 상한을 적는다(다섯째 판 검토: 그 판은 TEXT에도 BLOB 상한 `limit`을 적어, `textLimit` 0인 칸의 세 글자 TEXT를 65,537보다 길다고 적었다). 이름·UUID는 허용 문자 수(`maxTextCharacters`, 기본 1,024)가 아니라 그 4배인 4,096바이트를(TEXT는 `textLimit` 1,024 × 4), 외부 ID는 4,096바이트를 요청하며 넘침을 따로 알리지 않는다(기본 한도 + 1개의 UTF-16 단위는 UTF-8로 3,075바이트 이하라 늘 이 안에 든다).
- 레이어 칸의 묶음 조회(`chunked-sqlite-layer-cells.ts`). 텍스트 칸은 레이어 id 16개씩 칸을 한 번에 읽는다. 색조 보정 설정도 같은 방법으로 레이어 16개씩 읽는다(8차 개정, 3.10절). 레이어 효과 설정도 같다(9차 개정, 3.11절. 칸마다 65,536 + 1바이트). `Layer`에 `_PW_ID` 열이 있으면 `readClipLayerRows`가 레이어 행을 읽을 때 행 ID와 `CanvasId` 셀도 함께 받아 두고(`ClipLayerRow.rowId`·`canvasCell`), 칸은 그 행 ID로 묻는다(`where: { column: "_PW_ID", in: 행 ID }`, 한도는 레이어 수). `_PW_ID`는 S1 02가 적은 SQLite 행 ID(AUTOINCREMENT)이고, S1의 스키마 목록에서 `.clip` 719개 모두의 `Layer`에 있다. 돌아온 행은 `MainId`·행 ID가 그 레이어 행과 같고 `CanvasId` 셀이 그 행의 셀과 같은 값일 때만 받으며, 같은 레이어의 행이 두 번 오면 처음 것만 쓴다. 캔버스는 레이어 행의 셀과 그대로 견주므로 `CanvasId`가 TEXT 친화도인 표의 '1.0'처럼 SQL 비교로만 그 캔버스인 값도 맞는다. 그래서 행 ID가 행 ID 별칭인 표에서는 칸이 레이어 속성을 읽은 바로 그 행에서 오고(같은 `MainId`의 행을 판독기가 어느 순서로 주는지에 기대지 않는다), 되풀이된 `MainId`나 다른 캔버스의 행은 이 조회에 들지 않으며, 묶음마다 조회는 한 번이다. 행 ID가 안전 정수가 아니거나, 같은 캔버스에 `MainId`와 행 ID가 모두 같은 행이 또 있어 가려낼 수 없는 레이어(`rowId` null)는 칸을 읽지 않고 알린다. 행 ID가 되풀이된 표(`_PW_ID`가 행 ID 별칭이 아닌, S1 목록 밖의 표)에서 같은 행 ID의 다른 행이 한도를 채우면 받지 못한 레이어만 `MainId`로 한 번 더 묻는다(한도는 그 수, 같은 조건의 행만 받는다). 행이 한도보다 적게 왔으면 다른 행에 밀린 것이 아니므로 다시 묻지 않는다. 그래서 묶음마다 조회는 2번 이하다. 끝내 받지 못한 레이어는 `clip-layer-rows-crowded`(semantic, 레이어 수)로 알린다. 열 하나의 조건과 한도로 묻는 한, 손상 행이 두 조회의 한도를 모두 채우는 것은 막을 수 없다(손상 행이 놓친 레이어의 `MainId`와 다른 레이어의 행 ID를 함께 가지면 그 레이어들은 알리고 읽지 않는다. 레이어 행 판 검토. S1 목록 밖의 조작된 표에서만 생긴다). `Layer`에 `_PW_ID` 열이 없으면(S1의 목록에는 그런 파일이 없다) 칸을 `MainId`로 한 번만 묻고(한도는 id 수), `CanvasId`(16)를 레이어 행의 셀과 견주어 다른 캔버스의 행은 받지 않는다. 이때는 한도에 닿았을 때 경계와 그보다 큰 id 가운데 행을 받지 못한 것과 다른 캔버스의 행만 온 id를 알린다. 같은 캔버스에 `MainId`가 되풀이된 레이어는 어느 행의 칸인지 가려낼 수 없어 묻지 않고 알린다(다섯째 판 검토: 그 판까지는 레이어 속성은 처음 행에서, 칸은 `MainId` 순서로 처음 온 행에서 읽어, 파일이 둔 색인이 두 조회의 순서를 갈라 놓으면 이름과 칸이 다른 행에서 왔다. 행 ID가 있는 표는 넷째 판이 풀었다). 레이어 행 없이 부르면(시험·도구의 직접 호출) 캔버스를 정수로 읽어 견준다. 벡터 연결 열 셋은 정수 칸이라 레이어 행을 읽을 때 함께 읽고 따로 묻지 않는다(레이어 행 판까지는 텍스트 칸처럼 500개씩 따로 물었다). 30차 개정에서 더한 `VectorNormalType`과 옛 벡터 목록 열의 길이도 같다. 옛 벡터 목록 열의 내용은 목록을 풀 때 레이어 하나씩 이 방법(행 ID 또는 `MainId`)으로 읽고, 온 칸의 길이가 레이어 행에서 잰 길이와 다르면 쓰지 않는다.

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

**글자 이미지 합성(22차 개정).** 텍스트 레이어의 묶음 이미지(서식 레코드 50의 오프스크린)는 다른 오프스크린과 같은 해독(출력 예산·작업량·`maxLayerPixels`)을 거친다. 합성 버퍼(묶음 이미지들의 외접 사각형 × 4바이트)도 만들기 전에 출력 예산과 작업량에 잡고, 외접 사각형이 `maxLayerPixels`를 넘으면 합성하지 않는다(`clip-text-image-limit`). 묶음 이미지는 합성한 뒤 버리고 몫을 돌려주며, 넘겨받는 함수가 있으면 합성 버퍼도 넘긴 뒤 돌려준다. 레이어 픽셀·마스크 다음에 푼다.

zlib 해제기(`inflateZlib`)는 `DecompressionStream` 대신 순수 구현이다: 출력 상한(`maxOutputBytes`)·기대 크기(`expectedBytes`)·DEFLATE 블록 수 상한(`maxBlocks`)을 강제하고, 헤더·FDICT·Adler-32를 확인하며, 잘림·압축 폭탄에 정해진 오류만 낸다. 불완전한 부호 집합과 EOB만 있는 부호 같은 드문 경우도 zlib과 같게 받아들이거나 거부한다. Node `zlib`과 수준·전략·`memLevel`·`windowBits`(9, 12, 15)를 바꿔 가며 같은 결과를 내는지 대조하고, DEFLATE를 비트 단위로 직접 쓰는 빌더(`deflate-writer.ts`)로 Node `zlib`이 만들지 못하는 스트림(과다 구독·불완전 부호·15비트 부호·범위를 벗어난 개수·반복 부호의 경계)을 시험한다.

**글자 묶음·벡터 목록의 고정 한도(7차 개정).** `ClipDocumentLimits`에 없는 고정값이라 호출자가 바꿀 수 없고, 디코드 예산(`maxDecodedBytes`·`maxWorkBytes`)에도 세지 않는다.

| 한도 | 값 | 넘으면 |
| --- | ---: | --- |
| `CLIP_TEXT_LIMITS.maxGroupCharacters`(묶음 하나의 본문, UTF-16 코드 단위) | 16,384 | 자르고 `clip-text-truncated` |
| `CLIP_TEXT_LIMITS.maxGroups`(레이어당 묶음) | 256 | 넘는 묶음을 읽지 않고 `clip-text-groups-exceeded` |
| `CLIP_TEXT_LIMITS.maxRecordsPerGroup` | 1,024 | 나머지 레코드를 읽지 않고 `clip-text-records-exceeded` |
| `CLIP_TEXT_LIMITS.maxSpansPerGroup`(묶음 하나의 구간 서식, 31차 개정) | 4,096 | 나머지 구간을 읽지 않고 `clip-text-spans-exceeded` |
| `CLIP_TEXT_LIMITS.maxStringCellBytes`(`TextLayerString`) | 65,536 | 앞부분만 본문으로 읽고 `clip-text-truncated` |
| `CLIP_TEXT_LIMITS.maxAttributesCellBytes`(`TextLayerAttributes`) | 65,536 | 서식을 읽지 않고 `clip-text-cell-oversized` |
| `CLIP_TEXT_LIMITS.maxArrayCellBytes`(두 배열 칸 각각) | 1,048,576 | 그 배열을 읽지 않고 `clip-text-cell-oversized` |
| `CLIP_TEXT_DOCUMENT_LIMITS.maxCharacters`(본문과 글꼴 이름) · `maxRecords` · `maxGroups`(문서 전체, 빈 묶음도 셈) | 4,194,304 · 262,144 · 262,144 | 넘긴 레이어까지 읽고 멈추며 `clip-text-document-limit` |
| `CLIP_VECTOR_LIMITS.maxObjectsPerList` | 262,144 | 나머지 객체를 읽지 않고 `clip-vector-objects-exceeded` |
| `CLIP_VECTOR_LIMITS.maxPointsPerObject` | 1,048,576 | 그 객체부터 읽지 않고 `clip-vector-points-exceeded` |
| `CLIP_VECTOR_DOCUMENT_LIMITS.maxLists`(문서 전체에서 받는 목록 행. 열쇠가 맞지 않는 행도 셈) | 65,536 | 그 뒤 행을 읽지 않고 `clip-vector-document-limit`. 찾지 못한 목록이 있는 레이어는 `listsTruncated` |
| `CLIP_VECTOR_DOCUMENT_LIMITS.maxObjects`(문서 전체 객체, 점 없는 객체 포함) | 262,144 | 그 객체부터 읽지 않고 뒤의 목록은 비우며 `clip-vector-object-budget-exceeded` |
| `CLIP_VECTOR_DOCUMENT_LIMITS.maxPoints`(문서 전체 점) | 4,194,304 | 그 객체부터 읽지 않고 뒤의 목록은 비우며 `clip-vector-point-budget-exceeded` |
| `CLIP_VECTOR_DOCUMENT_LIMITS.maxInlineBytes`(칸에 든 목록 데이터를 따로 읽는 바이트의 문서 전체 합, 30차 개정) | 268,435,456 | 그 목록을 읽지 않고 `clip-vector-inline-budget-exceeded` |

점 하나는 결과에서 24바이트(타입 배열 넷)라 문서 한도까지 약 96 MiB다. 18차 개정부터 104·120바이트 점은 조종점 16·32바이트(객체마다 타입 배열 하나)가 더해져 각각 약 160·224 MiB다. 같은 개정에서 문서 한도를 채운 입력(객체 262,144개 × 점 16개)으로 결과가 붙잡는 메모리를 쟀다(Node 24.22.3, GC 뒤 힙과 배열 버퍼): 점 크기 88이 407 MiB, 104가 521 MiB, 120이 585 MiB였다. 입력도 점 크기만큼 커서(약 392·459·526 MB) 입력 바이트당 결과는 1.1~1.2배로 비슷하다. 27차 개정에서 점 묶음마다 `details` 칸이 생겨(기본 null) 같은 입력이 409·523·587 MiB가 되었다. `vectorPointDetails`를 켜면 점마다 48바이트(실수 10개와 정수 둘)와 객체마다 타입 배열 셋이 더 들어 771·884·948 MiB(입력의 약 1.8~2.0배)였다(Node 24.22.3, 같은 방식). 30차 개정은 객체의 칸을 늘리고 나머지 칸에 구간 사각형(점마다 16바이트, 객체마다 타입 배열 하나)을 더해, 같은 입력이 417·531·595 MiB, 나머지 칸을 켜면 점마다 64바이트에 객체마다 타입 배열 넷으로 894·1,008·1,072 MiB(입력의 약 2.1~2.4배)가 되었다. 점이 하나인 객체 262,144개(입력 46 MB)는 337 MiB(나머지 칸을 켜면 585 MiB), 점이 없는 객체 262,144개(입력 23 MB)는 93 MiB였다(2026-12-22, Node 24.22.3, 같은 방식). 이 몫은 켜는 호출자가 지고 문서 한도는 바꾸지 않았다. 목록 행 조회는 행마다 `VectorData`의 앞 4,096바이트를 들고 있어, 행 65,536개가 모두 그만한 데이터를 칸에 담으면 약 256 MiB다(입력 크기를 넘지 않는다). 그보다 큰 칸은 목록 하나씩 따로 읽어 풀고 놓으며, 조회 하나는 같은 `MainId`의 앞선 행 칸까지 받을 수 있어 그 몫까지 `maxInlineBytes`에 센다. 텍스트 칸은 조회 하나에 16행 이하만, 칸마다 `칸 한도 + 1`로 요청한다(BLOB은 바이트라 배열 칸 둘이 각각 1 MiB까지). TEXT 칸은 판독기가 앞의 `(칸 한도 + 1) × 4`바이트로만 자르고(글자로 세지 않는다), 서식·배열 칸의 TEXT는 옮기지 않는다(5.2절). 묶음의 행은 다 푼 뒤 다음 묶음을 묻기 전에 버린다(시험이 약한 참조로 고정한다: 버리지 않으면 첫 묶음의 행 16개가 다음 칸 조회 동안 남는다). 그래서 한꺼번에 들고 있는 칸 데이터는 칸이 BLOB이면 약 34 MiB(16행)이고, 본문 칸이 잘못된 UTF-8의 TEXT면 행마다 약 0.5 MiB가 더해져 약 41 MiB 이하다. 2026-11-29 Node 24.22.3에서 잰 값(텍스트 레이어 48개, 칸 조회마다 GC 뒤 그 조회가 돌려준 행의 힙과 배열 버퍼, `_PW_ID`가 없는 표에서도 같다): 칸 넷을 칸 한도 + 1바이트의 BLOB으로 채우면 최대 +34.0 MiB, 그 가운데 본문을 이어짐 바이트로 채운 8 MiB TEXT로 바꾸면 +41.0 MiB, 칸 넷을 모두 4바이트 글자의 TEXT로 채우면 +4.0 MiB였다. 행 ID 판까지는 TEXT 칸을 글자로만 잘랐다. 그래서 본문이 잘못된 UTF-8이면 칸 전체가 왔다(같은 입력에서 조회 하나가 +289 MiB). 경계로 나눠 다시 묻던 판은 묶음의 행을 다음 묶음의 조회 동안에도 쥐고 있었다(수정분 재검토의 측정: 정상 파일에서 약 68 MiB(32행), 손상 입력에서 약 100 MiB(47행)). 결과에는 자른 본문만 남는다. V8에서는 잘라 낸 글자열이 원래 글자열을 붙잡으므로(측정: 8 MiB 글자열 여덟 개를 16,384자로 자른 결과만 쥐어도 원래 글자열 144 MiB가 남았다) 자른 본문·이름은 사본으로 만든다(`truncateClipText`). 레이어 행 판까지는 그렇게 하지 않아, 텍스트 레이어마다 본문 칸과 배열 칸의 묶음 글자열이 결과와 함께 남았다(레이어 행 판 검토의 계산: 레이어당 약 2 MiB까지. 측정: 약 1 MiB의 잘못된 UTF-8 묶음을 가진 텍스트 레이어 32개에서 결과를 쥔 채 +32.6 MiB가 +1.7 MiB로). 사본을 만드는지는 기능 시험으로 가려낼 수 없어 이 측정으로만 확인했다. 색조 보정 설정(8차 개정)은 조회 하나에 16행 × 64 KiB(약 1 MiB) 이하이고, 결과에는 설정 바이트의 사본이 문서 전체 16 MiB까지 남는다(S1 목록의 가장 긴 값은 4,168바이트다. 3.10절). 레이어 효과 설정(9차 개정)도 조회 하나에 16행 × 64 KiB 이하이고, 결과에는 효과 종류와 테두리 설정 값만 남아 바이트 사본이 없다(R0의 BLOB은 610바이트다). 1비트 오프스크린의 출력은 8비트와 같은 크기(회색은 RGBA8, 마스크는 한 바이트)이고 디코드 예산(`maxDecodedBytes`)에 같게 센다. **객체·묶음 하나의 크기(측정)**: 2026-11-29 Node 24.22.3에서 스크래치 스크립트로 잰 힙 증가(배열 버퍼 포함)는 점 없는 벡터 객체(입력 76바이트) 약 330바이트, 점 1개짜리 객체(입력 164바이트) 약 1.3 KB(객체마다 타입 배열 넷을 따로 만든다), 빈 글자 묶음(입력 4바이트) 약 150바이트였다. 7차 개정 초안은 문서 전체의 객체 수와 묶음 수에 상한이 없었고 같은 외부 블록을 가리키는 목록 행을 행마다 다시 풀었다. 그래서 점 없는 객체 262,144개(약 20 MB)로 채운 블록 하나를 행 N개가 가리키면 N × 약 310 MB가 늘었다(독립 검토의 측정: N = 4에서 힙 1.2 GB, 진단 없음). 독립 검토 뒤 객체 수(262,144)와 묶음 수(262,144)에 문서 상한을 두고 같은 블록은 한 번만 풀도록 고쳤다. 점 없는 객체는 얼린 빈 점 묶음 하나를 함께 쓴다. 이제 입력 대비 증폭이 가장 큰 경우는 점 1개짜리 객체로 객체 상한을 채운 약 340 MB(262,144 × 1.3 KB, 입력 약 43 MB)와 빈 묶음 상한의 약 39 MB다. 여러 상한을 함께 채운 최악은 이보다 크다(병합 뒤 검토의 측정과 계산값): 벡터는 점 16개짜리 객체 262,144개로 객체·점 상한을 함께 채우면 약 420 MB(객체당 약 1.6 KB, 입력 약 390 MB)이고, 텍스트는 묶음마다 글자 16자와 레코드 하나를 두면 글자·레코드·묶음 상한을 함께 채우며, 레코드 종류에 따라 뜻을 모르는 레코드의 약 110 MB(묶음당 약 420바이트)에서 네 모서리 레코드 64의 약 170 MB(묶음당 약 656바이트, 입력 약 25 MB)까지다(수정분 검토의 측정). 글꼴 이름은 수정분 검토 전에는 어느 문서 한도에도 세지 않아 입력 크기로만 묶였다(긴 이름이면 입력의 약 2배). 이제는 문서 글자 수에 센다. 텍스트 문서 한도는 레이어를 다 푼 뒤에 보므로 마지막 레이어 하나만큼 더 넘을 수 있다(칸 한도 때문에 묶음 256개, 레코드 약 13만 개, 글자 약 218만 자까지: 본문 약 106만 자와 글꼴 이름 약 111만 자. 수정분 재검토의 측정). 목록 하나에 타입 배열 넷을 두고 객체가 그 구간을 가리키게 하면 벡터 쪽 값을 줄일 수 있다(8절). 벡터 목록은 하나를 풀기 전마다 `pace()`를 부른다. 목록 하나(객체 262,144개까지)를 푸는 동안에는 양보하지 않는다.

**타임라인·끝 모양·이미지 소재(31차 개정).** 타임라인의 한도는 3.14절, 이미지 소재의 놓기 정보는 65,536바이트(3.18절), 끝 모양 묶음 하나의 그림은 4,096개(3.19절)다. 끝 모양과 질감 그림, 이미지 소재의 원본은 다른 오프스크린과 같은 해독 예산(`maxDecodedBytes`·`maxWorkBytes`)을 쓴다.

**브러시·채움·끝 모양의 사슬(28차 개정, 29차 개정, 3.13절).** 고정 한도는 `CLIP_STYLE_CHAIN_LIMITS`의 둘이다(31차 개정에서 네 표가 함께 쓰는 모듈로 옮겼다. 앞선 이름은 `CLIP_BRUSH_LIMITS`). `maxChainRows`(65,536)는 표마다 사슬을 만들려고 열쇠 열(`MainId`·`CanvasId`·`NextIndex`, 설정 표는 `DualStyleIndex`도)을 읽는 행 수이고(R0의 표 하나 최대 1,579행), 넘으면 그 표를 읽지 않는다. `maxSameIdRows`(64)는 한 번호(`MainId`)의 행 수이고(다른 캔버스의 행 포함. R0는 모두 1), 설정·그래프 행은 넘으면 그 번호의 행을 읽지 않는다. 관리자 행은 그 번호의 행을 한도 + 1행까지 받아 그 가운데 이 캔버스의 첫 행을 쓰고, 한도 + 1행을 받았는데 이 캔버스의 행이 없을 때만 관리자 행을 찾지 않는다. 두 한도 모두 `clip-brush-chain-too-long`(resource)을 남긴다. 셀은 효과 칸을 64바이트, `ControlPoints`를 4,097바이트(한도 4,096 + 1)까지만 요청한다. 설정 하나는 결과에서 효과 15개와 열 값 55개(실수 33·정수 22)라 약 5 KiB이고, 둘째 설정이 있으면 그만큼 더 든다. 사슬 한도를 채운 최악 입력(설정 65,536개, 효과 칸이 모두 비트 0x1F1인 40바이트 BLOB, 수 열 55개)으로 2026-12-17 이 환경(Node 24.22.3, `--expose-gc`, GC 뒤 힙과 배열 버퍼)에서 다시 쟀다. 그래프가 없으면 결과가 약 306 MiB이고 5.1초가 걸렸다(입력 DB 67.3 MB). 점 16개짜리 그래프 65,536개를 더하면 약 350 MiB, 5.4초였다(DB 86.5 MB). 설정마다 둘째 설정을 두면(`DualStyleIndex`가 다음 설정을 가리키는 입력) 둘째 설정 65,536개가 더 생겨 그래프까지 약 653 MiB, 10.1초였다. 모든 설정이 같은 둘째 설정을 가리켜도 둘째 설정은 가리키는 설정마다 따로 만들므로 그래프 없이 약 546 MiB, 6.2초였다. 28차 개정의 값(약 386 MiB·428 MiB)은 Node 22.23.5에서 잰 것이라 견주지 않는다. 옵션을 켠 호출자만 지는 몫이다. 그래프는 번호마다 한 번만 만들어 효과들이 함께 쓰고, 기본 곡선 셋도 결과마다 하나다. 효과마다 남는 경고(`clip-brush-graph-missing` 등)는 코드마다 50건에서 접히므로(5.1절) 경고가 메모리를 늘리지 않는다. 묶음 조회 앞과 설정 500개를 만들 때마다 `pace()`를 부른다. `clipBrushStamp`는 찍기 하나의 값을 정해진 수의 계산으로 내고 메모리를 남기지 않는다(회전을 감는 걸음도 `wrapClipBrushAngle`이 50번 안쪽으로 줄인다).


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

### 5.5 앱의 변환기 (31차 개정)

앱의 `.clip` 가져오기는 이 코덱의 결과를 Studio 요소로 바꾼다. 입구는 `apps/web/src/domains/creator/workspace/clip-interchange.ts`이고 변환은 같은 폴더의 `clip-convert.ts`와 `clip-*.ts`가 나눠 한다. 31차 개정은 아래 규칙으로 바꾸어, 고칠 수 있는 요소로 남기면서 CSP가 보여 주는 그림에 맞춘다. 옮기지 못한 것은 요소마다 손실 보고에 적는다.

| CSP | Studio | 원본과 다른 점 |
| --- | --- | --- |
| 래스터 | 캔버스에 놓인 자리의 이미지. 자기 마스크는 `maskSrc` | 없다 |
| 이미지 소재·키프레임 레이어 | 원본 이미지에 자리·회전·기울기·뒤집기를 준다. 되풀이·원근·표현색 미리보기가 있거나 화소가 네모나게 보이게 키운 소재는 `paintClipMaterial`로 캔버스에 칠한 이미지로 | 메시·퍼펫은 변형하기 전 모습으로 놓는다 |
| 벡터 획: 속이 찬 굳은 펜 | 자리마다 폭이 있는 선(`croquis-capsule-outline`). 폭과 진하기는 3.9절의 어림 | 가장자리의 화소가 조금 다르다 |
| 벡터 획: 종이 질감, 부드럽거나 거친 끝, 띄엄띄엄 찍기, 획을 따라 달라지는 진하기(36차 개정) | 캔버스 해상도로 찍어 칠한 이미지(3.25절) | 획을 하나씩 고칠 수 없다. 앞선 판은 무늬 없는 선으로 옮겼다 |
| 지우는 획 | 굳은 지우개는 앞선 선을 기하로 잘라 낸다. Studio의 지우개는 쪽 전체를 지우므로 쓰지 않는다. 연하거나, 채움이나 칠한 획을 지우는 지우개는 그 지우개까지를 이미지 한 장으로 칠한다(36차 개정) | 선을 자른 경계가 조금 다르다: 화소로 지운 것과 견주면 지울 넓이의 0.6~4.5%가 남고 3.4~9.9%를 더 지운다. 칠한 이미지에서는 CSP와 같다 |
| 리본 획 | 캔버스 해상도로 칠한 이미지(3.19절) | 획으로 고칠 수 없다 |
| 말풍선 | 글자가 든 말풍선과 그것에 닿은 말풍선을 이어 Studio 말풍선 하나로. 글이 없으면 도형과 선 | 테두리 굵기가 바뀌면 평균(폭의 산포 0.25까지만 잇는다). 글이 여럿이면 하나만 말풍선에 들고 나머지는 위에 얹는다 |
| 글자 | 텍스트 요소. 크기·굵기·색·정렬·줄 간격·글자 간격·루비를 옮기고 CSP가 그린 자리의 가운데(또는 맞춘 쪽)에 놓는다 | 글꼴이 없으면 모양이 다르다. 구간 서식은 가로로 쓴 한 줄에서만 살리고, 여러 줄이면 글자를 가장 많이 덮는 값 하나로 쓴다. 밑줄·취소선·윤곽선은 옮기지 않는다. 구간 서식을 살린 글자가 있으면 실시간 문서는 그것을 읽는 편집기(`studio-crdt-lettering-v1`)에만 열린다 |
| 채움 레이어 | 쪽을 덮는 사각형 도형. 가리는 것이 있으면 보이는 곳만 오려 낸 이미지 | Studio의 그라데이션으로 같은 색이 나오지 않는 것(투명, 원·타원의 일부, 색 단계가 많은 것)은 칠한 이미지로 |
| 컷 틀 폴더 | 내용을 자르는 투명한 컷과 그 위의 테두리 선. 자리는 `LayerOffset` + `MaskOffset` | 칸이 여럿이면 합친 모양 하나 |
| 색조 보정 | 조정 요소. 값은 결과가 같아지게 바꾼다(아래) | 텍스처 맵과 2값 트레이스는 옮기지 않는다 |
| 용지 | 새 페이지의 배경색. 용지와 섞이거나 용지의 색을 바꾸는 레이어가 있으면 같은 색의 잠긴 사각형도 맨 아래에 놓는다(아래). 맨 아래에 깔리지 않았거나 비치는 용지는 채움처럼 사각형 도형 | 지금 페이지에 얹을 때는 가져오지 않는다. 숨긴 용지는 가져오지 않고 알린다 |
| 레이어 효과의 테두리 | 이미지로 옮기는 레이어는 그림에 합친다. 획·말풍선·채움·폴더는 따로 그린 이미지를 바로 아래에 놓는다. 말풍선에 들지 않은 글자는 글자의 테두리로 옮긴다 | 합친 테두리는 끄거나 굵기를 바꿀 수 없고, 따로 놓은 테두리는 레이어를 고쳐도 따라가지 않는다 |
| 레이어 효과의 톤(32차 개정) | 원본 해상도로 망점을 찍은 이미지. 채움과 벡터 레이어는 먼저 원본 해상도로 칠한다 | 농도·선 수·각도를 바꿀 수 없다. 글자와 폴더의 톤, 키프레임으로 옮긴 채움과 벡터의 톤은 옮기지 않고 알린다. 그림으로 된 망점(꽃·하트 따위)은 원으로 찍고 알린다 |
| 레이어 효과의 수채 경계(33차 개정) | 그림에 합친 이미지. 채움과 벡터 레이어는 먼저 원본 해상도로 칠한다. 캔버스를 빈틈없이 덮은 채움에는 바뀌는 곳이 없어 도형으로 남긴다 | 끄거나 세기를 바꿀 수 없다. 글자와 폴더의 수채 경계, 키프레임으로 옮긴 채움과 벡터의 수채 경계는 옮기지 않고 알린다 |
| 레이어 효과의 오버레이 텍스처(34차 개정) | 이미지 둘. 뺄 값은 어두운 회색을 리니어 번으로, 더할 값은 그만큼의 알파를 가진 흰색을 더하기(발광)로 얹는다 | 세기는 두 이미지의 불투명도로만 바꾼다. 함께 건 합성 모드는 버린다. 글자와 폴더의 텍스처는 옮기지 않고 알린다. 키프레임으로 옮긴 그림이나 2²⁶화소가 넘는 캔버스에서는 그림을 숨기고 알린다. 톤과 선 추출을 모두 함께 켜면 선은 옮기지 않고 알린다 |
| 레이어 효과의 선 추출(35차 개정) | 찾은 선을 그린 이미지로 바꾼다. 벡터 레이어는 원본 해상도로 칠한 다음 찾는다. 톤이나 수채 경계를 함께 켜면 한 장으로 합친다 | 끄거나 세기를 바꿀 수 없고, 획을 하나씩 고칠 수 없다. 글자에 건 것은 옮기지 않고 알린다. 캐니의 선을 다듬는 설정은 옮기지 않고 알린다 |
| 폴더 | 가장 안쪽 폴더가 그룹, 이름에 경로. 한 장으로 합쳐 얹어야 하는 폴더는 그룹의 합성 폴더로 적는다(아래) | 그룹이 겹치지 않고, 끊긴 구간은 같은 이름의 그룹 둘이다. 같은 합성 폴더에 든 그룹은 나뉘어도 한 장으로 합쳐진다 |

**가려지는 모양.** Studio의 마스크는 이미지 하나에만 걸리고 클리핑의 기준은 요소 하나다. 그래서 바깥 폴더의 마스크와 클리핑이 레이어를 가리면 그 모양을 성긴 칸(쪽 화소의 절반, 최대 16,777,216칸)에 그려, 이미지는 `maskSrc`로, 획은 가려진 곳에서 잘라서, 도형은 알파 그림으로 옮긴다. 폴더가 기준이면 안의 레이어를 모두 합친 모양을 기준으로 쓴다. 기준이 비어 있으면 레이어를 숨긴다. 폴더의 마스크는 합성 폴더로 옮길 때도 요소마다 건다. 합성 폴더를 통째로 기준에 이으면 폴더의 클리핑은 합친 그림에 한 번만 건다.

**합성 폴더.** CSP는 통과가 아닌 폴더의 내용을 투명한 버퍼에 먼저 합친 다음 폴더의 불투명도와 합성 모드로 한 번에 얹는다(3.15절). Studio의 그룹은 요소를 묶기만 했으므로, 31차 개정에서 그룹에 합성 폴더를 적게 했다(`compositePath`). 바깥 폴더부터 ID·합성 모드·불투명도·클리핑을 8겹까지 적고, 같은 폴더에 든 그룹은 같은 ID를 적는다. 그룹은 서로 품지 않지만 이 목록이 겹친 폴더를 나타낸다.

- 캔버스는 폴더의 내용을 투명한 판에 합친 뒤 폴더의 합성 모드·불투명도·클리핑을 한 번만 건다(`canvas/studio-document-tree.tsx`, `canvas/StudioCompositeFolderGroup.tsx`). 레이어 패널에서 보고 바꿀 수 있다.
- GPU로 그리는 화면과 GPU로 뜨는 내보내기도 폴더의 내용을 빈 장에 합친 뒤 한 장으로 얹는다(`packages/studio-engine-skia/src/document-folder.ts`, `render/studio-skia-document-plan.ts`). 폴더를 아래에 클리핑했거나 캔버스에 없는 혼합 모드를 건 쪽은 맡지 않고 캔버스에 넘긴다.
- 레이어를 처음 지울 때 그 레이어에 합성 폴더를 적는다(`layer/studio-layer-erase-scope.ts`). 그래야 지우개가 아래 레이어까지 지우지 않는다. 합치면 모습이 달라지는 레이어는 그대로 두고 화면에서 알린다.
- 합성 폴더를 모르는 판의 편집기에는 실시간 문서를 열어 주지 않는다(`layer-composite-folder.v1`).
- PSD에는 폴더의 합성 모드·불투명도·클리핑으로, SVG에는 묶음의 합성 모드와 불투명도로 내보낸다. SVG는 폴더의 클리핑을 나타내지 못해 알린다.

따로 얹어도 같은 그림이 나오는 폴더는 보통 그룹으로 두고, 보이는 폴더가 다음 가운데 하나에 들 때만 합성 폴더로 옮긴다(`clip-composed-folders.ts`).

1. 클리핑의 기준이고, 안에서 요소가 둘 이상 나온다.
2. 그릴 것이 있는 기준에 클리핑돼 있다.
3. 옅거나 합성 모드가 있고, 보이는 요소가 둘 이상 나온다.
4. 안에 클리핑하지 않은 레이어가 합성 모드를 지니고 있고, 그 아래에 그린 것이 있다. 그 모드는 폴더 밖의 그림에 닿지 않아야 한다.
5. 안의 보정이 걸려야 할 레이어가 다른 그룹에 놓이거나, 클리핑하지 않은 보정이 있으면서 폴더에 합성 모드가 있다.

통과 폴더는 바탕을 베낀 버퍼에 그린다. 그래서 안에 합성 모드가 걸린 레이어나 클리핑하지 않은 보정이 있으면 옮기지 않고, 없으면 2·3번과 5번의 앞쪽만 본다.

획·글자·말풍선처럼 요소가 여럿 나오는 레이어가 옅거나, 합성 모드가 있거나, 클리핑의 기준이면 그 레이어만 담은 그룹("폴더 / 레이어")을 만들어 같은 방법으로 합친다.

8겹보다 깊은 폴더는 합성 폴더로 옮기지 못한다. 이때 불투명도는 안의 레이어에 곱하고, 합성 모드는 보통 합성인 안의 레이어에 나눠 주고, 기준이면 그 모양으로 레이어를 잘라 얹는다. 따로 합치는 폴더의 맨 아래 레이어는 섞일 바탕이 없으므로 어느 쪽이든 보통으로 본다.

**용지.** CSP의 용지는 맨 아래에 놓인 레이어라 위에서 섞는 합성 모드와 보정이 용지에도 걸린다. Studio의 페이지 배경은 요소와 다른 층에 그려져 아무것도 걸리지 않는다. 그래서 용지의 색을 페이지의 배경으로 옮기고, 다음 가운데 하나가 있을 때만 같은 색의 사각형을 잠가 맨 아래에 함께 놓는다(`clip-paper-convert.ts`).

1. 용지 위에 바로 얹히는 레이어나 폴더에 합성 모드가 있다. 흰 용지에서는 곱하기·어둡게·선형 번·어두운 색을 뺀다. 이 넷은 흰 바탕에 얹어도 바탕이 없을 때와 색이 같다.
2. 용지에 걸리는 보정이 용지의 색을 1단계보다 많이 바꾼다. 용지의 색을 Studio의 조정에 넣어 본 결과로 정한다.

따로 합치는 폴더의 내용과 다른 레이어에 클리핑된 것은 용지를 보지 못하므로 세지 않는다. 사각형은 쪽을 모두 덮어, 빈 곳을 누르면 그것이 골라지고 레이어 목록에도 하나가 더 보인다. 그래서 놓지 않아도 같은 그림이 나오면 놓지 않는다. 용지의 색을 그대로 두는 보정만 있을 때도 놓지 않는데, 이때 획의 반투명한 가장자리에서만 원본과 조금 다르다.

**클리핑 묶음.** 기준에서 요소나 합성 폴더가 하나만 나오면 그 위에 클리핑한 레이어를 Studio의 클리핑(`clipBelow`)으로 잇는다. 클리핑한 레이어의 요소 수는 상관없다. Studio의 캔버스는 이런 묶음을 3.15절의 순서로 합친다(`canvas/StudioClipRunGroup.tsx`): 기준을 그린 판 위에 기준의 색을 불투명하게 편 판을 놓고 클리핑한 요소를 차례로 섞은 뒤, 기준의 알파로 자르고 전체를 기준의 합성 모드로 얹는다. 묶음은 합성 폴더마다 따로 센다. 보이는 것이 하나도 없는 기준에는 잇지 않는다. Studio는 기준이 숨으면 클리핑한 요소를 자르지 않고 보여 주기 때문이다.

**합성 모드.** Studio에 같은 식의 모드가 있으면 이름만 옮긴다. 더하기는 `linear-dodge`, 더하기(발광)은 `lighter`다. 없는 것은 발광 닷지 하나이고 색상 닷지로 옮긴다. 클리핑의 기준이 아닌 이미지와 채움은 색에 알파를 곱하고 불투명하게 만들어 CSP와 같은 색을 낸다. 클리핑의 기준인 이미지와 획·도형·폴더는 모드만 바꾸고 알린다.

불투명하게 만든 색은 바탕이 차 있어야 맞는다. 합성 폴더 안과 용지가 없는 쪽에는 아직 아무것도 그리지 않은 자리가 있으므로 바탕이 찬 정도 g에 맞춰 화소마다 바꾼다(`clip-blend-mode.ts`의 `bakeClipAlpha`). 그림의 알파에 불투명도를 곱한 값이 d면, 놓을 알파 = d + g⁴·(1 − d), 색 = C·d / 놓을 알파. g가 0이나 1이면 CSP의 식과 같고 그 사이는 어림이다. 지수 1·4·8을 무작위 값으로 견주어 큰 오차가 가장 적은 4를 골랐다. 흰 바탕·검은 바탕·알파의 평균 오차는 6.8·4.4·4.3단계이고, 99% 지점은 31·28·21단계다.

**Canvas에 없는 모드를 섞는 법.** 더하기·선형 번·감산·나누기·비비드·선형·핀 라이트·하드 믹스·어두운 색·밝은 색은 Studio의 화면이 직접 섞는다(`canvas/studio-blend-planes.ts`).

1. 레이어를 투명한 판에 보통으로 그린다.
2. 바탕과 레이어의 색을 저마다 불투명한 판에 편다.
3. 바탕의 판을 Canvas의 연산 몇 번(뒤집기, 더하기, 색상 닷지 등)으로 3.17절의 값으로 바꾼다.
4. 그 판을 바탕이 있는 만큼만 남겨 레이어의 모양 안에 얹고, 완성한 한 장을 바탕에 보통으로 얹는다.

바탕이 반투명하거나 비어 있어도 W3C의 식과 같다. 화소를 되읽지 않고 그릴 때마다 새로 섞으므로 끌거나 고치는 동안에도 맞는다. 레이어를 병합할 때의 계산(`studio-extended-blend.ts`)과 견주면 불투명한 회색 65,536쌍과 무작위 색 65,536쌍에서 1단계 안에서 같다. 어두운 색과 밝은 색만 무작위 색의 세 화소와 두 화소에서 다른 색을 골랐다(반올림한 밝기가 1 다르게 나오는 화소다). 하드 믹스는 Photoshop의 문턱(B + C ≥ 1)을 쓰므로 어두운 바탕에서 CSP보다 1/255 일찍 1이 된다.

이 열 가지는 레이어·합성 폴더·보정의 혼합 모드 목록에서 고를 수 있다(목록은 27가지다). PSD로는 같은 모드로 내보내고 들인다. 더하기(발광)은 PSD에 없어 선형 닷지로 나가고, 다시 들이면 `linear-dodge`가 된다. SVG에는 없으므로 가까운 CSS 모드로 내보내고 알린다. 나누기는 가까운 모드가 없어 보통으로 둔다. GPU로 그리는 화면은 이 모드가 있는 쪽을 맡지 않고 캔버스에 넘긴다.

**색조 보정.** Studio의 조정이 3.10절의 식과 같은 색을 내도록 값을 바꾼다.

- 밝기·대비와 컬러 밸런스는 레벨 보정으로, 레벨 보정의 감마점은 감마 값으로, 그레이스케일은 채널 혼합으로 옮긴다. CSP의 표와 1단계 안에서 같다.
- 톤 커브는 CSP의 표를 점 16개까지의 꺾은선으로 옮긴다. 1단계 안에 맞는 가장 적은 점을 고르고, 16개로 모자라면 허용 차를 0.25단계씩 늘린다.
- 색상·채도·명도는 색조/채도 조정으로 옮긴다. Studio의 식은 밝기(HSL) 기준이라 같은 값이 다른 색이 된다(R0의 설정 하나에서 최대 62단계). 그래서 조정에 명도(HSV) 기준을 더했고(`colorModel: "hsv"`, `filter/studio-hsv-adjustment.ts`) 속성 창에서 고를 수 있다. CSP의 정수 계산과는 3단계 안에서 같다. Photoshop에는 HSV 기준이 없어 PSD로 내보낼 때 색이 조금 다를 수 있다고 알린다.
- 그라데이션 맵은 256색 표를 1단계 안에 맞는 가장 적은 색 지점으로 옮긴다.

Studio에서 그룹 안의 조정은 같은 그룹에서 자기보다 앞에 놓인 요소에만 걸린다. 그래서 보정이 걸려야 할 레이어가 모두 같은 그룹의 이어진 구간에 있으면 그룹 안에 둔다. 합성 폴더 안의 조정은 그룹과 상관없이 그 폴더에서 자기보다 아래에 있는 것 모두에 걸리므로, 보정할 것이 다른 그룹에 놓이는 폴더는 합성 폴더로 옮긴다. 합성 폴더로 옮기지 못하거나 쪽에 바로 놓인 보정은 그룹 밖에 둔다. 그룹 밖에 둘 때는 바깥 폴더의 마스크와 클리핑, 따로 합치는 폴더의 내용 모양, 컷의 모양, 보정의 마스크를 곱해 마스크로 주고, 폴더의 불투명도를 곱한다. 폴더를 숨기거나 옮겨도 이 보정은 따라가지 않으므로 알린다.

Studio 화면에서 클리핑된 조정은 기준 레이어와 함께 한 그림으로 그려진다. 앞선 판은 이 그림을 보통 합성으로 얹어 기준의 합성 모드가 사라졌고, 31차 개정에서 고쳤다.

**테두리 효과.** 3.11절의 식으로 두른다(`clip-edge-convert.ts`). Studio에도 이미지의 경계 효과가 있지만 굵기가 32px까지이고 옅은 화소 위에 얹혀 CSP와 달라서 쓰지 않는다.

- 이미지로 옮기는 레이어는 요소 하나로 남아 함께 움직이고 클리핑의 기준도 될 수 있다. CSP가 테두리와 그림을 하나씩 얹는 레이어가 옅으면 불투명도를 그림에 미리 걸어 그림 아래의 테두리가 비치게 하고, 요소의 불투명도는 100%로 둔다. 마스크를 먼저 거는 레이어는 마스크도 그림에 건다.
- 획·말풍선·채움·폴더의 테두리는 위의 성긴 칸에 그린 모양에 두른다. 레이어와 같은 불투명도·합성 모드·클리핑으로 얹고, CSP에서 그림과 한 번에 얹는 때(불투명도를 따르는 법, 다른 레이어를 자르는 기준)에는 레이어의 그룹이나 합성 폴더 안에 함께 넣어 한 장으로 합친다. 합칠 수 없을 때만 그림에 가리는 만큼 테두리를 옅게 해 비치지 않게 한다.
- 폴더 안의 보정이 폴더의 그룹이나 합성 폴더에 있으면 테두리를 그 밖에 둔다. 폴더의 테두리에는 안의 보정이 걸리지 않기 때문이다.
- 글자의 선은 절반이 글자에 가리므로 거리의 두 배로 긋는다. 글자에 이미 테두리가 있으면 레이어의 테두리는 걸지 않고 알린다.
- 합성 모드가 걸린 레이어를 CSP와 다르게(합쳐서 얹을 것을 따로, 따로 얹을 것을 합쳐서) 얹으면 겹친 곳의 색이 달라지므로 알린다.

**톤 효과(32차 개정).** 3.21절의 식으로 찍는다(`clip-tone-convert.ts`). Studio의 무늬 채우기는 무늬가 정해져 있고 선 수·각도·농도를 고를 수 없어 쓰지 않는다.

- 망점은 화소 하나하나로 정해지므로 원본 해상도로 찍고, 쪽에 맞춰 줄이는 일은 요소에 맡긴다. 600dpi A4 한 쪽(4,961 × 7,016px)에 톤을 거는 데 0.4~0.6초, 노이즈는 1.5~1.9초가 걸렸다(Node 24, 이 작업의 컨테이너). 압축한 화소는 망점이 0.6MiB, 노이즈가 크기에 따라 3.7~6.3MiB다.
- 채움은 마스크와 클리핑이 남긴 곳을 감싸는 칸만, 벡터는 획과 도형이 닿는 칸만 칠한다. 캔버스가 2²⁶화소를 넘으면 이 둘은 톤 없이 옮기고 알린다.
- 이미지 소재는 놓은 크기로 그린 뒤에 건다.
- 톤을 건 레이어가 다른 레이어를 자르는 기준일 때, Studio의 클리핑으로 이은 레이어는 망점에만 얹힌다. 위의 성긴 칸으로 자를 때는 칸이 점보다 커서 점 하나하나를 가릴 수 없으므로, 점이 차지하는 비율만큼 옅게 덮는 것으로 본다. 그림에서 농도를 가져오는 톤은 자리마다 비율이 달라 모두 덮는 것으로 본다.
- 실제 편집기(Chromium 개발 빌드)에 합성 시험 파일(350dpi, 1,200 × 1,600px)을 가져와 화면을 보았다: 색·밝기·정해 둔 농도, 불투명도를 넣은 톤, 마스크로 자른 채움 둘, 노이즈다. 720px 너비로 줄여 그린 화면과 같은 그림을 넓이 평균으로 줄인 것은 8px 칸의 밝기가 평균 1.7단계 달랐다. 60선처럼 촘촘한 망점은 줄이면 옅은 얼룩이 보인다. 넓이 평균으로 줄여도 생기는 것이고(8px 칸의 밝기가 흩어진 정도는 편집기 5.3, 넓이 평균 7.2), CSP는 줄여 볼 때 회색으로 바꿔 이것을 피한다.

**수채 경계 효과(33차 개정).** 3.22절의 식으로 그림에 합친다(`clip-water-edge-convert.ts`). Studio에는 같은 효과가 없다.

- 레이어 컬러와 표현색 미리보기보다 먼저 건다. 톤과 같이 채움과 벡터 레이어는 원본 해상도로 새로 칠한 그림(`clip-painted-layer.ts`)에 건다.
- 투명한 곳이 없는 채움에는 물감이 고일 둘레가 없다. 마스크로 먼저 자르는 설정이거나 색에 투명한 곳이 있을 때만 이미지로 바꾸고, 아니면 도형으로 남긴다.
- 흐린 경계가 번진 만큼 이미지의 칸이 넓어진다. 캔버스 밖으로는 넓히지 않는다.
- 600dpi A4 한 쪽(4,960 × 7,016px, 넓이의 80%를 칠한 그림)에 거는 데 표준은 0.9~1.6초, 흐림 폭이 있으면 2.1~5.9초, 비비드는 2.7~3.5초가 걸렸다(Node 24, 이 작업의 컨테이너).

**오버레이 텍스처 효과(34차 개정).** 3.23절의 값을 이미지 둘로 나눠 얹는다(`clip-overlay-texture-convert.ts`). 34차 개정 전에는 결로만 쓰는 그림을 불투명한 이미지로 가져와 아래 그림을 덮었다.

- 둘을 합친 것은 리니어 라이트와 같다. 하나로 얹지 않는 것은, 용지 없이 지금 페이지에 얹었을 때 바탕이 빈 곳에 회색이 남기 때문이다.
- 밝은 결은 불투명한 바탕에서만 원본과 같다. 그래서 용지가 흰색이어도 같은 색의 사각형을 맨 아래에 놓는다. 지금 페이지에 얹으면 용지를 가져오지 않으므로, 반투명하게 칠한 곳에서 밝은 결이 비치지 않는다.
- 결은 아무것도 덮지 않는다. 폴더 안이나 용지가 없는 페이지에서는 아래에 그려진 것이 있는 곳만 남기는 마스크를 적는다. 결을 기준으로 클리핑한 레이어는 보이지 않는다.
- 수채 경계 셋과 결 하나가 든 합성 시험 파일(900 × 1,200px)을 실제 편집기(Chromium 개발 빌드)에 새 페이지로 가져와, 식으로 바로 계산해 넓이 평균으로 줄인 그림과 견주었다. 720px 너비에서 화소마다 평균 0.52단계, 8px 칸마다 0.18단계 달랐다.

**선 추출 효과(35차 개정).** 3.24절의 식으로 그림을 바꿔 옮긴다(`clip-line-convert.ts`).

- 톤 위의 선은 CSP가 곱하기로 얹는다. 이 변환기는 흰 바탕 없이 검은 선만 그려 망점과 한 장으로 합친다. 불투명한 바탕에서는 결과가 같다.
- 톤이나 수채 경계와 합친 그림은 불투명도를 한 번만 건다. CSP는 하나씩 얹으므로, 옅은 레이어에서는 둘이 겹친 곳이 조금 더 진하다.
- 이미지 소재는 놓은 크기로 그린 다음 선을 찾고, 네 변을 따라 지운다. 원본이 너무 커서 그리지 못한 소재에는 지울 자리를 모르므로 사진의 테두리가 선으로 남는다.
- 선 추출만 켠 그림, 톤과 함께 켠 그림, 수채 경계와 함께 켠 그림이 든 합성 시험 파일을 실제 편집기(Chromium 개발 빌드)에 가져와, 흰 바탕과 선과 망점이 위의 규칙대로 보이는 것을 확인했다.

**참조 레이어**(39차 개정)의 그림에는 Studio의 '채우기 참조'를 켠다. 참조로 둔 폴더 안의 그림도 켠다. 획·글자·도형에는 이 칸이 없다.

**레이어 컬러와 표현색**은 3.16절의 식으로 화소와 도형의 색에 미리 건다. **타임라인**이 숨긴 레이어는 숨긴 요소로 남긴다.

**획 칠하기(36차 개정).** 선으로 나타낼 수 없는 획은 3.25절의 식으로 칠한 이미지로 옮긴다(`clip-stroke-paint.ts`). 속이 찬 굳은 펜으로 그린 획은 고칠 수 있게 선으로 남긴다.

- 칠하는 획: 종이 질감을 찾은 획, 굳기가 0.99보다 작은 획, 거친 끝 모양 그림을 찾은 획, 고정 간격이 지름의 0.3배보다 넓은 획, 흐름이나 불투명도가 입력에 따라 달라지는 획, 점마다 둔 불투명도 배율이 0.01 넘게 다른 획이다. 찍을 수 없거나 그림을 찾지 못한 획은 칠해도 나아지지 않으므로 선으로 남기고 알린다.
- 끝 모양 그림이 모두 검고 속이 차 있으면 선으로 남긴다. 칠한 화소의 80%가 꽉 찼고, 칠한 곳을 감싼 타원의 70%를 채웠고, 짧은 변이 긴 변의 60%보다 길 때다. R0의 만화 펜 26,474획이 모두 이런 끝이다. 이런 획까지 칠해 보았더니 쪽 크기에서 나아지지 않았다: 15번 쪽의 평균 차가 3.68에서 3.90이 되었다. 줄인 이미지가 선보다 흐려서다(이웃한 화소와의 차이가 CSP 50.0, 선 48.8, 이미지 39.0). 이미지의 화소도 1억 개가 늘어, 소프트웨어로 그리는 편집기에서 한 번 다시 그리는 데 1.8초에서 2.4초로 늘었다.
- 지우개가 연하거나, 채움을 지우거나, 칠한 획을 지우면 처음부터 그 지우개까지를 채움과 함께 한 장으로 칠한다. 앞선 판은 진하기가 절반이 안 되는 지우개와 채움을 지우는 지우개를 옮기지 못했다. R0에서 그렇게 알리던 레이어 36장이 모두 없어졌다.
- 칠하는 획 사이에 낀 선이 칠하는 획보다 적으면 그 선까지 한 장으로 칠한다. 선이 더 많으면 차례대로 나누되, 묶음이 열둘을 넘으면 역시 한 장으로 칠한다. 앞뒤의 선은 선으로 남는다.
- 이미지는 칠한 곳만 감싼 네모로 자른다. 색은 다 칠한 다음에 한 번 바꾼다(3.16절). 화소마다 거는 레이어 효과가 있으면 모든 획을 칠한다.
- 이미지 한 장은 2²⁶화소, 문서 하나는 2²⁹화소와 찍는 화소 60억까지다. 넘으면 앞선 판처럼 선으로 옮긴다. R0에서는 넘은 파일이 없다.

**획 묶기.** Studio는 쪽 하나에 요소를 10,000개까지 저장하고, 요소가 많으면 되돌리기 하나에 몇 초씩 걸린다. 쪽의 획이 1,000개를 넘으면 색과 굵기 부류가 같은 획을 요소 하나에 300점까지 묶는다. 반지름이 0인 점으로 이으면 떨어진 선들이 요소 하나가 된다. 반투명한 획은 서로 닿지 않는 것끼리만 묶는다. 반투명하거나 합성 모드가 있는 레이어는 레이어의 그룹으로 합치므로 묶지 않아도 겹친 곳이 진해지지 않는다. 8겹을 넘어 합칠 수 없을 때만 1,000점까지 묶는다. 획이 가장 많은 R0 파일은 요소 13,821개가 1,275개로, 다른 파일은 8,608개가 412개로 줄었고 쪽 그림의 평균 차는 0.03과 0.14다. 36차 개정부터는 연필처럼 칠하는 획이 이미지가 되어, 획이 가장 많은 파일의 요소가 90개다.

**자(38·39차 개정).** 새 페이지로 가져올 때 CSP의 자를 그 페이지의 자로 옮긴다(`clip-ruler-convert.ts`). Studio의 페이지는 원근자 하나(소실점 셋까지)와 고급 자 열둘까지를 지닌다.

| CSP | Studio |
| --- | --- |
| 원근 자 하나. 보이는 자, 획이 붙는 자, 위에 있는 자의 차례로 고른다 | 원근자 |
| 눈높이와 나란하거나 수직인 방향 | 그쪽으로 900만 px 떨어진 소실점. 길이 3만 px인 페이지의 끝에서도 0.1도 안에서 맞는다. 원근자에 놓을 자리가 없거나 다른 원근 자의 방향이면 평행선자 |
| 원근자에 들지 못한 소실점: 넷째부터, 다른 원근 자의 것, 획이 붙지 않는 것 | 방사선자. 무한히 먼 소실점은 평행선자 |
| 평행선, 방사선, 동심원 | 같은 이름의 고급 자. 타원인 동심원은 비율과 각도도 옮긴다 |
| 대칭, 가이드, 곡선을 따르는 자, 어안 왜곡 | 옮기지 않고 알린다 |

- 가져온 자는 모두 꺼 둔다. 켜진 채로 가져오면 처음 긋는 선이 까닭 없이 한쪽으로만 그어진다. 어디서 켜는지는 손실 창에서 알린다.
- CSP의 범위(폴더, 레이어, 컷)는 옮기지 않는다. Studio에서 켠 자는 페이지 전체에 듣는다.
- 원근자의 눈높이는 수평선뿐이라, 눈높이가 0.05도 넘게 기울었으면 옮기지 않는다. 기운 방향의 소실점은 옮긴다. 그보다 덜 기울었으면 눈높이 위의 소실점을 모두 같은 높이로 적는다. 높이가 0.5px 넘게 다르면 눈높이를 옮길 때 따로 남는다.
- 눈높이의 고정은 원근자에 놓은 소실점이 모두 눈높이 위에 있을 때만 옮긴다. 고정하면 어느 소실점을 옮겨도 눈높이로 끌려가기 때문이다. 방향을 뜻하는 먼 소실점은 따지지 않는다.
- 소실점과 눈높이에서 나온 같은 방향은 한 번만 옮긴다. 각도를 0.01도로 반올림하고 반 바퀴로 접어 견준다. 고급 자의 한도를 넘으면 눈높이에서 나온 방향부터 빠지고, 빠진 것은 알린다.
- 지금 페이지에 얹을 때는 그 페이지의 자를 그대로 둔다.

**타원인 동심원자.** 동심원자에 `ellipse`를 둔다. `ratio`는 긴 반지름에 대한 짧은 반지름의 비율(0.01 이상 1 미만)이고 `angleDeg`는 긴 축의 각도(0도 이상 180도 미만)다. 원에는 이 칸을 적지 않으므로 이미 저장한 원고는 그대로다. 두 반지름의 차이가 1,000분의 1 안이면 원으로 본다. 획은 시작한 자리를 지나고 중심과 모양이 같은 타원에 붙으므로 크기는 옮기지 않는다. 붙는 자리는 중심에서 펜 쪽으로 뻗은 선이 타원과 만나는 점이다. 가장 가까운 점에 붙이면 펜이 긴 축을 건널 때 반대편으로 건너뛴다(긴 반지름 484px, 비율 0.4에서 펜이 1px 움직일 때 310px. 지금 방식은 2px). 비율과 각도는 패널이나 캔버스의 손잡이로 고친다.

Studio의 안내선도 고쳤다. 앞선 판은 소실점마다 반 바퀴를 고르게 나눠 그어서, 멀리 있는 소실점의 선은 페이지에 하나도 보이지 않았다. 이제 소실점이나 방사선의 중심이 페이지 밖에 있으면 페이지를 지나는 선만 아홉 개 넘게 긋고, 이웃한 선이 200px 넘게 벌어지지 않게 수를 늘린다(`studio-guide-rays.ts`. 가장 넓은 페이지에서는 400px까지). 평행선과 동심원의 안내선도 페이지 전체를 덮는다(`studio-guide-canvas.ts`, `studio-guide-arcs.ts`). 38차 개정까지는 높이가 3만 px인 페이지에서 가로 방향의 선이 3,333px마다 하나였고, 평행선은 가운데 3천 px에만 있었다. 선은 모두 페이지의 끝에서 끊는다. 100만 px짜리 점선 열여섯 개를 한 번 그리는 데 0.3초, 300만 px이면 1.2초가 들었다(Chromium, 소프트웨어 렌더러). 그런 페이지를 덮는 동심원을 통째로 그으면 한 번에 17~85ms, 페이지 안만 그으면 7~19ms가 든다(Skia). 자의 스냅을 켜면 숨은 자도 보이게 했다.

자 여섯이 든 합성 시험 파일을 실제 편집기(Chromium 개발 빌드)에 가져와, 원근자를 켜고 비스듬히 그은 획 셋이 가로, 세로, 소실점 방향에 붙는 것을 확인했다. R0에서는 셋을 가져와 원근자를 켰다. 1점 투시는 컷 하나의 기운 투시와, 2점 투시는 책장과 바닥이 모이는 곳과 맞았다. 3점 투시의 소실점 하나는 페이지보다 5만 px 위에 있는데, 고친 안내선은 페이지를 세로로 지난다. 패널에서는 아주 먼 소실점(100만 px 이상)을 자리 대신 선의 각도로 보이고 고치게 했다.

R0의 자 32개를 옮기면 원근자 7개(점 21개, 방향을 뜻하는 먼 점 포함)와 고급 자 33개(방사선 14, 평행선 13, 동심원 6)가 되고, 대칭 4개는 옮기지 않고 알린다. 33개에는 38차 개정이 옮기지 않던 타원 2개와 알리지 않고 빠뜨리던 눈높이 방향 6개가 들어 있고, 나머지 25개는 38차 개정과 같다. 타원 2개에 붙은 획은 CSP의 타원에서 긴 반지름의 1만분의 1 안에 있다.

**재단 안내선(39차 개정).** 새 페이지로 가져올 때 3.28절의 상자를 자와 같은 비율로 줄여 페이지에 적는다(`clip-print-frame-convert.ts`). 화면에만 그리고, 내보내는 그림과 쪽 썸네일에는 나오지 않는다. 설정의 페이지 탭에서 숨길 수 있다. 페이지를 복제하거나 뒤집으면 따라간다. 크기를 바꾸며 내용을 다시 배치하면 자리가 맞지 않으므로 지운다. 지금 페이지에 얹을 때는 가져오지 않는다. 맞붙인 펼침면에서는 쪽마다의 재단선을 긋는다. 맞붙인 펼침면과 30도 기운 타원 자가 든 합성 시험 파일을 실제 편집기(Chromium 개발 빌드)에 가져와, 재단선·도련선·기본 틀의 자리와, 타원을 따라 붙는 획 둘과, 손잡이로 돌린 축을 확인했다.

**큰 그림(39차 개정).** 가져온 그림은 원본 화소를 그대로 담는다. 그런데 브라우저는 그릴 때마다 큰 PNG를 본 스레드에서 다시 풀고는 했다. 한 페이지에 놓인 PNG의 화소가 모두 3,300만을 넘으면, 화면에는 놓인 크기에 맞춰 줄인 그림을 쓰고, 확대하면 보이는 곳만 한 장 더 푼다(`render/studio-screen-picture-pool.ts`). 줄인 그림은 본 스레드 밖에서 푼다. 내보내기, 썸네일, 색 고르기, 채우기는 원본을 쓴다. 합성 모드와 마스크도 줄인 그림에 바로 건다. 그 전에는 100% 크기로 한 번 그려 둔 것을 늘려 써서, 확대하면 흐렸다.

R0의 14번 파일(그림 43장, 10억 화소)을 가져와 246%까지 확대하고, 옮기고, 획을 하나 긋고, 도로 줄이는 동안 화면이 멈춘 시간의 합은 338초에서 41초로 줄었다: 가져오기 53.5 → 16.9초, 확대 71.6 → 13.2초, 옮기기 58.3 → 2.0초, 획 90.7 → 6.3초, 줄이기 63.7 → 2.8초(Chromium 개발 빌드, 소프트웨어 렌더러, 다른 일이 함께 도는 기계). 페이지 전체를 볼 때 원본으로 그린 화면과의 차이는 평균 1.4단계이고, 16단계를 넘는 화소는 2%다.

### 5.6 여러 쪽 가져오기 (37차 개정)

앞선 판은 `.clip`을 한 번에 하나만 받았다. 37차 개정부터 작품 파일(`.cmc`)과 쪽 파일을 함께 고르거나 `.clip`을 여럿 고르면, 쪽마다 Studio 페이지를 하나씩 만들어 차례대로 넣는다(`clip-work-import.ts`). 파일 메뉴의 가져오기, 캔버스에 놓기, 폴더째 놓기, "파일 가져오기" 화면에서 모두 된다. 쪽 하나를 바꾸는 법은 5.5절과 같다.

**파일의 짝.** 브라우저는 고른 파일만 읽을 수 있고 `.cmc`가 가리키는 폴더를 열지 못한다. 그래서 `LinkPath`의 마지막 이름과 고른 파일의 이름을 견준다. 유니코드 정규화와 대소문자가 달라도 같은 이름으로 본다. 같은 이름의 쪽 파일이 둘이거나 `.cmc`가 같은 이름을 두 번 가리키면 어느 쪽인지 가릴 수 없어 멈추고 알린다.

- `.cmc`만 고르면 함께 고를 파일의 이름과 수를 알리고 멈춘다.
- 고르지 않은 쪽은 빼고 가져오며, 어느 쪽이 빠졌는지 알린다. 작품에 들어 있지 않은 `.clip`은 가져오지 않는다.
- `.cmc` 없이 `.clip`만 여럿이면 파일 이름의 차례로 늘어놓는다. 숫자는 크기로 견준다(`2`가 `10`보다 앞).

**페이지.** 이름은 3.26절의 쪽 번호로 붙인다("앞표지", "1쪽", "2–3쪽"). 펼침면은 폭이 두 배인 페이지로 만든다(4,000px까지). 읽지 못하는 쪽은 까닭을 알리고 나머지를 계속 바꾼다. 손실은 까닭별로 묶어 몇 페이지에서 나왔는지 보여 준다. 넣고 나면 처음 들어온 페이지를 연다.

**한도.** 쪽은 하나씩 풀어 바꾼다. 한 번에 넣을 수 있는 그림은 이 기기의 포함 한도(128MB, 폭이 좁은 화면에서는 64MB)까지이고, 넘치면 그 앞에서 멈추고 어느 파일부터 다시 고르면 되는지 알린다. 프로젝트의 남은 페이지 수도 같은 방법으로 지킨다.

**그림의 크기.** 600dpi 한 쪽의 그림은 원본 크기로 담으면 58MB라 두 쪽이면 한도가 찬다. 화면의 페이지는 폭이 720px이므로 그 화소는 대부분 보이지 않는다. 그래서 원본으로 넘치는 작품은 들어갈 만큼만 그림을 줄인다. 아래는 R0 쪽 넷의 그림을 페이지 1px에 화소 몇 개로 담을 때의 크기다(PNG를 base64로 적은 MB. 브라우저가 만드는 PNG는 이보다 크다).

| 쪽 | 1개 | 1.5개 | 2개 | 3개 | 4개 | 원본 |
| --- | --- | --- | --- | --- | --- | --- |
| 600dpi | 5.7 | 10.3 | 15.6 | 28.5 | 43.8 | 58.0 |
| 350dpi (가) | 2.1 | 4.0 | 6.1 | 11.3 | 16.8 | 11.0 |
| 350dpi (나) | 2.7 | 5.0 | 7.5 | 13.2 | 19.5 | 8.7 |
| 350dpi (다) | 1.4 | 2.6 | 4.0 | 7.2 | 10.8 | 7.8 |

3개부터는 원본보다 커지기도 한다. 줄이면서 평평하던 색에 중간색이 생겨 덜 압축되기 때문이다. 그래서 원본, 2개, 1.5개, 1개 가운데서 고른다.

1. 파일 크기의 합이 한도의 절반을 넘지 않으면 가장 큰 파일을 원본으로 바꿔 본다. 파일 크기에 견주어 어림한 전체가 들어가면 모두 원본으로 둔다. R0 쪽 여섯에서 담은 그림은 원본 크기로도 파일보다 작았다.
2. 파일이 더 크거나 원본으로 넘치면 2개로 바꿔 본다. 원본은 그 네 배, 1.5개는 0.67배로 보고, 들어가는 것 가운데 가장 큰 것으로 정한다. 재지 않은 쪽에는 1할의 여유를 둔다.
3. 1개로도 넘치면 1개로 바꾸면서 들어가는 데까지만 가져온다.

재느라 바꾼 쪽은 정한 크기와 같으면 다시 쓴다. 읽지 못하는 쪽은 빼고 그다음으로 큰 쪽으로 잰다. 줄인 뒤의 폭이 원본의 70%를 넘을 그림은 줄이지 않는다. 웹툰처럼 원본이 화면보다 조금 큰 쪽은 그래서 그대로다. 그림을 줄였으면 손실 창에서 알린다.

`.clip` 하나만 가져올 때도 그림이 한도를 넘으면 2개, 1.5개, 1개로 들어갈 때까지 줄인다. 앞선 판은 이런 파일을 가져오지 못했다.

**R0로 본 결과.** 실제 편집기(Chromium 개발 빌드, 소프트웨어 렌더러)에 작품 셋을 넣었다. 350dpi 두 쪽은 원본 크기로 18초, 세로로 이어 읽는 작품 두 쪽은 원본 크기로 24초, 600dpi 두 쪽은 2개로 줄여 59초가 걸렸고 모두 들어왔다. 그림을 줄이기 전의 구현은 600dpi 작품에서 한 쪽만 넣고 멈췄다. 폭 412px 화면에서 600dpi 한 쪽만 가져오면 한도(64MB)를 넘어 2개로 줄여 들어왔다. 바꾸는 동안에는 몇 번째 페이지인지와 취소 단추를 편집기 위에 보여 준다.

---

## 6. 검증

- 합성 문서 단위 테스트(7절의 표본이 없을 때 가능한 전부): 트리 평탄화(순환·끊긴 연결·깊이·형제), 속성 환산, 위치 합산(경계 ±(2^31−1) 포함, 마스크는 x만·y만·합), 색 형식·초기 색, 마스크(초기 값 0·1·128·255), 종류 판정(우선순위 조합과 표지 열의 값 형식), 컷 틀 폴더, 캔버스 단위 환산(필드별 오류 문구 포함), 미리보기(길이 물음 `limit` 1, 서명 8바이트 각각, 한도 경계, 읽기 실패 시 경고), 컨테이너·DB 오류, 판독기 약속 위반과 실패(오류 문구와 200자 자름), 열기·조회·열기 직후·해독 도중의 중단, 레이어 하나의 픽셀 실패, 같은 오프스크린을 가리키는 레이어의 한 번 풀기와 복사본 예산, 실패한 해독의 출력 예산 되돌리기, 디코드 작업량 예산(레코드·출력·풀기·복사본 각 항의 경계, 얇은 띠 사례, **버퍼를 잡았다 버리기를 되풀이하는 입력과 복사본을 만들었다 버리기를 되풀이하는 입력이 작업량 누계에서 멈춤**), 외부 ID 대소문자(DB는 소문자·청크는 대문자, 그 반대, 대소문자만 다른 청크 둘), 레이어·마스크의 `storedBlocks`, 진단 코드별 총계(`diagnosticCounts`)가 목록의 접힘과 무관함, 실패하는 오프스크린이 이어질 때 중단 신호를 하나마다 확인함, 블록 130개짜리 레이어와 16,384개 빈 블록, 40개 레이어의 조회 묶음(16·16·8), 자원 한도의 경계(같은 값은 통과, 하나 모자라면 실패), 한도 옵션 검증, 입력 읽기 실패·SHA-256 대체 구현·DB 구간 보기, 진단 목록의 코드별 한도, 컨테이너의 외부 블록 순서(해석하지 못한 블록이나 중복 ID가 앞에 있어도 뒤의 유효한 블록이 연결됨), 마스크 복사본의 예산 경계, 출력 버퍼를 잡기 전에 실패한 해독이 예산을 되돌려 주지 않는 것, 복사본을 만들 메모리가 없을 때의 변환(`slice`를 대체해 `RangeError`는 레이어 실패로, 다른 예외는 그대로 던짐), 블록 해독기가 프로그램 오류를 던질 때의 전파(모듈을 대체해 확인).
- 손으로 적은 바이트 벡터와 인코더 출력의 대조, 바이트 하나를 바꾼 3,000건(속성·레코드 각각)의 퍼징(정해진 오류 외의 예외가 없음), 무작위 크기·종류·빈 블록 60건과 입력 픽셀의 일치, 절단 퍼징(속성 BLOB은 모든 길이, 블록 스트림은 7바이트 간격의 길이로 자른 입력에서 정해진 오류 외의 예외가 없음. 올바른 zlib 스트림 7종은 길이 0부터 전체 길이 − 1까지 모든 접두가 `truncated`).
- 7차 개정에서 더한 시험: 글자 묶음 해석(본문 BLOB·TEXT, 뜻을 아는 레코드와 모르는 레코드, u32·i32의 부호, 되풀이된 ID, 배열 칸의 짝짓기와 수 불일치, 한쪽 배열만 있는 작품 정보, 묶음·레코드 길이가 남은 바이트를 넘는 경우, 머리뿐인 마지막 레코드, 길이가 다른 고정 길이 레코드, 글꼴 레코드의 길이 필드와 빈 PostScript 이름, 칸 형식, 글자 수·칸 바이트·묶음·레코드 한도의 경계, 서로게이트 쌍을 반으로 자르지 않음), 벡터 목록 해석(머리 88·96·92·76, 점 88·104·120, 길이 접두가 남은 입력과 그 판별 경계, 명세와 다른 머리, 바이트 부족, 객체·점 한도, 바이트 하나를 바꾸거나 자른 입력에서 정해진 진단 외의 예외가 없음), 가져오기 경로(텍스트 칸을 `칸 한도 + 1`로 16행씩 요청, 없는 텍스트 열, 진단의 `unsupported`/`warnings` 갈래, 판독기 실패는 경고로 남기고 중단은 삼키지 않음, 문서 한도, 같은 id의 대상·id 없는 행, 연결 열로 정하는 목록 역할과 길이 16 요청, 외부 블록의 `absent`/`missing`, 숫자 `VectorData`, 읽지 못한 목록 뒤의 목록), `LayerType` 마스크 비트를 뗀 판정(1586·802·4098 포함), 컨테이너 검사 도구의 메모리 열기(임시 폴더 없이 읽음, 메모리 경로와 임시 파일 경로의 요약이 같음, 빈 DB), `node:sqlite` 판독기의 메모리 열기(쓰기 거부·`trusted_schema` 끔·원본 바이트를 바꿔도 영향 없음·빈 바이트·손상 바이트는 첫 질의에서 실패), 사전 점검 변환기의 글꼴 이름 전달. 독립 검토 뒤에 더한 시험: 말풍선·꼬리·컷 틀의 닫힘(타원 말풍선 0x188, 머리 88의 +72가 말풍선 값과 같아도 도형이 아님), 점 없는 객체의 빈 점 묶음 공유, 손상된 점 수(0x01000001)를 잘린 데이터로 알림, 문서 객체 몫(점 없는 객체 포함), 같은 외부 블록을 가리키는 목록(대소문자만 다른 ID 포함)의 한 번 풀기·결과 공유·`pace` 한 번, 목록 수 한도 뒤 레이어의 `listsTruncated`, id 없는 목록 행이 요청 한도를 채운 경우와 둘째 묶음(레이어 id 500개 뒤)에서 한도에 닿은 경우, 같은 `MainId` 행이 텍스트 칸·연결 열 조회의 한도를 채운 경우(텍스트 칸은 행 ID로 읽게 바꾸며 지금은 행 ID가 되풀이된 표의 다시 묻기 시험이 맡는다. 연결 열은 레이어 행과 함께 읽어 따로 묻지 않는다), 첫 칸이 NULL인 첫 묶음 자리, 문서의 묶음 수 한도, 레코드 한도 전용 코드, WAL 머리 DB의 메모리 열기(바이트 19만 2인 경우 포함, 원본 바이트 불변). 병합 뒤 검토로 더한 시험: 되풀이된 `MainId` 행이 두 번 물어도 한도를 채우는 경우(조회 2번, `clip-layer-rows-crowded`. 행 ID로 읽게 바꾸며 지금은 다른 캔버스 행이 아무리 많이 붙어도 한 번에 읽는 시험과 행 ID가 되풀이된 표의 시험이 맡는다), 다른 캔버스의 같은 `MainId` 행(텍스트 칸·연결 열), 배열 순서와 `MainId` 순서가 다른 대상에서 문서 한도에 닿는 경우, 객체 수 한도·몫과 레코드·묶음 한도 뒤의 망가진 꼬리, 호출마다 따로 만드는 빈 점 묶음, `VectorObjectList`의 모자란 열, `Buffer` 입력과 읽기 판 3인 머리의 WAL 우회. 수정분 재검토와 행 ID 판 검토로 더하거나 고친 시험: 레이어 행을 읽을 때 행 ID(16)를 함께 요청, 텍스트 칸 조회의 모양(조건 열·값 수·한도, 행 ID 16, 서식·배열 칸의 `textLimit` 0. 연결 열 조회는 레이어 행 판 검토 뒤 없어졌다), 행 ID 열이 없는 표(한 번만 묻기, `CanvasId` 16, 경계와 그 뒤 id 알리기), 다른 캔버스 행이 아무리 많이 붙어도 묶음마다 한 번에 읽기, 같은 `MainId` 행이 있을 때 레이어 속성과 칸·연결 열이 같은 행에서 오기(파일이 둔 색인이 순서를 바꾸는 경우 포함), 돌아온 행의 `MainId`·행 ID가 레이어 행과 다른 경우, 엉뚱한 행이 한도를 채운 경우의 다시 묻기, 같은 레이어의 행이 두 번 온 경우(처음 행), 행이 한도보다 적게 온 경우(다시 묻지 않음), 안전 정수가 아닌 행 ID, 행 ID가 되풀이된 표(`CREATE TABLE … AS`로 다시 만든 표, 같은 행 ID의 다른 행이 한도를 채운 경우와 두 레이어가 같은 행 ID를 가진 경우), `CanvasId`가 TEXT 친화도인 표, 묶음의 행을 다음 묶음 전에 놓기(약한 참조와 GC), `node:sqlite` 판독기의 TEXT 바이트 상한(잘못된 UTF-8, 4바이트 글자, 빈 글자)과 `textLimit`. 레이어 행 판 검토로 더하거나 고친 시험: 행 ID가 되풀이된 표에서 다른 캔버스의 행이 `MainId`·행 ID까지 같은 경우와 같은 캔버스에 그런 행이 또 있는 경우, `CanvasId`가 TEXT 친화도인 표(행 ID로·`MainId`로·레이어 행 없이), 벡터 연결 열을 레이어 행과 함께 읽기(연결 열 조회 없음, 직접 부를 때의 `MainId` 조회와 캔버스 거르기), 판독기가 약속보다 긴 셀을 돌려주는 경우, 미리보기 값의 크기 상한, 외부 ID의 `textLimit`, `node:sqlite` 판독기의 바이트 자르기(NUL, 잘린 끝 글자, 빈 BLOB), 자른 글자열(`truncateClipText`). 다섯째 판 검토로 더하거나 고친 시험: 요청 모양(이름·UUID의 `textLimit` 1,024, 정수 열의 `limit` 16·`textLimit` 0, `Offscreen.Attribute`의 `textLimit` 0, 값을 읽는 열은 모두 자름), 셀 길이 확인의 `textLimit` 갈래와 진단 문구, `_PW_ID`가 없는 표에서 같은 캔버스에 되풀이된 `MainId`(색인이 두 조회의 순서를 가르는 경우, 친화도 없는 `CanvasId`의 정수·실수), 행 ID가 되풀이되고 `CanvasId`가 TEXT 친화도인 표에서 다른 캔버스('2.0')의 행, `length` 모드의 바이트 길이(맨 앞이 NUL인 TEXT 표지 포함). 8차 개정에서 더한 시험: 보정 설정의 머리(종류 1~9, 모르는 번호, 없음·TEXT·짧음·크기 불일치·한도, 사본), 가져오기 경로의 보정 설정(요청 모양과 16개씩 묶음, 진단과 경로, 열이 없는 표, 판독기 실패, 문서 상한), 레이어 효과 표지(1만 참, 열이 없는 표), 기본값으로 읽은 값(정수가 아닌 값의 열 목록, 없는 `LayerVisibility`, 판독기의 경고 문구), 사전 점검 변환기의 보정 이름과 빠지는 효과. 9차 개정에서 더한 시험: 속성의 알파 행 바이트 수 읽기와 형식 가르기(1비트 마스크, 형식과 맞지 않는 값은 null), 손으로 적은 비트로 정한 1비트 마스크·회색의 알려진 정답(상위 비트 우선, 값 0 검정), 여러 블록과 가장자리의 1비트 되살리기, 1비트 블록의 초기 값과 해제 후 크기 불일치, 가져오기 경로의 1비트 단색 레이어·1비트 마스크, `LayerEffectInfo`의 판별 배치(판 0·1·2의 톤 길이, 빠진 절, 길이를 따라 건너뛰기, 모르는 절, 전체 길이 뒤의 바이트, 구조 오류 열 가지, 한도·판·없음), 가져오기 경로의 효과 설정(대상 레이어, 요청 모양과 16개씩 묶음, 켜진 효과가 없으면 알리지 않음, 판독기 실패), 사전 점검의 효과 종류별 항목. 10차 개정에서 더한 시험: 표현색 열의 투영(없는 열·체크 기본값), 키프레임 표지와 판정(다른 판정이 이기는 경우), 표현색 모드와 덮임 회색의 진리표, 덮임 정도의 8비트·1비트 알려진 정답과 초기 값, 알파 한 평면이 아닌 형식에서 쓰지 않음, 가져오기 경로의 검정·흰색 덮임 레이어와 둘 다 켜진·컬러 레이어, 키프레임 레이어의 렌더 캐시, 사전 점검의 키프레임→래스터. 11차 개정에서 더한 시험: 블록 단위의 잘라 담기(외접 사각형과 원점, 저장된 블록 없음, 초기 값이 비어 있지 않으면 자르지 않음), 가져오기 경로의 넘기기(넘긴 버퍼와 넘기지 않은 가져오기의 버퍼 대조, 결과에서 빠짐, 잘라 담기와 위치, 빈 레이어·빈 보임 마스크, 레이어 하나 크기의 예산, 같은 오프스크린 공유와 넘겨받은 버퍼 지우기, 함수가 끝나야 다음 레이어, 던진 오류와 DB 닫기, 중단, 옵션 검증, 스트리밍 작업량 한도).
- 30차 개정에서 더하거나 고친 시험: 공통 머리 72·76·84에서 세 종류(획·채움·말풍선)의 칸, 종류를 받지 않았을 때의 짐작, 종류별 칸을 담는 가장 작은 머리와 1바이트 모자란 머리, 칸이 겹치는 머리에서 멈추기와 남는 바이트 건너뛰기, 점 없는 객체의 크기 0, 점 공통 크기가 88보다 큰 점의 꼬리, 닫힘 비트(0x100만)와 곡선 비트의 순서, 점의 구간 사각형, 모서리 방향을 0으로 두는 경계(f32를 넓혀 견줌, NaN), 벡터 관리자 판정(NULL·0·빈 BLOB, 옛 열만 있는 레이어)과 열의 부호, 열쇠 셋이 모두 맞는 첫 행과 다른 캔버스·레이어의 행, 없는 목록을 모아 알리기, 목록 행 한도와 둘째 묶음에서 닿은 한도, 같은 블록을 다른 종류로 가리키는 목록, 목록 데이터 칸의 갈래(39·40·41바이트 BLOB, 글자, NUL 40개, 수, 빈 값), 칸에 바로 든 데이터(4,096바이트 경계, 처음 찾은 행에서 다시 읽기, 다시 읽은 행이 다를 때), 따로 읽는 몫과 몫이 바닥난 뒤의 읽기, 옛 목록 열의 목록 셋, 모자란 열과 없는 표, 어느 조회에서든 중단 신호를 삼키지 않기, `clip-vector-type-missing`.
- 31차 개정에서 더한 시험: 새 모듈마다 시험 파일 하나(머리의 목록). R1로 얻은 식은 손으로 계산한 값과 맞추고, R0에 없는 갈래(회전·원근·되접기 소재, 닫힌 리본, 차례 방식 1·2·4·5, 질감의 여덟 모드, 꺼진 타임라인, 숨은 기준 등)는 합성 입력으로만 확인한다. 앱 쪽은 변환기의 모듈마다 시험이 있고, 클리핑 묶음은 Skia로 실제 화소를 그려 3.15절의 식과 견준다. 클리핑 묶음 코드에 넣은 변이 42개와 색조 보정 코드에 넣은 변이 105개는 모두 잡힌다(보정은 처음에 11개가 살아남아 시험을 더하고 필요 없는 조건을 지웠다). 나머지 31차 모듈의 변이 시험은 아직 하지 않았다.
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

### 6.10 21차 개정 변이 시험 (2026-12-01)

바뀐 줄(`chunked-sqlite-document-reader.ts`)에 변이 12개를 넣어 판독기·가져오기 시험 파일만 돌렸고(`--bail=1`) 모두 잡았다. 변이는 `ProjectCanvas` 열 확인 생략, 0이나 음수 값 받기, 둘째 행 읽기, 가리킨 행 무시, 두 경고 없애기, 표가 없을 때도 경고하기, 여러 행 경고의 문구 고정과 없애기, 조회 조건 열 바꾸기, 고른 행 대신 첫 행 쓰기다.

### 6.11 22차 개정 변이 시험 (2026-12-01)

바뀐 줄(`chunked-sqlite-text-glyphs.ts`·`chunked-sqlite-text.ts`·`chunked-sqlite-document.ts`)에 변이 32개를 넣어 글자 이미지·텍스트 해석·가져오기 시험 파일만 돌렸고(`--bail=1`) 처음에 28개를 잡았다. 살아남은 넷(잘라 담은 이미지의 원점 무시, 작품 정보 레이어도 합성, 다 읽지 못한 말풍선 목록도 씀, 놓지 못한 자리의 진단 갈래)은 시험 셋(넘기는 가져오기의 원점, 작품 정보 레이어, 잘린 말풍선 목록)을 더해 모두 잡았다. 변이는 꼬리 종류·중심의 내림·말풍선 번호 세기·없는 말풍선 표시·이미지 없음 판정·변환 판정(회전·세로 기울기·새 판 경계)·좌표 범위·오프셋 부호·투명 픽셀 건너뛰기·섞기 몫·그리는 순서·합성 범위·한도·넘기기, 레코드 해석(회전 식·세로 기울기 칸·66·53·61·54 길이), 가져오기 연결(작품 정보 제외·잘린 목록·진단 조건·합성 호출·자리 싣기·진단 갈래)이다.

### 6.12 23차 개정 변이 시험 (2026-12-01)

23차 개정의 바뀐 줄(변환 행렬, 외접, 정렬 오프셋 판정)에 변이 16개를 넣었다: 기울기의 x·y 칸 바꾸기, 회전 방향 뒤집기, 새 판에서도 기울이기, 외접의 내림을 0 쪽 자르기로, 모서리 반올림을 내림으로, 빈 외접 규칙 없애기, 틀 중심을 레코드 63의 크기로, 좌우·상하 뒤집기 부호 없애기(둘), 곱셈 순서 바꾸기(돌린 뒤 기울이기), 모서리에 중심을 더하지 않기, 새 판에서도 정렬 오프셋으로 막기, 옮김 무시, 외접에서 기울기 빼기, 세로 기울기 무시, 기울기의 이동 칸 무시. 16개 모두 잡혔다. 시험의 기대값은 같은 식을 파이썬으로 따로 계산해 맞췄다. 시험을 쓰며 찾은 빈틈은 둘이다. 캐시와 틀의 크기가 같으면 뒤집기의 옮김이 0이라(틀 중심으로 뒤집은 모서리와 뒤집은 캐시의 외접이 서로 지운다) 크기가 다른 시험을 더했다. 폭이 0인 캐시를 90도 돌린 외접은 cos 90°의 부동소수 오차 때문에 비지 않아, 높이가 0인 캐시의 뒤집기로 빈 외접 규칙을 시험했다.

### 6.13 24차 개정 변이 시험 (2026-12-01)

24차 개정의 바뀐 줄(정렬 오프셋, 레코드 33·55 해석)에 변이 19개를 넣었다: 세로쓰기 방식 0을 절반으로, 가로쓰기의 '전부'를 방식 0으로, 가운데 배수를 1로, 세로쓰기도 오른쪽 변으로, 가로쓰기의 끝 꼭짓점을 2번으로, 가로쓰기의 글자 점을 0번부터, 레코드 64의 ÷ 100 빼기, 반올림을 `Math.round`로, 새 배치에서도 정렬하기, 레코드 53 무시, 꼭짓점 식의 b를 a로, 여유의 부호 바꾸기, 정렬 오프셋을 더하지 않기, 레코드 64를 넘기지 않기, 세로쓰기 비트(0x10 → 0x01), 방식의 기본값(0 → 1), 레코드 번호 둘(55·33), 방식의 길이 검사 빼기. 19개 모두 잡혔다. 시험의 기대값은 23차의 식에 정렬 오프셋을 더한 파이썬 식으로 따로 계산했다.

### 6.14 27차 개정 변이 시험 (2026-12-03)

27차 개정의 바뀐 줄(점의 나머지 칸 읽기와 선택 넘기기)에 변이 16개를 넣었다: 나머지 칸 시작 +40을 +44로, 난수 상태 +80을 +84로, 카운터 +84를 +80으로, 실수 칸을 리틀엔디언으로, 실수 칸 하나 덜 읽기, 칸 자리에서 점 간격 빼기, 점 간격을 88로 고정(104·120바이트 점), 기본을 켜기, 빈 묶음과 점 있는 묶음의 `details`를 늘 null로(둘), 빈 `details` 얼리지 않기, 목록 읽기와 가져오기가 선택을 넘기지 않기(둘), 칸 자리 표의 폭·불투명도 바꾸기, 난수 상태를 i32로 읽기, 카운터를 u32로 읽기. 마지막 둘은 값을 담는 타입 배열이 부호를 다시 정해 결과가 같은 동치 변이라서, 배열 타입을 바꾸는 변이(난수 상태를 `Int32Array`로, 카운터를 `Uint32Array`로)로 대신했다. 16개 모두 잡혔다. 시험의 칸 값은 칸마다 다르게 주어(55도 기울기 0.611, 방향 ±0.7071 등) 자리가 바뀌면 드러나게 했다.

### 6.15 28차 개정 변이 시험 (2026-12-03)

새 모듈 `chunked-sqlite-brush.ts`와 가져오기의 바뀐 줄에 변이 94개를 넣었다:

- 효과 BLOB 풀기 17개: 엔디언, 칸 차례, 비트, "남았는가" 조건과 그 차례, 빈 BLOB과 칸 경계, 기본값, 그래프 고르기
- 그래프 행 8개
- 그래프 값 16개: 보간 epsilon, 근의 차례와 범위의 양 끝, NaN 판별식, 중근, 1차식, 조각 고르기
- 효과 계산 12개: 식, f32 반올림, 입력, 난수 생성기의 상수와 비트
- 효과를 쓰는 쪽 6개
- 사슬 11개, 설정 읽기 12개, 그래프 읽기 4개
- 양보 4개, 가져오기 4개

첫 실행에서 84개가 잡혔다. 살아남은 10개 가운데 9개는 시험의 빈틈이라 다음 시험을 더했다:

- 근 범위 [0, 1)의 양 끝: 근이 정확히 0이거나 1인 곡선
- 겹친 `MainId`에서 판독기가 먼저 준 행을 따르는지: 사슬 칸과 설정 칸 모두, 판독기가 주는 차례를 바꿔 가며 본다
- 관리자에 `FirstGraphData` 열이 없거나 그 값이 0이면 그래프 표를 읽지 않는지
- 사슬 밖의 설정 번호를 묻지 않는지
- 40바이트 효과 BLOB을 판독기로 읽을 때 기울기 최대와 속도 그래프 번호까지 읽는지(요청 바이트를 32·36으로 줄인 변이)

더한 뒤 다시 돌려 9개가 모두 잡혔다. 남은 하나(가져오기가 브러시 읽기에 `pace`를 넘기지 않는 변이)는 양보 시점만 바뀌고 결과가 같아 시험으로 가려낼 수 없다. 양보 자리는 `readClipBrushStyles`를 직접 부르는 시험이 묶음 조회 수로 고정한다.

### 6.16 29차 개정 변이 시험 (2026-12-17)

29차 개정이 더하거나 바꾼 코드에 목록 여섯(A~F)으로 변이를 넣었다(변이 하나가 60초 안에 끝나지 않으면 끊고 잡힌 것으로 셌다):

- A: 찍기 식 1부(`chunked-sqlite-brush-stamp.ts`) 130개. 회전 감기 25, 펜 각도 보간 8, 선의 방향 12, 선의 방향을 쓰는지 9, 난수 항 8, 찍기 21, 크기 11, 안티에일리어싱 14, 폭 3, 굳기 9, 끝 모양 10
- B: 찍기 식 2부(같은 파일) 106개. 회전의 입력·난수·뒤집기·감기, 두께와 그 하한, 간격 종류별 규칙과 계수, 거리 바탕·하한
- C: 판독 모듈(`chunked-sqlite-brush-reader.ts`) 224개. 읽기 흐름(번호 걸러내기·정렬, 둘째 설정, 옵션) 42, 사슬 41, 관리자 행 31, 번호 묶음 조회 24, 그래프 21, 설정 만들기 18, 칸 풀기 15, 사슬의 첫 번호 5, 설정 열 고르기 5, 판독 실패 5, 캔버스 견주기 4, 연결 칸 4, 그래프 번호 모으기 4, 한도 3, 효과 열 2
- D: 기본값 모듈(`chunked-sqlite-brush-defaults.ts`) 111개. 실수 기본값 33, 정수 기본값 24, 열 차례 6, 열 목록·기본값 표 8, 부호 없는 열 12, 정수 칸 24, 실수 칸 4
- E: 브러시 모듈(`chunked-sqlite-brush.ts`) 180개. 그래프 행 33, 효과 해독 26, 효과 계산 26, 그래프 값 17, 베지에 근 16, 난수 8, 기본 곡선 7, 그래프 찾기 7, 비트 6, 보간 6, 흐름 6, 효과 칸 다루기 5, 빈 효과 3, 그래프 한도 3, 두께 3, 크기 3, 열 목록 2, 베지에 y 2, 효과 BLOB 바이트 1
- F: 가져오기의 연결 부분(`chunked-sqlite-document.ts`) 24개. 다시 내보내기와 가져오는 모듈 7, 말풍선 객체(머리 96)의 번호 5, 옵션 4, 번호 모으기 3, 캔버스 번호 2, 머리 88 객체의 번호 2, 진단 자리 1

A~E는 브러시 시험 세 파일(`chunked-sqlite-brush.test.ts`·`chunked-sqlite-brush-reader.test.ts`·`chunked-sqlite-brush-stamp.test.ts`)로 돌렸고, F는 여기에 문서 시험 두 파일(`chunked-sqlite-document.test.ts`·`chunked-sqlite-document-vector.test.ts`)을 더했다.

결과:

- A: 121개가 잡히고 6개가 시간 초과로 끊겼다(감기 걸음을 망가뜨린 변이). 살아남은 3개 가운데 둘은 시험의 빈틈이라 기대값을 더했다. 난수 항의 계산 차례를 바꾼 변이는 있던 기대값(최소 0.25·0.1)에서 결과가 마지막 자리까지 같아, 결과가 갈리는 아주 작은 최소 f32(1e-12)의 기대값을 더했다. 비트가 0x1뿐일 때 폭 배율을 두 번 곱하는 변이는 폭 0.5의 기대값을 더했다. 남은 하나(비트가 0x1뿐일 때의 크기 갈래를 지운 변이)는 동치다: 그때는 효과 계산도 값을 그대로 돌려주고 난수를 쓰지 않는다.
- B: 101개가 잡혔다. 살아남은 5개는 모두 동치다. 두 개는 `1 > 크기 × 두께` 안의 크기 판정을 바꾼다. 그 안에서 크기는 NaN일 수 없고, 크기가 정확히 1이면 두 갈래 모두 두께가 1이다. 하나는 크기가 NaN일 때의 거리 비교를 바꾸는데 어느 비교로도 거리가 1이다. 하나는 굳기의 NaN 쌍둥이인데, 굳기는 `0.99999999 > Hardness`일 때만 대입되어 NaN일 수 없다. 마지막 하나는 두께가 1보다 작을 때만 평가되는 안쪽 갈래다.
- C: 205개가 잡히고 1개가 시간 초과로 끊겼다(사슬이 돌아오는지 보는 검사를 지운 변이는 되돌아오는 사슬을 끝없이 따라간다). 살아남은 18개는 모두 시험의 빈틈이었다. 다음 기대값을 더해 다시 돌렸고 18개가 모두 잡혔다:
  - 사슬: `MainId`가 정수가 아닌 행을 어느 번호로도 찾지 않는 것, `NextIndex` 열 없이 `DualStyleIndex`만 있는 표, 그래프 표에 `DualStyleIndex` 열이 있어도 묻지 않는 것
  - 묶음: 판독기가 청하지 않은 번호의 행을 쓰지 않는 것, 묶음이 2048행에서 나뉘는 경계(번호 33개 × 행 64개)
  - 그래프: 속도 그래프 번호도 모아 읽고 그래프 사슬에 없으면 알리는 것, 속도 그래프 번호가 없는 효과만 있으면 그래프 표를 묻지 않는 것, 수가 아닌 연결 칸에서 끊긴 그래프 사슬의 진단 글, 점이 받는 한도를 넘는 그래프를 `resource`로 알리는 것
  - 차례: 둘째 설정과 그래프의 번호를 작은 것부터 묻는 것, 둘째 설정 번호 0을 묻지 않는 것, 둘째 설정 묶음에서도 `pace`를 부르는 것
  - 진단과 결과: `Canvas` 표가 없거나, 캔버스의 관리자 칸이 비었거나, 가리킨 관리자 행이 없으면 `semantic` 경고 하나만 남기는 것, 같은 번호의 행이 한도와 꼭 같은 설정을 판독기가 주지 않았을 때도 알리는 것, 기본 곡선을 결과마다 한 번 만들어 그 결과의 효과들이 함께 쓰는 것
- D: 108개가 잡혔다. 살아남은 3개는 열의 차례를 바꾼 변이였다. 시험이 열 목록을 기본값 표의 열쇠와만 견주었고, `toEqual`은 객체 열쇠의 차례를 보지 않는다. 그래서 실수 33열과 정수 22열의 차례(CSP가 행에서 읽는 차례, R1)를 그대로 적은 기대값을 더했고, 다시 돌려 셋 다 잡혔다.
- E: 167개가 잡혔다. 살아남은 13개도 모두 시험의 빈틈이었다. 다음 기대값을 더해 다시 돌렸고 13개가 모두 잡혔다:
  - 풀기: 효과 BLOB과 `ControlPoints`를 더 큰 버퍼의 가운데(`byteOffset`이 0이 아닌 자리)에서 읽는 것, 읽는 한도(`limit`)를 주지 않고 큰 그래프를 풀 때의 진단 글, 효과 열 15개의 차례
  - 그래프 값: x가 거꾸로 놓인 두 점의 보간, x 간격이 아주 작은(1e-9) 세 점, 점 6개 곡선의 마지막 조각 경계, x에 NaN이 낀 점 8개 곡선
  - 효과 계산: 기울기 최대와 입·출 최소의 f32 반올림
  - 두께·흐름·크기는 난수 비트(0x80)가 있어도 난수를 곱하지 않는 것
- F: 20개가 잡혔다. 살아남은 4개도 시험의 빈틈이었다. 옵션을 `false`로 준 경우(시험은 옵션을 뺀 경우만 보았다), 루트 폴더 번호가 캔버스 번호와 다른 문서(픽스처의 두 번호가 모두 1이었다), 벡터 레이어 여럿과 한 레이어의 목록 여럿이 가리키는 설정의 기대값을 더해 다시 돌렸고 4개가 모두 잡혔다.

모두 775개 가운데 769개가 잡혔고(시간 초과로 끊은 7개 포함), 남은 6개(A 1개, B 5개)는 동치다.

### 6.17 30차 개정 변이 시험 (2026-12-22)

30차 개정이 더하거나 바꾼 코드에 손으로 고른 변이 95개를 하나씩 넣고 벡터 시험 세 파일(`chunked-sqlite-vector.test.ts`·`chunked-sqlite-vector-lists.test.ts`·`chunked-sqlite-document-vector.test.ts`)과 `chunked-sqlite-layer-model.test.ts`로 돌렸다:

- 객체 해석(`chunked-sqlite-vector.ts`의 앞부분) 31개: 곡선 비트의 순서, 닫힘 비트, 공통 머리·머리 크기·점 크기의 경계, 종류별 칸의 자리와 폭, 조종점의 자리, 다음 객체의 자리, 모서리 방향의 경계, 한도·몫의 경계
- 목록 찾기와 풀기(같은 파일의 뒷부분) 27개: 0인 연결 열, 푼 블록을 함께 쓰는 열쇠(종류·대소문자), 몫이 바닥났는지와 다른 판정의 차례, 따로 읽는 몫의 계산, 옛 목록 열의 갈래, `listsTruncated`, 빠진 목록 세기, 중단 신호, `pace`
- 행 조회와 칸의 갈래(`chunked-sqlite-document-reader.ts`) 23개: 칸의 형식과 길이, 요청 한도, 온 순서, 열쇠 셋의 확인, 한도에 닿은 묶음, 다시 읽은 행의 확인
- 벡터 관리자와 종류 판정(`chunked-sqlite-layer-model.ts` 10개, `chunked-sqlite-layer-cells.ts` 1개), 가져오기의 연결 부분(`chunked-sqlite-document.ts`) 3개

처음에 91개가 잡혔다. 살아남은 4개는 모두 시험의 빈틈이었다. 몫이 바닥난 뒤의 칸에 든 데이터를 남은 몫에 들어맞으면 풀어 버리는 변이, 그때 옛 목록 열의 외부 ID 칸을 묻지 않는 변이와 큰 칸을 묻는 변이, 목록 행의 레이어를 확인하지 않는 변이다. 기대값을 더해 다시 돌렸고 4개가 모두 잡혔다. 동치로 남은 변이는 없다.

### 6.18 31차 개정 변이 시험 (2026-12-22~23)

31차 개정은 덩어리로 나눠 했다. 뒤의 여섯 덩어리에는 손으로 고른 변이를, 나머지 모듈에는 구문 트리에서 고르게 뽑은 변이를 하나씩 넣어 관련 시험 파일만 돌렸다(`--bail=1`). 합성 폴더는 화면·교환·동기화와 변환기를 따로 돌렸다.

| 덩어리 | 변이 | 처음에 잡음 | 살아남은 것 |
| --- | --- | --- | --- |
| 클리핑 묶음의 합성(Studio 캔버스 셋, 변환기 둘) | 42 | 42개 가운데 37 | 시험의 빈틈이었다. 시험을 보강해 모두 잡는다. 이 코드는 뒤에 합성 폴더와 함께 다시 썼고, 다시 쓴 코드의 변이는 아래 두 줄에 있다 |
| 색조 보정(판독기의 식 둘, Studio의 조정·PSD 내보내기 일곱, 변환기 다섯) | 105 | 104개 가운데 93 | 시험의 빈틈이거나 겹친 조건이었다. 시험을 보강하고 겹친 조건 둘을 지웠다. 변이 하나를 더해 모두 잡는다 |
| 레이어 효과의 테두리(판독기 넷, 변환기 여섯) | 133 | 132개 가운데 117 | 13개는 시험의 빈틈(작은 배율, 굵은 테두리의 원, 폴더 안의 획과 말풍선, 뒤집은 색, 다음 줄로 넘어가는 칸 등), 하나는 겹친 조건이었다. 남은 하나는 동치다: 줄을 칠한 뒤 닿는 곳의 표시를 지우지 않으면 느려지기만 한다 |
| 합성 폴더의 화면·교환·동기화(계약 여섯, Studio의 그리기·레이어·내보내기·동기화 스물하나, 서버 둘) | 157 | 158개 가운데 135 | 시험의 빈틈이었다. 시험을 보강하고 겹친 조건 하나를 지웠다. 남은 둘은 동치다: 마스크의 사본과 묶음의 기준은 빈 판에 맨 먼저 그리므로 합성 모드가 무엇이든 보통과 같다 |
| 합성 폴더의 변환기(여덟) | 139 | 140개 가운데 120 | 시험의 빈틈이었다. 시험을 보강하고 겹친 조건 하나를 지워 모두 잡는다 |
| Canvas에 없는 합성 모드(화면의 판과 문서 트리 다섯, 병합 엔진과 목록 셋, 조정·내보내기·래스터 여섯, 사전 검사 하나, 변환기 다섯) | 147 | 146개 가운데 134 | 하나는 돌릴 시험 파일을 빠뜨린 것이고, 일곱은 시험의 빈틈(치우친 자리, 밝기의 가중치, PSD의 이름, 목록의 묶음 등)이라 시험을 보강했다. 보강하면서 그룹만 떼어 그리면 지난 화면과 섞이는 결함을 찾아 고쳤다. 남은 넷 가운데 셋은 동치다: 휘도를 옮길 밑색은 희든 검든 같고, 0으로 나눈 값은 어차피 1로 잘리고, 빈 판에 섞으면 보통과 같다. 하나는 형 검사가 막는다 |
| 용지와 서식의 한도(변환기 일곱, 가져오기의 반영 하나) | 83 | 78 | 하나는 돌릴 시험 파일을 빠뜨린 것이고, 넷은 시험의 빈틈(흰색의 채널마다의 판정, 두 단계의 차이, 채널의 차례, 레이어의 이름)이었다. 시험을 보강해 모두 잡는다 |
| 나머지 모듈(판독기 스물둘, 변환기 열셋) | 472 | 383 | 42개는 시험을 보강하거나 돌릴 시험 파일을 더해 잡는다. 남은 47개는 아래에 적었다 |

**나머지 모듈.** 동작 문서·타임라인·키프레임, 클리핑의 기준, 레이어 컬러, 채움, 이미지 소재, 글자의 서식과 그림, 끝 모양 그림·질감·리본·펜 값, 벡터의 곡선·획·말풍선 테두리와, 변환기의 획 자르기·묶기, 도형과 글자, 그림 옮기기다. 파일마다 변이를 열네 개까지 한 줄에서 하나씩 뽑았다: 견주기·산술·논리 연산자 바꾸기, 조건을 늘 참이나 거짓으로 두기, 수 하나 바꾸기, 부호와 문장 지우기, 찾는 차례 바꾸기. 제품 코드의 결함은 나오지 않았고, 시험이 비어 있던 곳이 드러났다: 점 사이의 기울기·속도·각도, 그림을 옮길 때의 파랑 채널과 반투명한 화소의 평균, 굽은 획을 따라가는 리본의 방향, 잘린 서식 구간, 문서의 맨 아래 레이어가 기준인 경우, 겹친 글자 그림의 반올림, 페이지 배율이 1이 아닌 글상자, 세로로 떨어져 있는 지우개 그림 따위다.

남은 47개 가운데 28개는 결과가 같거나 느려지기만 한다. 13개는 어림과 한도의 상수를 조금 바꾼 것이라 시험의 허용 오차 안이다. 6개는 진단의 분류나 문구, 일어나지 않는 오류의 처리를 바꾼 것이고 그 가운데 분류는 형 검사가 막는다.

### 6.19 32차 개정 변이 시험 (2026-12-23)

톤의 모듈 넷(망점 둘, 그림에 거는 식, 앱의 변환)에서 구문 트리로 뽑은 변이 215개와, 판독기와 변환기에서 바뀐 줄의 변이 38개를 하나씩 넣어 관련 시험 파일만 돌렸다(`--bail=1`). 처음에 225개를 잡았다.

놓친 28개 가운데 14개는 시험의 빈틈이었다: 원의 모양을 바꿨다고 알리는 표지, 선이 굵어지다 멈추는 차례와 문턱을 나누는 경계, 문턱과 꼭 같은 농도, 노이즈의 넓이를 고치는 표, 딱 떨어지지 않는 페이지 배율, 겹친 색의 반올림, 저장된 그림의 표현색, 미리보기를 따르는 테두리, 톤과 레이어 컬러의 차례 따위다. 시험을 보강해 모두 잡는다. 하나는 돌릴 시험 파일을 빠뜨린 것이고, 둘은 이미 자른 값을 다시 자르는 겹친 코드라 지웠다. 남은 11개는 결과가 같거나 시험의 허용 오차 안이다. 보강한 뒤 24개를 다시 돌려 22개를 잡았고 둘은 결과가 같다.

변이 시험에서 제품 코드의 결함은 나오지 않았다. 코드를 다시 읽다가 하나를 찾아 고쳤다: 표현색이 회색인 채움과 벡터 레이어의 농도를 회색으로 바꾸기 전의 색으로 재고 있었다.

### 6.20 33차 개정 변이 시험 (2026-12-23)

수채 경계의 모듈 셋과 앱의 변환 하나에서 구문 트리로 뽑은 변이를 하나씩 넣어 관련 시험 파일만 돌렸다(`--bail=1`). 처음에 373개를 넣어 328개를 잡았다.

놓친 45개 가운데 여섯은 시험의 빈틈이었다: 캔버스를 모를 때 결을 세는 자리, 범위가 0인 표준, 거리의 한도, 캔버스에 딱 붙은 마스크다. 시험을 보강했다. 열쯤은 없어도 결과가 같은 코드여서 지웠다(어둡기가 0일 때의 갈래, 회색의 가장 어두운 채널, 정수인 캔버스의 올림과 내림 따위). 나머지는 빨리 건너뛰는 조건이나 배열의 크기처럼 결과를 바꾸지 않는다.

코드를 줄인 뒤 다른 씨앗으로 264개를 더 넣어 249개를 잡았고, 남은 15개는 결과가 같거나 8비트로 드러나지 않는다. 제품 코드의 결함은 나오지 않았다.

### 6.21 34차 개정 변이 시험 (2026-12-23)

텍스처의 식, 결을 이미지로 나누는 변환, 레이어의 알림을 모은 모듈에서 구문 트리로 뽑은 변이 108개를 하나씩 넣어 관련 시험 파일만 돌렸다(`--bail=1`). 처음에 100개를 잡았다. 놓친 8개 가운데 여섯은 옮기지 않는 종류의 알림과 결에 건 레이어 컬러를 보는 시험이 없어서였고, 시험을 더해 다시 돌리니 모두 잡았다. 나머지 둘은 결과가 같다.

변이 시험이 아니라 편집기의 화면을 견주다가 결함 하나를 찾아 고쳤다: 처음에는 흰 용지를 배경으로만 두었는데, 그러면 반투명하게 칠한 곳에서 밝은 결이 더해지지 않아 원본보다 5~7단계 어두웠다.

### 6.22 35차 개정 변이 시험 (2026-12-23)

선 추출의 식과 캐니, 설정 읽기, 앱의 변환, 그리고 이번에 바꾼 줄에서 구문 트리로 뽑은 변이를 하나씩 넣어 관련 시험 파일만 돌렸다(`--bail=1`). 처음에 455개를 넣어 355개를 잡았다. 놓친 100개의 대부분은 손으로 고른 그림이 회색이거나 한 방향으로만 고르기 때문이었다. 그래서 3.24절의 식을 화소마다 그대로 셈하는 계산을 시험에 두고, 색과 투명도와 설정을 섞은 무작위 그림 600장에서 견주게 했다.

바뀐 줄까지 넓혀 다시 532개를 넣어 481개를 잡았다. 놓친 51개 가운데 열여덟은 시험을 더해 막았다: 옅은 그림에서 캐니의 문턱을 세는 자리, 네 방향을 모두 끈 표, 이름이 다른 절, 여러 줄을 겹치는 자리, 네 배로 키운 소재다. 결과가 같은 코드 넷은 지웠다. 남은 서른은 빨리 건너뛰는 조건, 배열 밖에 쓰는 값, 이웃 화소를 넣는 차례처럼 결과를 바꾸지 않는다.

변이 시험이 아니라 시험을 쓰다가 결함 둘을 찾아 고쳤다. 톤을 함께 켠 오버레이 텍스처에서 톤이 결에 한 번 더 걸려 밝은 결이 사라지던 것과, 톤을 켠 레이어에는 텍스처가 걸리지 않는다고 본 34차 개정의 규칙이다.

### 6.23 36차 개정 변이 시험 (2026-12-23)

획을 찍는 모듈 여덟과 앱의 칠하기, 그리고 이번에 바꾼 줄에서 구문 트리로 뽑은 변이를 하나씩 넣어 관련 시험 파일만 돌렸다(`--bail=1`). 처음에 604개를 넣어 472개를 잡았다. 놓친 132개의 대부분은 손으로 고른 획과 그림이 단순해서였다. 그래서 정의대로 따로 셈하는 시험을 두었다: 구간을 걷는 차례(무작위 획 280개), 찍기를 쌓고 얹는 정수 식(획 넷짜리 무작위 레이어 150장), 타원 한 줄의 덮임, 돌린 끝 모양이 덮는 화소다.

다른 씨앗으로 643개를 넣어 540개를 잡았고, 시험을 더 보탠 뒤 세 번째로 296개를 넣어 253개를 잡았다. 남은 것은 빨리 건너뛰는 조건, 같은 값이 되는 경계, 한 번 만든 것을 다시 쓰는 저장, 여유를 둔 네모의 크기처럼 결과를 바꾸지 않거나, 뒤이어 시험을 더해 막은 것이다. 없어도 결과가 같은 코드 여덟 곳은 지웠다.

변이 시험이 아니라 R0와 견주다가 결함 셋을 찾아 고쳤다: 종이 질감이 캔버스가 아니라 레이어의 왼쪽 위에서 시작하는 것, 찍을 때마다 거는 질감의 한도가 불투명도가 아니라 흐름인 것, 끝이 가늘어진 굳은 지우개를 연한 지우개라고 알리던 것이다.

### 6.24 37차 개정 변이 시험 (2026-12-23)

작품 파일 판독기와 앱의 여러 쪽 가져오기, 그리고 이번에 바꾼 줄에서 구문 트리로 뽑은 변이를 하나씩 넣어 관련 시험 파일만 돌렸다(`--bail=1`). 처음에 새 모듈 셋에 161개를 넣어 136개를 잡았다. 그림의 크기를 정하는 법을 고친 뒤 그 모듈에 94개를 넣어 87개를, 바뀐 줄에 127개를 넣어 90개를 잡았다. 놓친 것 가운데 동작에 관계된 것은 시험을 더해 막았다: 페이지가 가득 찬 원고에 넣기, 읽지 못하는 쪽을 두 번 읽지 않기, 알림의 차례와 묶는 수의 경계, 취소와 읽기 실패의 구별이다. 앱이 쓰는 sqlite-wasm으로 합성 작품 파일을 읽는 시험도 이때 더했다.

다른 씨앗으로 255개를 넣어 228개를 잡았고(글과 꾸밈만 바꾸는 변이는 뺐다), 다시 여섯 자리를 시험으로 막았다. 남은 것은 한도 상수를 1만큼 바꾸는 변이, 뜻이 같은 기본값, 진단의 글이다.

변이 시험이 아니라 R0를 실제 편집기에 넣어 보다가 결함 셋을 찾아 고쳤다. 600dpi 작품은 두 쪽 가운데 한 쪽만 들어왔다. 폭이 좁은 화면에서는 600dpi 한 쪽도 한도를 넘어 가져올 수 없었다. 아무것도 그리지 않은 벡터 레이어를 읽지 못했다고 알렸다.

### 6.25 38차 개정 변이 시험 (2026-12-23)

자를 읽는 모듈, 앱의 변환기, 안내선, 방향을 뜻하는 소실점에서 구문 트리로 뽑은 변이를 하나씩 넣어 관련 시험 파일만 돌렸다(`--bail=1`). 처음에 168개를 넣어 150개를 잡았고, 바뀐 줄에 30개를 넣어 22개를 잡았다. 놓친 것 가운데 동작에 관계된 것은 시험을 더해 막았다: 표마다 한 번만 읽기, 한도에 꼭 맞는 행 수, 자의 열이 없는 옛 문서, 무한히 먼 소실점의 방향, 셋째 소실점이 눈높이에 있지 않은 투시, 레이어와 종류의 차례다. 없어도 결과가 같은 코드 두 곳은 지웠다.

다른 씨앗으로 167개를 넣어 161개를 잡았고 두 자리를 더 막았다. 남은 것은 한도 상수를 1만큼 바꾸는 변이, 각을 접는 기준 방향처럼 결과가 같은 것, 진단의 글이다.

변이 시험이 아니라 실제 편집기에서 셋을 찾아 고쳤다. 멀리 있는 소실점의 안내선이 페이지에 하나도 보이지 않았다. 숨은 자에도 획이 붙을 수 있었다. 방향을 뜻하는 소실점의 자리가 "8789062.89"처럼 보여 알아볼 수 없었다.

### 6.26 39차 개정 변이 시험 (2026-12-24)

재단 설정을 읽고 옮기고 그리는 모듈 여섯에서 구문 트리로 뽑은 변이 85개를 하나씩 넣어 관련 시험 파일만 돌렸다. 69개를 잡았다. 놓친 것 가운데 동작에 관계된 것은 시험을 더해 막았다: 흰 테의 굵기와, 두 쪽의 높이가 다를 때의 도련선이다. 남은 것은 한도 상수를 1만큼 바꾸는 변이, 선의 굵기와 점선의 간격, 뜻이 같은 기본값이다.

화면용으로 줄인 그림을 만들고 고르는 모듈 셋에는 129개를 넣어 105개를 잡았고, 시험을 더해 6개를 더 막았다. 남은 18개는 상수를 1만큼 바꾸는 것이거나 결과가 같거나 한 화소만 다르다. 타원 자의 75개는 모두 잡았다.

변이 시험이 아니라 실제 편집기에서 셋을 찾아 고쳤다. 확대하면 합성 모드가 걸린 그림이 흐렸다. 확대한 뒤 그림이 하나씩 풀릴 때마다 페이지를 통째로 다시 그려서 처음 만든 판이 더 느렸다. 자의 손잡이를 누르면 획이 함께 그어졌다.

화면용 그림은 따로 맡긴 검토에서 아홉을 더 찾아 고쳤다. 시험이 모두 통과하던 것들이다. 큰 것은 넷이다: 문지르기의 두 번째 획부터 긋는 동안 보이지 않았다. 레이어 보기를 한꺼번에 내보내면 방금 켠 그림이 빠졌다. 노드가 새로 생길 때마다 그림이 잠시 비었다. 100%와 143% 사이로 확대하면 멎은 뒤에도 흐렸다. 이제 고친 자리마다 그 결함을 되살리면 실패하는 시험이 있다.

고친 것을 다시 맡겨 넷을 더 찾았다. 보정 레이어가 있는 페이지는 화면과 같은 배율로 내보낼 때 줄인 그림이 들어갔다. 화면용 그림은 자리를 꼭 채우는 크기라 선이 원본을 바로 그린 것보다 흐렸다. 그림이 많으면 조금만 옮겨도 모두 다시 풀었다. 지우개 뒤에 남은 클리핑 요소는 저마다 기준을 다시 그려서, 기준이 획 200개를 담은 폴더면 한 번 그리는 데 5초가 넘었다. 그림은 이제 자리가 있으면 가로세로 두 배로 만든다. 100%에서 선의 또렷함(이웃한 화소의 차를 제곱해 더한 값)은 원본을 바로 그린 것이 4007, 앞선 판이 3424, 두 배로 만든 것이 4333이다.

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
| 문서 도구의 `warnings`·`unsupported` 코드별 건수 | 접히기 전의 총계(`diagnosticCounts`). 텍스트 레이어가 수천 개여도 `clip-layer-text-glyphs-only×N`의 N이 50에서 포화하지 않는다 |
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

**21차 개정 뒤**(픽셀은 풀지 않음): 26개 모두 `Project.ProjectCanvas`(1)가 가리키는 캔버스를 읽었고 `clip-canvas-project-invalid`·`clip-canvas-multiple`을 포함한 진단·경고는 0건이었다(설계상 읽지 않는 항목의 `unsupported` 진단 제외).

**22차 개정 뒤**(넘기기): 텍스트 레이어 64개 가운데 61개를 합성했다. 묶음 121개 가운데 116개를 놓았고, 5개는 회전·기울기가 있어 놓지 않았다(22차의 `clip-text-image-transformed`. 23차 개정부터 놓는다). 저장된 렌더에 그림이 있는 텍스트 레이어 4개에서 합성한 불투명 픽셀 68,351개가 모두 저장된 렌더의 같은 자리·같은 색이었다(말풍선 그림은 합성에 없다). 의도된 미지원이 아닌 진단은 0건이고, 경고는 12차 개정 뒤와 같은 `clip-offscreen-external-absent` 14건(래스터 레이어)뿐이었다.

**23차 개정 뒤**(넘기기): 텍스트 레이어 64개를 모두 합성했고 묶음 121개를 모두 놓았다. 저장된 렌더와의 대조(불투명 픽셀 68,351개 모두 같음), 새 진단 0건, 경고(`clip-offscreen-external-absent` 14건)는 22차와 같다.

**23차 개정 뒤**(미리보기 대조): 저장된 렌더에 그림이 있는 레이어에는 변환이 있는 묶음이 없어, 변환이 있는 묶음 5개(파일 3개)의 글자 캐시를 23차 자리에 놓고 캔버스 미리보기(`CanvasPreview`)와 맞췄다. 캐시를 미리보기 축척으로 줄인(상자 평균) 어둡기와 미리보기의 어둡기를 정규화 상관으로 재고, 자리 둘레 ±4 미리보기 픽셀을 캔버스 1픽셀 간격으로 훑었다(일회용 스크립트, 저장소에 넣지 않음). 축척 1/2인 두 파일(같은 그림의 두 판)의 돌린 묶음 4개(−12.9°·−9.7°)는 모두 23차 자리에서 상관이 가장 높았고(1.000·0.901), 22차 규칙(변환 무시)의 자리에서는 0.196·0.216이었다. 그중 한 파일의 변환 없는 묶음 13개도 모두 오프셋 0에서 가장 높았다(대조군, 상관 중앙값 1.000). 축척 1/4.002인 파일의 기울인 묶음(가로 −27.3°, 회전 −0.3°)은 23차 자리에서 0.796, 가장 높은 곳은 (+3, +2) 캔버스 픽셀 옆의 0.940이었고, 22차 자리(76, 2픽셀 옆)에서는 0.327이었다. 같은 파일의 변환 없는 묶음 3개(22차 규칙. 저장된 렌더와 픽셀 단위로 맞은 규칙)도 가장 높은 곳이 (+2~3, +1~2) 옆이었으므로, 이 어긋남은 정수가 아닌 축척의 축소를 상자 평균으로 본 모형에서 온 것으로 본다. 미리보기 한 픽셀은 캔버스 2·4픽셀이라, 이 대조는 자리를 미리보기 한 픽셀 안에서만 확인한다.

**24차 개정 뒤**: 서식 레코드 53·55는 127묶음 모두 0이라(정렬 오프셋 없음) 넘기기 모드로 다시 읽은 결과가 23차와 같았다(텍스트 레이어 64개, 묶음 121개를 놓음, 저장된 렌더와의 대조 68,351개 같음, 새 진단 0건). 레코드 33은 0이 120, 1이 3, 16(세로쓰기)이 4묶음이었다. `TextLayerAddAttributesV01`은 20개 파일에 열이 있고 19개에 값이 있었으며, 묶음 수가 공통 칸 1 + 배열 묶음 수와 같았고 127묶음 모두 배치 레코드(42·45·49·50·53~55·58~64·66)가 본 서식과 바이트까지 같았다. 작품 정보 레이어 6개(파일 5개)는 모두 레코드 50의 글자 캐시가 있었지만 저장된 렌더가 비었고, 캐시를 레코드 42 + 레이어 오프셋에 놓고 미리보기와 맞춘 상관도 0~0.47(가장 높은 곳이 탐색 범위의 가장자리)이라 그 자리에 글자가 없었다. 25차 개정에서 더 보니 캐시의 글자는 모두 검정이었다. 한 파일의 보이는 작품 정보 레이어 둘(부모 폴더도 보임)이 놓일 자리는 미리보기에서 흰색(255, 255, 255)이었고, 다른 둘은 캔버스 밖(아래 여백. 하나는 숨김)에, 나머지 둘은 그림 위에 놓여 미리보기로는 가릴 수 없었다.

**28차 개정 뒤**(픽셀은 풀지 않음, `vectorBrushStyles` 켬): 26개 모두 읽었다. 브러시 표가 있는 17개는 관리자 행이 하나씩이었다(그 가운데 2개는 설정 사슬이 비었고 벡터 객체도 설정을 가리키지 않았다). 나머지 9개는 브러시 표가 없었고, 그 가운데 8개는 벡터 목록도 없었다. 벡터 객체가 가리킨 설정 4,741종 가운데 사슬에 든 4,738종을 실었다(사슬의 모든 행). 나머지 3종은 표에만 있어 `clip-brush-style-unresolved` 3건을 남겼고, 그 밖의 브러시 진단은 0건이었다. 실은 효과 71,070개(4,738 × 15), 실수·정수 열 값, 그래프 64개의 점과 값(151점 격자와 NaN), 기본 곡선 셋을 Python으로 따로 옮긴 R1 식과 비교해 모두 같았다(3.13절).

**29차 개정 뒤**(픽셀은 풀지 않음, `vectorBrushStyles`·`vectorPointDetails` 켬): 26개 모두 읽었고 브러시 진단은 0건이었다. 벡터 객체(머리 88 77,325개, 머리 96 256개)가 가리킨 설정 4,738종을 모두 사슬에서 찾아 실었고, 파일마다 실은 설정의 집합과 차례가 따로 만든 사슬 계산과 같았다. 설정을 가리키는 객체가 있는 15개 파일은 모두 `Canvas.BrushStyleManager`에 맞는 관리자 행이 하나였다. 28차 개정이 남긴 `clip-brush-style-unresolved` 3건은 머리 96의 +80을 브러시 설정 번호로 읽은 탓이었다: 0이 아닌 +80(파일마다 서로 다른 값 17개)은 모두 그 캔버스의 `FillStyle` 행이었다(3.9절). 실은 설정의 수 열·정수 열·둘째 설정, 효과 71,070개, 그래프 64개와 기본 곡선 셋을 Python으로 따로 옮긴 R1 식과 비교해 모두 같았다. R1에만 있는 7열은 모든 설정에서, 옛 배치의 11열은 4,670종에서, `OpacityEffector`는 5종에서 빠져 기본값이 실렸고 NULL 칸은 없었다(3.13절). 찍기 식은 점이 하나인 543획과 리본 설정의 168획(14종, 계산하지 않는 설정)을 뺀 모든 획의 구간 위 1,189,230자리에서 `clipBrushStamp`를 따로 옮긴 계산과 견줘 모두 같았다(끝나지 않는 계산과 유한하지 않은 값은 없었다). 이 자리들에는 크기가 브러시 크기 × 폭 배율과 다른 경우 1,093,496, 회전이 0이 아닌 경우 1,113,174, 난수를 쓴 경우 561,552, 크기 하한에 걸린 경우(브러시 크기 × 폭 배율 < 1) 79,561, `directSize` 26,438이 들었다. 저장된 찍기 상태와도 맞았다. 끝 모양 그림 설정 가운데 끝 모양 고르기가 난수를 쓰지 않고 찍기마다 난수를 한 번 쓰는 설정(182종)에서, 찍기가 있는 구간 161,814개 모두 두 끝 점의 난수 상태(+80) 사이 걸음 수가 찍은 횟수(+84 카운터의 차이)와 같았다. 난수를 쓰지 않는 설정(4,446종)의 구간 313,839개 가운데 313,835개는 난수 상태가 그대로였다(나머지 4개는 두 상태가 2^20걸음 넘게 떨어져 있었고 따라가지 않았다). 다음 점의 첫 찍기 자리(+76)는 간격이 구간 내내 같은 34,511구간에서 모두 그 간격보다 작았다(최대 0.9999995배). 간격이 바뀌는 560,104구간에서는 구간의 세 자리에서 잰 간격 가운데 가장 큰 값의 1.02배를 넘은 것이 624구간(최대 1.264배)이었다(간격이 구간 안에서 바뀌므로 이 값은 상한이 아니다).

**30차 개정 뒤**(픽셀은 풀지 않음, `vectorPointDetails` 켬): 26개 모두 읽었고 벡터 진단은 0건이었다. 레이어 3,297개 가운데 288개가 `vector`를 가졌다(벡터 215, 텍스트 52, 컷 틀 폴더 21. 텍스트 레이어 12개는 벡터 관리자가 없다). 목록은 284개(획 211, 말풍선 73), 객체는 77,581개, 점은 677,292개다. DB와 외부 청크를 Python으로 따로 읽어 레이어마다의 `vectorType`·길·목록 번호와 종류, 객체마다의 칸 전부, 점의 바이트(구간 사각형과 나머지 칸 포함, SHA-256)를 견줬고 어긋난 것은 0건이었다. 29차 개정과 달라진 결과는 획의 `closed` 451개(3.9절)와 컷 틀을 가리는 규칙이다: R0의 컷 틀 42개 가운데 8개는 플래그가 0x1410이라 값이 0x410인지만 보던 앱의 변환기가 말풍선으로 다뤘다. R0에는 공통 머리 76, 채움 목록, 칸에 바로 든 데이터, 옛 목록 열이 없어 이 넷은 합성 시험으로만 확인했다.

**31차 개정 뒤**(2026-12-23, 픽셀은 풀지 않음, `vectorPointDetails` 켬): 30차 개정의 검사를 다시 돌렸다. 레이어 3,297개의 벡터 목록과 객체 77,581개, 점 677,292개를 Python으로 따로 읽은 것과 견줬고 어긋난 것은 0건이었다.

**32차 개정 뒤**(픽셀은 풀지 않음): 효과 설정을 읽은 레이어 15개의 톤은 모두 꺼져 있고, 노이즈의 크기 30, 늘이는 정도 0, 계산 번호 200이었다. 격자의 이동은 8개가 (0, 0)이고 7개는 0이 아닌 값 네 가지였다(3.21절). 효과의 진단은 0건이었다.

**37차 개정 뒤**: `.cmc` 셋을 읽어 쪽 여섯의 차례와 파일이 모두 맞았고 알림은 0건이었다(3.26절). 벡터 목록이 비어 있는 레이어가 여섯 있었고, 앱은 그 가운데 넷을 "읽지 못했다"고 알리고 있어 빈 레이어라고 바로잡았다.

**38차 개정 뒤**: 자를 지닌 레이어 30개에서 자 32개를 모두 읽었고 진단은 0건이었다(3.27절).

**39차 개정 뒤**: 7개 파일에서 보이는 재단 설정을 읽었고 손상 알림은 0건이었다(3.28절). 자 32개의 눈높이 각도는 38차 개정과 같다. `LayerMasking`의 비트 0은 마스크 164개 모두에서 `mask.defaultValue`와 같은 뜻이었고, 이 값을 거꾸로 두면 미리보기와의 평균 차가 7.06에서 64.03으로 커졌다(값에 따라 결과가 갈리는 화소 814만 개).

### 7.2 쪽 그림의 대조 (31차 개정, R0)

31차 개정은 가져온 결과를 앱의 변환기로 Studio 요소로 바꾸고, 그 요소를 그린 쪽을 CSP가 저장한 미리보기(`CanvasPreview`)와 견주었다. 그린 것은 이 환경의 Chromium이고, 일회용 스크립트(저장소에 없다)가 요소를 앱과 같은 순서와 합성 모드로 그렸다. 화소마다 세 채널의 차이 가운데 가장 큰 것을 재서, 그 평균(0~255)과 48을 넘는 화소의 비율을 적었다. 쪽 번호는 대조 목록에서의 차례다.

| 쪽 | 무엇이 든 파일인가 | 400px 폭에서 견준 값의 변화 |
| --- | --- | --- |
| 1 | 말풍선·글자, 리본 획 71개, 연필 획 | 22.24 / 13.50% → 12.22 / 7.40%(말풍선·글자) → 8.20 / 4.48%(리본) → 8.15 / 4.44%(질감) → 8.01 / 4.32%(테두리) → 7.79 / 4.08%(합성 폴더) → 7.76 / 4.07%(합성 모드) |
| 2 | 말풍선·글자, 리본 획 14개, 연필 획 | 24.85 / 16.24% → 9.90 / 5.45% → 7.81 / 4.14% → 7.78 / 4.09% → 7.75 / 4.06%(테두리) → 7.66 / 3.97%(합성 폴더) |
| 6 | 가로로 되풀이하는 이미지 소재, 애니메이션 | 4.98 / 2.37% → 0.69 / 0.00% |
| 7 | 애니메이션 셀, 겹친 폴더와 클리핑 | 127.69 / 64.19% → 13.31 / 10.56% → 8.11 / 3.80%(폴더의 불투명도와 모드) → 1.10 / 0.00%(마지막 판) |
| 12 | 획 14,335개, 애니메이션 | 1.14 / 0.00% |
| 14 | 모노크롬 원고, 컷 틀, 획 8,687개 | 32.91 / 22.12% → 24.83 / 13.00%(마스크와 클리핑) → 15.04 / 4.78%(이미지 소재) → 12.71 / 1.84%(획의 굵기) → 9.64 / 0.71%(보정) → 3.79 / 0.00%(합성 폴더) |
| 20 | 채움 레이어 24개, 이미지 소재 5개, 테두리 효과 | 195.45 / 85.75% → 7.42 / 3.32%(채움) → 5.23 / 1.97%(소재) → 4.79 / 1.82%(클리핑 묶음) → 3.04 / 0.36%(테두리) → 2.68 / 0.11%(합성 폴더) |
| 21 | 애니메이션, 레이어 컬러, 발광 합성 | 34.89 / 26.59% → 13.12 / 5.48% → 9.59 / 3.60%(레이어 컬러) → 1.29 / 0.00%(마지막 판) |

이 값에는 쪽을 줄이면서 생긴 잡음이 들어 있다. 원래 캔버스 크기로 그려 화소마다 견주면 다음과 같다: 22번 0.007 / 0.000%, 6번 0.489 / 0.117%, 12번 0.432 / 0.002%, 21번 2.788 → 0.856 / 0.000%, 5번 3.936 → 2.280 → 0.734 / 0.000%(합성 모드), 23번 8.544 → 1.904 / 0.000%(색조 보정), 26번 10.666 → 1.358 / 0.000%(색조 보정과 합성 모드), 9번 1.717 / 0.048%.

**색조 보정.** 보정이 있는 쪽을 셋으로 그려 견주었다(400px 폭). 보정은 앱의 실행기로 걸었다.

| 쪽 | 보정 | 보정 없이 | 고치기 전의 변환 | 고친 변환 |
| --- | --- | --- | --- | --- |
| 8 | 레벨(컷 틀 폴더 안) | 7.32 / 0.01% | 7.28 / 0.01% | 2.44 / 0.01% |
| 9 | 레벨(컷 틀 폴더 안) | 8.56 / 0.01% | 8.60 / 0.01% | 3.27 / 0.00% |
| 14 | 클리핑한 색상·채도·명도 | 12.73 / 1.84% | 9.71 / 0.71% | 9.64 / 0.71% |
| 23 | 컬러 밸런스, 색상·채도·명도 넷, 톤 커브(통과 폴더 안) | 10.10 / 0.33% | 13.35 / 0.88% | 4.02 / 0.30% |
| 24 | 톤 커브 | 7.80 / 0.00% | 6.16 / 0.07% | 2.55 / 0.04% |
| 25 | 색상·채도·명도 0/0/0(통과 폴더 안) | 1.19 / 0.00% | 10.63 / 0.42% | 1.19 / 0.00% |
| 26 | 컬러 밸런스(통과 폴더 안) | 10.54 / 0.11% | 68.63 / 59.00% | 8.12 / 0.00% |

고치기 전의 변환은 통과 폴더 안의 보정을 그룹 안에 두었다. Studio는 그런 보정과 그 아래 요소를 따로 합치므로, 요소의 합성 모드가 바탕에 닿지 못해 쪽이 크게 달라졌다(26번). 값도 레벨은 반대쪽으로, 컬러 밸런스는 부호가 뒤집혀 옮겨졌다.

**남은 차이.**

- 1·2번: 이 환경에 없는 글꼴. 가장 많이 다른 구역 넷을 눈으로 보아 다른 것이 글꼴뿐임을 확인했다.

**클리핑 묶음.** 묶음을 합치는 방식을 바꾼 뒤 결과가 달라진 화소만 모아(800px 폭) 미리보기와의 평균 차를 쟀다: 20번 22,824화소 25.45 → 9.08, 26번 6,440화소 11.52 → 4.42, 15번 15,797화소 15.54 → 13.55, 19번 16,138화소 15.80 → 13.84. 14번과 18번은 17.3 → 19.4, 17.3 → 19.2로 조금 나빠 보이지만, 레이어를 저마다 줄인 뒤 합성하는 대조 방식 탓이다. 원래 해상도의 창 셋에서 견주면 두 방식이 다른 화소는 27개뿐이고 새 방식이 가깝다(11.81 → 7.47).

**합성 폴더.** 변환기만 바꾼 앞뒤의 쪽을 같은 도구로 그려 견주었다(800px로 그려 400px에서 견줌). 이때 대조 도구도 앱의 폴더 규칙을 따르게 고쳐서, 같은 변환기의 값이 위의 표와 최대 0.4 다르다.

| 쪽 | 앞 | 뒤 | 결과가 달라진 화소(800px)와 미리보기의 평균 차 |
| --- | --- | --- | --- |
| 1 | 8.02 / 4.32% | 7.79 / 4.08% | 275,946개, 36.45 → 30.06 |
| 2 | 7.75 / 4.06% | 7.66 / 3.97% | 60,850개, 37.77 → 31.67 |
| 14 | 9.86 / 0.75% | 3.79 / 0.00% | 360,841개, 17.36 → 6.65 |
| 15 | 7.68 / 0.35% | 3.68 / 0.00% | 249,940개, 15.99 → 6.07 |
| 18 | 10.54 / 1.02% | 4.06 / 0.00% | 368,414개, 18.26 → 7.27 |
| 19 | 8.16 / 0.47% | 3.94 / 0.01% | 254,254개, 16.72 → 6.94 |
| 20 | 3.04 / 0.36% | 2.68 / 0.11% | 5,630개, 65.23 → 11.05 |

14~19번은 폴더로 묶인 선화에 클리핑한 색이다. 앞선 판은 색을 선 위에 따로 얹어 선이 진했다(14번에서 평균 −16.0단계, 뒤에는 +0.1단계). 20번은 곱하기 폴더에 클리핑한 흰 래스터가 나타났다. 7·8·21번도 조금 나아졌고(달라진 화소 1,500개 아래), 합성 폴더가 생기지 않은 아홉 쪽과 9번은 화소까지 그대로다.

**합성 모드.** Canvas에 없는 모드를 화면이 직접 섞게 하고, 변환기가 가까운 모드 대신 같은 모드를 적게 한 앞뒤를 견주었다(800px로 그려 400px에서 견줌). 그런 모드가 있는 다섯 쪽이다.

| 쪽 | 모드 | 앞 | 뒤 | 결과가 달라진 화소(800px)와 미리보기의 평균 차 |
| --- | --- | --- | --- | --- |
| 1 | 더하기 1 | 7.79 / 4.08% | 7.76 / 4.07% | 68,787개, 14.25 → 10.15 |
| 5 | 더하기 6, 선형 번 2 | 2.94 / 0.00% | 1.98 / 0.00% | 251,079개, 4.46 → 2.79 |
| 9 | 핀 라이트 1 | 3.28 / 0.00% | 3.20 / 0.00% | 9,324개, 14.35 → 7.89 |
| 23 | 나누기 1 | 3.96 / 0.30% | 4.01 / 0.30% | 165,771개, 9.09 → 9.35 |
| 26 | 더하기 7 | 8.09 / 0.00% | 2.10 / 0.00% | 303,264개, 11.07 → 2.17 |

23번의 나누기는 앞선 판도 색을 뒤집은 색상 닷지로 같은 식을 썼다. 반올림이 달라져 화소마다 3단계 안에서 바뀌었을 뿐이다.

**용지.** 위의 값들은 흰 용지를 바탕에 깔고 그 위에 섞어 그린 것이다. Studio의 화면은 페이지의 배경을 요소와 따로 그리므로, 용지를 가져오지 않던 앞선 판은 화면에서 이 값보다 나빴다. 배경을 따로 까는 화면의 방식으로 앞뒤를 그려 견주었다(800px로 그려 400px에서 견줌). 용지의 사각형을 놓게 된 여덟 쪽이다.

| 쪽 | 용지와 섞이는 것 | 앞 | 뒤 |
| --- | --- | --- | --- |
| 5 | 더하기 6, 선형 번 2 따위. 용지가 옅은 회색이다 | 2.00 / 0.00% | 1.98 / 0.00% |
| 14 | 오버레이 1, 더하기(발광) 3 | 3.78 / 0.01% | 3.79 / 0.00% |
| 15 | 오버레이 3, 더하기(발광) 4 | 12.21 / 13.06% | 3.68 / 0.00% |
| 18 | 오버레이 1, 더하기(발광) 3 | 4.05 / 0.01% | 4.06 / 0.00% |
| 19 | 오버레이 3, 더하기(발광) 4 | 12.48 / 13.10% | 3.94 / 0.01% |
| 23 | 나누기 1, 스크린 1 | 4.01 / 0.30% | 4.01 / 0.30% |
| 24 | 스크린 3, 오버레이 1 | 2.95 / 0.06% | 2.92 / 0.00% |
| 26 | 스크린 6, 더하기 5 따위 | 2.10 / 0.00% | 2.11 / 0.00% |

15번과 19번에서 결과가 달라진 화소는 쪽의 16.6%이고, 거기서 미리보기와의 평균 차는 26.07 → 1.65, 26.19 → 1.84다. 14번과 18번은 달라진 화소가 0.6%이고 평균 차는 15.45 → 15.07, 15.52 → 14.79다. 5·23·24·26번에서 달라진 화소는 쪽의 맨 끝 한 줄뿐이다.

나머지 열두 쪽에서는 용지가 희고 섞이는 것이 없거나(열한 쪽) 용지가 없어(21번), 요소와 그룹이 앞선 판과 그대로 같다.

**획 칠하기(36차 개정).** 질감과 부드러운 끝을 쓰는 획을 선 대신 칠한 이미지로 옮긴 앞뒤를 견주었다. 쪽 전체는 800px에서, 결과가 달라진 화소는 앞뒤를 400px로 줄여 쟀다.

| 쪽 | 칠한 획 | 쪽 전체의 앞 → 뒤 | 결과가 달라진 화소(400px)와 미리보기의 평균 차 | 요소 |
| --- | --- | --- | --- | --- |
| 1 | 연필 8,024 | 7.76 / 4.07% → 7.65 / 3.95% | 99,193개, 28.09 → 25.75 | 1,609 → 140 |
| 2 | 연필 1,430 | 7.66 / 3.97% → 7.58 / 3.88% | 32,477개, 27.36 → 24.65 | 356 → 46 |
| 9 | 980(질감이 있는 지우개까지) | 3.20 / 0.00% → 3.13 / 0.00% | 12,528개, 9.34 → 7.98 | 237 → 189 |
| 12 | 13,235(모두 숨은 셀) | 1.14 / 0.00% → 1.14 / 0.00% | 없음 | 1,275 → 90 |

1번과 2번의 미리보기는 쪽의 절반 크기라 연필의 결이 대부분 흐려져 있다. 그래서 남은 차이는 주로 미리보기가 흐린 데서 온다. 레이어를 하나씩 떼어 같은 방법으로 줄이면 3.25절의 표처럼 거의 같다. 8번은 두 획만 바뀌어 값이 그대로이고, 6·14·15·20번은 칠할 획이 없어 앞선 판과 같다. 변환 시간은 1번이 6.3초에서 2.7초, 2번이 1.1초에서 0.7초로 줄고 12번이 7.9초에서 8.8초로 늘었다(Node 24, 이 작업의 컨테이너).

**저장.** 획·글자·채움이 있는 쪽들을 프로젝트 파일의 검사와 실시간 공동 작업의 요소·그룹 검사에 넣었다. 획을 묶기 전에는 요소가 13,821개인 쪽이 저장되지 않았다. 합성 폴더까지 넣은 마지막 판으로 다시 검사했을 때 2번의 글자 하나가 걸렸다. 테두리를 옮기며 적은 `paintOrder`를 실시간 공동 작업이 받지 않아서인데, 기본값과 뜻이 같아 적지 않게 고쳤다. 그 뒤 실시간 공동 작업도 외곽선의 순서와 구간 서식을 받게 했다. 고친 뒤에는 스무 쪽을 앱의 가져오기로 새 페이지에 놓고(용지의 색과 사각형까지) 다시 검사했다: 프로젝트 파일로 저장해 되읽은 요소와 배경이 같고, 실시간 문서에 적은 것을 서버의 형식 검사가 모두 받는다. 실시간 문서의 크기는 획이 많은 1번과 12번이 6.7MiB로 가장 크다(한도 16MiB).

**실제 앱.** 2번 파일을 Chromium의 개발 빌드에서 메뉴로 가져와 확인했다. 말풍선·꼬리·줄의 자리와 기울어진 글자가 미리보기와 같고, 다른 것은 글꼴이다. 가져온 뒤 약 100초 동안 편집기가 바쁘다(가장 긴 작업 4.5~5.3초, 소프트웨어 렌더링 환경). 클리핑 묶음은 다섯 가지 배치를 열어 14곳의 색이 식으로 계산한 값과 2단계 안에서 같음을 확인했다. 합성 폴더는 여덟 가지 배치를 열어 28곳의 색이 1단계 안에서 같음을 확인했다. 그룹을 끌어 옮기는 동안에도 옮긴 뒤에도 한 장으로 남고, 레이어 패널에서 폴더의 불투명도와 합성 모드를 바꾸고 통과로 돌렸다가 되돌릴 수 있었다. 20번 파일도 메뉴로 가져와 앱이 그린 쪽(폭 720px)을 400px로 줄여 견주었다: 3.60 / 0.38%로, 위의 대조 도구로 그린 값(2.68 / 0.11%)과 비슷하다. 용지의 사각형이 놓이는 19번 파일도 메뉴로 가져와 같은 방법으로 견주었다: 3.60 / 0.01%로, 대조 도구의 값(3.94 / 0.01%)과 비슷하다. Canvas에 없는 합성 모드는 색 56점이 식으로 계산한 값과 1단계 안에서 같고, 끄는 동안의 미리보기와 실행취소도 맞음을 확인했다. 리본 획과 질감은 앱에서 따로 확인하지 않았다.

---

## 8. 알려진 한계와 하지 않은 것

- **미해결**(3·4절): `BlockStatus`의 정확한 뜻(12차 개정, 3.6절. 19차 개정: 픽셀과 무관한 블록의 편집·캐시 상태로 보인다), 외부 청크 없는 오프스크린의 그룹 캐시 예외(S2가 옮긴 보고. 20차 개정: R1의 이름 표에 그런 함수가 없다, 4절), 텍스트 레이어의 저장 픽셀(S1 03·06은 있으면 쓰라고, S2 §2.3은 측정한 파일에 없었다고 적었다. 4절. 19차 개정 R0: 텍스트 레이어 70개 가운데 66개는 렌더 오프스크린의 데이터가 없었고 4개만 있었다). 앞선 판이 여기 둔 "텍스트·벡터 레이어의 저장 픽셀(S1과 S2가 어긋남)" 가운데 벡터 쪽은 귀속 오류라서 지웠다(3.3절). 19차 개정에서 `LayerVisibility` 비트 2(자 표시), `LayerLock` 비트 0·4·5·6(비트 5·6은 15차 개정의 추정과 반대), 용지 레이어의 `MonochromeFillInfo`(채움 색과 용지용 표지), NULL 단위·해상도(CSP의 생성자 값 픽셀·72 dpi)를 R1로 확정했다(3.2·3.3·3.6·3.11절). 벡터 점 104·120바이트의 뒤쪽은 18차 개정에서 베지에 조종점으로 확정했다(3.9절). `Canvas` 행이 둘 이상인 파일은 21차 개정에서 CSP처럼 `Project.ProjectCanvas`가 가리키는 행을 읽게 했다(3.2절. 앞선 판은 `Project`를 읽지 않고 `MainId`가 가장 작은 행을 썼다).
- **읽지 않는 것**: 16비트·CMYK·실수 오프스크린, 표현색 규칙에 맞지 않는 알파 한 평면 렌더 오프스크린, 텍스트·벡터·채움 레이어의 저장 픽셀(3.3절 정책), 글자 조판(CSP가 그려 둔 글자 이미지는 22차 개정부터, 회전·기울기·뒤집기가 있는 묶음은 23차, 정렬 오프셋이 있는 묶음은 24차 개정부터 놓는다. 글자 뒤 배경은 놓지 않는다), 뜻을 모르는 서식 레코드의 내용(ID와 길이만 남긴다), 3D의 편집 정보, 색조 보정의 적용(설정 값은 13차 개정부터 `parameters`로 싣고, 2값 트레이스는 15차 개정부터 싣는다. 31차 개정부터 식을 함께 싣고 앱이 건다, 3.10절. 레벨·커브의 4~31번 기록은 RGB 적용에 쓰지 않는다), 컷 틀 폴더의 마스크(칸 모양은 `vector`로 읽는다), 현재 프레임 밖의 애니메이션, 애니메이션용 재단 틀(3.28절), 작품 파일 안에 든 캔버스(3.26절), 썸네일, 레이어 효과의 적용(테두리는 31차 개정부터 식을 함께 싣고 앱이 두른다, 3.11절)과 테두리·톤 밖 효과의 설정 값(톤의 뜻 모를 칸 포함), 타임랩스 같은 부속 정보, 마스크의 적용.
- **31차 개정에서 남은 것**(3.14~3.20·5.5·7.2절):
  - R0에 예가 없어 R1과 합성 시험으로만 확인한 규칙: 레이어 효과의 톤(칸을 되풀이하는 망점은 S1의 측정과도 견줬다, 3.21절), 수채 경계(3.22절), 오버레이 텍스처(3.23절), 선 추출(3.24절), 꺼진 타임라인, 회전한 키프레임, 키프레임이 걸린 마스크, 숨은 기준과 클리핑된 셀, 색조 보정·통과 폴더·선택 영역·보이스 레이어 위의 클리핑, 밑그림 레이어, 색이 걸린 통과 폴더, 원·타원·되풀이 그라데이션, 돌린 소재와 원근·되접기·뒤집기, 닫힌 리본과 차례 방식 1·2·4·5, 질감의 여덟 모드와 농도 강조, 밝기·대비·포스터화·2값화·그라데이션 맵·그레이스케일·계조 반전과 밝기를 유지하지 않는 컬러 밸런스, 자기 색·글자 간격·루비·오른쪽 정렬·글자 테두리, 불투명도를 따르는 테두리 효과와 마스크로 자른 뒤 두르는 테두리 효과, 폴더에 클리핑한 보정.
  - 옮기지 않은 그리기: 메시·퍼펫 변형, 리본의 모서리 연장과 질감, 글자 테두리의 자리, 글자·폴더에 건 레이어 효과(톤, 수채 경계, 오버레이 텍스처, 글자의 선 추출), 선 추출의 다듬기, 브러시의 수채 경계(3.22절), 톤 가운데 그림으로 된 망점과 글자·폴더에 건 톤과 줄여 볼 때의 회색(3.21절), 2D 카메라, 라이트 테이블.
  - 앱에서 다르게 보이는 것: 발광 닷지가 걸린 획·도형·폴더와 클리핑의 기준(색상 닷지로 바꾼다), 합성 폴더 안의 반투명한 자리에 얹는 발광 닷지(어림이다), 어두운 바탕의 하드 믹스(문턱이 1/255 다르다), 8겹보다 깊은 폴더(한 장으로 합치지 못한다), 폴더의 마스크가 옅은 곳에서 겹친 요소(마스크를 요소마다 건다), 지금 페이지에 얹은 원고의 용지(가져오지 않아 합성 모드가 원래 페이지의 요소에만 걸린다)와 자, 재단선(가져오지 않는다), 자가 듣는 범위(페이지 전체에 듣는다), 키프레임이 걸린 벡터·글자·채움(변환을 알리기만 한다), 묶은 획(하나씩 고칠 수 없다), 합성 모드가 걸린 레이어의 테두리가 그림과 겹친 곳. SVG 내보내기와 쪽 썸네일은 클리핑을 적용하지 않는다.
- **기본값으로 읽는 것**: 안전 정수 범위를 벗어나거나 정수가 아닌 정수 열 값(좌표 포함)은 "값 없음"으로 보고 0 같은 기본값을 쓴다. 8차 개정부터는 열마다 세어 `clip-layer-value-invalid`로 알린다(그 전에는 좌표가 뭉개져도 진단이 남지 않았다). 정상 파일에서는 일어나지 않을 것으로 보지만 실파일로 확인하지 못했다. `LayerVisibility`가 NULL이거나 열이 없으면 보임(1)으로 읽고 `clip-layer-visibility-missing`으로 알린다. S1 02는 참/거짓 값의 NULL을 0과 같다고 적었지만, 17차 개정에서 R1로 CSP가 NULL 칸을 읽지 않고 레이어의 기본값(표시 1, 불투명도 256, 나머지 0)을 둔다는 것을 확인했다(3.3절). 열이 아예 없을 때도 CSP는 그 열을 NULL로 더해 같은 기본값이 남는다(20차 개정, 3.3절).
- **CPU**: 작업량 누계 기본값 4 GiB는 적대적 입력이 이 환경에서 약 40~60초의 CPU를 쓰게 할 수 있다(5.3절 실측: 허프만 부호화 블록 약 39~47초, 15비트 표를 가득 채운 DEFLATE 블록 약 50~57초. 대부분 해제와 복사). 이벤트 루프 양보와 중단 신호 확인은 유지되지만 확인 간격은 데이터 블록 64개(또는 오프스크린 하나)라서 최악의 블록(31~36 ms)이 이어지면 약 2.2초(64 × 35 ms, 계산값)가 걸릴 수 있다. 앱은 작업자에서 시간 제한과 함께 쓰고 필요하면 `maxWorkBytes`를 낮춘다(작업량 1 GiB가 최악 약 10~14초에 해당).
- **판독기의 엔진 메모리**: `limit`이 막는 것은 JS 힙뿐이다(5.2절). 큰 셀이 엔진 메모리에 올라오는 것은 판독기가 막아야 하며 이 저장소의 테스트용 판독기는 막지 않는다. 레이어 이름·UUID 열은 자르기 전에 최악 약 330 MB가 일시적으로 올라올 수 있다(5.3절. 다섯째 판까지는 TEXT를 16,384바이트까지 받아 약 1.3 GB였다). 텍스트 배열 칸(1 MiB + 1까지 요청)도 같은 방식으로 자른다.
- **글자 묶음·벡터 목록의 메모리와 CPU**(7차 개정, 독립 검토 뒤 고침): 두 결과는 디코드 예산 밖이고 고정 한도만 받는다. 초안에 없던 문서 전체의 객체 수·묶음 수 상한을 두고, 같은 외부 블록은 한 번만 풀며, 목록마다 양보하도록 고쳤다(5.3절). 남은 것: 상한을 함께 채운 최악 벡터 약 440 MB(30차 개정의 측정은 88바이트 점 417 MiB, 조종점이 있는 120바이트 점 595 MiB. 점의 나머지 칸을 요청하면 894·1,072 MiB)·텍스트 약 170 MB(5.3절, 벡터는 객체마다 타입 배열 넷, 조종점이 있으면 다섯, 나머지 칸을 요청하면 넷이 더), 목록 하나를 푸는 동안의 무양보, 래스터 연결 조회의 중복 `MainId` 재질의(5.2절).
- **브러시 설정에서 따라가지 않은 것**(28차 개정, 29차 개정, 3.13절):
  - (29차 개정에서 확인) 효과 BLOB이 칸 도중에 끝날 때: CSP는 예외를 던져 브러시 관리자 읽기 전체를 끝낸다. 판독기는 그 칸만 null로 두고 경고한다. 그 예외를 CSP가 어디에서 받고 문서를 계속 여는지는 따라가지 않았다.
  - (29차 개정에서 해결) 관리자 행을 고르는 규칙, 회전 효과가 더하는 두 입력과 비트 0x80, NULL 칸과 없는 열의 생성자 기본값, 크기에 점의 폭 배율을 곱한 뒤의 하한. 회전 효과의 비트 0x2·0x4·0x8을 시험하는 명령은 찾지 못했다.
  - CSP와 일부러 다르게 둔 것: 되돌아오는 사슬과 행 수 한도(CSP는 끝나지 않는다), 수가 아닌 칸과 실수 열의 무한대(CSP는 SQLite의 변환 규칙으로 읽고 그대로 쓴다), 관리자 행이 없을 때의 벡터 목록(CSP는 읽지 않는다), 효과 칸 하나가 끊긴 설정(CSP는 관리자 읽기를 끝낸다). 진단 글에 판독기의 규칙이라고 적는다.
  - 3.13절 표에 적지 않은 열의 뜻과 계산(색 효과, 스프레이, 수채 경계, 색 섞기). 값만 싣는다.
  - 고정 스프레이(`BrushFixedSpray`)는 읽지 않는다. (31차 개정에서 해결) 끝 모양 표와 그림(3.19절), 종이 질감(3.20절), 채움 설정(3.9절).
  - (36차 개정에서 해결) 찍기를 하나씩 놓아 화소를 칠하는 일: 3.25절. 분사, 이중 브러시, 구간마다 적어도 한 번 찍는 설정, 색 효과와 색 섞기, 브러시의 수채 경계는 옮기지 않았다.
- **벡터 목록에서 남은 것**(29·30차 개정의 R1에서 드러났고 옮기지 않은 것):
  - (30차 개정에서 해결) 객체 머리의 판: 공통 머리 76(CSP 5.1.5)과 72, 종류별 칸, 닫힘 비트, 목록을 찾는 길(3.9절). 공통 머리 76은 R1과 합성 시험으로만 확인했다(R0에는 그런 파일이 없다).
  - (31차 개정에서 해결) 채움 설정 표, 끝 모양 표와 고르기, 뾰족한 끝과 모서리 연장의 식, 리본.
  - 스프레이(`BrushFixedSpray`)와 색 효과. 굳은 펜의 외곽선 경로는 36차 개정에서 조건과 채우는 규칙만 옮겼고, 둘레는 폭 있는 선으로 대신한다(3.25절).
  - 도형 자의 벡터 목록: `Layer.RulerVectorIndex`도 `VectorObjectList`의 행을 가리킨다(특수 자는 38차 개정이 읽는다, 3.27절). 읽지 않고 알리지도 않는다(R0에는 없다). 그 행의 `LayerId`로 레이어를 벡터로 판정할 수는 있고, 그 레이어에 벡터 관리자가 없으면 `clip-vector-type-missing`이 남는다.
  - CSP와 다르게 둔 것: 브러시 관리자가 없는 캔버스의 벡터 목록도 읽는다(CSP는 읽지 않는다). 불러오지 못한 외부 블록은 알리고 계속 읽는다(CSP는 문서 열기를 멈춘다). 칸이 겹치는 머리에서 멈춘다(CSP는 겹쳐 읽는다).
  - 확인하지 못한 것: 객체 플래그 0x2000과 말풍선 플래그 0x20의 뜻, `VectorNormalType` 0과 2의 차이, 글자로 저장된 목록 데이터 칸을 CSP가 받는 방식.
- **환원이 아닌 것**: `pixels`는 레이어 자체의 직선 알파 RGBA8이고 마스크·클리핑·불투명도·합성 모드는 적용하지 않는다.
- **쓰기**: 하지 않는다. `encodeClipContainer` 등은 합성 테스트 픽스처용이며 CSP가 여는 파일을 만든다고 보증하지 않는다.
- **앱 연결**: 2026-12-01부터 앱의 `.clip` 가져오기(`apps/web/src/domains/creator/workspace/clip-interchange.ts`)가 `importChunkedSqliteDocument`를 부른다. 판독기는 sqlite-wasm으로 만든 `clip-sqlite-reader.ts`이고, 한도·중단 신호·`pixelSink`를 넘기고, 31차 개정부터 `vectorPointDetails`·`vectorBrushStyles`·`vectorFillStyles`·`vectorBrushPictures`를, 38차 개정부터 `specialRulers`를, 39차 개정부터 `printFrames`를 켠다(5.5절). 같은 패키지의 다른 팀 모듈 `clip-vector-layer.ts`는 앱의 등록표가 이름으로 올려 두었다(아래 항목). 운영 배포는 `AGENTS.md` 8절과 `DEPLOY.md`의 정책을 따른다.
- **다른 팀 모듈 `clip-vector-layer.ts`**(7차 개정에서 대조): 이 모듈의 `.clip` 벡터·스크린톤 복원은 공개 명세에 없는 표와 형식을 읽는다. `VectorNormal` 표와 그 셀 안의 인라인 획 BLOB(`TSV4` 형식과 "레거시 빅엔디언" 형식)은 S1·S2 어디에도 없고, 명세에서 벡터 목록은 `VectorObjectList.VectorData`가 가리키는 외부 청크다(S1 05, 3.9절). 스크린톤 복원이 읽는 `LayerUseEffect`·`LayerTone*` 열도 명세에 없다(S1의 레이어 효과는 `LayerEffectAttached`·`LayerEffectInfo`다). 분석 에이전트의 일회용 스크립트로 명세 배치의 객체(머리 88, 점 88바이트)를 넣어 보니 앞에 8바이트 길이가 있을 때는 획 0개, 없을 때는 뜻 없는 값의 획 1개를 경고와 함께 돌려줬다. 7차 개정은 이 사실을 모듈의 주석과 `@deprecated`로 밝혔고 동작은 바꾸지 않았다. 앱 쪽에서는 지연 로딩 등록표(`apps/web/src/domains/creator/studio-cuttoon-editor/studio-ecosystem-lazy-registry.ts`)가 내보내기 이름 `parseClipVectorStrokeBlob`로 올려 두었을 뿐이다. 명세에 기반한 판독은 `ClipLayer.vector`다(30차 개정이 읽는 칸에 바로 든 목록 데이터도 3.9절의 객체 배치이고, 이 모듈의 형식이 아니다). 모듈을 고치거나 등록을 내리는 결정은 그 모듈을 맡은 쪽의 일이다.
- **옮기지 않은 자**(38·39차 개정, 3.27절): 대칭 자(Studio의 대칭은 페이지에 저장되지 않는다), 가이드, 곡선을 따르는 자의 점, 어안 왜곡, 도형 자, 자가 듣는 범위. CSP가 자를 여럿 켰을 때 어느 자에 먼저 붙는지, 타원인 동심원자에서 획을 타원의 어느 자리에 붙이는지는 따라가지 않았다.
- **실파일(R0)에서 드러나 미룬 것**(9차 개정. 7.1절):
  - (11차 개정에서 해결) 디코드 예산: 레이어를 하나씩 넘기는 `pixelSink`(5.4절)로 R0 26개를 모두 읽는다. 넘겨받는 함수 없이 결과 하나에 모든 픽셀을 담는 길은 앞선 판처럼 1 GiB에서 멈춘다(의도한 상한). 앱 연결 때 넘겨받는 쪽(타일 저장소·작업자로 넘기기)을 정한다.
  - (10차 개정에서 해결) 알파 한 평면인 렌더 오프스크린(R0 15건): 표현색 규칙으로 읽는다(3.6절). 규칙은 R0 실측이고 CSP의 그리기 코드로 확인하지는 않았다.
  - (10차 개정에서 해결) 애니메이션 키프레임 레이어(R0 2개): `keyframe`으로 판정해 렌더 캐시를 읽는다(3.3절). 키프레임 자체(변형 전 픽셀과 현재 프레임의 값)는 31차 개정이 읽는다(3.14절).
- **명세 원문 대조에서 나왔지만 미룬 것**(2026-11-29, 분석 여덟 갈래의 제안. 이유는 한 줄씩):
  - (37차 개정에서 해결) `.cmc` 작품 판독기(쪽 순서·작품 설정): 3.26절. 작품 이름·화수·쪽 번호 글자(`ComicStory*`)와 새 쪽의 기본값(`DefaultPage*`)은 읽지 않는다.
  - (31차 개정에서 해결) 컷 틀 폴더의 칸: 앱의 변환기가 칸 모양을 내용을 자르는 컷으로 만든다(5.5절).
  - (22차 개정에서 해결) 텍스트 렌더 이미지 붙이기(서식 레코드 50 + 레코드 42 + 말풍선 중심): R1(CSP의 텍스트·말풍선 그리기 함수)과 R0(저장된 렌더 4개와 픽셀 대조)로 S1의 규칙을 확정하고 `pixels`로 합성한다(3.8절). 남은 것: 글자 뒤 배경(레코드 54, R0는 모두 꺼짐). R1로 본 그리기(25차 개정): 묶음 그리기는 레코드 54의 표지가 0이 아니면 캐시를 놓기 전에 CSP 내부 함수로 틀(레코드 42 크기)을 CSP 내부 함수로 옮긴 평행사변형(꼭짓점 셋)을 칠한다. 색은 레코드 54의 둘째~넷째 값(32비트 채널. R0는 텍스트가 검정 0·0·0, 작품 정보가 흰색 0xFFFFFFFF), 불투명도는 다섯째 값이다(CSP 내부 함수는 값을 그대로 둔다. R0는 모두 0xFFFFFFFF). 평행사변형의 경계 픽셀과 혼합 규칙을 R0로 확인할 수 없어 칠하지 않는다. 회전·기울기·뒤집기는 23차, 정렬 오프셋은 24차 개정에서 CSP의 식으로 놓는다(회전·기울기는 R0 미리보기로 대조했고, 정렬 오프셋은 R0에 없어 R1만이다). CSP가 마지막에 한 번 더 적용하는 `TextLayerAddAttributesV01`은 읽지 않는다(R0에서 배치 레코드가 본 서식과 모두 같았다, 3.8절). 작품 정보 레이어는 글자 캐시가 있어도 그리지 않는다. CSP는 이 레이어를 말풍선 없는 텍스트와 같은 그리기 함수(종류 40)로 등록하지만, R0 6개 모두 저장된 렌더가 비었고, 보이는 레이어(부모 폴더도 보임) 둘의 검은 글자가 놓일 자리가 미리보기에서 흰색이라(7.1절) CSP가 캔버스 합성에 넣지 않는 것으로 본다.
  - (31차 개정에서 해결) 화상 소재의 원본 픽셀(`ResizableOriginalMipmap`)과 배치 변환(`ResizableImageInfo`): 3.18절.
  - 레이어 썸네일(`LayerThumbnail`): 두 명세가 같게 적었지만 가져오기 결과에서 쓸 곳이 아직 없다.
  - 레이어 효과의 나머지 설정(BLOB 끝의 이름 없는 칸 가운데 마지막 것, 톤을 줄여 볼 때 쓰는 칸. 19차 개정에서 이름은 모두 알았다, 3.11절): 9차 개정은 효과 종류·켜짐과 테두리의 굵기·색을, 12차 개정은 톤의 칸 일곱을, 16차 개정은 텍스처·수채 경계와 톤의 불투명도 반영·포스터화를 싣는다(3.11절). 선 추출의 값은 35차 개정에서 모두 읽는다(3.24절). 17차 개정에서 이름 표로만 보았던 선 추출 설정 13개의 저장 칸도 그때 정했다. 남은 두 칸은 R1의 읽기·쓰기 함수에 자리만 있고 그리기에 쓰이지 않는다.
  - 라이트 테이블 참조 레이어(`LayerType` 10016, S1 08): 그리지 않는 레이어인데 지금은 표지 열에 따라 다른 종류(예: `ResizableImageInfo`가 있으면 화상 소재)로 판정될 수 있다. S1만 적어 판정 규칙을 실샘플로 확인한 뒤 넣는다. **21차 개정(R1)**: CSP는 라이트 테이블 참조 여부를 `LayerType`이 아니라 레이어의 매개변수 표(키 2010. 그 앞에 키 1800·1801 등을 본다)로 가린다(CSP 내부 함수). 실행 파일의 코드에서 10016(0x2720)을 즉값으로 쓰는 명령은 찾지 못했고(바이트 검색에 걸린 세 곳은 구조체 칸 주소 계산이었다) R0의 `LayerType`에도 없었다(0·1·2·3·256·512·800·1584·4098·8720). 판정 규칙은 넣지 않는다.
  - (31차 개정에서 해결) 키프레임 레이어의 변형 전 픽셀과 타임라인(현재 프레임만): 3.14절.
  - `ParamScheme`로 저장한 판을 가리기(S1 09): S1만이고 일부가 추측이다. 진단에 판을 싣는 이점이 작다.
  - (17차 개정에서 확인) `ExternalChunk` 표와 `CHNKExta`의 교차 확인: R0 26개 모두 두 집합이 같았다(7.1절). 판정은 지금처럼 `CHNKExta`로 하고 표는 읽지 않는다.
  - `maxSourceBytes` 기본값(1 GiB)과 1 GiB를 넘는 실제 파일(5.3절): 입력 전체를 한 번 복사하는 구조라 한도를 올리기 전에 필요한 청크만 읽는 방식을 먼저 정해야 한다. 펼침 페이지가 `maxLayerPixels`를 넘는 문제도 같다.
  - (12차 개정에서 해결) 마스크 격자 안 저장되지 않은 블록의 값: R1(CSP의 블록 초기화 함수)로 `InitColor`를 따른다는 것을 확인했다(4절).
  - (17차 개정에서 해결) `LayerVisibility` NULL 규칙: CSP의 DB 행 읽기는 NULL 칸의 변수를 덮지 않아 생성자의 1(보임)이 남는다(3.3절). 열이 아예 없는 파일은 20차 개정에서 확인했다: CSP는 빠진 `LayerVisibility` 열을 `DEFAULT NULL`로 더하므로(`DEFAULT 0` 표지가 꺼져 있다) 같은 1이 남는다(3.3절). R0에는 NULL도 빠진 열도 없었다.
  - 그 밖의 작은 제안(캔버스 부가 정보, 블록 꼬리 절 확인, `Parameter` 나머지 값 대조, 미리보기 크기 열, 2D 카메라 폴더 표시, `CanvasRenderMipmapForceSaved` 파일의 채움 렌더 읽기, 루트 폴더 오프스크린 크기와 256 배수 범위를 세는 검사 도구 칸)은 값이 작거나 실샘플이 먼저라서 미뤘다.
- **검토 지적 가운데 다르게 처리했거나 남은 것**(세 번째·네 번째 독립 검토, 2026-11-29 6차 개정 기준): 컨테이너는 첫 `CHNKFoot` 뒤의 바이트를 청크로 읽지 않는다. 공개 명세 세 종 모두 `CHNKFoot`을 청크 순서의 끝에 두었으므로(S1·S2는 빈 마지막 청크로, S3은 "footer"로 적었다) 그 뒤를 읽어 외부 블록을 찾는 대신, 남은 바이트를 `clip-trailing-bytes`로 알리고 그때는 없는 외부 블록을 "데이터 없음"으로 단정하지 않는 쪽을 택했다. 변이 시험은 바뀐 줄과 새 모듈만 다시 돌렸다(6.2·6.3절). 6.1절 표 전체를 다시 만들지는 않았다.
