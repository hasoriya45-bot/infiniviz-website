import { CONFIG } from './config.js';
import { PROJECTS, CATEGORIES, EXPERIENCES, imgSrc, imgSrcset } from './projects.js';
import { showViewerFallback, classifyLoadError } from './viewer-fallback.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const root = document.documentElement;
const page = document.body.dataset.page;
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const finePointer = matchMedia('(hover: hover) and (pointer: fine)').matches;
const gsap = window.gsap;
const ScrollTrigger = window.ScrollTrigger;
const SHOT_MODE = /[?&](shot|selftest)=/.test(location.search); // automated screenshots/tests: no intro or reveal animations
const canAnimate = !!(gsap && ScrollTrigger) && !reduceMotion && !SHOT_MODE;
let lenis = null;
const pad = (n) => String(n).padStart(2, '0');

const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const whatsappUrl = (text = CONFIG.whatsappMessage) =>
  CONFIG.whatsapp ? `https://wa.me/${CONFIG.whatsapp}?text=${encodeURIComponent(text)}` : '';

/* ---------------- Smooth scroll ---------------- */
/**
 * Lenis smooths wheel scrolling only (touch keeps the phone's native momentum). It is driven by
 * GSAP's ticker, so Lenis, ScrollTrigger and every scrubbed animation share one frame loop, and
 * ScrollTrigger updates on every Lenis scroll event. A lerp of 0.1 settles in about a third of a
 * second: smooth without feeling heavy. Off for reduced motion and automated tests.
 */
function initSmoothScroll() {
  if (reduceMotion || SHOT_MODE || typeof window.Lenis !== 'function') return;
  lenis = new window.Lenis({ lerp: 0.1, wheelMultiplier: 1, smoothWheel: true, syncTouch: false });
  if (gsap && ScrollTrigger) {
    lenis.on('scroll', ScrollTrigger.update);
    gsap.ticker.add((t) => lenis.raf(t * 1000));
    gsap.ticker.lagSmoothing(0);
  } else {
    const raf = (t) => { lenis.raf(t); requestAnimationFrame(raf); };
    requestAnimationFrame(raf);
  }
}

export function scrollToEl(el) {
  if (!el) return;
  // If something above changes height on the way (an image or a 3D viewer starting), finish the trip.
  if (lenis) lenis.scrollTo(el, { offset: 0, duration: 1.2, onComplete: () => { if (Math.abs(el.getBoundingClientRect().top) > 2) lenis.scrollTo(el, { duration: 0.5 }); } });
  else el.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
}

function initAnchors() {
  document.addEventListener('click', (e) => {
    const a = e.target.closest('a[href*="#"]');
    if (!a || e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey) return;
    const url = new URL(a.href, location.href);
    if (url.pathname !== location.pathname || !url.hash) return;
    const target = url.hash === '#top' ? document.body : document.getElementById(url.hash.slice(1));
    if (!target) return;
    e.preventDefault();
    closeMenu();
    if (a.hasAttribute('data-step-inside')) {
      const v = $('[data-viewer]');
      if (v?.classList.contains('is-ready')) v.dispatchEvent(new Event('ivz:walk'));
      else if (v) v.dataset.autostart = 'walk';
    }
    if (url.hash === '#top') { lenis ? lenis.scrollTo(0, { duration: 1.2 }) : scrollTo({ top: 0, behavior: reduceMotion ? 'auto' : 'smooth' }); }
    else scrollToEl(target);
    history.replaceState(null, '', url.hash === '#top' ? location.pathname + location.search : url.hash);
  });
  // Arriving with a hash from another page: jump once the layout (and pinned sections) are measured.
  if (location.hash && location.hash.length > 1) {
    const t = document.getElementById(location.hash.slice(1));
    if (t) addEventListener('load', () => setTimeout(() => (lenis ? lenis.scrollTo(t, { immediate: true }) : t.scrollIntoView({ block: 'start' })), 60), { once: true });
  }
}

/* ---------------- Header & menu ---------------- */
function initHeader() {
  const header = $('[data-header]');
  if (!header) return;
  let lastY = scrollY;
  const onScroll = () => {
    const y = scrollY;
    header.classList.toggle('is-scrolled', y > 40);
    const menuOpen = $('#mobile-menu')?.classList.contains('is-open');
    header.classList.toggle('is-hidden', !menuOpen && y > 600 && y > lastY + 4);
    if (y < lastY - 4 || y < 600) header.classList.remove('is-hidden');
    lastY = y;
  };
  addEventListener('scroll', onScroll, { passive: true });
  onScroll();
}

function closeMenu() {
  const menu = $('#mobile-menu'), btn = $('.nav-toggle');
  if (!menu || !menu.classList.contains('is-open')) return;
  menu.classList.remove('is-open');
  btn.setAttribute('aria-expanded', 'false');
  btn.setAttribute('aria-label', 'Open menu');
  menu.inert = true;
  lenis?.start();
  document.body.style.overflow = '';
}

