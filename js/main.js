/**
 * ==========================================================================
 * KAIRU KALA - ARCHITECTURE STUDIO
 * 3D Project Carousel & Single-Page Engine
 * ==========================================================================
 * 
 * Configured for single-page viewport (no scroll) with the custom brand pattern background.
 * Hover effect reveals exclusively the project name.
 */

'use strict';

/**
 * --------------------------------------------------------------------------
 * 1. Project Showcase Configuration
 * --------------------------------------------------------------------------
 */
const PROJECTS_CONFIG = [
  {
    id: "01",
    title: "Sapna Home",
    image: "assets/images/tropical-villa.jpg",
    alt: "Sapna Home - Architectural photography by Kairu Kala"
  },
  {
    id: "02",
    title: "Surathkal Home",
    image: "assets/images/surathkal-home.jpg",
    alt: "Surathkal Home - Architectural photography by Kairu Kala"
  },
  {
    id: "03",
    title: "The Lily Pad",
    image: "assets/images/maroon-residence.jpg",
    alt: "The Lily Pad - Architectural photography by Kairu Kala"
  },
  {
    id: "04",
    title: "Cold Love Studio",
    image: "assets/images/icecream-studio.jpg",
    alt: "Cold Love Studio - Architectural photography by Kairu Kala"
  },
  {
    id: "05",
    title: "CBE Office",
    image: "assets/images/staircase-house.jpg",
    alt: "CBE Office - Architectural photography by Kairu Kala"
  },
  {
    id: "06",
    title: "Ashirvadh Home",
    image: "assets/images/ashirvadh-home.jpg",
    alt: "Ashirvadh Home - Architectural photography by Kairu Kala"
  }
];

/**
 * --------------------------------------------------------------------------
 * 2. 3D Perspective Carousel Engine
 * --------------------------------------------------------------------------
 */
class Perspective3DCarousel {
  constructor(containerElement, projects) {
    this.container = containerElement;
    this.projects = projects;
    this.total = projects.length;
    this.currentIndex = 0;
    this.cards = [];
    this.dots = [];
    
    // Interaction tracking state
    this.isDragging = false;
    this.startX = 0;
    this.currentTranslateX = 0;
    this.dragThreshold = 40;
    this.hasMovedSignificantly = false;

    // Trackpad / wheel swipe state
    this.wheelAccumX = 0;
    this.wheelThreshold = 60;     // px of horizontal scroll to trigger a slide
    this.wheelCooldown = false;   // prevents rapid multi-slide skipping

    // Elements
    this.stage = this.container.querySelector('.carousel-stage');
    this.track = this.container.querySelector('.carousel-track');
    this.btnPrev = this.container.querySelector('.carousel-nav-btn.prev');
    this.btnNext = this.container.querySelector('.carousel-nav-btn.next');
    this.counterCurrent = this.container.querySelector('.carousel-counter-current');
    this.counterTotal = this.container.querySelector('.carousel-counter-total');
    this.paginationContainer = this.container.querySelector('.carousel-pagination');
    this.ambientBackdrop = document.querySelector('.ambient-backdrop-image');

    this.init();
  }

  init() {
    this.buildCards();
    this.buildPagination();
    this.updateCounterTotal();
    this.updateCardsPosition();
    this.bindEvents();
    this.updateAmbientBackdrop();
  }

  buildCards() {
    this.track.innerHTML = '';
    this.cards = [];

    this.projects.forEach((proj, idx) => {
      const card = document.createElement('article');
      card.className = 'carousel-card';
      card.dataset.index = idx;
      card.setAttribute('role', 'group');
      card.setAttribute('aria-roledescription', 'slide');
      card.setAttribute('aria-label', `${idx + 1} of ${this.total}: ${proj.title}`);
      card.tabIndex = 0;

      // Card markup: ONLY project title is shown on hover, no inner frame/border
      card.innerHTML = `
        <div class="card-media-wrapper">
          <img 
            src="${proj.image}" 
            alt="${proj.alt}" 
            class="card-image" 
            loading="${idx === 0 ? 'eager' : 'lazy'}" 
            decoding="async"
          />
          <div class="card-overlay">
            <h3 class="card-title">${proj.title}</h3>
          </div>
        </div>
      `;

      // Direct card click interaction
      card.addEventListener('click', (e) => {
        if (this.hasMovedSignificantly) {
          e.preventDefault();
          return;
        }
        if (this.currentIndex !== idx) {
          e.preventDefault();
          this.goTo(idx);
        }
      });

      this.track.appendChild(card);
      this.cards.push(card);
    });
  }

