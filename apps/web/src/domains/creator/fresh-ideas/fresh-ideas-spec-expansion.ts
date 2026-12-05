/**
 * Technical Mode B Spec Expansion Builders (`@generate-fresh-ideas` SKILL.md:22-26, five-lens-framework.md:5-23).
 *
 * 1) `frontend-product-spec`: Component hierarchy, state transitions, 5-9 control budget,
 *    WCAG AA / motion / Korean typography / concentric radii guardrails, and Vitest + Playwright checks.
 * 2) `web3d-blender-choreography`: Camera focal length (18/35/85mm) & tilt (deg), key-to-fill lighting ratio,
 *    silhouette/NPR cel-shade separation, 0 non-manifold & 3-6 Principled BSDF draw calls,
 *    glbforge desktop-hero@1/mobile-hero@1 budget, floor Z=0/Y=0, backface/sidewall UV coverage, and mobile thermal fallback.
 */

import type { AnyLensId } from "./fresh-ideas-contracts";
import type { FreshIdeaLensCardV2 } from "./fresh-ideas-lenses-engine";

export type TechnicalSpecChannelId = "frontend-product-spec" | "web3d-blender-choreography";

export function isTechnicalSpecChannelId(channelId: string): channelId is TechnicalSpecChannelId {
  return channelId === "frontend-product-spec" || channelId === "web3d-blender-choreography";
}

interface FrontendLensSpecProfile {
  readonly componentHierarchyKo: string;
  readonly stateFlowKo: string;
  readonly verificationCaseKo: string;
}

interface Web3dLensChoreographyProfile {
  readonly focalLengthMm: 18 | 35 | 85;
  readonly cameraTiltDeg: number;
  readonly keyToFillRatio: string;
  readonly cameraNoteKo: string;
  readonly lightingAndNprKo: string;
  readonly fallbackFocusKo: string;
}

