"use client";

import { memo, useEffect, useRef, useState } from "react";
import { getPeaks, loadBuffer, onBufferLoaded } from "@/lib/audio/audio-engine";

/** Waveform of the part of an audio file that a clip plays (offset .. offset + duration). */
export const Waveform = memo(function Waveform({ url, offset, duration, width, height = 20 }: { url: string | null; offset: number; duration: number; width: number; height?: number }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (!url) return;
    void loadBuffer(url);
    return onBufferLoaded(() => setVersion((v) => v + 1));
  }, [url]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !url) return;
    const w = Math.max(1, Math.min(4000, Math.round(width)));
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = w * dpr;
    canvas.height = height * dpr;
    const g = canvas.getContext("2d");
    if (!g) return;
    g.clearRect(0, 0, canvas.width, canvas.height);
    const peaks = getPeaks(url, 100);
    if (!peaks) return;
    g.fillStyle = "rgba(255,255,255,0.75)";
    const mid = canvas.height / 2;
    for (let x = 0; x < w; x++) {
      const from = Math.floor((offset + (x / w) * duration) * 100);
      const to = Math.max(from + 1, Math.floor((offset + ((x + 1) / w) * duration) * 100));
      let peak = 0;
      for (let i = from; i < to && i < peaks.length; i++) if (peaks[i] > peak) peak = peaks[i];
      const h = Math.max(1, peak * (canvas.height - 2));
      g.fillRect(x * dpr, mid - h / 2, dpr, h);
    }
  }, [url, offset, duration, width, height, version]);

  return <canvas ref={canvasRef} className="pointer-events-none absolute inset-x-0 top-1/2 -translate-y-1/2 opacity-45" style={{ width: Math.max(1, Math.min(4000, Math.round(width))), height }} aria-hidden />;
});