function initMenu() {
  const menu = $('#mobile-menu'), btn = $('.nav-toggle');
  if (!menu || !btn) return;
  menu.inert = true;
  // start fetching the preview image as soon as the menu is likely to open
  const warm = () => { const im = $('[data-menu-preview] img', menu); if (im) im.loading = 'eager'; };
  btn.addEventListener('pointerenter', warm, { once: true });
  btn.addEventListener('focus', warm, { once: true });
  btn.addEventListener('click', () => {
    if (menu.classList.contains('is-open')) return closeMenu();
    menu.classList.add('is-open');
    menu.inert = false;
    btn.setAttribute('aria-expanded', 'true');
    btn.setAttribute('aria-label', 'Close menu');
    $('[data-header]')?.classList.remove('is-hidden');
    lenis?.stop();
    document.body.style.overflow = 'hidden';
  });
  menu.addEventListener('click', (e) => { if (e.target.closest('a')) closeMenu(); });
  addEventListener('keydown', (e) => { if (e.key === 'Escape') closeMenu(); });

  // Desktop: hovering a chapter cross-fades the preview image.
  const preview = $('[data-menu-preview]');
  const previewImg = preview && $('img', preview);
  if (preview && previewImg) {
    let current = previewImg.getAttribute('src'), timer = 0;
    const show = (src) => {
      if (!src || src === current) return;
      current = src;
      if (reduceMotion) { previewImg.src = src; return; }
      preview.classList.add('is-swapping');
      clearTimeout(timer);
      timer = setTimeout(() => { previewImg.src = src; previewImg.decode?.().catch(() => {}).finally(() => preview.classList.remove('is-swapping')); }, 220);
    };
    $$('[data-menu-img]', menu).forEach((a) => {
      a.addEventListener('mouseenter', () => show(a.dataset.menuImg));
      a.addEventListener('focus', () => show(a.dataset.menuImg));
    });
  }
  const foot = $('[data-menu-foot]');
  if (foot) {
    const parts = [];
    if (CONFIG.whatsapp) parts.push(`<a href="${whatsappUrl()}" target="_blank" rel="noopener">WhatsApp ↗</a>`);
    if (CONFIG.email) parts.push(`<a href="mailto:${escapeHtml(CONFIG.email)}">${escapeHtml(CONFIG.email)}</a>`);
    Object.entries(CONFIG.socials).forEach(([n, u]) => u && parts.push(`<a href="${escapeHtml(u)}" target="_blank" rel="noopener">${escapeHtml(n)} ↗</a>`));
    foot.innerHTML = parts.join('');
  }
}

/* ---------------- Loader ---------------- */
/**
 * Full-screen loader (once per session; skipped for reduced motion and automated tests).
 * The % follows real loading of the hero image and web fonts, with a short minimum time so it
 * reads as an intro; then the panel lifts away. `introDone` resolves when the hero can animate.
 */
