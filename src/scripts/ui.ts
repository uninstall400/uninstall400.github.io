const header = document.querySelector<HTMLElement>("[data-header]");
const themeSections = [
  ...document.querySelectorAll<HTMLElement>("[data-header-theme]"),
];

function updateHeader() {
  if (!header) return;

  const probe = Math.max(44, (header.offsetHeight || 72) - 4);
  let theme = themeSections[0]?.dataset.headerTheme ?? "night";

  for (const section of themeSections) {
    if (section.getBoundingClientRect().top <= probe) {
      theme = section.dataset.headerTheme ?? theme;
    }
  }

  if (header.dataset.theme !== theme) header.dataset.theme = theme;
  header.classList.toggle("is-scrolled", window.scrollY > 14);
}

let headerRequest = 0;
function requestHeaderUpdate() {
  if (headerRequest) return;
  headerRequest = requestAnimationFrame(() => {
    headerRequest = 0;
    updateHeader();
  });
}

updateHeader();
window.addEventListener("scroll", requestHeaderUpdate, { passive: true });
window.addEventListener("resize", requestHeaderUpdate);

const menuToggle = document.querySelector<HTMLButtonElement>(
  "[data-menu-toggle]",
);
const menu = document.querySelector<HTMLElement>("[data-menu]");
const mobileQuery = window.matchMedia("(max-width: 860px)");

if (menuToggle && menu) {
  const brand = document.querySelector<HTMLElement>(".brand");
  const menuAnchors = [...menu.querySelectorAll<HTMLElement>("a[href]")];
  const menuLinks = [
    ...menu.querySelectorAll<HTMLElement>("a[href], button:not([disabled])"),
  ];
  const focusables = (): HTMLElement[] =>
    [brand, menuToggle, ...menuLinks].filter((element): element is HTMLElement => {
      if (!element) return false;
      const rect = element.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    });

  const setMenu = (open: boolean) => {
    menu.dataset.open = String(open);
    menuToggle.setAttribute("aria-expanded", String(open));
    menu.setAttribute("aria-hidden", String(!open));
    document.body.classList.toggle("menu-open", open);

    if (open) {
      const first = menuLinks[0];
      if (first) {
        requestAnimationFrame(() => first.focus({ preventScroll: true }));
      }
    } else if (document.activeElement && menu.contains(document.activeElement)) {
      menuToggle.focus({ preventScroll: true });
    }
  };

  menuToggle.setAttribute("aria-expanded", "false");
  menuToggle.addEventListener("click", () => {
    setMenu(menuToggle.getAttribute("aria-expanded") !== "true");
  });

  menuAnchors.forEach((link) => {
    link.addEventListener("click", () => setMenu(false));
  });

  document.addEventListener("keydown", (event) => {
    if (menu.dataset.open !== "true") return;

    if (event.key === "Escape") {
      event.preventDefault();
      setMenu(false);
      return;
    }

    if (event.key !== "Tab" || !mobileQuery.matches) return;
    const items = focusables();
    if (items.length === 0) return;

    const first = items[0];
    const last = items[items.length - 1];
    const active = document.activeElement;

    if (event.shiftKey && active === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && active === last) {
      event.preventDefault();
      first.focus();
    }
  });

  mobileQuery.addEventListener("change", () => {
    if (!mobileQuery.matches) {
      menu.dataset.open = "false";
      menuToggle.setAttribute("aria-expanded", "false");
      menu.setAttribute("aria-hidden", "true");
      document.body.classList.remove("menu-open");
    }
  });
}

const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const revealElements = [...document.querySelectorAll<HTMLElement>("[data-reveal]")];

if (reduceMotion) {
  revealElements.forEach((element) => element.classList.add("is-visible"));
} else if ("IntersectionObserver" in window) {
  const revealObserver = new IntersectionObserver(
    (entries, observer) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        entry.target.classList.add("is-visible");
        observer.unobserve(entry.target);
      });
    },
    { rootMargin: "0px 0px -6% 0px", threshold: 0.06 },
  );
  revealElements.forEach((element) => revealObserver.observe(element));
} else {
  revealElements.forEach((element) => element.classList.add("is-visible"));
}

const parallaxElements = [
  ...document.querySelectorAll<HTMLElement>("[data-parallax]"),
];

if (!reduceMotion && parallaxElements.length > 0) {
  let parallaxRequest = 0;

  const updateParallax = () => {
    parallaxRequest = 0;
    const viewportHeight = window.innerHeight;

    for (const element of parallaxElements) {
      const rect = element.getBoundingClientRect();
      if (rect.bottom < -200 || rect.top > viewportHeight + 200) continue;

      const speed = Number(element.dataset.parallax || "0.06");
      const center = rect.top + rect.height / 2;
      const progress = (center - viewportHeight / 2) / viewportHeight;
      const offset = Math.max(-1, Math.min(1, -progress)) * speed * 100;
      element.style.setProperty("--parallax-y", `${offset.toFixed(2)}px`);
    }
  };

  const requestParallax = () => {
    if (parallaxRequest) return;
    parallaxRequest = requestAnimationFrame(updateParallax);
  };

  updateParallax();
  window.addEventListener("scroll", requestParallax, { passive: true });
  window.addEventListener("resize", requestParallax);
}

export {};
