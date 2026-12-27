"use client";
import { useEffect, useRef, useState } from "react";

/** Speech in and out with the browser's own engine. en-IN also copes well with Hinglish. */
export function useVoice(onHeard: (text: string) => void) {
  const [supported, setSupported] = useState(false);
  const [listening, setListening] = useState(false);
  const [aloud, setAloud] = useState(false);
  const recognition = useRef<any>(null);
  const heard = useRef(onHeard);
  useEffect(() => { heard.current = onHeard; });

  useEffect(() => {
    const Engine = (window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition;
    if (!Engine) return;
    const r = new Engine();
    r.lang = "en-IN";
    r.onresult = (e: any) => { setAloud(true); heard.current(e.results[0][0].transcript); }; // spoken to, so speak back
    r.onend = r.onerror = () => setListening(false);
    recognition.current = r;
    setSupported(true);
    return () => r.abort();
  }, []);

  const stop = () => window.speechSynthesis?.cancel();
  return {
    supported, listening, aloud, stop,
    toggle() {
      stop();
      if (listening) return recognition.current.stop();
      recognition.current.start();
      setListening(true);
    },
    toggleAloud() { stop(); setAloud(!aloud); },
    speak(text: string) {
      if (!aloud || !text) return;
      const u = new SpeechSynthesisUtterance(text.replaceAll("₹", "rupees "));
      u.lang = /[\u0900-\u097F]/.test(text) ? "hi-IN" : "en-IN";
      window.speechSynthesis.speak(u);
    },
  };
}
