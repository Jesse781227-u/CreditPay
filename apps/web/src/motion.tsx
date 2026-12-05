import { useEffect, useRef, useState } from "react";

/*
 * Motion helpers. Every effect here is decoration: with "reduce motion" on, they do nothing
 * and the page still reads and works the same.
 */

export const reducedMotion = () =>
  typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/* ---------------- Tap ripple ---------------- */

const PRESSABLE = ".btn, .a-primary, .a-secondary, .press";

/** A ripple spreads from the finger on every button. Installed once from main.tsx. */
export function installPressRipples() {
  document.addEventListener(
    "pointerdown",
    (event) => {
      if (reducedMotion() || event.button !== 0) return;
      const target = (event.target as Element | null)?.closest<HTMLElement>(PRESSABLE);
      if (!target || target.matches(":disabled, [aria-disabled='true']")) return;
      const box = target.getBoundingClientRect();
      const size = Math.max(box.width, box.height) * 2.2;
      const ripple = document.createElement("span");
      ripple.className = "ripple";
      ripple.style.width = ripple.style.height = `${size}px`;
      ripple.style.left = `${event.clientX - box.left - size / 2}px`;
      ripple.style.top = `${event.clientY - box.top - size / 2}px`;
      target.appendChild(ripple);
      setTimeout(() => ripple.remove(), 650);
    },
    { passive: true },
  );
}

/* ---------------- Celebration burst ---------------- */

const BURST_COLOURS = ["#ee8e06", "#f7b24a", "#0d0d0d", "#ffd28a", "#d96f00"];

/**
 * Confetti-like pieces fly out from an element (or a point) and fall away. Used for copy, share,
 * joining and confirming. A short buzz on phones that support it.
 */
export function burst(from: Element | { x: number; y: number }, { pieces = 18, spread = 90 } = {}) {
  navigator.vibrate?.(12);
  if (reducedMotion()) return;
  const point =
    "x" in from
      ? from
      : (() => {
          const box = from.getBoundingClientRect();
          return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
        })();
  for (let index = 0; index < pieces; index += 1) {
    const piece = document.createElement("i");
    piece.className = `burst-piece${index % 3 === 0 ? " is-round" : ""}`;
    piece.style.left = `${point.x}px`;
    piece.style.top = `${point.y}px`;
    piece.style.background = BURST_COLOURS[index % BURST_COLOURS.length]!;
    document.body.appendChild(piece);
    const angle = (Math.PI * 2 * index) / pieces + Math.random() * 0.6;
    const distance = spread * (0.55 + Math.random() * 0.6);
    const dx = Math.cos(angle) * distance;
    const dy = Math.sin(angle) * distance - 30;
    const spin = (Math.random() - 0.5) * 720;
    piece
      .animate(
        [
          { transform: "translate(-50%, -50%) scale(0.4) rotate(0deg)", opacity: 1 },
          { transform: `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px)) scale(1) rotate(${spin / 2}deg)`, opacity: 1, offset: 0.55 },
          { transform: `translate(calc(-50% + ${dx * 1.15}px), calc(-50% + ${dy + 70}px)) scale(0.8) rotate(${spin}deg)`, opacity: 0 },
        ],
        { duration: 900 + Math.random() * 300, easing: "cubic-bezier(.2,.8,.3,1)" },
      )
      .finished.finally(() => piece.remove());
  }
}

/* ---------------- Counting numbers ---------------- */

const formatter = new Intl.NumberFormat("en-NG");

/** Counts up from the last shown value to the new one. */
export function CountUp({ value, prefix = "", duration = 900 }: { value: number; prefix?: string; duration?: number }) {
  const [shown, setShown] = useState(reducedMotion() ? value : 0);
  const from = useRef(shown);
  useEffect(() => {
    if (reducedMotion()) {
      setShown(value);
      return;
    }
    const start = performance.now();
    const origin = from.current;
    let frame = 0;
    const tick = (time: number) => {
      const progress = Math.min(1, (time - start) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      const next = Math.round(origin + (value - origin) * eased);
      setShown(next);
      from.current = next;
      if (progress < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [value, duration]);
  return (
    <span className="count-up">
      {prefix}
      {formatter.format(shown)}
    </span>
  );
}

/* ---------------- Reveal on scroll ---------------- */

/** Elements with data-reveal fade and rise into place the first time they scroll into view. */
export function useReveal(deps: unknown[] = []) {
  useEffect(() => {
    const items = [...document.querySelectorAll<HTMLElement>("[data-reveal]:not(.is-in)")];
    if (reducedMotion() || !("IntersectionObserver" in window)) {
      items.forEach((item) => item.classList.add("is-in"));
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          entry.target.classList.add("is-in");
          observer.unobserve(entry.target);
        }
      },
      { rootMargin: "0px 0px -24px 0px", threshold: 0 },
    );
    items.forEach((item) => observer.observe(item));
    // Safety net: fast flicks and full-page captures can skip past items. Anything at or above the
    // bottom of the screen is shown once scrolling stops.
    let settle: ReturnType<typeof setTimeout> | undefined;
    const sweep = () => {
      clearTimeout(settle);
      settle = setTimeout(() => {
        for (const item of items) {
          if (!item.classList.contains("is-in") && item.getBoundingClientRect().top < window.innerHeight) {
            item.classList.add("is-in");
            observer.unobserve(item);
          }
        }
      }, 150);
    };
    window.addEventListener("scroll", sweep, { passive: true });
    return () => {
      observer.disconnect();
      clearTimeout(settle);
      window.removeEventListener("scroll", sweep);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}
