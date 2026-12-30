import { useRouterState } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import {
  getGameConfig,
  isGameSlug,
  type GameConfig,
  type GameSlug,
} from "~/lib/games";

export type ActiveGame = "all" | GameSlug;

const STORAGE_KEY = "hmc-active-game";
const CHANGE_EVENT = "hmc-active-game-change";

function readStoredGame(): ActiveGame {
  if (typeof window === "undefined") return "all";
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    return isGameSlug(raw) ? raw : "all";
  } catch {
    return "all";
  }
}

function writeStoredGame(next: ActiveGame) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, next);
  } catch {
    // Ignore storage errors in restricted environments
  }
  window.dispatchEvent(new CustomEvent<ActiveGame>(CHANGE_EVENT, { detail: next }));
}

export function useActiveGame(): {
  activeGame: ActiveGame;
  setActiveGame: (next: ActiveGame) => void;
  activeGameConfig: GameConfig | undefined;
} {
  const searchGame = useRouterState({
    select: (s) => {
      const g = (s.location.search as Record<string, unknown> | undefined)?.game;
      return isGameSlug(g) ? g : null;
    },
  });

  const [storedGame, setStoredGame] = useState<ActiveGame>("all");

  useEffect(() => {
    setStoredGame(readStoredGame());

    const onCustom = (e: Event) => {
      const detail = (e as CustomEvent<ActiveGame>).detail;
      setStoredGame(detail === "all" || isGameSlug(detail) ? detail : "all");
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key === STORAGE_KEY) {
        setStoredGame(readStoredGame());
      }
    };

    window.addEventListener(CHANGE_EVENT, onCustom);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(CHANGE_EVENT, onCustom);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  const setActiveGame = useCallback((next: ActiveGame) => {
    setStoredGame(next);
    writeStoredGame(next);
  }, []);

  const activeGame: ActiveGame = searchGame ?? storedGame;
  const activeGameConfig =
    activeGame === "all" ? undefined : getGameConfig(activeGame);

  return { activeGame, setActiveGame, activeGameConfig };
}
