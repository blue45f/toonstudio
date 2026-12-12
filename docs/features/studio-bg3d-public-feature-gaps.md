# 공개 ABLUR 기능 대비 남은 차이

- 문서 상태: `current`
- 검토일: 2026-12-12
- 검토 기준은 `174c1f57d0f4ade1037eb41efbc5d4511c31b180`에 이번 변경을 더한 상태다.

공개 [2.6.1 업데이트](https://www.ablur.studio/releasenote/?bmode=view&idx=176151988)를 비교 기준으로 삼는다. 스마트 배치·클립보드·재질함·2점 투시·고정점 드래그 돌리 줌과 출력 패스 미리보기를 통합된 소스에서 확인했다. 이후 기능은 해당 커밋의 증거로 갱신해야 한다. 전체 기능 동등성이나 운영 배포 완료를 선언하는 표가 아니다. 실제 검사 결과는 [통합 검증 기록](studio-bg3d-authoring-verification.md)에 남긴다.

공개 가이드·릴리스에 설명된 사용자 동작과 실제 UI 소비 경로를 비교했다. 비공개 소스·셰이더·자산을 복제하지 않았으며 이름이 비슷한 라이브러리 함수만으로 연결된 기능이라고 판단하지 않는다.

## 실제 사용자 경로가 더 필요한 항목

| 공개 동작 | 현재 확인한 지원과 남은 차이 | 구현 근거 |
| --- | --- | --- |
| 렌더 설정 위에 마우스를 놓으면 결과 미리보기 | 프로덕션 PNG 패스에 실제 현재 장면의 256px hover·focus·터치 미리보기를 연결했다. 8개 패스는 기존 출력과 같은 선택·LT 경로를 사용한다. 아직 적용하지 않은 임의의 조명·재질·효과 수치 조합별 미리보기와 원제품의 전체 설정 동등성은 확인하지 않았다. | [출력 패스 미리보기](studio-bg3d-output-preview.md), `StudioBg3dProductionPassSelector.tsx`, `studio-bg3d-output-preview-capture.ts` |
| 프로젝트를 열 때 겹친 면의 깜빡임 자동 정리 | SKP를 새로 변환할 때 같은 불투명 단색 프리미티브 안에서 방향·좌표·법선·UV가 일치하는 중복 삼각형을 정리한다. 서로 다른 배치와 일부만 겹치는 면은 유지한다. 기존 프로젝트를 열 때 장면 전체를 정리하는 기능은 남아 있다. | `studio-bg3d-skp-geometry-cleanup.ts`, `studio-bg3d-skp-duplicate-triangles.ts` |
| OS 파일 탐색기의 프로젝트 썸네일, SKP 기본 연결 앱으로 더블클릭 열기 | 앱 내부 컷·모델 썸네일과 URL 프로토콜은 있다. OS 썸네일 공급자와 `.skp` 파일 연결·파일 열기 수명은 확인되지 않았다. | `apps/desktop/electron-builder.yml`, `apps/desktop/src/main.ts` |
| 가져온 모델의 하위 객체를 반복 클릭해 선택하고 자유롭게 이동·회전·크기 변경 | 전체 모델 인스턴스 TRS, 표면 재질 선택, 검증된 SKP OnClick 구성 요소 동작은 있다. 가져온 GLB 내부 하위 Group/Mesh를 독립 정본 편집 대상으로 선택해 자유 TRS를 저장·복원하는 UI는 없다. | `StudioBg3dCustomModelMesh.tsx`, `studio-bg3d-skp-interaction-command.ts`, `StudioBg3dOutlinerSkpSourceSection.tsx` |
| SKP 원본 Scene 전체 재현 | 선택한 Page의 카메라를 원본 순서대로 여러 컷에 추가한다. 원근 화각 추정은 동의를 받는다. Page별 물체 숨김·태양·그림자·배경의 독립 복원은 남아 있다. | `StudioBg3dSkpSourceInfoPanel.tsx`, `studio-bg3d-skp-shot-import-command.ts`, [가져오기 안내](skp-import.md) |
| 발광 재질에만 Bloom, 빛줄기 연출 | 기존 밝기 임계값 외에 WebGL2 화면과 beauty 캡처에서 발광 재질만 고를 수 있다. 커스텀 셰이더와 투과 재질은 이 모드에서 거절한다. 일반 장면의 빛줄기 패스와 실제 GPU별 화질 검증이 남아 있다. | `contracts/studio-bg3d-render-effects.ts`, `studio-bg3d-webgl-render-effects.ts` |

하위 객체 선택은 [오브젝트 가이드](https://www.ablur.studio/guide/?bmode=view&idx=28289963), 이동·회전·크기 조작은 [상단 도구 가이드](https://www.ablur.studio/guide/?bmode=view&idx=28286988)에 근거한다. SKP Scene 전체 보존은 [공식 FAQ](https://ablur.io/faq)에 설명돼 있다. 일부 원본 스타일을 제외한다는 원제품의 제한도 있으므로 모든 SketchUp 스타일 보존을 요구 사항으로 확대하지 않는다. 발광 재질 Bloom과 빛줄기는 각각 [2.3.14](https://www.ablur.studio/releasenote/?bmode=view&idx=171156693), [2.4.0](https://www.ablur.studio/releasenote/?bmode=view&idx=171619800) 설명을 기준으로 한다.

## 연결돼 있지만 범위 또는 동일성 검증이 제한되는 항목

| 영역 | 현재 범위와 제한 |
| --- | --- |
| 고정점 드래그 돌리 줌 | 실제 도형·모델 표면을 선택하고 드래그·터치·키보드로 조절한다. 같은 깊이 평면의 크기와 고정점 위치를 유지하고 한 번의 명령으로 확정·취소한다. 단일 원근 Three 화면, 10°~120° 범위이며 알파 텍스처의 투명 픽셀을 GPU로 골라내는 선택은 지원하지 않는다. [입력·소유권·검증 계약](studio-bg3d-dolly-zoom.md) 참고. |
| 단면·채움 | 실제 보이는 기하, 구멍, 세 활성 평면, 선택 출력 범위와 캡처를 연결했다. 24개 저장, 입력 삼각형 100,000개 등 자체 예산을 둔다. 열린 메시 봉합·독립 솔리드 boolean union·알파 구멍이나 변위 셰이더의 단면·GLB CSG 변환은 지원하지 않는다. [상세 계약](studio-bg3d-section-surfaces.md) 참고. |
| 기상·배경 | 프리셋·태양 방향을 장면 이력에 저장한다. 배경은 이미지, 단색, 환경 순으로 적용한다. 투명 출력에서는 배경을 감추고 환경 조명은 유지한다. |
| 미니맵 | 드래그 중에는 뷰포트만 이동하며 놓을 때 한 번 확정한다. 실제 월드 변환·가시성과 개별 인스턴스의 AABB로 이동용 윤곽을 만든다. 실제 상부 래스터 이미지나 삼각형을 높이에서 잘라 그린 평면도가 아니다. 최대 512개 윤곽이며 잘림을 표시한다. |
| 2점 투시 | 이전의 일회성 시선 보정을 지속 잠금·컷의 켜짐/끄기로 확장했다. 정사영·정수직·XR에는 별도 경계를 둔다. [사용과 저장 계약](studio-bg3d-two-point-perspective.md) 참고. |
| DoF·Bloom·색보정 | 실제 WebGL2 화면·beauty 경로에 연결하고 raw LT·alpha·데이터 패스를 분리한다. WebGPU·XR·타일 효과와 자체 픽셀 예산 초과는 지원하지 않는다. 효과의 존재가 다른 엔진과 시각적으로 동일함을 증명하지 않는다. |
| 펜 8종·실시간 톤 | 툰스튜디오의 선·톤·거리·물결·농도 제어가 있다. [공개 펜 8종 업데이트](https://www.ablur.studio/releasenote/?bmode=view&idx=172878441)의 비공개 커널·랜덤 시드·안티앨리어싱과 동일한 픽셀을 만드는지는 확인하지 못했다. |
| GPU·네이티브 | 실제 Chromium의 ANGLE SwiftShader WebGL2 제출 결과는 소프트웨어 GPU 증거다. 하드웨어 드라이버별 품질·성능, WebGPU/XR, 설치형 OS 파일 통합과 모든 PC/모바일 조작을 대신하지 않는다. |

## 추가로 통합된 사용자 경로

[2.6.0 업데이트](https://www.ablur.studio/releasenote/?bmode=view&idx=175416408)의 스마트 배치 키 조합과 프로젝트·창 간 복사/붙이기를 기준 브랜치에 연결했다. [스마트 배치](studio-bg3d-smart-placement.md)는 선택한 실제 기하의 미리보기·회전·크기·표면 정렬·반복 배치·취소를 사용한다. 뷰포트에 초점을 둔 뒤 Tab으로 전환한다. 트랙패드 확대와 구별하기 위해 배치 중 Control 키를 누른 뒤 휠로 크기를 바꾼다. [객체 클립보드](background-object-clipboard.md)는 기본 OS 텍스트 클립보드와 같은 브라우저 출처의 원본 저장소를 함께 사용하며, 서로 다른 기기·출처로 원본 GLB를 전송하는 기능은 아니다. 비동기 준비 중 다른 편집의 차단, 취소 후 새 작업의 소유권, 원본·미리보기 캐시의 수명을 회귀 검사했다.

개인 재질함·선택 전체 적용도 기준 브랜치에 연결돼 있다. 각각의 기능 문서와 실제 통합 결과를 확인해야 하며, 단위·통합 회귀 통과를 전체 실제 화면·로그인·서버 저장 검증 완료로 인용하지 않는다.

전체 Web 타입·프로덕션 빌드·원격 CI·배포 상태는 최종 통합 검증 보고가 정본이다. 작은 단위 검사나 변경 범위 검사 통과를 전체 게이트 통과로 바꾸어 표현하지 않는다.