function resolveFrontendProfile(lensId: AnyLensId): FrontendLensSpecProfile {
  if (lensId === "contrarian-take") {
    return {
      componentHierarchyKo:
        "WorkbenchShell(rounded-2xl p-2) > MinimalHeaderBar(핵심 CTA 1개·모드 탭 3개) > PrimaryCanvasCard(rounded-lg) > AdvancedSettingsDisclosure(<details> 접힘) 계층으로 불필요한 장식 크롬을 제거하고 가시 컨트롤을 5~9개 범위로 고정한다.",
      stateFlowKo:
        "초기 진입(Idle) → 통념 반전 모드 선택(Selecting) → 기준선 잠금 적용(Locked) → 1클릭 되돌리기(Reverted) 순으로 전이하며, 미지원 설정이나 빈 입력에서도 기존 작업 상태를 보존한다.",
      verificationCaseKo:
        "Vitest에서 가시 컨트롤 수 5~9개·IME 조합(keyCode 229) 오발 차단을 확인하고, Playwright 데스크톱(1440x900)·모바일(375x812)에서 가로 오버플로 0px와 <details> 키보드 초점 복귀를 검증한다.",
    };
  }
  if (lensId === "personal-story-hook") {
    return {
      componentHierarchyKo:
        "FirstRunJourneyShell(rounded-2xl p-2) > FrictionHighlightBanner(1줄 상황 요약) > ExperienceInputSlot(min-h-11) > FourBeatArcTimeline > PrimaryReliefActionBar 계층으로 첫 방문자와 숙련자의 엄지 조작 영역을 5~9개 핵심 제어로 분리한다.",
      stateFlowKo:
        "마찰 감지(FrictionDetected) → 현장 경험 1줄 입력(Composing·IME 보호) → 4박자 아크 반영(Bound) → 초기화 복구(Cleared) 순으로 전이하며, 입력 중단 시 초안 손실을 차단한다.",
      verificationCaseKo:
        "Vitest에서 실경험 바인딩 동기화·초기화 왕복과 한국어 IME 조합 보호를 검증하고, Playwright 모바일(375x812)에서 터치 타깃 44x44px 이상·어절 줄바꿈([word-break:keep-all])을 확인한다.",
    };
  }
  if (lensId === "data-evidence-angle") {
    return {
      componentHierarchyKo:
        "EvidenceDeckShell(rounded-2xl p-2) > MeasuredTelemetryStrip(tabular-nums) > UnmeasuredPlaceholderCard([측정 필요: ...]) > ComparisonMatrixTable > ExportAuditActionBar 계층으로 실측과 미측정 항목을 시각적으로 분리하고 가시 컨트롤을 5~9개로 유지한다.",
      stateFlowKo:
        "원고 측정 대기(Pending) → 실측 바인딩 완료(Measured) 또는 빈 원고 안전 폴백(UnmeasuredFallback) → 감사 리포트 직렬화(Exported) 순으로 전이하며, 0 나눗셈과 NaN 표시를 원천 차단한다.",
      verificationCaseKo:
        "Vitest에서 빈 입력 0컷 폴백·[측정 필요: ...] 표기·tabular-nums 숫자 떨림 방지를 검증하고, Playwright에서 WCAG AA 명암비 4.5:1 이상과 콘솔 오류 0건을 확인한다.",
    };
  }
  if (lensId === "practical-playbook" || lensId === "workflow-stack") {
    return {
      componentHierarchyKo:
        "PlaybookChecklistShell(rounded-2xl p-2) > ProgressCounterHeader(tabular-nums) > ThreeStepActionList(단계별 완료 기준 1개) > QuickPilotTriggerBar > SecondaryOptionsDisclosure(<details>) 계층으로 5~9개 실행 버튼만 노출한다.",
      stateFlowKo:
        "진단 시작(Diagnosing) → 기준선 2개 잠금(BaselineLocked) → 1회 파일럿 검증(PilotVerified) → 유지·폐기 확정(Decided) 순으로 전이하며, 실패 시 이전 단계 체크 상태를 유지한다.",
      verificationCaseKo:
        "Vitest에서 3단계 완료 기준 토글과 상태 복원을 검증하고, Playwright에서 키보드 Tab 순회·prefers-reduced-motion 전환 무력화·모바일 375px 스크롤 봉쇄(overscroll-contain)를 확인한다.",
    };
  }
  return {
    componentHierarchyKo:
      "BoundaryGuardShell(rounded-2xl p-2) > EdgeCaseSummaryStrip > EmptyErrorRecoveryCard > SafeZoneViewportFrame(overscroll-contain) > GuardrailDisclosure(<details>) 계층으로 경계 상태 점검 제어를 5~9개 예산 안에 배치한다.",
    stateFlowKo:
      "정상 화면(Ready) → 경계·빈 상태·오류 감지(EdgeDetected) → 안전 폴백 렌더링(SafeFallback) → 복구 재시도(Recovered) 순으로 전이하며, 포커스 유실과 레이아웃 점프를 차단한다.",
    verificationCaseKo:
      "Vitest에서 빈 상태·오류 복구·비식별 마스킹 경계를 검증하고, Playwright 데스크톱(1440x900)·모바일(375x812)에서 동심원 반경 정합·오버플로 0px·네트워크 오류 0건을 확인한다.",
  };
}

