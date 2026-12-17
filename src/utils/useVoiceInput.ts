import { useCallback, useEffect, useRef, useState } from "react";
import type { MotionValue } from "motion/react";

/**
 * Voice input for Orion, using the browser's built-in speech recognition (Chrome, Edge, Safari).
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
  // Phones have no level meter: speech events pulse the level instead, and it eases back down.
  const pulseRef = useRef<{ raf: number; talking: boolean } | null>(null);

  const stopPulse = useCallback(() => {
    if (pulseRef.current) cancelAnimationFrame(pulseRef.current.raf);
    pulseRef.current = null;
  }, []);

  const startPulse = useCallback(() => {
    if (canMeter() || pulseRef.current) return;
    const p = { raf: 0, talking: false };
    pulseRef.current = p;
    const tick = () => {
      // While speech is heard, keep a lively, uneven level like a voice; otherwise ease down.
      const next = p.talking && Math.random() < 0.18 ? 0.45 + Math.random() * 0.45 : level.get() * 0.93;
      level.set(Math.max(next, level.get() * 0.93));
      p.raf = requestAnimationFrame(tick);
    };
    p.raf = requestAnimationFrame(tick);
  }, [level]);

  const speechHeard = (on: boolean) => {
    if (pulseRef.current) pulseRef.current.talking = on;
  };

  const stopMeter = useCallback(() => {
    stopPulse();
    const m = meterRef.current;
    meterRef.current = null;
    if (m) {
      cancelAnimationFrame(m.raf);
      m.stream.getTracks().forEach((t) => t.stop());
      void m.ctx.close().catch(() => {});
    }
    level.set(0);
  }, [level, stopPulse]);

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
        // Ignore room hiss, then lift quieter speech so normal talking clearly moves the wave
        const gated = Math.max(0, rms - 0.012) * 9;
        level.set(Math.min(1, Math.sqrt(gated)));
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
      // New words: a little bump (phones)
      if (pulseRef.current) {
        level.set(Math.max(level.get(), 0.6 + Math.random() * 0.3));
        pulseRef.current.talking = true;
      }
    };
    rec.onspeechstart = () => speechHeard(true);
    rec.onspeechend = () => speechHeard(false);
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
      startPulse();
    } catch {
      recRef.current = null;
      setError("Voice couldn't start. Tap the orb to try again, or type below.");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startMeter, stopMeter, startPulse]);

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
