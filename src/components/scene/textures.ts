import * as THREE from 'three';

/** Small procedural canvas textures (no image downloads). */
function canvasTexture(size: number, draw: (ctx: CanvasRenderingContext2D, size: number) => void): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  draw(ctx, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

export function radialGlowTexture(inner: string, outer = 'rgba(0,0,0,0)', size = 128): THREE.CanvasTexture {
  return canvasTexture(size, (ctx, s) => {
    const g = ctx.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    g.addColorStop(0, inner);
    g.addColorStop(1, outer);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, s, s);
  });
}

/** Soft blob used as a contact shadow under Leemo. */
export function contactShadowTexture(): THREE.CanvasTexture {
  return canvasTexture(128, (ctx, s) => {
    const g = ctx.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    g.addColorStop(0, 'rgba(4,2,18,0.85)');
    g.addColorStop(0.45, 'rgba(4,2,18,0.45)');
    g.addColorStop(1, 'rgba(4,2,18,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, s, s);
  });
}

/** Round rug with concentric violet / blue rings. */
export function rugTexture(): THREE.CanvasTexture {
  return canvasTexture(512, (ctx, s) => {
    const c = s / 2;
    const rings = ['#2a1f6e', '#3b2a8f', '#2a1f6e', '#4c3bb0', '#33268a', '#5b47c8', '#3a2d95'];
    for (let i = 0; i < rings.length; i++) {
      ctx.beginPath();
      ctx.arc(c, c, c * (1 - i / rings.length) - 2, 0, Math.PI * 2);
      ctx.fillStyle = rings[i];
      ctx.fill();
    }
    ctx.strokeStyle = 'rgba(196,181,253,0.35)';
    ctx.lineWidth = 3;
    ctx.setLineDash([10, 14]);
    ctx.beginPath();
    ctx.arc(c, c, c * 0.84, 0, Math.PI * 2);
    ctx.stroke();
    const fade = ctx.createRadialGradient(c, c, c * 0.6, c, c, c);
    fade.addColorStop(0, 'rgba(0,0,0,0)');
    fade.addColorStop(1, 'rgba(0,0,0,0.35)');
    ctx.setLineDash([]);
    ctx.fillStyle = fade;
    ctx.fillRect(0, 0, s, s);
  });
}