function resolveWeb3dProfile(lensId: AnyLensId): Web3dLensChoreographyProfile {
  if (lensId === "contrarian-take") {
    return {
      focalLengthMm: 18,
      cameraTiltDeg: -8,
      keyToFillRatio: "3.6:1",
      cameraNoteKo:
        "18mm 초광각 렌즈와 -8deg 로우 틸트로 공간 과밀 폴리곤 대신 주 피사체 실루엣과 깊이 대비를 전면에 세운다.",
      lightingAndNprKo:
        "키-필 조명 비율 3.6:1과 후면 림라이트로 배경과 인물 윤곽을 분리하고, NPR 셀 셰이딩 외곽선 1.35px 기준선을 잠근다.",
      fallbackFocusKo:
        "저전력 모바일 GPU 발열 감지 시 실시간 그림자 해상도를 1단계 낮추고 블룸을 우회하며, 캔버스 플로팅 HUD와 줌 나침반 비겹침을 지킨다.",
    };
  }
  if (lensId === "personal-story-hook") {
    return {
      focalLengthMm: 85,
      cameraTiltDeg: 0,
      keyToFillRatio: "2.4:1",
      cameraNoteKo:
        "85mm 망원 압축과 0deg 아이레벨 틸트로 표정·손끝 마찰 순간에 시선을 고정하고 오비트 카메라 클리핑을 차단한다.",
      lightingAndNprKo:
        "키-필 비율 2.4:1의 부드러운 주광과 피부 Subsurface·직물 Sheen 분리로 인물 감정선과 3D 배경 톤을 맞춘다.",
      fallbackFocusKo:
        "관절 이음새 8~12mm 겹침과 16세그먼트 이상 SubD 곡면으로 근접 샷 틈새를 막고, 모바일 발열 시 후처리 패스를 안전 폴백으로 전환한다.",
    };
  }
  if (lensId === "data-evidence-angle" || lensId === "unit-economics") {
    return {
      focalLengthMm: 35,
      cameraTiltDeg: 6,
      keyToFillRatio: "2.8:1",
      cameraNoteKo:
        "35mm 표준 스튜디오 렌즈와 +6deg 미세 하이 틸트로 실제 공간 비례(1.0 = 1m)와 동선 치수를 왜곡 없이 검증한다.",
      lightingAndNprKo:
        "키-필 비율 2.8:1 중립 스튜디오 조명과 Principled BSDF 유전체(Metallic 0.0)·금속(Metallic 1.0) 이진 규칙으로 재질 오차를 차단한다.",
      fallbackFocusKo:
        "glbforge desktop-hero@1·mobile-hero@1 프로파일로 드로우콜과 바이트 예산을 실측 대조하며, 미측정 씬 지표는 임의 추정 없이 표시한다.",
    };
  }
  if (lensId === "practical-playbook" || lensId === "workflow-stack") {
    return {
      focalLengthMm: 35,
      cameraTiltDeg: 0,
      keyToFillRatio: "3.0:1",
      cameraNoteKo:
        "35mm 기준 카메라와 0deg 수평 틸트 프리셋을 잠가 블록아웃→마이크로 베벨→UV→GLB 내보내기 단계 간 구도 일관성을 유지한다.",
      lightingAndNprKo:
        "키-필 비율 3.0:1 3점 스튜디오 리그와 NPR 셀 셰이딩 2단 섀도우 램프를 공유 머티리얼 3~6슬롯에 일괄 적용한다.",
      fallbackFocusKo:
        "비파괴 링크드 오버라이드와 44x44px 뷰포트 프리셋 버튼 5~9개 구성을 고정해 모바일·데스크톱 전환 시 조작 혼선을 차단한다.",
    };
  }
  return {
    focalLengthMm: 85,
    cameraTiltDeg: 12,
    keyToFillRatio: "3.2:1",
    cameraNoteKo:
      "85mm 압축 렌즈와 +12deg 부감 틸트로 히어로 정면에서 숨겨진 바닥 접지 오차·뒷면 틈새·측벽 이음새를 바로 점검한다.",
    lightingAndNprKo:
      "키-필 비율 3.2:1 경사 림라이트와 NPR 실루엣 외곽선 검사 모드로 백페이스 누락과 공면 Z-파이팅을 사전 차단한다.",
    fallbackFocusKo:
      "백페이스·측벽 UV 커버리지(마진 0.015 이상)를 전수 점검하고, 모바일 GPU 열 스로틀링 시 경량 셰이더 폴백과 HUD 비겹침을 유지한다.",
  };
}

