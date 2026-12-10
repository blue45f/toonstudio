# 실제 컷 미리보기

- 상태: `current` — 편집기·컷 목록 연결 완료, 통합 및 실브라우저 검증 대기
- 기준 날짜: 2026-12-09
- 범위: Three 단일 뷰포트에서 저장된 컷의 beauty PNG 촬영

## 사용자 동작

컷 목록의 선택 상태는 기존 배치 출력과 공유한다. 선택 컷 미리보기 갱신 또는 각 컷의 다시 촬영 버튼으로 실제 장면을 촬영한다. 촬영 중에는 장면 편집이 잠기며 취소 버튼은 계속 사용할 수 있다. 각 미리보기는 컷 이름과 함께 실제 PNG를 표시하고, 문서가 바뀌면 갱신 필요 표시가 붙는다. 깨진 이미지 URL은 캐시에서 해제해 다시 촬영할 수 있게 한다. 버튼의 최소 터치 영역은 44px이다.

프리셋 그림을 대입하지 않는다. 기존 `applyStudioBg3dShot`과 가시성 투영·애니메이션 정지 경로로 컷을 적용하고, 실제 카메라 전환과 렌더 환경 준비를 확인한 뒤 공통 캡처 어댑터를 호출한다. 컷에 저장된 출력 비율을 기존 프레임 기하·viewOffset 도구로 합성하며 긴 변을 최대 256px로 렌더한다. 화면 효과가 반영된 `rgba`를 PNG Worker에 전달한다. LT 원본 추출용 `unprocessedRgba`는 썸네일 입력으로 사용하지 않는다.

분할 뷰·몰입 모드·Three 이외 엔진 또는 준비되지 않은 카메라에서는 이유를 표시하고 촬영을 비활성화한다. DOM 화면 캡처로 다른 구도나 다른 출력 범위를 대신 게시하는 경로는 없다. 캡처 어댑터 안의 재질·이미지 알파·환경·효과·단면·출력 범위 검증이 실패하면 해당 실패를 그대로 표시한다.

## 촬영과 복원 소유권

기존 GPU lease가 공용 `captureInFlightRef`와 실제 소유자 ref를 관리한다. 다른 촬영과 겹쳐 실행하지 않으며, 닫힌 세션의 작업이 새 촬영의 잠금을 해제하지 않는다. 정본 문서·도형·모델은 `replaceCanonicalDocumentState`로 함께 교체하고 반환된 revision snapshot의 동일성을 각 비동기 경계에서 재확인한다.

GPU readback 전후와 PNG 인코딩 뒤에 실제 카메라·어댑터·뷰포트 크기, 공유 캐릭터 권한, 환경 receipt를 다시 확인한다. 취소·시간 초과·오류에서도 viewOffset을 먼저 복원한다. 이어 자신이 소유한 세션·정본 세대일 때만 원래 문서와 실제 카메라, 가시성·애니메이션·배경·선화 미리보기를 복원한다. 다른 세션이나 외부 문서 변경을 이전 문서로 덮어쓰지 않는다.

원래 카메라의 복원이 확인돼야 준비된 PNG를 게시한다. 복원 실패는 성공으로 처리하지 않고 기존 `pendingInitialCameraRef`에 재적용 의도를 남긴다. 완료와 게시 사이에 문서 revision이 다시 바뀌어도 결과를 폐기한다.

촬영의 임시 문서가 실행 취소 이력에 들어가지 않도록 기존 400ms 이력 기록을 typed scheduler로 분리했다. effect는 캡처 중 기록을 예약하지 않고, 이미 예약된 타이머도 실행 순간 캡처·렌즈·등급 제스처 잠금을 재확인한다. 촬영 종료 뒤에는 촬영 전에 대기하던 실제 편집만 기존 undo/redo 경로로 기록한다.

## 캐시와 한계

PNG와 Blob URL은 정본 문서 밖의 현재 편집 세션에만 보관한다. 최대 64개, PNG당 512KiB, 준비 중인 PNG와 게시된 이미지 합계 24MiB를 제한한다. 한 번에 64개보다 많은 컷은 명시적으로 거부한다. 캐시가 차면 오래된 게시 이미지부터 해제하며, 교체·삭제·세션 종료·URL 발급 실패 때 URL과 준비 PNG를 정리한다. Blob URL이나 이미지 bytes를 문서에 추가하지 않으므로 기존 문서 형식과 해시는 변하지 않는다.

미리보기는 수동 갱신하며, 편집기를 닫았다 열면 다시 촬영한다. 현재 편집 화면의 구도를 잠시 컷별로 바꾸는 촬영 방식이므로 실시간 연속 썸네일이나 원본 프로그램의 내부 캐시·렌더 방식과 같다고 주장하지 않는다. 256px 이미지의 효과·안티앨리어싱은 최종 고해상도 출력과 픽셀 단위로 같지 않을 수 있다. 썸네일은 실제 저해상도 beauty와 구도 확인용이다.

카메라 이동 브리지는 캡처 어댑터 준비 실패로 무한 렌더가 이어지지 않도록 초기 재시도를 5초로 제한한다. 다음 실제 프레임에서 어댑터가 준비되면 정상 이력 기록을 재개한다.

## 검증 근거

6 suites / 24 tests를 단일 worker로 실행해 통과했다. 실제 Three 카메라의 원근·직교 전환과 월드 점 투영, 세로·가로 컷 crop, 원본 문서 직렬화·가시성·구도 복원을 확인했다. GPU 경계는 단위 테스트용 어댑터로 대체했으며, 이 결과를 실제 WebGL 렌더 증거로 간주하지 않는다.

오류·취소·시간 초과, 인코딩 도중 캐릭터 권한 변경, 다른 세션으로 전환, 복원 실패, 게시 직전 revision 변경, 실제 history refs의 undo/redo, 캐시 개수·bytes·URL 회수, 화면의 선택/개별 갱신·취소·깨진 이미지 제거를 검사했다.

```bash
pnpm_config_verify_deps_before_run=warn node node_modules/vitest/vitest.mjs run \
  apps/web/src/domains/creator/bg3d/studio-bg3d-shot-thumbnail-cache.test.ts \
  apps/web/src/domains/creator/bg3d/studio-bg3d-shot-thumbnail-capture.test.ts \
  apps/web/src/domains/creator/bg3d/studio-bg3d-scene-history-checkpoint.test.ts \
  apps/web/src/domains/creator/bg3d/StudioBg3dCameraNavigationBridge.test.tsx \
  apps/web/src/domains/creator/bg3d/StudioBg3dShotThumbnail.test.tsx \
  apps/web/src/domains/creator/bg3d/useStudioBg3dShotThumbnails.test.tsx --maxWorkers=1
```

전체 타입 검사·생산 빌드와 데스크톱/모바일 실브라우저 검증은 통합 담당의 게이트에서 수행한다. 이 문서는 운영 배포 완료를 뜻하지 않는다.
