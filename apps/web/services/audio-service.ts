/** Audio features of the local backend: uploads, text-to-speech, lip-sync. */
import type { MouthCue } from "@toonstudio/shared-types";
import { api, apiUrl } from "./api";

export interface UploadedAudio {
  ref: string;
  url: string;
  kind: "voice" | "music" | "sfx";
  name: string;
  duration: number;
}

export interface LipSyncResult {
  cues: MouthCue[];
  provider: "rhubarb" | "amplitude";
  duration: number;
  warning: string | null;
  cached: boolean;
}

export interface SpeechResult extends UploadedAudio {
  voiceId: string;
  text: string;
  cached: boolean;
  provider: string;
  lipSync?: LipSyncResult;
}

export interface Voice {
  id: string;
  name: string;
  language: string;
  gender: "male" | "female" | "unknown";
  quality: string;
  provider: string;
}

const absolute = <T extends { url: string }>(r: T): T => ({ ...r, url: apiUrl(r.url) });

export async function uploadAudio(projectId: string, kind: UploadedAudio["kind"], file: File): Promise<UploadedAudio> {
  const form = new FormData();
  form.append("projectId", projectId);
  form.append("kind", kind);
  form.append("file", file);
  return absolute(await api<UploadedAudio>("/media/upload", { method: "POST", body: form }));
}

export async function textToSpeech(input: { projectId: string; text: string; voiceId?: string | null; speed?: number; gender?: "male" | "female" | "child" | null }): Promise<SpeechResult> {
  return absolute(
    await api<SpeechResult>("/audio/text-to-speech", {
      method: "POST",
      json: { projectId: input.projectId, text: input.text, voiceId: input.voiceId || undefined, speed: input.speed ?? 1, gender: input.gender ?? undefined, lipSync: true },
    }),
  );
}

export function lipSync(projectId: string, ref: string, text?: string | null): Promise<LipSyncResult> {
  return api<LipSyncResult>("/audio/lip-sync", { method: "POST", json: { projectId, ref, text: text || undefined } });
}

export function listVoices(): Promise<{ voices: Voice[]; default: string | null; provider: string }> {
  return api("/audio/voices");
}
