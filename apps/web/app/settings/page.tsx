"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CircleAlert, CircleCheck, CircleX, Loader2, Moon, RefreshCw, ServerOff, Sun } from "lucide-react";
import { useTheme } from "next-themes";
import { useState, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { AppHeader } from "@/components/app-header";
import { BackupSection } from "@/features/backup/BackupSection";
import { Button } from "@/components/ui/button";
import { api, API_BASE, backendAvailable } from "@/services/api";
import { listVoices } from "@/services/audio-service";

interface AppSettings {
  ollama_base_url: string;
  ollama_model: string;
  tts_voice: string;
  ffmpeg_path: string;
  rhubarb_path: string;
  default_resolution: "480p" | "720p" | "1080p";
  default_fps: 24 | 30;
  default_aspect_ratio: "9:16" | "16:9" | "1:1";
  theme: "dark" | "light";
}
interface SettingsPayload {
  settings: AppSettings;
  info: { data_dir: string; tts_provider: string; api: string; render_concurrency: number };
}
interface Check {
  name: string;
  ok: boolean;
  detail: string;
  required: boolean;
  hint: string;
}

const input = "h-8 w-full rounded-md border border-input bg-background/60 px-2.5 outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40";
const message = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong");

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="grid grid-cols-[200px_1fr] items-start gap-3 py-2">
      <span className="pt-1.5">
        <span className="font-medium">{label}</span>
        {hint ? <span className="block text-xs text-muted-foreground">{hint}</span> : null}
      </span>
      <span>{children}</span>
    </label>
  );
}

export default function SettingsPage() {
  const { theme, setTheme } = useTheme();
  // True only on the client, so the theme buttons do not mismatch during hydration.
  const mounted = useSyncExternalStore(() => () => {}, () => true, () => false);
  const online = useQuery({ queryKey: ["backend"], queryFn: () => backendAvailable(true), staleTime: 5_000 });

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
                <Button
                  key={id}
                  variant={mounted && theme === id ? "default" : "outline"}
                  aria-pressed={mounted && theme === id}
                  onClick={() => {
                    setTheme(id);
                    if (online.data) void api("/settings", { method: "PUT", json: { theme: id } }).catch(() => {});
                  }}
                >
                  <Icon /> {label}
                </Button>
              ))}
            </div>
          </section>

          {online.isLoading ? (
            <p className="flex items-center gap-2 text-muted-foreground">
              <Loader2 className="size-4 animate-spin" /> Checking the local server
            </p>
          ) : online.data ? (
            <ServerSettings />
          ) : (
            <section className="flex flex-col items-start gap-2 rounded-xl border border-dashed p-5">
              <h2 className="flex items-center gap-2 font-medium">
                <ServerOff className="size-4" /> The local server is not running
              </h2>
              <p className="text-muted-foreground">
                ToonStudio could not reach {API_BASE}. Projects are being kept in this browser, and audio, text-to-speech and lip-sync are unavailable. Start everything with <code>scripts/start</code>.
              </p>
              <Button variant="outline" onClick={() => online.refetch()}>
                <RefreshCw /> Check again
              </Button>
            </section>
          )}
        </div>
      </main>
    </div>
  );
}

