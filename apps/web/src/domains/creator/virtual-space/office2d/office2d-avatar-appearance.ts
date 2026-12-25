import { readStudioVirtualAvatarProfile } from "../studio-virtual-space-avatar-store";
import {
  readStudioVirtualCharacterCustomization,
  STUDIO_VIRTUAL_CHARACTER_CUSTOMIZATION_EVENT,
  type StudioVirtualNameplateKey,
} from "../studio-virtual-space-customization";
import {
  studioVirtualAvatarProfile,
  type StudioVirtualAvatarAccessory,
  type StudioVirtualAvatarProfile,
  type StudioVirtualSpaceFacing,
} from "../studio-virtual-space-model";
import { onSpriteSheetConfigChanged } from "../studio-virtual-space-sprite-sheet";
import type { Office2dCanvas2D } from "./office2d-procedural-art";
import { office2dRoundRect } from "./office2d-procedural-art";

export type Office2dAvatarAccessory =
  | StudioVirtualAvatarAccessory
  | "crown"
  | "cat-ears"
  | "halo"
  | "coffee-cup"
  | "pen-wing"
  | "deadline-fire"
  | "angel-wings";

export function mapOffice2dCustomizationAccessory(
  accessoryKey: string | null | undefined,
): Office2dAvatarAccessory {
  switch (accessoryKey) {
    case "headset":
    case "music-beam":
      return "headphones";
    case "beret":
    case "beret-ink":
      return "beret";
    case "crown":
    case "crown-gold":
      return "crown";
    case "visor-neon":
    case "glasses":
      return "glasses";
    case "vr-visor":
      return "sunglasses";
    case "cat-ears":
      return "cat-ears";
    case "halo":
    case "halo-star":
      return "halo";
    case "flower-pin":
    case "flower-crown":
    case "flower":
      return "flower";
    case "cap":
      return "cap";
    case "beanie":
      return "beanie";
    case "coffee-cup":
      return "coffee-cup";
    case "star":
      return "star";
    case "sprout":
      return "leaf";
    case "pen-wing":
      return "pen-wing";
    case "deadline-fire":
      return "deadline-fire";
    case "angel-wings":
      return "angel-wings";
    default:
      return "none";
  }
}

const NAMEPLATE_ACCENT_COLORS: Readonly<Record<StudioVirtualNameplateKey, string>> = Object.freeze({
  violet: "#2563eb",
  rose: "#f43f5e",
  sky: "#0ea5e9",
  amber: "#f59e0b",
  emerald: "#10b981",
  cyber: "#06b6d4",
  gold: "#eab308",
  obsidian: "#64748b",
});

/**
 * 원격 피어의 프레즌스 외형 패킷에서 액세서리 및 이름표 강조색을 추출한다.
 * 로컬 사용자의 `selfAvatarProfile`을 절대 섞지 않으며, 기본값(`"violet"`)일 때는 피어 고유 식별 색상을 유지한다.
 */
export function resolveOffice2dPeerAppearance(
  appearance: { readonly accessoryKey?: string | null; readonly nameplateKey?: StudioVirtualNameplateKey | null } | undefined,
  fallbackAccent: string,
): { readonly accessory: Office2dAvatarAccessory; readonly accent: string } {
  const accessory = mapOffice2dCustomizationAccessory(appearance?.accessoryKey);
  const nameplateKey = appearance?.nameplateKey;
  const accent =
    nameplateKey && nameplateKey !== "violet"
      ? (NAMEPLATE_ACCENT_COLORS[nameplateKey] ?? fallbackAccent)
      : fallbackAccent;
  return { accessory, accent };
}