let introDone = Promise.resolve();
function initLoader() {
  const intro = $('#intro');
  if (!intro || intro.hidden) return;
  if (SHOT_MODE || reduceMotion) { intro.hidden = true; return; }
  intro.classList.add('is-managed');
  const countEl = $('[data-intro-count]', intro), bar = $('[data-intro-bar]', intro);
  const heroImg = $('[data-hero-img]');
  const tasks = [];
  if (heroImg && !heroImg.complete) tasks.push(new Promise((r) => { heroImg.addEventListener('load', r, { once: true }); heroImg.addEventListener('error', r, { once: true }); }));
  if (document.fonts?.ready) tasks.push(document.fonts.ready.catch(() => {}));
  let loaded = 0;
  tasks.forEach((t) => t.then(() => { loaded++; }));
  const MIN_MS = 1200, MAX_MS = 3200, t0 = performance.now();
  let shown = 0;
  introDone = new Promise((resolve) => {
    const finish = () => {
      countEl.textContent = '100';
      if (bar) bar.style.transform = 'scaleX(1)';
      resolve();
      if (gsap) {
        gsap.timeline({ onComplete: () => { intro.hidden = true; } })
          .to($('.intro-count', intro), { yPercent: -30, autoAlpha: 0, duration: 0.5, ease: 'power2.in' })
          .to(intro, { clipPath: 'inset(0 0 100% 0)', duration: 1, ease: 'expo.inOut' }, 0.2);
      } else {
        intro.classList.add('is-out');
        setTimeout(() => { intro.hidden = true; }, 650);
      }
    };
    const tick = (now) => {
      const elapsed = now - t0;
      const real = tasks.length ? loaded / tasks.length : 1;
      const target = elapsed > MAX_MS ? 100 : 100 * Math.min(elapsed / MIN_MS, 0.15 + 0.85 * real);
      shown += (target - shown) * 0.14;
      if (target >= 100 && shown > 99.2) return finish();
      countEl.textContent = String(Math.floor(shown));
      if (bar) bar.style.transform = `scaleX(${shown / 100})`;
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
}

/* ---------------- Chapter rail (fixed, right edge) ---------------- */
/** Scroll progress, a tick per chapter and the current chapter's number and name. */
function initRail() {
  const rail = $('[data-rail]');
  const chapters = $$('main > [data-chapter]').filter((c, i, a) => a.findIndex((x) => x.dataset.chapter === c.dataset.chapter) === i);
  if (!rail || !chapters.length) return;
  const fill = $('[data-rail-fill]', rail), marks = $('[data-rail-marks]', rail);
  const num = $('[data-rail-num]', rail), name = $('[data-rail-name]', rail);
  let tops = [];
  const measure = () => {
    const max = Math.max(1, document.documentElement.scrollHeight - innerHeight);
    tops = chapters.map((c) => c.getBoundingClientRect().top + scrollY);
    marks.innerHTML = tops.map((t) => `<li style="top:${(Math.min(1, t / max) * 100).toFixed(2)}%"></li>`).join('');
  };
  let raf = 0;
  const update = () => {
    raf = 0;
    const max = Math.max(1, document.documentElement.scrollHeight - innerHeight);
    const p = Math.min(1, Math.max(0, scrollY / max));
    fill.style.transform = `scaleY(${p})`;
    rail.style.setProperty('--rail-y', `${(p * 100).toFixed(2)}%`);
    const mid = scrollY + innerHeight * 0.5;
    let k = -1;
    tops.forEach((t, i) => { if (mid >= t) k = i; });
    rail.classList.toggle('is-on', k >= 0);
    if (k >= 0) { num.textContent = chapters[k].dataset.chapter; name.textContent = chapters[k].dataset.chapterName; }
  };
  const onScroll = () => { if (!raf) raf = requestAnimationFrame(update); };
  measure(); update();
  addEventListener('scroll', onScroll, { passive: true });
  addEventListener('resize', () => { measure(); onScroll(); });
  addEventListener('load', () => { measure(); onScroll(); });
  ScrollTrigger?.addEventListener?.('refresh', () => { measure(); onScroll(); });
}

/* ---------------- Chapter tones: the page colour eases between chapters ---------------- */
function initTones() {
  if (!canAnimate) return;
  const set = (tone) => { if (root.dataset.pageTone !== tone) root.dataset.pageTone = tone; };
  $$('main > section[data-tone]').forEach((s) => {
    ScrollTrigger.create({ trigger: s, start: 'top 55%', end: 'bottom 55%', onToggle: (st) => { if (st.isActive) set(s.dataset.tone); } });
  });
  set('night');
}

/* ---------------- Selected work (home) ---------------- */
/**
 * An editorial rhythm on the 12-column grid instead of a uniform card grid. Rows repeat:
 *   [large 7 cols + small 4 cols set lower] · [small 4 cols + large 6 cols set lower] · [feature]
 * Small and large cards keep each render's own proportions; the feature row shows a landscape
 * render full width (21:9) or sets a portrait render beside its title.
 */
const WORK_PATTERN = ['w-big', 'w-small-r', 'w-small-l', 'w-big-r', 'feature'];
const landscape = (p) => p.w / p.h > 1.15;
function workCard(p, slot, n) {
  const cls = slot === 'feature' ? (landscape(p) ? 'w-feature' : 'w-split') : slot;
  const sizes = cls === 'w-feature' ? '100vw' : cls === 'w-big' || cls === 'w-big-r' ? '(max-width: 700px) 100vw, 58vw' : '(max-width: 700px) 100vw, 34vw';
  return `
    <article class="project-card ${cls}">
      <a class="project-link" href="project.html?p=${encodeURIComponent(p.slug)}" aria-label="${escapeHtml(p.title)}: ${escapeHtml(p.type)}">
        <div class="media-frame" data-card-mask style="aspect-ratio:${p.w} / ${p.h}">
          <img src="${imgSrc(p, 800)}" srcset="${imgSrcset(p)}" sizes="${sizes}" alt="${escapeHtml(p.alt)}" width="${p.w}" height="${p.h}" ${n < 2 ? '' : 'loading="lazy"'} decoding="async">
        </div>
        <div class="project-meta">
          <span class="project-index">${pad(PROJECTS.indexOf(p) + 1)}</span>
          <h3 class="project-title">${escapeHtml(p.title)}</h3>
          <span class="project-arrow" aria-hidden="true">→</span>
          <p class="label project-type">${escapeHtml(p.type)}</p>
          <p class="project-sum">${escapeHtml(p.summary)}</p>
        </div>
      </a>
    </article>`;
}

/** Older layout helper, still used by the project detail page's "related" grid. */
export function layoutClasses(count) {
  const rows = [['is-wide', 'is-mid'], ['', '', ''], ['is-mid', 'is-wide']];
  const out = [];
  let r = 0;
  while (out.length < count) {
    const left = count - out.length;
    let row = rows[r % rows.length];
    if (left < row.length) row = left === 1 ? ['is-full'] : ['is-wide', 'is-mid'];
    out.push(...row);
    r++;
  }
  return out;
}
export function projectCard(p, cls = '', { eager = false } = {}) {
  const sizes = cls === 'is-full' ? '100vw' : cls === 'is-wide' ? '(max-width: 700px) 100vw, 58vw' : '(max-width: 700px) 100vw, 33vw';
  return `
    <article class="project-card ${cls}">
      <a class="project-link" href="project.html?p=${encodeURIComponent(p.slug)}" aria-label="${escapeHtml(p.title)}: ${escapeHtml(p.type)}">
        <div class="media-frame"><img src="${imgSrc(p, 800)}" srcset="${imgSrcset(p)}" sizes="${sizes}" alt="${escapeHtml(p.alt)}" width="${p.w}" height="${p.h}" ${eager ? '' : 'loading="lazy"'} decoding="async"></div>
        <div class="project-meta">
          <span class="project-index">${pad(PROJECTS.indexOf(p) + 1)}</span>
          <h3 class="project-title">${escapeHtml(p.title)}</h3>
          <span class="project-arrow" aria-hidden="true">→</span>
          <p class="label project-type">${escapeHtml(p.type)}</p>
        </div>
      </a>
    </article>`;
}

/** Projects currently shown in the Work grid (follows the filter); the gallery opens on this list. */
let currentList = PROJECTS;
/** Set by initAnimations: reveals the cards of a freshly rendered grid. */
let revealCards = null;

function initProjects() {
  const grid = $('[data-projects]'), filtersEl = $('[data-filters]');
  if (!grid || !filtersEl) return;
  const count = (id) => (id === 'all' ? PROJECTS.length : PROJECTS.filter((p) => p.categories.includes(id)).length);
  filtersEl.innerHTML = CATEGORIES.map((c, n) =>
    `<button class="filter" type="button" data-filter="${c.id}" aria-pressed="${n === 0}">${escapeHtml(c.label)}<sup>${pad(count(c.id))}</sup></button>`
  ).join('') + `<span class="filter-count" data-filter-count aria-live="polite"></span>`
    + `<button class="gallery-open" type="button" data-gallery-open aria-haspopup="dialog">Fullscreen gallery <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2 6V2h4M10 2h4v4M14 10v4h-4M6 14H2v-4"/></svg></button>`;
  const countEl = $('[data-filter-count]', filtersEl);

  const render = (id) => {
    const list = id === 'all' ? PROJECTS : PROJECTS.filter((p) => p.categories.includes(id));
    currentList = list;
    grid.innerHTML = list.map((p, n) => workCard(p, WORK_PATTERN[n % WORK_PATTERN.length], n)).join('');
    countEl.textContent = `${pad(list.length)} projects`;
    initCursorTargets(grid);
    revealCards?.(grid);
  };
  render('all');

  filtersEl.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-filter]');
    if (!btn || btn.getAttribute('aria-pressed') === 'true') return;
    $$('[data-filter]', filtersEl).forEach((b) => b.setAttribute('aria-pressed', String(b === btn)));
    if (reduceMotion) { render(btn.dataset.filter); ScrollTrigger?.refresh(); return; }
    grid.classList.add('is-switching');
    setTimeout(() => {
      render(btn.dataset.filter);
      requestAnimationFrame(() => {
        grid.classList.add('is-switching');
        requestAnimationFrame(() => { grid.classList.remove('is-switching'); ScrollTrigger?.refresh(); });
      });
    }, 380);
  });
}

