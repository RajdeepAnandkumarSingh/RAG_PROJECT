import React, { useEffect, useRef } from 'react';

const DAMPING = 0.985;
const AMBIENT_DROPLET_MS = 3500;

/**
 * 60fps HTML5 <canvas> 3D liquid water-ripple & perspective parallax grid background.
 * Uses a quarter-resolution 2-buffer wave height-field simulation (prevBuffer, currBuffer)
 * with zero React re-renders on pointer movement.
 */
export default function CursorBackground({ theme = 'light' }) {
  const canvasRef = useRef(null);
  const themeRef = useRef(theme);
  themeRef.current = theme;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || typeof window === 'undefined') return undefined;

    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return undefined;

    const prefersReducedMotion =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const offCanvas = document.createElement('canvas');
    const offCtx = offCanvas.getContext('2d');

    let vw = window.innerWidth;
    let vh = window.innerHeight;
    let simW = Math.max(48, Math.floor(vw / 4));
    let simH = Math.max(36, Math.floor(vh / 4));
    let prevBuffer = new Float32Array(simW * simH);
    let currBuffer = new Float32Array(simW * simH);
    let imageData = offCtx ? offCtx.createImageData(simW, simH) : null;

    const pointer = {
      normX: 0,
      normY: 0,
      smoothX: 0,
      smoothY: 0,
      lastPx: -1,
      lastPy: -1,
    };

    const resize = () => {
      vw = Math.max(320, window.innerWidth);
      vh = Math.max(240, window.innerHeight);
      canvas.width = vw;
      canvas.height = vh;

      simW = Math.max(48, Math.floor(vw / 4));
      simH = Math.max(36, Math.floor(vh / 4));
      offCanvas.width = simW;
      offCanvas.height = simH;

      prevBuffer = new Float32Array(simW * simH);
      currBuffer = new Float32Array(simW * simH);
      if (offCtx) {
        imageData = offCtx.createImageData(simW, simH);
      }
    };

    resize();

    const injectRipple = (px, py, radius = 3.5, strength = 110) => {
      const cx = Math.round((px / vw) * simW);
      const cy = Math.round((py / vh) * simH);
      const rInt = Math.ceil(radius * 2);
      const sigma2 = Math.max(1, radius * radius * 0.7);

      const minY = Math.max(1, cy - rInt);
      const maxY = Math.min(simH - 2, cy + rInt);
      const minX = Math.max(1, cx - rInt);
      const maxX = Math.min(simW - 2, cx + rInt);

      for (let y = minY; y <= maxY; y += 1) {
        const dy = y - cy;
        for (let x = minX; x <= maxX; x += 1) {
          const dx = x - cx;
          const dist2 = dx * dx + dy * dy;
          if (dist2 <= rInt * rInt) {
            const idx = y * simW + x;
            const impulse = strength * Math.exp(-dist2 / (2 * sigma2));
            prevBuffer[idx] = Math.max(-512, Math.min(512, prevBuffer[idx] + impulse));
          }
        }
      }
    };

    const drawStaticFrame = () => {
      const isDark = themeRef.current === 'dark';
      ctx.fillStyle = isDark ? '#03060C' : '#E6ECF5';
      ctx.fillRect(0, 0, vw, vh);

      // Subtle Stripe ambient blooms
      const g1 = ctx.createRadialGradient(vw * 0.16, vh * 0.14, 0, vw * 0.16, vh * 0.14, vw * 0.45);
      g1.addColorStop(0, isDark ? 'rgba(83, 58, 253, 0.24)' : 'rgba(83, 58, 253, 0.10)');
      g1.addColorStop(1, 'transparent');
      ctx.fillStyle = g1;
      ctx.fillRect(0, 0, vw, vh);

      const g2 = ctx.createRadialGradient(vw * 0.78, vh * 0.22, 0, vw * 0.78, vh * 0.22, vw * 0.42);
      g2.addColorStop(0, isDark ? 'rgba(6, 182, 212, 0.18)' : 'rgba(6, 182, 212, 0.09)');
      g2.addColorStop(1, 'transparent');
      ctx.fillStyle = g2;
      ctx.fillRect(0, 0, vw, vh);

      ctx.fillStyle = isDark ? 'rgba(148, 163, 184, 0.2)' : 'rgba(15, 23, 42, 0.12)';
      for (let y = 12; y < vh; y += 24) {
        for (let x = 12; x < vw; x += 24) {
          ctx.fillRect(x, y, 1.3, 1.3);
        }
      }
    };

    if (prefersReducedMotion) {
      drawStaticFrame();
      const handleStaticResize = () => {
        resize();
        drawStaticFrame();
      };
      window.addEventListener('resize', handleStaticResize);
      return () => {
        window.removeEventListener('resize', handleStaticResize);
      };
    }

    // Seed initial subtle center ripple
    injectRipple(vw * 0.5, vh * 0.35, 4.5, 160);

    const handlePointerMove = (e) => {
      const px = e.clientX;
      const py = e.clientY;
      pointer.normX = (px / vw) * 2 - 1;
      pointer.normY = (py / vh) * 2 - 1;

      const dx = px - pointer.lastPx;
      const dy = py - pointer.lastPy;
      if (pointer.lastPx < 0 || dx * dx + dy * dy >= 36) {
        injectRipple(px, py, 3.0, 95);
        pointer.lastPx = px;
        pointer.lastPy = py;
      }
    };

    const handlePointerDown = (e) => {
      pointer.normX = (e.clientX / vw) * 2 - 1;
      pointer.normY = (e.clientY / vh) * 2 - 1;
      injectRipple(e.clientX, e.clientY, 5.0, 260);
    };

    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    window.addEventListener('pointerdown', handlePointerDown, { passive: true });
    window.addEventListener('resize', resize);

    const ambientTimer = window.setInterval(() => {
      const rx = vw * (0.18 + Math.random() * 0.64);
      const ry = vh * (0.15 + Math.random() * 0.65);
      injectRipple(rx, ry, 4.0, 140);
    }, AMBIENT_DROPLET_MS);

    let rafId = null;

    const renderFrame = () => {
      const isDark = themeRef.current === 'dark';

      // Smoothly interpolate parallax cursor offset (±18px)
      pointer.smoothX += (pointer.normX - pointer.smoothX) * 0.08;
      pointer.smoothY += (pointer.normY - pointer.smoothY) * 0.08;
      const parallaxX = pointer.smoothX * 18;
      const parallaxY = pointer.smoothY * 18;

      // 1. Step 2-buffer quarter-res wave height-field physics
      for (let y = 1; y < simH - 1; y += 1) {
        const rowOffset = y * simW;
        for (let x = 1; x < simW - 1; x += 1) {
          const i = rowOffset + x;
          let next =
            ((prevBuffer[i - 1] +
              prevBuffer[i + 1] +
              prevBuffer[i - simW] +
              prevBuffer[i + simW]) *
              0.5 -
              currBuffer[i]) *
            DAMPING;
          if (next > 512) next = 512;
          else if (next < -512) next = -512;
          currBuffer[i] = next;
        }
      }

      // Swap buffers
      const tmp = prevBuffer;
      prevBuffer = currBuffer;
      currBuffer = tmp;

      // 2. Render wave normals -> cyan/indigo/emerald specular caustic shading
      if (offCtx && imageData) {
        const data = imageData.data;
        const baseR = isDark ? 3 : 230;
        const baseG = isDark ? 6 : 236;
        const baseB = isDark ? 12 : 245;

        for (let y = 0; y < simH; y += 1) {
          const rowOffset = y * simW;
          const isEdgeY = y === 0 || y === simH - 1;
          for (let x = 0; x < simW; x += 1) {
            const i = rowOffset + x;
            const p = i * 4;

            if (isEdgeY || x === 0 || x === simW - 1) {
              data[p] = baseR;
              data[p + 1] = baseG;
              data[p + 2] = baseB;
              data[p + 3] = 255;
              continue;
            }

            const nx = prevBuffer[i - 1] - prevBuffer[i + 1];
            const ny = prevBuffer[i - simW] - prevBuffer[i + simW];
            const slope = Math.sqrt(nx * nx + ny * ny);

            if (slope < 0.35) {
              data[p] = baseR;
              data[p + 1] = baseG;
              data[p + 2] = baseB;
              data[p + 3] = 255;
              continue;
            }

            // Directional light dot product (-0.65, -0.75)
            const light = Math.max(0, (-nx * 0.65 - ny * 0.75) / 110);
            const caustic = Math.min(1, slope / 160);
            const t = Math.min(1, light * 0.85 + caustic * 0.45);

            if (isDark) {
              // Cyan (56,189,248) + Indigo (99,102,241) + Emerald (16,185,129)
              const r = baseR + t * 72 + light * 48;
              const g = baseG + t * 142 + light * 70;
              const b = baseB + t * 238 + light * 80;
              data[p] = r > 255 ? 255 : r;
              data[p + 1] = g > 255 ? 255 : g;
              data[p + 2] = b > 255 ? 255 : b;
            } else {
              // Cool alabaster with subtle indigo/cyan refraction
              const r = baseR - caustic * 28 + light * 22;
              const g = baseG - caustic * 10 + light * 16;
              const b = baseB + light * 10;
              data[p] = r < 0 ? 0 : r > 255 ? 255 : r;
              data[p + 1] = g < 0 ? 0 : g > 255 ? 255 : g;
              data[p + 2] = b < 0 ? 0 : b > 255 ? 255 : b;
            }
            data[p + 3] = 255;
          }
        }

        offCtx.putImageData(imageData, 0, 0);
        ctx.imageSmoothingEnabled = true;
        ctx.drawImage(offCanvas, 0, 0, vw, vh);
      } else {
        ctx.fillStyle = isDark ? '#03060C' : '#E6ECF5';
        ctx.fillRect(0, 0, vw, vh);
      }

      // 3. Soft Stripe ambient mesh blooms on canvas
      ctx.save();
      const bloomA = ctx.createRadialGradient(
        vw * 0.16 + parallaxX * 0.8,
        vh * 0.14 + parallaxY * 0.8,
        0,
        vw * 0.16 + parallaxX * 0.8,
        vh * 0.14 + parallaxY * 0.8,
        vw * 0.46
      );
      bloomA.addColorStop(0, isDark ? 'rgba(83, 58, 253, 0.24)' : 'rgba(83, 58, 253, 0.11)');
      bloomA.addColorStop(1, 'transparent');
      ctx.fillStyle = bloomA;
      ctx.fillRect(0, 0, vw, vh);

      const bloomB = ctx.createRadialGradient(
        vw * 0.54 - parallaxX * 0.5,
        vh * 0.12 + parallaxY * 0.5,
        0,
        vw * 0.54 - parallaxX * 0.5,
        vh * 0.12 + parallaxY * 0.5,
        vw * 0.4
      );
      bloomB.addColorStop(0, isDark ? 'rgba(6, 182, 212, 0.17)' : 'rgba(6, 182, 212, 0.09)');
      bloomB.addColorStop(1, 'transparent');
      ctx.fillStyle = bloomB;
      ctx.fillRect(0, 0, vw, vh);

      const bloomC = ctx.createRadialGradient(
        vw * 0.84 + parallaxX * 0.6,
        vh * 0.42 - parallaxY * 0.6,
        0,
        vw * 0.84 + parallaxX * 0.6,
        vh * 0.42 - parallaxY * 0.6,
        vw * 0.42
      );
      bloomC.addColorStop(0, isDark ? 'rgba(16, 185, 129, 0.14)' : 'rgba(16, 185, 129, 0.08)');
      bloomC.addColorStop(1, 'transparent');
      ctx.fillStyle = bloomC;
      ctx.fillRect(0, 0, vw, vh);

      // 4. 3D Perspective Parallax Line + Dot Grid distorted around active ripples
      const horizonY = -vh * 0.35;
      const centerX = vw * 0.5 + parallaxX;
      const cols = 14;
      const rows = 12;

      ctx.strokeStyle = isDark
        ? 'rgba(99, 102, 241, 0.13)'
        : 'rgba(83, 58, 253, 0.09)';
      ctx.lineWidth = 1;

      // Perspective radiating vertical lines
      ctx.beginPath();
      for (let c = -cols; c <= cols; c += 1) {
        const spread = c * (vw / 10);
        const topX = centerX + spread * 0.42;
        const botX = centerX + spread * 1.45;
        ctx.moveTo(topX, 0);
        ctx.lineTo(botX, vh);
      }
      ctx.stroke();

      // Perspective horizontal lines with gentle ripple wave distortion
      ctx.beginPath();
      for (let r = 1; r <= rows; r += 1) {
        const t = r / rows;
        const perspY = Math.pow(t, 1.35) * vh + parallaxY * t;
        const simRow = Math.min(simH - 2, Math.max(1, Math.floor((perspY / vh) * simH)));
        const stepX = 36;
        for (let x = 0; x <= vw; x += stepX) {
          const simCol = Math.min(simW - 2, Math.max(1, Math.floor((x / vw) * simW)));
          const waveH = prevBuffer[simRow * simW + simCol] * 0.14;
          const drawY = perspY + waveH;
          if (x === 0) ctx.moveTo(x, drawY);
          else ctx.lineTo(x, drawY);
        }
      }
      ctx.stroke();

      // Ripple-responsive 24px architectural dots with depth parallax
      const dotSpacing = 28;
      const startX = ((parallaxX % dotSpacing) + dotSpacing) % dotSpacing;
      const startY = ((parallaxY % dotSpacing) + dotSpacing) % dotSpacing;

      for (let y = startY; y < vh; y += dotSpacing) {
        const simRow = Math.min(simH - 2, Math.max(1, Math.floor((y / vh) * simH)));
        const rowBase = simRow * simW;
        for (let x = startX; x < vw; x += dotSpacing) {
          const simCol = Math.min(simW - 2, Math.max(1, Math.floor((x / vw) * simW)));
          const h = prevBuffer[rowBase + simCol];
          const absH = Math.abs(h);
          const distort = h * 0.12;
          if (absH > 8) {
            ctx.fillStyle = isDark
              ? `rgba(56, 189, 248, ${Math.min(0.75, 0.24 + absH / 140)})`
              : `rgba(83, 58, 253, ${Math.min(0.45, 0.14 + absH / 200)})`;
            ctx.fillRect(x + distort * 0.4, y + distort, 2.0, 2.0);
          } else {
            ctx.fillStyle = isDark
              ? 'rgba(148, 163, 184, 0.18)'
              : 'rgba(15, 23, 42, 0.11)';
            ctx.fillRect(x, y, 1.25, 1.25);
          }
        }
      }

      // Keep horizonY referenced cleanly without unused lint warning
      void horizonY;
      ctx.restore();

      rafId = window.requestAnimationFrame(renderFrame);
    };

    rafId = window.requestAnimationFrame(renderFrame);

    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('resize', resize);
      window.clearInterval(ambientTimer);
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0 w-full h-full"
    />
  );
}
