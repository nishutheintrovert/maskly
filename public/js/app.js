import { OUTLINE_PAD_RATIO, fetchMasksManifest, loadMaskEntry } from './masks.js';
import { bindRotateButton, formatAngleTenths, stepAngleTenths } from './rotate.js';
import { exportCroppedPng } from './export.js';

const MIN_ZOOM = 0.02;
const MAX_ZOOM = 60;

const stage = document.getElementById('stage');
const canvas = document.getElementById('canvas');
const ctx = canvas.getContext('2d');
const maskSelect = document.getElementById('maskSelect');
const uploadCenter = document.getElementById('uploadCenter');
const uploadMainBtn = document.getElementById('uploadMainBtn');
const changePhotoBtn = document.getElementById('changePhotoBtn');
const rotLeftBtn = document.getElementById('rotLeftBtn');
const rotRightBtn = document.getElementById('rotRightBtn');
const resetBtn = document.getElementById('resetBtn');
const exportBtn = document.getElementById('exportBtn');
const fileInput = document.getElementById('fileInput');
const dropOverlay = document.getElementById('dropOverlay');
const toastEl = document.getElementById('toast');

const bufferCanvas = document.createElement('canvas');
const bctx = bufferCanvas.getContext('2d');

let checkerPattern = null;
let masksList = [];
let maskState = null; // { name, slug, svgEl, vb, aspect, previewImg, outlineImg }
let photo = null;     // { img, name, objectUrl }

// Transform normalized to maskScreenW so window resizing preserves framing
const state = {
  nx: 0,
  ny: 0,
  zoom: 1,
  angleTenths: 0,
};

let view = {
  cw: 0,
  ch: 0,
  dpr: 1,
  maskLeft: 0,
  maskTop: 0,
  maskW: 0,
  maskH: 0,
};

let renderPending = false;
let toastTimer = null;
let dragDepth = 0;

function createCheckerPattern() {
  const tile = document.createElement('canvas');
  tile.width = 20;
  tile.height = 20;
  const tctx = tile.getContext('2d');
  tctx.fillStyle = '#20242c';
  tctx.fillRect(0, 0, 20, 20);
  tctx.fillStyle = '#292f3a';
  tctx.fillRect(0, 0, 10, 10);
  tctx.fillRect(10, 10, 10, 10);
  return ctx.createPattern(tile, 'repeat');
}

function showToast(message, autoHide = true) {
  clearTimeout(toastTimer);
  toastEl.textContent = message;
  toastEl.classList.add('visible');
  if (autoHide) {
    toastTimer = setTimeout(() => {
      toastEl.classList.remove('visible');
    }, 1250);
  }
}

function scheduleToastHide(delay = 900) {
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toastEl.classList.remove('visible');
  }, delay);
}

function updateControlsState() {
  const ready = Boolean(photo && maskState);
  rotLeftBtn.disabled = !ready;
  rotRightBtn.disabled = !ready;
  resetBtn.disabled = !ready;
  exportBtn.disabled = !ready;

  if (photo) {
    uploadCenter.classList.add('hidden');
    changePhotoBtn.style.display = 'inline-flex';
    canvas.classList.remove('empty');
  } else {
    uploadCenter.classList.remove('hidden');
    changePhotoBtn.style.display = 'none';
    canvas.classList.add('empty');
  }
}

function computeLayout() {
  const rect = stage.getBoundingClientRect();
  const cw = Math.max(1, Math.floor(rect.width));
  const ch = Math.max(1, Math.floor(rect.height));
  const dpr = Math.min(window.devicePixelRatio || 1, 2);

  if (canvas.width !== Math.round(cw * dpr) || canvas.height !== Math.round(ch * dpr)) {
    canvas.width = Math.round(cw * dpr);
    canvas.height = Math.round(ch * dpr);
    bufferCanvas.width = canvas.width;
    bufferCanvas.height = canvas.height;
    checkerPattern = createCheckerPattern();
  }

  const aspect = maskState ? maskState.aspect : 1;
  const maxW = cw * 0.74;
  const maxH = ch * 0.74;
  let maskW = maxW;
  let maskH = maskW / aspect;
  if (maskH > maxH) {
    maskH = maxH;
    maskW = maskH * aspect;
  }

  view = {
    cw,
    ch,
    dpr,
    maskLeft: (cw - maskW) / 2,
    maskTop: (ch - maskH) / 2,
    maskW,
    maskH,
  };
}

