import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { buildStudioStageMcpRightsBomManifest } from "./studio-stage-continuity";
import {
  evaluateStudioStageMcpPackBudget,
  resolveGenreStarterBundleSpawnPlan,
  STUDIO_STAGE_CROSS_MCP_QUICK_CARDS,
  STUDIO_STAGE_GENRE_STARTER_BUNDLES,
  STUDIO_STAGE_MESHY_PROP_PACK,
  STUDIO_STAGE_VERIFIED_PROP_PACK,
  STUDIO_STAGE_TRIPO_SET_EXTRAS,
  STUDIO_STAGE_TRIPO_SET_PACK,
  STAGE_ILLUSTRATED_LOCATIONS,
} from "./studio-stage-mcp-asset-packs";
import { WEBTOON_STAGE_FOLDER } from "./studio-stage-illustrated-models";

function resolveRepoRoot(): string {
  let cursor = process.cwd();
  for (let i = 0; i < 6; i += 1) {
    if (existsSync(path.join(cursor, "pnpm-workspace.yaml"))) return cursor;
    cursor = path.dirname(cursor);
  }
  return process.cwd();
}

describe("studio-stage-mcp-asset-packs", () => {
  it("장면 도우미와 장르 묶음이 같은 배경의 기기별 원본을 쓰고 실제 바이트로 출처와 예산을 계산한다", () => {
    const root = resolveRepoRoot();
    const manifest: { assets: { id: string; aiModel: string; heightMeters: number;
      desktop: { score: number; sha256: string }; mobile: { score: number; sha256: string } }[] } =
      JSON.parse(readFileSync(path.join(root, "apps/web/public", WEBTOON_STAGE_FOLDER, "webtoon-scene-manifest.json"), "utf8"));
    const { desktop, mobile } = STAGE_ILLUSTRATED_LOCATIONS;
    for (const [index, entry] of desktop.entries()) {
      const small = mobile[index];
      const source = manifest.assets.find(item => item.id === entry.id);
      expect(source?.aiModel).toMatch(/^meshy-/u);
      expect(small.id).toBe(entry.id);
      expect(small.byteLength).toBeLessThan(entry.byteLength);
      for (const [profile, variant] of [["desktop", entry], ["mobile", small]] as const) {
        expect(variant.providerId).toBe("meshy-3d");
        expect(variant.furnitureHeightMeters).toBe(source?.heightMeters);
        const bytes = readFileSync(path.join(root, variant.relativeDiskPath));
        expect(variant.byteLength).toBe(bytes.byteLength);
        expect(variant.sha256).toBe(createHash("sha256").update(bytes).digest("hex"));
        expect(source?.[profile]).toMatchObject({ score: 100, sha256: variant.sha256, triangles: variant.triangles });
        const recipes = STUDIO_STAGE_GENRE_STARTER_BUNDLES.filter(item => item.assetIds.includes(entry.id));
        expect(recipes.length).toBeGreaterThan(0);
        for (const recipe of recipes) {
          const [place] = resolveGenreStarterBundleSpawnPlan(recipe.id, [], profile);
          expect(place).toBe(variant);
          expect(resolveGenreStarterBundleSpawnPlan(recipe.id, [small.id], profile)).not.toContain(variant);
        }
      }
      const pair = [small, entry, small];
      expect(evaluateStudioStageMcpPackBudget(pair)).toMatchObject({
        totalKilobytes: Math.round((entry.byteLength + small.byteLength) / 1024),
        totalTriangles: entry.triangles + 2 * small.triangles, selectedCount: 3,
      });
      expect(buildStudioStageMcpRightsBomManifest(pair).records.map(record => record.sha256Short))
        .toEqual([small.sha256.slice(0, 12), entry.sha256.slice(0, 12)]);
      const forged = [{ id: "wrong-room", sha256: small.sha256 }];
      expect(buildStudioStageMcpRightsBomManifest(forged).uncataloguedCount).toBe(1);
      expect(evaluateStudioStageMcpPackBudget(forged).selectedCount).toBe(0);
    }
  });

  const repoRoot = resolveRepoRoot();

  it("배경 20종과 손 소품·반려동물을 포함한 소품 42종의 원본 크기와 해시, 품질 점수를 확인한다", () => {
    expect(STUDIO_STAGE_TRIPO_SET_PACK).toHaveLength(20);
    expect(STUDIO_STAGE_TRIPO_SET_EXTRAS).toHaveLength(14);
    expect(STUDIO_STAGE_MESHY_PROP_PACK).toHaveLength(41);
    expect(STUDIO_STAGE_VERIFIED_PROP_PACK).toHaveLength(42);
    expect(STUDIO_STAGE_VERIFIED_PROP_PACK.filter(item => item.providerId === "meshy-3d")).toEqual(STUDIO_STAGE_MESHY_PROP_PACK);
    expect(STUDIO_STAGE_VERIFIED_PROP_PACK.filter(item => item.providerId === "tripo-3d")).toMatchObject([{
      id: "webtoon-peony-bouquet", furnitureHeightMeters: 0.42,
      tripoTaskId: expect.stringMatching(/^[0-9a-f-]{36}$/u), tripoModelId: expect.stringMatching(/^[0-9a-f-]{36}$/u),
      socketBinding: { slot: "rightHand", localOffsetMeters: [0, -0.085, 0] },
    }]);

    const tripoTaskIds = new Set<string>();
    const tripoModelIds = new Set<string>();
    for (const extra of STUDIO_STAGE_TRIPO_SET_EXTRAS) {
      expect(extra.tripoTaskId).toMatch(/^[0-9a-f-]{36}$/);
      expect(extra.tripoModelId).toMatch(/^[0-9a-f-]{36}$/);
      tripoTaskIds.add(extra.tripoTaskId!);
      tripoModelIds.add(extra.tripoModelId!);
    }
    expect(tripoTaskIds.size).toBe(STUDIO_STAGE_TRIPO_SET_EXTRAS.length);
    expect(tripoModelIds.size).toBe(STUDIO_STAGE_TRIPO_SET_EXTRAS.length);

    for (const entry of [...STUDIO_STAGE_TRIPO_SET_PACK, ...STUDIO_STAGE_VERIFIED_PROP_PACK]) {
      expect(entry.kind).toBe("stage-prop");
      expect(entry.defaultHeightMeters).toBeNull();
      expect(entry.glbforgeScore).toBe(100);
      expect(entry.triangles).toBeGreaterThan(0);
      expect(entry.triangles).toBeLessThanOrEqual(30_000);
      expect(entry.assetUrl.startsWith("/models/")).toBe(true);

      const fullPath = path.join(repoRoot, entry.relativeDiskPath);
      expect(existsSync(fullPath)).toBe(true);
      const buf = readFileSync(fullPath);
      expect(buf.byteLength).toBe(entry.byteLength);
      const digest = createHash("sha256").update(buf).digest("hex");
      expect(digest).toBe(entry.sha256);
    }
  });

  it("모든 소품에 장착 지점이 있고 중복을 뺀 장르별 묶음에 빠진 소품이 없다", () => {
    const taskIds = new Set<string>();
    for (const prop of STUDIO_STAGE_MESHY_PROP_PACK) {
      expect(prop.meshyTaskId).toMatch(/^[0-9a-f-]{36}$/);
      taskIds.add(prop.meshyTaskId!);
      expect(prop.socketBinding).toBeDefined();
      expect(prop.socketBinding?.labelKo.length).toBeGreaterThan(2);
      expect(prop.socketBinding?.localOffsetMeters).toHaveLength(3);
    }
    expect(taskIds.size).toBe(STUDIO_STAGE_MESHY_PROP_PACK.length);

    expect(STUDIO_STAGE_GENRE_STARTER_BUNDLES).toHaveLength(30);
    const walk = resolveGenreStarterBundleSpawnPlan("palace-pets", []);
    expect(walk.map(item => item.id)).toEqual([
      "tripo-stage-rofan-courtyard", "webtoon-ribbon-cat", "webtoon-scarf-corgi", "webtoon-strawberry-gelato",
    ]);
    expect(walk.slice(1).map(item => item.socketBinding?.slot)).toEqual(["floorSnap", "floorSnap", "rightHand"]);
    expect(walk.reduce((sum, item) => sum + item.triangles, 0)).toBeLessThan(100_000);
    for (const prop of walk.slice(1)) {
      const thumb = readFileSync(path.join(repoRoot, "apps/web/public", prop.thumbnailUrl ?? ""));
      expect(thumb.subarray(8, 12).toString()).toBe("WEBP");
    }
    expect(resolveGenreStarterBundleSpawnPlan("graduation-photo", ["meshy-prop-handheld-smartphone"]).map(item => item.id))
      .toEqual(["tripo-stage-classroom-kit", "webtoon-peony-bouquet"]);
    const bundledIds = new Set(STUDIO_STAGE_GENRE_STARTER_BUNDLES.flatMap((bundle) => bundle.assetIds));
    for (const prop of STUDIO_STAGE_VERIFIED_PROP_PACK) {
      expect(bundledIds.has(prop.id)).toBe(true);
    }
    for (const stage of STUDIO_STAGE_TRIPO_SET_EXTRAS) {
      expect(bundledIds.has(stage.id)).toBe(true);
    }
    const fullPlan = resolveGenreStarterBundleSpawnPlan("rofan-knight-oath", []);
    expect(fullPlan.map((item) => item.id)).toEqual([
      "tripo-stage-rofan-courtyard",
      "meshy-prop-fantasy-longsword",
      "meshy-prop-heater-shield",
    ]);

    const dedupPlan = resolveGenreStarterBundleSpawnPlan("rofan-knight-oath", [
      "tripo-stage-rofan-courtyard",
    ]);
    expect(dedupPlan.map((item) => item.id)).toEqual([
      "meshy-prop-fantasy-longsword",
      "meshy-prop-heater-shield",
    ]);

    const cafePlan = resolveGenreStarterBundleSpawnPlan("modern-cafe-creator", []);
    expect(cafePlan.map((item) => item.id)).toEqual([
      "webtoon-coffeehouse",
      "meshy-prop-cafe-bistro-table",
      "meshy-prop-open-laptop",
      "meshy-prop-iced-coffee-cup",
    ]);

    const noirPlan = resolveGenreStarterBundleSpawnPlan("noir-detective-nightshift", [
      "tripo-stage-detective-office",
    ]);
    expect(noirPlan.map((item) => item.id)).toEqual([
      "meshy-prop-open-laptop",
      "meshy-prop-adventurer-goggles",
    ]);

    const interiorPropsBudget = evaluateStudioStageMcpPackBudget([
      "meshy-prop-atelier-desk-lamp",
      "meshy-prop-cafe-espresso-machine",
    ]);
    expect(interiorPropsBudget.selectedCount).toBe(2);
    expect(interiorPropsBudget.totalTriangles).toBe(26_000);
    expect(interiorPropsBudget.grade).toBe("optimal");

    const academyPlan = resolveGenreStarterBundleSpawnPlan("academy-magical-afterschool", []);
    expect(academyPlan.map((item) => item.id)).toEqual([
      "tripo-stage-classroom-kit",
      "meshy-prop-korean-school-desk",
      "meshy-prop-classroom-chair",
      "meshy-prop-star-wand",
      "meshy-prop-cat-ear-headband",
    ]);

    const urbanPlan = resolveGenreStarterBundleSpawnPlan("urban-night-commute", []);
    expect(urbanPlan.map((item) => item.id)).toEqual([
      "webtoon-nightmart",
      "meshy-prop-street-vending-machine",
    ]);

    const arcanePlan = resolveGenreStarterBundleSpawnPlan("rofan-arcane-archive", [
      "tripo-stage-rofan-courtyard",
    ]);
    expect(arcanePlan.map((item) => item.id)).toEqual([
      "meshy-prop-fantasy-grimoire",
      "meshy-prop-atelier-desk-lamp",
    ]);

    const dessertPlan = resolveGenreStarterBundleSpawnPlan("boutique-dessert-cafe", []);
    expect(dessertPlan.map((item) => item.id)).toEqual([
      "webtoon-patisserie",
      "meshy-prop-cafe-cake-display",
      "meshy-prop-convenience-counter",
      "meshy-prop-cafe-espresso-machine",
    ]);

    const creatorDeskPlan = resolveGenreStarterBundleSpawnPlan("creator-studio-desk", [
      "tripo-stage-classroom-kit",
    ]);
    expect(creatorDeskPlan.map((item) => item.id)).toEqual([
      "meshy-prop-korean-school-desk",
      "meshy-prop-classroom-chair",
      "meshy-prop-smartphone-tripod",
      "meshy-prop-open-laptop",
    ]);

    const genrePropsBudget = evaluateStudioStageMcpPackBudget([
      "meshy-prop-korean-school-desk",
      "meshy-prop-fantasy-grimoire",
      "meshy-prop-street-vending-machine",
    ]);
    expect(genrePropsBudget.selectedCount).toBe(3);
    expect(genrePropsBudget.totalTriangles).toBe(36_000);
    expect(genrePropsBudget.grade).toBe("optimal");

    const everydayPropsBudget = evaluateStudioStageMcpPackBudget([
      "meshy-prop-classroom-chair",
      "meshy-prop-cafe-cake-display",
      "meshy-prop-smartphone-tripod",
    ]);
    expect(everydayPropsBudget.selectedCount).toBe(3);
    expect(everydayPropsBudget.totalTriangles).toBe(42_500);
    expect(everydayPropsBudget.grade).toBe("optimal");

    const rooftopPlan = resolveGenreStarterBundleSpawnPlan("rooftop-afterschool-breeze", []);
    expect(rooftopPlan.map((item) => item.id)).toEqual([
      "webtoon-rooftop",
      "meshy-prop-rooftop-steel-bench",
      "meshy-prop-fantasy-lantern",
      "meshy-prop-street-vending-machine",
    ]);

    const conveniencePlan = resolveGenreStarterBundleSpawnPlan("late-night-convenience", [
      "webtoon-nightmart",
    ]);
    expect(conveniencePlan.map((item) => item.id)).toEqual([
      "meshy-prop-convenience-counter",
      "meshy-prop-cafe-bistro-table",
      "meshy-prop-street-vending-machine",
    ]);

    const lifestylePropsBudget = evaluateStudioStageMcpPackBudget([
      "meshy-prop-cafe-bistro-table",
      "meshy-prop-rooftop-steel-bench",
      "meshy-prop-fantasy-lantern",
      "meshy-prop-convenience-counter",
    ]);
    expect(lifestylePropsBudget.selectedCount).toBe(4);
    expect(lifestylePropsBudget.totalTriangles).toBe(61_624);
    expect(lifestylePropsBudget.grade).toBe("optimal");

    const rainyCommutePlan = resolveGenreStarterBundleSpawnPlan("rainy-school-commute", []);
    expect(rainyCommutePlan.map((item) => item.id)).toEqual([
      "tripo-stage-subway-turnstile",
      "meshy-prop-clear-umbrella",
      "meshy-prop-school-backpack",
      "meshy-prop-handheld-smartphone",
      "meshy-prop-iced-coffee-cup",
    ]);

    const rooftopBandPlan = resolveGenreStarterBundleSpawnPlan("rooftop-band-rehearsal", [
      "webtoon-rooftop",
      "meshy-prop-iced-coffee-cup",
    ]);
    expect(rooftopBandPlan.map((item) => item.id)).toEqual([
      "meshy-prop-rooftop-steel-bench",
      "meshy-prop-electric-guitar",
      "meshy-prop-idol-wireless-mic",
    ]);

    const handheldAndBackBudget = evaluateStudioStageMcpPackBudget([
      "meshy-prop-handheld-smartphone",
      "meshy-prop-clear-umbrella",
      "meshy-prop-iced-coffee-cup",
      "meshy-prop-school-backpack",
      "meshy-prop-katana-sheathed",
      "meshy-prop-electric-guitar",
    ]);
    expect(handheldAndBackBudget.selectedCount).toBe(6);
    expect(handheldAndBackBudget.totalTriangles).toBe(65_474);
    expect(handheldAndBackBudget.grade).toBe("optimal");

    const pochaNightPlan = resolveGenreStarterBundleSpawnPlan("korean-pocha-night", []);
    expect(pochaNightPlan.map((item) => item.id)).toEqual([
      "tripo-stage-pocha-street-tent",
      "meshy-prop-korean-pocha-table",
      "meshy-prop-street-vending-machine",
      "meshy-prop-fantasy-lantern",
    ]);

    const hanokMurimPlan = resolveGenreStarterBundleSpawnPlan("hanok-murim-pavilion", [
      "tripo-stage-hanok-daecheong-pavilion",
      "meshy-prop-katana-sheathed",
    ]);
    expect(hanokMurimPlan.map((item) => item.id)).toEqual([
      "meshy-prop-hanok-tea-tray",
      "meshy-prop-murim-jade-scroll",
    ]);

    const hunterRaidPlan = resolveGenreStarterBundleSpawnPlan("hunter-dungeon-raid", []);
    expect(hunterRaidPlan.map((item) => item.id)).toEqual([
      "tripo-stage-dungeon-boss-altar",
      "meshy-prop-fantasy-longsword",
      "meshy-prop-heater-shield",
      "meshy-prop-fantasy-lantern",
    ]);

    const medicalVipPlan = resolveGenreStarterBundleSpawnPlan("medical-drama-vip-ward", [
      "meshy-prop-open-laptop",
    ]);
    expect(medicalVipPlan).toEqual([]);

    const oktapPlan = resolveGenreStarterBundleSpawnPlan("seoul-oktap-starlight", []);
    expect(oktapPlan.map((item) => item.id)).toEqual([
      "tripo-stage-seoul-rooftop-oktap",
      "meshy-prop-korean-pocha-table",
      "meshy-prop-electric-guitar",
      "meshy-prop-fantasy-lantern",
    ]);

    const courtroomPlan = resolveGenreStarterBundleSpawnPlan("legal-thriller-courtroom", [
      "tripo-stage-supreme-courtroom",
    ]);
    expect(courtroomPlan).toEqual([]);

    const tripoExtrasBudget = evaluateStudioStageMcpPackBudget([
      "tripo-stage-pocha-street-tent",
      "tripo-stage-hanok-daecheong-pavilion",
      "tripo-stage-dungeon-boss-altar",
      "tripo-stage-vip-hospital-ward",
      "tripo-stage-seoul-rooftop-oktap",
      "tripo-stage-supreme-courtroom",
    ]);
    expect(tripoExtrasBudget.selectedCount).toBe(6);
    expect(tripoExtrasBudget.totalTriangles).toBe(100_397);
    expect(tripoExtrasBudget.grade).toBe("balanced");

    const koreanPropsBudget = evaluateStudioStageMcpPackBudget([
      "meshy-prop-korean-pocha-table",
      "meshy-prop-hanok-tea-tray",
      "meshy-prop-murim-jade-scroll",
    ]);
    expect(koreanPropsBudget.selectedCount).toBe(3);
    expect(koreanPropsBudget.totalTriangles).toBe(42_823);
    expect(koreanPropsBudget.grade).toBe("optimal");

    const idolStagePlan = resolveGenreStarterBundleSpawnPlan("kpop-idol-comeback-stage", []);
    expect(idolStagePlan.map((item) => item.id)).toEqual([
      "tripo-stage-idol-broadcast-stage",
      "meshy-prop-idol-wireless-mic",
      "meshy-prop-smartphone-tripod",
      "meshy-prop-electric-guitar",
    ]);

    const pcBangPlan = resolveGenreStarterBundleSpawnPlan("esports-pc-bang-duel", [
      "meshy-prop-handheld-smartphone",
    ]);
    expect(pcBangPlan.map((item) => item.id)).toEqual([
      "tripo-stage-korean-pc-bang-booth",
      "meshy-prop-gaming-headset",
      "meshy-prop-iced-coffee-cup",
    ]);

    const joseonPlan = resolveGenreStarterBundleSpawnPlan("joseon-royal-audience", []);
    expect(joseonPlan.map((item) => item.id)).toEqual([
      "tripo-stage-joseon-palace-throne",
      "meshy-prop-hanok-tea-tray",
      "meshy-prop-murim-jade-scroll",
      "meshy-prop-fantasy-lantern",
    ]);

    const penthousePlan = resolveGenreStarterBundleSpawnPlan("chaebol-penthouse-contract", [
      "meshy-prop-open-laptop",
    ]);
    expect(penthousePlan.map((item) => item.id)).toEqual([
      "tripo-stage-chaebol-penthouse-lounge",
      "meshy-prop-executive-contract-folio",
      "meshy-prop-atelier-desk-lamp",
    ]);

    const newKoreanStagesBudget = evaluateStudioStageMcpPackBudget([
      "tripo-stage-idol-broadcast-stage",
      "tripo-stage-joseon-palace-throne",
      "tripo-stage-korean-pc-bang-booth",
      "tripo-stage-chaebol-penthouse-lounge",
    ]);
    expect(newKoreanStagesBudget.selectedCount).toBe(4);
    expect(newKoreanStagesBudget.totalTriangles).toBe(67_171);
    expect(newKoreanStagesBudget.grade).toBe("optimal");

    const newHeroPropsBudget = evaluateStudioStageMcpPackBudget([
      "meshy-prop-idol-wireless-mic",
      "meshy-prop-gaming-headset",
      "meshy-prop-executive-contract-folio",
    ]);
    expect(newHeroPropsBudget.selectedCount).toBe(3);
    expect(newHeroPropsBudget.totalTriangles).toBe(40_067);
    expect(newHeroPropsBudget.grade).toBe("optimal");

    const policePlan = resolveGenreStarterBundleSpawnPlan("thriller-police-interrogation", []);
    expect(policePlan.map((item) => item.id)).toEqual([
      "tripo-stage-police-interrogation",
      "meshy-prop-executive-contract-folio",
      "meshy-prop-medical-chart-clipboard",
      "meshy-prop-atelier-desk-lamp",
    ]);

    const dancePracticePlan = resolveGenreStarterBundleSpawnPlan("kpop-trainee-dance-practice", [
      "meshy-prop-smartphone-tripod",
    ]);
    expect(dancePracticePlan).toEqual([]);

    const murimBambooPlan = resolveGenreStarterBundleSpawnPlan("murim-bamboo-sword-training", []);
    expect(murimBambooPlan.map((item) => item.id)).toEqual([
      "tripo-stage-murim-bamboo-courtyard",
      "meshy-prop-hunter-mana-dagger",
      "meshy-prop-katana-sheathed",
      "meshy-prop-murim-jade-scroll",
    ]);

    const glasshouseTeaPlan = resolveGenreStarterBundleSpawnPlan("rofan-glasshouse-tea-party", [
      "meshy-prop-hanok-tea-tray",
    ]);
    expect(glasshouseTeaPlan.map((item) => item.id)).toEqual([
      "tripo-stage-rofan-glasshouse-tea",
      "meshy-prop-joseon-royal-seal",
      "meshy-prop-fantasy-grimoire",
    ]);

    const genreExpansionStagesBudget = evaluateStudioStageMcpPackBudget([
      "tripo-stage-police-interrogation",
      "tripo-stage-kpop-dance-studio",
      "tripo-stage-murim-bamboo-courtyard",
      "tripo-stage-rofan-glasshouse-tea",
    ]);
    expect(genreExpansionStagesBudget.selectedCount).toBe(4);
    expect(genreExpansionStagesBudget.totalTriangles).toBe(60_347);
    expect(genreExpansionStagesBudget.grade).toBe("optimal");

    const genreExpansionPropsBudget = evaluateStudioStageMcpPackBudget([
      "meshy-prop-joseon-royal-seal",
      "meshy-prop-hunter-mana-dagger",
      "meshy-prop-idol-lightstick",
      "meshy-prop-medical-chart-clipboard",
    ]);
    expect(genreExpansionPropsBudget.selectedCount).toBe(4);
    expect(genreExpansionPropsBudget.totalTriangles).toBe(52_913);
    expect(genreExpansionPropsBudget.grade).toBe("optimal");

    const hallwayPlan = resolveGenreStarterBundleSpawnPlan("academy-hallway-locker-lunch", []);
    expect(hallwayPlan.map((item) => item.id)).toEqual([
      "tripo-stage-classroom-kit",
      "meshy-prop-school-steel-locker",
      "meshy-prop-convenience-bento-tray",
      "meshy-prop-school-backpack",
    ]);

    const shamanRiverPlan = resolveGenreStarterBundleSpawnPlan("seoul-shaman-river-mystery", [
      "meshy-prop-fantasy-lantern",
    ]);
    expect(shamanRiverPlan.map((item) => item.id)).toEqual([
      "tripo-stage-hanok-daecheong-pavilion",
      "meshy-prop-shaman-bronze-mirror",
      "meshy-prop-han-river-picnic-basket",
    ]);

    const koreanEverydayPropsBudget = evaluateStudioStageMcpPackBudget([
      "meshy-prop-convenience-bento-tray",
      "meshy-prop-school-steel-locker",
      "meshy-prop-han-river-picnic-basket",
      "meshy-prop-shaman-bronze-mirror",
    ]);
    expect(koreanEverydayPropsBudget.selectedCount).toBe(4);
    expect(koreanEverydayPropsBudget.totalTriangles).toBe(49_504);
    expect(koreanEverydayPropsBudget.grade).toBe("optimal");

    expect(resolveGenreStarterBundleSpawnPlan("unknown-bundle", [])).toEqual([]);
  });

  it("exposes cross-MCP workflow presets linking Tripo Studio and Meshy AI pipelines", () => {
    expect(STUDIO_STAGE_CROSS_MCP_QUICK_CARDS.length).toBeGreaterThanOrEqual(5);
    for (const card of STUDIO_STAGE_CROSS_MCP_QUICK_CARDS) {
      expect(card.titleKo.length).toBeGreaterThan(2);
      expect(card.zeroCreditTagKo.length).toBeGreaterThan(2);
      expect(card.summaryKo.length).toBeGreaterThan(2);
    }
  });
});
