import { IconMoon, IconSun } from "@tabler/icons-react";
import { useEffect, useState } from "react";
import { Button } from "~/components/ui/button";

type ThemeMode = "light" | "dark";

function getResolvedMode(): ThemeMode {
  if (typeof document === "undefined") return "light";
  const explicit = document.documentElement.dataset.mode;
  if (explicit === "dark" || explicit === "light") return explicit;
  return window.matchMedia("(prefers-color-scheme: dark)").matches
    ? "dark"
    : "light";
}

function applyMode(mode: ThemeMode) {
  document.documentElement.dataset.mode = mode;
  document.documentElement.classList.toggle("dark", mode === "dark");
  document.documentElement.classList.toggle("light", mode === "light");
  try {
    localStorage.setItem("hmc-theme", mode);
  } catch {
    // Ignore storage errors in restricted environments
  }
}

export function ThemeToggle() {
  const [mode, setMode] = useState<ThemeMode>("light");

  useEffect(() => {
    setMode(getResolvedMode());
  }, []);

  const nextMode: ThemeMode = mode === "dark" ? "light" : "dark";

  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      aria-label={`Switch to ${nextMode} theme`}
      onClick={() => {
        applyMode(nextMode);
        setMode(nextMode);
      }}
    >
      {mode === "dark" ? (
        <IconSun data-icon="inline-start" />
      ) : (
        <IconMoon data-icon="inline-start" />
      )}
      <span className="hidden sm:inline">
        {mode === "dark" ? "Light" : "Dark"}
      </span>
    </Button>
  );
}
