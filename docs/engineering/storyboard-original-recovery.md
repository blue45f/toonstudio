# 콘티 제작 원본 변경 복구

- 상태: `current` — 2026-12-09 원본 파일 복구와 바이트 검증 완료. 현재 제품과의 기능 대조·필요한 후속 통합은 진행 중이다.
- 기준 커밋: `020b76099faaedb31f8acaca4853017f57afc1cf`
- 원래 브랜치: `feat/storyboard-production-workflow`
- 원래 경로: `/private/tmp/toonstudio-storyboard-production`

연결된 Mac에서 이전 작업 폴더를 다시 찾았다. 미커밋 변경 80개 파일, 총 769,549바이트를 원래 경로와 SHA-256을 함께 추출했다. 원본 80개 파일의 Secretlint가 통과했으며 추출 전후 원본 파일은 변경되지 않았다. 복구 실행기의 80개 파일도 원본 해시와 모두 일치했다.

[원본 변경 패치](./storyboard-original-recovery.patch)는 이 미커밋 변경을 기준 커밋에 적용할 수 있는 Git 패치다. [파일별 복구 기록](./storyboard-original-recovery.json)에 파일 크기·SHA-256과 패치 해시를 보존한다. 독립 Git index에 기준 커밋을 읽고 `git apply --cached --check` 및 실제 적용을 실행한 뒤 80개 파일을 다시 읽어 원본 해시와 모두 일치함을 확인했다. 파일의 원래 실행 권한은 수집하지 않았으므로 바이트 내용 복구만 검증했다고 기록한다.

이 패치는 과거 구현을 보존하는 기록이며 현재 제품 소스에 적용하지 않았다. 현재 제품은 이후 main의 인증 세대·원고 저장·런타임 권한·이미지 복원함 계약을 포함한다. [80개 원본의 기능 대조](./storyboard-original-comparison.md)에서 이름 변경·통합 경로와 실제 빠진 7개 접점을 구분했다. 빠진 동작은 현재 계약에 맞춰 별도 보강한다. 과거 시험 결과를 현재 제품의 검증 결과로 사용하지 않는다.

## 별도 작업본에서 원본 재구성

아래 명령은 기준 커밋이 있는 저장소 루트에서 실행한다. 예제의 목적 경로는 사용하지 않는 새 경로여야 한다. 현재 작업본이나 기존 Mac 폴더에 패치를 덮어쓰지 않는다.

```bash
git worktree add --detach /tmp/toonstudio-original-review 020b76099faaedb31f8acaca4853017f57afc1cf
git -C /tmp/toonstudio-original-review apply --check /absolute/path/to/storyboard-original-recovery.patch
git -C /tmp/toonstudio-original-review apply /absolute/path/to/storyboard-original-recovery.patch
```

복구 후에는 JSON 기록의 80개 상대 경로에 대해 SHA-256을 계산해 일치 여부를 확인한다. 이전 원본의 실행 환경과 현재 통합 제품의 검증은 별도다. 현재 구현·남은 검증은 [콘티 제작 기능 복구와 검증](./storyboard-production-workflow.md)에 기록한다.
