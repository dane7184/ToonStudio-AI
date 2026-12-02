"use client";

/** Small form controls and helpers shared by the sections of the properties panel. */
import { useState, useSyncExternalStore } from "react";
import { cn } from "@/lib/utils";
import { activeSceneTime } from "@/stores/editor-store";
import { playback } from "@/stores/playback";

export const inputClass =
  "h-7 w-full min-w-0 rounded-md border border-input bg-background/60 px-2 text-xs outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40 disabled:opacity-50";

/** Playhead time inside the active scene, updated at most ~8x per second while playing. */
export function useSceneTime(): number {
  return useSyncExternalStore(
    (cb) => {
      let last = 0;
      const off = playback.onFrame(() => {
        const now = performance.now();
        if (!playback.isPlaying() || now - last > 120) {
          last = now;
          cb();
        }
      });
      const offState = playback.onState(cb);
      return () => {
        off();
        offState();
      };
    },
    () => Math.round(activeSceneTime() * 100) / 100,
    () => 0,
  );
}

export function Section({ title, children, action }: { title: string; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <section className="border-b px-3 py-3">
      <div className="mb-2 flex h-5 items-center justify-between">
        <h3 className="text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">{title}</h3>
        {action}
      </div>
      <div className="flex flex-col gap-2">{children}</div>
    </section>
  );
}

export function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="grid grid-cols-[76px_1fr] items-center gap-2">
      <span className="truncate text-xs text-muted-foreground">{label}</span>
      <span className="flex min-w-0 items-center gap-1.5">{children}</span>
    </label>
  );
}

/** Number input that keeps the user's text while typing and commits valid values live. */
export function Num({ value, onChange, min, max, step = 1, suffix, disabled }: { value: number; onChange(v: number): void; min?: number; max?: number; step?: number; suffix?: string; disabled?: boolean }) {
  const shown = Number.isInteger(step) ? Math.round(value).toString() : (Math.round(value * 100) / 100).toString();
  const [text, setText] = useState(shown);
  const [focused, setFocused] = useState(false);
  return (
    <span className="relative flex min-w-0 flex-1 items-center">
      <input
        type="number"
        className={cn(inputClass, suffix && "pr-6")}
        value={focused ? text : shown}
        min={min}
        max={max}
        step={step}
        disabled={disabled}
        onFocus={() => {
          setText(shown);
          setFocused(true);
        }}
        onBlur={() => setFocused(false)}
        onChange={(e) => {
          setText(e.target.value);
          const v = Number(e.target.value);
          if (e.target.value !== "" && Number.isFinite(v)) onChange(Math.min(max ?? Infinity, Math.max(min ?? -Infinity, v)));
        }}
      />
      {suffix ? <span className="pointer-events-none absolute right-2 text-[10px] text-muted-foreground">{suffix}</span> : null}
    </span>
  );
}

export function Range({ value, onChange, min, max, step }: { value: number; onChange(v: number): void; min: number; max: number; step: number }) {
  return <input type="range" className="h-1.5 min-w-0 flex-1 accent-[var(--primary)]" value={value} min={min} max={max} step={step} onChange={(e) => onChange(Number(e.target.value))} />;
}

export function Select<T extends string>({ value, onChange, options, disabled }: { value: T; onChange(v: T): void; options: readonly (T | { value: T; label: string })[]; disabled?: boolean }) {
  return (
    <select className={inputClass} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value as T)}>
      {options.map((o) => {
        const opt = typeof o === "string" ? { value: o, label: o.charAt(0).toUpperCase() + o.slice(1).replace(/-/g, " ") } : o;
        return (
          <option key={opt.value} value={opt.value}>
            {opt.label}
          </option>
        );
      })}
    </select>
  );
}

export function Swatches({ colors, value, onChange, label }: { colors: string[]; value: string; onChange(c: string): void; label: string }) {
  return (
    <div className="flex flex-wrap items-center gap-1">
      {colors.map((c) => (
        <button
          key={c}
          type="button"
          aria-label={`${label} ${c}`}
          aria-pressed={value.toLowerCase() === c}
          onClick={() => onChange(c)}
          className={cn("size-5 rounded-full border border-black/25", value.toLowerCase() === c && "ring-2 ring-primary ring-offset-1 ring-offset-background")}
          style={{ background: c }}
        />
      ))}
      <input type="color" aria-label={`${label} custom colour`} value={value} onChange={(e) => onChange(e.target.value)} className="size-5 cursor-pointer rounded border-0 bg-transparent p-0" />
    </div>
  );
}

/** Edits made while a control is held: the panel takes one undo snapshot when the control is grabbed. */
export const live = { history: false } as const;

/** memo comparator: re-render only when one of these fields of `obj` changed (a drag changes none of them). */
export function sameFields<T extends object>(fields: readonly (keyof T)[]) {
  return (a: { obj: T }, b: { obj: T }) => fields.every((f) => a.obj[f] === b.obj[f]);
}

/** A select that performs an action and returns to its placeholder. */
export function PresetSelect({ placeholder, options, onPick, testId }: { placeholder: string; options: { id: string; name: string }[]; onPick(id: string): void; testId?: string }) {
  return (
    <select
      className={inputClass}
      value=""
      data-testid={testId}
      aria-label={placeholder}
      onChange={(ev) => {
        if (ev.target.value) onPick(ev.target.value);
      }}
    >
      <option value="">{placeholder}</option>
      {options.map((o) => (
        <option key={o.id} value={o.id}>
          {o.name}
        </option>
      ))}
    </select>
  );
}
