"use client";

import { useQuery } from "@tanstack/react-query";
import { AudioLines, Loader2, Mic, Music, Play, ServerOff, Speech, Square, Trash2, Upload, Volume2, VolumeX } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { getCharacter } from "@toonstudio/character-assets";
import { audioClipSchema, newId, type AudioClip, type CharacterObject } from "@toonstudio/scene-schema";
import { Tip } from "@/components/tip";
import { Button } from "@/components/ui/button";
import { playOnce } from "@/lib/audio/audio-engine";
import { startRecording, type Recording } from "@/lib/audio/recorder";
import { cn } from "@/lib/utils";
import { backendAvailable } from "@/services/api";
import { lipSync, listVoices, textToSpeech, uploadAudio, type LipSyncResult, type UploadedAudio } from "@/services/audio-service";
import { projectAssets } from "@/stores/assets";
import { activeSceneTime, useActiveScene, useEditor, useSelectedObject } from "@/stores/editor-store";
import { formatTime } from "@/stores/playback";

const field = "h-7 w-full min-w-0 rounded-md border border-input bg-background/60 px-2 text-xs outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40";
const message = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong");

function reportLipSync(result: LipSyncResult | undefined, who: string) {
  if (!result) return;
  if (result.provider === "rhubarb") toast.success(`Lip-sync ready for ${who} (${result.cues.length} mouth cues from Rhubarb).`);
  else toast.warning(result.warning ?? `Lip-sync for ${who} follows the volume (Rhubarb unavailable).`);
}

/** Start time for a new clip: the playhead, unless it sits at the very end of the scene. */
function insertTime(sceneDuration: number): number {
  const t = Math.round(activeSceneTime() * 100) / 100;
  return t >= sceneDuration - 0.05 ? 0 : t;
}

export function AudioPanel() {
  const online = useQuery({ queryKey: ["backend"], queryFn: () => backendAvailable(true), staleTime: 10_000 });
  if (online.isLoading) return <p className="text-muted-foreground">Checking the local server…</p>;
  if (!online.data)
    return (
      <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed p-4 text-center">
        <ServerOff className="size-6 text-muted-foreground" />
        <p className="font-medium">The local server is not running</p>
        <p className="text-muted-foreground">Recording, uploads, text-to-speech and lip-sync need it. Start ToonStudio with scripts/start, then try again.</p>
        <Button variant="outline" size="sm" onClick={() => online.refetch()}>
          Check again
        </Button>
      </div>
    );
  return <AudioTools />;
}

