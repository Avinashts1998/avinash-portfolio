import { useCallback, useEffect, useRef, useState } from "react";
import type { MotionValue } from "motion/react";

/**
 * Voice input for Nora, using the browser's built-in speech recognition (Chrome, Edge, Safari).
 * Shows what is heard as it is heard (interim), and hands the final text to onFinal when the
 * visitor stops talking. While listening it also measures the microphone level (0..1) into
 * `level`, so the orb can react to the voice. Firefox has no speech recognition: supported = false.
 *
 * Note: in Chrome the recognition itself runs on Google's servers (the browser sends the audio).
 */

function getRecognitionClass(): any {
  if (typeof window === "undefined") return null;
  const w = window as any;
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

const ERROR_TEXT: Record<string, string> = {
  "not-allowed": "Microphone access is blocked. Allow it for this site, or type your question below.",
  "service-not-allowed": "Voice isn't available in this browser. You can type your question below.",
  "audio-capture": "No microphone was found. You can type your question below.",
  network: "Voice needs an internet connection. You can type your question below.",
  "no-speech": "I didn't catch that. Tap the orb and try again.",
  "language-not-supported": "Voice isn't available for your language here. You can type your question below.",
};

// The level meter opens the microphone a second time; on touch devices (iPhone in particular)
// that can stop recognition, so there the orb uses its built-in listening animation instead.
const canMeter = () =>
  typeof window !== "undefined" &&
  !!navigator.mediaDevices?.getUserMedia &&
  !window.matchMedia("(pointer: coarse)").matches;

export function useVoiceInput({ onFinal, level }: { onFinal: (text: string) => void; level: MotionValue<number> }) {
  const [supported] = useState(() => !!getRecognitionClass());
  const [listening, setListening] = useState(false);
  const [interim, setInterim] = useState("");
  const [error, setError] = useState<string | null>(null);
  const recRef = useRef<any>(null);
  const cancelledRef = useRef(false);
  const onFinalRef = useRef(onFinal);
  onFinalRef.current = onFinal;
  const meterRef = useRef<{ stream: MediaStream; ctx: AudioContext; raf: number } | null>(null);

  const stopMeter = useCallback(() => {
    const m = meterRef.current;
    meterRef.current = null;
    if (m) {
      cancelAnimationFrame(m.raf);
      m.stream.getTracks().forEach((t) => t.stop());
      void m.ctx.close().catch(() => {});
    }
    level.set(0);
  }, [level]);

  const startMeter = useCallback(async () => {
    if (!canMeter()) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      if (!recRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      const ctx = new AudioContext();
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      ctx.createMediaStreamSource(stream).connect(analyser);
      const data = new Uint8Array(analyser.fftSize);
      const tick = () => {
        analyser.getByteTimeDomainData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i++) {
          const v = (data[i] - 128) / 128;
          sum += v * v;
        }
        const rms = Math.sqrt(sum / data.length);
        level.set(Math.min(1, rms * 5));
        if (meterRef.current) meterRef.current.raf = requestAnimationFrame(tick);
      };
      meterRef.current = { stream, ctx, raf: requestAnimationFrame(tick) };
    } catch {
      // No meter (permission or device issue): the orb still animates, recognition reports its own errors.
    }
  }, [level]);

  const start = useCallback(() => {
    const Recognition = getRecognitionClass();
    if (!Recognition) return;
    recRef.current?.abort?.();
    const rec = new Recognition();
    recRef.current = rec;
    cancelledRef.current = false;
    rec.lang = navigator.language?.toLowerCase().startsWith("en") ? navigator.language : "en-US";
    rec.interimResults = true;
    rec.continuous = false;
    rec.maxAlternatives = 1;

    let finalText = "";
    let latest = "";
    rec.onresult = (e: any) => {
      let pending = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) finalText += r[0].transcript;
        else pending += r[0].transcript;
      }
      latest = `${finalText} ${pending}`.replace(/\s+/g, " ").trim();
      setInterim(latest);
    };
    rec.onerror = (e: any) => {
      if (e.error === "aborted") return;
      setError(ERROR_TEXT[e.error] || "Voice stopped working. Tap the orb to try again, or type below.");
    };
    rec.onend = () => {
      if (recRef.current === rec) recRef.current = null;
      stopMeter();
      setListening(false);
      setInterim("");
      const text = (finalText.trim() || latest).trim();
      if (!cancelledRef.current && text) onFinalRef.current(text);
    };

    setError(null);
    setInterim("");
    try {
      rec.start();
      setListening(true);
      void startMeter();
    } catch {
      recRef.current = null;
      setError("Voice couldn't start. Tap the orb to try again, or type below.");
    }
  }, [startMeter, stopMeter]);

  /** Stop listening and send what was heard. */
  const stop = useCallback(() => {
    recRef.current?.stop?.();
  }, []);

  /** Stop listening and throw away what was heard. */
  const cancel = useCallback(() => {
    cancelledRef.current = true;
    recRef.current?.abort?.();
    recRef.current = null;
    stopMeter();
    setListening(false);
    setInterim("");
  }, [stopMeter]);

  useEffect(() => () => cancel(), [cancel]);

  return { supported, listening, interim, error, clearError: () => setError(null), start, stop, cancel };
}
