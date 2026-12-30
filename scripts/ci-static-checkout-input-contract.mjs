import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { assertTrackedDocumentInputs, expandStageCheckoutInputs, fixtureGitEnvironment, sparsePatterns } from "./ci-checkout-test-helpers.mjs";

/** 문서 없는 preflight에서도 Git 인덱스만 권위로 사용하는지 독립 검증한다. */
export function assertTrackedDocumentCheckoutContract(typecheckJob) {
  const root = mkdtempSync(join(tmpdir(), "core-document-index-authority-"));
  const env = fixtureGitEnvironment(root);
  const path = "/docs/third-party/opencascade-lgpl.md";
  const relative = path.slice(1), absolute = join(root, relative);
  const git = (...args) => {
    const result = spawnSync("git", args, { cwd: root, env, encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  };
  try {
    git("init", "--quiet");
    mkdirSync(dirname(absolute), { recursive: true });
    writeFileSync(absolute, "정본 문서\n");
    writeFileSync(join(root, "package.json"), "{}\n");
    git("add", ".");
    const tree = git("write-tree");
    git("config", "core.sparseCheckout", "true");
    git("config", "core.sparseCheckoutCone", "false");
    writeFileSync(join(root, ".git/info/sparse-checkout"), `${sparsePatterns(typecheckJob).join("\n")}\n`);
    git("read-tree", "-mu", tree);
    assert.equal(existsSync(absolute), false, "typecheck lane은 foundation 문서 본문을 내려받지 않습니다.");
    assertTrackedDocumentInputs([path], { cwd: root, env });

    git("update-index", "--force-remove", "--", relative);
    mkdirSync(dirname(absolute), { recursive: true });
    writeFileSync(absolute, "추적되지 않은 파일\n");
    assert.equal(existsSync(absolute), true);
    assert.throws(() => assertTrackedDocumentInputs([path], { cwd: root, env }), /foundation 문서 정본이 Git 추적 목록에 없습니다/u);
  } finally { rmSync(root, { recursive: true, force: true }); }
}

/** 최초 checkout의 입력 소유권과 문서 없는 preflight를 실제 Git projection으로 검증한다. */
export function assertStaticCheckoutInputContract(staticJob, repoRoot, typecheckJob) {
  const asset = "/apps/web/public/assets/";
  const bundleSnapshots = ["theme-packs.*.json", "deploy-index.*.json"].map((file) => `${asset}3d/environments/bundle-v1/${file}`);
  const foundationInputs = [
    "/apps/web/public/assets/3d/environments/bundle-v1/deploy-index.b90b58fd4c87e9fddb2e39a7f1cbeb75ce93f0bc19f4f1cc053ac696e55e377c.json",
    "/apps/web/public/assets/3d/environments/bundle-v1/theme-packs.e855c272c15db1f75a7a398c93f01c9ce6ff27342f2b10b2707e4daf9abe3ce4.json",
    "/apps/web/public/assets/virtual-studio/studio-art-v11/cast/cgi-director-idle.webp",
    "/apps/web/public/assets/virtual-studio/studio-art-v11/cast/cgi-director-work.webp",
    "/apps/web/public/assets/virtual-studio/studio-art-v11/cast/chief-pd-idle.webp",
    "/apps/web/public/assets/virtual-studio/studio-art-v11/cast/chief-pd-work.webp",
    "/apps/web/public/assets/virtual-studio/studio-art-v11/cast/colorist-idle.webp",
    "/apps/web/public/assets/virtual-studio/studio-art-v11/cast/colorist-work.webp",
    "/apps/web/public/assets/virtual-studio/studio-art-v11/cast/line-artist-idle.webp",
    "/apps/web/public/assets/virtual-studio/studio-art-v11/cast/line-artist-work.webp",
    "/apps/web/public/assets/virtual-studio/studio-art-v11/diverse-creator-cast-clean-atlas.webp",
    "/apps/web/public/assets/virtual-studio/studio-art-v11/four-studio-themes-atlas.webp",
    "/apps/web/public/assets/virtual-studio/studio-art-v11/themes/cyber-neon-lab.webp",
    "/apps/web/public/assets/virtual-studio/studio-art-v11/themes/hanok-botanical-atelier.webp",
    "/apps/web/public/assets/virtual-studio/studio-art-v11/themes/lofi-cat-storyhouse.webp",
    "/apps/web/public/assets/virtual-studio/studio-art-v11/themes/seoul-editorial-hq.webp",
    "/apps/web/public/assets/virtual-studio/studio-art-v12/cast/action-mocap-actor-idle.webp",
    "/apps/web/public/assets/virtual-studio/studio-art-v12/cast/action-mocap-actor-work.webp",
    "/apps/web/public/assets/virtual-studio/studio-art-v12/cast/sound-letterer-idle.webp",
    "/apps/web/public/assets/virtual-studio/studio-art-v12/cast/sound-letterer-work.webp",
    "/apps/web/public/assets/virtual-studio/studio-art-v12/cast/story-writer-idle.webp",
    "/apps/web/public/assets/virtual-studio/studio-art-v12/cast/story-writer-work.webp",
    "/apps/web/public/assets/virtual-studio/studio-art-v12/cast/studio-cat-mascot-idle.webp",
    "/apps/web/public/assets/virtual-studio/studio-art-v12/cast/studio-cat-mascot-work.webp",
    "/apps/web/public/assets/virtual-studio/studio-art-v12/genre-studio-themes-atlas.webp",
    "/apps/web/public/assets/virtual-studio/studio-art-v12/specialist-cast-clean-atlas.webp",
    "/apps/web/public/assets/virtual-studio/studio-art-v12/themes/brooklyn-indie-comics-loft.webp",
    "/apps/web/public/assets/virtual-studio/studio-art-v12/themes/murim-bamboo-pavilion.webp",
    "/apps/web/public/assets/virtual-studio/studio-art-v12/themes/romance-palace-conservatory.webp",
    "/apps/web/public/assets/virtual-studio/studio-art-v12/themes/scifi-orbital-command.webp",
    "/apps/web/public/assets/virtual-studio/studio-art-v13/creator-emote-and-walk-sheet.webp",
    "/apps/web/public/assets/virtual-studio/studio-art-v13/emotes/celebrate-highfive.webp",
    "/apps/web/public/assets/virtual-studio/studio-art-v13/emotes/coffee-cat-break.webp",
    "/apps/web/public/assets/virtual-studio/studio-art-v13/emotes/crunch-flame-focus.webp",
    "/apps/web/public/assets/virtual-studio/studio-art-v13/emotes/stride-walk.webp",
    "/apps/web/public/assets/virtual-studio/studio-art-v13/four-more-studio-themes-atlas.webp",
    "/apps/web/public/assets/virtual-studio/studio-art-v13/props/blender-hologram-stage-table.webp",
    "/apps/web/public/assets/virtual-studio/studio-art-v13/props/deadline-espresso-cat-lounge.webp",
    "/apps/web/public/assets/virtual-studio/studio-art-v13/props/dual-cintiq-critique-pod.webp",
    "/apps/web/public/assets/virtual-studio/studio-art-v13/props/webtoon-sound-foley-booth.webp",
    "/apps/web/public/assets/virtual-studio/studio-art-v13/themes/abyssal-bioluminescent-worldlab.webp",
    "/apps/web/public/assets/virtual-studio/studio-art-v13/themes/dolby-sound-dubbing-studio.webp",
    "/apps/web/public/assets/virtual-studio/studio-art-v13/themes/magic-academy-astral-library.webp",
    "/apps/web/public/assets/virtual-studio/studio-art-v13/themes/rooftop-sunset-screening-stage.webp",
    "/apps/web/public/assets/virtual-studio/studio-art-v13/webtoon-props-and-zones-atlas.webp",
    "/apps/web/public/assets/virtual-studio/studio-art-v14/rooms/global-ip-pitch-boardroom.webp",
    "/apps/web/public/assets/virtual-studio/studio-art-v14/rooms/recruit-interview-conservatory.webp",
    "/apps/web/public/assets/virtual-studio/studio-art-v14/rooms/retro-arcade-gacha-lounge.webp",
    "/apps/web/public/assets/virtual-studio/studio-art-v14/rooms/tarot-story-oracle-pavilion.webp",
    "/apps/web/public/assets/virtual-studio/studio-art-v14/walk/creator-walk-down.webp",
    "/apps/web/public/assets/virtual-studio/studio-art-v14/walk/creator-walk-left.webp",
    "/apps/web/public/assets/virtual-studio/studio-art-v14/walk/creator-walk-right.webp",
    "/apps/web/public/assets/virtual-studio/studio-art-v14/walk/creator-walk-up.webp",
    "/apps/web/public/vrm/LICENSES.md",
    ...["Sendagaya_Shino", "Sendagaya_Shibu", "Kate", "Jennifer", "Erika", "Olivia", "Jimmy", "Anna", "Cyberpal", "AliciaSolid"].map((id) => `/apps/web/public/vrm/${id}.vrm`),
  ];
  const heroIds = [
    "romance-female", "romance-male", "academy-female", "academy-male",
    "rofan-empress", "rofan-duke", "action-hunter", "chibi-mascot",
  ];
  const heroInputs = [...heroIds, "academy-female-blazer"].map((id) => `/apps/web/public/vrm/toonstudio-hero-v1/${id}.vrm`);
  // 손·발·천의 실제 모델 회귀는 이 여섯 hero 모델만 character shard에서 추가로 읽는다.
  const characterHeroInputs = ["academy-female-blazer", "academy-male", "rofan-duke", "rofan-empress", "romance-female", "romance-male"]
    .map((id) => `/apps/web/public/vrm/toonstudio-hero-v1/${id}.vrm`);
  const scenes = `${asset}3d/webtoon-scenes/`;
  // 표정 선택기 회귀는 poses와 별도로 실제 배역 표정 WebP도 읽는다.
  const scenePreviews = [`${scenes}*.webp`, `${scenes}catalog/*.webp`, `${scenes}previews/*.webp`, `${scenes}poses/*.webp`, `${scenes}expressions/*.webp`];
  const sceneModels = [
    "seoyun", "dojin", "miryeo", "hajun", "eunha", "taeoh", "station", "garden", "mint",
    "patisserie", "camellia", "orangerie", "coffeehouse", "nightmart", "archive", "atelier", "rooftop",
    "linden-stool", "linden-tea",
    "seoha", "yugyeom", "haeri", "dohun", "hyeonju",
    "harim", "chaeon-ink", "kyohan-ink", "hyeon", "sian",
    "dahye", "taekyung", "hwayun", "minjun", "yeonhwa",
    "wonjae", "comic-loft", "persimmon-yard", "record-arcade", "riverside-promenade",
    "starlit-pass", "tavern-wall", "gilded-balcony", "station-rain", "spring-metro",
    "roof-tower", "cloud-balcony", "medical-corridor", "evening-school", "night-walk",
    "sunset-books",
  ];
  // 장면 배치·상판 접촉 시험에서 해시와 실측 크기를 비교하는 소품만 추가한다.
  const sceneProps = [
    "adaptive_power_wheelchair", "arcade_game_cabinet", "bathtub", "blackboard", "bonsai_tree",
    "campfire", "chair", "cyberpunk_hoverbike", "cyberpunk_motorcycle", "desk", "fantasy_magic_chest",
    "fireplace", "grandfather_clock", "hanging_sign", "kitchen_stove", "mailbox", "mech_turret",
    "neom_bench_prop", "refined-v8/blackboard", "refined-v8/chair", "refined-v8/desk",
    "refined-v8/hanging_sign", "refined-v8/mailbox", "refined-v8/robot_pet", "refined-v8/sofa",
    "refined-v8/traffic_light", "robot_pet", "round_table", "royal_throne", "school_desk",
    "scifi_drone_bot", "sofa", "steampunk_airship", "street_food_cart", "street_lamp", "tea_set",
    "traffic_light", "vending_machine", "wishing_well",
  ].map((id) => `${asset}3d/${id}.glb`);
  assert.equal(new Set(sceneProps).size, 39);
  const stageInputs = [
    // 실제 장소 교체 시험은 해안 신호소와 온실 GLB를 읽고 SHA-256과 원고 배치·카메라를 검증한다.
    `${asset}3d/environments/coast-v1/coastal_signal_station.glb`,
    `${asset}3d/environments/glasshouse-v1/botanical_glasshouse.glb`,
    `${asset}3d/environments/refined-v6/hanok_market_courtyard.glb`,
    ...heroInputs,
    ...["Erika", "Robert", "Sendagaya_Shibu", "AliciaSolid", "Rose", "Avatar_Orion"].map((id) => `/apps/web/public/vrm/${id}.vrm`),
    // 재킷 파생판은 원본의 썸네일을 공유한다.
    ...heroIds.map((id) => `${asset}3d/characters/thumbnails/toonstudio-hero-v1/${id}.png`),
    ...["sample-vrm", "erika", "robert", "shion", "rose", "orion"].map((id) => `${asset}3d/characters/thumbnails/refined-v2/${id}.png`),
    ...sceneProps,
    `${asset}3d/toonstudio-props/pottery-wheel.glb`,
    `${asset}studio/cc0-20260906/assets/polyhaven-outdoor-table-chair-set-01/outdoor_table_chair_set_01.glb`,
    `${asset}studio/cc0-20260906/previews/polyhaven-outdoor-table-chair-set-01.png`,
    `${asset}studio/cc0-20260906/assets/kenney-furniture/bed-single.glb`,
    `${asset}studio/cc0-20260906/previews/kenney-furniture-bed-single.png`,
    ...[
      "album-camera",
      "cafe-handled-cup",
      "caster-wheel-bench",
      "ceramic-courier",
      "ceramic-market",
      "ceramic-workshop",
      "city-photo-kiosk",
      "clay-flower-vase",
      "eclipse-key",
      "gallery-runner",
      "heroine-scribe",
      "moon-bookcase",
      "pottery-mentor",
      "teahouse-porch",
    ]
      .flatMap((id) => ["glb", "json", "png"].map((ext) => `${asset}3d/toonstudio-props/workshop/${id}.${ext}`)),
    `${asset}3d/toonstudio-props/workshop/workshop-greeting.png`,
    `${scenes}webtoon-scene-manifest.json`, ...scenePreviews,
    ...sceneModels.flatMap((id) => ["desktop", "mobile"].map((profile) => `${scenes}${id}-${profile}.glb`)),
    // 실제 3D 배치·접촉·소품 목록 회귀(#4487)가 읽는 원본 GLB·썸네일·원장.
    `${asset}3d/LICENSES.md`,
    `${asset}3d/ancient_rune_shield.glb`,
    `${asset}3d/atelier_beanie.glb`,
    `${asset}3d/atelier_beret.glb`,
    `${asset}3d/atelier_camera.glb`,
    `${asset}3d/atelier_headphones.glb`,
    `${asset}3d/atelier_medical_bag.glb`,
    `${asset}3d/atelier_microphone.glb`,
    `${asset}3d/atelier_ribbon.glb`,
    `${asset}3d/atelier_shoulder_bag.glb`,
    `${asset}3d/atelier_sunglasses.glb`,
    `${asset}3d/crystal_orb.glb`,
    `${asset}3d/cyber_glasses.glb`,
    `${asset}3d/cyber_helmet_visor.glb`,
    `${asset}3d/cyber_katana.glb`,
    `${asset}3d/cyber_sniper_rifle.glb`,
    `${asset}3d/environments/expansion-v1/police_interview_room.glb`,
    `${asset}3d/environments/expansion-v2/fashion_boutique.glb`,
    `${asset}3d/environments/hero-v1/kr_atelier_cafe_interior-mobile.glb`,
    `${asset}3d/environments/hero-v1/kr_highschool_classroom_corridor-mobile.glb`,
    `${asset}3d/environments/hero-v1/kr_modern_apartment_living-mobile.glb`,
    `${asset}3d/environments/hero-v1/kr_school_rooftop_hero-mobile.glb`,
    `${asset}3d/environments/hero-v1/kr_seoul_alley_street_hero-mobile.glb`,
    `${asset}3d/environments/hero-v1/material-restored/kr_atelier_cafe_interior.glb`,
    `${asset}3d/environments/hero-v1/material-restored/kr_highschool_classroom_corridor.glb`,
    `${asset}3d/environments/hero-v1/material-restored/kr_modern_apartment_living.glb`,
    `${asset}3d/environments/hero-v1/material-restored/kr_school_rooftop_hero.glb`,
    `${asset}3d/environments/hero-v1/material-restored/kr_seoul_alley_street_hero.glb`,
    `${asset}3d/environments/hero-v1/material-restored/rofan_imperial_palace_hall_balcony.glb`,
    `${asset}3d/environments/hero-v1/rofan_imperial_palace_hall_balcony-mobile.glb`,
    `${asset}3d/environments/hero-v1/thumbnails/kr_atelier_cafe_interior.png`,
    `${asset}3d/environments/hero-v1/thumbnails/kr_highschool_classroom_corridor.png`,
    `${asset}3d/environments/hero-v1/thumbnails/kr_modern_apartment_living.png`,
    `${asset}3d/environments/hero-v1/thumbnails/kr_school_rooftop_hero.png`,
    `${asset}3d/environments/hero-v1/thumbnails/kr_seoul_alley_street_hero.png`,
    `${asset}3d/environments/hero-v1/thumbnails/rofan_imperial_palace_hall_balcony.png`,
    `${asset}3d/environments/refined-v6/classroom_art_studio.glb`,
    `${asset}3d/environments/refined-v6/seoul_subway_platform.glb`,
    `${asset}3d/environments/refined-v6/stylized_cafe_interior.glb`,
    `${asset}3d/environments/refined-v6/urban_neon_alley.glb`,
    `${asset}3d/environments/specimen-v1/botanical_illustration_room.glb`,
    `${asset}3d/environments/boatyard-v1/harbor_boat_repair_shed.glb`,
    `${asset}3d/environments/riverside-v2/hangang_riverside_pavilion.glb`,
    `${asset}3d/environments/refined-v6/fantasy_alchemist_workshop_library.glb`,
    `${asset}3d/environments/refined-v6/fantasy_ruin_courtyard.glb`,
    `${asset}3d/environments/refined-v6/hospital_emergency_nurse_station.glb`,
    `${asset}3d/environments/refined-v6/korean_convenience_store_night.glb`,
    `${asset}3d/environments/refined-v6/scifi_command_corridor.glb`,
    `${asset}3d/environments/webtoon-v7/webtoon_rooftop_utility_platform.glb`,
    `${asset}3d/environments/webtoon-v7/webtoon_street_prop_pack.glb`,
    `${asset}3d/everyday_backpack.glb`,
    `${asset}3d/everyday_book.glb`,
    `${asset}3d/everyday_cap.glb`,
    `${asset}3d/everyday_glasses.glb`,
    `${asset}3d/everyday_mug.glb`,
    `${asset}3d/fantasy_magic_wand_staff.glb`,
    `${asset}3d/hologram_tablet.glb`,
    `${asset}3d/magic_grimoire.glb`,
    `${asset}3d/magic_staff_crystal.glb`,
    `${asset}3d/medical_stethoscope.glb`,
    `${asset}3d/medieval_greatsword.glb`,
    `${asset}3d/medieval_shield.glb`,
    `${asset}3d/modern_smartphone_prop.glb`,
    `${asset}3d/paper_lantern.glb`,
    `${asset}3d/refined-v8/LICENSES.md`,
    `${asset}3d/refined-v8/bubble_tea.glb`,
    `${asset}3d/refined-v8/fox_mask.glb`,
    `${asset}3d/refined-v8/ice_cream_cone.glb`,
    `${asset}3d/scifi_laser_gun.glb`,
    `${asset}3d/tactical_helmet.glb`,
    `${asset}3d/wizard_hat.glb`,
    "/apps/web/public/vrm/Vivi.vrm",
    "/apps/web/public/vrm/Vita.vrm",
    "/apps/web/public/vrm/Victoria_Rubin.vrm",
    "/apps/web/public/vrm/Sendagaya_Shino.vrm",
    "/apps/web/public/vrm/Sakurada_Fumiriya.vrm",
    "/apps/web/public/vrm/Darkness_Shibu.vrm",
    `${asset}3d/toonstudio-props/reviewed-v1/study-desk-desktop.glb`,
    `${asset}3d/toonstudio-props/reviewed-v1/study-desk-mobile.glb`,
    `${asset}studio/cc0-20260906/manifest.json`,
  ];
  const stageSet = new Set(stageInputs);
  assert.equal(stageSet.size, 266 + sceneProps.length);
  // 대화 구도 시험은 actor-marks의 모든 현재 장소를 실제 GLB로 연다.
  // authored-v1은 이미 소유한 디렉터리 projection을 그대로 사용한다.
  const marksPath = "apps/web/src/domains/creator/bg3d/studio-stage-actor-marks.ts";
  const marksSource = spawnSync("git", ["show", `HEAD:${marksPath}`], { cwd: repoRoot, encoding: "utf8" });
  assert.equal(marksSource.status, 0, marksSource.stderr);
  const authored = spawnSync("git", ["ls-files", "--", "apps/web/public/assets/3d/environments/authored-v1/"], { cwd: repoRoot, encoding: "utf8" });
  assert.equal(authored.status, 0, authored.stderr);
  const venueFiles = new Set([...stageSet, ...authored.stdout.trim().split("\n")]
    .filter((path) => path.includes("/environments/") && path.endsWith(".glb"))
    .map((path) => path.split("/").at(-1)));
  const markFiles = [...marksSource.stdout.matchAll(/\["([^"]+\.glb)",/gu)].map((match) => match[1]);
  assert.ok(markFiles.length > 0, "대화 구도 장소 목록을 읽지 못했습니다.");
  assert.deepEqual(markFiles.filter((file) => !venueFiles.has(file)), [], "대화 구도 시험의 실제 장소 GLB가 sparse checkout에 없습니다.");
  assert.ok(stageInputs.every((path) => scenePreviews.includes(path) || !path.includes("*")), "장면 모델은 개별 파일만 허용합니다.");
  const routeVisualInputs = [
    `${asset}studio/generated-backgrounds/gpt25-v1/drama/gpt25-bg-drama-boardroom-vertical-depth/background.png`,
    `${asset}studio/generated-backgrounds/gpt25-v1/romance/gpt25-bg-romance-cherry-path-vertical-depth/background.png`,
    `${asset}studio/generated-backgrounds/gpt25-v1/wuxia/gpt25-bg-wuxia-palace-courtyard-vertical-depth/background.png`,
    `${asset}studio/generated-backgrounds/gpt25-v1/daily/gpt25-bg-daily-convenience-store-vertical-depth/background.png`,
    `${asset}studio/generated-backgrounds/gpt25-v1/sf/gpt25-bg-sf-space-station-vertical-depth/background.png`,
    `${asset}studio/generated-backgrounds/gpt25-v1/sf/gpt25-bg-sf-cyber-alley-vertical-depth/background.png`,
    `${asset}studio/generated-backgrounds/gpt25-v1/action/gpt25-bg-action-highway-chase-vertical-depth/background.png`,
    `${asset}studio/generated-backgrounds/gpt25-v1/drama/gpt25-bg-drama-hospital-corridor-vertical-depth/background.png`,
    `${asset}studio/generated-backgrounds/gpt25-v1/romance/gpt25-bg-romance-ferris-wheel-vertical-depth/background.png`,
    `${asset}studio/generated-backgrounds/gpt25-v1/action/gpt25-bg-action-jungle-temple-vertical-depth/background.png`,
    `${asset}studio/generated-backgrounds/gpt25-v1/wuxia/gpt25-bg-wuxia-traditional-market-vertical-depth/background.png`,
    `${asset}studio/generated-backgrounds/gpt25-v1/sf/gpt25-bg-sf-research-lab-vertical-depth/background.png`,
    `${asset}studio/generated-backgrounds/gpt25-v1/daily/gpt25-bg-daily-bedroom-night-vertical-depth/background.png`,
    `${asset}studio/generated-backgrounds/gpt25-v1/fantasy/gpt25-bg-fantasy-dragon-cliff-vertical-depth/background.png`,
  ];
  const foundationDocumentInputs = [
    "/docs/adr/0003-one-primary-surface-owner.md",
    "/docs/adr/0004-2d-baseline-canvaskit-plus-vello-cpu.md",
    "/docs/adr/0005-inking-pipeline-staged.md",
    "/docs/adr/0006-natural-media-hokusai-first.md",
    "/docs/adr/0008-license-isolation-policy.md",
    "/docs/adr/0009-google-ink-poc-gate-and-fallback.md",
    "/docs/adr/0011-v12-frontier-quarantine-ledger.md",
    "/docs/adr/0017-vello-gap-alternative-engine-lanes.md",
    "/docs/adr/0018-no-automatic-engine-fallback-vello-primary.md",
    "/docs/adr/0019-renderer-role-ledger-single-authority.md",
    "/docs/adr/0022-studio-authority-identity-production-modes.md",
    "/docs/adr/0025-skia-retained-document-migration.md",
    "/docs/adr/0026-labs-experimental-apps-engine-selection-and-promotion.md",
    "/docs/studio-bg3d-webgpu-engine-promotion-2026-08-29.md",
    "/docs/candidates/engine-portfolio/capability-survey.md",
    "/docs/third-party/opencascade-lgpl.md",
    "/docs/tech/toonstudio-nextgen-engineering-whitepaper.md",
    "/docs/benchmarks/toonstudio-global-competitor-device-benchmark-2026-11.md",
    "/docs/ir/toonstudio-ir-promo-differentiation-brief-2026-11.md",
  ];
  const wearableInputs = [`${asset}3d/everyday_backpack.glb`];
  const deskInputs = ["study-desk", "reading-lamp"].map((id) => `${asset}3d/toonstudio-props/reviewed-v1/${id}-mobile.glb`);
  const motionInputs = ["rain-harbour-colour", "rain-letter-colour"].map((id) => `${asset}studio/samples/${id}.webp`);
  const characterOnly = [...deskInputs];
  const foundationOnly = [...motionInputs];
  // 역할상 character로 옮긴 입력 중 foundation 회귀도 실제로 읽는 소형 정본만 공유한다.
  const sharedFoundation = [foundationInputs[0], `${asset}virtual-studio/bundle-decor-v1/`];
  const atelierInputs = [`${asset}atelier/`];
  const atelierSet = new Set(atelierInputs);
  const owned = {
    product: ["/docs/", ...[
      "3d/outfits/README.md", "studio/cc0-20260906/README.md", "3d/LICENSES.md",
      ...["expansion-v1", "mcp-free-v1", "authored-v1", "refined-v6", "webtoon-v7"].map((id) => `3d/environments/${id}/LICENSES.md`),
      "3d/refined-v8/LICENSES.md",
    ].map((path) => asset + path), "/apps/web/public/vrm/LICENSES.md",
    "/tests/benchmarks/results/app-startup-perf.json", "/tests/benchmarks/results/i18n-fix.json"],
    "studio-foundation": [
      `${asset}studio/props/`,
      `${asset}studio/vibrant-sprites/`,
      `${asset}studio/illustration-20260926/`,
      `${asset}studio/bundle-renders-v1/`, `${asset}studio/bundle-scenes-v1/`,
      ...foundationOnly,
      ...sharedFoundation,
      ...routeVisualInputs,
      ...foundationDocumentInputs,
    ],
    "studio-editing": ["/tests/benchmarks/results/libmypaint-fullsize.json"],
    "studio-3d": [`${asset}3d/environments/authored-v1/`, ...bundleSnapshots, ...stageInputs],
    "studio-character": [...new Set([
      ...["production-v2", "living-world", "drawn-characters-v1", "ambient-audio", "npc-cast-v1", "npc-cast-v2", "npc-cast-v3", "npc-cast-v4", "characters-lpc-v1", "portraits-v1", "art-v4", "style-packs", "style-packs-v5", "living-town-v6", "imagegen25-v7", "experience-v8", "cinematic-v9", "world-v2", "office-cast-v2", "office-cast-harbor", "office-themes-v1"].map((id) => `${asset}virtual-studio/${id}/`),
      `${asset}virtual-studio/art-v4-manifest.json`,
      `${asset}virtual-studio/toon-office-v1/characters/`,
      `${asset}virtual-studio/bundle-decor-v1/`,
      ...foundationInputs,
      ...atelierInputs,
      ...characterOnly,
      ...heroInputs,
      ...wearableInputs,
      ...[
        "Sendagaya_Shibu", "Sendagaya_Shino", "Sakurada_Fumiriya", "AliciaSolid", "Darkness_Shibu", "Jimmy", "Jennifer",
        // 머리 · 손발 · 팔 길이나 엄지 · 보조 뼈가 다른 몸에서 자세를 재는 회귀 입력이다.
        "Teddy", "Nightmare", "CoolRamen", "Witch", "Astronaut", "BluePixie", "Seed_san", "Avatar_Orion", "Erika", "Rose",
      ].map((id) => `/apps/web/public/vrm/${id}.vrm`),
      ...characterHeroInputs,
    ])],
  };
  assert.equal(foundationInputs.length, 64);
  assert.equal(new Set(foundationInputs).size, 64);
  assert.ok(foundationInputs.every((path) => !path.endsWith("/")), "추가 입력은 개별 파일이어야 합니다.");
  assert.equal(routeVisualInputs.length, 14);
  assert.equal(new Set(routeVisualInputs).size, 14);
  assert.ok(routeVisualInputs.every((path) => path.endsWith("/background.png")), "페이지 시각 입력은 원본 PNG 개별 파일이어야 합니다.");
  const heroSet = new Set(heroInputs);
  assert.equal(heroSet.size, 9);
  assert.ok(heroInputs.every((path) => path.endsWith(".vrm") && !path.includes("*")), "hero 모델은 정확한 개별 VRM 파일이어야 합니다.");
  const routeVisualSet = new Set(routeVisualInputs);
  const foundationDocumentSet = new Set(foundationDocumentInputs);
  assert.equal(foundationDocumentSet.size, 19);
  assert.ok(foundationDocumentInputs.every((path) => path.endsWith(".md") && !path.includes("*")), "문서 입력은 정확한 개별 Markdown 파일이어야 합니다.");
  assertTrackedDocumentInputs(foundationDocumentInputs, { cwd: repoRoot });
  const isStageInput = (shard, path) => shard === "studio-3d" && stageSet.has(path);
  const isSharedFoundationInput = (shard, path) => shard === "studio-foundation" && sharedFoundation.includes(path);
  const isOriginalInput = (shard, path) => !isStageInput(shard, path) && !isSharedFoundationInput(shard, path) && !heroSet.has(path)
    && !routeVisualSet.has(path) && !foundationDocumentSet.has(path) && !atelierSet.has(path)
    && !foundationOnly.includes(path) && !characterOnly.includes(path) && !wearableInputs.includes(path);
  assert.deepEqual(Object.entries(owned).map(([shard, paths]) => paths.filter((path) => isOriginalInput(shard, path)).length), [13, 5, 1, 3, 99]);
  assert.deepEqual(Object.values(owned).map((paths) => paths.length), [13, 38 + foundationOnly.length + sharedFoundation.length, 1, 3 + stageSet.size, 109 + characterOnly.length + wearableInputs.length]);
  const declarations = [...expandStageCheckoutInputs(staticJob).matchAll(/\$\{\{ matrix\.shard == '([^']+)' && '([^']+)' \|\| '' \}\}/gu)];
  assert.match(staticJob, /persist-credentials: false/u);
  assert.match(staticJob, /sparse-checkout-cone-mode: false/u);
  const originalDeclarations = declarations.filter((match) => isOriginalInput(match[1], match[2]));
  const heroDeclarations = declarations.filter((match) => heroSet.has(match[2]));
  for (const path of heroInputs) {
    assert.deepEqual(heroDeclarations.filter((match) => match[2] === path).map((match) => match[1]).sort(),
      ["studio-3d", "studio-character"],
      `각 실제 모델 검사 shard는 같은 hero 모델을 정확히 한 번씩 받아야 합니다: ${path}`);
  }
  const routeVisualDeclarations = declarations.filter((match) => routeVisualSet.has(match[2]));
  const foundationDocumentDeclarations = declarations.filter((match) => foundationDocumentSet.has(match[2]));
  assert.equal(originalDeclarations.length, 121, "브러시 품질 판정 자료와 기존 회귀 입력을 보존합니다.");
  assert.equal(new Set(originalDeclarations.map((match) => match[2])).size, 120, "기존에 공유하던 라이선스·VRM과 두 스냅샷 패턴을 반영한 경로 수입니다.");
  assert.deepEqual(routeVisualDeclarations.map((match) => match[2]).sort(), [...routeVisualInputs].sort());
  assert.ok(routeVisualDeclarations.every((match) => match[1] === "studio-foundation"), "페이지 시각 입력은 foundation만 소유해야 합니다.");
  assert.deepEqual(foundationDocumentDeclarations.map((match) => match[2]).sort(), [...foundationDocumentInputs].sort());
  assert.ok(foundationDocumentDeclarations.every((match) => match[1] === "studio-foundation"), "추가 문서 선언은 foundation만 소유해야 합니다.");
  const atelierDeclarations = declarations.filter((match) => atelierSet.has(match[2]));
  assert.deepEqual(atelierDeclarations.map((match) => match[2]), atelierInputs, "Atelier 예제 아트는 정확히 한 번 선언합니다.");
  assert.ok(atelierDeclarations.every((match) => match[1] === "studio-character"), "Atelier 예제 아트는 character만 소유합니다.");
  for (const path of foundationOnly) {
    assert.deepEqual(declarations.filter((match) => match[2] === path).map((match) => match[1]), ["studio-foundation"],
      `컷 불러오기 자료는 foundation에서 한 번씩만 받습니다. ${path}`);
  }
  for (const path of characterOnly) {
    const owners = path.endsWith("/reviewed-v1/study-desk-mobile.glb")
      ? ["studio-3d", "studio-character"]
      : ["studio-character"];
    assert.deepEqual(declarations.filter((match) => match[2] === path).map((match) => match[1]).sort(), owners,
      `책상 배치 자료는 허용된 회귀 shard에서 한 번씩만 받습니다. ${path}`);
  }
  for (const path of wearableInputs) {
    assert.deepEqual(declarations.filter((match) => match[2] === path).map((match) => match[1]).sort(), ["studio-3d", "studio-character"],
      `캐릭터가 착용한 소품은 캐릭터 회귀와 3D 배치 회귀에서만 받습니다. ${path}`);
  }
  for (const path of sharedFoundation) {
    assert.deepEqual(declarations.filter((match) => match[2] === path).map((match) => match[1]).sort(), ["studio-character", "studio-foundation"], `실제 공유 회귀 입력: ${path}`);
  }
  const existing = declarations.filter((match) => !isStageInput(match[1], match[2]) && !isSharedFoundationInput(match[1], match[2])
    && !foundationOnly.includes(match[2]) && !characterOnly.includes(match[2]) && !wearableInputs.includes(match[2]));
  assert.equal(existing.length, 164, "3D 번들 스냅샷 패턴과 모든 기존 shard 입력을 보존합니다.");
  assert.equal(new Set(existing.map((match) => match[2])).size, 163, "기존 공유 선언을 한 번씩 계산한 경로 수가 일치해야 합니다.");
  assert.equal(declarations.length, 164 + foundationOnly.length + sharedFoundation.length + characterOnly.length + wearableInputs.length + stageInputs.length);
  assert.equal(new Set(declarations.map((match) => match[2])).size, 163 + foundationOnly.length + characterOnly.length + wearableInputs.length + stageSet.size - 21, "hero 9종·AliciaSolid/Erika/Rose/Sendagaya_Shibu/Avatar_Orion/Sendagaya_Shino/Sakurada_Fumiriya/Darkness_Shibu·3d/LICENSES.md·refined-v8/LICENSES.md·everyday_backpack.glb·study-desk-mobile.glb는 기존 검사와 공유합니다.");
  for (const [shard, paths] of Object.entries(owned)) {
    assert.deepEqual(declarations.filter((match) => match[1] === shard).map((match) => match[2]).sort(), [...paths].sort(), shard);
  }
  // 모의 저장소에서도 Git이 추적하는 실제 스냅샷과 장면 미리보기 이름을 사용한다.
  const projected = {
    ...owned,
    "studio-3d": owned["studio-3d"].flatMap((path) => {
      if (!bundleSnapshots.includes(path) && !scenePreviews.includes(path)) return [path];
      const tracked = spawnSync("git", ["ls-files", "--", `:(top,glob)${path.slice(1)}`], { cwd: repoRoot, encoding: "utf8" });
      assert.equal(tracked.status, 0, tracked.stderr);
      assert.ok(tracked.stdout.trim(), `Git에 장면 검사 입력이 없습니다: ${path}`);
      return tracked.stdout.trim().split("\n").map((file) => `/${file}`);
    }),
  };
  assert.ok(projected["studio-3d"].includes(`${scenes}expressions/seoyun.webp`), "배역 표정의 Git 원본이 3D 회귀에 필요합니다.");
  const root = mkdtempSync(join(tmpdir(), "core-shard-initial-checkout-"));
  const env = fixtureGitEnvironment(root);
  const git = (...args) => {
    const result = spawnSync("git", args, { cwd: root, env, encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
  };
  const input = (path) => `${path.slice(1)}${path.endsWith("/") ? "fixture-payload.bin" : ""}`;
  const world = "apps/web/public/assets/virtual-studio/world/default-world.json";
  const commonManifests = [world, "apps/web/public/vrm/toonstudio-hero-v1/manifest.json", ...["boatyard-v1", "coast-v1", "specimen-v1", "glasshouse-v1"]
    .map((pack) => `apps/web/public/assets/3d/environments/${pack}/manifest.json`)];
  const atelierThemeFiles = ["comic-gallery", "fantasy-guild-hall", "midnight-manga-cafe", "reference-library", "rooftop-terrace", "wood-atelier"]
    .map((id) => `apps/web/public/assets/atelier/spaces/${id}.webp`);
  const unrelated = ["apps/web/public/assets/3d/unrelated.glb", "apps/web/public/assets/3d/refined-v8/unrelated.glb",
    "apps/web/public/assets/unrelated/large.glb", "apps/web/public/vrm/unrelated.vrm", "artifacts/unrelated.bin",
    "apps/web/public/vrm/toonstudio-hero-v1/unrelated.vrm",
    "apps/web/public/assets/3d/characters/thumbnails/toonstudio-hero-v1/unrelated.png",
    "apps/web/public/assets/studio/cc0-20260906/assets/kenney-furniture/unrelated.glb",
    "apps/web/public/assets/3d/toonstudio-props/reviewed-v1/neighborhood-bench-desktop.glb",
    "apps/web/public/assets/3d/webtoon-scenes/unrelated-desktop.glb",
    "apps/web/public/assets/3d/webtoon-scenes/catalog/unrelated.glb",
    "apps/web/public/assets/3d/webtoon-scenes/previews/unrelated.glb",
    "apps/web/public/assets/virtual-studio/studio-art-v11/unrelated-large.webp",
    "apps/web/public/assets/3d/environments/coast-v1/unrelated.glb",
    "apps/web/public/assets/3d/environments/glasshouse-v1/unrelated.glb",
    "apps/web/public/assets/3d/environments/refined-v6/unrelated.glb",
    "apps/web/public/assets/3d/environments/bundle-v1/unrelated-large.glb"];
  const unrelatedDocuments = ["docs/third-party/unrelated.md", "docs/adr/9999-unrelated.md", "docs/unrelated/large.bin"];
  try {
    git("init", "--quiet");
    for (const file of [...commonManifests, ...Object.values(projected).flat().map(input), ...atelierThemeFiles, ...unrelated, ...unrelatedDocuments, "package.json"]) {
      mkdirSync(dirname(join(root, file)), { recursive: true });
      writeFileSync(join(root, file), "fixture\n");
    }
    git("add", ".");
    git("-c", "user.name=CI Fixture", "-c", "user.email=ci@example.invalid", "-c", "commit.gpgsign=false", "commit", "--quiet", "-m", "fixture");
    git("config", "core.sparseCheckout", "true");
    git("config", "core.sparseCheckoutCone", "false");
    for (const shard of Object.keys(owned)) {
      writeFileSync(join(root, ".git/info/sparse-checkout"), `${sparsePatterns(staticJob, { shard }).join("\n")}\n`);
      git("read-tree", "-mu", "HEAD");
      for (const file of commonManifests) assert.ok(existsSync(join(root, file)), `${shard}: 공통 메타데이터 누락 ${file}`);
      for (const [owner, paths] of Object.entries(projected)) {
        for (const path of paths) {
          // 3D 팩 전체에 속한 라이선스는 기존 팩 복원에도 포함되던 공통 입력이다.
          const sharedPackLicense = shard === "studio-3d" && path === `${asset}3d/environments/authored-v1/LICENSES.md`;
          // product가 기존에 소유한 전체 문서는 foundation의 개별 입력 추가 뒤에도 유지한다.
          const sharedProductDocument = shard === "product" && foundationDocumentSet.has(path);
          const ownedByShard = projected[shard].includes(path);
          assert.equal(existsSync(join(root, input(path))), ownedByShard || sharedPackLicense || sharedProductDocument, `${shard}: ${owner} 입력 경계 ${path}`);
        }
      }
      for (const file of atelierThemeFiles) assert.equal(existsSync(join(root, file)), shard === "studio-character", `${shard}: 작업실 테마 이미지 ${file}`);
      for (const file of unrelated) assert.equal(existsSync(join(root, file)), false, `${shard}: 무관한 대형 자산 ${file}`);
      for (const file of unrelatedDocuments) assert.equal(existsSync(join(root, file)), shard === "product", `${shard}: 기존 product 외의 무관한 문서 ${file}`);
    }
    // preflight는 선언을 검사하고, 문서 본문 복원은 위의 실제 shard 행렬에서 검증한다.
    writeFileSync(join(root, ".git/info/sparse-checkout"), `${sparsePatterns(typecheckJob).join("\n")}\n`);
    git("read-tree", "-mu", "HEAD");
    for (const file of commonManifests) assert.ok(existsSync(join(root, file)), `typecheck: 공통 메타데이터 누락 ${file}`);
    for (const path of projected["studio-3d"]) assert.equal(existsSync(join(root, input(path))), false, `typecheck: 불필요한 3D 자산 ${path}`);
    for (const file of atelierThemeFiles) assert.equal(existsSync(join(root, file)), false, `typecheck: 불필요한 작업실 이미지 ${file}`);
    for (const path of foundationDocumentInputs) {
      assert.equal(existsSync(join(root, path.slice(1))), false, `preflight에 불필요한 문서 본문: ${path}`);
      assertTrackedDocumentInputs([path], { cwd: root, env });
    }
    assert.throws(() => assertTrackedDocumentInputs(["/docs/adr/0003-one-primary-surface-owner-typo.md"], { cwd: root, env }), /foundation 문서 정본이 Git 추적 목록에 없습니다/u);
    const untracked = "docs/adr/untracked-foundation.md";
    mkdirSync(dirname(join(root, untracked)), { recursive: true });
    writeFileSync(join(root, untracked), "untracked fixture\n");
    assert.ok(existsSync(join(root, untracked)));
    assert.throws(() => assertTrackedDocumentInputs([`/${untracked}`], { cwd: root, env }), /foundation 문서 정본이 Git 추적 목록에 없습니다/u);
  } finally { rmSync(root, { recursive: true, force: true }); }
}