function AudioTools() {
  const scene = useActiveScene();
  const projectId = useEditor((s) => s.project?.id ?? "");
  const music = useEditor((s) => s.project?.audio ?? []);
  const selected = useSelectedObject();
  const characters = (scene?.objects.filter((o) => o.type === "character") ?? []) as CharacterObject[];
  const [speakerId, setSpeakerId] = useState<string>("");
  const [text, setText] = useState("");
  const [voiceId, setVoiceId] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const voices = useQuery({ queryKey: ["voices"], queryFn: listVoices, staleTime: 60_000 });

  // Follow the stage selection; fall back to the only character in the scene.
  const selectedCharacterId = selected?.type === "character" ? selected.id : null;
  const speaker = characters.find((c) => c.id === (selectedCharacterId ?? speakerId)) ?? (characters.length === 1 ? characters[0] : undefined);
  const e = useEditor.getState;

  if (!scene) return null;

  function register(result: UploadedAudio) {
    projectAssets.set(result.ref, result.url);
  }

  async function speak() {
    const line = text.trim();
    if (!line) return;
    setBusy("Generating speech…");
    try {
      const rig = speaker ? getCharacter(speaker.characterId) : undefined;
      const result = await textToSpeech({ projectId, text: line, voiceId: voiceId || speaker?.voiceId, speed: speaker?.voiceSpeed ?? 1, gender: rig?.voice ?? null });
      register(result);
      e().addAudioClip({
        kind: "voice",
        name: line.slice(0, 60),
        src: result.ref,
        start: insertTime(scene!.duration),
        duration: result.duration,
        characterObjectId: speaker?.id ?? null,
        text: line,
        mouthCues: speaker ? (result.lipSync?.cues ?? null) : null,
      });
      setText("");
      if (speaker) reportLipSync(result.lipSync, speaker.name);
      else toast.success("Narration added. Pick a speaker to lip-sync a character to it.");
    } catch (err) {
      toast.error(message(err));
    } finally {
      setBusy(null);
    }
  }

  async function addFile(file: File, kind: UploadedAudio["kind"], wholeVideo = false) {
    setBusy(kind === "voice" ? "Processing voice…" : "Importing audio…");
    try {
      const up = await uploadAudio(projectId, kind, file);
      register(up);
      const name = file.name.replace(/\.[^.]+$/, "").slice(0, 60) || kind;
      if (wholeVideo) {
        e().mutate((d) => {
          d.audio.push(audioClipSchema.parse({ id: newId("aud"), kind, name, src: up.ref, start: 0, duration: up.duration, sourceDuration: up.duration, volume: 0.35, fadeIn: 0.5, fadeOut: 1.5, track: d.audio.length }));
        });
        toast.success("Background music added for the whole video.");
        return;
      }
      let cues: LipSyncResult | undefined;
      if (kind === "voice" && speaker) {
        setBusy("Generating lip-sync…");
        cues = await lipSync(projectId, up.ref);
      }
      e().addAudioClip({
        kind,
        name,
        src: up.ref,
        start: insertTime(scene!.duration),
        duration: up.duration,
        volume: kind === "music" ? 0.4 : 1,
        characterObjectId: kind === "voice" ? (speaker?.id ?? null) : null,
        mouthCues: cues?.cues ?? null,
      });
      if (cues && speaker) reportLipSync(cues, speaker.name);
      else toast.success(`${kind === "voice" ? "Voice" : kind === "music" ? "Music" : "Sound effect"} added at the playhead.`);
    } catch (err) {
      toast.error(message(err));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <section className="flex flex-col gap-2">
        <label className="flex flex-col gap-1">
          <span className="text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">Speaker</span>
          <select className={field} value={speaker?.id ?? ""} onChange={(ev) => { setSpeakerId(ev.target.value); if (ev.target.value) e().select(ev.target.value); else e().select(null); }} aria-label="Speaker">
            <option value="">Nobody (narration, no lip-sync)</option>
            {characters.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        <p className="text-xs text-muted-foreground">
          {speaker ? `New voice clips are lip-synced to ${speaker.name}.` : characters.length ? "Choose who speaks to get automatic mouth animation." : "Add a character to the scene to lip-sync it."}
        </p>
      </section>

      <section className="flex flex-col gap-2 rounded-lg border bg-card p-2.5">
        <h3 className="flex items-center gap-1.5 font-medium">
          <Speech className="size-4" /> Speak text
        </h3>
        <textarea className={cn(field, "h-20 resize-y py-1.5")} value={text} maxLength={2000} placeholder="Type a line of dialogue or narration" aria-label="Text to speak" onChange={(ev) => setText(ev.target.value)} />
        <select className={field} value={voiceId} onChange={(ev) => setVoiceId(ev.target.value)} aria-label="Voice">
          <option value="">{speaker?.voiceId ? `${speaker.name}'s voice` : "Automatic voice"}</option>
          {(voices.data?.voices ?? []).map((v) => (
            <option key={v.id} value={v.id}>
              {v.name}
            </option>
          ))}
        </select>
        {voices.data && voices.data.voices.length === 0 ? <p className="text-xs text-destructive">No voice is installed. Run scripts/setup to download the Piper voices.</p> : null}
        <Button size="sm" onClick={speak} disabled={!!busy || !text.trim() || voices.data?.voices.length === 0}>
          <AudioLines /> Generate speech
        </Button>
      </section>

      <RecordBox disabled={!!busy} onRecorded={(file) => addFile(file, "voice")} />

      <section className="flex flex-col gap-2 rounded-lg border bg-card p-2.5">
        <h3 className="flex items-center gap-1.5 font-medium">
          <Upload className="size-4" /> Upload audio
        </h3>
        <div className="grid grid-cols-2 gap-1.5">
          <FileButton label="Voice" disabled={!!busy} onFile={(f) => addFile(f, "voice")} />
          <FileButton label="Sound effect" disabled={!!busy} onFile={(f) => addFile(f, "sfx")} />
          <FileButton label="Scene music" disabled={!!busy} onFile={(f) => addFile(f, "music")} />
          <FileButton label="Video music" disabled={!!busy} onFile={(f) => addFile(f, "music", true)} />
        </div>
        <p className="text-xs text-muted-foreground">WAV, MP3, OGG, M4A, FLAC or WebM. Clips are placed at the playhead; video music plays under every scene.</p>
      </section>

      {busy ? (
        <p className="flex items-center gap-2 text-muted-foreground" role="status">
          <Loader2 className="size-4 animate-spin" /> {busy}
        </p>
      ) : null}

      <section className="flex flex-col gap-2">
        <h3 className="text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">Clips in this scene</h3>
        {scene.audio.length === 0 ? <p className="text-xs text-muted-foreground">No audio in this scene yet.</p> : null}
        {[...scene.audio]
          .sort((a, b) => a.start - b.start)
          .map((clip) => (
            <ClipCard
              key={clip.id}
              clip={clip}
              projectId={projectId}
              characters={characters}
              edit={(recipe, history) => e().mutateScene((s) => { const c = s.audio.find((a) => a.id === clip.id); if (c) recipe(c); }, { history })}
              remove={() => e().mutateScene((s) => void (s.audio = s.audio.filter((a) => a.id !== clip.id)))}
            />
          ))}
      </section>

      {music.length ? (
        <section className="flex flex-col gap-2">
          <h3 className="flex items-center gap-1.5 text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
            <Music className="size-3.5" /> Music for the whole video
          </h3>
          {music.map((clip) => (
            <ClipCard
              key={clip.id}
              clip={clip}
              projectId={projectId}
              characters={[]}
              edit={(recipe, history) => e().mutate((d) => { const c = d.audio.find((a) => a.id === clip.id); if (c) recipe(c); }, { history })}
              remove={() => e().mutate((d) => void (d.audio = d.audio.filter((a) => a.id !== clip.id)))}
            />
          ))}
        </section>
      ) : null}
    </div>
  );
}

function FileButton({ label, onFile, disabled }: { label: string; onFile(file: File): void; disabled?: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <Button variant="outline" size="sm" disabled={disabled} onClick={() => input.current?.click()}>
        {label}
      </Button>
      <input
        ref={input}
        type="file"
        className="hidden"
        aria-label={`Upload ${label.toLowerCase()}`}
        accept=".wav,.mp3,.ogg,.oga,.webm,.m4a,.aac,.flac,audio/*"
        onChange={(ev) => {
          const f = ev.target.files?.[0];
          ev.target.value = "";
          if (f) onFile(f);
        }}
      />
    </>
  );
}

function RecordBox({ onRecorded, disabled }: { onRecorded(file: File): void; disabled?: boolean }) {
  const [recording, setRecording] = useState<Recording | null>(null);
  const [seconds, setSeconds] = useState(0);
  const meter = useRef<HTMLDivElement>(null);
  const live = useRef<Recording | null>(null);

  useEffect(() => {
    if (!recording) return;
    const started = performance.now();
    let raf = 0;
    const tick = () => {
      if (meter.current) meter.current.style.width = `${Math.min(100, recording.level() * 140)}%`;
      raf = requestAnimationFrame(tick);
    };
    tick();
    const timer = setInterval(() => setSeconds((performance.now() - started) / 1000), 200);
    return () => {
      cancelAnimationFrame(raf);
      clearInterval(timer);
    };
  }, [recording]);

  // Release the microphone if the panel is closed mid-recording.
  useEffect(() => () => live.current?.cancel(), []);

  async function toggle() {
    if (recording) {
      setRecording(null);
      live.current = null;
      try {
        onRecorded(await recording.stop());
      } catch (err) {
        toast.error(message(err));
      }
      return;
    }
    try {
      const r = await startRecording();
      live.current = r;
      setSeconds(0);
      setRecording(r);
    } catch (err) {
      toast.error(message(err));
    }
  }

  return (
    <section className="flex flex-col gap-2 rounded-lg border bg-card p-2.5">
      <h3 className="flex items-center gap-1.5 font-medium">
        <Mic className="size-4" /> Record your voice
      </h3>
      {recording ? (
        <div className="flex items-center gap-2" role="status">
          <span className="size-2 animate-pulse rounded-full bg-red-500" />
          <span className="font-mono text-xs tabular-nums">{formatTime(seconds)}</span>
          <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
            <span ref={meter} className="block h-full w-0 rounded-full bg-emerald-500" />
          </span>
        </div>
      ) : null}
      <Button size="sm" variant={recording ? "destructive" : "outline"} onClick={toggle} disabled={disabled && !recording}>
        {recording ? (
          <>
            <Square /> Stop and add to scene
          </>
        ) : (
          <>
            <Mic /> Start recording
          </>
        )}
      </Button>
    </section>
  );
}

function ClipCard({ clip, projectId, characters, edit, remove }: { clip: AudioClip; projectId: string; characters: CharacterObject[]; edit(recipe: (c: AudioClip) => void, history?: boolean): void; remove(): void }) {
  const [stopFn, setStopFn] = useState<(() => void) | null>(null);
  const [syncing, setSyncing] = useState(false);
  const checkpoint = useEditor((s) => s.checkpoint);
  useEffect(() => () => stopFn?.(), [stopFn]);

  async function preview() {
    if (stopFn) {
      stopFn();
      setStopFn(null);
      return;
    }
    const url = projectAssets.resolve(clip.src);
    if (!url) return toast.error("This audio file is missing from the project.");
    try {
      const stop = await playOnce(url, clip.offset, clip.duration, () => setStopFn(null));
      setStopFn(() => stop);
    } catch (err) {
      toast.error(message(err));
    }
  }

  async function sync(characterId: string | null) {
    if (!characterId) return edit((c) => { c.characterObjectId = null; c.mouthCues = null; });
    setSyncing(true);
    try {
      const result = await lipSync(projectId, clip.src, clip.text);
      edit((c) => { c.characterObjectId = characterId; c.mouthCues = result.cues; });
      reportLipSync(result, characters.find((c) => c.id === characterId)?.name ?? "the character");
    } catch (err) {
      toast.error(message(err));
    } finally {
      setSyncing(false);
    }
  }

  const live = (recipe: (c: AudioClip) => void) => edit(recipe, false);
  return (
    <div className="flex flex-col gap-1.5 rounded-lg border bg-card p-2" onPointerDownCapture={checkpoint} onFocusCapture={checkpoint}>
      <div className="flex items-center gap-1">
        <Tip label={stopFn ? "Stop" : "Play this clip"} side="top">
          <Button variant="ghost" size="icon-xs" onClick={preview} aria-label={stopFn ? "Stop preview" : "Play clip"}>
            {stopFn ? <Square /> : <Play />}
          </Button>
        </Tip>
        <span className="min-w-0 flex-1 truncate text-xs" title={clip.text ?? clip.name}>
          {clip.name}
        </span>
        <span className="rounded border px-1 text-[10px] text-muted-foreground uppercase">{clip.kind}</span>
        <Tip label={clip.muted ? "Unmute" : "Mute"} side="top">
          <Button variant="ghost" size="icon-xs" aria-pressed={clip.muted} onClick={() => edit((c) => void (c.muted = !c.muted))} aria-label={clip.muted ? "Unmute" : "Mute"}>
            {clip.muted ? <VolumeX className="text-destructive" /> : <Volume2 />}
          </Button>
        </Tip>
        <Tip label="Delete clip" side="top">
          <Button variant="ghost" size="icon-xs" onClick={remove} aria-label="Delete clip">
            <Trash2 />
          </Button>
        </Tip>
      </div>
      <div className="text-[11px] text-muted-foreground">
        {formatTime(clip.start)} – {formatTime(clip.start + clip.duration)}
        {clip.mouthCues ? ` · ${clip.mouthCues.length} mouth cues` : ""}
      </div>
      <label className="flex items-center gap-2 text-[11px] text-muted-foreground">
        <span className="w-12">Volume</span>
        <input type="range" className="min-w-0 flex-1 accent-[var(--primary)]" min={0} max={1.5} step={0.01} value={clip.volume} onChange={(ev) => live((c) => void (c.volume = Number(ev.target.value)))} />
        <span className="w-8 text-right tabular-nums">{Math.round(clip.volume * 100)}%</span>
      </label>
      <div className="grid grid-cols-2 gap-2 text-[11px] text-muted-foreground">
        <label className="flex items-center gap-1.5">
          Fade in
          <input type="number" className={cn(field, "h-6")} min={0} max={10} step={0.1} value={clip.fadeIn} onChange={(ev) => live((c) => void (c.fadeIn = Math.min(10, Math.max(0, Number(ev.target.value) || 0))))} />
        </label>
        <label className="flex items-center gap-1.5">
          Fade out
          <input type="number" className={cn(field, "h-6")} min={0} max={10} step={0.1} value={clip.fadeOut} onChange={(ev) => live((c) => void (c.fadeOut = Math.min(10, Math.max(0, Number(ev.target.value) || 0))))} />
        </label>
      </div>
      {clip.kind === "voice" && characters.length ? (
        <label className="flex items-center gap-2 text-[11px] text-muted-foreground">
          <span className="w-12">Lip-sync</span>
          <select className={cn(field, "h-6")} value={clip.characterObjectId ?? ""} disabled={syncing} onChange={(ev) => void sync(ev.target.value || null)} aria-label="Lip-sync character">
            <option value="">Nobody</option>
            {characters.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          {syncing ? <Loader2 className="size-3.5 shrink-0 animate-spin" /> : null}
        </label>
      ) : null}
    </div>
  );
}