function ServerSettings() {
  const qc = useQueryClient();
  const settings = useQuery({ queryKey: ["settings"], queryFn: () => api<SettingsPayload>("/settings") });
  const health = useQuery({ queryKey: ["health"], queryFn: () => api<{ status: string; checks: Check[] }>("/health?full=true") });
  const voices = useQuery({ queryKey: ["voices"], queryFn: listVoices });
  const storage = useQuery({ queryKey: ["storage"], queryFn: () => api<{ cacheBytes: number; projects: number }>("/maintenance/storage") });
  const [draft, setDraft] = useState<Partial<AppSettings>>({});

  const save = useMutation({
    mutationFn: (patch: Partial<AppSettings>) => api<SettingsPayload>("/settings", { method: "PUT", json: patch }),
    onSuccess: (data) => {
      qc.setQueryData(["settings"], data);
      setDraft({});
      toast.success("Settings saved");
      void qc.invalidateQueries({ queryKey: ["health"] });
      void qc.invalidateQueries({ queryKey: ["voices"] });
    },
    onError: (e) => toast.error(message(e)),
  });
  const maintenance = useMutation({
    mutationFn: (path: string) => api<{ removed: number }>(path, { method: "POST" }),
    onSuccess: (d) => {
      toast.success(`Removed ${d.removed} file${d.removed === 1 ? "" : "s"}`);
      void qc.invalidateQueries({ queryKey: ["storage"] });
    },
    onError: (e) => toast.error(message(e)),
  });

  if (settings.isLoading || !settings.data) return <p className="text-muted-foreground">Loading settings…</p>;
  const current = { ...settings.data.settings, ...draft };
  const set = <K extends keyof AppSettings>(key: K, value: AppSettings[K]) => setDraft((d) => ({ ...d, [key]: value }));
  const dirty = Object.keys(draft).length > 0;
  const info = settings.data.info;

  return (
    <>
      <section className="rounded-xl border bg-card p-4">
        <div className="mb-2 flex items-center justify-between">
          <h2 className="font-medium">Local dependencies</h2>
          <Button variant="ghost" size="sm" onClick={() => health.refetch()} disabled={health.isFetching}>
            <RefreshCw className={health.isFetching ? "animate-spin" : ""} /> Re-check
          </Button>
        </div>
        {health.isLoading ? (
          <p className="text-muted-foreground">Running checks…</p>
        ) : (
          <ul className="flex flex-col divide-y">
            {(health.data?.checks ?? []).map((c) => (
              <li key={c.name} className="flex items-start gap-2.5 py-2">
                {c.ok ? <CircleCheck className="mt-0.5 size-4 shrink-0 text-emerald-500" /> : c.required ? <CircleX className="mt-0.5 size-4 shrink-0 text-destructive" /> : <CircleAlert className="mt-0.5 size-4 shrink-0 text-amber-500" />}
                <span className="min-w-0">
                  <span className="font-medium">{c.name}</span>
                  {!c.ok && !c.required ? <span className="ml-2 text-xs text-muted-foreground">optional</span> : null}
                  <span className="block break-words text-xs text-muted-foreground">{c.detail}</span>
                  {c.hint ? <span className="block text-xs">{c.hint}</span> : null}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="rounded-xl border bg-card p-4">
        <h2 className="mb-1 font-medium">Storage</h2>
        <Field label="Local storage directory" hint="Set DATA_DIR in .env to change it.">
          <input className={input} value={info.data_dir} readOnly aria-label="Local storage directory" />
        </Field>
        <p className="mb-2 text-xs text-muted-foreground">
          {storage.data ? `${storage.data.projects} project(s) on disk; ${(storage.data.cacheBytes / 1048576).toFixed(1)} MB of cached speech and lip-sync.` : ""}
        </p>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" disabled={maintenance.isPending} onClick={() => maintenance.mutate("/maintenance/clear-cache")}>
            Clear speech cache
          </Button>
          <Button variant="outline" size="sm" disabled={maintenance.isPending} onClick={() => maintenance.mutate("/maintenance/cleanup-temp")}>
            Delete temporary files
          </Button>
        </div>
      </section>

      <BackupSection />

      <form
        className="rounded-xl border bg-card p-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (dirty) save.mutate(draft);
        }}
      >
        <h2 className="mb-1 font-medium">Speech and tools</h2>
        <Field label="Default voice" hint={`Provider: ${info.tts_provider}`}>
          <select className={input} value={current.tts_voice} onChange={(e) => set("tts_voice", e.target.value)}>
            <option value="">Automatic (match the character)</option>
            {(voices.data?.voices ?? []).map((v) => (
              <option key={v.id} value={v.id}>
                {v.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="FFmpeg executable" hint="Command name or full path">
          <input className={input} value={current.ffmpeg_path} onChange={(e) => set("ffmpeg_path", e.target.value)} spellCheck={false} />
        </Field>
        <Field label="Rhubarb executable" hint="Command name or full path">
          <input className={input} value={current.rhubarb_path} onChange={(e) => set("rhubarb_path", e.target.value)} spellCheck={false} />
        </Field>

        <h2 className="mt-4 mb-1 font-medium">AI story generation</h2>
        <Field label="Ollama server URL">
          <input className={input} value={current.ollama_base_url} onChange={(e) => set("ollama_base_url", e.target.value)} spellCheck={false} />
        </Field>
        <Field label="AI model" hint="A small model suits 4 GB of VRAM">
          <input className={input} value={current.ollama_model} onChange={(e) => set("ollama_model", e.target.value)} spellCheck={false} />
        </Field>

        <h2 className="mt-4 mb-1 font-medium">Video export defaults</h2>
        <Field label="Resolution">
          <select className={input} value={current.default_resolution} onChange={(e) => set("default_resolution", e.target.value as AppSettings["default_resolution"])}>
            <option value="480p">480p</option>
            <option value="720p">720p</option>
            <option value="1080p">1080p</option>
          </select>
        </Field>
        <Field label="Frame rate">
          <select className={input} value={current.default_fps} onChange={(e) => set("default_fps", Number(e.target.value) as 24 | 30)}>
            <option value={24}>24 fps</option>
            <option value={30}>30 fps</option>
          </select>
        </Field>
        <Field label="Aspect ratio">
          <select className={input} value={current.default_aspect_ratio} onChange={(e) => set("default_aspect_ratio", e.target.value as AppSettings["default_aspect_ratio"])}>
            <option value="9:16">9:16</option>
            <option value="16:9">16:9</option>
            <option value="1:1">1:1</option>
          </select>
        </Field>
        <div className="mt-3 flex justify-end gap-2">
          <Button type="button" variant="outline" disabled={!dirty} onClick={() => setDraft({})}>
            Discard
          </Button>
          <Button type="submit" disabled={!dirty || save.isPending}>
            {save.isPending ? <Loader2 className="animate-spin" /> : null} Save settings
          </Button>
        </div>
      </form>
    </>
  );
}
