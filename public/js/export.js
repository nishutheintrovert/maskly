import { loadImageFromSvgString, serializeSvgRegion } from './masks.js';

function trimTransparentEdges(srcCanvas) {
  const w = srcCanvas.width;
  const h = srcCanvas.height;
  const sctx = srcCanvas.getContext('2d');
  const data = sctx.getImageData(0, 0, w, h).data;

  let top = 0;
  let bottom = h - 1;
  let left = 0;
  let right = w - 1;

  const rowHasAlpha = (y) => {
    const offset = y * w * 4;
    for (let x = 0; x < w; x++) {
      if (data[offset + x * 4 + 3] > 0) return true;
    }
    return false;
  };

  while (top <= bottom && !rowHasAlpha(top)) top++;
  if (top > bottom) return null;

  while (bottom >= top && !rowHasAlpha(bottom)) bottom--;

  const colHasAlpha = (x) => {
    for (let y = top; y <= bottom; y++) {
      if (data[(y * w + x) * 4 + 3] > 0) return true;
    }
    return false;
  };

  while (left <= right && !colHasAlpha(left)) left++;
  while (right >= left && !colHasAlpha(right)) right--;

  const trimW = right - left + 1;
  const trimH = bottom - top + 1;

  if (left === 0 && top === 0 && trimW === w && trimH === h) {
    return srcCanvas;
  }

  const out = document.createElement('canvas');
  out.width = trimW;
  out.height = trimH;
  out.getContext('2d').drawImage(srcCanvas, left, top, trimW, trimH, 0, 0, trimW, trimH);
  return out;
}

export async function exportCroppedPng({ photo, maskState, state }) {
  const img = photo.img;
  const { vb, aspect } = maskState;

  // Native photo-pixel space (1 unit = 1 original photo pixel), origin at mask center
  const maskW_p = img.naturalWidth / state.zoom;
  const maskH_p = maskW_p / aspect;
  const maskMinX = -maskW_p / 2;
  const maskMaxX = maskW_p / 2;
  const maskMinY = -maskH_p / 2;
  const maskMaxY = maskH_p / 2;

  const photoCx_p = state.nx * maskW_p;
  const photoCy_p = state.ny * maskW_p;

  const angleRad = ((state.angleTenths / 10) * Math.PI) / 180;
  const cosA = Math.abs(Math.cos(angleRad));
  const sinA = Math.abs(Math.sin(angleRad));
  const rotW = img.naturalWidth * cosA + img.naturalHeight * sinA;
  const rotH = img.naturalWidth * sinA + img.naturalHeight * cosA;

  const photoMinX = photoCx_p - rotW / 2;
  const photoMaxX = photoCx_p + rotW / 2;
  const photoMinY = photoCy_p - rotH / 2;
  const photoMaxY = photoCy_p + rotH / 2;

  // Intersect mask box & rotated photo box so zooming way out never bloats canvas size
  const x0 = Math.floor(Math.max(maskMinX, photoMinX));
  const y0 = Math.floor(Math.max(maskMinY, photoMinY));
  const x1 = Math.ceil(Math.min(maskMaxX, photoMaxX));
  const y1 = Math.ceil(Math.min(maskMaxY, photoMaxY));

  const outW = x1 - x0;
  const outH = y1 - y0;

  if (outW <= 0 || outH <= 0) {
    return { error: 'Photo does not overlap the mask' };
  }

  // Map intersection rect back to the exact SVG sub-viewBox for crisp native rasterization
  const u0 = (x0 - maskMinX) / maskW_p;
  const u1 = (x1 - maskMinX) / maskW_p;
  const v0 = (y0 - maskMinY) / maskH_p;
  const v1 = (y1 - maskMinY) / maskH_p;

  const subX = vb.x + u0 * vb.width;
  const subY = vb.y + v0 * vb.height;
  const subW = (u1 - u0) * vb.width;
  const subH = (v1 - v0) * vb.height;

  const maskSvgStr = serializeSvgRegion(
    maskState.svgEl,
    subX,
    subY,
    subW,
    subH,
    outW,
    outH,
    false
  );
  const exportMaskImg = await loadImageFromSvgString(maskSvgStr);

  const workCanvas = document.createElement('canvas');
  workCanvas.width = outW;
  workCanvas.height = outH;
  const wctx = workCanvas.getContext('2d');

  wctx.save();
  wctx.translate(photoCx_p - x0, photoCy_p - y0);
  wctx.rotate(angleRad);
  wctx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);
  wctx.restore();

  wctx.globalCompositeOperation = 'destination-in';
  wctx.drawImage(exportMaskImg, 0, 0, outW, outH);

  const finalCanvas = trimTransparentEdges(workCanvas);
  if (!finalCanvas) {
    return { error: 'Photo does not overlap the mask' };
  }

  const blob = await new Promise((resolve) => finalCanvas.toBlob(resolve, 'image/png'));
  if (!blob) {
    return { error: 'Export failed (image may be too large for browser memory)' };
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${photo.name}-${maskState.slug}.png`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);

  return { width: finalCanvas.width, height: finalCanvas.height };
}