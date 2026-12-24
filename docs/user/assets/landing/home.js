// Fades the landing page's blocks in as they scroll onto the screen, each of them once.
// Nothing is hidden before the reader scrolls, and then only what is still below the
// screen, so the page is complete without this script, for a crawler, and in a full-page
// screenshot. home.css holds the movement itself.
(() => {
  if (!("IntersectionObserver" in window)) return;
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;

  const blocks = document.querySelectorAll(
    ".head, .flow__node, .credit, .card, .plain > li, .guests__picture, .needs, .steps > li, .after, .questions, .get",
  );

  const observer = new IntersectionObserver(
    (entries) => {
      // Blocks that arrive together follow each other from left to right.
      let place = 0;
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const block = entry.target;
        observer.unobserve(block);
        block.style.setProperty("--reveal-delay", `${Math.min(place++, 3) * 60}ms`);
        block.classList.replace("reveal", "revealed");
      }
    },
    // Everything above the screen counts as seen: a link to a section jumps over it.
    { rootMargin: "100000px 0px -6% 0px" },
  );

  const arm = () => {
    const below = [...blocks].filter(
      (block) => block.getBoundingClientRect().top > innerHeight,
    );
    for (const block of below) {
      block.classList.add("reveal");
      observer.observe(block);
    }
  };
  addEventListener("scroll", arm, { once: true, passive: true });
})();
