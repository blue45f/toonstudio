import { useEffect } from "react";

/** Starts optional persistence outside the eager editor bundle and pen-down dependency path. */
export function useStudioTournamentPersistenceBoot(): void {
  useEffect(() => {
    let active = true;
    void import("../../workspace/tournament-persistence-bootstrap")
      .then(({ bootStudioTournamentPersistence }) => {
        if (active) void bootStudioTournamentPersistence();
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);
}