/* ---------------- Fullscreen gallery ---------------- */
/**
 * Opens on the projects currently shown in the grid. Each image wipes in over the last.
 * Keyboard: arrows, Esc; touch: swipe. Focus stays inside while open.
 */
function initGallery() {
  const g = $('[data-gallery]');
  if (!g) return;
  const stage = $('[data-gallery-stage]', g);
  const idxEl = $('[data-g-index]', g), totalEl = $('[data-g-total]', g);
  const titleEl = $('[data-g-title]', g), chipsEl = $('[data-g-chips]', g), linkEl = $('[data-g-link]', g);
  let list = PROJECTS, i = 0, lastFocus = null;

  const show = (n, dir = 1) => {
    i = (n + list.length) % list.length;
    const p = list[i];
    const fig = document.createElement('figure');
    fig.className = 'g-slide';
    fig.innerHTML = `<img src="${imgSrc(p, 1600)}" srcset="${imgSrcset(p)}" sizes="100vw" alt="${escapeHtml(p.alt)}" width="${p.w}" height="${p.h}" decoding="async">`;
    stage.appendChild(fig);
    idxEl.textContent = pad(i + 1);
    totalEl.textContent = pad(list.length);
    titleEl.textContent = p.title;
    chipsEl.innerHTML = p.type.split('·').map((t) => `<span class="chip">${escapeHtml(t.trim())}</span>`).join('');
    linkEl.href = `project.html?p=${encodeURIComponent(p.slug)}`;
    const old = [...stage.children].slice(0, -1);
    if (gsap && !reduceMotion) {
      gsap.fromTo(fig, { clipPath: dir > 0 ? 'inset(0 0 0 100%)' : 'inset(0 100% 0 0)' }, { clipPath: 'inset(0 0% 0 0%)', duration: 0.9, ease: 'expo.inOut', onComplete: () => old.forEach((o) => o.remove()) });
      gsap.fromTo($('img', fig), { xPercent: 4 * dir, scale: 1.04 }, { xPercent: 0, scale: 1, duration: 1.2, ease: 'power3.out' });
    } else old.forEach((o) => o.remove());
  };

  const open = (start = 0) => {
    list = currentList.length ? currentList : PROJECTS;
    lastFocus = document.activeElement;
    stage.innerHTML = '';
    g.hidden = false;
    requestAnimationFrame(() => g.classList.add('is-open'));
    lenis?.stop();
    document.body.style.overflow = 'hidden';
    show(start);
    $('[data-gallery-close]', g).focus();
  };
  const close = () => {
    g.classList.remove('is-open');
    setTimeout(() => { g.hidden = true; stage.innerHTML = ''; }, reduceMotion ? 0 : 450);
    lenis?.start();
    document.body.style.overflow = '';
    lastFocus?.focus?.();
  };

  document.addEventListener('click', (e) => { if (e.target.closest('[data-gallery-open]')) open(0); });
  $('[data-gallery-close]', g).addEventListener('click', close);
  $('[data-gallery-prev]', g).addEventListener('click', () => show(i - 1, -1));
  $('[data-gallery-next]', g).addEventListener('click', () => show(i + 1, 1));
  g.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.preventDefault(); close(); }
    else if (e.key === 'ArrowRight') show(i + 1, 1);
    else if (e.key === 'ArrowLeft') show(i - 1, -1);
    else if (e.key === 'Tab') {
      const f = $$('button, a[href]', g).filter((el) => el.offsetParent !== null);
      const first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  });
  let x0 = null;
  stage.addEventListener('pointerdown', (e) => { x0 = e.clientX; });
  stage.addEventListener('pointerup', (e) => {
    if (x0 == null) return;
    const dx = e.clientX - x0; x0 = null;
    if (Math.abs(dx) > 50) show(i + (dx < 0 ? 1 : -1), dx < 0 ? 1 : -1);
  });
}

/* ---------------- Published 3D experiences ---------------- */
function initExperiences() {
  const el = $('[data-experiences]');
  if (!el) return;
  el.innerHTML = EXPERIENCES.map((x, n) => `
    <article class="experience-row">
      <span class="num">${pad(n + 1)}</span>
      <div><span class="chip">${escapeHtml(x.type)}</span><h4 class="experience-title">${escapeHtml(x.title)}</h4></div>
      <p>${escapeHtml(x.text)}</p>
      <div class="experience-actions">
        <a class="btn btn--small" href="${escapeHtml(x.url)}" target="_blank" rel="noopener noreferrer">Open 3D view <span aria-hidden="true">↗</span></a>
        ${x.source ? `<a class="link-arrow" href="${escapeHtml(x.source)}" target="_blank" rel="noopener noreferrer">GitHub project ↗</a>` : ''}
      </div>
    </article>`).join('');
}

