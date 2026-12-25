# 에디터 대지·컷·SVG 원본의 문서 계약

- 상태: `migration` — 실제 원고 연결과 저장·협업·출력 경계 구현. 전체 통합 게이트와 운영 반영은 별도로 확인한다.
- 기준일: 2026-12-10.
- 후속 구현 시작점: `227919985f8553d6b10f17049a392afceb0fedb9`.
- 이전 소스 조사: `de10ab412485d9c0288087f84f0973e5f0daca63`에서 확인했던 계약 공백을 이 문서의 현재 구현으로 갱신했다.
- 최종 검증 상태: [잔여 제작 기능 통합](story-scene-editor-completion.md).

## current — 실제 대지 크기

`PageState.canvasW`가 페이지 폭을 소유한다. 필드가 없는 이전 문서는 720px로 읽는다. 새 입력은 폭 100–4000px, 높이 100–30000px의 정수이며, 읽기 호환성을 위해 기존 높이 100000px 이하 문서는 그대로 유지한다.

9종 대지 프리셋과 직접 입력을 실제 `commitPages`에 연결했다. 1920×1080 선택은 1920×1080 페이지로 저장되며, 기존 그림의 좌표·크기를 자동 축소하지 않는다. 별도의 기존 Magic Resize는 재배치·비율 변경 역할을 유지한다. 새 페이지와 복제 페이지는 명시된 폭을 계승한다.

폭은 프로젝트 파일, 자동 저장, CRDT 페이지 속성, 이력 지문, 썸네일, stage, 포인터 좌표 변환, 회전·뒤집기, 화면 맞춤, 미니맵, 가이드, 3D 컷의 문서 크기와 내보내기 입력에 전달한다. 변경 권한·검토 잠금·마스터 모드에서 거절한 명령은 성공 표시를 하지 않는다.

근거: [페이지 크기 명령](../../apps/web/src/domains/creator/canvas/studio-page-canvas-size.ts), [크기 회귀](../../apps/web/src/domains/creator/canvas/studio-page-canvas-size.test.ts), [실제 입력 폼](../../apps/web/src/domains/creator/canvas/StudioCanvasDimensionsForm.tsx).

## current — 네이티브 다각형 컷

꼭짓점·각 꼭짓점의 모서리 반경은 `editableFrame` 원본으로 저장한다. 실제 `FrameEl.points`는 기존 컷 경로 샘플러와 다각형 빌더로 만들며, 프레임과 컷 폴더를 하나의 원고 명령으로 추가한다. 화면 클립과 SVG 출력은 기존 네이티브 polygon clip을 재사용한다.

원본은 3–64정점, 출력은 최대 256정점이다. 자기교차·손상·과도한 샘플은 거절한다. 클라이언트와 서버 live 검증은 같은 원본·좌표 계약을 적용하고, 원본이 있는 프레임에 좌표가 빠진 경우도 거절한다. 기존 4정점 프레임은 종전 좌표 범위를 유지한다.

재편집은 같은 요소 ID와 배치를 유지한다. 비균등 리사이즈는 원본을 유지하지만, 컷 칼 등 비선형 기하 변경은 오래된 원본만 해제하여 이전 모양으로 되돌아가지 않게 한다. 기존 그림을 새 폴더에 자동 편입하지 않으며, 개별 클립·그룹·잠금 규칙은 기존 문서 명령을 따른다.

근거: [프레임 빌더](../../apps/web/src/domains/creator/lettering/studio-editable-frame-builder.ts), [실제 삽입 명령](../../apps/web/src/domains/creator/lettering/studio-authoring-insertion.ts), [원본 전환](../../apps/web/src/domains/creator/studio-cuttoon-editor/studio-procedural-source-transition.ts).

## current — 말풍선·연결 말풍선·캐릭터 재편집

일반 SVG 주석에서 생성 상태를 추정하지 않는다. 새로 만든 말풍선, 합집합 구성, 16파트 캐릭터에는 버전·생성기 버전과 유한한 생성 파라미터를 저장한다. 현재 선택의 Inspector는 이 원본을 제어형 편집기에 전달한다.

합집합은 2–5개의 실제 선택 원본을 Paper 엔진으로 합친다. 구성별 변환과 구멍을 보존하며, 그룹·클립·불투명도·효과·권리 정보가 결합과 충돌하면 거절한다. 비동기 계산 뒤에는 최신 페이지·선택·요소 전체 지문·그룹 잠금·편집 권한을 다시 비교하고 한 번 커밋한다. 다른 요소의 동시 변경은 보존한다.

