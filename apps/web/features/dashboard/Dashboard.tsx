"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Copy, Download, FilePlus2, Film, HardDrive, Loader2, Mic, MoreVertical, Pencil, Search, ServerOff, Sparkles, Trash2, Upload, Wand2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { CHARACTERS } from "@toonstudio/character-assets";
import { createProject } from "@toonstudio/scene-schema";
import type { AspectRatio, ProjectSummary } from "@toonstudio/shared-types";
import { AppHeader } from "@/components/app-header";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { GenerateDialog } from "@/features/ai/GenerateDialog";
import { CharacterThumb } from "@/features/characters/CharacterThumb";
import { createSampleStory } from "@/features/editor/sample-story";
import { makeCharacter } from "@/lib/factories";
import { api, backendAvailable } from "@/services/api";
import { useEditor } from "@/stores/editor-store";
import { cn } from "@/lib/utils";
import { browserProjectService, downloadBlob, migrateBrowserProjects, projectService, ProjectValidationError, safeFileName } from "@/services/project-service";
import { formatTime } from "@/stores/playback";

const ASPECTS: { id: AspectRatio; label: string; hint: string; box: string }[] = [
  { id: "9:16", label: "9:16", hint: "Reels, TikTok, Shorts", box: "h-12 w-7" },
  { id: "16:9", label: "16:9", hint: "YouTube, landscape", box: "h-7 w-12" },
  { id: "1:1", label: "1:1", hint: "Square post", box: "h-9 w-9" },
];

function errorMessage(e: unknown): string {
  if (e instanceof ProjectValidationError) return `${e.message} (${e.issues[0]?.path}: ${e.issues[0]?.message})`;
  return e instanceof Error ? e.message : "Something went wrong";
}

