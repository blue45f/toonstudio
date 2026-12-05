---
name: market-update-brief
description: 그림 도구의 최근 공개 업데이트(Clip Studio Paint, Krita, ibisPaint, Photoshop, Procreate)를 공식 노트만으로 대조하고 /compare/studio 의 업데이트 브리프를 고친다. 바이너리 역공학이나 유료 기능 복제 요청에는 쓰지 않는다.
---

# 공개 업데이트 브리프

ToonStudio가 최근 그림 도구 업데이트를 어떻게 보는지 정본은
`/compare/studio#market-update-brief` 이다. 데이터는
`apps/web/src/domains/showcase/studio-market-update-brief.ts`,
화면은 `StudioMarketUpdateBriefSection.tsx` 다.

## 언제 이 스킬을 쓰는가

- 최근 경쟁 제품 업데이트, Clip Studio Paint, Krita, ibisPaint, Photoshop, Procreate 공개 노트를 대조할 때
- 그 노트에서 설계 제안을 뽑아 내부 비교 화면에 올릴 때

공개 노트 대조에 REA MCP나 바이너리 역공학을 쓰지 않는다. 네이티브 바이너리 분석은
`rea-ghidra-analysis` 스킬이고, Hopper는 금지다.

## 고치는 순서

1. `docs/benchmarks/studio-competitor-registry.json` 의 `watchUrl` 과 브리프에 적힌 `sourceUrl` 을 연다.
2. 버전, 날짜, 기능은 그 페이지에 있는 문장만 옮긴다. 날짜가 없으면 만들지 말고, 확인한 사실만 적는다.
3. 설계 문장은 `responses` 에만 두고, 화면에 `제안` / `Proposal` 배지가 붙게 둔다. 구현했다고 쓰지 않는다.
4. 포인트 과금, 클라우드 생성형 편집, 약관 문구 변경은 노트에 사실로만 적고 설계 제안으로 가져오지 않는다.
5. `MARKET_UPDATE_REVIEWED_ON` 을 확인한 날(`YYYY-MM-DD`)로 바꾼다.
6. 영문 로케일 문자열에 한글을 넣지 않는다. `/compare/studio` 테스트가 영문 본문의 한글을 실패로 본다.
7. 제품명은 이 쇼케이스 경로 안에서만 쓴다. 파일·폴더 이름에는 넣지 않는다.

## 검증

```sh
pnpm exec vitest run apps/web/src/domains/showcase/showcase-pages.test.tsx
```

브라우저에서는 `http://127.0.0.1:5173/compare/studio#market-update-brief` 를 열고,
제품 버튼을 눌러 버전 문자열이 바뀌는지 확인한다.

감시 스크립트 `node scripts/studio-competitor-watch.mjs` 는 페이지가 살아 있는지만 본다.
릴리스 노트 본문을 대체하지 않는다.