  buildPagination() {
    if (!this.paginationContainer) return;
    this.paginationContainer.innerHTML = '';
    this.dots = [];

    this.projects.forEach((proj, idx) => {
      const dot = document.createElement('button');
      dot.className = `pagination-dot ${idx === 0 ? 'is-active' : ''}`;
      dot.setAttribute('type', 'button');
      dot.setAttribute('aria-label', `Navigate to ${proj.title}`);
      
      dot.addEventListener('click', () => {
        this.goTo(idx);
      });

      this.paginationContainer.appendChild(dot);
      this.dots.push(dot);
    });
  }

  updateCounterTotal() {
    if (this.counterTotal) {
      this.counterTotal.textContent = String(this.total).padStart(2, '0');
    }
  }

  updateCounterCurrent() {
    if (this.counterCurrent) {
      this.counterCurrent.textContent = String(this.currentIndex + 1).padStart(2, '0');
    }
  }

  updateCardsPosition() {
    const total = this.total;
    const current = this.currentIndex;

    this.cards.forEach((card, idx) => {
      let diff = idx - current;
      if (diff > total / 2) diff -= total;
      if (diff < -total / 2) diff += total;

      card.classList.remove('is-active', 'is-prev-1', 'is-next-1', 'is-prev-2', 'is-next-2', 'is-hidden');

      if (diff === 0) {
        card.classList.add('is-active');
        card.setAttribute('aria-hidden', 'false');
      } else if (diff === -1) {
        card.classList.add('is-prev-1');
        card.setAttribute('aria-hidden', 'false');
      } else if (diff === 1) {
        card.classList.add('is-next-1');
        card.setAttribute('aria-hidden', 'false');
      } else if (diff === -2) {
        card.classList.add('is-prev-2');
        card.setAttribute('aria-hidden', 'false');
      } else if (diff === 2) {
        card.classList.add('is-next-2');
        card.setAttribute('aria-hidden', 'false');
      } else {
        card.classList.add('is-hidden');
        card.setAttribute('aria-hidden', 'true');
      }
    });

    this.dots.forEach((dot, idx) => {
      if (idx === current) {
        dot.classList.add('is-active');
        dot.setAttribute('aria-current', 'true');
      } else {
        dot.classList.remove('is-active');
        dot.removeAttribute('aria-current');
      }
    });

    this.updateCounterCurrent();
    this.updateAmbientBackdrop();
  }

  updateAmbientBackdrop() {
    if (!this.ambientBackdrop || !this.projects[this.currentIndex]) return;
    const activeProject = this.projects[this.currentIndex];
    this.ambientBackdrop.style.opacity = '0.04';
    
    setTimeout(() => {
      this.ambientBackdrop.src = activeProject.image;
      this.ambientBackdrop.alt = activeProject.title;
      this.ambientBackdrop.style.opacity = '0.14';
    }, 250);
  }

  next() {
    this.currentIndex = (this.currentIndex + 1) % this.total;
    this.updateCardsPosition();
  }

  prev() {
    this.currentIndex = (this.currentIndex - 1 + this.total) % this.total;
    this.updateCardsPosition();
  }

  goTo(index) {
    if (index >= 0 && index < this.total && index !== this.currentIndex) {
      this.currentIndex = index;
      this.updateCardsPosition();
    }
  }

