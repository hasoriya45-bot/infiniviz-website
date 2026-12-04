/**
 * Tower study scroll binding. GSAP ScrollTrigger maps the pinned section (start: its top at the top
 * of the screen, end: its bottom at the bottom) to a progress of 0–1, which drives the camera and the
 * light. Scrolling back up runs the sequence backwards. Reduced motion: progress snaps to the four
 * views (the camera cuts instead of gliding). Without GSAP a plain scroll listener does the same.
 */
export function bindScroll(section, { steps = 3, reduceMotion = false, animate = true } = {}) {
  const ST = window.ScrollTrigger, gsap = window.gsap;
  const snap = (p) => (reduceMotion ? Math.round(p * steps) / steps : p);
  const marks = [...section.querySelectorAll('[data-tower-steps] li')];
  const state = { goal: 0 };
  const setStep = (p) => {
    const k = Math.round(p * steps);
    marks.forEach((m, i) => m.classList.toggle('is-active', i === k));
  };
  const onProgress = (p) => { state.goal = snap(p); setStep(p); };

  if (ST && gsap) {
    gsap.registerPlugin(ST);
    const st = ST.create({ trigger: section, start: 'top top', end: 'bottom bottom', onUpdate: (s) => onProgress(s.progress), onRefresh: (s) => onProgress(s.progress) });
    onProgress(st.progress);
    state.kill = () => st.kill();
  } else {
    const update = () => { const r = section.getBoundingClientRect(); onProgress(Math.min(1, Math.max(0, -r.top / Math.max(1, r.height - innerHeight)))); };
    addEventListener('scroll', update, { passive: true });
    update();
    state.kill = () => removeEventListener('scroll', update);
  }

  // Captions drift in over the tower and out again (all but the last, which leaves with the section).
  if (animate && gsap && ST) {
    section.querySelectorAll('[data-tower-cap]').forEach((cap, i, all) => {
      const inner = cap.querySelector('.tower-cap-inner');
      gsap.fromTo(inner, { autoAlpha: 0, y: 56 }, { autoAlpha: 1, y: 0, ease: 'none', scrollTrigger: { trigger: cap, start: 'top 90%', end: 'top 45%', scrub: true } });
      if (i < all.length - 1) gsap.fromTo(inner, { autoAlpha: 1, y: 0 }, { autoAlpha: 0, y: -48, ease: 'none', immediateRender: false, scrollTrigger: { trigger: cap, start: 'bottom 60%', end: 'bottom 16%', scrub: true } });
    });
  }
  return state;
}
