"use strict";
/* Feed behaviour. The posts and texts are injected by loader.js, which then calls startFeed(). */

/* ============================================================
   1) SETUP
   ============================================================ */
const feed = document.getElementById("feed");
const prevBtn = document.getElementById("prev");
const nextBtn = document.getElementById("next");
const toastEl = document.getElementById("toast");
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
let uiText;                // texts of the loaded language
let compact;               // number formatter of the loaded language
const message = (key) => uiText.querySelector(`[data-key="${key}"]`).textContent;

/* Likes are remembered in this browser (if allowed) */
const STORE_KEY = "feed-likes-v2";
let liked = new Set();
try { liked = new Set(JSON.parse(localStorage.getItem(STORE_KEY)) || []); } catch (e) { /* private mode etc. */ }
function persist() {
  try { localStorage.setItem(STORE_KEY, JSON.stringify([...liked])); } catch (e) {}
}

let cards = [];
let activeIndex = -1;
let pendingIndex = null;   // target of a programmatic scroll
let pendingTimer = 0;
let soundOn = false;       // autoplay starts muted
let toastTimer = 0;

function toast(text) {
  toastEl.textContent = text;
  toastEl.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove("show"), 2200);
}

/* Wires up one <article> from the HTML */
function createCard(el, index) {
  const q = (selector) => el.querySelector(selector);
  const card = { el, index, video: q("video"), elapsed: 0, userPaused: false, bar: q(".progress > i") };
  el.dataset.index = index;
  q(".rail").inert = true;

  const v = card.video;
  if (v) {
    v.muted = true;
    v.loop = true;
    v.playsInline = true;
    v.addEventListener("error", () => toast(`${message("videoError")} ${v.getAttribute("src")}`));
  }

  /* Like */
  const likeBtn = q(".like");
  const count = likeBtn.querySelector(".count");
  const render = () => {
    const on = liked.has(el.id);
    likeBtn.setAttribute("aria-pressed", on);
    count.textContent = compact.format(Number(el.dataset.likes || 0) + (on ? 1 : 0));
  };
  const setLike = (on) => {
    if (on) liked.add(el.id); else liked.delete(el.id);
    persist();
    render();
  };
  likeBtn.addEventListener("click", () => {
    setLike(!liked.has(el.id));
    toast(message(liked.has(el.id) ? "liked" : "unliked"));
  });
  render();

  q(".share").addEventListener("click", () => copyPostLink(card));
  q(".sound").addEventListener("click", toggleSound);
  q(".desc").addEventListener("click", (e) => e.currentTarget.classList.toggle("open"));

  /* Single tap: play/pause. Double tap: like. */
  const media = q(".media");
  let tapTimer = 0;
  let lastTap = 0;
  media.addEventListener("click", (e) => {
    const now = performance.now();
    if (now - lastTap < 300) {
      clearTimeout(tapTimer);
      setLike(true);
      const heart = document.createElement("span");
      heart.className = "burst";
      heart.textContent = "❤️";
      const rect = media.getBoundingClientRect();
      heart.style.left = e.clientX - rect.left + "px";
      heart.style.top = e.clientY - rect.top + "px";
      media.parentElement.append(heart);
      setTimeout(() => heart.remove(), 850);
    } else {
      tapTimer = setTimeout(() => togglePlay(card), 300);
    }
    lastTap = now;
  });

  return card;
}


/* ============================================================
   2) PLAYBACK AND SOUND
   ============================================================ */
function play(card) {
  card.el.classList.add("playing");
  card.el.classList.remove("paused");
  const v = card.video;
  if (!v) return;
  v.muted = !soundOn;
  v.play().catch((err) => {
    // If the browser blocks playback with sound, retry muted
    if (err.name === "NotAllowedError" && !v.muted) {
      setSound(false);
      v.play().catch(() => showPaused(card));
    } else if (err.name === "NotAllowedError") {
      showPaused(card);
    }
  });
}

function pause(card) {
  card.el.classList.remove("playing");
  if (card.video) card.video.pause();
}

function showPaused(card) {
  if (card.index !== activeIndex) return;
  card.userPaused = true;
  pause(card);
  card.el.classList.add("paused");
}

function togglePlay(card) {
  if (card.index !== activeIndex) return;
  if (card.userPaused) {
    card.userPaused = false;
    play(card);
  } else {
    showPaused(card);
  }
}

function setSound(value) {
  soundOn = value;
  cards.forEach((c) => {
    c.el.querySelector(".sound").setAttribute("aria-pressed", soundOn);
    if (c.video) c.video.muted = !soundOn;
  });
}

function toggleSound() {
  setSound(!soundOn);
  const card = cards[activeIndex];
  if (soundOn && card && !card.userPaused) play(card);   // direct from a click (iOS)
  const note = card && !card.video ? " " + message("noSound") : "";
  toast(message(soundOn ? "soundOn" : "soundOff") + note);
}