/* ---------------- 3D viewer (lazy) ---------------- */
/** Chapter 03: the InfiniViz Residence (js/interior/). Loaded only when the chapter approaches. */
let startViewer = () => Promise.resolve();
function initViewerLazy() {
  const el = $('[data-viewer]');
  if (!el) return;
  let started = null;
  startViewer = () => {
    if (started) return started;
    started = import('./interior/viewer.js')
      .then((m) => m.createInteriorViewer(el))
      .catch((err) => { showViewerFallback(el, classifyLoadError(err), err?.message || err); return null; });
    return started;
  };
  const io = new IntersectionObserver((en) => { if (en.some((e) => e.isIntersecting)) { startViewer(); io.disconnect(); } }, { rootMargin: '600px 0px' });
  io.observe(el);
}

/* ---------------- Tower study (lazy) ---------------- */
/** #tower: a pinned 3D tower behind scrolling captions (js/tower/). Starts once the page has loaded. */
function initTower() {
  const el = $('[data-tower]');
  if (!el) return;
  const start = () => import('./tower/scene.js')
    .then((m) => m.createTower(el, { animate: canAnimate, reduceMotion, finePointer, modelUrl: CONFIG.tower?.model || '' }))
    .catch((err) => {
      el.classList.remove('is-loading');
      el.classList.add('is-fallback');
      el.dataset.towerStatus = classifyLoadError(err) === 'load' ? 'fallback' : 'error';
      el.dataset.towerDetail = String(err?.message || err).slice(0, 200);
      console.warn('[INFINIVIZ] tower', err);
    });
  const io = new IntersectionObserver((en) => {
    if (!en.some((e) => e.isIntersecting)) return;
    io.disconnect();
    if (document.readyState === 'complete') start(); else addEventListener('load', start, { once: true });
  }, { rootMargin: '100% 0px' });
  io.observe(el);
}

/* ---------------- Self-test (?selftest=1), used by tools/test-site.ps1 ---------------- */
const SELFTEST = new URLSearchParams(location.search).has('selftest');
const selftestErrors = [];
if (SELFTEST) {
  addEventListener('error', (e) => selftestErrors.push(`error: ${e.message} @ ${(e.filename || '').split('/').pop()}:${e.lineno}`));
  addEventListener('unhandledrejection', (e) => selftestErrors.push(`unhandled: ${e.reason?.message || e.reason}`));
  const ce = console.error.bind(console);
  console.error = (...a) => { selftestErrors.push(`console.error: ${a.map(String).join(' ').slice(0, 300)}`); ce(...a); };
}
async function runSelftest() {
  const res = { url: location.href, viewport: [innerWidth, innerHeight], failures: [], errors: selftestErrors, checks: {}, viewer: {} };
  const fail = (m) => res.failures.push(m);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  try {
    for (const id of ['top', 'tower', 'about', 'services', 'work', 'experience', 'process', 'contact', 'location']) if (!document.getElementById(id)) fail(`section #${id} missing`);
    res.checks.projectCards = $$('.project-card').length;
    if (res.checks.projectCards !== PROJECTS.length) fail(`expected ${PROJECTS.length} project cards, found ${res.checks.projectCards}`);
    res.checks.brokenImages = $$('img').filter((im) => im.complete && im.currentSrc && !im.naturalWidth).map((im) => im.currentSrc.split('/').pop());
    res.checks.brokenImages.forEach((f) => fail(`image failed to load: ${f}`));
    res.checks.overflowX = document.documentElement.scrollWidth - innerWidth;
    if (res.checks.overflowX > 1) fail(`page is ${res.checks.overflowX}px wider than the screen`);
    res.checks.whatsapp = !!$('a[href^="https://wa.me/"]');
    res.checks.instagram = !!$('a[href*="instagram.com"]');
    if (!res.checks.whatsapp) fail('WhatsApp link missing');
    if (!res.checks.instagram) fail('Instagram link missing');
    res.checks.bedroomTours = $$('[data-experiences] a[href*="github.io"]').length;
    const tower = $('[data-tower]');
    if (tower) {
      for (let i = 0; i < 600 && !/^(ready|fallback|error)$/.test(tower.dataset.towerStatus || ''); i++) await wait(100);
      res.checks.tower = `${tower.dataset.towerStatus || 'not started'}${tower.dataset.towerDetail ? ' (' + tower.dataset.towerDetail + ')' : ''}`;
      if (!/^(ready|fallback)$/.test(tower.dataset.towerStatus || '')) fail(`3D tower: ${res.checks.tower}`);
    }

    const el = $('[data-viewer]');
    await startViewer();
    // up to 3 minutes: the headless test browser renders on the CPU (SwiftShader)
    for (let i = 0; i < 1800 && !(el.dataset.status === 'ready' || el.dataset.status === 'error' || el.classList.contains('is-ready')); i++) await wait(100);
    const api = el.__ivz;
    if (api) {
      res.viewer = { kind: 'interior', ...api.status };
      if (api.status.status !== 'ready') fail(`3D viewer status: ${api.status.status} ${el.dataset.detail || ''}`);
      if (!(await api.loadAllPanoramas())) fail(`only ${api.status.panoramasLoaded} of ${api.status.views} viewpoints rendered`);
      res.viewer.panoramasLoaded = api.status.panoramasLoaded;
      res.viewer.modes = await api.testModes();
      Object.entries(res.viewer.modes).forEach(([m, ok]) => { if (!ok) fail(`mode ${m} failed`); });
      res.viewer.collision = await api.testCollision();
      res.viewer.collision.problems.forEach((p) => fail(`collision: ${p}`));
      res.viewer.model = api.status.model;
    } else {
      res.viewer = { kind: 'none', status: el.classList.contains('is-fallback') ? 'fallback' : 'not ready', views: 0, panoramasLoaded: 0, reason: el.dataset.reason, detail: el.dataset.detail };
      fail(`3D interior did not start: ${res.viewer.status} ${el.dataset.reason || ''} ${el.dataset.detail || ''}`);
    }
  } catch (e) { fail(`self-test crashed: ${e.message || e}`); }
  selftestErrors.forEach((e) => fail(e));
  const pre = document.createElement('pre');
  pre.id = 'ivz-selftest'; pre.hidden = true; pre.textContent = JSON.stringify(res);
  document.body.appendChild(pre);
  root.dataset.selftest = 'done';
}

