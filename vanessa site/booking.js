(function () {
  var modal = document.getElementById("booking-modal");
  var root = document.getElementById("booking-root");
  if (!modal || !root) return;

  var dataPath = root.getAttribute("data-json") || "assets/booking-data.json";
  var ajaxUrl =
    root.getAttribute("data-submit-url") ||
    "https://formsubmit.co/ajax/blkn.creations@outlook.com";

  /** Foto + copy per resource-id (Salonized API). Vervang image door eigen portret in assets/ indien gewenst. */
  var STYLIST_META = {
    "156182": {
      displayName: "Ness",
      tagline: "Cuts, kleur, curls & texture — dames & heren",
      image: "assets/media/ig-studio-curls.jpg",
    },
    "224275": {
      displayName: "Bilal",
      tagline: "Billy de Barber — fades, details & baard",
      image: "assets/media/ig-studio-fade.jpg",
    },
    "224894": {
      displayName: "VIP",
      tagline: "Spoedslots & premium tijden",
      image: "assets/media/ig-studio-texture.jpg",
    },
  };

  /** 0=zo gesloten; start/end = uur (hele uur) volgens uren op de site */
  var OPEN_BY_WEEKDAY = {
    0: null,
    1: { start: 11, end: 18 },
    2: { start: 11, end: 21 },
    3: { start: 11, end: 18 },
    4: { start: 11, end: 21 },
    5: { start: 11, end: 21 },
    6: { start: 11, end: 21 },
  };

  var state = {
    data: null,
    resourceId: null,
    selected: {},
    step: 1,
    preferredDate: null,
    preferredTime: null,
  };

  var loadPromise = null;
  var uiBuilt = false;
  var formHooked = false;
  var lastFocus = null;
  var bodyScrollLockY = 0;

  function loadData() {
    if (typeof window.__BOOKING_EMBED__ !== "undefined" && window.__BOOKING_EMBED__) {
      return Promise.resolve(window.__BOOKING_EMBED__);
    }
    return fetch(new URL(dataPath, window.location.href).href).then(function (r) {
      if (!r.ok) throw new Error("json");
      return r.json();
    });
  }

  function ensureLoaded() {
    if (!loadPromise) {
      loadPromise = loadData().catch(function (err) {
        loadPromise = null;
        throw err;
      });
    }
    return loadPromise;
  }

  function eur(cents) {
    return (
      "€ " +
      (cents / 100).toLocaleString("nl-BE", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })
    );
  }

  function esc(s) {
    var d = document.createElement("div");
    d.textContent = s;
    return d.innerHTML;
  }

  /**
   * Categorienaam voor in de UI en in de mail.
   * Bij Bilal/VIP: geen "(WITH NESS)" — dat verwijst naar een andere stylist.
   * Bij Ness: zelfde opschoning (overbodige suffix).
   */
  function displayBookingCategory(rawName) {
    if (rawName == null || rawName === "") return "";
    var s = String(rawName)
      .replace(/\s*\(\s*WITH\s+NESS\s*\)/gi, "")
      .replace(/\s*\(\s*MET\s+NESS\s*\)/gi, "")
      .replace(/\s+WITH\s+NESS\s*$/i, "")
      .replace(/\s{2,}/g, " ")
      .trim();
    return s || String(rawName).trim();
  }

  function metaForResource(r) {
    var m = STYLIST_META[String(r.id)];
    return {
      displayName: (m && m.displayName) || r.name,
      tagline: (m && m.tagline) || "Beschikbare diensten en tarieven",
      image: (m && m.image) || "",
    };
  }

  function pad2(n) {
    return n < 10 ? "0" + n : String(n);
  }

  function ymd(d) {
    return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate());
  }

  function parseYMDLocal(iso) {
    var p = String(iso).split("-");
    return new Date(parseInt(p[0], 10), parseInt(p[1], 10) - 1, parseInt(p[2], 10));
  }

  function formatDayPill(d) {
    return d
      .toLocaleDateString("nl-BE", { weekday: "short", day: "numeric", month: "short" })
      .replace(/\.$/, "");
  }

  function formatDateLongNl(iso) {
    if (!iso) return "";
    return parseYMDLocal(iso).toLocaleDateString("nl-BE", {
      weekday: "long",
      day: "numeric",
      month: "long",
    });
  }

  function hoursForDate(iso) {
    var wd = parseYMDLocal(iso).getDay();
    return OPEN_BY_WEEKDAY[wd];
  }

  function slotsForIso(iso) {
    var h = hoursForDate(iso);
    if (!h) return [];
    var out = [];
    var t = h.start * 60;
    var endMin = h.end * 60;
    while (t < endMin) {
      var hh = Math.floor(t / 60);
      var mm = t % 60;
      out.push(pad2(hh) + ":" + pad2(mm));
      t += 15;
    }
    return out;
  }

  function isBookableIso(iso) {
    var d = parseYMDLocal(iso);
    var today = new Date();
    today.setHours(0, 0, 0, 0);
    if (d < today) return false;
    return hoursForDate(iso) != null;
  }

  function getCurrentResource() {
    if (!state.data || state.resourceId == null) return null;
    return state.data.resources.filter(function (r) {
      return r.id === state.resourceId;
    })[0];
  }

  function findMeta(vid, res) {
    var found = null;
    outer: for (var ci = 0; ci < res.categories.length; ci++) {
      var cat = res.categories[ci];
      for (var gi = 0; gi < cat.groups.length; gi++) {
        var g = cat.groups[gi];
        for (var vi = 0; vi < g.variations.length; vi++) {
          if (g.variations[vi].id === vid) {
            found = {
              resource: res.name,
              category: displayBookingCategory(cat.name),
              group: displayBookingCategory(g.name),
              name: g.variations[vi].name,
              fullName: g.variations[vi].fullName,
              price: g.variations[vi].price,
              duration: g.variations[vi].duration,
            };
            break outer;
          }
        }
      }
    }
    return found;
  }

  function totals() {
    var p = 0;
    var m = 0;
    Object.keys(state.selected).forEach(function (k) {
      var x = state.selected[k];
      p += x.price;
      m += x.duration;
    });
    return { price: p, minutes: m };
  }

  function renderProgress() {
    var steps = root.querySelectorAll(".booking-progress__step");
    steps.forEach(function (li) {
      var sn = parseInt(li.getAttribute("data-step"), 10);
      var done = sn < state.step;
      var active = sn === state.step;
      li.classList.toggle("is-done", done);
      li.classList.toggle("is-active", active);
      if (active) li.setAttribute("aria-current", "step");
      else li.removeAttribute("aria-current");
    });
  }

  function setStep(n) {
    state.step = n;
    root.querySelectorAll("[data-step-panel]").forEach(function (panel) {
      var sn = parseInt(panel.getAttribute("data-step-panel"), 10);
      var show = sn === n;
      panel.hidden = !show;
      panel.classList.toggle("is-active", show);
    });
    var modalBody = modal && modal.querySelector ? modal.querySelector(".booking-modal__body") : null;
    if (modalBody && window.matchMedia("(max-width: 639px)").matches) {
      modalBody.scrollTop = 0;
    }
    renderProgress();
    var bar = document.getElementById("booking-mobile-bar");
    if (bar) bar.hidden = n !== 2;
    var barTime = document.getElementById("booking-mobile-bar-time");
    if (barTime) barTime.hidden = n !== 3;
    var who = document.getElementById("booking-services-who");
    if (who) {
      var res = getCurrentResource();
      var meta = res ? metaForResource(res) : null;
      who.textContent = res && meta ? meta.displayName : "";
    }
    if (n === 3) {
      refreshDatetimeStep();
    }
  }

  function refreshDatetimeNextState() {
    var ok = !!(state.preferredDate && state.preferredTime);
    var b = document.getElementById("booking-to-details");
    var bm = document.getElementById("booking-to-details-mobile");
    if (b) {
      b.disabled = !ok;
    }
    if (bm) {
      bm.disabled = !ok;
    }
    var inner = document.getElementById("booking-datetime-mobile-inner");
    if (inner) {
      var line1 = state.preferredDate ? formatDateLongNl(state.preferredDate) : "Kies een dag";
      var line2 =
        state.preferredTime && state.preferredDate
          ? state.preferredTime
          : state.preferredDate
            ? "Kies een uur"
            : "";
      inner.innerHTML =
        '<div class="booking-mobile-bar__row">' +
        '<div class="booking-mobile-bar__tot">' +
        '<span class="booking-mobile-bar__eur booking-mobile-bar__eur--datetime">' +
        esc(line1) +
        "</span>" +
        (line2
          ? '<span class="booking-mobile-bar__meta">' + esc(line2) + "</span>"
          : "") +
        "</div>" +
        '<button type="button" class="btn-solid booking-mobile-bar__btn" id="booking-to-details-mobile"' +
        (ok ? "" : " disabled") +
        ">Volgende</button></div>";
    }
  }

  function renderDatetimeStylistChip() {
    var el = document.getElementById("booking-datetime-stylist-chip");
    if (!el) return;
    var res = getCurrentResource();
    var meta = res ? metaForResource(res) : null;
    if (!meta) {
      el.innerHTML = "";
      return;
    }
    var img = meta.image
      ? '<img src="' + esc(meta.image) + '" alt="" class="booking-datetime-stylist__img" loading="lazy" />'
      : '<span class="booking-datetime-stylist__ph" aria-hidden="true">' + esc(meta.displayName.charAt(0)) + "</span>";
    el.innerHTML =
      '<div class="booking-datetime-stylist">' +
      '<div class="booking-datetime-stylist__photo">' +
      img +
      "</div>" +
      '<div class="booking-datetime-stylist__txt">' +
      '<span class="booking-datetime-stylist__name">' +
      esc(meta.displayName) +
      "</span>" +
      "</div></div>";
  }

  function renderDaysStrip() {
    var wrap = document.getElementById("booking-days-strip");
    if (!wrap) return;
    var d = new Date();
    d.setHours(0, 0, 0, 0);
    var html = "";
    for (var i = 0; i < 21; i++) {
      var iso = ymd(d);
      var book = isBookableIso(iso);
      var label = formatDayPill(d);
      var cls = "booking-day-pill" + (state.preferredDate === iso ? " is-selected" : "");
      cls += book ? "" : " is-disabled";
      html +=
        '<button type="button" class="' +
        cls +
        '" data-date="' +
        esc(iso) +
        '"' +
        (book ? "" : " disabled") +
        ">" +
        esc(label) +
        "</button>";
      d.setDate(d.getDate() + 1);
    }
    wrap.innerHTML = html;
    bindDaysStripNavOnce();
    updateDaysNavButtons();
    requestAnimationFrame(function () {
      updateDaysNavButtons();
    });
  }

  function updateDaysNavButtons() {
    var scrollEl = document.getElementById("booking-days-scroll-wrap");
    var prev = document.getElementById("booking-days-prev");
    var next = document.getElementById("booking-days-next");
    if (!scrollEl || !prev || !next) return;
    var maxScroll = Math.max(0, scrollEl.scrollWidth - scrollEl.clientWidth);
    prev.disabled = scrollEl.scrollLeft <= 1;
    next.disabled = maxScroll <= 1 || scrollEl.scrollLeft >= maxScroll - 1;
  }

  function bindDaysStripNavOnce() {
    var scrollEl = document.getElementById("booking-days-scroll-wrap");
    if (!scrollEl || scrollEl.dataset.navScrollBound === "1") return;
    scrollEl.dataset.navScrollBound = "1";
    scrollEl.addEventListener("scroll", function () {
      updateDaysNavButtons();
    });
  }

  function renderTimeSlots() {
    var head = document.getElementById("booking-time-slots-heading");
    var grid = document.getElementById("booking-time-slots");
    if (!head || !grid) return;
    if (!state.preferredDate || !isBookableIso(state.preferredDate)) {
      head.textContent = "";
      grid.innerHTML = "";
      return;
    }
    head.textContent =
      "Beschikbare tijden op " +
      parseYMDLocal(state.preferredDate).toLocaleDateString("nl-BE", {
        weekday: "long",
        day: "numeric",
        month: "long",
      });
    var slots = slotsForIso(state.preferredDate);
    var h = "";
    slots.forEach(function (slot) {
      h +=
        '<button type="button" class="booking-slot' +
        (state.preferredTime === slot ? " is-selected" : "") +
        '" data-time="' +
        esc(slot) +
        '">' +
        esc(slot) +
        "</button>";
    });
    grid.innerHTML = h;
  }

  function refreshDatetimeStep() {
    if (!state.preferredDate || !isBookableIso(state.preferredDate)) {
      state.preferredTime = null;
      var d = new Date();
      d.setHours(0, 0, 0, 0);
      var foundDay = false;
      for (var j = 0; j < 28; j++) {
        var iso = ymd(d);
        if (isBookableIso(iso)) {
          state.preferredDate = iso;
          foundDay = true;
          break;
        }
        d.setDate(d.getDate() + 1);
      }
      if (!foundDay) state.preferredDate = null;
    } else if (!hoursForDate(state.preferredDate)) {
      state.preferredDate = null;
      state.preferredTime = null;
    }
    renderDatetimeStylistChip();
    renderDaysStrip();
    renderTimeSlots();
    refreshDatetimeNextState();
  }

  function renderSummary() {
    var t = totals();
    var n = Object.keys(state.selected).length;
    var el = document.getElementById("booking-summary");
    var elMobile = document.getElementById("booking-summary-mobile");
    var inner =
      '<div class="booking-summary__inner">' +
      '<p class="booking-summary__line"><span>Diensten</span><strong>' +
      n +
      (n === 1 ? " item" : " items") +
      "</strong></p>" +
      '<p class="booking-summary__line"><span>Duur (indicatie)</span><strong>' +
      t.minutes +
      " min</strong></p>" +
      '<p class="booking-summary__line booking-summary__line--total"><span>Totaal (indicatie)</span><strong class="booking-summary__eur">' +
      eur(t.price) +
      "</strong></p>" +
      '<button type="button" class="btn-solid booking-summary__cta" id="booking-to-datetime"' +
      (n === 0 ? " disabled" : "") +
      ">Volgende</button></div>";
    if (el) el.innerHTML = inner;
    if (elMobile) {
      elMobile.innerHTML =
        '<div class="booking-mobile-bar__row">' +
        '<div class="booking-mobile-bar__tot">' +
        '<span class="booking-mobile-bar__eur">' +
        eur(t.price) +
        "</span>" +
        '<span class="booking-mobile-bar__meta">' +
        t.minutes +
        " min · " +
        n +
        " " +
        (n === 1 ? "dienst" : "diensten") +
        "</span></div>" +
        '<button type="button" class="btn-solid booking-mobile-bar__btn" id="booking-to-datetime-mobile"' +
        (n === 0 ? " disabled" : "") +
        ">Volgende</button></div>";
    }
  }

  function toggleVar(vid, on, meta) {
    if (on && meta) state.selected[vid] = meta;
    else delete state.selected[vid];
    renderSummary();
  }

  function renderCatalog() {
    var res = getCurrentResource();
    var wrap = document.getElementById("booking-catalog");
    if (!wrap) return;
    if (!res) {
      wrap.innerHTML = "";
      return;
    }

    var html = "";
    res.categories.forEach(function (cat, idx) {
      var catTitle = displayBookingCategory(cat.name);
      html += '<details class="booking-cat" open>';
      html += '<summary class="booking-cat__summary">' + esc(catTitle) + "</summary>";
      cat.groups.forEach(function (g) {
        html += '<div class="booking-group">';
        html += '<h4 class="booking-group__title">' + esc(displayBookingCategory(g.name)) + "</h4>";
        if (g.description) {
          html += '<p class="booking-group__desc">' + esc(g.description) + "</p>";
        }
        g.variations.forEach(function (v) {
          var checked = state.selected[v.id] ? " checked" : "";
          html += '<label class="booking-row">';
          html +=
            '<input type="checkbox" class="booking-row__check" data-vid="' +
            v.id +
            '"' +
            checked +
            "/>";
          html += '<span class="booking-row__main">';
          html += '<span class="booking-row__name">' + esc(v.name) + "</span>";
          if (v.description) {
            html += '<span class="booking-row__note">' + esc(v.description) + "</span>";
          }
          html += "</span>";
          html += '<span class="booking-row__priceblock">';
          html += '<span class="booking-row__eur">' + eur(v.price) + "</span>";
          html += '<span class="booking-row__dur">' + v.duration + " min</span>";
          html += "</span></label>";
        });
        html += "</div>";
      });
      html += "</details>";
    });
    wrap.innerHTML = html;
  }

  function renderStylistGrid() {
    var nav = document.getElementById("booking-resources");
    if (!nav || !state.data) return;
    nav.innerHTML = "";
    state.data.resources.forEach(function (r) {
      var meta = metaForResource(r);
      var b = document.createElement("button");
      b.type = "button";
      b.className =
        "booking-stylist-card" + (state.resourceId === r.id ? " is-selected" : "");
      b.setAttribute("data-rid", String(r.id));
      var label = "Kies " + meta.displayName + " — " + meta.tagline;
      b.setAttribute("aria-label", label);
      var imgHtml = meta.image
        ? '<img class="booking-stylist-card__img" src="' +
          esc(meta.image) +
          '" alt="" loading="lazy" decoding="async" />'
        : '<div class="booking-stylist-card__placeholder" aria-hidden="true">' +
          esc(meta.displayName.charAt(0)) +
          "</div>";
      b.innerHTML =
        '<span class="booking-stylist-card__photo">' +
        imgHtml +
        "</span>" +
        '<span class="booking-stylist-card__body">' +
        '<span class="booking-stylist-card__name">' +
        esc(meta.displayName) +
        "</span>" +
        '<span class="booking-stylist-card__tagline">' +
        esc(meta.tagline) +
        "</span>" +
        '<span class="booking-stylist-card__cta">Diensten bekijken</span>' +
        "</span>";
      var img = b.querySelector(".booking-stylist-card__img");
      if (img) {
        img.addEventListener("error", function () {
          img.replaceWith(
            (function () {
              var ph = document.createElement("div");
              ph.className = "booking-stylist-card__placeholder";
              ph.setAttribute("aria-hidden", "true");
              ph.textContent = meta.displayName.charAt(0);
              return ph;
            })()
          );
        });
      }
      nav.appendChild(b);
    });
  }

  function buildMessage() {
    var lines = ["=== Boekingsaanvraag BLKN Creations ===", ""];
    var res = getCurrentResource();
    var meta = res ? metaForResource(res) : null;
    lines.push("Stylist: " + (meta ? meta.displayName : res ? res.name : ""));
    if (state.preferredDate) {
      lines.push("Gewenste datum: " + formatDateLongNl(state.preferredDate));
    }
    if (state.preferredTime) {
      lines.push("Gewenste tijd: " + state.preferredTime);
    }
    lines.push("");
    Object.keys(state.selected).forEach(function (k) {
      var x = state.selected[k];
      lines.push("— " + x.name);
      lines.push("  Categorie: " + x.category);
      lines.push("  " + x.duration + " min · " + eur(x.price));
      lines.push("");
    });
    var t = totals();
    lines.push("Totaal (indicatie): " + eur(t.price) + " · " + t.minutes + " min");
    lines.push("");
    lines.push("(Definitieve bevestiging en tijdslot volgt per mail.)");
    return lines.join("\n");
  }

  function initForm() {
    if (formHooked) return;
    var form = document.getElementById("booking-form");
    if (!form) return;
    formHooked = true;

    form.addEventListener("submit", function (ev) {
      ev.preventDefault();
      var status = document.getElementById("booking-form-status");
      syncFormDateTime();
      if (Object.keys(state.selected).length === 0) {
        if (status) {
          status.textContent = "Kies minstens één dienst.";
          status.className = "booking-form-status is-error";
        }
        return;
      }
      if (!state.resourceId) {
        if (status) {
          status.textContent = "Kies eerst een stylist.";
          status.className = "booking-form-status is-error";
        }
        return;
      }
      if (!state.preferredDate || !state.preferredTime) {
        if (status) {
          status.textContent = "Kies datum en tijd (stap 3).";
          status.className = "booking-form-status is-error";
        }
        return;
      }

      var fd = new FormData(form);
      var payload = {
        _subject: "Boekingsaanvraag — BLKN Creations",
        _captcha: false,
        name: fd.get("name"),
        email: fd.get("email"),
        phone: fd.get("phone"),
        preferred_date: fd.get("preferred_date"),
        preferred_time: fd.get("preferred_time") || "—",
        message: buildMessage() + "\n\n---\nOpmerking klant:\n" + (fd.get("notes") || ""),
      };

      if (status) {
        status.textContent = "Verzenden…";
        status.className = "booking-form-status";
      }

      fetch(ajaxUrl, {
        method: "POST",
        headers: { Accept: "application/json", "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      })
        .then(function (r) {
          if (!r.ok) throw new Error("http");
          return r.json();
        })
        .then(function (data) {
          if (data && data.success === false) throw new Error("api");
          if (status) {
            status.textContent =
              "Bedankt! We hebben je aanvraag ontvangen en nemen contact op via mail.";
            status.className = "booking-form-status is-ok";
          }
          form.reset();
          state.selected = {};
          state.resourceId = null;
          state.preferredDate = null;
          state.preferredTime = null;
          renderStylistGrid();
          renderCatalog();
          renderSummary();
          setStep(1);
        })
        .catch(function () {
          if (status) {
            status.textContent =
              "Verzenden mislukt. Mail ons op blkn.creations@outlook.com of bel +32 471 65 83 44.";
            status.className = "booking-form-status is-error";
          }
        });
    });
  }

  function syncFormDateTime() {
    var form = document.getElementById("booking-form");
    if (!form) return;
    var d = form.querySelector('input[name="preferred_date"]');
    var t = form.querySelector('input[name="preferred_time"]');
    if (d) d.value = state.preferredDate || "";
    if (t) t.value = state.preferredTime || "";
  }

  function goToDateStep() {
    setStep(3);
    refreshDatetimeStep();
    var first = root.querySelector(".booking-day-pill:not(.is-disabled)");
    if (first) first.focus();
  }

  function goToDetailsStep() {
    if (!state.preferredDate || !state.preferredTime) return;
    syncFormDateTime();
    updateFormRecap();
    setStep(4);
    var inp = document.querySelector("#booking-form-block input[name=name]");
    if (inp) {
      inp.focus();
      inp.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }

  function bindDelegates() {
    modal.addEventListener("click", function (ev) {
      var toDt = ev.target.closest("#booking-to-datetime, #booking-to-datetime-mobile");
      if (toDt && modal.contains(toDt) && !toDt.disabled) {
        ev.preventDefault();
        goToDateStep();
        return;
      }

      var toDetails = ev.target.closest("#booking-to-details, #booking-to-details-mobile");
      if (toDetails && modal.contains(toDetails) && !toDetails.disabled) {
        ev.preventDefault();
        goToDetailsStep();
        return;
      }

      if (ev.target.closest("#booking-days-prev")) {
        ev.preventDefault();
        var sw = document.getElementById("booking-days-scroll-wrap");
        if (sw) {
          var delta = Math.max(140, Math.floor(sw.clientWidth * 0.55));
          sw.scrollBy({ left: -delta, behavior: "smooth" });
        }
        return;
      }
      if (ev.target.closest("#booking-days-next")) {
        ev.preventDefault();
        var sw2 = document.getElementById("booking-days-scroll-wrap");
        if (sw2) {
          var delta2 = Math.max(140, Math.floor(sw2.clientWidth * 0.55));
          sw2.scrollBy({ left: delta2, behavior: "smooth" });
        }
        return;
      }

      var pill = ev.target.closest(".booking-day-pill");
      if (pill && modal.contains(pill) && !pill.disabled) {
        var nd = pill.getAttribute("data-date");
        if (nd !== state.preferredDate) {
          state.preferredTime = null;
        }
        state.preferredDate = nd;
        renderDaysStrip();
        renderTimeSlots();
        refreshDatetimeNextState();
        return;
      }

      var slotEl = ev.target.closest(".booking-slot");
      if (slotEl && modal.contains(slotEl)) {
        state.preferredTime = slotEl.getAttribute("data-time");
        renderTimeSlots();
        refreshDatetimeNextState();
        return;
      }

      var card = ev.target.closest(".booking-stylist-card");
      if (card && modal.contains(card)) {
        var rid = parseInt(card.getAttribute("data-rid"), 10);
        state.resourceId = rid;
        state.selected = {};
        state.preferredDate = null;
        state.preferredTime = null;
        renderStylistGrid();
        renderCatalog();
        renderSummary();
        setStep(2);
        var firstCb = document.querySelector("#booking-catalog .booking-row__check");
        if (firstCb) firstCb.focus();
        return;
      }

      if (ev.target.closest("#booking-back-to-stylists")) {
        ev.preventDefault();
        state.selected = {};
        state.resourceId = null;
        state.preferredDate = null;
        state.preferredTime = null;
        renderStylistGrid();
        renderCatalog();
        renderSummary();
        setStep(1);
        var c = root.querySelector(".booking-stylist-card");
        if (c) c.focus();
        return;
      }

      if (ev.target.closest("#booking-back-to-services-from-time")) {
        ev.preventDefault();
        setStep(2);
        var sum = document.getElementById("booking-summary");
        if (sum) sum.scrollIntoView({ behavior: "smooth", block: "nearest" });
        return;
      }

      if (ev.target.closest("#booking-back-to-datetime")) {
        ev.preventDefault();
        setStep(3);
        refreshDatetimeStep();
        return;
      }
    });

    root.addEventListener("change", function (ev) {
      var inp = ev.target.closest(".booking-row__check");
      if (!inp || !root.contains(inp)) return;
      var vid = parseInt(inp.getAttribute("data-vid"), 10);
      var res = getCurrentResource();
      if (!res) return;
      var meta = findMeta(vid, res);
      if (inp.checked && meta) toggleVar(vid, true, meta);
      else toggleVar(vid, false, null);
      if (window.matchMedia("(max-width: 639px)").matches) {
        var row = inp.closest(".booking-row");
        if (row) {
          requestAnimationFrame(function () {
            row.scrollIntoView({ block: "nearest", inline: "nearest" });
          });
        }
      }
    });
  }

  function buildShell() {
    root.innerHTML =
      '<div class="booking-panel">' +
      '<ol class="booking-progress" aria-label="Stappen boeken">' +
      '<li class="booking-progress__step is-active" data-step="1"><span class="booking-progress__num">1</span><span class="booking-progress__txt">Stylist</span></li>' +
      '<li class="booking-progress__step" data-step="2"><span class="booking-progress__num">2</span><span class="booking-progress__txt">Diensten</span></li>' +
      '<li class="booking-progress__step" data-step="3"><span class="booking-progress__num">3</span><span class="booking-progress__txt">Tijd</span></li>' +
      '<li class="booking-progress__step" data-step="4"><span class="booking-progress__num">4</span><span class="booking-progress__txt">Gegevens</span></li>' +
      "</ol>" +
      '<div class="booking-wizard__step is-active" data-step-panel="1" id="booking-panel-stylist" role="region" aria-labelledby="booking-stylist-heading">' +
      '<h3 class="booking-step__title booking-step__title--wizard" id="booking-stylist-heading">Wie boek je?</h3>' +
      '<p class="booking-stylist-lead">Tik op een stylist. Daarna kies je diensten, voorkeurstijd en je gegevens.</p>' +
      '<div class="booking-stylist-grid" id="booking-resources"></div>' +
      "</div>" +
      '<div class="booking-wizard__step" data-step-panel="2" hidden id="booking-panel-services" role="region" aria-labelledby="booking-services-heading">' +
      '<div class="booking-services-toolbar">' +
      '<button type="button" class="booking-back-btn" id="booking-back-to-stylists">' +
      '<span class="booking-back-btn__ic" aria-hidden="true">←</span> Andere stylist</button>' +
      '<p class="booking-services-toolbar__who" id="booking-services-who"></p>' +
      "</div>" +
      '<h3 class="booking-step__title booking-step__title--wizard booking-step__title--sr" id="booking-services-heading">Diensten</h3>' +
      '<div id="booking-catalog" class="booking-catalog" aria-live="polite"></div>' +
      '<div id="booking-summary" class="booking-summary booking-summary--inline"></div>' +
      "</div>" +
      '<div class="booking-wizard__step" data-step-panel="3" hidden id="booking-panel-datetime" role="region" aria-labelledby="booking-datetime-heading">' +
      '<button type="button" class="booking-back-btn" id="booking-back-to-services-from-time">' +
      '<span class="booking-back-btn__ic" aria-hidden="true">←</span> Diensten</button>' +
      '<h3 class="booking-step__title booking-step__title--wizard" id="booking-datetime-heading">Datum &amp; tijd</h3>' +
      '<div id="booking-datetime-stylist-chip"></div>' +
      '<p class="booking-datetime-note">Voorkeur voor dag en uur — definitieve bevestiging per mail.</p>' +
      '<div class="booking-days-strip-outer">' +
      '<button type="button" class="booking-days-nav" id="booking-days-prev" aria-label="Vorige dagen">' +
      '<span class="booking-days-nav__ic" aria-hidden="true">‹</span></button>' +
      '<div class="booking-days-strip-wrap" id="booking-days-scroll-wrap">' +
      '<div class="booking-days-strip" id="booking-days-strip" role="list"></div></div>' +
      '<button type="button" class="booking-days-nav" id="booking-days-next" aria-label="Volgende dagen">' +
      '<span class="booking-days-nav__ic" aria-hidden="true">›</span></button></div>' +
      '<p class="booking-time-slots-heading" id="booking-time-slots-heading"></p>' +
      '<div class="booking-time-slots" id="booking-time-slots" role="group" aria-labelledby="booking-time-slots-heading"></div>' +
      '<button type="button" class="btn-solid booking-datetime-next" id="booking-to-details" disabled>Volgende</button>' +
      "</div>" +
      '<div class="booking-wizard__step" data-step-panel="4" hidden id="booking-panel-form" role="region" aria-labelledby="booking-form-heading">' +
      '<button type="button" class="booking-back-btn booking-back-btn--form" id="booking-back-to-datetime">' +
      '<span class="booking-back-btn__ic" aria-hidden="true">←</span> Datum &amp; tijd</button>' +
      '<h3 class="booking-step__title booking-step__title--wizard" id="booking-form-heading">Jouw gegevens</h3>' +
      '<div class="booking-form-recap" id="booking-form-recap"></div>' +
      '<div class="booking-step" id="booking-form-block">' +
      '<form id="booking-form" class="booking-form" novalidate>' +
      '<input type="hidden" name="preferred_date" value="" />' +
      '<input type="hidden" name="preferred_time" value="" />' +
      '<div class="booking-form__grid">' +
      '<label class="booking-field"><span class="booking-field__l">Naam *</span><input type="text" name="name" required autocomplete="name" /></label>' +
      '<label class="booking-field"><span class="booking-field__l">E-mail *</span><input type="email" name="email" required autocomplete="email" /></label>' +
      '<label class="booking-field"><span class="booking-field__l">Telefoon *</span><input type="tel" name="phone" required autocomplete="tel" /></label>' +
      "</div>" +
      '<label class="booking-field booking-field--full"><span class="booking-field__l">Opmerking</span>' +
      '<textarea name="notes" rows="3" placeholder="Type haar, referenties, vragen…"></textarea></label>' +
      '<button type="submit" class="btn-solid booking-form__submit">Aanvraag versturen</button>' +
      '<p id="booking-form-status" class="booking-form-status" role="status"></p>' +
      "</form></div></div>" +
      '<div id="booking-mobile-bar" class="booking-mobile-bar" hidden>' +
      '<div id="booking-summary-mobile"></div></div>' +
      '<div id="booking-mobile-bar-time" class="booking-mobile-bar booking-mobile-bar--time" hidden>' +
      '<div id="booking-datetime-mobile-inner"></div></div>' +
      "</div>";
  }

  function dockMobileBarsIntoModalPanel() {
    var panel = modal.querySelector(".booking-modal__panel");
    var bar = document.getElementById("booking-mobile-bar");
    var barTime = document.getElementById("booking-mobile-bar-time");
    if (!panel) return;
    if (bar && bar.parentNode !== panel) {
      panel.appendChild(bar);
    }
    if (barTime && barTime.parentNode !== panel) {
      panel.appendChild(barTime);
    }
  }

  function updateFormRecap() {
    var box = document.getElementById("booking-form-recap");
    if (!box) return;
    var res = getCurrentResource();
    var meta = res ? metaForResource(res) : null;
    var t = totals();
    var n = Object.keys(state.selected).length;
    var lines = [];
    if (meta) lines.push("<strong>" + esc(meta.displayName) + "</strong>");
    lines.push(esc(n + " dienst" + (n !== 1 ? "en" : "") + " · " + t.minutes + " min · " + eur(t.price)));
    if (state.preferredDate && state.preferredTime) {
      lines.push(
        esc(formatDateLongNl(state.preferredDate) + " om " + state.preferredTime)
      );
    }
    box.innerHTML = "<p>" + lines.join(" · ") + "</p>";
  }

  function showLoadError() {
    var bar = document.getElementById("booking-mobile-bar");
    var barTime = document.getElementById("booking-mobile-bar-time");
    if (bar) bar.hidden = true;
    if (barTime) barTime.hidden = true;
    root.innerHTML =
      '<p class="booking-error">Menu kon niet laden. Vernieuw de pagina of mail ' +
      '<a href="mailto:blkn.creations@outlook.com">blkn.creations@outlook.com</a>.</p>';
  }

  function resetWizardForOpen() {
    state.step = 1;
    state.resourceId = null;
    state.selected = {};
    state.preferredDate = null;
    state.preferredTime = null;
    if (!root.querySelector(".booking-panel")) return;
    setStep(1);
    renderStylistGrid();
    renderCatalog();
    renderSummary();
    updateFormRecap();
  }

  function startBookingUi() {
    if (uiBuilt) {
      resetWizardForOpen();
      var first = root.querySelector(".booking-stylist-card");
      if (first) first.focus();
      else {
        var cb = modal.querySelector(".booking-modal__close");
        if (cb) cb.focus();
      }
      return;
    }
    root.innerHTML = '<p class="booking-loading">Diensten laden…</p>';
    ensureLoaded()
      .then(function (data) {
        if (!data || !data.resources || !data.resources.length) {
          throw new Error("empty");
        }
        state.data = data;
        if (!uiBuilt) {
          buildShell();
          dockMobileBarsIntoModalPanel();
          bindDelegates();
          initForm();
          uiBuilt = true;
        }
        state.resourceId = null;
        state.selected = {};
        state.step = 1;
        setStep(1);
        renderStylistGrid();
        renderCatalog();
        renderSummary();
        var first = root.querySelector(".booking-stylist-card");
        if (first) first.focus();
      })
      .catch(function () {
        showLoadError();
      });
  }

  function getFocusable() {
    return Array.prototype.slice
      .call(
        modal.querySelectorAll(
          'button:not([disabled]), [href]:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
        )
      )
      .filter(function (el) {
        return el.offsetWidth > 0 || el.offsetHeight > 0 || el === document.activeElement;
      });
  }

  function onModalKeydown(ev) {
    if (modal.hasAttribute("hidden")) return;
    if (ev.key === "Escape") {
      ev.preventDefault();
      closeModal();
      return;
    }
    if (ev.key !== "Tab") return;
    var list = getFocusable();
    if (list.length === 0) return;
    var first = list[0];
    var last = list[list.length - 1];
    if (ev.shiftKey) {
      if (document.activeElement === first) {
        ev.preventDefault();
        last.focus();
      }
    } else if (document.activeElement === last) {
      ev.preventDefault();
      first.focus();
    }
  }

  function lockBookingBodyScroll() {
    document.documentElement.style.overflowX = "hidden";
    if (window.matchMedia("(max-width: 639px)").matches) {
      bodyScrollLockY = window.scrollY || document.documentElement.scrollTop || 0;
      document.body.style.position = "fixed";
      document.body.style.top = "-" + bodyScrollLockY + "px";
      document.body.style.left = "0";
      document.body.style.right = "0";
      document.body.style.width = "100%";
      document.body.style.overflow = "hidden";
      document.body.style.overflowX = "hidden";
    } else {
      document.body.style.overflow = "hidden";
    }
  }

  function unlockBookingBodyScroll() {
    document.documentElement.style.overflowX = "";
    document.body.style.position = "";
    document.body.style.top = "";
    document.body.style.left = "";
    document.body.style.right = "";
    document.body.style.width = "";
    document.body.style.overflow = "";
    document.body.style.overflowX = "";
    if (window.matchMedia("(max-width: 639px)").matches) {
      window.scrollTo(0, bodyScrollLockY);
    }
  }

  function openModal() {
    lastFocus = document.activeElement;
    modal.removeAttribute("hidden");
    modal.setAttribute("aria-hidden", "false");
    lockBookingBodyScroll();
    document.addEventListener("keydown", onModalKeydown);
    var closeBtn = modal.querySelector(".booking-modal__close");
    if (closeBtn) closeBtn.focus();
    startBookingUi();
  }

  function closeModal() {
    modal.setAttribute("hidden", "");
    modal.setAttribute("aria-hidden", "true");
    unlockBookingBodyScroll();
    document.removeEventListener("keydown", onModalKeydown);
    if (location.hash === "#boeken") {
      history.replaceState(null, "", window.location.pathname + window.location.search);
    }
    if (lastFocus && typeof lastFocus.focus === "function") {
      lastFocus.focus();
    }
    lastFocus = null;
  }

  modal.addEventListener("click", function (ev) {
    if (ev.target.closest("[data-booking-close]")) {
      closeModal();
    }
  });

  document.addEventListener("click", function (ev) {
    var a = ev.target.closest('a[href="#boeken"]');
    if (!a) return;
    ev.preventDefault();
    history.pushState(null, "", "#boeken");
    openModal();
  });

  function maybeOpenFromHash() {
    if (window.location.hash === "#boeken") {
      openModal();
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", maybeOpenFromHash);
  } else {
    maybeOpenFromHash();
  }
})();