/* Only the active video and its neighbors are preloaded */
function manageSources(center) {
  cards.forEach((c) => {
    if (c.video) c.video.preload = Math.abs(c.index - center) <= 1 ? "auto" : "none";
  });
}

/* ============================================================
   3) ACTIVE CARD (IntersectionObserver)
   ============================================================ */
function setActive(index) {
  if (index === activeIndex) return;
  const old = cards[activeIndex];
  if (old) {
    pause(old);
    old.el.classList.remove("paused", "active");
    old.el.querySelector(".rail").inert = true;
    old.el.querySelector(".desc").classList.remove("open");
    old.userPaused = false;
    old.elapsed = 0;
    old.bar.style.transform = "scaleX(0)";
    if (old.video && old.video.readyState > 0) old.video.currentTime = 0;
  }
  activeIndex = index;
  const card = cards[index];
  card.el.classList.add("active");
  card.el.querySelector(".rail").inert = false;
  manageSources(index);
  updateHash(card);
  if (!document.hidden) play(card);
  updateNav();
}

const observer = new IntersectionObserver((entries) => {
  entries.forEach((entry) => {
    if (entry.isIntersecting && entry.intersectionRatio >= 0.6) {
      setActive(Number(entry.target.dataset.index));
    }
  });
}, { root: feed, threshold: 0.6 });

document.addEventListener("visibilitychange", () => {
  const card = cards[activeIndex];
  if (!card) return;
  if (document.hidden) pause(card);
  else if (!card.userPaused) play(card);
});

/* Progress bar */
let lastFrame = performance.now();
function tick(now) {
  const dt = Math.min((now - lastFrame) / 1000, 0.25);
  lastFrame = now;
  const card = cards[activeIndex];
  if (card) {
    let ratio = 0;
    if (card.video) {
      ratio = card.video.duration ? card.video.currentTime / card.video.duration : 0;
    } else {
      const length = Number(card.el.dataset.duration) || 10;
      if (card.el.classList.contains("playing")) card.elapsed = (card.elapsed + dt) % length;
      ratio = card.elapsed / length;
    }
    card.bar.style.transform = `scaleX(${ratio})`;
  }
  requestAnimationFrame(tick);
}

/* ============================================================
   4) NAVIGATION: buttons, keyboard, wheel, mouse drag
   (touch uses native scrolling + CSS snap)
   ============================================================ */
const currentIndex = () => Math.round(feed.scrollTop / feed.clientHeight);

function goTo(index) {
  if (!cards.length) return;                           // content not loaded yet
  const target = Math.max(0, Math.min(cards.length - 1, index));
  pendingIndex = target;
  clearTimeout(pendingTimer);
  pendingTimer = setTimeout(() => { pendingIndex = null; }, 700);
  feed.scrollTo({
    top: cards[target].el.offsetTop,
    behavior: reducedMotion.matches ? "auto" : "smooth"
  });
  updateNav();
}

// Rapid steps count from the target card
const step = (direction) => goTo((pendingIndex ?? currentIndex()) + direction);

function updateNav() {
  const i = pendingIndex ?? activeIndex;
  prevBtn.disabled = i <= 0;
  nextBtn.disabled = i >= cards.length - 1;
}

prevBtn.addEventListener("click", () => step(-1));
nextBtn.addEventListener("click", () => step(1));

// A touch cancels the programmatic target
feed.addEventListener("touchstart", () => { pendingIndex = null; }, { passive: true });

document.addEventListener("keydown", (e) => {
  if (!cards.length || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.target.closest("input, textarea, select, [contenteditable]")) return;
  const card = cards[activeIndex];

  switch (e.key) {
    case "ArrowDown": case "PageDown": step(1); break;
    case "ArrowUp":   case "PageUp":   step(-1); break;
    case "Home": goTo(0); break;
    case "End":  goTo(cards.length - 1); break;
    case " ":
      if (e.target.closest("button")) return;   // keep the native button behavior
      if (card && !e.repeat) togglePlay(card);
      break;
    case "l": case "L": if (card && !e.repeat) card.el.querySelector(".like").click(); break;
    case "m": case "M": if (!e.repeat) toggleSound(); break;
    default: return;
  }
  e.preventDefault();
});

/* Wheel and trackpad: one gesture = one card (momentum is filtered out) */
let wheelSum = 0, wheelArmed = true, lastWheel = 0, lastStep = 0, lastSize = 0;