/* ---------------- Point field (from the original site) ---------------- */
function initPointField() {
  const el = $('[data-point-field]');
  if (!el || reduceMotion) return;
  const io = new IntersectionObserver((en) => {
    if (en.some((e) => e.isIntersecting)) {
      io.disconnect();
      import('./point-field.js').then((m) => m.initPointField(el)).catch(() => {});
    }
  }, { rootMargin: '300px 0px' });
  io.observe(el);
}

/* ---------------- Contact ---------------- */
function initChannels() {
  const el = $('[data-channels]');
  if (!el) return;
  const rows = [];
  if (CONFIG.whatsapp) rows.push(`<a class="channel" href="${whatsappUrl()}" target="_blank" rel="noopener"><span><small>Direct message / WhatsApp</small><strong>Start a project enquiry</strong></span><span class="arrow" aria-hidden="true">↗</span></a>`);
  if (CONFIG.email) rows.push(`<a class="channel" href="mailto:${escapeHtml(CONFIG.email)}"><span><small>Email</small><strong>${escapeHtml(CONFIG.email)}</strong></span><span class="arrow" aria-hidden="true">↗</span></a>`);
  if (CONFIG.socials.Instagram) rows.push(`<a class="channel" href="${escapeHtml(CONFIG.socials.Instagram)}" target="_blank" rel="noopener"><span><small>Follow / Instagram</small><strong>@infiniviz</strong></span><span class="arrow" aria-hidden="true">↗</span></a>`);
  if (CONFIG.location) rows.push(`<div class="channel"><span><small>Studio</small><strong>${escapeHtml(CONFIG.location)}</strong></span></div>`);
  el.innerHTML = rows.join('');
}

function initForm() {
  const form = $('[data-contact-form]');
  if (!form) return;
  const status = $('[data-form-status]', form);
  const note = $('[data-form-note]', form);
  const submit = $('[data-submit]', form);
  const mode = CONFIG.formEndpoint ? 'endpoint' : CONFIG.whatsapp ? 'whatsapp' : CONFIG.email ? 'email' : 'none';
  note.textContent = {
    endpoint: 'Your enquiry is sent securely. We reply by email.',
    whatsapp: 'Sending opens WhatsApp with your enquiry ready to send.',
    email: 'Sending opens your email app with your enquiry ready to send.',
    none: '',
  }[mode];
  if (mode === 'whatsapp') submit.firstChild.textContent = 'Send via WhatsApp ';

  const messages = {
    name: 'Please enter your name.',
    email: 'Please enter a valid email address.',
    projectType: 'Please choose a project type.',
    message: 'Please tell us a little about the project.',
  };
  const validate = (field) => {
    const wrap = field.closest('.field');
    const err = wrap && $('.field-error', wrap);
    let ok = field.checkValidity();
    if (field.name === 'message' && field.value.trim().length < 10) ok = false;
    if (field.name === 'name' && !field.value.trim()) ok = false;
    wrap?.classList.toggle('is-invalid', !ok);
    field.setAttribute('aria-invalid', String(!ok));
    if (err) err.textContent = ok ? '' : messages[field.name] || 'Please check this field.';
    return ok;
  };
  const fields = $$('input[required], select[required], textarea[required]', form);
  fields.forEach((f) => {
    f.addEventListener('blur', () => f.value && validate(f));
    f.addEventListener('input', () => f.closest('.field')?.classList.contains('is-invalid') && validate(f));
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    status.className = 'form-status'; status.textContent = '';
    const results = fields.map(validate);
    if (results.includes(false)) { fields[results.indexOf(false)].focus(); return; }
    const data = Object.fromEntries(new FormData(form));
    if (data.website) return; // honeypot: silently drop bots
    delete data.website;
    const text = `New project enquiry — ${data.projectType}\n\nName: ${data.name}\nEmail: ${data.email}\n\n${data.message}`;

    if (mode === 'endpoint') {
      submit.disabled = true;
      try {
        const res = await fetch(CONFIG.formEndpoint, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(data) });
        if (!res.ok) throw new Error(res.status);
        form.reset();
        status.classList.add('is-ok'); status.textContent = "Thank you — your enquiry has been sent. We'll be in touch soon.";
      } catch {
        status.classList.add('is-error'); status.textContent = 'Sorry, something went wrong sending your message. Please try WhatsApp or Instagram instead.';
      } finally { submit.disabled = false; }
    } else if (mode === 'whatsapp') {
      window.open(whatsappUrl(text), '_blank', 'noopener');
      status.classList.add('is-ok'); status.textContent = 'WhatsApp opened in a new tab with your enquiry. Press send there to reach us.';
    } else if (mode === 'email') {
      location.href = `mailto:${CONFIG.email}?subject=${encodeURIComponent('Project enquiry — ' + data.projectType)}&body=${encodeURIComponent(text)}`;
      status.classList.add('is-ok'); status.textContent = 'Your email app should now open with the enquiry ready to send.';
    } else {
      status.classList.add('is-error'); status.textContent = 'Online enquiries are not configured yet.';
    }
  });
}

