# 이동 후에도 유지되는 2점 투시

상태: `current` — 정본·기존 카메라 명령·실제 Three Orbit·컷·사용자 패널에 연결. 전체 편집기 브라우저, 하드웨어 GPU와 운영 반영은 별도 검증 대상이다.

기록일: 2026-12-09

## 사용과 동작

카메라·환경의 **2점 투시 잠금**, 통합 스튜디오의 **2점 투시 수직 고정**으로 켜고 끈다. 켤 때 카메라 높이를 유지한 채 시선을 수평으로 만들고, 현재 줌과 수동 시프트를 포함해 원래 목표점의 화면상 높이를 렌즈 시프트로 보정한다. 시프트의 저장 범위는 축마다 ±2이므로 극단적인 피치에서는 이 범위로 제한된다.

잠금을 켠 동안 실제 OrbitControls의 수직 회전 범위를 π/2로 고정한다. 수평 회전, 이동, 줌, 렌즈 구도 변경, 미니맵 이동·방향과 선택 영역 맞춤은 잠금을 유지한다. 수직선이 원근 소실점으로 기울어지지 않으며 시프트가 0이어도 잠금 상태를 표시한다. 끄면 현재 구도를 유지하고 원래 수직 회전 제한을 복원한다.

정사영으로 바꾸기, 카메라 프리셋, 배경 추천 구도, SKP 원본 Page 카메라, 단면의 **정면으로 보기**는 새 방향을 명시한 명령이므로 잠금을 푼다. 잠금 중 더치 앵글 입력은 비활성화한다. 정수직 시점에서는 2점 투시 방향을 정의할 수 없어 켜기를 거부하고 이유를 표시한다. XR 중에는 새 잠금 명령을 실행하지 않으며 머리 추적을 수평으로 제한하는 기능을 주장하지 않는다.

## 저장·컷·명령 이력

- 선택 필드 `camera.twoPointLocked`를 사용한다. 기존 문서는 필드를 추가하지 않고 원래 저장 바이트와 대표 해시를 유지한다.
- 새 컷은 켜짐 `true`와 꺼짐 `false`를 모두 명시한다. 앞선 컷의 잠금이 꺼짐 컷에 남지 않는다. 필드가 없는 기존 부분 컷은 현재 값을 상속한다.
- 잠금 켜기·끄기는 기존 카메라 명령을 사용해 각각 한 번의 실행 취소로 되돌린다. 컷, 저장·복원, undo/redo와 카메라 이전/다음 이력은 같은 필드를 사용한다.
- 카메라 객체별 상태와 Orbit 제한의 소유권은 WeakMap으로 관리한다. 가져온 모델의 `userData`를 신뢰하지 않는다. 카메라 교체·해제 때 이전 소유자는 새 제한을 해제하지 않는다.
- 정본 파서는 잘못된 타입, 정사영과 잠금의 모순, 기울어진 완전한 잠금 시점을 조용히 고쳐 저장하지 않는다. 명시적인 편집 경계에서만 수평 제약을 적용하며 실제 Orbit의 작은 부동소수점 오차는 그대로 보존한다.
- 캡처·복원·물리 작업 잠금은 기존 명령 경로에서 검사한다. 캡처는 저장된 수평 시선·up·렌즈 시프트를 기존 카메라 적용 경로로 사용하므로 별도 2점 투시 렌더 사본을 만들지 않는다.

## 검증과 범위

`node --max-old-space-size=2048 node_modules/vitest/vitest.mjs run <관련 파일> --maxWorkers=1`로 두 그룹과 실패한 기존 fixture의 후속 검사를 실행했다. 겹침을 뺀 관련 범위는 **14 suites / 286 tests 통과**다. 새 잠금의 정본·실제 Three Orbit, 기존 렌즈·UI·뷰포트·문서 해시 6 suites / 88 tests는 16.27초에 통과했다. 기존 컷·SKP Page·추천 구도·단면·프레임·시프트 영향 검사에서 7 suites가 통과했고, 기존 source-scan suite의 4개 오래된 코드 배치 가정이 실패했다. 기준 `7d2b1acb`에도 같은 옛 토큰이 없음을 확인한 뒤 실제 checkpoint guard·객체 registry hook·재질 선택 wrapper를 검사하도록 fixture를 갱신했다. 해당 1 suite / 10 tests는 1.15초에 재통과했다.

저장·기존 바이트·새 컷의 명시적 꺼짐·부분 컷 상속·기존 명령의 undo/redo, 실제 Three 카메라/Orbit 회전·이동·줌·렌즈 투영, 카메라 교체와 기존 UI를 검사했다. 대표 기존 문서 SHA-256 `c286ab40d4c6b78ef26be344debd3535fa00fed6653869f76eb82efb941e983b`를 바꾸지 않았다. 이 결과는 커밋 전 변경 작업 트리의 검사이며 하드웨어 GPU·전체 편집기 브라우저·전체 타입·빌드·원격 CI 통과를 의미하지 않는다.

이 기능은 공개 [ABLUR 2.5.2 업데이트](https://www.ablur.studio/releasenote/?bmode=view&idx=174989096)에 소개된 지속되는 2점 투시 동작을 툰스튜디오의 명령·렌더 경로로 재구성한 것이다. 원본 엔진의 비공개 수학 구현과 픽셀 결과가 동일하다는 주장은 하지 않는다.

## 관련 구현

- [정본 계약](../../apps/web/src/domains/creator/contracts/studio-bg3d-camera-perspective-lock.ts), [잠금 명령](../../apps/web/src/domains/creator/bg3d/studio-bg3d-perspective-lock-commands.ts), [Orbit 수명](../../apps/web/src/domains/creator/bg3d/studio-bg3d-perspective-lock.ts)
- [카메라 적용](../../apps/web/src/domains/creator/bg3d/studio-bg3d-camera-application.ts), [실제 뷰포트](../../apps/web/src/domains/creator/bg3d/StudioBg3dSceneNodes.tsx), [사용자 제어](../../apps/web/src/domains/creator/bg3d/StudioBg3dLensShiftControls.tsx)
