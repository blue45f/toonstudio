// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, describe, expect, it } from "vitest";

import {
  BUILTIN_STUDIO_WORKFLOW_PACKS,
  type StudioWorkflowPack,
} from "../assistant/studio-workflow-pack";

import { StudioWave100MasterCockpitCard } from "./StudioWave100MasterCockpitCard";
import { runLiveEpisodePreflightBridge } from "./studio-live-episode-preflight-bridge";

afterEach(cleanup);

function makeNonCommercialPack(license: "CC-BY-NC" | "GPL-3.0" = "CC-BY-NC"): StudioWorkflowPack {
  const base = BUILTIN_STUDIO_WORKFLOW_PACKS[0];
  return {
    ...base,
    id: `${base.id}-blocked-${license.toLowerCase()}`,
    name: "비상업 어셋 혼입 테스트 팩",
    rightsBom: [
      ...base.rightsBom,
      { assetLabel: "개인 비상업 하늘 브러시", license },
    ],
  };
}

describe("실원고 6대 출고 게이트 브리지 (studio-live-episode-preflight-bridge)", () => {
  it("1. 기본 내장 팩에서 6대 실전 엔진을 병렬 실행해 6/6 통과와 검증된 SHA-256 여권을 반환한다", async () => {
    const snap = await runLiveEpisodePreflightBridge({
      pack: BUILTIN_STUDIO_WORKFLOW_PACKS[0],
      metadata: { seriesTitle: "황녀의 검" },
    });

    expect(snap.totalGates).toBe(6);
    expect(snap.gates).toHaveLength(6);
    expect(snap.passCount).toBe(6);
    expect(snap.warnCount).toBe(0);
    expect(snap.failCount).toBe(0);
    expect(snap.overallStatus).toBe("pass");
    expect(snap.releaseApproved).toBe(true);
    expect(snap.releaseDecision).toBe("approved");
    expect(snap.passportVerified).toBe(true);
    expect(snap.passportSha256Hex).toMatch(/^[0-9a-f]{64}$/);
    expect(snap.passportShortHash).toBe(snap.passportSha256Hex.slice(0, 12));
    expect(snap.blockers).toHaveLength(0);
  });

  it("2. 4종 내장 워크플로우 팩 모두 6/6 통과하고 팩별로 고유한 SHA-256 여권을 발급한다", async () => {
    const snapshots = await Promise.all(
      BUILTIN_STUDIO_WORKFLOW_PACKS.map((pack) => runLiveEpisodePreflightBridge({ pack })),
    );
    const digests = new Set(snapshots.map((s) => s.passportSha256Hex));
    expect(digests.size).toBe(BUILTIN_STUDIO_WORKFLOW_PACKS.length);
    for (const snap of snapshots) {
      expect(snap.passCount).toBe(6);
      expect(snap.releaseApproved).toBe(true);
      expect(snap.passportVerified).toBe(true);
    }
  });

  it("3. 동일 입력으로 반복 호출하면 비트 단위로 동일한 출고 여권과 게이트 지문을 결정론적으로 반환한다", async () => {
    const input = {
      pack: BUILTIN_STUDIO_WORKFLOW_PACKS[1],
      metadata: { seriesTitle: "카페 오후 3시", episodeId: "ep-det-01" },
    };
    const first = await runLiveEpisodePreflightBridge(input);
    const second = await runLiveEpisodePreflightBridge(input);
    expect(first.passportSha256Hex).toBe(second.passportSha256Hex);
    expect(first.gates.map((g) => g.digestHex)).toEqual(second.gates.map((g) => g.digestHex));
    expect(first.headlineKo).toBe(second.headlineKo);
  });

  it("4. 6대 게이트 식별자가 Wave 142·144·150·154·160·161 전체를 정확히 포함한다", async () => {
    const snap = await runLiveEpisodePreflightBridge({ pack: BUILTIN_STUDIO_WORKFLOW_PACKS[0] });
    expect(snap.gates.map((g) => g.id)).toEqual([
      "wave142-oled-contrast",
      "wave144-rights-bom",
      "wave150-preflight-dag",
      "wave154-accessibility",
      "wave160-telemetry-memory",
      "wave161-multilingual-reflow",
    ]);
    for (const gate of snap.gates) {
      expect(gate.digestHex).toMatch(/^[0-9a-f]{64}$/);
    }
  });

  it("5. Wave 160 거버너가 105종 라이브 엔진과 초기 번들 누수 0.0 KiB를 실측 보고한다", async () => {
    const snap = await runLiveEpisodePreflightBridge({ pack: BUILTIN_STUDIO_WORKFLOW_PACKS[0] });
    const w160 = snap.gates.find((g) => g.id === "wave160-telemetry-memory");
    expect(snap.liveEngineCount).toBe(105);
    expect(snap.zeroEagerLeakKib).toBe(0);
    expect(w160?.status).toBe("pass");
    expect(w160?.metrics.engineCount).toBe(105);
    expect(w160?.metrics.eagerLeakKib).toBe(0);
    expect(w160?.metrics.memoryBudgetSatisfied).toBe(true);
  });

  it("6. 헤드라인과 모든 게이트 요약이 번역투 없는 자연스러운 한국어를 유지한다", async () => {
    const snap = await runLiveEpisodePreflightBridge({ pack: BUILTIN_STUDIO_WORKFLOW_PACKS[2] });
    const texts = [snap.headlineKo, ...snap.gates.map((g) => g.summaryKo)];
    for (const text of texts) {
      expect(text.length).toBeGreaterThan(8);
      expect(text).not.toMatch(/하는 것을 가능하게|직관적인 경험을 제공|원활한 워크플로우를 보장/);
    }
  });

  it("7. pack.rightsBom에 CC-BY-NC 어셋이 있으면 Wave 144가 차단하고 Wave 150 출고 여권까지 차단 전파한다", async () => {
    const snap = await runLiveEpisodePreflightBridge({
      pack: makeNonCommercialPack("CC-BY-NC"),
      metadata: { seriesTitle: "비상업 혼입 검증" },
    });

    const w144 = snap.gates.find((g) => g.id === "wave144-rights-bom");
    const w150 = snap.gates.find((g) => g.id === "wave150-preflight-dag");
    expect(w144?.status).toBe("fail");
    expect(w144?.blockerCount).toBeGreaterThanOrEqual(1);
    expect(w144?.metrics.exportCleared).toBe(false);
    expect(w150?.status).toBe("fail");
    expect(snap.releaseApproved).toBe(false);
    expect(snap.releaseDecision).toBe("blocked");
    expect(snap.passportVerified).toBe(true);
    expect(snap.failCount).toBeGreaterThanOrEqual(2);
    expect(snap.blockers.some((b) => b.gateId === "wave144-rights-bom" && b.severity === "blocker")).toBe(true);
  });

  it("8. metadata.extraAssets에 GPL-3.0 어셋을 추가해도 Wave 144 상업 출고 차단이 동작한다", async () => {
    const snap = await runLiveEpisodePreflightBridge({
      pack: BUILTIN_STUDIO_WORKFLOW_PACKS[0],
      metadata: {
        extraAssets: [
          { assetLabel: "GPL 오픈소스 식자 폰트", license: "GPL-3.0", category: "font-typeface" },
        ],
      },
    });
    const w144 = snap.gates.find((g) => g.id === "wave144-rights-bom");
    expect(w144?.status).toBe("fail");
    expect(snap.releaseApproved).toBe(false);
    expect(snap.blockers.some((b) => b.titleKo.includes("GPL 오픈소스 식자 폰트"))).toBe(true);
  });

  it("9. 만료된 상업 어셋(expiresOnIso < releaseDateIso)은 Wave 144 라이선스 만료 차단을 발생시킨다", async () => {
    const snap = await runLiveEpisodePreflightBridge({
      pack: BUILTIN_STUDIO_WORKFLOW_PACKS[0],
      metadata: {
        releaseDateIso: "2026-11-28",
        extraAssets: [
          {
            assetLabel: "만료된 3D 대성당 배경",
            license: "COMMERCIAL",
            category: "3d-background",
            expiresOnIso: "2026-06-01",
          },
        ],
      },
    });
    const w144 = snap.gates.find((g) => g.id === "wave144-rights-bom");
    expect(w144?.status).toBe("fail");
    expect(snap.releaseApproved).toBe(false);
    expect(snap.blockers.some((b) => b.titleKo.includes("만료된 3D 대성당 배경"))).toBe(true);
  });

  it("10. 팀 계약 좌석 초과(activeTeamSeatsUsed > seatLimit)를 Wave 144가 실측 차단한다", async () => {
    const snap = await runLiveEpisodePreflightBridge({
      pack: BUILTIN_STUDIO_WORKFLOW_PACKS[0],
      metadata: {
        extraAssets: [
          {
            assetLabel: "팀 공유 프로 브러시",
            license: "COMMERCIAL",
            seatLimit: 3,
            activeTeamSeatsUsed: 7,
          },
        ],
      },
    });
    const w144 = snap.gates.find((g) => g.id === "wave144-rights-bom");
    expect(w144?.status).toBe("fail");
    expect(snap.releaseApproved).toBe(false);
  });

  it("11. 투명 여백 위 어두운 먹선(hasTransparentDarkInk)은 Wave 142 OLED 다크모드 결함과 자동 보정안을 탐지한다", async () => {
    const snap = await runLiveEpisodePreflightBridge({
      pack: BUILTIN_STUDIO_WORKFLOW_PACKS[2],
      metadata: {
        cuts: [
          {
            cutId: "dark-cut-1",
            labelKo: "심야 투명 효과음 컷",
            meanLuma: 0.04,
            hasTransparentDarkInk: true,
            foregroundSrgba: { r: 10, g: 10, b: 14, a: 1 },
          },
        ],
      },
    });
    const w142 = snap.gates.find((g) => g.id === "wave142-oled-contrast");
    expect(w142?.status).toBe("fail");
    expect(Number(w142?.metrics.defectCount)).toBeGreaterThanOrEqual(1);
    expect(Number(w142?.metrics.autoRemediationCount)).toBeGreaterThanOrEqual(1);
    expect(snap.releaseApproved).toBe(false);
    expect(snap.blockers.some((b) => b.gateId === "wave142-oled-contrast")).toBe(true);
  });

  it("12. 암전 컷(0.02) 직후 순백 플래시 컷(0.96) + 좁은 여백(20px)은 Wave 142 눈부심 충격을 잡아낸다", async () => {
    const snap = await runLiveEpisodePreflightBridge({
      pack: BUILTIN_STUDIO_WORKFLOW_PACKS[0],
      metadata: {
        cuts: [
          { cutId: "c-black", labelKo: "암전 컷", meanLuma: 0.02, gutterBeforePx: 0 },
          { cutId: "c-flash", labelKo: "순백 폭발 컷", meanLuma: 0.96, gutterBeforePx: 20 },
        ],
      },
    });
    const w142 = snap.gates.find((g) => g.id === "wave142-oled-contrast");
    expect(w142?.status).not.toBe("pass");
    expect(Number(w142?.metrics.defectCount)).toBeGreaterThanOrEqual(1);
    expect(snap.blockers.some((b) => b.gateId === "wave142-oled-contrast")).toBe(true);
  });

  it("13. 청각 의미가 비어 있는 시각 효과음(sfxGlyph만 존재)은 Wave 154 KWCAG/WCAG 접근성 경고로 포착된다", async () => {
    const snap = await runLiveEpisodePreflightBridge({
      pack: BUILTIN_STUDIO_WORKFLOW_PACKS[0],
      metadata: {
        cuts: [
          {
            cutId: "sfx-no-meaning",
            labelKo: "폭발 효과음 컷",
            meanLuma: 0.55,
            sfxGlyph: "콰아앙!",
            sfxMeaningKo: "",
          },
        ],
      },
    });
    const w154 = snap.gates.find((g) => g.id === "wave154-accessibility");
    expect(w154?.status).toBe("warn");
    expect(w154?.warningCount).toBeGreaterThanOrEqual(1);
    expect(snap.overallStatus).toBe("warn");
    expect(snap.blockers.some((b) => b.gateId === "wave154-accessibility" && b.severity === "warning")).toBe(true);
  });

  it("14. 동일 배경이 연속되는 컷에서 Wave 154가 중복 배경 해설을 생략하고 3개국어 접근성을 통과한다", async () => {
    const snap = await runLiveEpisodePreflightBridge({
      pack: BUILTIN_STUDIO_WORKFLOW_PACKS[0],
      metadata: {
        cuts: [
          {
            cutId: "rooftop-1",
            labelKo: "옥상 원경",
            meanLuma: 0.5,
            settingKo: "비 내리는 옥상",
            settingEn: "Rainy rooftop",
            settingJa: "雨の屋上",
            sfxGlyph: "우르릉",
            sfxMeaningKo: "멀리서 천둥이 울리는 소리",
          },
          {
            cutId: "rooftop-2",
            labelKo: "옥상 클로즈업",
            meanLuma: 0.52,
            settingKo: "비 내리는 옥상",
            settingEn: "Rainy rooftop",
            settingJa: "雨の屋上",
          },
        ],
      },
    });
    const w154 = snap.gates.find((g) => g.id === "wave154-accessibility");
    expect(w154?.status).toBe("pass");
    expect(w154?.metrics.kwcag22Compliant).toBe(true);
    expect(w154?.metrics.eaaCompliant).toBe(true);
    expect(w154?.summaryKo).toContain("중복 배경 생략 1컷");
  });

  it("15. OPFS 로컬 저장소 사용률이 95% 이상이면 Wave 160이 출고를 차단하고 Wave 150으로 전파한다", async () => {
    const snap = await runLiveEpisodePreflightBridge({
      pack: BUILTIN_STUDIO_WORKFLOW_PACKS[0],
      metadata: {
        opfsStorage: { usedBytes: 970, quotaBytes: 1000, unsyncedEpisodeCount: 2 },
      },
    });
    const w160 = snap.gates.find((g) => g.id === "wave160-telemetry-memory");
    expect(w160?.status).toBe("fail");
    expect(w160?.metrics.opfsUsagePercent).toBe(97);
    expect(w160?.summaryKo).toContain("미동기화 2화");
    expect(snap.releaseApproved).toBe(false);
    expect(snap.blockers.some((b) => b.gateId === "wave160-telemetry-memory" && b.severity === "blocker")).toBe(true);
  });

  it("16. OPFS 사용률이 88% 주의 구간이면 Wave 160은 warn을 보고하고 출고 여권은 조건부/무결성 검증을 유지한다", async () => {
    const snap = await runLiveEpisodePreflightBridge({
      pack: BUILTIN_STUDIO_WORKFLOW_PACKS[0],
      metadata: {
        opfsStorage: { usedBytes: 880, quotaBytes: 1000, unsyncedEpisodeCount: 1 },
      },
    });
    const w160 = snap.gates.find((g) => g.id === "wave160-telemetry-memory");
    expect(w160?.status).toBe("warn");
    expect(snap.overallStatus).toBe("warn");
    expect(snap.failCount).toBe(0);
    expect(snap.passportVerified).toBe(true);
    expect(snap.blockers.some((b) => b.gateId === "wave160-telemetry-memory" && b.severity === "warning")).toBe(true);
  });

  it("17. Wave 161이 지정된 로케일 목록과 극단적 인도네시아어 텍스트 확장을 실측 검증하면서 얼굴 가림 0px²를 지킨다", async () => {
    const longId =
      "Kalimat bahasa Indonesia yang sangat panjang sekali sampai jauh melampaui kapasitas ekspansi maksimum panel ini sehingga sistem wajib menandai peringatan resmi bagi editor sebelum penerbitan global dilakukan tanpa kecuali sedikit pun dan harus ditinjau ulang dengan sangat teliti agar tidak terpotong di layar ponsel pembaca!";
    const snap = await runLiveEpisodePreflightBridge({
      pack: BUILTIN_STUDIO_WORKFLOW_PACKS[3],
      metadata: {
        targetLocales: ["ko", "en", "id"],
        dialogues: [
          {
            dialogueId: "dlg-long-id",
            cutIndex: 0,
            speakerNameKo: "주인공",
            textKo: "짧은 대사.",
            localizedTexts: { ko: "짧은 대사.", en: "Short line.", id: longId },
          },
        ],
      },
    });
    const w161 = snap.gates.find((g) => g.id === "wave161-multilingual-reflow");
    expect(w161?.metrics.localesAudited).toBe(3);
    expect(w161?.metrics.zeroOcclusionAllLocales).toBe(true);
    expect(w161?.metrics.worstCaseLocale).toBe("id");
  });

  it("18. 실제 대사 1글자만 변경돼도 Wave 150 출고 여권 SHA-256 해시가 즉시 변경된다", async () => {
    const base = await runLiveEpisodePreflightBridge({
      pack: BUILTIN_STUDIO_WORKFLOW_PACKS[0],
      metadata: {
        dialogues: [{ dialogueId: "d1", cutIndex: 0, speakerNameKo: "주인공", textKo: "출발하자." }],
      },
    });
    const mutated = await runLiveEpisodePreflightBridge({
      pack: BUILTIN_STUDIO_WORKFLOW_PACKS[0],
      metadata: {
        dialogues: [{ dialogueId: "d1", cutIndex: 0, speakerNameKo: "주인공", textKo: "출발하자!" }],
      },
    });
    expect(base.passportSha256Hex).not.toBe(mutated.passportSha256Hex);
  });
});