function initMap() {
  const map = $('[data-map]'), btn = $('[data-map-load]');
  if (!map || !btn) return;
  btn.addEventListener('click', () => {
    const f = document.createElement('iframe');
    f.title = 'INFINIVIZ location on Google Maps';
    f.src = `https://maps.google.com/maps?q=${encodeURIComponent(CONFIG.mapQuery)}&z=15&output=embed`;
    f.loading = 'lazy';
    f.referrerPolicy = 'no-referrer-when-downgrade';
    f.allowFullscreen = true;
    btn.replaceWith(f);
  });
}

/* ---------------- Footer ---------------- */
function initFooter() {
  $$('[data-year]').forEach((el) => (el.textContent = new Date().getFullYear()));
  const list = $('[data-socials]');
  if (list) {
    const items = Object.entries(CONFIG.socials).filter(([, u]) => u).map(([n, u]) => `<li><a href="${escapeHtml(u)}" target="_blank" rel="noopener">${escapeHtml(n)} ↗</a></li>`);
    if (CONFIG.whatsapp) items.push(`<li><a href="${whatsappUrl()}" target="_blank" rel="noopener">WhatsApp ↗</a></li>`);
    if (CONFIG.email) items.push(`<li><a href="mailto:${escapeHtml(CONFIG.email)}">Email</a></li>`);
    items.push(`<li><a href="https://www.google.com/maps?q=${encodeURIComponent(CONFIG.mapQuery)}" target="_blank" rel="noopener">${escapeHtml(CONFIG.location.split(',')[0])}, India ↗</a></li>`);
    list.innerHTML = items.join('');
  }
}

/* ---------------- Cursor ---------------- */
let cursorEl = null;
function initCursorTargets(scope = document) {
  if (!cursorEl) return;
  $$('a, button, [data-viewer] canvas', scope).forEach((el) => {
    if (el.dataset.cursorBound) return;
    el.dataset.cursorBound = '1';
    el.addEventListener('mouseenter', () => cursorEl.classList.add('is-hover'));
    el.addEventListener('mouseleave', () => cursorEl.classList.remove('is-hover'));
  });
}
function initCursor() {
  cursorEl = $('[data-cursor]');
  if (!cursorEl || !finePointer || reduceMotion) { cursorEl?.remove(); cursorEl = null; return; }
  let x = innerWidth / 2, y = innerHeight / 2, cx = x, cy = y, moving = false;
  const loop = () => {
    cx += (x - cx) * 0.2; cy += (y - cy) * 0.2;
    cursorEl.style.transform = `translate3d(${cx}px, ${cy}px, 0)`;
    if (Math.abs(x - cx) + Math.abs(y - cy) > 0.3) requestAnimationFrame(loop); else moving = false;
  };
  addEventListener('pointermove', (e) => {
    x = e.clientX; y = e.clientY; cursorEl.classList.add('is-visible');
    if (!moving) { moving = true; requestAnimationFrame(loop); }
  }, { passive: true });
  document.addEventListener('pointerleave', () => cursorEl.classList.remove('is-visible'));
  initCursorTargets();
}

/* ---------------- Text splitting ---------------- */
/** Wraps each word in <span class="w"><span>…</span></span> (masked line reveals), keeping inline markup such as <em>. */
function splitWords(el, inner = false) {
  const out = [];
  const walk = (node) => {
    [...node.childNodes].forEach((n) => {
      if (n.nodeType === Node.TEXT_NODE) {
        const frag = document.createDocumentFragment();
        n.textContent.split(/(\s+)/).forEach((part) => {
          if (!part) return;
          if (/^\s+$/.test(part)) { frag.appendChild(document.createTextNode(part)); return; }
          const s = document.createElement('span');
          s.className = 'w';
          if (inner) { const i = document.createElement('span'); i.textContent = part; s.appendChild(i); out.push(i); }
          else { s.textContent = part; out.push(s); }
          frag.appendChild(s);
        });
        n.replaceWith(frag);
      } else if (n.nodeType === Node.ELEMENT_NODE) walk(n);
    });
  };
  walk(el);
  return out;
}

/* ---------------- Process: sticky counter follows the step in view ---------------- */
function initProcess() {
  const steps = $$('[data-step]'), numEl = $('[data-process-num]');
  if (!steps.length) return;
  const set = (i) => { steps.forEach((s, k) => s.classList.toggle('is-active', k === i)); if (numEl) numEl.textContent = pad(i + 1); };
  set(0);
  const io = new IntersectionObserver((en) => {
    en.forEach((e) => { if (e.isIntersecting) set(steps.indexOf(e.target)); });
  }, { rootMargin: '-45% 0px -45% 0px' });
  steps.forEach((s) => io.observe(s));
}

/* ---------------- Motion system ---------------- */
/**
 * Scrubbed (follows the scroll position, reverses naturally): hero image drift, parallax, the
 * studio statement filling in, the contact image, the page colour between chapters.
 * Entering reveals (short, replay in reverse when scrolled back above): masked lines of display
 * type, image masks that wipe up while the image settles, and a soft rise for text blocks.
 * Reduced motion and automated tests: everything is shown in its final state, nothing moves.
 */
