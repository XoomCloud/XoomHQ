import { useState } from "react";
import { useEventListener } from "../lib/use-event-listener";

type InstallPrompt = Event & { prompt(): Promise<unknown> };

declare global {
  interface WindowEventMap {
    beforeinstallprompt: InstallPrompt;
  }
}

export function useInstallPrompt(): (() => void) | null {
  const [prompt, setPrompt] = useState<InstallPrompt | null>(null);
  useEventListener(window, "beforeinstallprompt", (event) => {
    event.preventDefault();
    setPrompt(event);
  });
  if (!prompt) return null;
  return () => {
    setPrompt(null);
    void prompt.prompt();
  };
}