function resolveOffice2dAvatarProfile(preferCustomization = false): StudioVirtualAvatarProfile | null {
  const base = readStudioVirtualAvatarProfile();
  const customization = readStudioVirtualCharacterCustomization();
  const mapped = mapOffice2dCustomizationAccessory(customization.accessoryKey);
  const hasCustomNameplate = customization.nameplateKey !== "violet";
  const nameplateAccent = hasCustomNameplate
    ? NAMEPLATE_ACCENT_COLORS[customization.nameplateKey]
    : undefined;

  if (!preferCustomization && base && (base.accessory !== "none" || Boolean(base.spriteSheet))) {
    return nameplateAccent ? { ...base, accent: nameplateAccent } : base;
  }
  if (mapped === "none" && !hasCustomNameplate) {
    return base;
  }
  const fallback = base ?? studioVirtualAvatarProfile("local");
  const accessory: StudioVirtualAvatarAccessory =
    mapped !== "none"
      ? (mapped as StudioVirtualAvatarAccessory)
      : (base?.accessory ?? "none");
  return {
    ...fallback,
    accent: nameplateAccent ?? fallback.accent,
    accessory,
    ...(base?.spriteSheet ? { spriteSheet: base.spriteSheet } : {}),
  };
}

/** 기존 꾸미기 저장/초기화 알림과 오피스 직군 프리셋 변경 이벤트를 함께 수신하고 프레임마다 저장소를 읽지 않는다. */
export function createOffice2dAvatarProfileSource(): {
  readonly get: () => StudioVirtualAvatarProfile | null;
  readonly refresh: () => void;
  readonly dispose: () => void;
} {
  let profile = resolveOffice2dAvatarProfile(false);
  const refresh = () => {
    profile = resolveOffice2dAvatarProfile(false);
  };
  const refreshFromCustomization = () => {
    profile = resolveOffice2dAvatarProfile(true);
  };
  const unsubscribe = onSpriteSheetConfigChanged(refresh);
  if (typeof window !== "undefined") {
    window.addEventListener("storage", refresh);
    window.addEventListener(STUDIO_VIRTUAL_CHARACTER_CUSTOMIZATION_EVENT, refreshFromCustomization);
  }
  return {
    get: () => profile,
    refresh,
    dispose: () => {
      unsubscribe();
      if (typeof window !== "undefined") {
        window.removeEventListener("storage", refresh);
        window.removeEventListener(STUDIO_VIRTUAL_CHARACTER_CUSTOMIZATION_EVENT, refreshFromCustomization);
      }
    },
  };
}

export interface Office2dAccessoryPlacement {
  readonly facing: StudioVirtualSpaceFacing;
  readonly footX: number;
  readonly footY: number;
  readonly width: number;
  readonly height: number;
  readonly tiltRad: number;
  readonly offset?: { readonly x: number; readonly y: number };
}

