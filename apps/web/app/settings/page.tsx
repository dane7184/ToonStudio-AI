"use client";

import { Monitor, Moon, Sun } from "lucide-react";
import { useTheme } from "next-themes";
import { useEffect, useState, useSyncExternalStore } from "react";
import { AppHeader } from "@/components/app-header";
import { Button } from "@/components/ui/button";

const PLANNED = [
  ["Local storage directory", "Phase 2", "Projects currently live in this browser's IndexedDB. The data/ folder layout arrives with the backend."],
  ["Ollama server URL and model", "Phase 3", "Default will be http://localhost:11434 with a small Qwen model."],
  ["TTS voice (Piper)", "Phase 2", "No voices are installed yet."],
  ["FFmpeg and Rhubarb paths", "Phase 2 / 4", "Used for audio processing, lip-sync and video encoding."],
  ["Default resolution, frame rate, aspect ratio", "Phase 4", "Per-project aspect ratio and frame rate are already editable in the studio."],
  ["Dependency health checks", "Phase 2", "Needs the local API to probe Ollama, Piper, Rhubarb and FFmpeg."],
] as const;

export default function SettingsPage() {
  const { theme, setTheme } = useTheme();
  // True only on the client, so the theme buttons do not mismatch during hydration.
  const mounted = useSyncExternalStore(() => () => {}, () => true, () => false);
  const [usage, setUsage] = useState<string | null>(null);
  useEffect(() => {
    navigator.storage
      ?.estimate?.()
      .then((e) => setUsage(`${((e.usage ?? 0) / 1048576).toFixed(1)} MB used by local projects in this browser`))
      .catch(() => setUsage(null));
  }, []);
  return (
    <div className="flex h-full flex-col">
      <AppHeader />
      <main className="flex-1 overflow-y-auto">
        <div className="mx-auto flex max-w-3xl flex-col gap-6 px-6 py-6">
          <h1 className="text-lg font-semibold">Settings</h1>
          <section className="rounded-xl border bg-card p-4">
            <h2 className="mb-3 font-medium">Theme</h2>
            <div className="flex gap-2">
              {(
                [
                  ["dark", "Dark", Moon],
                  ["light", "Light", Sun],
                ] as const
              ).map(([id, label, Icon]) => (
                <Button key={id} variant={mounted && theme === id ? "default" : "outline"} onClick={() => setTheme(id)} aria-pressed={mounted && theme === id}>
                  <Icon /> {label}
                </Button>
              ))}
            </div>
          </section>
          <section className="rounded-xl border bg-card p-4">
            <h2 className="mb-1 flex items-center gap-2 font-medium">
              <Monitor className="size-4" /> Storage
            </h2>
            <p className="text-muted-foreground">{usage ?? "Projects are stored locally in this browser."} Use Export on the dashboard to back a project up as a file.</p>
          </section>
          <section className="rounded-xl border bg-card p-4">
            <h2 className="mb-3 font-medium">Not available yet</h2>
            <ul className="flex flex-col divide-y">
              {PLANNED.map(([name, phase, note]) => (
                <li key={name} className="flex items-start gap-3 py-2">
                  <span className="mt-0.5 w-20 shrink-0 rounded-full border px-2 py-0.5 text-center text-[11px] text-muted-foreground">{phase}</span>
                  <span>
                    <span className="font-medium">{name}</span>
                    <span className="block text-muted-foreground">{note}</span>
                  </span>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </main>
    </div>
  );
}
