export type StudioPendingRouteNavigation = {
  href: string;
  label?: string;
  description?: string;
  source?: "spatial-tap" | "spatial-action" | "portal" | "work-launcher" | "npc" | "pro-hud" | "office-start";
};

export type StudioRouteDestinationCopy = {
  title: string;
  description: string;
  confirmLabel: string;
  stayLabel: string;
};

/** 목적지 경로를 분석해 작업자 친화적인 확인 문구를 만든다. */
export function describeStudioRouteDestination(
  pending: StudioPendingRouteNavigation,
  language: "ko" | "en",
): StudioRouteDestinationCopy {
  const href = pending.href.toLowerCase();
  const isBg3dOrLabs = href.includes("/studio/bg3d") || href.includes("/studio/3d-labs");
  const isDrawStudio = href === "/studio" || href.startsWith("/studio?") || href.includes("/studio/new") || href.includes("/studio/assets");
  const isProduction = href.includes("/production");
  const isCommunity = href.includes("/community");

  if (language === "en") {
    if (isBg3dOrLabs) {
      return {
        title: "Open 3D Workspace?",
        description: pending.description ?? "You are about to leave the virtual studio and open the 3D workspace.",
        confirmLabel: "Go to Workspace",
        stayLabel: "Stay Here",
      };
    }
    return {
      title: pending.label ? `Open ${pending.label}?` : "Leave Virtual Studio?",
      description: pending.description ?? `Move to ${pending.label ?? pending.href} now?`,
      confirmLabel: "Continue",
      stayLabel: "Stay Here",
    };
  }

  if (isBg3dOrLabs) {
    return {
      title: "3D 작업 공간으로 이동해 작업을 진행하시겠습니까?",
      description:
        pending.description
        ?? (pending.label
          ? `'${pending.label}' 도구를 열면 가상 스튜디오 화면을 잠시 떠나 3D 작업실로 이동합니다.`
          : "가상 스튜디오 화면을 잠시 떠나 3D 작업 공간으로 이동합니다."),
      confirmLabel: "이동하기",
      stayLabel: "여기에 머무르기",
    };
  }

  if (isDrawStudio) {
    return {
      title: "선택한 작업실로 이동할까요?",
      description:
        pending.description
        ?? (pending.label
          ? `'${pending.label}' 화면을 열기 위해 드로잉 작업실로 이동합니다.`
          : "선택한 작업 화면으로 이동합니다. 원하실 때 언제든 가상 스튜디오로 돌아올 수 있어요."),
      confirmLabel: "이동하기",
      stayLabel: "여기에 머무르기",
    };
  }

  if (isProduction) {
    return {
      title: "선택한 제작 관리 화면으로 이동할까요?",
      description:
        pending.description
        ?? (pending.label
          ? `'${pending.label}' 관리를 위해 제작 관리 화면으로 이동합니다.`
          : "선택한 제작 일정·검수 화면으로 이동합니다."),
      confirmLabel: "이동하기",
      stayLabel: "여기에 머무르기",
    };
  }

  if (isCommunity) {
    return {
      title: "커뮤니티 라운지로 이동할까요?",
      description: pending.description ?? "작품 피드와 동료 소식을 보려면 커뮤니티 화면으로 이동합니다.",
      confirmLabel: "이동하기",
      stayLabel: "여기에 머무르기",
    };
  }

  return {
    title: "선택한 작업실로 이동할까요?",
    description:
      pending.description
      ?? (pending.label
        ? `'${pending.label}' 화면(${pending.href})으로 이동할지 확인해 주세요.`
        : "가상 스튜디오 바깥 화면으로 이동합니다. 계속할까요?"),
    confirmLabel: "이동하기",
    stayLabel: "여기에 머무르기",
  };
}