/** 보행/작업 시트와 같은 128×192 셀·발끝(188px) 기준으로 액세서리를 합성한다. */
export function paintOffice2dAvatarAccessory(
  ctx: Office2dCanvas2D,
  profile: Omit<StudioVirtualAvatarProfile, "accessory"> & { readonly accessory: Office2dAvatarAccessory },
  placement: Office2dAccessoryPlacement,
): void {
  const kind = profile.accessory;
  if (kind === "none") return;
  const { facing } = placement;
  const back = facing === "up";
  const side = facing === "left" || facing === "right";
  if (back && (kind === "glasses" || kind === "sunglasses")) return;
  ctx.save();
  ctx.translate(placement.footX, placement.footY);
  ctx.rotate(placement.tiltRad);
  ctx.scale(placement.width / 128, placement.height / 192);
  ctx.translate(-64 + (placement.offset?.x ?? 0), -188 + (placement.offset?.y ?? 0));
  // 옆모습도 동일한 실루엣을 뒤집어 안경·가방이 바라보는 방향을 따르게 한다.
  if (facing === "left") { ctx.translate(128, 0); ctx.scale(-1, 1); }
  ctx.fillStyle = profile.accent;
  ctx.strokeStyle = "#302b39";
  ctx.lineWidth = 2.4;
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  const ellipse = (x: number, y: number, rx: number, ry: number) => {
    ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  };
  const box = (x: number, y: number, width: number, height: number, radius = 5) => {
    office2dRoundRect(ctx, x, y, width, height, radius); ctx.fill(); ctx.stroke();
  };
  switch (kind) {
    case "beret":
      ellipse(side ? 63 : 58, 19, side ? 25 : 31, 12);
      box(59, 4, 6, 9, 2);
      break;
    case "crown":
      ctx.fillStyle = "#facc15";
      ctx.beginPath();
      ctx.moveTo(38, 28); ctx.lineTo(42, 8); ctx.lineTo(53, 19); ctx.lineTo(64, 4);
      ctx.lineTo(75, 19); ctx.lineTo(86, 8); ctx.lineTo(90, 28); ctx.closePath();
      ctx.fill(); ctx.stroke();
      break;
    case "halo":
      ctx.strokeStyle = "#fde047";
      ctx.lineWidth = 4;
      ctx.beginPath(); ctx.ellipse(64, 2, 26, 7, 0, 0, Math.PI * 2); ctx.stroke();
      break;
    case "cap":
    case "beanie":
      ctx.beginPath(); ctx.moveTo(31, 31); ctx.quadraticCurveTo(31, 4, 64, 7);
      ctx.quadraticCurveTo(97, 4, 97, 31); ctx.closePath(); ctx.fill(); ctx.stroke();
      box(29, 26, 70, kind === "beanie" ? 12 : 7, 4);
      if (kind === "beanie") ellipse(64, 6, 6, 6);
      else if (!back) ellipse(side ? 92 : 65, 34, side ? 20 : 31, 5);
      break;
    case "headband":
      ctx.lineWidth = 8; ctx.strokeStyle = profile.accent;
      ctx.beginPath(); ctx.moveTo(30, 38); ctx.quadraticCurveTo(64, 7, 98, 38); ctx.stroke();
      break;
    case "headphones":
      ctx.lineWidth = 7;
      ctx.beginPath(); ctx.moveTo(29, 58); ctx.quadraticCurveTo(22, 8, 64, 11);
      ctx.quadraticCurveTo(106, 8, 99, 58); ctx.stroke();
      ctx.lineWidth = 2.4;
      if (!side) box(23, 47, 13, 23, 6);
      box(side ? 55 : 92, 47, 13, 23, 6);
      break;
    case "cat":
    case "cat-ears":
      ctx.beginPath(); ctx.moveTo(31, 31); ctx.lineTo(30, 6); ctx.lineTo(51, 22); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(79, 22); ctx.lineTo(99, 6); ctx.lineTo(96, 32); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.fillStyle = "#f7b5c4";
      ctx.beginPath(); ctx.moveTo(35, 24); ctx.lineTo(35, 14); ctx.lineTo(44, 23);
      ctx.moveTo(86, 23); ctx.lineTo(94, 14); ctx.lineTo(92, 25); ctx.fill();
      break;
    case "glasses":
    case "sunglasses": {
      const dark = kind === "sunglasses";
      ctx.fillStyle = dark ? "#25283c" : "rgba(225, 247, 255, 0.26)";
      if (side) {
        box(73, 50, 23, 17, 5);
        ctx.beginPath(); ctx.moveTo(73, 55); ctx.lineTo(52, 51); ctx.stroke();
      } else {
        box(38, 50, 23, 17, 6); box(67, 50, 23, 17, 6);
        ctx.beginPath(); ctx.moveTo(61, 56); ctx.lineTo(67, 56); ctx.stroke();
      }
      if (dark) {
        ctx.strokeStyle = "rgba(255,255,255,0.65)";
        ctx.beginPath(); ctx.moveTo(side ? 79 : 44, 61); ctx.lineTo(side ? 88 : 53, 54); ctx.stroke();
      }
      break;
    }
    case "bow":
      ctx.beginPath(); ctx.moveTo(84, 25); ctx.lineTo(68, 14); ctx.lineTo(68, 35);
      ctx.lineTo(84, 25); ctx.lineTo(103, 14); ctx.lineTo(102, 35); ctx.closePath(); ctx.fill(); ctx.stroke();
      ellipse(85, 25, 5, 5);
      break;
    case "leaf":
      ctx.fillStyle = "#62bd88";
      ctx.beginPath(); ctx.moveTo(79, 25); ctx.quadraticCurveTo(83, 8, 103, 15);
      ctx.quadraticCurveTo(99, 34, 79, 25); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(79, 25); ctx.lineTo(96, 18); ctx.stroke();
      break;
    case "star":
      ctx.beginPath();
      for (let i = 0; i < 10; i += 1) {
        const angle = -Math.PI / 2 + i * Math.PI / 5;
        const radius = i % 2 === 0 ? 13 : 6;
        const x = 89 + Math.cos(angle) * radius, y = 28 + Math.sin(angle) * radius;
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.closePath(); ctx.fill(); ctx.stroke();
      break;
    case "flower":
      for (let i = 0; i < 5; i += 1) {
        const angle = i * Math.PI * 2 / 5;
        ellipse(89 + Math.cos(angle) * 7, 27 + Math.sin(angle) * 7, 5, 5);
      }
      ctx.fillStyle = "#ffe493"; ellipse(89, 27, 5, 5);
      break;
    case "backpack":
      if (back || side) box(side ? 32 : 43, 88, side ? 24 : 43, 52, 10);
      else { box(40, 89, 7, 40, 3); box(80, 89, 7, 40, 3); }
      if (back) box(49, 112, 31, 20, 5);
      break;
    case "tote":
      ctx.beginPath(); ctx.moveTo(85, 105); ctx.quadraticCurveTo(106, 96, 105, 130); ctx.stroke();
      box(side ? 78 : 91, 125, 28, 30, 5);
      break;
    case "scarf":
      box(43, 82, 43, 13, 6);
      box(side ? 73 : 67, 91, 12, 30, 4);
      break;
    case "coffee-cup": {
      const cupX = side ? 86 : 90;
      const cupY = 112;
      ctx.strokeStyle = "#302b39";
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(cupX + 16, cupY + 9, 5, -Math.PI / 2, Math.PI / 2);
      ctx.stroke();
      ctx.fillStyle = "#faf6ef";
      box(cupX, cupY, 16, 18, 4);
      ctx.fillStyle = "#6b442a";
      ctx.fillRect(cupX + 2, cupY + 2, 12, 4);
      ctx.strokeStyle = "rgba(255, 250, 240, 0.8)";
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(cupX + 6, cupY - 3);
      ctx.quadraticCurveTo(cupX + 4, cupY - 8, cupX + 7, cupY - 12);
      ctx.moveTo(cupX + 11, cupY - 2);
      ctx.quadraticCurveTo(cupX + 13, cupY - 7, cupX + 10, cupY - 11);
      ctx.stroke();
      break;
    }
    case "pen-wing": {
      ctx.fillStyle = "#f8fafc";
      ctx.beginPath();
      ctx.moveTo(86, 24);
      ctx.quadraticCurveTo(96, 10, 110, 14);
      ctx.quadraticCurveTo(103, 27, 88, 28);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#f59e0b";
      ctx.beginPath();
      ctx.moveTo(77, 16);
      ctx.lineTo(89, 25);
      ctx.lineTo(82, 33);
      ctx.lineTo(74, 24);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      break;
    }
    case "deadline-fire":
      ctx.fillStyle = "#f97316";
      ctx.beginPath();
      ctx.moveTo(52, 18);
      ctx.quadraticCurveTo(50, 3, 64, -4);
      ctx.quadraticCurveTo(78, 3, 76, 18);
      ctx.quadraticCurveTo(64, 23, 52, 18);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#fde047";
      ctx.beginPath();
      ctx.moveTo(58, 16);
      ctx.quadraticCurveTo(60, 7, 64, 4);
      ctx.quadraticCurveTo(68, 7, 70, 16);
      ctx.closePath();
      ctx.fill();
      break;
    case "angel-wings":
      ctx.fillStyle = "#f8fafc";
      ctx.strokeStyle = "#94a3b8";
      ctx.lineWidth = 2.2;
      if (side) {
        ctx.beginPath();
        ctx.moveTo(46, 94);
        ctx.quadraticCurveTo(14, 78, 22, 118);
        ctx.quadraticCurveTo(36, 126, 48, 108);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.moveTo(42, 92);
        ctx.quadraticCurveTo(12, 74, 18, 116);
        ctx.quadraticCurveTo(32, 124, 44, 108);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(86, 92);
        ctx.quadraticCurveTo(116, 74, 110, 116);
        ctx.quadraticCurveTo(96, 124, 84, 108);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
      break;
  }
  ctx.restore();
}