export function Dashboard() {
  const router = useRouter();
  const qc = useQueryClient();
  const [search, setSearch] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState("Untitled project");
  const [chosenAspect, setAspect] = useState<AspectRatio | null>(null);
  const [audioOpen, setAudioOpen] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const [audioCharacter, setAudioCharacter] = useState(CHARACTERS[0]?.id ?? "");

  const online = useQuery({ queryKey: ["backend"], queryFn: () => backendAvailable(true), staleTime: 10_000 });
  const defaults = useQuery({ queryKey: ["settings"], queryFn: () => api<{ settings: { default_aspect_ratio: AspectRatio } }>("/settings"), enabled: online.data === true });
  const aspect: AspectRatio = chosenAspect ?? defaults.data?.settings.default_aspect_ratio ?? "9:16";
  // Projects made before the local server existed live in this browser; offer to move them to disk.
  const stranded = useQuery({ queryKey: ["browser-projects"], queryFn: () => browserProjectService.list(), enabled: online.data === true });
  const [renaming, setRenaming] = useState<ProjectSummary | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [deleting, setDeleting] = useState<ProjectSummary | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const projects = useQuery({ queryKey: ["projects", online.data], queryFn: () => projectService.list(), enabled: !online.isLoading });
  const refresh = () => qc.invalidateQueries({ queryKey: ["projects"] });
  const onError = (e: unknown) => toast.error(errorMessage(e));

  const create = useMutation({
    mutationFn: async () => {
      const project = createProject(name.trim() || "Untitled project", aspect);
      await projectService.save(project, null);
      return project;
    },
    onSuccess: (p) => router.push(`/studio/${p.id}`),
    onError,
  });
  const fromAudio = useMutation({
    mutationFn: async () => {
      const rig = CHARACTERS.find((c) => c.id === audioCharacter) ?? CHARACTERS[0];
      const project = createProject(`${rig.name} talking`, aspect);
      project.scenes[0].backgroundId = "living-room";
      project.scenes[0].objects.push(makeCharacter(rig.id, { x: 0.5, y: 0.9, scale: 1.25, z: 1 }));
      await projectService.save(project, null);
      return project;
    },
    onSuccess: (p) => {
      useEditor.setState({ leftPanel: "audio", leftOpen: true });
      router.push(`/studio/${p.id}`);
    },
    onError,
  });
  const migrate = useMutation({
    mutationFn: () => migrateBrowserProjects(),
    onSuccess: (n) => {
      toast.success(`Moved ${n} project${n === 1 ? "" : "s"} to local storage`);
      void qc.invalidateQueries({ queryKey: ["browser-projects"] });
      refresh();
    },
    onError,
  });
  const sample = useMutation({
    mutationFn: async () => {
      const project = createSampleStory();
      await projectService.save(project, null);
      return project;
    },
    onSuccess: (p) => router.push(`/studio/${p.id}`),
    onError,
  });
  const rename = useMutation({
    mutationFn: ({ id, value }: { id: string; value: string }) => projectService.rename(id, value),
    onSuccess: () => {
      setRenaming(null);
      refresh();
    },
    onError,
  });
  const duplicate = useMutation({
    mutationFn: (id: string) => projectService.duplicate(id),
    onSuccess: (p) => {
      toast.success(`Created "${p.name}"`);
      refresh();
    },
    onError,
  });
  const remove = useMutation({
    mutationFn: (id: string) => projectService.remove(id),
    onSuccess: () => {
      setDeleting(null);
      toast.success("Project deleted");
      refresh();
    },
    onError,
  });
  const importFile = useMutation({
    mutationFn: (file: File) => projectService.importFile(file),
    onSuccess: (p) => {
      toast.success(`Imported "${p.name}"`);
      refresh();
    },
    onError,
  });

  async function exportProject(p: ProjectSummary) {
    try {
      const { blob, extension } = await projectService.exportFile(p.id);
      downloadBlob(blob, `${safeFileName(p.name)}.${extension}`);
    } catch (e) {
      onError(e);
    }
  }

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const all = projects.data ?? [];
    return q ? all.filter((p) => p.name.toLowerCase().includes(q)) : all;
  }, [projects.data, search]);

  return (
    <div className="flex h-full flex-col">
      <AppHeader />
      <main className="flex-1 overflow-y-auto">
        <div className="mx-auto flex max-w-6xl flex-col gap-8 px-6 py-8">
          <section className="grid grid-cols-3 gap-4">
            <ActionCard
              icon={<FilePlus2 className="size-5" />}
              title="Create new project"
              text="Start with an empty stage and build scenes by hand."
              onClick={() => setCreateOpen(true)}
              primary
            />
            <ActionCard
              icon={<Wand2 className="size-5" />}
              title="Generate video with AI"
              text="Turn a story idea into scenes with voices, written by a local Ollama model."
              onClick={() => (online.data ? setAiOpen(true) : toast.error("Start the local server (scripts/start) to generate stories. The sample story works without it."))}
            />
            <ActionCard
              icon={<Mic className="size-5" />}
              title="Animate from audio"
              text="Record or upload a voice and lip-sync a character to it."
              onClick={() => (online.data ? setAudioOpen(true) : toast.error("Start the local server (scripts/start) to use recording, text-to-speech and lip-sync."))}
            />
          </section>

          <section className="flex flex-col gap-4">
            <div className="flex items-center gap-3">
              <h1 className="text-lg font-semibold">Recent projects</h1>
              <span className="text-muted-foreground">{projects.data ? `${projects.data.length} total` : ""}</span>
              {online.data === true ? (
                <span className="flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] text-muted-foreground" title="Projects are saved as files under the data folder">
                  <HardDrive className="size-3" /> Saved on this computer
                </span>
              ) : online.data === false ? (
                <span className="flex items-center gap-1 rounded-full border border-amber-500/50 px-2 py-0.5 text-[11px] text-amber-500" title="The local server is not running; projects are kept in this browser and audio is unavailable">
                  <ServerOff className="size-3" /> Server offline: browser storage
                </span>
              ) : null}
              <div className="relative ml-auto w-64">
                <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search projects" className="pl-8" aria-label="Search projects" />
              </div>
              <Button variant="outline" onClick={() => fileInput.current?.click()} disabled={importFile.isPending}>
                <Upload /> Import
              </Button>
              <Button variant="outline" onClick={() => sample.mutate()} disabled={sample.isPending}>
                <Sparkles /> Sample story
              </Button>
              <input
                ref={fileInput}
                type="file"
                accept=".zip,.json,application/zip,application/json"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) importFile.mutate(file);
                  e.target.value = "";
                }}
              />
            </div>

            {online.data && stranded.data && stranded.data.length > 0 ? (
              <div className="flex items-center gap-3 rounded-lg border border-primary/40 bg-accent/40 px-3 py-2">
                <span className="flex-1">
                  {stranded.data.length} project{stranded.data.length === 1 ? " is" : "s are"} still stored in this browser from before the local server was set up.
                </span>
                <Button size="sm" onClick={() => migrate.mutate()} disabled={migrate.isPending}>
                  {migrate.isPending ? <Loader2 className="animate-spin" /> : <HardDrive />} Move to local storage
                </Button>
              </div>
            ) : null}

            {projects.isLoading || online.isLoading ? (
              <div className="flex h-48 items-center justify-center text-muted-foreground">
                <Loader2 className="mr-2 size-4 animate-spin" /> Loading projects
              </div>
            ) : projects.isError ? (
              <div className="rounded-lg border border-destructive/40 p-6 text-destructive">Could not read local projects: {errorMessage(projects.error)}</div>
            ) : filtered.length === 0 ? (
              <div className="flex h-56 flex-col items-center justify-center gap-3 rounded-xl border border-dashed text-center">
                <Film className="size-8 text-muted-foreground" />
                {search ? (
                  <p className="text-muted-foreground">No project matches &ldquo;{search}&rdquo;.</p>
                ) : (
                  <>
                    <p className="text-muted-foreground">No projects yet. Create one, or open the sample story to see the editor in action.</p>
                    <div className="flex gap-2">
                      <Button onClick={() => setCreateOpen(true)}>
                        <FilePlus2 /> New project
                      </Button>
                      <Button variant="outline" onClick={() => sample.mutate()}>
                        <Sparkles /> Open sample story
                      </Button>
                    </div>
                  </>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-[repeat(auto-fill,minmax(210px,1fr))] gap-4">
                {filtered.map((p) => (
                  <article key={p.id} className="group flex flex-col overflow-hidden rounded-xl border bg-card transition-colors hover:border-primary/60">
                    <button
                      type="button"
                      onClick={() => router.push(`/studio/${p.id}`)}
                      className="flex h-44 items-center justify-center bg-canvas outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      aria-label={`Open ${p.name}`}
                    >
                      {p.thumbnail ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={p.thumbnail} alt="" className="max-h-full max-w-full object-contain" />
                      ) : (
                        <Film className="size-8 text-muted-foreground/60" />
                      )}
                    </button>
                    <div className="flex items-start gap-1 p-3">
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-medium" title={p.name}>
                          {p.name}
                        </div>
                        <div className="mt-0.5 text-xs text-muted-foreground">
                          {p.aspectRatio} · {p.sceneCount} scene{p.sceneCount === 1 ? "" : "s"} · {formatTime(p.duration)}
                        </div>
                        <div className="text-xs text-muted-foreground">Edited {new Date(p.updatedAt).toLocaleString()}</div>
                      </div>
                      <DropdownMenu>
                        <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label={`Actions for ${p.name}`} />}>
                          <MoreVertical />
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-44">
                          <DropdownMenuItem onClick={() => router.push(`/studio/${p.id}`)}>
                            <Film /> Open
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            onClick={() => {
                              setRenameValue(p.name);
                              setRenaming(p);
                            }}
                          >
                            <Pencil /> Rename
                          </DropdownMenuItem>
                          <DropdownMenuItem onClick={() => duplicate.mutate(p.id)}>
                            <Copy /> Duplicate
                          </DropdownMenuItem>
                          <DropdownMenuItem onClick={() => exportProject(p)}>
                            <Download /> Export file
                          </DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem variant="destructive" onClick={() => setDeleting(p)}>
                            <Trash2 /> Delete
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>
        </div>
      </main>

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent>
          <form
            className="flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              create.mutate();
            }}
          >
            <DialogHeader>
              <DialogTitle>New project</DialogTitle>
              <DialogDescription>Projects are stored on this computer only.</DialogDescription>
            </DialogHeader>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="project-name">Name</Label>
              <Input id="project-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={160} autoFocus />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label>Aspect ratio</Label>
              <div className="grid grid-cols-3 gap-2">
                {ASPECTS.map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    onClick={() => setAspect(a.id)}
                    aria-pressed={aspect === a.id}
                    className={cn(
                      "flex flex-col items-center gap-2 rounded-lg border p-3 transition-colors hover:bg-muted",
                      aspect === a.id && "border-primary bg-accent",
                    )}
                  >
                    <span className="flex h-12 items-center">
                      <span className={cn("rounded-sm border-2 border-current", a.box)} />
                    </span>
                    <span className="font-medium">{a.label}</span>
                    <span className="text-xs text-muted-foreground">{a.hint}</span>
                  </button>
                ))}
              </div>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={create.isPending}>
                {create.isPending ? <Loader2 className="animate-spin" /> : null} Create project
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <GenerateDialog open={aiOpen} onOpenChange={setAiOpen} defaultAspect={aspect} />

      <Dialog open={audioOpen} onOpenChange={setAudioOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Animate from audio</DialogTitle>
            <DialogDescription>Pick who speaks. In the studio you can record, upload or type the speech, and the mouth is animated to it.</DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-6 gap-1.5">
            {CHARACTERS.map((rig) => (
              <button
                key={rig.id}
                type="button"
                aria-pressed={audioCharacter === rig.id}
                onClick={() => setAudioCharacter(rig.id)}
                className={cn("flex flex-col items-center rounded-lg border p-1 text-[11px] transition-colors hover:bg-muted", audioCharacter === rig.id && "border-primary bg-accent")}
              >
                <CharacterThumb rig={rig} height={84} />
                {rig.name}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2">
            <Label>Aspect ratio</Label>
            {ASPECTS.map((a) => (
              <Button key={a.id} size="sm" variant={aspect === a.id ? "default" : "outline"} aria-pressed={aspect === a.id} onClick={() => setAspect(a.id)}>
                {a.label}
              </Button>
            ))}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAudioOpen(false)}>
              Cancel
            </Button>
            <Button disabled={fromAudio.isPending} onClick={() => fromAudio.mutate()}>
              {fromAudio.isPending ? <Loader2 className="animate-spin" /> : <Mic />} Open studio
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!renaming} onOpenChange={(o) => !o && setRenaming(null)}>
        <DialogContent>
          <form
            className="flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (renaming) rename.mutate({ id: renaming.id, value: renameValue });
            }}
          >
            <DialogHeader>
              <DialogTitle>Rename project</DialogTitle>
            </DialogHeader>
            <Input value={renameValue} onChange={(e) => setRenameValue(e.target.value)} maxLength={160} autoFocus aria-label="Project name" />
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setRenaming(null)}>
                Cancel
              </Button>
              <Button type="submit" disabled={!renameValue.trim() || rename.isPending}>
                Rename
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={!!deleting} onOpenChange={(o) => !o && setDeleting(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete &ldquo;{deleting?.name}&rdquo;?</DialogTitle>
            <DialogDescription>The project and its imported images are removed from this computer. This cannot be undone.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleting(null)}>
              Cancel
            </Button>
            <Button variant="destructive" disabled={remove.isPending} onClick={() => deleting && remove.mutate(deleting.id)}>
              <Trash2 /> Delete project
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function ActionCard({ icon, title, text, badge, primary, onClick }: { icon: React.ReactNode; title: string; text: string; badge?: string; primary?: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "relative flex flex-col gap-2 rounded-xl border bg-card p-5 text-left transition-colors outline-none hover:border-primary/70 focus-visible:ring-2 focus-visible:ring-ring",
        primary && "border-primary/50 bg-accent/50",
      )}
    >
      <span className={cn("flex size-9 items-center justify-center rounded-lg bg-muted", primary && "bg-primary text-primary-foreground")}>{icon}</span>
      <span className="text-base font-semibold">{title}</span>
      <span className="text-muted-foreground">{text}</span>
      {badge ? <span className="absolute top-4 right-4 rounded-full border px-2 py-0.5 text-[11px] text-muted-foreground">{badge}</span> : null}
    </button>
  );
}
