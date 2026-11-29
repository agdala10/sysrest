/* =========================================================
   Sysrest landing — JS UX
   partículas · split text · odómetro · magnéticos ·
   hover reveal · scroll carousel · fly to cart
   ========================================================= */
(function () {
  'use strict';
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];

  /* ---------- 1) Partículas de fondo (toda la web) ---------- */
  function particles() {
    const canvas = $('#particles');
    if (!canvas || reduced) return;
    const ctx = canvas.getContext('2d');
    let w, h, dpr, pts, raf;
    const COLORS = ['#1e3a8a', '#1d4ed8', '#0e7490', '#64748b', '#94a3b8'];
    function resize() {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = canvas.width = innerWidth * dpr;
      h = canvas.height = innerHeight * dpr;
      canvas.style.width = innerWidth + 'px';
      canvas.style.height = innerHeight + 'px';
      const count = Math.min(90, Math.floor((innerWidth * innerHeight) / 16000));
      pts = Array.from({ length: count }, () => ({
        x: Math.random() * w, y: Math.random() * h,
        vx: (Math.random() - .5) * .25 * dpr, vy: (Math.random() - .5) * .25 * dpr,
        r: (Math.random() * 1.8 + .6) * dpr,
        c: COLORS[(Math.random() * COLORS.length) | 0],
        a: Math.random() * .5 + .25,
      }));
    }
    function frame() {
      ctx.clearRect(0, 0, w, h);
      for (const p of pts) {
        p.x += p.vx; p.y += p.vy;
        if (p.x < 0 || p.x > w) p.vx *= -1;
        if (p.y < 0 || p.y > h) p.vy *= -1;
        ctx.globalAlpha = p.a; ctx.fillStyle = p.c;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
      }
      // conexiones
      ctx.globalAlpha = 1;
      for (let i = 0; i < pts.length; i++) {
        for (let j = i + 1; j < pts.length; j++) {
          const dx = pts[i].x - pts[j].x, dy = pts[i].y - pts[j].y;
          const d = dx * dx + dy * dy, max = (140 * dpr) * (140 * dpr);
          if (d < max) {
            ctx.strokeStyle = 'rgba(29,78,216,' + (0.10 * (1 - d / max)) + ')';
            ctx.lineWidth = dpr * .6;
            ctx.beginPath(); ctx.moveTo(pts[i].x, pts[i].y); ctx.lineTo(pts[j].x, pts[j].y); ctx.stroke();
          }
        }
      }
      raf = requestAnimationFrame(frame);
    }
    resize(); frame();
    addEventListener('resize', () => { cancelAnimationFrame(raf); resize(); frame(); });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) cancelAnimationFrame(raf); else frame();
    });
  }

  /* ---------- 2) Split text ---------- */
  function splitText() {
    $$('.split').forEach((el) => {
      const text = el.textContent;
      el.textContent = '';
      let i = 0;
      const words = text.split(/(\s+)/);
      for (const w of words) {
        if (w.trim() === '') { el.appendChild(document.createTextNode(w)); continue; }
        const word = document.createElement('span');
        word.className = 'word';
        for (const ch of w) {
          const c = document.createElement('span');
          c.className = 'char';
          c.textContent = ch;
          c.style.animationDelay = (i++ * 0.018) + 's';
          word.appendChild(c);
        }
        el.appendChild(word);
      }
    });
  }

  /* split hero title even if not .split */
  function splitHero() {
    const el = $('#heroTitle');
    if (!el) return;
    el.classList.add('split');
  }

  /* ---------- 3) Odómetro ---------- */
  function odometer() {
    const els = $$('.odometer');
    if (!els.length) return;
    const run = (el) => {
      const target = parseFloat(el.dataset.num || '0');
      const suffix = el.dataset.suffix || '';
      const dur = reduced ? 0 : 1400;
      const start = performance.now();
      function tick(now) {
        const t = dur ? Math.min(1, (now - start) / dur) : 1;
        const eased = 1 - Math.pow(1 - t, 3);
        const val = target * eased;
        el.textContent = (Number.isInteger(target) ? Math.round(val) : val.toFixed(1)) + suffix;
        if (t < 1) requestAnimationFrame(tick);
        else el.textContent = (Number.isInteger(target) ? target : target.toFixed(1)) + suffix;
      }
      requestAnimationFrame(tick);
    };
    if (!('IntersectionObserver' in window)) { els.forEach(run); return; }
    const io = new IntersectionObserver((entries) => {
      entries.forEach((e) => { if (e.isIntersecting) { run(e.target); io.unobserve(e.target); } });
    }, { threshold: .4 });
    els.forEach((el) => io.observe(el));
  }

  /* ---------- 4) Reveal on scroll ---------- */
  function reveal() {
    const els = $$('.reveal-up');
    if (!('IntersectionObserver' in window)) { els.forEach((el) => el.classList.add('in')); return; }
    const io = new IntersectionObserver((entries) => {
      entries.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } });
    }, { threshold: .12 });
    els.forEach((el) => io.observe(el));
  }

  /* ---------- 5) Botones magnéticos ---------- */
  function magnetic() {
    if (reduced) return;
    $$('.magnetic').forEach((btn) => {
      const strength = 18;
      btn.addEventListener('mousemove', (e) => {
        const r = btn.getBoundingClientRect();
        const x = e.clientX - r.left - r.width / 2;
        const y = e.clientY - r.top - r.height / 2;
        btn.style.transform = `translate(${(x / r.width) * strength}px, ${(y / r.height) * strength}px)`;
      });
      btn.addEventListener('mouseleave', () => { btn.style.transform = ''; });
    });
  }

  /* ---------- 6) Hover image reveal (spotlight) ---------- */
  function hoverReveal() {
    $$('.card.hover-reveal').forEach((card) => {
      card.addEventListener('mousemove', (e) => {
        const r = card.getBoundingClientRect();
        card.style.setProperty('--x', ((e.clientX - r.left) / r.width * 100) + '%');
        card.style.setProperty('--y', ((e.clientY - r.top) / r.height * 100) + '%');
      });
    });
  }

  /* ---------- 7) Carrusel guiado por scroll ---------- */
  function scrollCarousel() {
    const wrap = $('#scrollCarousel');
    const track = $('#carouselTrack');
    if (!wrap || !track) return;
    if (reduced) return; // sin movimiento: lista normal

    let max = 0;
    function measure() {
      max = Math.max(0, track.scrollWidth - window.innerWidth + 32);
    }
    function onScroll() {
      const rect = wrap.getBoundingClientRect();
      const total = wrap.offsetHeight - window.innerHeight;
      const progress = total > 0 ? Math.min(1, Math.max(0, -rect.top / total)) : 0;
      track.style.transform = `translate3d(${-(progress * max)}px,0,0)`;
    }
    function relayout() { measure(); onScroll(); }
    addEventListener('scroll', onScroll, { passive: true });
    addEventListener('resize', relayout);
    // re-medir cuando cargan las imágenes
    $$('#carouselTrack img').forEach((img) => {
      if (!img.complete) img.addEventListener('load', relayout, { once: true });
    });
    relayout();
  }

  /* ---------- 8) Fly to cart ---------- */
  let cartCount = 0;
  function flyToCart() {
    const target = $('#cartTarget');
    if (!target) return;

    $$('.add-cart').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        const glyph = btn.dataset.fly || '✨';
        const startRect = btn.getBoundingClientRect();
        const endRect = target.getBoundingClientRect();

        const clone = document.createElement('div');
        clone.className = 'fly-clone';
        clone.textContent = glyph;
        clone.style.left = (startRect.left + startRect.width / 2) + 'px';
        clone.style.top = (startRect.top + startRect.height / 2) + 'px';
        document.body.appendChild(clone);

        const dx = (endRect.left + endRect.width / 2) - (startRect.left + startRect.width / 2);
        const dy = (endRect.top + endRect.height / 2) - (startRect.top + startRect.height / 2);

        if (reduced || !clone.animate) {
          clone.remove(); bump(); return;
        }
        const anim = clone.animate([
          { transform: 'translate(-50%,-50%) scale(1)', opacity: 1, offset: 0 },
          { transform: `translate(calc(-50% + ${dx * .5}px), calc(-50% + ${dy * .5 - 60}px)) scale(1.2)`, opacity: .95, offset: .5 },
          { transform: `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px)) scale(.3)`, opacity: .2, offset: 1 },
        ], { duration: 750, easing: 'cubic-bezier(.2,.8,.2,1)' });

        anim.onfinish = () => { clone.remove(); bump(); };

        // el botón sigue su acción normal (enlace/CTA)
      });
    });

    function bump() {
      cartCount++;
      const c = $('#cartCount');
      if (c) c.textContent = cartCount;
      target.classList.remove('bump');
      void target.offsetWidth;
      target.classList.add('bump');
      setTimeout(() => target.classList.remove('bump'), 250);
    }

    // invitar café -> correo
    const coffee = $('#coffeeBtn');
    if (coffee) coffee.addEventListener('click', () => {
      // abrir cliente de correo para invitarme a un café
      const subject = encodeURIComponent('☕ Invitación a una taza de café · Sysrest');
      const body = encodeURIComponent('¡Hola Agdala! Quería invitarte a una taza de café. Gracias por Sysrest.\n\n');
      window.location.href = `mailto:agdala.sv@gmail.com?subject=${subject}&body=${body}`;
    });
  }

  /* ---------- nav shadow + sticky ---------- */
  function navScroll() {
    const nav = $('#nav');
    if (!nav) return;
    const onScroll = () => { nav.style.boxShadow = scrollY > 8 ? '0 6px 24px rgba(15,23,42,.08)' : 'none'; };
    addEventListener('scroll', onScroll, { passive: true });
    onScroll();
  }

  /* ---------- video demo (dentro del hero) ---------- */
  function heroVideo() {
    const v = $('.hero-video-inline');
    if (!v) return;
    const p = v.play();
    if (p && p.catch) p.catch(() => {});
  }

  document.addEventListener('DOMContentLoaded', () => {
    particles();
    splitHero();
    splitText();
    reveal();
    odometer();
    magnetic();
    hoverReveal();
    scrollCarousel();
    flyToCart();
    navScroll();
    heroVideo();
  });
})();
