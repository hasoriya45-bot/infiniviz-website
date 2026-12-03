import { CONFIG } from './config.js';
import { PROJECTS, CATEGORIES, EXPERIENCES, FEATURED, findProject, imgSrc, imgSrcset } from './projects.js';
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

const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const whatsappUrl = (text = CONFIG.whatsappMessage) =>
  CONFIG.whatsapp ? `https://wa.me/${CONFIG.whatsapp}?text=${encodeURIComponent(text)}` : '';

/* ---------------- Smooth scroll ---------------- */
function initSmoothScroll() {
  if (reduceMotion || SHOT_MODE || typeof window.Lenis !== 'function') return;
  lenis = new window.Lenis({ duration: 1.15, easing: (t) => Math.min(1, 1.001 - Math.pow(2, -10 * t)), smoothWheel: true });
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
  if (lenis) lenis.scrollTo(el, { offset: 0, duration: 1.4 });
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
    if (url.hash === '#top') { lenis ? lenis.scrollTo(0, { duration: 1.4 }) : scrollTo({ top: 0, behavior: reduceMotion ? 'auto' : 'smooth' }); }
    else scrollToEl(target);
    history.replaceState(null, '', url.hash === '#top' ? location.pathname + location.search : url.hash);
  });
  // Arriving on the home page with a hash from another page.
  if (location.hash && location.hash.length > 1) {
    const t = document.getElementById(location.hash.slice(1));
    if (t) setTimeout(() => t.scrollIntoView({ block: 'start' }), 60);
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

  // Active section highlight.
  const links = $$('.nav-list a[href^="#"]');
  const map = new Map(links.map((a) => [a.getAttribute('href').slice(1), a]));
  const io = new IntersectionObserver((entries) => {
    entries.forEach((en) => {
      if (en.isIntersecting) links.forEach((a) => a.classList.toggle('is-active', a === map.get(en.target.id)));
    });
  }, { rootMargin: '-45% 0px -50% 0px' });
  map.forEach((_, id) => { const s = document.getElementById(id); if (s) io.observe(s); });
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

  // Desktop: hovering a chapter swaps the preview image with a louvre transition.
  const preview = $('[data-menu-preview]');
  const previewImg = preview && $('img', preview);
  if (preview && previewImg) {
    let current = previewImg.getAttribute('src');
    const show = (src) => {
      if (!src || src === current) return;
      current = src;
      const swap = () => { previewImg.src = src; };
      if (gsap && !reduceMotion) {
        gsap.timeline()
          .to(preview, { '--o': 0, duration: 0.28, ease: 'power2.in', onComplete: swap })
          .to(preview, { '--o': 1, duration: 0.55, ease: 'power3.out' });
      } else swap();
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
 * The % follows real loading of the hero image and web fonts, with a short minimum time
 * so it reads as an intro. It then closes its louvres to reveal the hero.
 * `introDone` resolves when the hero can start animating.
 */
let introDone = Promise.resolve();
function initLoader() {
  const intro = $('#intro');
  if (!intro || intro.hidden) return;
  if (SHOT_MODE || reduceMotion) { intro.hidden = true; return; }
  intro.classList.add('is-managed');
  const countEl = $('[data-intro-count]', intro);
  const heroImg = $('[data-hero-media] img');
  const tasks = [];
  if (heroImg && !heroImg.complete) tasks.push(new Promise((r) => { heroImg.addEventListener('load', r, { once: true }); heroImg.addEventListener('error', r, { once: true }); }));
  if (document.fonts?.ready) tasks.push(document.fonts.ready.catch(() => {}));
  let loaded = 0;
  tasks.forEach((t) => t.then(() => { loaded++; }));
  const MIN_MS = 1300, MAX_MS = 3200, t0 = performance.now();
  let shown = 0;
  introDone = new Promise((resolve) => {
    const finish = () => {
      countEl.textContent = '100';
      resolve();
      if (gsap) {
        gsap.timeline({ onComplete: () => { intro.hidden = true; } })
          .to($('.intro-count', intro), { autoAlpha: 0, y: -20, duration: 0.35, ease: 'power2.in' })
          .fromTo(intro, { '--o': 1 }, { '--o': 0, duration: 0.95, ease: 'power3.inOut' }, 0.15);
        intro.classList.add('lv-mask');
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
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
}

/* ---------------- Chapter indicator ---------------- */
function initChapterIndicator() {
  const ind = $('[data-chapter-ind]');
  const chapters = $$('[data-chapter]');
  if (!ind || !chapters.length) return;
  const num = $('[data-ci-num]', ind), name = $('[data-ci-name]', ind), bars = $$('[data-ci-bars] i', ind);
  const total = bars.length;
  // On phones the marker would sit over text, so it only flashes up when the chapter changes.
  const phone = matchMedia('(max-width: 700px)');
  let last = null, hideTimer = 0;
  const set = (el) => {
    if (!el || el.id === 'experience') { ind.classList.remove('is-on'); last = el?.dataset.chapter; return; } // keep the 3D viewer's controls clear
    const n = parseInt(el.dataset.chapter, 10);
    num.textContent = `${el.dataset.chapter} / ${String(total).padStart(2, '0')}`;
    name.textContent = el.dataset.chapterName;
    bars.forEach((b, k) => b.classList.toggle('is-done', k < n));
    if (phone.matches && last === el.dataset.chapter) return;
    last = el.dataset.chapter;
    ind.classList.add('is-on');
    clearTimeout(hideTimer);
    if (phone.matches) hideTimer = setTimeout(() => ind.classList.remove('is-on'), 2200);
  };
  const io = new IntersectionObserver((entries) => {
    entries.forEach((en) => { if (en.isIntersecting) set(en.target); });
  }, { rootMargin: '-50% 0px -50% 0px' });
  chapters.forEach((c) => io.observe(c));
  // Hide again over the hero.
  const hero = $('.hero');
  if (hero) new IntersectionObserver(([en]) => { if (en.isIntersecting) { ind.classList.remove('is-on'); last = null; } }, { rootMargin: '0px 0px -50% 0px' }).observe(hero);
  // ...and over the tower study, which sits between the hero and chapter 01.
  const tower = $('[data-tower]');
  if (tower) new IntersectionObserver(([en]) => { if (en.isIntersecting) { ind.classList.remove('is-on'); last = null; } }, { rootMargin: '-50% 0px -50% 0px' }).observe(tower);
}

/* ---------------- Featured frames (Work) ---------------- */
function initFeatured() {
  const stage = $('[data-featured-stage]');
  if (!stage) return;
  const list = FEATURED.map((f) => ({ ...f, p: findProject(f.slug) })).filter((f) => f.p);
  const pad = (n) => String(n).padStart(2, '0');
  stage.insertAdjacentHTML('beforeend', list.map(({ p, focus }, i) => `
    <article class="featured-frame lv-mask" style="z-index:${i + 1}" data-featured-frame>
      <img src="${imgSrc(p, 1600)}" srcset="${imgSrcset(p)}" sizes="100vw" alt="${escapeHtml(p.alt)}" width="${p.w}" height="${p.h}" loading="lazy" decoding="async" style="object-position:${focus || '50% 50%'}">
      <div class="ff-scrim" aria-hidden="true"></div>
      <div class="ff-info" data-ff-info>
        <p class="ff-num">${pad(i + 1)}<small>/ ${pad(list.length)}</small></p>
        <div>
          <div class="ff-chips">${p.type.split('·').map((t) => `<span class="chip">${escapeHtml(t.trim())}</span>`).join('')}</div>
          <h3 class="ff-title">${escapeHtml(p.title)}</h3>
          <p class="ff-sum">${escapeHtml(p.summary)}</p>
        </div>
        <a class="round-btn" href="project.html?p=${encodeURIComponent(p.slug)}" aria-label="View project: ${escapeHtml(p.title)}"><span>View<br>project</span></a>
      </div>
    </article>`).join(''));
  const bar = $('[data-featured-bar]');
  if (bar) bar.innerHTML = list.map(() => '<li><i></i></li>').join('');
}

/* ---------------- Projects gallery (home) ---------------- */
/**
 * Editorial rhythm on a 12-column grid: rows of [wide 7 + mid 5], [three thirds], [mid 5 + wide 7].
 * The tail is adjusted so a row is never left half empty.
 */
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
  const sizes = cls === 'is-full' ? '100vw' : cls === 'is-wide' ? '(max-width: 700px) 100vw, 58vw' : cls === 'is-mid' ? '(max-width: 700px) 100vw, 42vw' : '(max-width: 700px) 100vw, (max-width: 900px) 50vw, 33vw';
  const chips = p.type.split('·').map((t) => `<span class="chip">${escapeHtml(t.trim())}</span>`).join('');
  return `
    <article class="project-card ${cls}">
      <a class="project-link" href="project.html?p=${encodeURIComponent(p.slug)}" aria-label="${escapeHtml(p.title)}: ${escapeHtml(p.type)}">
        <div class="project-media lv-mask" data-card-lv>
          <img src="${imgSrc(p, 800)}" srcset="${imgSrcset(p)}" sizes="${sizes}" alt="${escapeHtml(p.alt)}" width="${p.w}" height="${p.h}" ${eager ? '' : 'loading="lazy"'} decoding="async">
          <span class="round-btn project-view" aria-hidden="true"><span>View<br>project</span></span>
        </div>
        <div class="project-meta">
          <span class="project-index">${String(PROJECTS.indexOf(p) + 1).padStart(2, '0')}</span>
          <div class="project-text">
            <div class="project-chips">${chips}</div>
            <h3 class="project-title">${escapeHtml(p.title)}</h3>
            <p>${escapeHtml(p.summary)}</p>
          </div>
        </div>
      </a>
    </article>`;
}

/** Projects currently shown in the Work grid (follows the filter); the gallery opens on this list. */
let currentList = PROJECTS;
/** Set by initAnimations: louvre-reveals the cards of a freshly rendered grid. */
let revealCards = null;

function initProjects() {
  const grid = $('[data-projects]'), filtersEl = $('[data-filters]');
  if (!grid || !filtersEl) return;
  const count = (id) => (id === 'all' ? PROJECTS.length : PROJECTS.filter((p) => p.categories.includes(id)).length);
  filtersEl.innerHTML = CATEGORIES.map((c, n) =>
    `<button class="filter" type="button" data-filter="${c.id}" aria-pressed="${n === 0}">${escapeHtml(c.label)} <sup>${String(count(c.id)).padStart(2, '0')}</sup></button>`
  ).join('') + `<span class="filter-count" data-filter-count aria-live="polite"></span>`
    + `<button class="gallery-open" type="button" data-gallery-open aria-haspopup="dialog">Fullscreen gallery <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2 6V2h4M10 2h4v4M14 10v4h-4M6 14H2v-4"/></svg></button>`;
  const countEl = $('[data-filter-count]', filtersEl);

  const render = (id) => {
    const list = id === 'all' ? PROJECTS : PROJECTS.filter((p) => p.categories.includes(id));
    currentList = list;
    const classes = layoutClasses(list.length);
    grid.innerHTML = list.map((p, n) => projectCard(p, classes[n], { eager: n < 2 })).join('');
    countEl.textContent = `${String(list.length).padStart(2, '0')} projects`;
    initCursorTargets(grid);
    revealCards?.(grid);
  };
  render('all');

  filtersEl.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-filter]');
    if (!btn || btn.getAttribute('aria-pressed') === 'true') return;
    $$('[data-filter]', filtersEl).forEach((b) => b.setAttribute('aria-pressed', String(b === btn)));
    if (reduceMotion) return render(btn.dataset.filter);
    grid.classList.add('is-switching');
    setTimeout(() => {
      render(btn.dataset.filter);
      requestAnimationFrame(() => {
        grid.classList.add('is-switching');
        requestAnimationFrame(() => {
          grid.classList.remove('is-switching');
          ScrollTrigger?.refresh();
        });
      });
    }, 380);
  });
}

/* ---------------- Fullscreen gallery ---------------- */
/**
 * Opens on the projects currently shown in the grid. Each image opens over the last with
 * louvres. Keyboard: arrows, Esc; touch: swipe. Focus stays inside while open.
 */
function initGallery() {
  const g = $('[data-gallery]');
  if (!g) return;
  const stage = $('[data-gallery-stage]', g);
  const idxEl = $('[data-g-index]', g), totalEl = $('[data-g-total]', g);
  const titleEl = $('[data-g-title]', g), chipsEl = $('[data-g-chips]', g), linkEl = $('[data-g-link]', g);
  const pad = (n) => String(n).padStart(2, '0');
  let list = PROJECTS, i = 0, lastFocus = null;

  const show = (n, dir = 1) => {
    i = (n + list.length) % list.length;
    const p = list[i];
    const fig = document.createElement('figure');
    fig.className = 'g-slide lv-mask';
    fig.innerHTML = `<img src="${imgSrc(p, 1600)}" srcset="${imgSrcset(p)}" sizes="100vw" alt="${escapeHtml(p.alt)}" width="${p.w}" height="${p.h}" decoding="async">`;
    stage.appendChild(fig);
    idxEl.textContent = pad(i + 1);
    totalEl.textContent = pad(list.length);
    titleEl.textContent = p.title;
    chipsEl.innerHTML = p.type.split('·').map((t) => `<span class="chip">${escapeHtml(t.trim())}</span>`).join('');
    linkEl.href = `project.html?p=${encodeURIComponent(p.slug)}`;
    const old = [...stage.children].slice(0, -1);
    if (gsap && !reduceMotion) {
      gsap.fromTo(fig, { '--o': 0 }, { '--o': 1, duration: 0.85, ease: 'power3.inOut', onComplete: () => { fig.classList.add('is-open'); old.forEach((o) => o.remove()); } });
      gsap.fromTo($('img', fig), { xPercent: 3 * dir, scale: 1.04 }, { xPercent: 0, scale: 1, duration: 1.1, ease: 'power3.out' });
    } else { fig.classList.add('is-open'); old.forEach((o) => o.remove()); }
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
    <article class="experience-row" data-reveal>
      <span class="num">${String(n + 1).padStart(2, '0')}</span>
      <div><span class="chip">${escapeHtml(x.type)}</span><h4 class="experience-title">${escapeHtml(x.title)}</h4></div>
      <p>${escapeHtml(x.text)}</p>
      <div class="experience-actions">
        <a class="btn btn--small btn--pill" href="${escapeHtml(x.url)}" target="_blank" rel="noopener noreferrer">Open 3D view <span aria-hidden="true">↗</span></a>
        ${x.source ? `<a class="link-arrow" href="${escapeHtml(x.source)}" target="_blank" rel="noopener noreferrer">GitHub project ↗</a>` : ''}
      </div>
    </article>`).join('');
}

/* ---------------- 3D viewer (lazy) ---------------- */
/**
 * Section 04: the InfiniViz Residence, a photoreal interior built in code with Three.js
 * (js/interior/). Loaded only when the section approaches the screen.
 */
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
/** #tower: a pinned 3D tower behind scrolling captions (js/tower.js). Starts once the page has loaded. */
function initTower() {
  const el = $('[data-tower]');
  if (!el) return;
  const start = () => import('./tower.js')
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
    for (const id of ['top', 'about', 'services', 'work', 'experience', 'process', 'contact', 'location']) if (!document.getElementById(id)) fail(`section #${id} missing`);
    res.checks.projectCards = $$('.project-card').length;
    if (res.checks.projectCards !== PROJECTS.length) fail(`expected ${PROJECTS.length} project cards, found ${res.checks.projectCards}`);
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
  let x = innerWidth / 2, y = innerHeight / 2, cx = x, cy = y;
  addEventListener('pointermove', (e) => { x = e.clientX; y = e.clientY; cursorEl.classList.add('is-visible'); }, { passive: true });
  document.addEventListener('pointerleave', () => cursorEl.classList.remove('is-visible'));
  const loop = () => { cx += (x - cx) * 0.2; cy += (y - cy) * 0.2; cursorEl.style.transform = `translate3d(${cx}px, ${cy}px, 0)`; requestAnimationFrame(loop); };
  loop();
  initCursorTargets();
}

/* ---------------- Animations ---------------- */
/** Wraps each word of an element in <span class="w">, keeping inline markup such as <em>. */
function splitWords(el) {
  const out = [];
  const walk = (node) => {
    [...node.childNodes].forEach((n) => {
      if (n.nodeType === Node.TEXT_NODE) {
        const frag = document.createDocumentFragment();
        n.textContent.split(/(\s+)/).forEach((part) => {
          if (!part) return;
          if (/^\s+$/.test(part)) { frag.appendChild(document.createTextNode(part)); return; }
          const s = document.createElement('span');
          s.className = 'w'; s.textContent = part;
          frag.appendChild(s); out.push(s);
        });
        n.replaceWith(frag);
      } else if (n.nodeType === Node.ELEMENT_NODE) walk(n);
    });
  };
  walk(el);
  return out;
}

function initAnimations() {
  if (!canAnimate) { root.classList.add('anim-off'); return; }
  root.classList.add('anim-on');
  gsap.registerPlugin(ScrollTrigger);

  // Hero: louvres open on the render, the wordmark's fins open, the title rises.
  if ($('.hero-title')) {
    const heroLv = $('[data-hero-lv]');
    const tl = gsap.timeline({ paused: true });
    if (heroLv) {
      tl.fromTo(heroLv, { '--o': 0 }, { '--o': 1, duration: 1.5, ease: 'power3.inOut', onComplete: () => heroLv.classList.add('is-open') }, 0)
        .fromTo($('img', heroLv), { scale: 1.16 }, { scale: 1, duration: 2.6, ease: 'power3.out' }, 0);
    }
    tl.fromTo('.hero-word', { '--o': 0, y: 30 }, { '--o': 1, y: 0, duration: 1.4, ease: 'power3.out' }, 0.35)
      .fromTo('.hero-title .line > span', { y: 0, yPercent: 105 }, { y: 0, yPercent: 0, duration: 1.4, ease: 'expo.out', stagger: 0.1 }, 0.6)
      .fromTo('[data-hero-fade]', { autoAlpha: 0, y: 24 }, { autoAlpha: 1, y: 0, duration: 1.1, ease: 'power3.out', stagger: 0.08 }, 0.8);
    introDone.then(() => tl.play());
    gsap.to('.hero-content', { yPercent: -10, autoAlpha: 0.15, ease: 'none', scrollTrigger: { trigger: '.hero', start: 'top top', end: 'bottom top', scrub: true } });
    gsap.to('[data-hero-media]', { yPercent: 16, ease: 'none', scrollTrigger: { trigger: '.hero', start: 'top top', end: 'bottom top', scrub: true } });
  }

  // Prologue: the statement fills in word by word as it scrolls through the screen.
  $$('[data-word-fill]').forEach((el) => {
    const words = splitWords(el);
    gsap.fromTo(words, { opacity: 0.16 }, { opacity: 1, ease: 'none', stagger: 0.1, scrollTrigger: { trigger: el, start: 'top 80%', end: 'bottom 40%', scrub: 0.6 } });
  });

  // Work grid cards: louvres open as each card enters (re-run whenever the filter re-renders the grid).
  let cardTweens = [];
  revealCards = (scope) => {
    cardTweens.forEach((t) => { t.scrollTrigger?.kill(); t.kill(); });
    cardTweens = $$('[data-card-lv]', scope).map((el) => gsap.fromTo(el, { '--o': 0 }, {
      '--o': 1, duration: 1.2, ease: 'power3.inOut',
      scrollTrigger: { trigger: el, start: 'top 88%', once: true },
      onComplete: () => el.classList.add('is-open'),
    }));
  };
  const grid = $('[data-projects]');
  if (grid) revealCards(grid);

  // Louvre reveals on scroll (images outside the hero and featured frames).
  $$('[data-louvre]').forEach((el) => {
    gsap.fromTo(el, { '--o': 0 }, {
      '--o': 1, duration: 1.5, ease: 'power3.inOut',
      scrollTrigger: { trigger: el, start: 'top 82%', once: true },
      onComplete: () => el.classList.add('is-open'),
    });
  });

  // Featured frames: pinned louvre sequence on wide screens, one reveal per frame elsewhere.
  const featured = $('[data-featured]');
  const frames = $$('[data-featured-frame]');
  if (featured && frames.length) {
    const mm = gsap.matchMedia();
    mm.add('(min-width: 1024px)', () => {
      featured.classList.add('is-pinned');
      const bars = $$('[data-featured-bar] i');
      const info = frames.map((f) => $('[data-ff-info]', f));
      const tl = gsap.timeline({
        defaults: { ease: 'none' },
        scrollTrigger: {
          trigger: '[data-featured-stage]', start: 'top top', end: () => '+=' + innerHeight * (frames.length - 0.4),
          pin: true, scrub: 0.7, anticipatePin: 1, invalidateOnRefresh: true,
          onUpdate: (st) => {
            const p = st.progress * (frames.length - 1);
            bars.forEach((b, k) => gsap.set(b, { scaleX: k === 0 ? 1 : Math.min(1, Math.max(0, p - (k - 1))) }));
          },
        },
      });
      frames.forEach((f, k) => {
        if (k === 0) return;
        // Each frame gets one screen of scroll: louvres open in the first 60%, then the frame holds.
        const at = k - 1;
        tl.fromTo(f, { '--o': 0 }, { '--o': 1, duration: 0.6, ease: 'power1.inOut' }, at)
          .fromTo($('img', f), { scale: 1.14 }, { scale: 1, duration: 0.9, ease: 'power1.out' }, at)
          .to(info[k - 1], { autoAlpha: 0, y: -24, duration: 0.25 }, at)
          .fromTo(info[k], { autoAlpha: 0, y: 32 }, { autoAlpha: 1, y: 0, duration: 0.35 }, at + 0.42)
          .to({}, { duration: 0.4 }, at + 0.6);
      });
      return () => featured.classList.remove('is-pinned');
    });
    mm.add('(max-width: 1023.98px)', () => {
      frames.forEach((f) => {
        gsap.fromTo(f, { '--o': 0 }, { '--o': 1, duration: 1.3, ease: 'power3.inOut', scrollTrigger: { trigger: f, start: 'top 85%', once: true } });
        gsap.fromTo($('img', f), { scale: 1.12 }, { scale: 1, duration: 2, ease: 'power3.out', scrollTrigger: { trigger: f, start: 'top 85%', once: true } });
      });
    });
  }

  // Generic reveals (batched for natural stagger within a row).
  ScrollTrigger.batch('[data-reveal]', {
    start: 'top 88%',
    once: true,
    onEnter: (els) => gsap.fromTo(els, { autoAlpha: 0, y: 36 }, { autoAlpha: 1, y: 0, duration: 1.2, ease: 'power3.out', stagger: 0.09, overwrite: true }),
  });

  // Gentle parallax on feature images.
  $$('[data-parallax]').forEach((img) => {
    gsap.fromTo(img, { yPercent: -8 }, { yPercent: 0, ease: 'none', scrollTrigger: { trigger: img.parentElement, start: 'top bottom', end: 'bottom top', scrub: true } });
  });

  // Process progress line.
  const line = $('[data-process-line]');
  if (line) gsap.to(line, { scaleX: 1, ease: 'none', scrollTrigger: { trigger: '.process-track', start: 'top 80%', end: 'bottom 55%', scrub: true } });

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
    initChapterIndicator();
    initFeatured();
    initProjects();
    initGallery();
    initExperiences();
    initChannels();
    initForm();
    initMap();
    initViewerLazy();
    initTower();
    initPointField();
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