export function buildFrontendProductSpecSections(
  lens: FreshIdeaLensCardV2,
  fmt: (section: string) => string,
  options?: { readonly bridgeForeignSourceToKorea?: boolean },
): readonly string[] {
  const profile = resolveFrontendProfile(lens.id);
  const firstAction = lens.playbookStepsKo?.[0]?.actionKo;
  const boundary = lens.falsifiableBoundaryKo;

  const sections: string[] = [
    fmt(
      `[컴포넌트 계층 및 5~9 컨트롤 예산] ${lens.headlineKo} 방향을 반영해 ${profile.componentHierarchyKo}`,
    ),
    fmt(
      `[상태 전이 및 마이크로 카피] ${profile.stateFlowKo}${boundary ? ` 적용 경계: ${boundary}` : ""}`,
    ),
    fmt(
      "[접근성·타이포·모션 가드레일] WCAG AA 명암비 4.5:1 이상, 터치·펜 히트 영역 44x44px(min-h-11) 이상, prefers-reduced-motion 모션 중립화, 한국어 어절 줄바꿈([word-break:keep-all]), 스크롤 전파 차단(overscroll-contain), 동심원 반경(외부 반경 = 내부 반경 + 패딩) 규칙을 고정한다.",
    ),
    fmt(
      `[Vitest + Playwright 검증 케이스] ${profile.verificationCaseKo}${
        firstAction ? ` 우선 검증 대상: ${firstAction}` : ""
      } 추가 실측 항목: [측정 필요: 실제 번들 청크 크기(KB) 및 모바일 LCP(ms)]를 확인한다.`,
    ),
  ];

  if (options?.bridgeForeignSourceToKorea) {
    sections.push(
      fmt(
        "[국내 스튜디오 UI 현지화] 한국어 실무 레이블을 전면에 두고 기술 식별자는 보조 캡션으로 분리하며, 한글 입력기(IME keyCode 229) 조합 중 조기 제출을 차단한다.",
      ),
    );
  }

  return Object.freeze(sections);
}

export function buildWeb3dBlenderChoreographySections(
  lens: FreshIdeaLensCardV2,
  fmt: (section: string) => string,
  options?: { readonly bridgeForeignSourceToKorea?: boolean },
): readonly string[] {
  const profile = resolveWeb3dProfile(lens.id);
  const boundary = lens.falsifiableBoundaryKo;

  const sections: string[] = [
    fmt(
      `[카메라 초점거리·틸트 연출 (${profile.focalLengthMm}mm · ${profile.cameraTiltDeg}deg)] ${lens.headlineKo} 장면에 맞춰 ${profile.cameraNoteKo}`,
    ),
    fmt(
      `[조명 키-필 대비(${profile.keyToFillRatio}) 및 실루엣·NPR 분리] ${profile.lightingAndNprKo}${
        boundary ? ` 적용 경계: ${boundary}` : ""
      }`,
    ),
    fmt(
      "[메시·머티리얼·glbforge 예산] 비다양체 에지·고립 정점 0건(0 non-manifold), 미터 실척(1.0 = 1m), 바닥 접지(Blender Z=0 / glTF Y=0), Principled BSDF 3~6개 드로우콜 슬롯, glbforge desktop-hero@1 및 mobile-hero@1 프로파일 통과를 고정한다. 미측정 항목은 [측정 필요: 대상 GLB 실제 삼각형 수·드로우콜·바이트 용량]으로 유지한다.",
    ),
    fmt(
      `[백페이스·측벽 UV 및 모바일 GPU 열 폴백] 백페이스·측벽 UV 커버리지(아일랜드 마진 0.015 이상)를 확인하고 ${profile.fallbackFocusKo}`,
    ),
  ];

  if (options?.bridgeForeignSourceToKorea) {
    sections.push(
      fmt(
        "[국내 세로 스크롤 웹툰 3D 정합] 모바일 375px 세로 스크롤 컷 비율과 인물 2D 선화 두께(1.35px 기준선)에 맞춰 카메라 FOV와 외곽선 패스를 보정한다.",
      ),
    );
  }

  return Object.freeze(sections);
}
