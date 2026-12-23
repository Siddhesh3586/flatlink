/* GSAP Enhance — shared premium animation layer for Siddhesh's sites.
   Safe by design:
   - No GSAP (CDN fail / offline)  -> does nothing, site works as before.
   - prefers-reduced-motion        -> does nothing.
   - Never hides content via CSS; initial states are set by GSAP only.
   - Transform/opacity only. No scroll-jacking, no pinning, no blur/filter.
   - Never animates canvas, editors, inputs, video/ASCII stages, app screens,
     or elements the site's own .reveal system already handles.
   - Idempotent: a second run is a no-op. */
(function () {
  "use strict";
  if (typeof window === "undefined") return;
  if (window.__gsapEnhanceDone) return;
  window.__gsapEnhanceDone = true;

  var gsap = window.gsap;
  if (!gsap) return; // CDN failed: leave the page exactly as it was.
  if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

  var hasST = typeof window.ScrollTrigger !== "undefined";
  if (hasST) gsap.registerPlugin(window.ScrollTrigger);

  var fine = window.matchMedia && window.matchMedia("(pointer: fine)").matches;

  /* Elements we must never touch: app stages, canvases, editors, inputs,
     inactive SPA views/screens, dialogs, and the site's own .reveal items. */
  var EXCLUDE =
    "canvas, textarea, input, select, [contenteditable], [hidden], " +
    ".studio, .stage, .stage-wrap, .controls, .editor, .code-editor, " +
    ".screen, .view, .sheet, .modal, .auth-sheet, dialog, .reveal";

  function excluded(el) {
    return !el || (el.closest && el.closest(EXCLUDE));
  }
  function pick(sel, root) {
    var list = (root || document).querySelectorAll(sel);
    var out = [];
    for (var i = 0; i < list.length; i++) if (!excluded(list[i])) out.push(list[i]);
    return out;
  }
  function visible(el) {
    var r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }

  function run() {
    /* ---------- 1. Header / nav entrance ---------- */
    var header = document.querySelector("header");
    if (header && visible(header)) {
      gsap.from(header, { y: -18, autoAlpha: 0, duration: 0.7, ease: "power3.out", clearProps: "transform,opacity,visibility" });
    }

    /* ---------- 2. Hero entrance ----------
       Active SPA view/screen heroes are allowed (PyForge home, VIRALCUT home);
       inactive ones stay untouched. */
    var hero = document.querySelector(".hero") ||
      document.querySelector(".view.is-active .hero, .screen.active .hero") ||
      document.querySelector(".view.is-active, .screen.active");
    if (hero) {
      var bits = [];
      var h1 = hero.querySelector("h1");
      if (h1 && !h1.classList.contains("reveal")) bits.push(h1);
      var subs = hero.querySelectorAll(":scope > p, .hero-sub, .subtitle, .lede, .tagline");
      for (var i = 0; i < subs.length && bits.length < 4; i++) {
        if (!subs[i].classList.contains("reveal")) bits.push(subs[i]);
      }
      var ctas = hero.querySelectorAll(".hero-cta, .cta-row, .hero-actions, .btn-row");
      for (var j = 0; j < ctas.length && bits.length < 6; j++) {
        if (!ctas[j].classList.contains("reveal")) bits.push(ctas[j]);
      }
      bits = bits.filter(visible);
      if (bits.length) {
        gsap.from(bits, {
          y: 28, autoAlpha: 0, duration: 0.85, stagger: 0.1,
          ease: "power3.out", delay: 0.08, clearProps: "transform,opacity,visibility"
        });
      }
    }

    /* ---------- 3. Scroll reveals (sections' headings + cards) ----------
       Skips .reveal (site's own system) and all excluded zones.
       once:true, transform/opacity only — zero ongoing cost after entry. */
    if (hasST) {
      var targets = pick(
        "main section > h2, .section-head, .card, .panel, .tile, " +
        ".feature-card, .price-card, .pricing-card, .stat, .skill-tile"
      ).filter(function (el) {
        return visible(el) && !(hero && hero.contains(el));
      });
      /* De-dupe nested matches (a .panel inside a .card etc.). */
      targets = targets.filter(function (el, idx) {
        return !targets.some(function (other, j) { return j !== idx && other.contains(el); });
      });
      if (targets.length) {
        gsap.set(targets, { y: 26, autoAlpha: 0 });
        window.ScrollTrigger.batch(targets, {
          start: "top 92%",
          once: true,
          onEnter: function (batch) {
            gsap.to(batch, {
              y: 0, autoAlpha: 1, duration: 0.8, stagger: 0.07,
              ease: "power3.out", overwrite: true,
              clearProps: "transform,opacity,visibility"
            });
          }
        });
        /* Safety net: anything still hidden after 4s (e.g. layout shift)
           is force-shown. Content must never stay invisible. */
        setTimeout(function () {
          targets.forEach(function (el) {
            if (gsap.getProperty(el, "opacity") === 0) {
              gsap.set(el, { clearProps: "transform,opacity,visibility" });
            }
          });
        }, 4000);
      }

      /* ---------- 4. Subtle parallax on decorative glows ---------- */
      var orbs = pick(".orb, .glow, .blob, .hero-glow, .bg-glow").filter(visible);
      orbs.slice(0, 4).forEach(function (orb) {
        gsap.to(orb, {
          yPercent: 18, ease: "none",
          scrollTrigger: { trigger: orb.parentElement || document.body, start: "top bottom", end: "bottom top", scrub: 0.6 }
        });
      });
    }

    /* ---------- 5. Magnetic primary buttons (desktop only) ---------- */
    if (fine) {
      var btns = pick(".btn-primary, .cta-primary, a.btn, button.btn").filter(visible).slice(0, 10);
      btns.forEach(function (btn) {
        var xTo = gsap.quickTo(btn, "x", { duration: 0.35, ease: "power3.out" });
        var yTo = gsap.quickTo(btn, "y", { duration: 0.35, ease: "power3.out" });
        btn.addEventListener("pointermove", function (e) {
          var r = btn.getBoundingClientRect();
          xTo((e.clientX - r.left - r.width / 2) * 0.18);
          yTo((e.clientY - r.top - r.height / 2) * 0.28);
        });
        btn.addEventListener("pointerleave", function () { xTo(0); yTo(0); });
      });
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", run);
  } else {
    run();
  }
})();
