/**
 * Steamworks 연동 준비.
 *
 * Steamworks SDK는 아직 연동하지 않았다. 이 모듈은 실제 연동 전까지
 * (1) Steam 클라이언트에서 실행 중인지 감지하고, (2) Steamworks 기능 호출
 * 자리를 인터페이스로만 남겨둔다. App ID·키 같은 비밀값은 코드에 두지 않는다.
 *
 * 실제 연동 순서(Steamworks 앱 생성 뒤):
 * 1. Steamworks SDK를 파트너 페이지에서 받아 greenworks를 동적 import로 연결한다.
 * 2. 개발 중에는 steam_appid.txt로 App ID를 주입한다(커밋 금지).
 * 3. 이 파일의 SteamworksClient를 greenworks 구현으로 바꾼다.
 */
export interface SteamRuntime {
  /** Steam 클라이언트에서 실행 중이면 true. */
  runningUnderSteam: boolean;
  /** Steam이 준 App ID. Steam 밖에서는 null. */
  appId: string | null;
}

/**
 * Steam 클라이언트는 게임을 실행할 때 SteamAppId 환경 변수를 준다.
 * 이 값만으로 Steam 실행 여부를 가린다.
 */
export function detectSteamRuntime(
  environment: NodeJS.ProcessEnv = process.env,
): SteamRuntime {
  const appId = environment.SteamAppId?.trim() || null;
  if (!appId) return { runningUnderSteam: false, appId: null };
  if (!/^\d+$/u.test(appId)) {
    return { runningUnderSteam: false, appId: null };
  }
  return { runningUnderSteam: true, appId };
}

export interface SteamworksStatus {
  integrated: boolean;
  runningUnderSteam: boolean;
  appId: string | null;
  message: string;
}

/**
 * Steamworks 기능 호출 자리. SDK 미연동 상태에서는 항상 미연동 이유를 돌려준다.
 * 실제 연동 뒤에 이 구현만 greenworks 호출로 바꾼다.
 */
export class SteamworksClient {
  private readonly runtime: SteamRuntime;

  constructor(runtime: SteamRuntime) {
    this.runtime = runtime;
  }

  status(): SteamworksStatus {
    return {
      integrated: false,
      runningUnderSteam: this.runtime.runningUnderSteam,
      appId: this.runtime.appId,
      message:
        "Steamworks SDK가 연동되지 않았습니다. 도전 과제·클라우드 저장은 쓸 수 없습니다.",
    };
  }

  unlockAchievement(_achievementId: string): SteamworksStatus {
    return this.status();
  }
}