describe("StudioWave100MasterCockpitCard 예시 출고 점검 UI", () => {
  it("19. 예시 배지와 44px 터치 타깃의 예시 점검 버튼을 렌더링한다", () => {
    render(
      createElement(StudioWave100MasterCockpitCard, {
        seriesTitle: "황녀의 검",
        pack: BUILTIN_STUDIO_WORKFLOW_PACKS[0],
      }),
    );

    expect(screen.getByTestId("wave100-master-status-badge").textContent).toContain(
      "예시 기준 충족",
    );
    const btn = screen.getByTestId("wave100-run-live-preflight-btn");
    expect(btn.textContent).toContain("예시 출고 점검");
    expect(btn.className).toContain("min-h-11");
    expect(btn.className).not.toContain("transition-all");
    expect(btn.className).toContain("motion-reduce:transition-none");
  });

  it("20. 버튼 클릭 시 6대 실전 엔진을 지연 실행해 6/6 통과와 12자리 SHA-256 출고 여권을 표시한다", async () => {
    render(
      createElement(StudioWave100MasterCockpitCard, {
        seriesTitle: "황녀의 검",
        pack: BUILTIN_STUDIO_WORKFLOW_PACKS[0],
      }),
    );

    fireEvent.click(screen.getByTestId("wave100-run-live-preflight-btn"));

    await waitFor(() => {
      expect(screen.getByTestId("wave100-live-pass-badge").textContent).toContain("6/6 통과");
    });

    const passportEl = screen.getByTestId("wave100-live-passport-hash");
    expect(passportEl.textContent).toMatch(/예시 기록 해시: [0-9a-f]{12} \(검증 완료\)/);
    expect(screen.getByTestId("wave100-live-preflight-summary").textContent).toContain("예시 결과: 6/6 통과");
    expect(screen.queryByText(/실원고|출고 준비 완료|출고 진위 확인/u)).toBeNull();
  });

  it("21. 점진 노출 details 안에 6개 게이트 개별 행과 105종 라이브 엔진 수를 표시한다", async () => {
    render(
      createElement(StudioWave100MasterCockpitCard, {
        seriesTitle: "로판 1화",
        pack: BUILTIN_STUDIO_WORKFLOW_PACKS[0],
      }),
    );

    fireEvent.click(screen.getByTestId("wave100-run-live-preflight-btn"));

    await waitFor(() => {
      expect(screen.getByTestId("wave100-live-preflight-details")).toBeTruthy();
    });

    const details = screen.getByTestId("wave100-live-preflight-details") as HTMLDetailsElement;
    expect(details.querySelector("summary")?.textContent).toContain("라이브 엔진 105종");
    details.open = true;

    const gateIds = [
      "wave142-oled-contrast",
      "wave144-rights-bom",
      "wave150-preflight-dag",
      "wave154-accessibility",
      "wave160-telemetry-memory",
      "wave161-multilingual-reflow",
    ];
    for (const id of gateIds) {
      expect(screen.getByTestId(`wave100-live-gate-${id}`)).toBeTruthy();
      expect(screen.getByTestId(`wave100-live-gate-status-${id}`).textContent).toBe("통과");
    }
  });

  it("22. 비상업(CC-BY-NC) 어셋이 섞인 팩을 점검하면 차단 배지·상세 자동 펼침·조치 필요 목록을 표시한다", async () => {
    render(
      createElement(StudioWave100MasterCockpitCard, {
        seriesTitle: "권리 차단 검증작",
        pack: makeNonCommercialPack("CC-BY-NC"),
      }),
    );

    fireEvent.click(screen.getByTestId("wave100-run-live-preflight-btn"));

    await waitFor(() => {
      expect(screen.getByTestId("wave100-live-blockers-list")).toBeTruthy();
    });

    const details = screen.getByTestId("wave100-live-preflight-details") as HTMLDetailsElement;
    expect(details.open).toBe(true);
    expect(screen.getByTestId("wave100-live-gate-status-wave144-rights-bom").textContent).toBe("차단");
    expect(screen.getByTestId("wave100-live-gate-status-wave150-preflight-dag").textContent).toBe("차단");
    expect(screen.getByTestId("wave100-live-pass-badge").textContent).toContain("차단");
    expect(screen.getByTestId("wave100-live-blockers-list").textContent).toContain("개인 비상업 하늘 브러시");
  });

  it("23. episodeMetadata의 OLED 결함 + OPFS 96% 포화가 UI의 다중 게이트 차단으로 실시간 반영된다", async () => {
    render(
      createElement(StudioWave100MasterCockpitCard, {
        seriesTitle: "복합 장애 점검작",
        pack: BUILTIN_STUDIO_WORKFLOW_PACKS[2],
        episodeMetadata: {
          cuts: [
            {
              cutId: "cut-oled-bad",
              labelKo: "투명 야간 컷",
              meanLuma: 0.03,
              hasTransparentDarkInk: true,
              foregroundSrgba: { r: 8, g: 8, b: 10, a: 1 },
            },
          ],
          opfsStorage: { usedBytes: 960, quotaBytes: 1000, unsyncedEpisodeCount: 3 },
        },
      }),
    );

    fireEvent.click(screen.getByTestId("wave100-run-live-preflight-btn"));

    await waitFor(() => {
      expect(screen.getByTestId("wave100-live-gate-status-wave142-oled-contrast").textContent).toBe("차단");
    });

    expect(screen.getByTestId("wave100-live-gate-status-wave160-telemetry-memory").textContent).toBe("차단");
    expect(screen.getByTestId("wave100-live-gate-status-wave150-preflight-dag").textContent).toBe("차단");
  });

  it("24. 활성 pack prop이 바뀌면 이전 팩의 점검 결과를 숨기고 새 팩 안내로 초기화한다", async () => {
    const { rerender } = render(
      createElement(StudioWave100MasterCockpitCard, {
        seriesTitle: "팩 전환 테스트",
        pack: BUILTIN_STUDIO_WORKFLOW_PACKS[0],
      }),
    );

    fireEvent.click(screen.getByTestId("wave100-run-live-preflight-btn"));
    await waitFor(() => {
      expect(screen.getByTestId("wave100-live-preflight-result")).toBeTruthy();
    });

    rerender(
      createElement(StudioWave100MasterCockpitCard, {
        seriesTitle: "팩 전환 테스트",
        pack: BUILTIN_STUDIO_WORKFLOW_PACKS[1],
      }),
    );

    expect(screen.queryByTestId("wave100-live-preflight-result")).toBeNull();
    expect(screen.getByTestId("wave100-live-preflight-summary").textContent).toContain(
      BUILTIN_STUDIO_WORKFLOW_PACKS[1].name,
    );
  });

  it("25. 카드 마크업에 원시 색상(#hex/rgb/hsl)이나 transition-all이 존재하지 않는다", async () => {
    const { container } = render(
      createElement(StudioWave100MasterCockpitCard, {
        seriesTitle: "토큰 위생 검증",
        pack: BUILTIN_STUDIO_WORKFLOW_PACKS[0],
      }),
    );

    fireEvent.click(screen.getByTestId("wave100-run-live-preflight-btn"));
    await waitFor(() => {
      expect(screen.getByTestId("wave100-live-preflight-result")).toBeTruthy();
    });

    const html = container.innerHTML;
    expect(html).not.toMatch(/transition-all/);
    expect(html).not.toMatch(/style="[^"]*(?:#[0-9a-fA-F]{3,8}|rgba?\(|hsla?\()/i);
  });

  it("26. seriesTitle이 생략되어도 팩 이름으로 안전하게 동작하고 재점검이 가능하다", async () => {
    render(
      createElement(StudioWave100MasterCockpitCard, {
        pack: BUILTIN_STUDIO_WORKFLOW_PACKS[3],
      }),
    );

    const btn = screen.getByTestId("wave100-run-live-preflight-btn");
    fireEvent.click(btn);
    await waitFor(() => {
      expect(screen.getByTestId("wave100-live-pass-badge").textContent).toContain("6/6 통과");
    });

    const firstHash = screen.getByTestId("wave100-live-passport-hash").textContent;
    fireEvent.click(btn);
    await waitFor(() => {
      expect(screen.getByTestId("wave100-live-passport-hash").textContent).toBe(firstHash);
    });
  });

  it("27. 확장 출고 보조 점검 14종(WAL 증명·36항목·규격·WOTS+·인쇄·PDF/X-4·무빙툰·앱 마켓)이 함께 실행된다", async () => {
    const snap = await runLiveEpisodePreflightBridge({
      pack: BUILTIN_STUDIO_WORKFLOW_PACKS[0],
      metadata: { seriesTitle: "확장 출고 점검작" },
    });
    expect(snap.extendedChecks).toBeDefined();
    expect(snap.extendedChecks?.length).toBe(14);
    const failedChecks = (snap.extendedChecks ?? [])
      .filter((item) => !item.passed)
      .map((item) => `${item.id}: ${item.summaryKo}`);
    expect(failedChecks).toEqual([]);
  });
});