function resetTransform() {
  if (!photo || !maskState) return;
  const imgAspect = photo.img.naturalWidth / photo.img.naturalHeight;
  const coverByW = 1;
  const coverByH = imgAspect / maskState.aspect;
  state.zoom = Math.max(coverByW, coverByH);
  state.nx = 0;
  state.ny = 0;
  state.angleTenths = 0;
  requestRender();
}

function requestRender() {
  if (renderPending) return;
  renderPending = true;
  requestAnimationFrame(() => {
    renderPending = false;
    render();
  });
}

function drawPhotoTransformed(targetCtx) {
  const { cw, ch, maskW } = view;
  const img = photo.img;
  const S = (state.zoom * maskW) / img.naturalWidth;
  const drawW = img.naturalWidth * S;
  const drawH = img.naturalHeight * S;
  const cx = cw / 2 + state.nx * maskW;
  const cy = ch / 2 + state.ny * maskW;

  targetCtx.save();
  targetCtx.translate(cx, cy);
  targetCtx.rotate(((state.angleTenths / 10) * Math.PI) / 180);
  targetCtx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
  targetCtx.restore();
}

function render() {
  const { cw, ch, dpr, maskLeft, maskTop, maskW, maskH } = view;

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, cw, ch);
  ctx.fillStyle = '#111317';
  ctx.fillRect(0, 0, cw, ch);

  if (!maskState) return;

  // 1. Subtle checkerboard inside the mask silhouette
  bctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  bctx.clearRect(0, 0, cw, ch);
  bctx.globalCompositeOperation = 'source-over';
  bctx.fillStyle = checkerPattern || '#242933';
  bctx.fillRect(maskLeft, maskTop, maskW, maskH);
  bctx.globalCompositeOperation = 'destination-in';
  bctx.drawImage(maskState.previewImg, maskLeft, maskTop, maskW, maskH);
  ctx.drawImage(bufferCanvas, 0, 0, cw, ch);

  if (photo) {
    // 2. Dimmed full photo behind mask so cropped-out areas stay visible
    ctx.save();
    ctx.globalAlpha = 0.28;
    drawPhotoTransformed(ctx);
    ctx.restore();

    // 3. Full-opacity photo clipped inside the mask
    bctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    bctx.clearRect(0, 0, cw, ch);
    bctx.globalCompositeOperation = 'source-over';
    drawPhotoTransformed(bctx);
    bctx.globalCompositeOperation = 'destination-in';
    bctx.drawImage(maskState.previewImg, maskLeft, maskTop, maskW, maskH);
    ctx.drawImage(bufferCanvas, 0, 0, cw, ch);
  }

  // 4. Crisp outline around the mask edge
  const padW = maskW * OUTLINE_PAD_RATIO;
  const padH = maskH * OUTLINE_PAD_RATIO;
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.75)';
  ctx.shadowBlur = 3;
  ctx.drawImage(
    maskState.outlineImg,
    maskLeft - padW,
    maskTop - padH,
    maskW + padW * 2,
    maskH + padH * 2
  );
  ctx.restore();
}

async function selectMask(entry) {
  maskState = await loadMaskEntry(entry);
  computeLayout();
  updateControlsState();
  requestRender();
}

async function initMasks() {
  try {
    masksList = await fetchMasksManifest();
    maskSelect.innerHTML = '';

    if (masksList.length === 0) {
      maskSelect.innerHTML = '<option value="">No masks found</option>';
      maskSelect.disabled = true;
      showToast('No SVG masks in /masks/', false);
      return;
    }

    masksList.forEach((m, idx) => {
      const opt = document.createElement('option');
      opt.value = String(idx);
      opt.textContent = m.name;
      maskSelect.appendChild(opt);
    });

    maskSelect.disabled = false;
    await selectMask(masksList[0]);
  } catch (err) {
    console.error(err);
    maskSelect.innerHTML = '<option value="">Failed to load masks</option>';
    maskSelect.disabled = true;
    showToast('Could not load masks/manifest.json', false);
  }
}

