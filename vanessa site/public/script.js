(function () {
  var prefersReduced =
    window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  var header = document.getElementById("header");
  var yearEl = document.getElementById("year");
  var toggle = document.querySelector(".nav-toggle");
  var mobileNav = document.getElementById("mobile-nav");
  var videoSection = document.querySelector("[data-video-section]");
  var video = document.querySelector(".experience-video");

  if (yearEl) {
    yearEl.textContent = String(new Date().getFullYear());
  }

  function onScroll() {
    if (!header) return;
    header.classList.toggle("is-scrolled", window.scrollY > 40);
  }

  window.addEventListener("scroll", onScroll, { passive: true });
  onScroll();

  if (toggle && mobileNav) {
    toggle.addEventListener("click", function () {
      var open = toggle.getAttribute("aria-expanded") === "true";
      toggle.setAttribute("aria-expanded", String(!open));
      if (open) {
        mobileNav.setAttribute("hidden", "");
      } else {
        mobileNav.removeAttribute("hidden");
      }
    });

    mobileNav.querySelectorAll("a").forEach(function (link) {
      link.addEventListener("click", function () {
        toggle.setAttribute("aria-expanded", "false");
        mobileNav.setAttribute("hidden", "");
      });
    });
  }

  if (video && videoSection && "IntersectionObserver" in window && !prefersReduced) {
    var played = false;
    var observer = new IntersectionObserver(
      function (entries) {
        entries.forEach(function (entry) {
          if (!entry.isIntersecting) {
            video.pause();
            return;
          }
          if (!played) {
            video.preload = "auto";
            played = true;
          }
          var p = video.play();
          if (p && typeof p.catch === "function") {
            p.catch(function () {});
          }
        });
      },
      { root: null, threshold: 0.35 }
    );
    observer.observe(videoSection);
  } else if (video) {
    video.addEventListener("canplay", function () {
      var p = video.play();
      if (p && typeof p.catch === "function") {
        p.catch(function () {});
      }
    });
  }

  var reviewsRoot = document.querySelector("[data-reviews]");
  if (reviewsRoot) {
    var slides = Array.prototype.slice.call(reviewsRoot.querySelectorAll("[data-review]"));
    var dots = Array.prototype.slice.call(reviewsRoot.querySelectorAll("[data-dot]"));
    var idx = 0;
    var timer;

    function show(i) {
      idx = (i + slides.length) % slides.length;
      slides.forEach(function (el, j) {
        if (j === idx) {
          el.removeAttribute("hidden");
          el.classList.add("is-active");
        } else {
          el.setAttribute("hidden", "");
          el.classList.remove("is-active");
        }
      });
      dots.forEach(function (d, j) {
        d.classList.toggle("is-active", j === idx);
      });
    }

    function next() {
      show(idx + 1);
    }

    function startAuto() {
      clearInterval(timer);
      timer = setInterval(next, 7000);
    }

    dots.forEach(function (dot) {
      dot.addEventListener("click", function () {
        show(parseInt(dot.getAttribute("data-dot"), 10));
        startAuto();
      });
    });

    show(0);
    if (!prefersReduced) {
      startAuto();
    }
  }
})();
