import { useEffect } from "react";
import { toast } from "sonner";
import { objectTransformAt } from "@toonstudio/animation-engine";
import { deleteSelectedSegment, splitAtPlayhead, toggleKeyframeAtPlayhead } from "@/features/timeline/actions";
import { setAnimatable } from "@/lib/keyframes";
import { copySelection, pasteClipboard } from "@/lib/timeline-edit";
import { activeSceneTime, useEditor } from "@/stores/editor-store";
import { playback } from "@/stores/playback";

/** The studio's keyboard shortcuts. `saveNow(false)` saves and says so (Ctrl+S). */
export function useStudioShortcuts(saveNow: (quiet?: boolean) => Promise<void>): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      // Sliders, checkboxes and colour pickers keep the focus after use but take no text:
      // shortcuts still work there, except the keys those controls use themselves.
      const control = !!el && el.tagName === "INPUT" && ["range", "checkbox", "radio", "color", "file", "button"].includes((el as HTMLInputElement).type);
      const typing = !!el && !control && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable);
      const s = useEditor.getState();
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      if (mod && key === "s") {
        e.preventDefault();
        void saveNow(false);
        return;
      }
      if (typing || document.querySelector('[role="dialog"]')) return;
      if (control && (e.key === " " || e.key.startsWith("Arrow") || e.key === "Home" || e.key === "End")) return;
      if (mod && key === "z") {
        e.preventDefault();
        if (e.shiftKey) s.redo();
        else s.undo();
      } else if (mod && key === "y") {
        e.preventDefault();
        s.redo();
      } else if (mod && (key === "c" || key === "x")) {
        // Leave the browser's own copy alone when text on the page is selected.
        if (window.getSelection()?.toString()) return;
        const what = copySelection();
        if (!what) return;
        e.preventDefault();
        if (key === "x" && !deleteSelectedSegment() && s.selectedId) s.removeObject(s.selectedId);
        toast.success(`${key === "x" ? "Cut" : "Copied"} ${what}. Paste with Ctrl+V, in this or another scene.`);
      } else if (mod && key === "v") {
        e.preventDefault();
        const result = pasteClipboard();
        if (result.ok) toast.success(result.message);
        else toast.info(result.message);
      } else if (mod && key === "d") {
        e.preventDefault();
        if (s.selectedId) s.duplicateObject(s.selectedId);
      } else if (e.key === " ") {
        e.preventDefault();
        playback.toggle();
      } else if (e.key === "Delete" || e.key === "Backspace") {
        e.preventDefault();
        if (!deleteSelectedSegment() && s.selectedId) s.removeObject(s.selectedId);
      } else if (key === "s" && !mod) {
        if (!splitAtPlayhead()) toast.info("Select a clip or object and put the playhead inside it to split.");
      } else if (key === "k" && !mod) {
        toggleKeyframeAtPlayhead();
      } else if (e.key === "]" && s.selectedId) s.reorderObject(s.selectedId, "forward");
      else if (e.key === "[" && s.selectedId) s.reorderObject(s.selectedId, "backward");
      else if (e.key === "Escape") s.select(null);
      else if (e.key.startsWith("Arrow") && s.selectedId) {
        e.preventDefault();
        const step = e.shiftKey ? 0.02 : 0.004;
        const dx = e.key === "ArrowLeft" ? -step : e.key === "ArrowRight" ? step : 0;
        const dy = e.key === "ArrowUp" ? -step : e.key === "ArrowDown" ? step : 0;
        const t = activeSceneTime();
        s.mutateObject(s.selectedId, (o) => {
          const now = objectTransformAt(o, t);
          if (dx) setAnimatable(o, "x", Math.round((now.x + dx) * 10000) / 10000, t);
          if (dy) setAnimatable(o, "y", Math.round((now.y + dy) * 10000) / 10000, t);
        });
      } else if (e.key === "Home") playback.seek(0);
      else if (e.key === "End") playback.seek(playback.getDuration());
      else if (e.key === "," || e.key === ".") {
        // One frame back / forward.
        playback.pause();
        const fps = s.project?.fps ?? 30;
        playback.seek(Math.max(0, Math.round(playback.getTime() * fps + (e.key === "," ? -1 : 1)) / fps));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [saveNow]);
}