function loadPhotoFile(file) {
  if (!file || !file.type.startsWith('image/')) {
    showToast('Please select an image file');
    return;
  }

  const objectUrl = URL.createObjectURL(file);
  const img = new Image();
  img.onload = () => {
    if (photo && photo.objectUrl) {
      URL.revokeObjectURL(photo.objectUrl);
    }
    const baseName = (file.name || 'image').replace(/\.[^.]+$/, '');
    photo = { img, name: baseName, objectUrl };
    resetTransform();
    updateControlsState();
  };
  img.onerror = () => {
    URL.revokeObjectURL(objectUrl);
    showToast('Could not read that image');
  };
  img.src = objectUrl;
}

// ---- Pan & Zoom Interactions ----

function applyZoomAtPoint(factor, clientX, clientY) {
  if (!photo || !maskState) return;
  const nextZoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, state.zoom * factor));
  const actualFactor = nextZoom / state.zoom;
  if (actualFactor === 1) return;

  const rect = canvas.getBoundingClientRect();
  const ax = clientX - rect.left - view.cw / 2;
  const ay = clientY - rect.top - view.ch / 2;

  const ox = state.nx * view.maskW;
  const oy = state.ny * view.maskW;

  const newOx = ax - (ax - ox) * actualFactor;
  const newOy = ay - (ay - oy) * actualFactor;

  state.nx = newOx / view.maskW;
  state.ny = newOy / view.maskW;
  state.zoom = nextZoom;
  requestRender();
}

const activePointers = new Map();
let lastPinchDist = null;
let lastPinchMid = null;

function getPinchMetrics() {
  const pts = Array.from(activePointers.values());
  const dx = pts[1].x - pts[0].x;
  const dy = pts[1].y - pts[0].y;
  return {
    dist: Math.hypot(dx, dy),
    midX: (pts[0].x + pts[1].x) / 2,
    midY: (pts[0].y + pts[1].y) / 2,
  };
}

canvas.addEventListener('pointerdown', (e) => {
  if (!photo || !maskState) return;
  if (e.pointerType === 'mouse' && e.button !== 0) return;

  canvas.setPointerCapture(e.pointerId);
  activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

  if (activePointers.size === 1) {
    canvas.classList.add('dragging');
    lastPinchDist = null;
    lastPinchMid = null;
  } else if (activePointers.size === 2) {
    const m = getPinchMetrics();
    lastPinchDist = m.dist;
    lastPinchMid = { x: m.midX, y: m.midY };
  }
});

canvas.addEventListener('pointermove', (e) => {
  if (!activePointers.has(e.pointerId) || !photo || !maskState) return;

  const prev = activePointers.get(e.pointerId);
  activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

  if (activePointers.size === 1) {
    const dx = e.clientX - prev.x;
    const dy = e.clientY - prev.y;
    state.nx += dx / view.maskW;
    state.ny += dy / view.maskW;
    requestRender();
  } else if (activePointers.size === 2) {
    const m = getPinchMetrics();
    if (lastPinchMid) {
      state.nx += (m.midX - lastPinchMid.x) / view.maskW;
      state.ny += (m.midY - lastPinchMid.y) / view.maskW;
    }
    if (lastPinchDist && lastPinchDist > 4 && m.dist > 4) {
      applyZoomAtPoint(m.dist / lastPinchDist, m.midX, m.midY);
    } else {
      requestRender();
    }
    lastPinchDist = m.dist;
    lastPinchMid = { x: m.midX, y: m.midY };
  }
});

function endPointer(e) {
  if (!activePointers.has(e.pointerId)) return;
  activePointers.delete(e.pointerId);
  if (activePointers.size < 2) {
    lastPinchDist = null;
    lastPinchMid = null;
  }
  if (activePointers.size === 0) {
    canvas.classList.remove('dragging');
  }
}

canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', endPointer);
canvas.addEventListener('lostpointercapture', endPointer);

canvas.addEventListener(
  'wheel',
  (e) => {
    if (!photo || !maskState) return;
    e.preventDefault();

    let dy = e.deltaY;
    if (e.deltaMode === 1) dy *= 16;
    else if (e.deltaMode === 2) dy *= 400;

    const sensitivity = e.ctrlKey ? 0.01 : 0.0018;
    const clamped = Math.max(-220, Math.min(220, dy));
    const factor = Math.exp(-clamped * sensitivity);
    applyZoomAtPoint(factor, e.clientX, e.clientY);
  },
  { passive: false }
);

