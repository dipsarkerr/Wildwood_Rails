/**
 * Handles all player input methods:
 * 1. Mobile touch swipe gestures (left, right, up to jump, down to slide)
 * 2. Large on-screen buttons for left, right, jump, and slide
 * 3. Desktop keyboard shortcuts (Arrow keys / WASD / Space / P) + mouse-drag swipes
 */
export class Controls {
  constructor({ canvas, buttons, onLeft, onRight, onJump, onSlide, onQuickStart, onPauseToggle }) {
    this.canvas = canvas;
    this.buttons = buttons;
    this.onLeft = onLeft;
    this.onRight = onRight;
    this.onJump = onJump;
    this.onSlide = onSlide;
    this.onQuickStart = onQuickStart;
    this.onPauseToggle = onPauseToggle;

    this.swipeThreshold = 26;

    this.bindTouchSwipes();
    this.bindMouseSwipes();
    this.bindOnScreenButtons();
    this.bindKeyboard();
  }

  bindTouchSwipes() {
    let startX = 0;
    let startY = 0;
    let swipeConsumed = false;

    this.canvas.addEventListener(
      'touchstart',
      (event) => {
        if (event.touches.length === 0) return;
        event.preventDefault();
        startX = event.touches[0].clientX;
        startY = event.touches[0].clientY;
        swipeConsumed = false;
      },
      { passive: false }
    );

    this.canvas.addEventListener(
      'touchmove',
      (event) => {
        event.preventDefault();
        if (swipeConsumed || event.touches.length === 0) return;

        const dx = event.touches[0].clientX - startX;
        const dy = event.touches[0].clientY - startY;

        if (Math.max(Math.abs(dx), Math.abs(dy)) >= this.swipeThreshold) {
          swipeConsumed = true;
          this.handleSwipeVector(dx, dy);
        }
      },
      { passive: false }
    );

    this.canvas.addEventListener(
      'touchend',
      (event) => {
        event.preventDefault();
        swipeConsumed = false;
      },
      { passive: false }
    );
  }

  bindMouseSwipes() {
    let dragging = false;
    let swipeConsumed = false;
    let startX = 0;
    let startY = 0;

    this.canvas.addEventListener('mousedown', (event) => {
      dragging = true;
      swipeConsumed = false;
      startX = event.clientX;
      startY = event.clientY;
    });

    window.addEventListener('mousemove', (event) => {
      if (!dragging || swipeConsumed) return;
      const dx = event.clientX - startX;
      const dy = event.clientY - startY;

      if (Math.max(Math.abs(dx), Math.abs(dy)) >= this.swipeThreshold) {
        swipeConsumed = true;
        this.handleSwipeVector(dx, dy);
      }
    });

    window.addEventListener('mouseup', () => {
      dragging = false;
      swipeConsumed = false;
    });
  }

  handleSwipeVector(dx, dy) {
    if (Math.abs(dx) > Math.abs(dy)) {
      if (dx < 0) this.onLeft();
      else this.onRight();
    } else if (dy < 0) {
      this.onJump();
    } else {
      this.onSlide();
    }
  }

  bindOnScreenButtons() {
    const entries = [
      [this.buttons.left, this.onLeft],
      [this.buttons.right, this.onRight],
      [this.buttons.jump, this.onJump],
      [this.buttons.slide, this.onSlide],
    ];

    for (const [button, handler] of entries) {
      if (!button) continue;

      const release = () => button.classList.remove('is-pressed');

      button.addEventListener('pointerdown', (event) => {
        event.preventDefault();
        event.stopPropagation();
        button.classList.add('is-pressed');
        handler();
      });

      button.addEventListener('pointerup', release);
      button.addEventListener('pointercancel', release);
      button.addEventListener('pointerleave', release);
    }
  }

  bindKeyboard() {
    window.addEventListener('keydown', (event) => {
      if (event.repeat) return;

      switch (event.code) {
        case 'ArrowLeft':
        case 'KeyA':
          event.preventDefault();
          this.onLeft();
          break;
        case 'ArrowRight':
        case 'KeyD':
          event.preventDefault();
          this.onRight();
          break;
        case 'ArrowUp':
        case 'KeyW':
        case 'Space':
          event.preventDefault();
          if (this.onQuickStart && this.onQuickStart()) return;
          this.onJump();
          break;
        case 'ArrowDown':
        case 'KeyS':
          event.preventDefault();
          this.onSlide();
          break;
        case 'KeyP':
        case 'Escape':
          if (this.onPauseToggle) this.onPauseToggle();
          break;
        case 'Enter':
          if (this.onQuickStart) this.onQuickStart();
          break;
      }
    });
  }
}
