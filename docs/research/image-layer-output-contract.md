# 이미지 레이어 출력 계약

## 사용자 진입점

현재 캔버스의 출력 설정 → **이미지 레이어**에서 다음 명령을 사용한다.

- **모든 이미지 레이어 PNG ZIP**: 현재 페이지에 저장된 image 요소를 아래→위 문서 순서대로 출력한다. 숨김 요소와 숨김 그룹의 이미지도 원본 자산에서 읽는다. PNG는 문서 크기와 1배율이며 배경은 투명하다.
- **선택 이미지 원본 크기 PNG**: 선택한 image 요소의 원본 픽셀 크기와 레이어 불투명도를 사용한다. 문서 배치, 변형, 클립, 실시간 필터는 원본 파일 출력에 적용하지 않는다.

마스터 편집 중에는 페이지 편집으로 돌아오도록 안내한다. 전체 페이지 ZIP, PSD, SVG와 구분된 현재 페이지 이미지 출력이다.

## 선택한 조명 결과 묶음

완료된 노멀 조명 결과 또는 소속 원본·노멀맵·출력 레이어를 선택하면 **선택한 조명 결과 묶음**이 활성화된다. sourceLayerId, normalLayerId, outputLayerIds와 attachment.ownerId/role만으로 묶는다. bake의 소유자는 composite, layers의 소유자는 color로 구분한다. 그림자와 빛은 실제 attachment.role을 사용한다.

각 파일은 재사용 데이터다. PNG 원본 바이트는 그대로 보존하고 다른 정지 이미지 형식만 기존 무손실 PNG 인코더로 변환한다. 불투명도·변형·혼합은 파일 픽셀에 굽지 않고 manifest에 기록하므로 RGB 노멀맵 값이 레이어 표시 설정으로 손상되지 않는다. 숨김·잠금 원본도 정본 읽기 권한 안에서 포함한다.

참조가 가리키는 레이어가 없으면 missing, 평면 노멀이라 normalLayerId가 null이면 not-used다. 없는 PNG는 만들지 않는다. 소유자/역할 불일치, 중복 ID·출력 역할, 미등록 소속 레이어는 묶음 전체를 거절한다. 취소와 문서 전환 장벽은 일반 이미지 출력과 같다.

## 원고와 출력 권위

StudioDrawingClarityExport가 기존 출력 메뉴의 추가 섹션으로 기능을 제공한다. 명령은 useStudioRasterExportOrchestration의 동일 실행 잠금과 공동 문서 확인을 통과한다. 기존 captureReadyStageForPage 준비 장벽이 확정한 페이지를 읽으며, 출력 전후 선택 상태와 UI를 복구한다.

문서 크기 PNG는 기존 captureStudioSkiaDocumentForExport를 재사용한다. frameClipElements는 정본 프레임의 기하만 단독 레이어의 클립 문맥으로 전달하는 선택적 인자다. 전체 문서 호출에서 인자가 없으면 기존 elements가 그대로 사용된다. 원고 배열과 요소, src, hidden, groupId, 변형, 히스토리에 출력용 투영을 쓰지 않는다.

작품 자산 URI는 기존 downloadStudioWorkAsset의 권한·manifest·MIME·SHA-256 검증을 거쳐 읽는다. 임시 Blob URL은 한 레이어의 출력이 끝나거나 실패하면 해제한다. 다운로드 주소와 원본 data URL은 ZIP manifest에 넣지 않는다.

## 출력 실패와 취소

ZIP은 실제 성공 PNG만 담는다. 실패한 레이어의 ID·이름·사유는 manifest와 UI 목록에 기록하고, 부분 출력 파일명으로 구분한다. 모든 레이어가 실패하면 빈 성공 ZIP을 만들지 않는다. 문서 전환이나 취소는 부분 성공으로 바꾸지 않고 전체 실행을 중단한다.

아래 레이어 클리핑, 페이지 합성/조정 레이어, 아직 확정되지 않은 일부 효과, 움직이는 이미지, 렌더러가 지원하지 않는 크기·마스크·혼합 상태는 정확한 단독 출력이 확보되지 않으면 사유를 표시한다. 원본을 자동으로 바꾸거나 대체 렌더 엔진으로 재시도하지 않는다. 사용자가 실제 결과를 래스터로 확정한 뒤 다시 출력할 수 있다. 완료된 normalLighting/Attachment는 재현 설정과 소속 메타데이터이며 그 존재만으로 일반 이미지 출력을 거절하지 않는다.

각 PNG 표면은 즉시 해제하며 ZIP은 기존 bounded ZIP32/CRC worker writer를 사용한다. 브라우저 저장 직전에도 취소 여부를 확인한다.

## 결과 묶음의 남은 범위

밑색/투명 선화 생성은 실제 레이어에 layerRole을 남긴다. 그러나 현재 원본 이미지와 두 결과를 하나의 완료 결과 묶음으로 결박하는 관계 식별자는 없다. 따라서 **원본·밑색·투명 선화 전용 결과 묶음 명령은 이번에 완료하지 않았다.** 레이어 이름이나 인접 순서로 관계를 추론하지 않는다. 현재 PNG ZIP은 존재하는 실제 이미지 레이어만 출력한다. 별도로 구현한 노멀 조명 묶음은 이미 존재하는 조명 관계 메타데이터에만 의존하며 이 채색 결과 묶음과 다르다.

## 검증 위치

- export/studio-image-layer-export.test.ts: 숨김 요소/그룹, 실제 파일 목록, 부분 실패, 취소, 문서 전환, 원본 선택.
- export/studio-image-layer-raster.test.ts: 원본 불변성, 변형/불투명도/혼합/프레임 클립, 원본 픽셀 크기, 표면 해제.
- export/studio-image-layer-export-runtime.test.ts: 공동 문서 확인, 정본 준비 페이지, 오류/취소 후 UI 복구.
- export/StudioImageLayerExportSection.test.tsx: 실제 버튼 연결, 실행 잠금, 취소 이후 늦은 결과 차단, 부분 출력 안내.
- e2e/studio-image-layer-output.spec.ts: 실제 1440×900 데스크톱 및 375×812 터치 모바일에서 원본 PNG 픽셀, 숨김 PNG의 문서 크기·위치·색, ZIP manifest, 출력 전후 프로젝트 JSON, 숨김의 실행 취소를 확인하는 시나리오.

브라우저 시나리오는 통합한 동일 SHA를 서비스하는 환경에서 실행한다. 새 서버나 별도 문서 쓰기 테스트 hook을 요구하지 않는다.

- export/studio-lighting-result-export.test.ts 및 studio-lighting-result-pixels.test.ts: 정본 생성물 관계, owner/role/ID 불일치, missing/not-used, PNG 원본 바이트, 불투명도 분리, 취소를 검사한다. 브라우저 시나리오는 실제 조명 합성 후 원본·합성·노멀맵 ZIP과 원고 불변성도 확인한다.
