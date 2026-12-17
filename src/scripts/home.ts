const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const hero = document.querySelector<HTMLElement>("[data-hero]");
const worldCanvas = hero?.querySelector<HTMLCanvasElement>("[data-world-canvas]");

if (worldCanvas && !reduceMotion) {
  window.setTimeout(() => {
    import("./world")
      .then((module) => module.mountWorld(worldCanvas))
      .catch(() => {
        // The CSS landscape remains visible when WebGL cannot start.
      });
  }, 120);
}

const lookoutCanvas = document.querySelector<HTMLCanvasElement>(
  "[data-lookout-canvas]",
);

if (lookoutCanvas && !reduceMotion && "IntersectionObserver" in window) {
  const lookoutObserver = new IntersectionObserver(
    (entries, observer) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      observer.disconnect();
      import("./lookout")
        .then((module) => module.mountLookout(lookoutCanvas))
        .catch(() => {});
    },
    { rootMargin: "260px 0px" },
  );

  lookoutObserver.observe(lookoutCanvas);
}

export {};