  bindEvents() {
    if (this.btnNext) this.btnNext.addEventListener('click', () => this.next());
    if (this.btnPrev) this.btnPrev.addEventListener('click', () => this.prev());

    window.addEventListener('keydown', (e) => {
      if (['INPUT', 'TEXTAREA'].includes(document.activeElement.tagName)) return;
      if (e.key === 'ArrowRight') this.next();
      else if (e.key === 'ArrowLeft') this.prev();
    });

    this.stage.addEventListener('mousedown', (e) => this.handleDragStart(e.clientX));
    window.addEventListener('mousemove', (e) => {
      if (this.isDragging) this.handleDragMove(e.clientX);
    });
    window.addEventListener('mouseup', () => {
      if (this.isDragging) this.handleDragEnd();
    });

    this.stage.addEventListener('touchstart', (e) => {
      if (e.touches.length === 1) this.handleDragStart(e.touches[0].clientX);
    }, { passive: true });

    this.stage.addEventListener('touchmove', (e) => {
      if (this.isDragging && e.touches.length === 1) this.handleDragMove(e.touches[0].clientX);
    }, { passive: true });

    this.stage.addEventListener('touchend', () => {
      if (this.isDragging) this.handleDragEnd();
    });

    // Trackpad horizontal swipe via wheel event
    this.stage.addEventListener('wheel', (e) => {
      // Only handle predominantly horizontal scrolls (touchpad two-finger swipe)
      if (Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return;

      e.preventDefault();

      if (this.wheelCooldown) return;

      this.wheelAccumX += e.deltaX;

      if (Math.abs(this.wheelAccumX) >= this.wheelThreshold) {
        if (this.wheelAccumX > 0) {
          this.next();
        } else {
          this.prev();
        }
        this.wheelAccumX = 0;
        this.wheelCooldown = true;
        setTimeout(() => {
          this.wheelCooldown = false;
        }, 600); // 600 ms cooldown between slides
      }
    }, { passive: false });

    let resizeTimer;
    window.addEventListener('resize', () => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => this.updateCardsPosition(), 120);
    });
  }

  handleDragStart(clientX) {
    this.isDragging = true;
    this.startX = clientX;
    this.currentTranslateX = 0;
    this.hasMovedSignificantly = false;
    this.stage.classList.add('is-dragging');
  }

  handleDragMove(clientX) {
    if (!this.isDragging) return;
    const diffX = clientX - this.startX;
    this.currentTranslateX = diffX;
    if (Math.abs(diffX) > 8) this.hasMovedSignificantly = true;
  }

  handleDragEnd() {
    this.isDragging = false;
    this.stage.classList.remove('is-dragging');

    if (this.currentTranslateX < -this.dragThreshold) this.next();
    else if (this.currentTranslateX > this.dragThreshold) this.prev();

    this.currentTranslateX = 0;
    setTimeout(() => { this.hasMovedSignificantly = false; }, 50);
  }
}

/**
 * --------------------------------------------------------------------------
 * 3. Hero Brand Sequence (Center-to-Header Logo & Text Animation)
 * --------------------------------------------------------------------------
 * Sequence:
 * 1. Animation occurs on the same page as the carousel (no separate curtain).
 * 2. Brand lockup begins in the center of the screen.
 * 3. Before going to the top, the logo and text animation happens in the center:
 *    a. Emblem blooms smoothly in the center with soft focus to crisp resolution.
 *    b. Emblem smoothly glides left while "KAIRU KALA" reveals gracefully beside it.
 *    c. The complete lockup holds calmly centered in the page.
 * 4. Once complete in the center, the brand lockup smoothly glides to the top.
 * 5. As the brand reaches the top, the 3D perspective carousel effect and dock bloom into view.
 */
