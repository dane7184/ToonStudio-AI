"use client";

import { useState } from "react";
import { CLIPS, EXPRESSIONS } from "@toonstudio/animation-engine";
import { BACKGROUNDS, CHARACTERS, PROPS } from "@toonstudio/character-assets";
import { AppHeader } from "@/components/app-header";
import { CharacterThumb, svgDataUrl } from "@/features/characters/CharacterThumb";
import { cn } from "@/lib/utils";

const TABS = ["Characters", "Backgrounds", "Props", "Animation presets", "Audio"] as const;
type Tab = (typeof TABS)[number];

export default function AssetLibraryPage() {
  const [tab, setTab] = useState<Tab>("Characters");
  const [characterId, setCharacterId] = useState(CHARACTERS[0]?.id ?? "");
  const rig = CHARACTERS.find((c) => c.id === characterId) ?? CHARACTERS[0];
  return (
    <div className="flex h-full flex-col">
      <AppHeader />
      <main className="flex-1 overflow-y-auto">
        <div className="mx-auto max-w-6xl px-6 py-6">
          <h1 className="mb-1 text-lg font-semibold">Asset library</h1>
          <p className="mb-4 text-muted-foreground">Built-in assets that ship with ToonStudio. Images you import inside a project are stored with that project.</p>
          <div className="mb-5 flex gap-1 border-b" role="tablist">
            {TABS.map((t) => (
              <button
                key={t}
                role="tab"
                aria-selected={tab === t}
                onClick={() => setTab(t)}
                className={cn("-mb-px border-b-2 border-transparent px-3 py-2 text-muted-foreground hover:text-foreground", tab === t && "border-primary text-foreground")}
              >
                {t}
              </button>
            ))}
          </div>

          {tab === "Characters" && (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(250px,1fr))] gap-4">
              {CHARACTERS.map((c) => (
                <article key={c.id} className="rounded-xl border bg-card p-4">
                  <div className="flex items-end justify-center gap-2">
                    {c.hairStyles.map((h) => (
                      <CharacterThumb key={h.id} rig={c} height={150} input={{ hairStyle: h.id, baseClip: "standing" }} className="-mx-5" />
                    ))}
                  </div>
                  <h2 className="mt-2 font-medium">{c.name}</h2>
                  <p className="text-xs text-muted-foreground">{c.description}</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {c.parts.length} layers · {c.bones.length} bones · {(c.hairLabel ?? "Hairstyles").toLowerCase()}: {c.hairStyles.map((h) => h.name).join(", ")}
                  </p>
                </article>
              ))}
            </div>
          )}

          {tab === "Backgrounds" && (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(250px,1fr))] gap-4">
              {BACKGROUNDS.map((b) => (
                <article key={b.id} className="overflow-hidden rounded-xl border bg-card">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={svgDataUrl(b.svg)} alt="" loading="lazy" className="aspect-video w-full object-cover" />
                  <div className="flex items-center justify-between px-3 py-2">
                    <span className="font-medium">{b.name}</span>
                    <span className="text-xs text-muted-foreground">{b.category}</span>
                  </div>
                </article>
              ))}
            </div>
          )}

          {tab === "Props" && (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-4">
              {PROPS.map((p) => (
                <article key={p.id} className="rounded-xl border bg-card p-3">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={svgDataUrl(p.svg)} alt="" loading="lazy" className="h-28 w-full object-contain" />
                  <div className="mt-2 text-center font-medium">{p.name}</div>
                </article>
              ))}
            </div>
          )}

          {tab === "Animation presets" && rig && (
            <>
              <label className="mb-4 flex items-center gap-2 text-muted-foreground">
                Preview with
                <select className="h-8 rounded-md border border-input bg-background px-2 text-foreground" value={rig.id} onChange={(e) => setCharacterId(e.target.value)}>
                  {CHARACTERS.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
              <h2 className="mb-2 font-medium">Animation clips</h2>
              <div className="mb-6 grid grid-cols-[repeat(auto-fill,minmax(130px,1fr))] gap-3">
                {Object.values(CLIPS).map((c) => (
                  <article key={c.id} className="flex flex-col items-center rounded-xl border bg-card p-2">
                    <CharacterThumb rig={rig} height={130} input={{ baseClip: c.id, time: c.duration * 0.3 }} />
                    <span className="font-medium">{c.name}</span>
                    <span className="text-xs text-muted-foreground">
                      {c.category} · {c.duration}s {c.loop ? "loop" : ""}
                    </span>
                  </article>
                ))}
              </div>
              <h2 className="mb-2 font-medium">Expressions</h2>
              <div className="grid grid-cols-[repeat(auto-fill,minmax(110px,1fr))] gap-3">
                {Object.values(EXPRESSIONS).map((x) => (
                  <article key={x.id} className="flex flex-col items-center rounded-xl border bg-card p-2">
                    <span className="flex h-[76px] items-start justify-center overflow-hidden">
                      <CharacterThumb rig={rig} height={210} input={{ baseExpression: x.id }} className="max-w-none" />
                    </span>
                    <span className="font-medium">{x.name}</span>
                  </article>
                ))}
              </div>
            </>
          )}

          {tab === "Audio" && (
            <div className="rounded-xl border border-dashed p-8 text-center text-muted-foreground">
              Audio files, sound effects and background music are managed by the local backend, which is built in Phase 2. There is no audio library yet.
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
