"use client";

import { useEffect } from "react";

/**
 * Landing-page motion: scroll reveal ([data-reveal] -> .is-visible), pointer parallax (--mx/--my on .landing-scene)
 * and card tilt (--tx/--ty on [data-tilt]). Everything is skipped when the user prefers reduced motion.
 */
export function LandingMotion() {
  useEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const revealEls = document.querySelectorAll<HTMLElement>("[data-reveal]");
    if (reduce) {
      revealEls.forEach((el) => el.classList.add("is-visible"));
      return;
    }

    const io = new IntersectionObserver(
      (entries) =>
        entries.forEach((e) => {
          if (e.isIntersecting) {
            e.target.classList.add("is-visible");
            io.unobserve(e.target);
          }
        }),
      { threshold: 0.15 },
    );
    revealEls.forEach((el) => io.observe(el));

    const scene = document.querySelector<HTMLElement>(".landing-scene");
    let frame = 0;
    const onMove = (e: PointerEvent) => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        scene?.style.setProperty("--mx", String(e.clientX / window.innerWidth - 0.5));
        scene?.style.setProperty("--my", String(e.clientY / window.innerHeight - 0.5));
      });
    };
    window.addEventListener("pointermove", onMove, { passive: true });

    const tilts = document.querySelectorAll<HTMLElement>("[data-tilt]");
    const tiltMove = (e: PointerEvent) => {
      const el = e.currentTarget as HTMLElement;
      const r = el.getBoundingClientRect();
      el.style.setProperty("--tx", String((e.clientX - r.left) / r.width - 0.5));
      el.style.setProperty("--ty", String((e.clientY - r.top) / r.height - 0.5));
    };
    const tiltLeave = (e: PointerEvent) => {
      const el = e.currentTarget as HTMLElement;
      el.style.setProperty("--tx", "0");
      el.style.setProperty("--ty", "0");
    };
    tilts.forEach((el) => {
      el.addEventListener("pointermove", tiltMove);
      el.addEventListener("pointerleave", tiltLeave);
    });

    return () => {
      io.disconnect();
      cancelAnimationFrame(frame);
      window.removeEventListener("pointermove", onMove);
      tilts.forEach((el) => {
        el.removeEventListener("pointermove", tiltMove);
        el.removeEventListener("pointerleave", tiltLeave);
      });
    };
  }, []);
  return null;
}