function initHeroBrandSequence() {
  const brand = document.getElementById('studio-brand');
  const logoFrame = document.getElementById('studio-logo-frame');
  const textBlock = document.getElementById('studio-text-block');
  const brandLink = document.getElementById('studio-brand-link');
  if (!brand || !logoFrame || !textBlock) return;

  const urlParams = new URLSearchParams(window.location.search);
  const forceIntro = urlParams.get('intro') === '1' || urlParams.get('replay') === '1';

  // Respect reduced motion unless forced or allow-motion class is present
  const prefersReduced = !forceIntro &&
    !document.body.classList.contains('allow-motion') &&
    window.matchMedia &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  if (prefersReduced) {
    settleBrandSequence();
    return;
  }

  let isRunning = false;
  let isSettled = false;
  let stageTimeouts = [];

  function clearAllTimeouts() {
    stageTimeouts.forEach(t => clearTimeout(t));
    stageTimeouts = [];
  }

  function getElementPageTop(el) {
    let top = 0;
    let curr = el;
    while (curr) {
      top += curr.offsetTop;
      curr = curr.offsetParent;
    }
    return top;
  }

  function calculateGeometry() {
    // Non-destructive measurement: offsetTop/offsetHeight are immune to CSS transforms
    const naturalTop = getElementPageTop(brand);
    const naturalHeight = brand.offsetHeight || 90;
    const naturalCenterY = naturalTop + (naturalHeight / 2);
    const viewportCenterY = window.innerHeight / 2;
    const targetCenterY = Math.round(viewportCenterY - naturalCenterY);

    const linkElem = brandLink || brand;
    const gap = parseFloat(window.getComputedStyle(linkElem).gap) || 20;
    const textWidth = textBlock.offsetWidth || 280;
    const emblemShiftX = Math.round((textWidth + gap) / 2);
    const scale = window.innerWidth < 640 ? '1.08' : '1.14';

    document.documentElement.style.setProperty('--intro-center-y', `${targetCenterY}px`);
    document.documentElement.style.setProperty('--emblem-shift-x', `${emblemShiftX}px`);
    document.documentElement.style.setProperty('--intro-scale', scale);

    brand.style.setProperty('--intro-center-y', `${targetCenterY}px`);
    brand.style.setProperty('--emblem-shift-x', `${emblemShiftX}px`);
    brand.style.setProperty('--intro-scale', scale);

    return { targetCenterY, emblemShiftX };
  }

  function settleBrandSequence() {
    clearAllTimeouts();
    isSettled = true;
    isRunning = false;

    document.body.classList.remove(
      'brand-intro-running',
      'stage-emblem-in',
      'stage-lockup-reveal',
      'stage-glide-top',
      'stage-showcase-in'
    );
    document.body.classList.add('brand-intro-settled');

    brand.style.removeProperty('--intro-center-y');
    brand.style.removeProperty('--emblem-shift-x');
    brand.style.removeProperty('--intro-scale');
    document.documentElement.style.removeProperty('--intro-center-y');
    document.documentElement.style.removeProperty('--emblem-shift-x');
    document.documentElement.style.removeProperty('--intro-scale');
  }

  function runSequence() {
    clearAllTimeouts();
    isSettled = false;
    isRunning = true;

    // Calculate center offset and emblem horizontal center alignment
    calculateGeometry();

    // Start intro sequence in the center
    document.body.classList.remove('brand-intro-settled');
    document.body.classList.add('brand-intro-running');

    // Step 1 (T=80ms): Emblem blooms into the exact center of the page
    stageTimeouts.push(setTimeout(() => {
      if (!isRunning) return;
      document.body.classList.add('stage-emblem-in');
    }, 80));

    // Step 2 (T=1000ms): While in the center, emblem glides left & "KAIRU KALA" reveals beside it
    stageTimeouts.push(setTimeout(() => {
      if (!isRunning) return;
      document.body.classList.add('stage-lockup-reveal');
    }, 1000));

    // Step 3 (T=2500ms): After resting centered, lockup smoothly glides up to the top header position
    stageTimeouts.push(setTimeout(() => {
      if (!isRunning) return;
      document.body.classList.add('stage-glide-top');
    }, 2500));

    // Step 4 (T=3050ms): Carousel and footer bloom into view as brand reaches top
    stageTimeouts.push(setTimeout(() => {
      if (!isRunning) return;
      document.body.classList.add('stage-showcase-in');
    }, 3050));

    // Step 5 (T=4250ms): Sequence completed, cleanly transition to settled state
    stageTimeouts.push(setTimeout(() => {
      if (!isRunning) return;
      settleBrandSequence();
    }, 4250));
  }

  // Run immediately so user does not wait on font network latency
  runSequence();

  // Refine geometry once fonts load (in case font metrics shift text width slightly)
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(() => {
      if (isRunning) {
        calculateGeometry();
      }
    });
  }

  // Recalculate on window resize
  window.addEventListener('resize', () => {
    if (isRunning) {
      calculateGeometry();
    }
  }, { passive: true });

  // Polite skip: Esc/Space skips directly to carousel display
  window.addEventListener('keydown', (e) => {
    if (isRunning && (e.key === 'Escape' || e.key === ' ' || e.key === 'Enter')) {
      settleBrandSequence();
    }
  });

  // Replay handler: clicking header brand lockup replays the animation smoothly
  if (brandLink) {
    brandLink.addEventListener('click', (e) => {
      if (isSettled) {
        e.preventDefault();
        window.replayHeroSequence();
      }
    });
  }

  window.replayHeroSequence = function() {
    settleBrandSequence();
    void brand.offsetHeight;
    runSequence();
  };
  window.replayLandingEntrance = window.replayHeroSequence;
}

/**
 * --------------------------------------------------------------------------
 * 4. Lifecycle Initialization
 * --------------------------------------------------------------------------
 */
function initStudioApp() {
  initHeroBrandSequence();

  const yearElement = document.getElementById('current-year');
  if (yearElement) {
    yearElement.textContent = new Date().getFullYear();
  }

  const carouselElement = document.querySelector('.carousel-section');
  if (carouselElement && !window.studioCarousel) {
    window.studioCarousel = new Perspective3DCarousel(carouselElement, PROJECTS_CONFIG);
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initStudioApp);
} else {
  initStudioApp();
}

