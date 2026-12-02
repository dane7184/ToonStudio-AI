/** Microphone capture with MediaRecorder. The recording is converted to WAV by the backend. */

const TYPES = ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus", "audio/mp4"];

export interface Recording {
  /** Finish and return the recorded file. */
  stop(): Promise<File>;
  /** Abandon the recording and release the microphone. */
  cancel(): void;
  /** Current input level 0..1, for a meter. */
  level(): number;
}

export async function startRecording(): Promise<Recording> {
  if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") throw new Error("This browser cannot record audio.");
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 } });
  } catch (err) {
    const name = (err as DOMException)?.name;
    if (name === "NotAllowedError") throw new Error("Microphone access was blocked. Allow it for this page in the browser's site settings.");
    if (name === "NotFoundError") throw new Error("No microphone was found.");
    throw new Error("The microphone could not be opened.");
  }
  const mimeType = TYPES.find((t) => MediaRecorder.isTypeSupported(t));
  const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
  const chunks: Blob[] = [];
  recorder.ondataavailable = (e) => {
    if (e.data.size) chunks.push(e.data);
  };

  // Level meter.
  const ctx = new AudioContext();
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 512;
  ctx.createMediaStreamSource(stream).connect(analyser);
  const samples = new Uint8Array(analyser.fftSize);

  const release = () => {
    stream.getTracks().forEach((t) => t.stop());
    void ctx.close();
  };
  recorder.start(250);

  return {
    level() {
      analyser.getByteTimeDomainData(samples);
      let peak = 0;
      for (const s of samples) peak = Math.max(peak, Math.abs(s - 128) / 128);
      return peak;
    },
    cancel() {
      recorder.onstop = null;
      if (recorder.state !== "inactive") recorder.stop();
      release();
    },
    stop() {
      return new Promise<File>((resolve, reject) => {
        recorder.onstop = () => {
          release();
          const type = recorder.mimeType || mimeType || "audio/webm";
          const blob = new Blob(chunks, { type });
          if (blob.size === 0) reject(new Error("Nothing was recorded."));
          else resolve(new File([blob], `recording.${type.includes("ogg") ? "ogg" : type.includes("mp4") ? "m4a" : "webm"}`, { type }));
        };
        recorder.onerror = () => {
          release();
          reject(new Error("Recording failed."));
        };
        if (recorder.state !== "inactive") recorder.stop();
        else recorder.onstop?.(new Event("stop"));
      });
    },
  };
}
