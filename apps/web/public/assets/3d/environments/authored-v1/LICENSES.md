# 툰스튜디오 자체 제작 3D 배경의 출처와 이용 조건

이 디렉터리의 모델과 썸네일은 툰스튜디오가 직접 설계해 **CC0-1.0**으로 공개했다.
상업적 이용과 수정이 가능하며 저작자 표시는 선택 사항이다.
[CC0 원문](https://creativecommons.org/publicdomain/zero/1.0/)

- 모델은 미터 단위 GLB 2.0이고 Y=0이 바닥이다. 외부 파일, 텍스처, 네트워크 연결 없이 사용할 수 있다.
- 정류장, 옥상 출입구, 포장마차, 원룸, 공동 현관, 한옥, 편의점, 지구대는
  `scripts/generate_self_authored_environment_pack.py`와 `scripts/webtoon_environments/`에서 생성한다.
  Python 3.11과 NumPy가 있는 환경에서 `python3 scripts/generate_self_authored_environment_pack.py --check`로
  모델과 미리보기, 목록이 배포본과 일치하는지 검사할 수 있다.
- 학교 정문과 강변 정자는 당시 검토한 파일과 출처 기록을 그대로 보관한다.
  각 파일의 해시와 크기, 생성기는 `manifest.json`에서 확인한다.

## Replacement history

This pack replaces the retired `mcp-free-v1` pack, whose assets were generated
with a promotional free Tripo API wallet. ToonStudio's rights review
(2026-10-14) determined that commercial rights in that pack could **not** be
confirmed: Tripo's Terms of User Agreement (last updated July 11, 2025) §5.2.1
reserves all rights in free users' inputs and outputs to Tripo, while §5.2.2
grants the broad rights only to paid users, and Tripo's pricing FAQ directs
users who need commercial use to a paid plan. No paid plan or purchase record
exists for the free wallet, so the pack was withdrawn instead of relying on
the earlier interpretation recorded in its `LICENSES.md`.

Asset IDs and file names are unchanged from the retired pack so that saved
projects resolving environments through the BG3D catalog keep working; only
the provenance, the directory, and the model bytes are new. Per-asset hashes,
bounds, and metrics are recorded in `manifest.json`.