function initAnimations() {
  if (!canAnimate) { root.classList.add('anim-off'); return; }
  root.classList.add('anim-on');
  gsap.registerPlugin(ScrollTrigger);
  const enter = (trigger, start = 'top 86%') => ({ trigger, start, toggleActions: 'play none none reverse' });

  // Hero: entrance after the loader, then drift and fade as the page leaves it.
  if ($('.hero-title')) {
    const img = $('[data-hero-img]');
    const tl = gsap.timeline({ paused: true });
    tl.fromTo('[data-hero-media]', { clipPath: 'inset(12% 8% 12% 8%)' }, { clipPath: 'inset(0% 0% 0% 0%)', duration: 1.8, ease: 'expo.inOut' }, 0)
      .fromTo(img, { scale: 1.25 }, { scale: 1.06, duration: 2.6, ease: 'power3.out' }, 0)
      // (y: 0 clears the CSS start offset, which GSAP would otherwise read as pixels and keep)
      .fromTo('.hero-title .line > span', { y: 0, yPercent: 106 }, { y: 0, yPercent: 0, duration: 1.5, ease: 'expo.out', stagger: 0.09 }, 0.7)
      .fromTo('.hero [data-hero-fade]', { autoAlpha: 0, y: 20 }, { autoAlpha: 1, y: 0, duration: 1.1, ease: 'power3.out', stagger: 0.07 }, 1.0);
    introDone.then(() => tl.play());
    gsap.to('[data-hero-media]', { yPercent: 14, ease: 'none', scrollTrigger: { trigger: '.hero', start: 'top top', end: 'bottom top', scrub: true } });
    gsap.to('.hero-grid', { yPercent: -8, autoAlpha: 0.1, ease: 'none', scrollTrigger: { trigger: '.hero', start: '30% top', end: 'bottom top', scrub: true } });
  }

  // Display headings: each word rises from behind its own mask.
  $$('[data-lines]').forEach((el) => {
    const words = splitWords(el, true);
    gsap.fromTo(words, { y: 0, yPercent: 110 }, { y: 0, yPercent: 0, duration: 1.2, ease: 'expo.out', stagger: 0.045, scrollTrigger: enter(el, 'top 88%') });
  });

  // Studio statement: the words fill in as it scrolls through the screen.
  $$('[data-word-fill]').forEach((el) => {
    const words = splitWords(el);
    gsap.fromTo(words, { opacity: 0.14 }, { opacity: 1, ease: 'none', stagger: 0.1, scrollTrigger: { trigger: el, start: 'top 80%', end: 'bottom 42%', scrub: 0.6 } });
  });

  // Image masks: wipe up while the image settles from a slight zoom.
  const mask = (frame, start = 'top 86%') => {
    const img = $('img', frame);
    const tl = gsap.timeline({ scrollTrigger: enter(frame, start) });
    tl.fromTo(frame, { clipPath: 'inset(100% 0% 0% 0%)' }, { clipPath: 'inset(0% 0% 0% 0%)', duration: 1.3, ease: 'expo.inOut' });
    if (img && !img.hasAttribute('data-parallax')) tl.fromTo(img, { scale: 1.18 }, { scale: 1, duration: 1.8, ease: 'power3.out' }, 0);
    return tl;
  };
  $$('[data-mask] .media-frame').forEach((f) => mask(f));
  let cardTweens = [];
  revealCards = (scope) => {
    cardTweens.forEach((t) => { t.scrollTrigger?.kill(); t.kill(); });
    cardTweens = $$('[data-card-mask]', scope).map((f) => mask(f, 'top 90%'));
  };
  const grid = $('[data-projects]');
  if (grid) revealCards(grid);

  // Text blocks: a soft rise, batched so items in one row stagger naturally.
  ScrollTrigger.batch('[data-reveal]', {
    start: 'top 90%',
    onEnter: (els) => gsap.to(els, { autoAlpha: 1, y: 0, duration: 1.1, ease: 'power3.out', stagger: 0.08, overwrite: true }),
    onLeaveBack: (els) => gsap.to(els, { autoAlpha: 0, y: 32, duration: 0.5, ease: 'power2.in', overwrite: true }),
  });

  // Parallax depth (wide screens only: on phones it fights the native scroll).
  const mm = gsap.matchMedia();
  mm.add('(min-width: 701px)', () => {
    $$('[data-parallax]').forEach((img) => {
      const zoom = parseFloat(getComputedStyle(img).getPropertyValue('--zoom')) || 1; // GSAP owns `scale` once it animates
      gsap.fromTo(img, { yPercent: -6, scale: zoom }, { yPercent: 6, scale: zoom, ease: 'none', scrollTrigger: { trigger: img.closest('figure') || img.parentElement, start: 'top bottom', end: 'bottom top', scrub: true } });
    });
    const fig = $('.contact-figure .media-frame');
    if (fig) gsap.fromTo('.contact-intro', { y: 80 }, { y: -20, ease: 'none', scrollTrigger: { trigger: '.contact-hero', start: 'top bottom', end: 'bottom 40%', scrub: true } });
  });

  initTones();
  // Refresh once images have their final size.
  addEventListener('load', () => ScrollTrigger.refresh());
}

/* ---------------- Boot ---------------- */
function boot() {
  initSmoothScroll();
  initAnchors();
  initHeader();
  initMenu();
  initFooter();
  if (page === 'home') {
    initLoader();
    initRail();
    initProjects();
    initGallery();
    initExperiences();
    initChannels();
    initForm();
    initMap();
    initViewerLazy();
    initTower();
    initPointField();
    initProcess();
  }
  initCursor();
  initAnimations();
  if (SELFTEST && page === 'home') runSelftest();
}

if (page === 'project') {
  // The detail page renders its content first, then runs the shared setup.
  import('./project-page.js').then((m) => { m.renderProjectPage(); boot(); }).catch((e) => { console.warn(e); boot(); });
} else {
  boot();
}
