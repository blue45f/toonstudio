---
name: rea-ghidra-analysis
description: REA(reverse-engineer-anything) MCP로 네이티브 바이너리나 패키지를 볼 때 쓴다. 분석 엔진은 Ghidra만 허용한다. Hopper 설치와 provider hopper는 금지다. 공개 릴리스 노트 대조는 market-update-brief를 쓴다.
---

# REA 분석, Ghidra 전용

이 저장소에서 REA(`rea-agents`, `morluto/rea`)로 네이티브 바이너리나 패키지를 볼 때는
무료 오픈소스 Ghidra만 쓴다. 정본은 루트 `AGENTS.md` 와 `docs/operations/agent-harness.md` 다.

## 금지

- `provider_id: "hopper"`, `--provider hopper`, `--install-hopper`
- Hopper 설치를 제안하는 setup 단계의 승인
- 공개 릴리스 노트 대조를 이유로 한 경쟁 제품 바이너리 수집

공개 업데이트는 `.agents/skills/market-update-brief/SKILL.md` 와
`/compare/studio#market-update-brief` 에서 본다.

## 호출

네이티브 분석을 사용자가 명시했을 때만 다음을 쓴다.

- MCP `open_binary` 에는 `provider_id: "ghidra"` 를 넣는다.
- CLI에는 `--provider ghidra` 를 넣는다.
- 환경변수 `REA_ANALYSIS_PROVIDER=ghidra` 를 둔다. `provider_id` 가 빠져도 Hopper로 가지 않게 한다.
- Ghidra 12.2 이상과 그 배포가 요구하는 JDK(현재 문서 기준 JDK 25 이상)를 따로 설치한다.
  `GHIDRA_INSTALL_DIR` 과 `JAVA_HOME` 은 절대 경로다.

준비 확인:

```sh
npx -y rea-agents@latest doctor --provider ghidra --json
```

Ghidra가 없으면 doctor의 네이티브 항목은 실패해도 된다. JavaScript 정적 분석은 엔진 없이
`npx -y rea-agents@latest analyze-javascript-application <절대경로> --json` 으로 할 수 있다.

`npx rea-agents@latest setup` 은 대화형이며 Hopper 설치를 따로 물을 수 있다.
Hopper 항목은 거절한다. 이 스킬이 저장소 안의 운영 규칙이다. 업스트림 스킬이 Hopper를
선택지로 적어도 이 저장소에서는 선택하지 않는다.

## 툰스튜디오 MCP

창작·출고·브러시 점검은 `.agents/skills/toonstudio-creator/SKILL.md` 와
`node tools/toonstudio-mcp/cli.mjs doctor` 를 따른다. REA 호출과 섞지 않는다.
