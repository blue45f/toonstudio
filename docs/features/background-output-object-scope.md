# 배경 이미지·LT 출력 객체 범위

- 상태: current — 기능 브랜치 구현, 운영 배포 전
- 확인일: 2026-12-09

배경 편집기에서 **이미지·LT 출력 객체**를 열어 전체, 선택만, 선택 제외 중 하나를 고른다. 선택한 객체 ID는 명령 시점에 저장되므로 이후 편집기 선택을 바꿔도 출력 범위가 달라지지 않는다. **현재 선택으로 갱신**으로 기록된 대상을 바꾼다. 부모를 고르면 현재 하위 계층도 함께 포함한다. 출력 범위는 뷰포트 표시나 모델의 변환을 바꾸지 않는다.

## 문서와 컷

`output.objectScope`는 `null` 또는 `{ mode: "selected" | "excluded", nodeIds }`이다. ID는 1–512개이며 중복, 잘못된 형식, 알 수 없는 필드는 엄격 저장에서 거부한다. 변경 하나는 정본 revision 하나와 실행 취소 명령 하나가 된다. 장면 가져오기·복원·물리 작업·다른 캡처 중에는 변경할 수 없다.

새 컷은 전체 출력도 명시적인 `null`로 기록한다. 이전 컷의 누락 필드는 현재 문서의 범위를 상속한다. 저장/재열기와 컷 배치 계획의 원본 문서 digest에 범위가 보존된다. 실제 캡처는 환경 receipt에 기록된 범위가 렌더 장면에 적용됐는지 확인한다.

## 실제 출력과 복원

Three 렌더러가 생성한 장면 객체의 소유권을 WeakMap에 등록한다. 업로드한 GLB의 extras나 userData로 이 등록을 대신할 수 없다. 캡처는 그룹의 변환과 부모 표시 상태를 유지하면서 범위 밖 표면만 잠시 숨긴다. 일반 이미지, LT 깊이·노멀·6패스와 타일 캡처가 같은 제출 경계를 사용한다. GLB 파일 내보내기는 이 이미지 출력 범위의 대상이 아니다.

선택 출력의 그림자 target은 뷰포트의 캐시와 분리한다. draw 뒤에 원래 표시 상태, shadow map 포인터와 갱신 플래그를 복원하며 새 target은 GPU readback이 끝난 후 해제한다. 타일 세션은 취소해도 진행 중인 readback이 끝날 때까지 자원을 보유한다. 실제 캡처 범위에서 파생한 단면 채움은 별도 소유권 등록으로 원본 선택 필터를 다시 적용하지 않는다.

대상이 사라지거나 선택한 객체 전체가 숨겨져 있거나 캡처 도중 객체 계층·표시·범위가 달라지면 출력을 중단한다. 이 오류나 선택 출력의 GPU 실패를 전체 뷰포트의 canvas 이미지로 대신 저장하지 않는다. Babylon 출력에서는 객체 범위 설정을 명시적으로 거부한다.

## 검증

저장소 루트에서 다음 검증을 실행한다.

```sh
pnpm exec vitest run apps/web/src/domains/creator/bg3d/studio-bg3d-output-object-scope.test.ts apps/web/src/domains/creator/bg3d/studio-bg3d-output-scope-command.test.ts apps/web/src/domains/creator/bg3d/StudioBg3dOutputScopePanel.test.tsx apps/web/src/domains/creator/bg3d/studio-bg3d-three-webgl-capture.test.ts --maxWorkers=1
```

검증은 실제 Three 계층, 일반·타일 어댑터의 제출 시점 표시 상태, shadow target 소유권과 fence, 실패 복원, 정본 왕복, 이전 컷 상속, 실행 취소와 UI 명령 연결을 다룬다. 이 테스트의 renderer 포트는 GPU 픽셀 비교를 대신하지 않는다. 하드웨어 GPU/WebGPU 화면 실측은 별도 검증 항목이다.

2026-12-09에는 `e2e/run-studio-bg3d-image-character-probe.mjs`로 실제 Chromium WebGL2/ANGLE SwiftShader도 실행했다. 카메라를 향하는 이미지·6패스·선택 범위를 함께 사용했으며 제외한 바닥의 알파/깊이와 제외한 이미지의 그림자 제거, 원본 shadow cache 복원을 확인했다. 64×64 전체 프레임과 64×32 타일 두 장의 최대 RGBA 차이는 0이었다. [실행 보고서](../evidence/background-authoring/image-and-object-scope-webgl.json)에 GPU 식별값과 픽셀 수치를 남겼다. 소프트웨어 GPU 결과이며 하드웨어 GPU 성능이나 전체 편집기 UI 검증을 뜻하지 않는다.