window.addEventListener("wheel", (e) => {
  if (e.ctrlKey) return;                                   // keep zooming
  if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;

  const openDesc = e.target.closest(".desc.open");         // let a long description scroll
  if (openDesc && openDesc.scrollHeight > openDesc.clientHeight) return;

  e.preventDefault();
  const now = performance.now();
  const unit = e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? feed.clientHeight : 1;
  const delta = e.deltaY * unit;
  const size = Math.abs(delta);
  const quiet = now - lastWheel > 180;                     // new gesture after a pause
  const pushedAgain = now - lastStep > 700 && size > lastSize * 1.5 && size > 20;
  lastWheel = now;
  lastSize = size;

  if (quiet || pushedAgain) { wheelArmed = true; wheelSum = 0; }
  if (!wheelArmed) return;

  wheelSum += delta;
  if (Math.abs(wheelSum) >= 30) {
    wheelArmed = false;
    lastStep = now;
    step(Math.sign(wheelSum));
  }
}, { passive: false });

feed.addEventListener("scroll", () => {
  if (pendingIndex !== null && Math.abs(feed.scrollTop - cards[pendingIndex].el.offsetTop) < 2) {
    pendingIndex = null;
    updateNav();
  }
}, { passive: true });

/* Mouse drag: hold left button, move slightly up (next) or down (previous), release */
const DRAG_STEP = 30;     // vertical pixels needed to change cards
const CLICK_SLOP = 8;     // larger movements are not clicks
let drag = null;
let swallowClick = false;

window.addEventListener("pointerdown", (e) => {
  swallowClick = false;
  drag = e.pointerType === "mouse" && e.button === 0 ? { x: e.clientX, y: e.clientY, moved: false } : null;
});

window.addEventListener("pointermove", (e) => {
  if (!drag) return;
  if (!(e.buttons & 1)) { endDrag(); return; }             // the release was missed
  if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > CLICK_SLOP) {
    drag.moved = true;
    document.body.classList.add("dragging");
  }
});

window.addEventListener("pointerup", (e) => {
  if (!drag || e.button !== 0) return;
  const dx = e.clientX - drag.x;
  const dy = e.clientY - drag.y;
  swallowClick = drag.moved;                               // no pause / like after a drag
  endDrag();
  if (Math.abs(dy) >= DRAG_STEP && Math.abs(dy) > Math.abs(dx)) step(dy < 0 ? 1 : -1);
});

function endDrag() {
  drag = null;
  document.body.classList.remove("dragging");
}
window.addEventListener("pointercancel", endDrag);
window.addEventListener("blur", endDrag);
window.addEventListener("dragstart", (e) => e.preventDefault());

window.addEventListener("click", (e) => {
  if (!swallowClick || e.detail === 0) return;             // keep keyboard "clicks"
  swallowClick = false;
  e.preventDefault();
  e.stopPropagation();
}, true);

/* Stay on the active card after resize / rotation */
window.addEventListener("resize", () => {
  const card = cards[activeIndex];
  if (card) feed.scrollTo({ top: card.el.offsetTop, behavior: "auto" });
});

/* ============================================================
   5) POST LINKS (#fragment)
   ============================================================ */
const postUrl = (card) => location.href.split("#")[0] + "#" + encodeURIComponent(card.el.id);
const indexFromHash = () => cards.findIndex((c) => "#" + encodeURIComponent(c.el.id) === location.hash);

/* The address bar follows the active post (no extra history entries) */
function updateHash(card) {
  if (!location.hash && card.index === 0) return;      // keep the first visit's URL clean
  try { history.replaceState(history.state, "", postUrl(card)); } catch (e) {}
}

window.addEventListener("hashchange", () => {
  const index = indexFromHash();
  if (index >= 0) feed.scrollTo({ top: cards[index].el.offsetTop, behavior: "auto" });
});

/* The Send button copies the post's own URL */
async function copyPostLink(card) {
  toast(message(await copyText(postUrl(card)) ? "copied" : "copyFailed"));
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch (e) { /* fallback for older or restricted environments */ }
  const focused = document.activeElement;
  const area = document.createElement("textarea");
  area.value = text;
  area.style.cssText = "position:fixed;opacity:0";
  document.body.append(area);
  area.select();
  const ok = document.execCommand("copy");
  area.remove();
  if (focused) focused.focus({ preventScroll: true });
  return ok;
}

/* ============================================================
   6) START
   ============================================================ */
function startFeed(locale, texts) {
  uiText = texts;
  compact = new Intl.NumberFormat(locale, { notation: "compact", maximumFractionDigits: 1 });

  /* A missing profile picture leaves the initial letter visible */
  feed.querySelectorAll(".avatar img").forEach((img) => {
    img.draggable = false;
    img.addEventListener("error", () => img.remove());
  });

  cards = [...feed.querySelectorAll(".card")].map(createCard);
  const start = Math.max(0, indexFromHash());          // open the post named in the URL
  if (cards.length) {
    feed.scrollTop = cards[start].el.offsetTop;
    setActive(start);
    cards.forEach((c) => observer.observe(c.el));
  }
  requestAnimationFrame(tick);
}
