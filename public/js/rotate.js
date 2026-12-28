const CLICK_STEP_TENTHS = 1; // 0.1°
const HOLD_DELAY_MS = 240;
const STEP_INTERVAL_MS = 40; // 25 steps/sec -> 2.5°, 5°, 12.5°, 25° per second

// Step sizes in tenths of a degree, ramped by elapsed hold duration
const RAMP_TIERS = [
  { afterMs: 0, stepTenths: 1 },    // 0.1°
  { afterMs: 600, stepTenths: 2 },  // 0.2°
  { afterMs: 1300, stepTenths: 5 }, // 0.5°
  { afterMs: 2100, stepTenths: 10 }, // 1.0°
];

export function normalizeTenths(tenths) {
  let t = ((Math.round(tenths) + 1800) % 3600 + 3600) % 3600 - 1800;
  if (t === -1800) t = 1800;
  return t;
}

export function stepAngleTenths(currentTenths, direction, stepTenths) {
  const next =
    direction > 0
      ? Math.floor(currentTenths / stepTenths) * stepTenths + stepTenths
      : Math.ceil(currentTenths / stepTenths) * stepTenths - stepTenths;
  return normalizeTenths(next);
}

export function formatAngleTenths(tenths) {
  const sign = tenths > 0 ? '+' : '';
  return `Rotation: ${sign}${(tenths / 10).toFixed(1)}°`;
}

function getStepTenthsForHold(heldMs) {
  let stepTenths = RAMP_TIERS[0].stepTenths;
  for (const tier of RAMP_TIERS) {
    if (heldMs >= tier.afterMs) {
      stepTenths = tier.stepTenths;
    }
  }
  return stepTenths;
}

export function bindRotateButton(button, direction, { canRotate, onStep, onHoldEnd }) {
  let activePointerId = null;
  let holdTimeout = null;
  let rafId = null;
  let holdStartTime = 0;
  let lastFrameTime = 0;
  let accumMs = 0;
  let didHold = false;

  function stopRotate(commitClick) {
    if (activePointerId === null) return;

    const shouldClick = commitClick && !didHold;
    activePointerId = null;

    if (holdTimeout !== null) {
      clearTimeout(holdTimeout);
      holdTimeout = null;
    }
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
      onHoldEnd();
    }

    if (shouldClick && canRotate()) {
      onStep(direction, CLICK_STEP_TENTHS, false);
    }
  }

  button.addEventListener('contextmenu', (e) => {
    e.preventDefault();
  });

  button.addEventListener('pointerdown', (e) => {
    if (button.disabled || !canRotate()) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (activePointerId !== null) return;

    e.preventDefault();
    activePointerId = e.pointerId;
    didHold = false;
    button.setPointerCapture(e.pointerId);

    holdTimeout = setTimeout(() => {
      holdTimeout = null;
      if (activePointerId === null || !canRotate()) return;

      didHold = true;
      holdStartTime = performance.now();
      lastFrameTime = holdStartTime;
      accumMs = 0;

      onStep(direction, RAMP_TIERS[0].stepTenths, true);

      const tick = (now) => {
        if (!canRotate()) {
          stopRotate(false);
          return;
        }
        const dtMs = Math.min(100, Math.max(0, now - lastFrameTime));
        lastFrameTime = now;
        accumMs += dtMs;

        const stepTenths = getStepTenthsForHold(now - holdStartTime);
        while (accumMs >= STEP_INTERVAL_MS) {
          accumMs -= STEP_INTERVAL_MS;
          onStep(direction, stepTenths, true);
        }

        rafId = requestAnimationFrame(tick);
      };

      rafId = requestAnimationFrame(tick);
    }, HOLD_DELAY_MS);
  });

  button.addEventListener('pointerup', (e) => {
    if (e.pointerId === activePointerId) {
      stopRotate(true);
    }
  });

  button.addEventListener('pointercancel', (e) => {
    if (e.pointerId === activePointerId) {
      stopRotate(false);
    }
  });

  button.addEventListener('lostpointercapture', (e) => {
    if (e.pointerId === activePointerId) {
      stopRotate(false);
    }
  });

  button.addEventListener('keydown', (e) => {
    if ((e.key === 'Enter' || e.key === ' ') && !button.disabled && canRotate()) {
      e.preventDefault();
      onStep(direction, CLICK_STEP_TENTHS, false);
    }
  });
}