일반 래스터로 편집한 결과에는 이전 생성 원본만 제거한다. undo가 되돌린 유효한 원본과 URI는 보존한다. 불변 `work-asset://` 원본을 같은 ID에서 교체하는 기존 제한은 유지한다.

근거: [공통 원본 계약](../../packages/contracts/src/studio-procedural-svg.ts), [실제 편집 명령](../../apps/web/src/domains/creator/lettering/studio-authoring-source-commands.ts), [선택 Inspector](../../apps/web/src/domains/creator/inspector/StudioAuthoringSourceInspector.tsx).

## current — 저장·협업·표시·출력

| 경계 | 구현 |
| --- | --- |
| 프로젝트·자동 저장 | 새 필드가 있으면 v7. 손상 원본·URI 불일치·잘못된 폭을 거절한다. 구 자동 저장 reader가 무음으로 읽지 않도록 별도 envelope를 쓴다. |
| 실시간 문서 | wire에는 요소 ID에 결박한 생성 원본 reference를 보낸다. 새 참여자도 로컬 baseline 없이 원본을 복원한다. 일반 팀 이미지 업로드로 변환하지 않는다. |
| 편집 한 번의 발행 | 편집 앞뒤의 원고에서 객체가 바뀐 요소·폴더·페이지만 변환하고 검사해 보낸다. 저장본에 실시간 문서가 받지 않는 것(16KiB를 넘는 요소, 8KiB를 넘는 페이지 정보 따위)이 있어도 다른 편집은 전달된다. 받지 않는 것을 고치거나 새로 넣는 편집은 까닭을 알리고 통째로 거절하며, 이때 문서는 바뀌지 않는다. 복구할 수 없는 요소·폴더·페이지의 삭제도 로컬 기록, 래스터 전송, 오프라인 대기열을 바꾸기 전에 거절한다. 동기화 가능한 상태로 고친 뒤 삭제와 실행 취소를 사용할 수 있다. 받지 않는 요소의 앞뒤 순서는 상대에게 전달되지 않는다. |
| 글자·말풍선 서식 | 웹과 서버가 표 하나로 속성과 값을 검사한다. 요소 모델에 있는 속성을 둘 다 받는지는 통합 시험이 요소 모델의 소스를 읽어 견준다. |
| reader capability | `procedural-svg.v1`, `authoring-geometry.v1`을 요구한다. 그룹에 합성 폴더(`compositePath`)가 있으면 `layer-composite-folder.v1`을, 글자·말풍선에 구간 서식·글자 이동·외곽선 순서·효과음 프리셋이나 보조 꼬리의 대상이 있으면 `studio-crdt-lettering-v1`을, 공유 기록에 페이지 색보정이 적혀 있으면 `studio-crdt-page-grade-v1`을 요구한다. 오래된 클라이언트가 새 원본을 덮어쓰지 못하도록 REST와 CRDT 진입을 검사한다. |
| 표시 | 원본 파라미터에서 로컬 SVG를 다시 만든다. 네트워크·raw SVG wire를 사용하지 않으며, 256KiB SVG·64MP와 resident budget을 검사한다. |
| 이미지 소비자 | Konva, 썸네일·오프라인 미리보기, 픽셀 편집, 개별 PNG·스포이드 입력에 source lease를 연결한다. Skia는 실제 PNG 준비 경로를 거친다. |
| 휴대용 출력 | SVG export Worker에 해석된 이미지 주소와 실제 페이지 폭을 전달한다. 출력용 투영이 정본을 바꾸지 않으며 실패·취소에도 임대를 해제한다. |

근거: [공통 reader·문서 검증](../../packages/contracts/src/studio-authoring-reader.ts), [글자 서식의 표](../../packages/contracts/src/studio-crdt-lettering.ts), [발행할 값](../../apps/web/src/domains/creator/live/studio-crdt-publish-inputs.ts), [받지 않는 요소의 서버 왕복](../../tests/integration/api-web/api/modules/creator/studio-crdt-unsendable-elements.test.ts), [표시 원본](../../apps/web/src/domains/creator/render/studio-procedural-svg-source.ts), [서버 admission 회귀](../../apps/api/src/modules/creator/studio-authoring-root-schema.test.ts), [협업 왕복](../../apps/web/src/domains/creator/live/studio-authoring-source-sync.test.ts).

## target — 별도 확인이 필요한 범위

현재 연결에서 원본 서비스의 로그인 후 화면은 다시 관찰하지 못했다. 실제 팀 계정의 초대·권한 변경, 운영 API의 계정 저장, 전체 Host 동선과 운영 배포 검증도 각 실제 결과를 확인한 뒤 갱신한다. 컴포넌트 브라우저 검사·단위 테스트·파일 왕복을 해당 결과로 확대하지 않는다.
