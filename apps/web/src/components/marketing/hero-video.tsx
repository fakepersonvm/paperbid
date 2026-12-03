"use client";
// Ad No. 1's picture: a real session in the simulator (recorded by tests/e2e/browser/site-video.spec.ts,
// encoded by scripts/hero-video.mjs). Plays muted on a loop, with a pause control; under reduced motion
// it waits on its poster until the visitor presses play.
import { useEffect, useRef, useState } from "react";
import { Pause, Play } from "lucide-react";

export function HeroVideo() {
  const ref = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    const v = ref.current;
    if (!v) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    v.play().catch(() => setPlaying(false));
  }, []);

  const toggle = () => {
    const v = ref.current;
    if (!v) return;
    if (v.paused) void v.play();
    else v.pause();
  };

  return (
    <div className="relative border border-[var(--ad-ink)] bg-[var(--ad-ink)]">
      <video
        ref={ref}
        className="block aspect-[1280/800] w-full"
        poster="/site/hero-poster.jpg"
        muted
        loop
        playsInline
        preload="metadata"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        aria-label="A real Paperbid session: a Meta sales campaign is created, published, and run for a simulated week on paper money, ending in Ads Manager with the campaign active."
      >
        <source src="/site/hero.mp4" type="video/mp4" />
      </video>
      <button
        type="button"
        onClick={toggle}
        className="ad-caps ad-focus absolute bottom-3 right-3 inline-flex items-center gap-1.5 bg-[var(--ad-paper)] px-3 py-2 text-[0.58rem] text-[var(--ad-ink)] shadow-[0_6px_14px_-8px_rgb(0_0_0/0.7)] hover:bg-[var(--ad-paper-2)]"
        aria-label={playing ? "Pause the video" : "Play the video"}
      >
        {playing ? <Pause aria-hidden="true" size={12} strokeWidth={2} /> : <Play aria-hidden="true" size={12} strokeWidth={2} />}
        {playing ? "Pause" : "Play"}
      </button>
    </div>
  );
}