// ---- Rotation Controls ----

const rotateCallbacks = {
  canRotate: () => Boolean(photo && maskState),
  onStep: (direction, stepTenths, keepToastOpen) => {
    state.angleTenths = stepAngleTenths(state.angleTenths, direction, stepTenths);
    requestRender();
    showToast(formatAngleTenths(state.angleTenths), !keepToastOpen);
  },
  onHoldEnd: () => scheduleToastHide(1000),
};

bindRotateButton(rotLeftBtn, -1, rotateCallbacks);
bindRotateButton(rotRightBtn, 1, rotateCallbacks);

// ---- Arrow-Key Nudging ----

window.addEventListener('keydown', (e) => {
  if (!photo || !maskState) return;
  const tag = document.activeElement && document.activeElement.tagName;
  if (tag === 'SELECT' || tag === 'INPUT' || tag === 'TEXTAREA') return;

  const stepPx = e.shiftKey ? 10 : 1;
  let dx = 0;
  let dy = 0;

  if (e.key === 'ArrowLeft') dx = -stepPx;
  else if (e.key === 'ArrowRight') dx = stepPx;
  else if (e.key === 'ArrowUp') dy = -stepPx;
  else if (e.key === 'ArrowDown') dy = stepPx;
  else return;

  e.preventDefault();
  state.nx += dx / view.maskW;
  state.ny += dy / view.maskW;
  requestRender();
});

// ---- UI & File Events ----

maskSelect.addEventListener('change', async () => {
  const idx = Number(maskSelect.value);
  maskSelect.blur();
  if (masksList[idx]) {
    try {
      await selectMask(masksList[idx]);
    } catch (err) {
      console.error(err);
      showToast('Failed to load mask');
    }
  }
});

uploadMainBtn.addEventListener('click', () => fileInput.click());
changePhotoBtn.addEventListener('click', () => fileInput.click());

fileInput.addEventListener('change', () => {
  if (fileInput.files && fileInput.files[0]) {
    loadPhotoFile(fileInput.files[0]);
  }
  fileInput.value = '';
});

resetBtn.addEventListener('click', () => {
  resetTransform();
  showToast('Reset');
});

exportBtn.addEventListener('click', async () => {
  if (!photo || !maskState) return;
  exportBtn.disabled = true;
  exportBtn.textContent = 'Exporting…';

  try {
    const result = await exportCroppedPng({ photo, maskState, state });
    if (result.error) {
      showToast(result.error);
    } else {
      showToast(`Exported ${result.width}×${result.height}px`);
    }
  } catch (err) {
    console.error(err);
    showToast('Export failed');
  } finally {
    exportBtn.textContent = 'Export PNG';
    updateControlsState();
  }
});

window.addEventListener('dragenter', (e) => {
  if (!e.dataTransfer || !e.dataTransfer.types.includes('Files')) return;
  e.preventDefault();
  dragDepth++;
  dropOverlay.classList.add('visible');
});

window.addEventListener('dragover', (e) => {
  if (!e.dataTransfer || !e.dataTransfer.types.includes('Files')) return;
  e.preventDefault();
});

window.addEventListener('dragleave', (e) => {
  if (!e.dataTransfer || !e.dataTransfer.types.includes('Files')) return;
  dragDepth = Math.max(0, dragDepth - 1);
  if (dragDepth === 0) dropOverlay.classList.remove('visible');
});

window.addEventListener('drop', (e) => {
  e.preventDefault();
  dragDepth = 0;
  dropOverlay.classList.remove('visible');
  const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
  if (file) loadPhotoFile(file);
});

window.addEventListener('paste', (e) => {
  const items = e.clipboardData && e.clipboardData.items;
  if (!items) return;
  for (const item of items) {
    if (item.type.startsWith('image/')) {
      const file = item.getAsFile();
      if (file) loadPhotoFile(file);
      break;
    }
  }
});

window.addEventListener('resize', () => {
  computeLayout();
  requestRender();
});

// Init
computeLayout();
initMasks();
