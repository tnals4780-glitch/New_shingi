const W = 800;
const H = 450;
const INK = '#3A2620';
const INK_SOFT = '#6E5042';
const INK_BG = '#9B7D6A';

const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const smooth = (t) => {
  const x = clamp(t);
  return x * x * (3 - 2 * x);
};

function blinkAmount(progress, centers, width = 0.055) {
  let b = 0;
  for (const c of centers) {
    const d = Math.abs(progress - c) / width;
    if (d < 1) b = Math.max(b, Math.cos(d * Math.PI * 0.5) ** 2);
  }
  return clamp(b);
}

function roundRectPath(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
  ctx.lineTo(x + rr, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
  ctx.lineTo(x, y + rr);
  ctx.quadraticCurveTo(x, y, x + rr, y);
  ctx.closePath();
}

function fillStrokeRoundRect(ctx, x, y, w, h, r, fill, stroke, lw = 1.6) {
  roundRectPath(ctx, x, y, w, h, r);
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lw;
    ctx.stroke();
  }
}

function drawTaperedRibbon(ctx, points, fill, alpha = 1) {
  // Draws a soft glossy webtoon hair highlight ribbon tapering smoothly at both ends.
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.moveTo(points[0][0], points[0][1]);
  ctx.quadraticCurveTo(points[1][0], points[1][1], points[2][0], points[2][1]);
  ctx.quadraticCurveTo(points[3][0], points[3][1], points[0][0], points[0][1]);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawSparkle(ctx, x, y, r, color = '#FFF7D6', stroke = '#E4A847', rot = 0, alpha = 1) {
  if (r <= 0.4 || alpha <= 0.02) return;
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.beginPath();
  const inner = r * 0.27;
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    const rad = i % 2 === 0 ? r : inner;
    const px = Math.cos(a) * rad;
    const py = Math.sin(a) * rad;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = Math.max(0.8, r * 0.08);
    ctx.stroke();
  }
  ctx.restore();
}

function drawHeartLeaf(ctx, x, y, size, angle, color, veinColor) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.bezierCurveTo(-size * 0.65, -size * 0.25, -size * 0.55, -size * 1.1, 0, -size * 1.25);
  ctx.bezierCurveTo(size * 0.55, -size * 1.1, size * 0.65, -size * 0.25, 0, 0);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
  if (veinColor) {
    ctx.strokeStyle = veinColor;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, -size * 0.08);
    ctx.quadraticCurveTo(size * 0.05, -size * 0.55, 0, -size * 1.02);
    ctx.stroke();
  }
  ctx.restore();
}

function drawAbstractDocLines(ctx, x, y, w, count, gap, color = '#D0BDA8', accent = null) {
  ctx.save();
  ctx.lineCap = 'round';
  for (let i = 0; i < count; i++) {
    const yy = y + i * gap;
    const lw = i === count - 1 ? w * 0.58 : i % 3 === 1 ? w * 0.86 : w;
    if (accent && i === accent.row) {
      ctx.fillStyle = accent.color;
      roundRectPath(ctx, x - 3, yy - 4.8, w + 6, 9.6, 4.5);
      ctx.fill();
    }
    ctx.strokeStyle = accent && i === accent.row ? accent.lineColor || '#8A582C' : color;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(x, yy);
    ctx.lineTo(x + lw, yy);
    ctx.stroke();
  }
  ctx.restore();
}

function drawSmoothSleeve(ctx, x1, y1, cx, cy, x2, y2, width, fill, shade, cuffColor = null) {
  // Single seamless curved sleeve using thick stroked silhouette outline + inner fill + shade!
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Outer ink border
  ctx.strokeStyle = INK;
  ctx.lineWidth = width + 5;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.quadraticCurveTo(cx, cy, x2, y2);
  ctx.stroke();

  // Base sleeve fill
  ctx.strokeStyle = fill;
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.quadraticCurveTo(cx, cy, x2, y2);
  ctx.stroke();

  // Soft lower/inner cel shading highlight strip
  if (shade) {
    ctx.strokeStyle = shade;
    ctx.lineWidth = width * 0.28;
    ctx.beginPath();
    ctx.moveTo(x1, y1 + width * 0.22);
    ctx.quadraticCurveTo(cx, cy + width * 0.22, x2, y2 + width * 0.22);
    ctx.stroke();
  }

  // Optional crisp shirt cuff ring at wrist end
  if (cuffColor) {
    const dx = x2 - cx;
    const dy = y2 - cy;
    const ang = Math.atan2(dy, dx);
    ctx.save();
    ctx.translate(x2, y2);
    ctx.rotate(ang);
    fillStrokeRoundRect(ctx, -4, -width * 0.44, 10, width * 0.88, 3.5, cuffColor, INK, 1.8);
    ctx.restore();
  }
  ctx.restore();
}

function drawOfficeBackground(ctx, progress, variant) {
  const t = progress * Math.PI * 2;
  const shiftX = variant === 0 ? 0 : variant === 1 ? -46 : 38;

  // Warm cream sunlit wall gradient
  const wallGrad = ctx.createLinearGradient(0, 0, 0, 340);
  if (variant === 2) {
    wallGrad.addColorStop(0, '#FFF6E6');
    wallGrad.addColorStop(0.55, '#F9E8D0');
    wallGrad.addColorStop(1, '#EBD2B3');
  } else {
    wallGrad.addColorStop(0, '#FAF1E4');
    wallGrad.addColorStop(0.58, '#F2E2CC');
    wallGrad.addColorStop(1, '#E5CEB2');
  }
  ctx.fillStyle = wallGrad;
  ctx.fillRect(0, 0, W, H);

  // Subtle warm wallpaper stripe texture
  ctx.save();
  ctx.globalAlpha = 0.075;
  ctx.fillStyle = '#C99F78';
  for (let x = ((shiftX % 48) + 48) % 48 - 48; x < W; x += 48) {
    ctx.fillRect(x, 0, 22, 320);
  }
  ctx.restore();

  // Wainscoting chair rail
  ctx.fillStyle = '#DEC2A2';
  ctx.fillRect(0, 222, W, 6);
  ctx.fillStyle = '#E8D2B7';
  ctx.fillRect(0, 228, W, 110);
  ctx.strokeStyle = 'rgba(130, 92, 66, 0.25)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(0, 222);
  ctx.lineTo(W, 222);
  ctx.stroke();

  // Sunlit office window (left-back)
  const winX = variant === 2 ? 38 : 34 + shiftX * 0.25;
  const winY = 22;
  const winW = variant === 1 ? 232 : 252;
  const winH = 216;

  fillStrokeRoundRect(ctx, winX - 8, winY - 6, winW + 16, winH + 14, 12, '#DFC8AE', INK_BG, 1.4);

  ctx.save();
  roundRectPath(ctx, winX, winY, winW, winH, 8);
  ctx.clip();

  const sky = ctx.createLinearGradient(winX, winY, winX, winY + winH);
  if (variant === 2) {
    sky.addColorStop(0, '#A6D5E8');
    sky.addColorStop(0.55, '#FBE9CA');
    sky.addColorStop(1, '#FFD59E');
  } else {
    sky.addColorStop(0, '#B8DAE8');
    sky.addColorStop(0.62, '#F7EAD2');
    sky.addColorStop(1, '#FCD7A8');
  }
  ctx.fillStyle = sky;
  ctx.fillRect(winX, winY, winW, winH);

  // Soft drifting clouds
  const cloudDrift = Math.sin(t) * 7;
  ctx.fillStyle = 'rgba(255, 252, 244, 0.86)';
  const drawCloud = (cx, cy, s) => {
    ctx.beginPath();
    ctx.arc(cx, cy, 18 * s, 0, Math.PI * 2);
    ctx.arc(cx + 18 * s, cy - 6 * s, 21 * s, 0, Math.PI * 2);
    ctx.arc(cx + 39 * s, cy, 16 * s, 0, Math.PI * 2);
    ctx.fill();
  };
  drawCloud(winX + 42 + cloudDrift, winY + 56, 0.92);
  drawCloud(winX + 162 - cloudDrift * 0.7, winY + 84, 0.74);

  // Distant pastel city skyline silhouette
  ctx.fillStyle = '#D5BFA9';
  const buildings = [
    [0, 124, 34, 96],
    [28, 96, 42, 124],
    [66, 134, 30, 86],
    [90, 82, 48, 138],
    [134, 114, 36, 106],
    [164, 98, 44, 122],
    [204, 128, 60, 92],
  ];
  for (const [bx, by, bw, bh] of buildings) {
    ctx.fillRect(winX + bx, winY + by, bw, bh);
  }
  ctx.fillStyle = '#E5D1B9';
  for (const [bx, by, bw] of buildings) {
    for (let wy = by + 12; wy < 195; wy += 16) {
      for (let wx = bx + 6; wx < bx + bw - 8; wx += 11) {
        ctx.fillRect(winX + wx, winY + wy, 5, 8);
      }
    }
  }
  ctx.fillStyle = '#9BB892';
  for (let gx = winX + 12; gx < winX + winW + 10; gx += 32) {
    ctx.beginPath();
    ctx.arc(gx, winY + winH - 2, 24, Math.PI, 0);
    ctx.fill();
  }

  // Sheer curtain on left edge
  ctx.fillStyle = 'rgba(255, 250, 240, 0.56)';
  ctx.beginPath();
  ctx.moveTo(winX, winY);
  ctx.lineTo(winX + 44, winY);
  ctx.quadraticCurveTo(winX + 30 + Math.sin(t) * 3, winY + 105, winX + 52, winY + winH);
  ctx.lineTo(winX, winY + winH);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // Window mullions
  ctx.strokeStyle = '#F7EFE3';
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.moveTo(winX + winW * 0.52, winY);
  ctx.lineTo(winX + winW * 0.52, winY + winH);
  ctx.moveTo(winX, winY + winH * 0.62);
  ctx.lineTo(winX + winW, winY + winH * 0.62);
  ctx.stroke();

  ctx.strokeStyle = INK_BG;
  ctx.lineWidth = 1.4;
  roundRectPath(ctx, winX, winY, winW, winH, 8);
  ctx.stroke();

  // Window sill + tiny succulent
  fillStrokeRoundRect(ctx, winX - 14, winY + winH + 2, winW + 28, 12, 4, '#EFE0CC', INK_BG, 1.3);
  const sillPotX = winX + 34;
  const sillPotY = winY + winH - 12;
  drawHeartLeaf(ctx, sillPotX - 6, sillPotY + 4, 15, -0.45, '#7BA378', '#5E825B');
  drawHeartLeaf(ctx, sillPotX + 6, sillPotY + 3, 17, 0.38, '#6B956A', '#4E754D');
  drawHeartLeaf(ctx, sillPotX, sillPotY + 2, 16, -0.05, '#8EB48A', '#6B9067');
  ctx.fillStyle = '#D58465';
  ctx.beginPath();
  ctx.moveTo(sillPotX - 12, sillPotY);
  ctx.lineTo(sillPotX + 12, sillPotY);
  ctx.lineTo(sillPotX + 9, sillPotY + 15);
  ctx.lineTo(sillPotX - 9, sillPotY + 15);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = INK_BG;
  ctx.lineWidth = 1.1;
  ctx.stroke();

  // Right-side wooden shelf with binders & trailing pothos
  const shelfX = variant === 1 ? 566 : 538 + shiftX * 0.3;
  fillStrokeRoundRect(ctx, shelfX, 118, 212, 12, 4, '#C8986D', INK_BG, 1.2);
  ctx.fillStyle = '#9C714D';
  ctx.fillRect(shelfX + 18, 130, 8, 18);
  ctx.fillRect(shelfX + 186, 130, 8, 18);

  const binders = [
    [16, 48, 18, '#7A9A8C'],
    [37, 42, 16, '#E2A466'],
    [56, 52, 20, '#D47B6A'],
    [79, 44, 15, '#B8A98E'],
    [97, 50, 17, '#6E8994'],
    [117, 40, 16, '#E9C47A'],
  ];
  for (const [bx, bh, bw, col] of binders) {
    fillStrokeRoundRect(ctx, shelfX + bx, 118 - bh, bw, bh, 2, col, 'rgba(92, 62, 45, 0.45)', 1.1);
    ctx.fillStyle = 'rgba(255,250,240,0.6)';
    ctx.fillRect(shelfX + bx + 3, 118 - bh + 9, bw - 6, 8);
    ctx.fillStyle = 'rgba(255,250,240,0.45)';
    ctx.beginPath();
    ctx.arc(shelfX + bx + bw / 2, 118 - 10, 3.2, 0, Math.PI * 2);
    ctx.fill();
  }

  const px = shelfX + 174;
  const py = 100;
  fillStrokeRoundRect(ctx, px - 14, py, 28, 18, 4, '#E8DFD2', INK_BG, 1.1);
  ctx.strokeStyle = '#6A8F64';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(px + 6, py + 4);
  ctx.bezierCurveTo(px + 26, py + 24, px + 14, py + 58, px + 26, py + 82);
  ctx.stroke();
  drawHeartLeaf(ctx, px - 8, py + 2, 16, -0.7, '#7EA475', '#5C7E55');
  drawHeartLeaf(ctx, px, py, 19, -0.1, '#6E9465', '#4E7246');
  drawHeartLeaf(ctx, px + 10, py + 2, 15, 0.5, '#89B080', '#63885A');
  drawHeartLeaf(ctx, px + 18, py + 32, 13, 2.2, '#7EA475', '#5C7E55');
  drawHeartLeaf(ctx, px + 20, py + 56, 12, 1.6, '#6E9465', '#4E7246');
  drawHeartLeaf(ctx, px + 25, py + 76, 11, 2.5, '#89B080', '#63885A');

  // Cork bulletin board with pastel pinned notes (no text)
  const boardX = variant === 1 ? 298 : variant === 2 ? 464 : 368;
  const boardY = 48;
  const boardW = variant === 2 ? 124 : 156;
  fillStrokeRoundRect(ctx, boardX, boardY, boardW, 112, 7, '#BE8E60', INK_BG, 1.4);
  fillStrokeRoundRect(ctx, boardX + 8, boardY + 8, boardW - 16, 96, 4, '#D9B184', 'rgba(110,74,48,0.28)', 1);

  const drawNote = (nx, ny, nw, nh, rot, fill, pin) => {
    ctx.save();
    ctx.translate(nx, ny);
    ctx.rotate(rot);
    ctx.fillStyle = 'rgba(84, 52, 32, 0.14)';
    ctx.fillRect(-nw / 2 + 2, -nh / 2 + 3, nw, nh);
    fillStrokeRoundRect(ctx, -nw / 2, -nh / 2, nw, nh, 2, fill, 'rgba(110,82,62,0.3)', 0.9);
    drawAbstractDocLines(ctx, -nw / 2 + 6, -nh / 2 + 12, nw - 12, 3, 6.5, 'rgba(130, 102, 82, 0.35)');
    ctx.fillStyle = pin;
    ctx.beginPath();
    ctx.arc(0, -nh / 2 + 5, 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };
  drawNote(boardX + 40, boardY + 42, 42, 44, -0.08, '#FFF4C9', '#D96D59');
  drawNote(boardX + boardW - 36, boardY + 38, 42, 36, 0.05, '#E4F1EC', '#6B998E');
  drawNote(boardX + 58, boardY + 80, 40, 32, 0.07, '#FCE6DE', '#E39A4A');
  if (boardW > 135) {
    drawNote(boardX + 116, boardY + 78, 36, 36, -0.06, '#FFF9EE', '#D96D59');
  }

  // Framed botanical print (scene 0)
  if (variant === 0) {
    const fx = 558;
    const fy = 152;
    fillStrokeRoundRect(ctx, fx, fy, 68, 76, 3, '#C79B71', INK_BG, 1.1);
    ctx.fillStyle = '#FBF4E8';
    ctx.fillRect(fx + 5, fy + 5, 58, 66);
    drawHeartLeaf(ctx, fx + 34, fy + 56, 22, -0.2, '#91B197', '#678A6E');
    drawHeartLeaf(ctx, fx + 27, fy + 48, 16, -0.75, '#B2C9AD', '#82A07D');
    drawHeartLeaf(ctx, fx + 41, fy + 46, 15, 0.6, '#A3BE9E', '#74946E');
  }

  // Minimalist wall clock placed in clear wall space (no numbers, no head overlap!)
  if (variant === 1 || variant === 2) {
    const clkX = variant === 1 ? 514 : 316;
    const clkY = variant === 1 ? 58 : 56;
    ctx.save();
    ctx.fillStyle = 'rgba(84, 52, 32, 0.1)';
    ctx.beginPath();
    ctx.arc(clkX + 2, clkY + 3, 21, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#FFF9F0';
    ctx.strokeStyle = '#B88962';
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.arc(clkX, clkY, 20, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = 'rgba(100,72,56,0.4)';
    ctx.lineWidth = 1.4;
    for (let i = 0; i < 12; i++) {
      const a = (i * Math.PI) / 6;
      ctx.beginPath();
      ctx.moveTo(clkX + Math.cos(a) * 14, clkY + Math.sin(a) * 14);
      ctx.lineTo(clkX + Math.cos(a) * 16.8, clkY + Math.sin(a) * 16.8);
      ctx.stroke();
    }
    ctx.strokeStyle = '#6A4E40';
    ctx.lineCap = 'round';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(clkX, clkY);
    ctx.lineTo(clkX + (variant === 2 ? 7 : 5), clkY - 5);
    ctx.stroke();
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(clkX, clkY);
    ctx.lineTo(clkX - 1, clkY - 12);
    ctx.stroke();
    ctx.fillStyle = '#D96D59';
    ctx.beginPath();
    ctx.arc(clkX, clkY, 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Diagonal warm sunlight beams
  ctx.save();
  const beamGrad = ctx.createLinearGradient(winX, winY, winX + 390, 320);
  beamGrad.addColorStop(0, variant === 2 ? 'rgba(255, 240, 192, 0.34)' : 'rgba(255, 238, 198, 0.25)');
  beamGrad.addColorStop(0.55, 'rgba(255, 232, 185, 0.11)');
  beamGrad.addColorStop(1, 'rgba(255, 230, 180, 0)');
  ctx.fillStyle = beamGrad;
  ctx.beginPath();
  ctx.moveTo(winX + 20, winY + 12);
  ctx.lineTo(winX + winW, winY + 16);
  ctx.lineTo(winX + winW + 250, 360);
  ctx.lineTo(winX + 40, 360);
  ctx.closePath();
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(winX + 10, winY + 125);
  ctx.lineTo(winX + 130, winY + 100);
  ctx.lineTo(winX + 310, 355);
  ctx.lineTo(winX + 140, 355);
  ctx.closePath();
  ctx.fill();

  // Floating sunlit dust motes
  const motes = [
    [138, 92, 2.2, 0.0],
    [224, 138, 1.8, 1.2],
    [310, 112, 2.4, 2.4],
    [190, 198, 1.6, 3.1],
    [402, 152, 2.0, 4.0],
    [275, 224, 2.1, 0.7],
    [472, 110, 1.7, 5.1],
    [548, 186, 2.0, 2.0],
  ];
  for (const [mx, my, mr, phase] of motes) {
    const yy = my + Math.sin(t + phase) * 9;
    const xx = mx + Math.cos(t * 0.5 + phase) * 6;
    const a = 0.25 + 0.35 * (0.5 + 0.5 * Math.sin(t + phase * 1.3));
    ctx.fillStyle = `rgba(255, 248, 220, ${a.toFixed(2)})`;
    ctx.beginPath();
    ctx.arc(xx, yy, mr, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawBackChair(ctx, x, y, scale = 1, color = '#7C8A86') {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  fillStrokeRoundRect(ctx, -64, -70, 128, 136, 28, color, INK_SOFT, 2);
  ctx.fillStyle = 'rgba(255,250,240,0.14)';
  roundRectPath(ctx, -54, -60, 108, 22, 12);
  ctx.fill();
  ctx.restore();
}

function drawDeskAndProps(ctx, progress, variant) {
  const t = progress * Math.PI * 2;
  const topY = variant === 1 ? 286 : 292;

  ctx.fillStyle = 'rgba(92, 58, 36, 0.16)';
  ctx.fillRect(0, topY - 4, W, 10);

  const deskGrad = ctx.createLinearGradient(0, topY, 0, H);
  deskGrad.addColorStop(0, '#E2B486');
  deskGrad.addColorStop(0.22, '#CFA073');
  deskGrad.addColorStop(0.36, '#A6754D');
  deskGrad.addColorStop(0.55, '#8A5D3B');
  deskGrad.addColorStop(1, '#5D3C27');
  ctx.fillStyle = deskGrad;
  ctx.fillRect(0, topY, W, H - topY);

  ctx.fillStyle = '#F2CEAA';
  ctx.fillRect(0, topY, W, 4);
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(0, topY);
  ctx.lineTo(W, topY);
  ctx.stroke();

  // Horizontal/vertical edge near y=336 (bottom 115px below stays calm for subtitles)
  ctx.fillStyle = '#734B30';
  ctx.fillRect(0, 336, W, 4);
  ctx.strokeStyle = 'rgba(58, 38, 32, 0.45)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(0, 336);
  ctx.lineTo(W, 336);
  ctx.stroke();

  ctx.save();
  ctx.strokeStyle = 'rgba(96, 56, 32, 0.16)';
  ctx.lineWidth = 1.4;
  const grains = [
    [30, 310, 290, 307],
    [360, 318, 720, 315],
    [80, 327, 460, 328],
    [520, 362, 780, 365],
    [40, 388, 380, 385],
    [220, 418, 690, 421],
  ];
  for (const [x1, y1, x2, y2] of grains) {
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.bezierCurveTo((x1 + x2) / 2 - 40, y1 - 3, (x1 + x2) / 2 + 40, y2 + 3, x2, y2);
    ctx.stroke();
  }
  ctx.restore();

  ctx.fillStyle = 'rgba(255, 240, 206, 0.16)';
  ctx.beginPath();
  ctx.moveTo(75, topY + 2);
  ctx.lineTo(310, topY + 2);
  ctx.lineTo(380, 336);
  ctx.lineTo(140, 336);
  ctx.closePath();
  ctx.fill();

  // Ceramic mug with rising steam
  const mugX = variant === 0 ? 644 : variant === 1 ? 706 : 124;
  const mugY = topY + 4;
  ctx.fillStyle = 'rgba(82, 48, 28, 0.25)';
  ctx.beginPath();
  ctx.ellipse(mugX, mugY + 24, 24, 6, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.save();
  ctx.strokeStyle = 'rgba(255, 250, 242, 0.65)';
  ctx.lineWidth = 2.6;
  ctx.lineCap = 'round';
  for (let i = 0; i < 2; i++) {
    const ph = t + i * 2.1;
    const sx = mugX - 6 + i * 12;
    const rise = Math.sin(ph) * 5;
    ctx.globalAlpha = 0.35 + 0.25 * (0.5 + 0.5 * Math.cos(ph));
    ctx.beginPath();
    ctx.moveTo(sx, mugY - 14);
    ctx.bezierCurveTo(
      sx - 7,
      mugY - 26 + rise * 0.4,
      sx + 8,
      mugY - 38 + rise * 0.8,
      sx - 2,
      mugY - 52 + rise
    );
    ctx.stroke();
  }
  ctx.restore();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 5.5;
  ctx.beginPath();
  ctx.arc(mugX + 18, mugY + 7, 9, -Math.PI * 0.45, Math.PI * 0.45);
  ctx.stroke();
  ctx.strokeStyle = '#FFF5EA';
  ctx.lineWidth = 3;
  ctx.stroke();
  fillStrokeRoundRect(ctx, mugX - 18, mugY - 10, 36, 35, 8, '#FFF5EA', INK, 1.8);
  ctx.fillStyle = '#E89D72';
  ctx.fillRect(mugX - 17, mugY + 6, 34, 7);
  ctx.fillStyle = '#6B422E';
  ctx.beginPath();
  ctx.ellipse(mugX, mugY - 9, 15, 3.8, 0, 0, Math.PI * 2);
  ctx.fill();

  // Small terracotta desk plant
  const plantX = variant === 0 ? 96 : variant === 1 ? 74 : 706;
  const plantY = topY + 2;
  ctx.fillStyle = 'rgba(82, 48, 28, 0.22)';
  ctx.beginPath();
  ctx.ellipse(plantX, plantY + 22, 24, 6, 0, 0, Math.PI * 2);
  ctx.fill();
  drawHeartLeaf(ctx, plantX - 10, plantY - 4, 24, -0.58 + Math.sin(t) * 0.03, '#719A6E', '#4F744C');
  drawHeartLeaf(ctx, plantX + 11, plantY - 2, 22, 0.52 - Math.sin(t) * 0.025, '#86B080', '#5E8559');
  drawHeartLeaf(ctx, plantX, plantY - 6, 26, -0.06, '#628B5F', '#456842');
  ctx.fillStyle = '#CE7B5D';
  ctx.beginPath();
  ctx.moveTo(plantX - 18, plantY - 4);
  ctx.lineTo(plantX + 18, plantY - 4);
  ctx.lineTo(plantX + 13, plantY + 21);
  ctx.lineTo(plantX - 13, plantY + 21);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.8;
  ctx.stroke();
  fillStrokeRoundRect(ctx, plantX - 21, plantY - 9, 42, 8, 3, '#DE8D6E', INK, 1.6);

  // Cute pen cup (scene 0)
  if (variant === 0) {
    const px = 716;
    const py = topY + 2;
    ctx.fillStyle = 'rgba(82, 48, 28, 0.2)';
    ctx.beginPath();
    ctx.ellipse(px, py + 23, 20, 5.5, 0, 0, Math.PI * 2);
    ctx.fill();
    const drawPen = (dx, rot, col) => {
      ctx.save();
      ctx.translate(px + dx, py - 4);
      ctx.rotate(rot);
      fillStrokeRoundRect(ctx, -3, -30, 6, 30, 2.5, col, INK, 1.2);
      ctx.restore();
    };
    drawPen(-8, -0.22, '#E2A452');
    drawPen(0, -0.05, '#688F8B');
    drawPen(8, 0.24, '#DC6F5B');
    fillStrokeRoundRect(ctx, px - 15, py - 6, 30, 29, 5, '#E9DEC8', INK, 1.7);
  }
}

function drawEye(ctx, opts) {
  const {
    x,
    y,
    w,
    h,
    dir = 1,
    irisTop = '#4E3122',
    irisMid = '#965F37',
    irisBot = '#DFA25D',
    gazeX = 0,
    gazeY = 0,
    blink = 0,
    happyClose = 0,
    sparkle = 0,
    lashThickness = 3.2,
    browsUp = 0,
    browTilt = 0,
    browColor = '#4B2E22',
  } = opts;

  const closeAmt = Math.max(blink, happyClose);

  ctx.save();
  ctx.translate(x, y);

  // Upper eyelid crease
  ctx.strokeStyle = 'rgba(130, 82, 62, 0.42)';
  ctx.lineWidth = 1.2;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-w * 0.4, -h * 0.78 + closeAmt * h * 0.28);
  ctx.quadraticCurveTo(0, -h * 0.98 + closeAmt * h * 0.22, w * 0.42, -h * 0.74 + closeAmt * h * 0.28);
  ctx.stroke();

  if (closeAmt > 0.72) {
    ctx.strokeStyle = INK;
    ctx.lineWidth = lashThickness + 0.3;
    ctx.lineCap = 'round';
    ctx.beginPath();
    if (happyClose > 0.5) {
      ctx.moveTo(-w * 0.52, h * 0.16);
      ctx.quadraticCurveTo(0, -h * 0.54, w * 0.52, h * 0.16);
    } else {
      ctx.moveTo(-w * 0.52, h * 0.04);
      ctx.quadraticCurveTo(0, h * 0.36, w * 0.52, h * 0.04);
    }
    ctx.stroke();
  } else {
    const openScale = 1 - closeAmt * 0.85;
    const eh = h * openScale;

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(-w * 0.52, eh * 0.06);
    ctx.bezierCurveTo(-w * 0.46, -eh * 0.72, w * 0.46, -eh * 0.72, w * 0.52, eh * 0.02);
    ctx.bezierCurveTo(w * 0.42, eh * 0.68, -w * 0.4, eh * 0.7, -w * 0.52, eh * 0.06);
    ctx.closePath();

    ctx.fillStyle = '#FFFDF9';
    ctx.fill();
    ctx.clip();

    ctx.fillStyle = 'rgba(130, 96, 86, 0.18)';
    ctx.fillRect(-w * 0.6, -eh * 0.7, w * 1.2, eh * 0.42);

    const ix = gazeX * w * 0.16;
    const iy = gazeY * h * 0.12 - h * 0.02;
    const irx = w * 0.33;
    const iry = Math.max(2, h * 0.54);

    const irisGrad = ctx.createLinearGradient(ix, iy - iry, ix, iy + iry);
    irisGrad.addColorStop(0, irisTop);
    irisGrad.addColorStop(0.55, irisMid);
    irisGrad.addColorStop(1, irisBot);

    ctx.fillStyle = irisGrad;
    ctx.beginPath();
    ctx.ellipse(ix, iy, irx, iry, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = 'rgba(255, 226, 168, 0.58)';
    ctx.beginPath();
    ctx.ellipse(ix, iy + iry * 0.38, irx * 0.65, iry * 0.28, 0, 0, Math.PI);
    ctx.fill();

    ctx.fillStyle = '#241714';
    ctx.beginPath();
    ctx.ellipse(ix, iy - iry * 0.04, irx * 0.45, iry * 0.45, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = irisTop;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.ellipse(ix, iy, irx, iry, 0, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.ellipse(ix - irx * 0.34, iy - iry * 0.32, irx * 0.27, iry * 0.22, -0.35, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(ix + irx * 0.32, iy + iry * 0.24, irx * 0.14, 0, Math.PI * 2);
    ctx.fill();

    if (sparkle > 0.05) {
      drawSparkle(ctx, ix - irx * 0.22, iy - iry * 0.28, irx * 0.4 * sparkle, '#FFFFFF', null, 0.2, 0.95);
    }

    ctx.restore();

    ctx.strokeStyle = INK;
    ctx.lineWidth = lashThickness;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-w * 0.56, eh * 0.06);
    ctx.bezierCurveTo(-w * 0.44, -eh * 0.72, w * 0.42, -eh * 0.72, w * 0.56, eh * 0.0);
    ctx.stroke();

    const fx = dir > 0 ? w * 0.56 : -w * 0.56;
    ctx.lineWidth = lashThickness * 0.7;
    ctx.beginPath();
    ctx.moveTo(fx - dir * 2, eh * 0.02);
    ctx.lineTo(fx + dir * 3.5, -eh * 0.14);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(58, 38, 32, 0.42)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(-w * 0.3, eh * 0.52);
    ctx.quadraticCurveTo(0, eh * 0.62, w * 0.32, eh * 0.5);
    ctx.stroke();
  }

  const by = -h * 1.15 - browsUp * 5.2 + closeAmt * (happyClose > 0.5 ? -1 : 3);
  ctx.strokeStyle = browColor;
  ctx.lineWidth = 2.5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-w * 0.48, by + (dir > 0 ? browTilt * -4 : browTilt * 4));
  ctx.quadraticCurveTo(0, by - 4.5, w * 0.48, by + (dir > 0 ? browTilt * 4 : browTilt * -4));
  ctx.stroke();

  ctx.restore();
}

function drawHand(ctx, opts) {
  const { x, y, rot = 0, scale = 1, skin = '#FCE0CC', shade = '#E4B193', pose = 'open', flip = 1 } = opts;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(flip * scale, scale);
  ctx.rotate(rot);

  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (pose === 'point') {
    for (let i = 0; i < 3; i++) {
      const fx = -5 + i * 7.5;
      fillStrokeRoundRect(ctx, fx, -2, 8.5, 16, 4.2, shade, INK, 1.7);
    }
    fillStrokeRoundRect(ctx, -18, -33, 10.5, 33, 5.2, skin, INK, 1.8);
    fillStrokeRoundRect(ctx, -16, -6, 30, 25, 11, skin, INK, 1.9);
    fillStrokeRoundRect(ctx, -20, -4, 16, 9, 4.5, skin, INK, 1.7);
    ctx.strokeStyle = 'rgba(255,244,230,0.65)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(-13, -25);
    ctx.lineTo(-13, -15);
    ctx.stroke();
  } else if (pose === 'thumbUp') {
    fillStrokeRoundRect(ctx, -14, -34, 11, 24, 5.5, skin, INK, 1.9);
    fillStrokeRoundRect(ctx, -16, -12, 34, 29, 12, skin, INK, 2);
    for (let i = 0; i < 4; i++) {
      fillStrokeRoundRect(ctx, 4, -10 + i * 7, 16, 8, 4, i % 2 === 0 ? skin : '#F5D2B8', INK, 1.5);
    }
    ctx.fillStyle = 'rgba(255,245,235,0.5)';
    ctx.beginPath();
    ctx.ellipse(-6, 4, 5, 8, 0, 0, Math.PI * 2);
    ctx.fill();
  } else if (pose === 'holdSide') {
    fillStrokeRoundRect(ctx, -10, -14, 22, 28, 9, skin, INK, 1.8);
    for (let i = 0; i < 3; i++) {
      fillStrokeRoundRect(ctx, -16, -11 + i * 8, 13, 7.5, 3.8, skin, INK, 1.5);
    }
    fillStrokeRoundRect(ctx, 2, -6, 12, 18, 5, shade, INK, 1.4);
  } else if (pose === 'chin') {
    fillStrokeRoundRect(ctx, -12, -16, 10, 22, 5, skin, INK, 1.7);
    fillStrokeRoundRect(ctx, -3, -19, 9.5, 24, 4.8, skin, INK, 1.7);
    fillStrokeRoundRect(ctx, -13, -2, 27, 25, 11, skin, INK, 1.8);
    fillStrokeRoundRect(ctx, 6, -12, 9, 18, 4.5, shade, INK, 1.6);
  } else {
    fillStrokeRoundRect(ctx, -15, -8, 30, 24, 11, skin, INK, 1.8);
    for (let i = 0; i < 3; i++) {
      fillStrokeRoundRect(ctx, -11 + i * 8.5, -20 + (i === 1 ? -3 : 0), 8, 18, 4, skin, INK, 1.5);
    }
    fillStrokeRoundRect(ctx, 11, -10, 8, 15, 4, skin, INK, 1.5);
  }

  ctx.restore();
}

// =========================================================================
// CHARACTER 1: 신입 (Rookie - Chestnut bob, amber clip, cream cardigan, coral lanyard)
// =========================================================================
function drawRookie(ctx, cfg) {
  const {
    x,
    y,
    scale = 1,
    headTilt = 0,
    bobY = 0,
    blink = 0,
    happyClose = 0,
    gazeX = 0,
    gazeY = 0,
    browsUp = 0,
    browTilt = 0,
    mouth = 'curious',
    sparkle = 0,
    blush = 0.55,
    armStyle = 'scene0',
    progress = 0,
    rimLeft = true,
  } = cfg;

  const skinBase = '#FCE0CC';
  const skinShade = '#E6B296';
  const hairBase = '#5A382A';
  const hairDark = '#3E231A';
  const hairMid = '#7D513C';
  const hairHighlight = '#F3C89E';
  const headY = -82;

  ctx.save();
  ctx.translate(x, y + bobY);
  ctx.scale(scale, scale);

  // Back hair layer (flows seamlessly down from crown behind shoulders!)
  ctx.save();
  ctx.translate(0, headY);
  ctx.rotate(headTilt);
  ctx.fillStyle = hairDark;
  ctx.beginPath();
  ctx.moveTo(-64, -18);
  ctx.bezierCurveTo(-78, 30, -84, 78, -68, 102);
  ctx.bezierCurveTo(-50, 118, 50, 118, 68, 102);
  ctx.bezierCurveTo(84, 78, 78, 30, 64, -18);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2.6;
  ctx.stroke();

  // Warm chestnut side depth
  ctx.fillStyle = hairBase;
  ctx.beginPath();
  ctx.moveTo(-58, -14);
  ctx.bezierCurveTo(-70, 26, -72, 72, -56, 94);
  ctx.quadraticCurveTo(-48, 78, -46, 22);
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(58, -14);
  ctx.bezierCurveTo(70, 26, 72, 72, 56, 94);
  ctx.quadraticCurveTo(48, 78, 46, 22);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // Torso / Shoulders — Cream knit cardigan over white shirt
  ctx.save();
  ctx.fillStyle = '#F6EFE4';
  ctx.beginPath();
  ctx.moveTo(-78, 108);
  ctx.bezierCurveTo(-74, 34, -64, 4, -26, -6);
  ctx.lineTo(26, -6);
  ctx.bezierCurveTo(64, 4, 74, 34, 78, 108);
  ctx.closePath();
  ctx.fill();

  ctx.save();
  ctx.clip();
  const cardShade = ctx.createLinearGradient(-74, 0, 74, 0);
  cardShade.addColorStop(0, 'rgba(255, 244, 224, 0.48)');
  cardShade.addColorStop(0.55, 'rgba(232, 212, 186, 0)');
  cardShade.addColorStop(1, 'rgba(196, 168, 138, 0.36)');
  ctx.fillStyle = cardShade;
  ctx.fillRect(-85, -12, 170, 130);

  ctx.strokeStyle = 'rgba(176, 146, 118, 0.24)';
  ctx.lineWidth = 1.2;
  for (let rx = -66; rx <= 66; rx += 14) {
    ctx.beginPath();
    ctx.moveTo(rx, 8);
    ctx.lineTo(rx * 1.08, 110);
    ctx.stroke();
  }

  // White shirt V-neck
  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.moveTo(-24, -8);
  ctx.lineTo(24, -8);
  ctx.lineTo(14, 48);
  ctx.lineTo(0, 62);
  ctx.lineTo(-14, 48);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = '#DFD1C0';
  ctx.lineWidth = 1.6;
  ctx.stroke();

  // Cardigan placket trim
  ctx.strokeStyle = '#D8C3AA';
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.moveTo(-22, -4);
  ctx.lineTo(0, 64);
  ctx.lineTo(22, -4);
  ctx.stroke();

  // Wooden buttons
  for (const by of [76, 98]) {
    ctx.fillStyle = '#B88459';
    ctx.beginPath();
    ctx.arc(0, by, 4.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#6B4830';
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  // Signature coral-terracotta lanyard & blank ID card (zero text)
  ctx.strokeStyle = '#DD6B56';
  ctx.lineWidth = 6.2;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-18, -10);
  ctx.quadraticCurveTo(-14, 42, -1, 70);
  ctx.moveTo(18, -10);
  ctx.quadraticCurveTo(14, 42, 1, 70);
  ctx.stroke();
  ctx.strokeStyle = '#B54B39';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(-18, -10);
  ctx.quadraticCurveTo(-14, 42, -1, 70);
  ctx.moveTo(18, -10);
  ctx.quadraticCurveTo(14, 42, 1, 70);
  ctx.stroke();
  fillStrokeRoundRect(ctx, -4, 67, 8, 8, 2, '#D8C3A4', '#705844', 1);
  fillStrokeRoundRect(ctx, -16, 74, 32, 22, 3, '#FFFDF9', '#8A6C5C', 1.2);
  ctx.fillStyle = '#DD6B56';
  ctx.fillRect(-15, 75, 30, 5);
  ctx.fillStyle = '#E8C5B0';
  ctx.beginPath();
  ctx.arc(-8, 87, 4, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#D5C2B4';
  ctx.fillRect(-1, 84, 11, 2.2);
  ctx.fillRect(-1, 88.5, 8, 2.2);

  if (rimLeft) {
    ctx.strokeStyle = 'rgba(255, 240, 200, 0.76)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(-72, 102);
    ctx.bezierCurveTo(-68, 36, -60, 8, -26, -4);
    ctx.stroke();
  }
  ctx.restore();

  ctx.strokeStyle = INK;
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.moveTo(-78, 108);
  ctx.bezierCurveTo(-74, 34, -64, 4, -26, -6);
  ctx.lineTo(26, -6);
  ctx.bezierCurveTo(64, 4, 74, 34, 78, 108);
  ctx.stroke();

  // Natural short tapered neck seamlessly shaded under the jaw
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(-14, -32);
  ctx.quadraticCurveTo(-13, -14, -17, 2);
  ctx.quadraticCurveTo(0, 14, 17, 2);
  ctx.quadraticCurveTo(13, -14, 14, -32);
  ctx.closePath();
  ctx.fillStyle = skinBase;
  ctx.fill();
  ctx.save();
  ctx.clip();
  const neckGrad = ctx.createLinearGradient(0, -30, 0, -4);
  neckGrad.addColorStop(0, skinShade);
  neckGrad.addColorStop(0.65, 'rgba(230, 178, 150, 0.45)');
  neckGrad.addColorStop(1, 'rgba(252, 224, 204, 0)');
  ctx.fillStyle = neckGrad;
  ctx.fillRect(-20, -34, 40, 34);
  ctx.restore();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2.1;
  ctx.beginPath();
  ctx.moveTo(-14, -28);
  ctx.quadraticCurveTo(-13, -14, -16, -2);
  ctx.moveTo(14, -28);
  ctx.quadraticCurveTo(13, -14, 16, -2);
  ctx.stroke();
  ctx.restore();

  // White shirt collar flaps resting snugly around base of neck
  ctx.fillStyle = '#FFFFFF';
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.9;
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(s * 15, -10);
    ctx.lineTo(s * 30, -1);
    ctx.lineTo(s * 14, 16);
    ctx.lineTo(s * 3, 2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();

  // Head group
  ctx.save();
  ctx.translate(0, headY);
  ctx.rotate(headTilt);

  // Ears
  for (const s of [-1, 1]) {
    ctx.fillStyle = skinBase;
    ctx.beginPath();
    ctx.ellipse(s * 53, 15, 8.5, 12.5, s * -0.14, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.strokeStyle = '#D99F85';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(s * 53, 15, 4.2, 0.2, Math.PI - 0.2);
    ctx.stroke();
  }

  // Face silhouette
  ctx.fillStyle = skinBase;
  ctx.beginPath();
  ctx.moveTo(-53, -12);
  ctx.bezierCurveTo(-55, -58, -32, -74, 0, -74);
  ctx.bezierCurveTo(32, -74, 55, -58, 53, -12);
  ctx.bezierCurveTo(54, 24, 41, 48, 0, 62);
  ctx.bezierCurveTo(-41, 48, -54, 24, -53, -12);
  ctx.closePath();
  ctx.fill();

  ctx.save();
  ctx.clip();
  const faceGrad = ctx.createRadialGradient(-16, -18, 12, 0, 0, 76);
  faceGrad.addColorStop(0, 'rgba(255, 246, 232, 0.45)');
  faceGrad.addColorStop(0.72, 'rgba(236, 184, 152, 0)');
  faceGrad.addColorStop(1, 'rgba(220, 158, 128, 0.32)');
  ctx.fillStyle = faceGrad;
  ctx.fillRect(-62, -80, 124, 150);

  // Soft bang shadows on forehead
  ctx.fillStyle = 'rgba(196, 140, 114, 0.22)';
  ctx.beginPath();
  ctx.moveTo(-56, -14);
  ctx.quadraticCurveTo(-24, -8, -8, -22);
  ctx.quadraticCurveTo(10, -4, 30, -18);
  ctx.quadraticCurveTo(44, -6, 56, -18);
  ctx.lineTo(56, -78);
  ctx.lineTo(-56, -78);
  ctx.closePath();
  ctx.fill();

  // Warm rosy cheeks
  for (const s of [-1, 1]) {
    const blushGrad = ctx.createRadialGradient(s * 30, 22, 2, s * 30, 22, 18);
    blushGrad.addColorStop(0, `rgba(242, 142, 124, ${(blush * 0.65).toFixed(2)})`);
    blushGrad.addColorStop(1, 'rgba(242, 142, 124, 0)');
    ctx.fillStyle = blushGrad;
    ctx.beginPath();
    ctx.ellipse(s * 30, 22, 18, 11, 0, 0, Math.PI * 2);
    ctx.fill();

    if (mouth === 'joy') {
      ctx.strokeStyle = 'rgba(222, 112, 98, 0.45)';
      ctx.lineWidth = 1.3;
      ctx.lineCap = 'round';
      for (let i = -1; i <= 1; i++) {
        ctx.beginPath();
        ctx.moveTo(s * 30 + i * 5 - 1, 24);
        ctx.lineTo(s * 30 + i * 5 + 2, 19);
        ctx.stroke();
      }
    }
  }
  ctx.restore();

  // Jaw contour
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(-53, -10);
  ctx.bezierCurveTo(-54, 24, -41, 48, 0, 62);
  ctx.bezierCurveTo(41, 48, 54, 24, 53, -10);
  ctx.stroke();

  // Eyes
  drawEye(ctx, {
    x: -24,
    y: 7,
    w: 24,
    h: 17,
    dir: -1,
    gazeX,
    gazeY,
    blink,
    happyClose,
    sparkle,
    browsUp,
    browTilt,
    lashThickness: 3.1,
    browColor: '#4E3124',
  });
  drawEye(ctx, {
    x: 24,
    y: 7,
    w: 24,
    h: 17,
    dir: 1,
    gazeX,
    gazeY,
    blink,
    happyClose,
    sparkle,
    browsUp,
    browTilt,
    lashThickness: 3.1,
    browColor: '#4E3124',
  });

  // Delicate small nose
  ctx.fillStyle = 'rgba(220, 162, 134, 0.55)';
  ctx.beginPath();
  ctx.moveTo(1, 21);
  ctx.lineTo(4, 27);
  ctx.lineTo(-1, 28);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = '#9C6854';
  ctx.lineWidth = 1.4;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(2, 23);
  ctx.quadraticCurveTo(4, 27, 0, 28);
  ctx.stroke();

  // Expressive mouth (clean outer contour stroking!)
  ctx.save();
  ctx.translate(0, 41);
  ctx.strokeStyle = '#7D4138';
  ctx.lineWidth = 2.1;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (mouth === 'curious') {
    ctx.beginPath();
    ctx.moveTo(-7, 1);
    ctx.quadraticCurveTo(1, -2.5, 8, 2);
    ctx.stroke();
    ctx.fillStyle = '#E89B8D';
    ctx.beginPath();
    ctx.ellipse(2, 4.5, 3, 1.5, 0, 0, Math.PI * 2);
    ctx.fill();
  } else if (mouth === 'attentive') {
    ctx.fillStyle = '#D96E62';
    ctx.beginPath();
    ctx.ellipse(0, 1, 7.2, 5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.save();
    ctx.clip();
    ctx.fillStyle = '#F29A8C';
    ctx.beginPath();
    ctx.ellipse(0, 4.5, 5.4, 3.2, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    ctx.beginPath();
    ctx.ellipse(0, 1, 7.2, 5, 0, 0, Math.PI * 2);
    ctx.stroke();
  } else {
    // Radiant open Korean webtoon grin (properly strokes outer mouth curve!)
    const traceJoyMouth = () => {
      ctx.beginPath();
      ctx.moveTo(-16, -3);
      ctx.quadraticCurveTo(0, -1, 16, -3);
      ctx.bezierCurveTo(15, 13.5, -15, 13.5, -16, -3);
      ctx.closePath();
    };
    traceJoyMouth();
    ctx.fillStyle = '#C95A50';
    ctx.fill();
    ctx.save();
    ctx.clip();
    // Clean upper teeth strip
    ctx.fillStyle = '#FFFDF9';
    ctx.beginPath();
    ctx.moveTo(-16, -4);
    ctx.lineTo(16, -4);
    ctx.quadraticCurveTo(0, 2.5, -16, -4);
    ctx.fill();
    // Soft tongue arc at bottom
    ctx.fillStyle = '#EE968A';
    ctx.beginPath();
    ctx.ellipse(0, 11, 10, 6, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    // Crisp outer smile stroke
    traceJoyMouth();
    ctx.stroke();
  }
  ctx.restore();

  // Front hair crown & airy Korean bangs (smooth tapered curves, zero notches!)
  ctx.save();
  ctx.fillStyle = hairBase;
  ctx.beginPath();
  ctx.moveTo(-64, 18);
  ctx.bezierCurveTo(-72, -48, -48, -86, 0, -88);
  ctx.bezierCurveTo(48, -86, 72, -48, 64, 18);
  // Smooth right temple down to cheek lock
  ctx.bezierCurveTo(58, 36, 54, 18, 49, -12);
  // Tapered wispy Korean bangs across forehead
  ctx.quadraticCurveTo(36, -24, 24, -8);
  ctx.quadraticCurveTo(16, -26, 6, -12);
  ctx.quadraticCurveTo(-4, -30, -18, -10);
  ctx.quadraticCurveTo(-34, -26, -48, -10);
  ctx.bezierCurveTo(-54, 18, -58, 36, -64, 18);
  ctx.closePath();
  ctx.fill();

  // Soft side locks gently hugging cheeks
  ctx.beginPath();
  ctx.moveTo(-54, -22);
  ctx.bezierCurveTo(-66, 12, -62, 48, -43, 66);
  ctx.bezierCurveTo(-48, 42, -47, 14, -42, -16);
  ctx.closePath();
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(54, -22);
  ctx.bezierCurveTo(66, 12, 62, 48, 43, 66);
  ctx.bezierCurveTo(48, 42, 47, 14, 42, -16);
  ctx.closePath();
  ctx.fill();

  // Glossy tapered Korean webtoon hair highlight ribbons!
  const hs = Math.sin(progress * Math.PI * 2) * 2.5;
  drawTaperedRibbon(
    ctx,
    [
      [-44 + hs, -42],
      [-20 + hs, -58],
      [6 + hs, -46],
      [-18 + hs, -48],
    ],
    hairHighlight,
    0.78
  );
  drawTaperedRibbon(
    ctx,
    [
      [14 + hs, -45],
      [30 + hs, -51],
      [44 + hs, -34],
      [29 + hs, -42],
    ],
    hairHighlight,
    0.66
  );

  // Subtle hair strand flow lines
  ctx.strokeStyle = hairMid;
  ctx.lineWidth = 1.9;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-18, -78);
  ctx.quadraticCurveTo(-22, -46, -18, -14);
  ctx.moveTo(14, -78);
  ctx.quadraticCurveTo(18, -48, 12, -18);
  ctx.stroke();

  // Crisp hair crown contour
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(-64, 18);
  ctx.bezierCurveTo(-72, -48, -48, -86, 0, -88);
  ctx.bezierCurveTo(48, -86, 72, -48, 64, 18);
  ctx.stroke();

  // Iconic amber side hair clip
  ctx.save();
  ctx.translate(-37, -30);
  ctx.rotate(-0.34);
  fillStrokeRoundRect(ctx, -12, -4.2, 24, 8.4, 4.2, '#F6C456', INK, 1.5);
  ctx.fillStyle = '#FFF0B8';
  fillStrokeRoundRect(ctx, -8, -2.2, 9, 2.8, 1.4, '#FFF0B8', null);
  ctx.restore();

  // Playful soft ahoge tuft
  const tuftSway = Math.sin(progress * Math.PI * 2) * 0.08;
  ctx.save();
  ctx.translate(4, -86);
  ctx.rotate(tuftSway);
  ctx.fillStyle = hairBase;
  ctx.beginPath();
  ctx.moveTo(-6, 4);
  ctx.quadraticCurveTo(-2, -16, 16, -14);
  ctx.quadraticCurveTo(4, -6, 6, 4);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.9;
  ctx.stroke();
  ctx.restore();
  ctx.restore();
  ctx.restore(); // end head

  // Clean seamless sleeves & hands per scene
  if (armStyle === 'scene0') {
    const tap = Math.sin(progress * Math.PI * 4) * 3;
    drawSmoothSleeve(ctx, 56, 36, 76, 64, 42, -14 + tap, 26, '#F6EFE4', '#DFCDB4', '#FFFFFF');
    drawHand(ctx, { x: 37, y: -26 + tap, rot: -0.25, scale: 0.94, pose: 'chin', skin: skinBase, shade: skinShade });
  } else if (armStyle === 'scene1') {
    drawSmoothSleeve(ctx, 56, 32, 74, 58, 60, 74, 24, '#F6EFE4', '#DFCDB4', '#FFFFFF');
    drawHand(ctx, { x: 52, y: 74, rot: 0.14, scale: 0.88, pose: 'open', skin: skinBase, shade: skinShade });
  } else if (armStyle === 'scene2') {
    const bounce = Math.sin(progress * Math.PI * 4) * 4.5;
    drawSmoothSleeve(ctx, 58, 28, 108, 48, 118, -14 + bounce, 26, '#F6EFE4', '#DFCDB4', '#FFFFFF');
    drawHand(ctx, { x: 118, y: -32 + bounce, rot: 0.08, scale: 1.04, pose: 'thumbUp', skin: skinBase, shade: skinShade });
  }

  ctx.restore();
}

// =========================================================================
// CHARACTER 2: 선배 (Senior Mentor - Dark espresso sleek bob, round rose-gold glasses, sage blazer)
// =========================================================================
function drawSenior(ctx, cfg) {
  const {
    x,
    y,
    scale = 1,
    headTilt = 0,
    bobY = 0,
    blink = 0,
    happyClose = 0,
    gazeX = 0,
    gazeY = 0,
    mouth = 'smile',
    armMode = 'none',
    progress = 0,
    softFocus = false,
  } = cfg;

  const skinBase = '#F7D5BE';
  const skinShade = '#DEAD90';
  const hairBase = '#2F272A';
  const hairDark = '#1E181A';
  const hairRim = '#6A585E';
  const blazerBase = '#4B6E6B';
  const blazerShade = '#334D4B';
  const blazerLight = '#6E9591';
  const headY = -88;

  ctx.save();
  ctx.translate(x, y + bobY);
  ctx.scale(scale, scale);
  if (softFocus) ctx.globalAlpha = 0.94;

  // Seamless back hair silhouette (smoothly rounded, zero side notches!)
  ctx.save();
  ctx.translate(0, headY);
  ctx.rotate(headTilt);
  ctx.fillStyle = hairDark;
  ctx.beginPath();
  ctx.moveTo(-58, -30);
  ctx.bezierCurveTo(-72, 16, -68, 62, -52, 82);
  ctx.quadraticCurveTo(0, 92, 52, 82);
  ctx.bezierCurveTo(68, 62, 72, 16, 58, -30);
  ctx.bezierCurveTo(46, -92, -46, -92, -58, -30);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2.5;
  ctx.stroke();
  ctx.restore();

  // Tailored sage-teal blazer torso
  ctx.save();
  ctx.fillStyle = blazerBase;
  ctx.beginPath();
  ctx.moveTo(-84, 122);
  ctx.bezierCurveTo(-80, 36, -68, 4, -28, -8);
  ctx.lineTo(28, -8);
  ctx.bezierCurveTo(68, 4, 80, 36, 84, 122);
  ctx.closePath();
  ctx.fill();

  ctx.save();
  ctx.clip();
  const blGrad = ctx.createLinearGradient(-84, 0, 84, 0);
  blGrad.addColorStop(0, blazerLight);
  blGrad.addColorStop(0.38, blazerBase);
  blGrad.addColorStop(1, blazerShade);
  ctx.fillStyle = blGrad;
  ctx.fillRect(-90, -12, 180, 140);

  ctx.fillStyle = '#FBF6EE';
  ctx.beginPath();
  ctx.moveTo(-26, -12);
  ctx.lineTo(26, -12);
  ctx.lineTo(14, 118);
  ctx.lineTo(-14, 118);
  ctx.closePath();
  ctx.fill();

  // Mustard-gold lanyard & blank ID card
  ctx.strokeStyle = '#D99E3D';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(-19, -10);
  ctx.quadraticCurveTo(-13, 38, -1, 66);
  ctx.moveTo(19, -10);
  ctx.quadraticCurveTo(13, 38, 1, 66);
  ctx.stroke();
  fillStrokeRoundRect(ctx, -15, 70, 30, 20, 3, '#FFFDF9', '#8A6C5C', 1.2);
  ctx.fillStyle = '#D99E3D';
  ctx.fillRect(-14, 71, 28, 5);
  ctx.fillStyle = '#C9B29F';
  ctx.fillRect(0, 80, 10, 2.2);
  ctx.fillRect(0, 84, 7, 2.2);
  ctx.restore();

  ctx.strokeStyle = INK;
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.moveTo(-84, 122);
  ctx.bezierCurveTo(-80, 36, -68, 4, -28, -8);
  ctx.lineTo(28, -8);
  ctx.bezierCurveTo(68, 4, 80, 36, 84, 122);
  ctx.stroke();

  // Notched lapels
  ctx.fillStyle = '#3E5E5B';
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2;
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(s * 24, -10);
    ctx.lineTo(s * 42, 18);
    ctx.lineTo(s * 28, 30);
    ctx.lineTo(s * 36, 44);
    ctx.lineTo(s * 12, 86);
    ctx.lineTo(s * 18, 2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  // Natural short tapered neck seamlessly shaded under the jaw
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(-13, -34);
  ctx.quadraticCurveTo(-12, -16, -16, 4);
  ctx.quadraticCurveTo(0, 14, 16, 4);
  ctx.quadraticCurveTo(12, -16, 13, -34);
  ctx.closePath();
  ctx.fillStyle = skinBase;
  ctx.fill();
  ctx.save();
  ctx.clip();
  const neckGrad = ctx.createLinearGradient(0, -32, 0, -4);
  neckGrad.addColorStop(0, skinShade);
  neckGrad.addColorStop(0.65, 'rgba(222, 173, 144, 0.45)');
  neckGrad.addColorStop(1, 'rgba(247, 213, 190, 0)');
  ctx.fillStyle = neckGrad;
  ctx.fillRect(-18, -36, 36, 36);
  ctx.restore();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(-13, -30);
  ctx.quadraticCurveTo(-12, -16, -15, -4);
  ctx.moveTo(13, -30);
  ctx.quadraticCurveTo(12, -16, 15, -4);
  ctx.stroke();
  ctx.restore();
  ctx.restore();

  // Head group
  ctx.save();
  ctx.translate(0, headY);
  ctx.rotate(headTilt);

  // Ears
  for (const s of [-1, 1]) {
    ctx.fillStyle = skinBase;
    ctx.beginPath();
    ctx.ellipse(s * 50, 15, 8.2, 12, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  // Face
  ctx.fillStyle = skinBase;
  ctx.beginPath();
  ctx.moveTo(-50, -12);
  ctx.bezierCurveTo(-52, -58, -30, -76, 0, -76);
  ctx.bezierCurveTo(30, -76, 52, -58, 50, -12);
  ctx.bezierCurveTo(50, 28, 36, 50, 0, 64);
  ctx.bezierCurveTo(-36, 50, -50, 28, -50, -12);
  ctx.closePath();
  ctx.fill();

  ctx.save();
  ctx.clip();
  const fg = ctx.createRadialGradient(-16, -16, 12, 0, 0, 74);
  fg.addColorStop(0, 'rgba(255, 245, 230, 0.35)');
  fg.addColorStop(1, 'rgba(212, 156, 130, 0.28)');
  ctx.fillStyle = fg;
  ctx.fillRect(-58, -80, 116, 150);

  for (const s of [-1, 1]) {
    const bg = ctx.createRadialGradient(s * 29, 23, 2, s * 29, 23, 16);
    bg.addColorStop(0, 'rgba(232, 148, 132, 0.38)');
    bg.addColorStop(1, 'rgba(232, 148, 132, 0)');
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.ellipse(s * 29, 23, 16, 9.5, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  ctx.strokeStyle = INK;
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(-50, -10);
  ctx.bezierCurveTo(-50, 28, -36, 50, 0, 64);
  ctx.bezierCurveTo(36, 50, 50, 28, 50, -10);
  ctx.stroke();

  // Calm kind eyes
  drawEye(ctx, {
    x: -22,
    y: 8,
    w: 22,
    h: 14.5,
    dir: -1,
    irisTop: '#2B2223',
    irisMid: '#5E4A42',
    irisBot: '#A3806B',
    gazeX,
    gazeY,
    blink,
    happyClose,
    lashThickness: 2.8,
    browColor: '#2B2324',
  });
  drawEye(ctx, {
    x: 22,
    y: 8,
    w: 22,
    h: 14.5,
    dir: 1,
    irisTop: '#2B2223',
    irisMid: '#5E4A42',
    irisBot: '#A3806B',
    gazeX,
    gazeY,
    blink,
    happyClose,
    lashThickness: 2.8,
    browColor: '#2B2324',
  });

  // Round rose-gold eyeglasses centered smoothly over eyes
  const sheenShift = Math.sin(progress * Math.PI * 2) * 3;
  ctx.save();
  for (const gx of [-22, 22]) {
    ctx.fillStyle = 'rgba(255, 250, 238, 0.14)';
    ctx.beginPath();
    ctx.arc(gx, 9, 17, 0, Math.PI * 2);
    ctx.fill();
    ctx.save();
    ctx.clip();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.36)';
    ctx.beginPath();
    ctx.moveTo(gx - 12 + sheenShift, -10);
    ctx.lineTo(gx - 5 + sheenShift, -10);
    ctx.lineTo(gx + 6 + sheenShift, 28);
    ctx.lineTo(gx - 1 + sheenShift, 28);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    ctx.strokeStyle = '#B87B54';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(gx, 9, 17, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.moveTo(-5, 8);
  ctx.quadraticCurveTo(0, 4, 5, 8);
  ctx.moveTo(-39, 7);
  ctx.lineTo(-50, 9);
  ctx.moveTo(39, 7);
  ctx.lineTo(50, 9);
  ctx.stroke();
  ctx.restore();

  // Nose
  ctx.strokeStyle = '#9E6D5A';
  ctx.lineWidth = 1.4;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(0, 23);
  ctx.quadraticCurveTo(-2, 28, 2, 29.5);
  ctx.stroke();

  // Warm reassuring smile
  ctx.save();
  ctx.translate(0, 43);
  ctx.strokeStyle = '#7D463D';
  ctx.lineWidth = 2;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (mouth === 'explain') {
    const traceExp = () => {
      ctx.beginPath();
      ctx.moveTo(-11, -1);
      ctx.quadraticCurveTo(0, 1, 11, -1);
      ctx.quadraticCurveTo(8, 10, -8, 10);
      ctx.closePath();
    };
    traceExp();
    ctx.fillStyle = '#D26E63';
    ctx.fill();
    ctx.save();
    ctx.clip();
    ctx.fillStyle = '#FFFDF9';
    ctx.fillRect(-10, -2, 20, 4.2);
    ctx.restore();
    traceExp();
    ctx.stroke();
  } else {
    ctx.beginPath();
    ctx.moveTo(-12, -1);
    ctx.quadraticCurveTo(0, 9.5, 12, -1);
    ctx.stroke();
  }
  ctx.restore();

  // Smooth parted espresso crown & face-framing layered bangs (zero notches!)
  ctx.fillStyle = hairBase;
  ctx.beginPath();
  ctx.moveTo(-58, 18);
  ctx.bezierCurveTo(-68, -46, -46, -88, 0, -90);
  ctx.bezierCurveTo(46, -88, 68, -46, 58, 18);
  ctx.bezierCurveTo(54, 42, 48, 18, 46, -16);
  ctx.quadraticCurveTo(22, -32, -6, -42);
  ctx.quadraticCurveTo(-20, -24, -45, -14);
  ctx.bezierCurveTo(-50, 18, -54, 42, -58, 18);
  ctx.closePath();
  ctx.fill();

  // Soft glossy highlight ribbon on senior's dark bob
  drawTaperedRibbon(
    ctx,
    [
      [-38, -48],
      [-6, -64],
      [30, -48],
      [-4, -52],
    ],
    hairRim,
    0.8
  );

  // Subtle side framing strand
  ctx.fillStyle = hairBase;
  ctx.beginPath();
  ctx.moveTo(-48, -28);
  ctx.bezierCurveTo(-58, 8, -55, 42, -41, 60);
  ctx.bezierCurveTo(-46, 36, -45, 10, -39, -18);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = INK;
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(-58, 18);
  ctx.bezierCurveTo(-68, -46, -46, -88, 0, -90);
  ctx.bezierCurveTo(46, -88, 68, -46, 58, 18);
  ctx.stroke();

  ctx.restore(); // end head

  if (armMode === 'approve') {
    const wave = Math.sin(progress * Math.PI * 3) * 3;
    drawSmoothSleeve(ctx, -56, 36, -88, 52, -74, 18 + wave, 24, blazerBase, blazerShade, '#FBF6EE');
    drawHand(ctx, { x: -72, y: 2 + wave, rot: -0.22, scale: 0.9, pose: 'thumbUp', flip: -1, skin: skinBase, shade: skinShade });
  }

  ctx.restore();
}

// =========================================================================
// SCENE 0: 신입이 서류 보고 궁금해함
// =========================================================================
function paintScene0(ctx, progress) {
  const t = progress * Math.PI * 2;
  drawOfficeBackground(ctx, progress, 0);

  drawBackChair(ctx, 356, 224, 1.08, '#7A8C87');

  const aura = ctx.createRadialGradient(356, 174, 24, 356, 174, 230);
  aura.addColorStop(0, 'rgba(255, 239, 200, 0.36)');
  aura.addColorStop(1, 'rgba(255, 239, 200, 0)');
  ctx.fillStyle = aura;
  ctx.fillRect(120, 0, 480, 320);

  const headTilt = -0.1 + Math.sin(t) * 0.025;
  const bobY = Math.sin(t) * 2.4;
  const blink = blinkAmount(progress, [0.36, 0.86], 0.055);
  drawRookie(ctx, {
    x: 356,
    y: 230,
    scale: 1.04,
    headTilt,
    bobY,
    blink,
    gazeX: 0.38,
    gazeY: 0.42,
    browsUp: 0.55,
    browTilt: 0.68,
    mouth: 'curious',
    blush: 0.5,
    armStyle: 'scene0',
    progress,
  });

  drawDeskAndProps(ctx, progress, 0);

  // Stacked paper folders neatly left of raised documents
  ctx.save();
  ctx.translate(154, 266);
  ctx.rotate(-0.08);
  fillStrokeRoundRect(ctx, -4, 4, 102, 60, 4, '#E8DFD2', INK, 1.5);
  fillStrokeRoundRect(ctx, -2, 1, 100, 60, 4, '#F5ECE0', INK, 1.5);
  ctx.rotate(0.06);
  fillStrokeRoundRect(ctx, 0, -4, 98, 60, 4, '#FFFDF9', INK, 1.8);
  ctx.fillStyle = '#E59F66';
  ctx.fillRect(8, 5, 32, 7);
  drawAbstractDocLines(ctx, 10, 22, 76, 4, 9.2, '#D2C0AC', { row: 1, color: '#FDE8BF', lineColor: '#C58A48' });
  ctx.restore();

  // Prominent document packet held by Rookie
  const holdBob = Math.sin(t + 0.5) * 3.2;
  ctx.save();
  ctx.translate(274, 236 + holdBob);
  ctx.rotate(-0.15);
  ctx.save();
  ctx.rotate(-0.1);
  fillStrokeRoundRect(ctx, -44, -46, 92, 108, 5, '#F3E7D8', INK, 1.7);
  ctx.restore();
  fillStrokeRoundRect(ctx, -42, -52, 92, 112, 5, '#FFFDF8', INK, 2.2);
  ctx.fillStyle = '#E17A63';
  roundRectPath(ctx, -32, -42, 38, 10, 3);
  ctx.fill();
  drawAbstractDocLines(ctx, -30, -20, 68, 6, 11.5, '#D4C2AE', { row: 2, color: '#FFE8B8', lineColor: '#BD7E3B' });
  ctx.strokeStyle = '#7E8E91';
  ctx.lineWidth = 2.2;
  roundRectPath(ctx, 28, -56, 10, 24, 5);
  ctx.stroke();
  ctx.restore();

  drawHand(ctx, { x: 234, y: 246 + holdBob, rot: -0.22, scale: 0.96, pose: 'holdSide', flip: -1 });

  // Animated temple sweatdrop
  const dropSlide = progress * 8;
  ctx.save();
  ctx.translate(414, 118 + dropSlide);
  ctx.globalAlpha = 0.88 - Math.abs(progress - 0.5) * 0.4;
  ctx.fillStyle = '#B8E0F4';
  ctx.strokeStyle = '#5B8AA6';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(0, -10);
  ctx.bezierCurveTo(7, -1, 8, 8, 0, 10);
  ctx.bezierCurveTo(-8, 8, -7, -1, 0, -10);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.arc(-2, 3, 2, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Seamless pro-comic scalloped thought cloud (pure pictorial icon, ZERO text!)
  const bubBob = Math.sin(t) * 6;
  const bx = 508;
  const by = 114 + bubBob;
  for (const [tx, ty, tr, ph] of [
    [438, 158, 6, 0.2],
    [458, 142, 9.5, 0.5],
  ]) {
    const py = ty + Math.sin(t + ph) * 3;
    ctx.fillStyle = '#FFFDF8';
    ctx.strokeStyle = '#B88464';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(tx, py, tr, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  ctx.save();
  ctx.translate(bx, by);
  const puffs = [
    [-32, 4, 22],
    [-12, -16, 25],
    [18, -14, 24],
    [36, 4, 21],
    [18, 22, 22],
    [-14, 22, 22],
  ];
  // Soft shadow
  ctx.fillStyle = 'rgba(130, 88, 56, 0.14)';
  for (const [cx, cy, r] of puffs) {
    ctx.beginPath();
    ctx.arc(cx + 3, cy + 5, r, 0, Math.PI * 2);
    ctx.fill();
  }
  // Outer outline pass (all circles stroked thickly behind clean white fill = seamless cloud!)
  ctx.fillStyle = '#B88464';
  for (const [cx, cy, r] of puffs) {
    ctx.beginPath();
    ctx.arc(cx, cy, r + 2.4, 0, Math.PI * 2);
    ctx.fill();
  }
  // Clean solid white interior fill
  ctx.fillStyle = '#FFFDF8';
  for (const [cx, cy, r] of puffs) {
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
  }
  // Miniature document + animated magnifying glass icon
  fillStrokeRoundRect(ctx, -20, -18, 30, 36, 3.5, '#F5E7D2', '#8F6A52', 1.6);
  drawAbstractDocLines(ctx, -14, -8, 18, 3, 7, '#BE9B80');
  const lx = Math.cos(t) * 6 + 10;
  const ly = Math.sin(t) * 5 + 2;
  ctx.strokeStyle = '#DD7A54';
  ctx.lineWidth = 4;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(lx + 8, ly + 8);
  ctx.lineTo(lx + 18, ly + 18);
  ctx.stroke();
  ctx.fillStyle = 'rgba(206, 236, 245, 0.72)';
  ctx.strokeStyle = '#DD7A54';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(lx, ly, 12, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,0.8)';
  ctx.beginPath();
  ctx.arc(lx - 4, ly - 4, 3, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Pulsing curiosity dots near temple
  for (let i = 0; i < 3; i++) {
    const pulse = 0.65 + 0.35 * Math.sin(t * 2 - i * 1.1);
    ctx.fillStyle = '#E0974A';
    ctx.globalAlpha = pulse;
    ctx.beginPath();
    ctx.arc(430 + i * 11, 88 - i * 6, 3.2 + (i === 2 ? 1.2 : 0), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

// =========================================================================
// SCENE 1: 선배가 매뉴얼 가리키며 안내
// =========================================================================
function paintScene1(ctx, progress) {
  const t = progress * Math.PI * 2;
  drawOfficeBackground(ctx, progress, 1);

  drawBackChair(ctx, 258, 224, 1.0, '#7A8C87');

  const warmGlow = ctx.createRadialGradient(392, 220, 30, 392, 220, 260);
  warmGlow.addColorStop(0, 'rgba(255, 242, 204, 0.44)');
  warmGlow.addColorStop(1, 'rgba(255, 242, 204, 0)');
  ctx.fillStyle = warmGlow;
  ctx.fillRect(120, 0, 560, 330);

  const senBlink = blinkAmount(progress, [0.58], 0.055);
  const senNod = Math.sin(t) * 0.025;
  drawSenior(ctx, {
    x: 528,
    y: 214,
    scale: 1.03,
    headTilt: -0.08 + senNod,
    bobY: Math.sin(t + 0.4) * 2,
    blink: senBlink,
    gazeX: -0.58,
    gazeY: 0.35,
    mouth: Math.sin(t * 2) > 0.1 ? 'explain' : 'smile',
    armMode: 'none',
    progress,
  });

  const rookBlink = blinkAmount(progress, [0.22, 0.88], 0.05);
  const nod = Math.sin(t * 2 - 0.6) * 0.036;
  const ahaRise = smooth((progress - 0.25) / 0.5);
  drawRookie(ctx, {
    x: 262,
    y: 232,
    scale: 0.96,
    headTilt: 0.07 + nod,
    bobY: Math.sin(t) * 2,
    blink: rookBlink,
    gazeX: 0.52,
    gazeY: 0.25 + Math.sin(t) * 0.2,
    browsUp: 0.32 + ahaRise * 0.26,
    browTilt: -0.25,
    mouth: 'attentive',
    blush: 0.52,
    armStyle: 'scene1',
    progress,
  });

  drawDeskAndProps(ctx, progress, 1);

  // Open Ring-Bound TRAINING MANUAL standing tilted on desk (center!)
  ctx.save();
  ctx.translate(394, 286);
  ctx.fillStyle = 'rgba(72, 42, 24, 0.26)';
  ctx.beginPath();
  ctx.ellipse(0, 32, 120, 12, 0, 0, Math.PI * 2);
  ctx.fill();

  fillStrokeRoundRect(ctx, -112, -50, 224, 80, 8, '#4F7773', INK, 2.2);

  ctx.save();
  ctx.fillStyle = '#FFFDF8';
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.9;
  ctx.beginPath();
  ctx.moveTo(-102, -44);
  ctx.quadraticCurveTo(-51, -52, 0, -42);
  ctx.lineTo(0, 24);
  ctx.quadraticCurveTo(-51, 14, -102, 22);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(0, -42);
  ctx.quadraticCurveTo(51, -52, 102, -44);
  ctx.lineTo(102, 22);
  ctx.quadraticCurveTo(51, 14, 0, 24);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Left page diagram (pure visual shapes, zero text)
  fillStrokeRoundRect(ctx, -90, -34, 76, 26, 4, '#E8F0ED', '#98B2A9', 1.2);
  ctx.fillStyle = '#6D968D';
  ctx.beginPath();
  ctx.arc(-74, -21, 7.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#E09D58';
  ctx.fillRect(-60, -26, 36, 5);
  ctx.fillStyle = '#B8CCC4';
  ctx.fillRect(-60, -18, 26, 4);
  drawAbstractDocLines(ctx, -88, 2, 72, 2, 9, '#CFC0AC');

  // Right page highlighted strip pointed at by Senior
  const pulseGlow = 0.5 + 0.5 * Math.sin(progress * Math.PI * 4);
  drawAbstractDocLines(ctx, 14, -32, 76, 5, 10.5, '#D2C2AE', {
    row: 2,
    color: `rgba(255, 214, 118, ${(0.58 + pulseGlow * 0.34).toFixed(2)})`,
    lineColor: '#B57428',
  });

  // Ring-binder spirals
  ctx.strokeStyle = '#9BA5A8';
  ctx.lineWidth = 2.4;
  for (const ry of [-33, -17, -1, 14]) {
    ctx.beginPath();
    ctx.arc(0, ry, 6.5, -Math.PI * 0.75, Math.PI * 0.75);
    ctx.stroke();
  }
  ctx.restore();

  // Radiating highlight ring right at the fingertip!
  const ringR = 12 + ((progress * 2) % 1) * 18;
  const ringAlpha = 1 - ((progress * 2) % 1);
  ctx.strokeStyle = `rgba(232, 146, 58, ${(ringAlpha * 0.78).toFixed(2)})`;
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.arc(46, -11, ringR, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  // Senior's smooth pointing arm from blazer shoulder down to the highlighted manual line
  const tap = Math.sin(progress * Math.PI * 4) * 4;
  drawSmoothSleeve(ctx, 566, 240, 526, 272, 482, 268 + tap * 0.5, 26, '#4B6E6B', '#334D4B', '#FBF6EE');
  drawHand(ctx, {
    x: 464,
    y: 280 + tap * 0.7,
    rot: -0.95,
    scale: 0.96,
    pose: 'point',
    skin: '#F7D5BE',
    shade: '#DEAD90',
  });

  // Gentle realization rays & sparkles near rookie's temple
  ctx.save();
  ctx.strokeStyle = '#E8A54B';
  ctx.lineWidth = 2.5;
  ctx.lineCap = 'round';
  ctx.globalAlpha = 0.55 + ahaRise * 0.4;
  const burstX = 196;
  const burstY = 96;
  for (const ang of [-2.4, -1.9, -1.4]) {
    const r1 = 10;
    const r2 = 22 + Math.sin(t * 2) * 3;
    ctx.beginPath();
    ctx.moveTo(burstX + Math.cos(ang) * r1, burstY + Math.sin(ang) * r1);
    ctx.lineTo(burstX + Math.cos(ang) * r2, burstY + Math.sin(ang) * r2);
    ctx.stroke();
  }
  ctx.restore();

  drawSparkle(ctx, 208, 76, 7 + Math.sin(t * 2) * 2.5, '#FFF8DA', '#E5A241', t * 0.5, 0.45 + ahaRise * 0.55);
  drawSparkle(ctx, 442, 258 + tap * 0.5, 5.5 + Math.cos(t * 2) * 1.8, '#FFF9E0', '#E59F3E', -t * 0.4, 0.8);
}

// =========================================================================
// SCENE 2: 신입이 업무 완료
// =========================================================================
function paintScene2(ctx, progress) {
  const t = progress * Math.PI * 2;
  drawOfficeBackground(ctx, progress, 2);

  // Uplifting golden sunburst rays softly rotating behind rookie
  ctx.save();
  ctx.translate(390, 174);
  const rayCount = 12;
  ctx.rotate(t * 0.08);
  for (let i = 0; i < rayCount; i++) {
    const a1 = (i * Math.PI * 2) / rayCount;
    const a2 = a1 + (Math.PI / rayCount) * 0.55;
    const grad = ctx.createRadialGradient(0, 0, 20, 0, 0, 320);
    grad.addColorStop(0, 'rgba(255, 232, 160, 0.34)');
    grad.addColorStop(0.65, 'rgba(255, 224, 150, 0.12)');
    grad.addColorStop(1, 'rgba(255, 224, 150, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, 320, a1, a2);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  // Senior Mentor smiling proudly in background right with connected sleeve!
  const senBlink = blinkAmount(progress, [0.46], 0.05);
  drawSenior(ctx, {
    x: 622,
    y: 230,
    scale: 0.78,
    headTilt: -0.05,
    bobY: Math.sin(t + 0.5) * 2,
    blink: senBlink,
    happyClose: smooth(Math.sin(t) - 0.15) * 0.55,
    gazeX: -0.5,
    gazeY: 0.05,
    mouth: 'smile',
    armMode: 'approve',
    progress,
    softFocus: true,
  });

  drawBackChair(ctx, 386, 228, 1.06, '#7A8C87');

  const joyfulBounce = Math.abs(Math.sin(t * 2)) * -5.5;
  const happyClose = progress > 0.32 && progress < 0.56 ? smooth(Math.sin(((progress - 0.32) / 0.24) * Math.PI)) : 0;
  const blink = blinkAmount(progress, [0.85], 0.05);

  drawRookie(ctx, {
    x: 386,
    y: 226,
    scale: 1.05,
    headTilt: Math.sin(t) * 0.05,
    bobY: joyfulBounce,
    blink,
    happyClose,
    gazeX: 0.05,
    gazeY: -0.05,
    browsUp: 0.62,
    browTilt: -0.32,
    mouth: 'joy',
    sparkle: 0.9,
    blush: 0.85,
    armStyle: 'scene2',
    progress,
  });

  drawDeskAndProps(ctx, progress, 2);

  // Completed Document Folder proudly held up on viewer's left with emerald CHECK SEAL
  const docFloat = joyfulBounce * 0.6;
  ctx.save();
  ctx.translate(288, 248 + docFloat);
  ctx.rotate(-0.1);
  const dGlow = ctx.createRadialGradient(0, -10, 12, 0, -10, 82);
  dGlow.addColorStop(0, 'rgba(255, 244, 198, 0.72)');
  dGlow.addColorStop(1, 'rgba(255, 244, 198, 0)');
  ctx.fillStyle = dGlow;
  ctx.beginPath();
  ctx.arc(0, -10, 82, 0, Math.PI * 2);
  ctx.fill();

  fillStrokeRoundRect(ctx, -50, -56, 102, 114, 6, '#5E9281', INK, 2.2);
  fillStrokeRoundRect(ctx, -44, -48, 92, 102, 4, '#FFFDF9', INK, 1.9);
  ctx.fillStyle = '#E8F4EE';
  ctx.fillRect(-35, -39, 74, 12);
  drawAbstractDocLines(ctx, -34, -18, 70, 4, 11, '#C9BEB0');

  const sealScale = 1 + Math.sin(t * 2) * 0.06;
  ctx.save();
  ctx.translate(16, 14);
  ctx.scale(sealScale, sealScale);
  ctx.fillStyle = '#4B9E78';
  ctx.strokeStyle = '#FFFDF9';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(0, 0, 23, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.strokeStyle = '#2F6E51';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.arc(0, 0, 23, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = 4.6;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(-10, 1);
  ctx.lineTo(-2.5, 8.5);
  ctx.lineTo(11, -7);
  ctx.stroke();
  ctx.restore();
  ctx.restore();

  drawHand(ctx, { x: 242, y: 256 + docFloat, rot: -0.18, scale: 0.96, pose: 'holdSide', flip: -1 });

  // Animated floating sparkles around Rookie & completed badge
  const sparkles = [
    [220, 122, 13, 0.0],
    [276, 72, 9, 1.1],
    [496, 86, 14, 2.0],
    [548, 152, 10, 3.3],
    [328, 224, 8, 4.2],
    [474, 212, 9, 2.6],
    [192, 214, 8, 5.0],
  ];
  for (const [sx, sy, sr, ph] of sparkles) {
    const pulse = 0.5 + 0.5 * Math.sin(t * 2 + ph);
    drawSparkle(ctx, sx, sy + Math.sin(t + ph) * 5, sr * (0.65 + pulse * 0.45), '#FFFBE4', '#E5A23E', t * 0.4 + ph, 0.55 + pulse * 0.45);
  }

  // Cheerful pastel floating confetti petals (cleanly away from characters' hair!)
  const confetti = [
    [156, 56, '#F2B862', 12, 6, 0.4],
    [244, 40, '#78B69A', 10, 5, -0.5],
    [322, 34, '#EC8B75', 11, 5.5, 0.8],
    [468, 44, '#F7CE68', 13, 6, -0.3],
    [542, 66, '#78B69A', 9, 5, 0.9],
    [712, 82, '#EC8B75', 10, 5, -0.7],
    [146, 142, '#F7CE68', 10, 5, 0.2],
  ];
  for (const [cx, cy, col, cw, ch, rot] of confetti) {
    const yy = cy + Math.sin(t + rot * 4) * 14;
    const xx = cx + Math.cos(t + rot * 2) * 8;
    ctx.save();
    ctx.translate(xx, yy);
    ctx.rotate(rot + t * 0.5 * Math.sign(rot || 1));
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.ellipse(0, 0, cw * 0.55, ch * 0.55, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

function drawSubtitleSafeVignette(ctx) {
  const grad = ctx.createLinearGradient(0, 326, 0, H);
  grad.addColorStop(0, 'rgba(46, 28, 18, 0)');
  grad.addColorStop(0.24, 'rgba(46, 28, 18, 0.14)');
  grad.addColorStop(1, 'rgba(34, 20, 13, 0.42)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 326, W, H - 326);

  ctx.strokeStyle = 'rgba(255, 240, 214, 0.24)';
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, W - 2, H - 2);
}

// =========================================================================
// 콘텐츠별 그림: 배경 5종 · 동작 5종 · 소품 5종 (문장 내용에 따라 선택)
// =========================================================================
const BG_NAMES = ['사무실', '작업장', '창고', '회의실', '교육장'];
const ACTION_NAMES = ['설명', '확인', '조립', '기록', '멈춤'];
const PROP_NAMES = ['공구', '서류', '상자', '보호구', '모니터'];

function drawVisualBackground(ctx, bg, progress) {
  const t = progress * Math.PI * 2;
  const palettes = {
    사무실: ['#EAF2FB', '#D6E4F3', '#C5D3E2', '#3F6FA8'],
    작업장: ['#F5EFE5', '#E3D8C6', '#BBAF9D', '#B5652A'],
    창고: ['#EEF3F1', '#D6E1DE', '#A9B9B4', '#4C7F6C'],
    회의실: ['#EDF4F1', '#D2E6DF', '#B4C9C3', '#2F7A6B'],
    교육장: ['#FBF3E4', '#EFDEC1', '#D6C2A2', '#A86A2C'],
  };
  const [c0, c1, floor, accent] = palettes[bg] || palettes.사무실;

  const wall = ctx.createLinearGradient(0, 0, 0, 322);
  wall.addColorStop(0, c0);
  wall.addColorStop(1, c1);
  ctx.fillStyle = wall;
  ctx.fillRect(0, 0, W, 322);
  ctx.fillStyle = floor;
  ctx.fillRect(0, 318, W, H - 318);
  ctx.fillStyle = 'rgba(58, 38, 32, 0.18)';
  ctx.fillRect(0, 318, W, 5);

  if (bg === '사무실') {
    fillStrokeRoundRect(ctx, 46, 34, 232, 168, 10, '#F9FCFF', INK_BG, 1.6);
    const sky = ctx.createLinearGradient(0, 34, 0, 202);
    sky.addColorStop(0, '#A9D6EE');
    sky.addColorStop(1, '#FFE3B8');
    ctx.fillStyle = sky;
    ctx.fillRect(54, 42, 216, 152);
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.beginPath();
    ctx.arc(126 + Math.sin(t) * 6, 86, 20, 0, Math.PI * 2);
    ctx.arc(148 + Math.sin(t) * 6, 80, 24, 0, Math.PI * 2);
    ctx.arc(172 + Math.sin(t) * 6, 88, 18, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#9DB9A0';
    for (let gx = 74; gx < 270; gx += 26) {
      ctx.beginPath();
      ctx.arc(gx, 196, 20, Math.PI, 0);
      ctx.fill();
    }
    ctx.strokeStyle = '#F7EFE3';
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(162, 42);
    ctx.lineTo(162, 194);
    ctx.moveTo(54, 118);
    ctx.lineTo(270, 118);
    ctx.stroke();
    // 화분
    fillStrokeRoundRect(ctx, 690, 248, 54, 62, 6, '#C97B5B', INK, 1.8);
    ctx.fillStyle = '#5E9A7A';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.6;
    for (const [lx, ly, rx, ry, rot] of [[716, 240, 26, 54, -0.3], [716, 238, 24, 58, 0.25], [716, 244, 20, 48, 0]]) {
      ctx.save();
      ctx.translate(lx, ly);
      ctx.rotate(rot);
      ctx.beginPath();
      ctx.ellipse(0, -ry * 0.5, rx * 0.55, ry * 0.6, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
    // 서류 캐비닛
    fillStrokeRoundRect(ctx, 44, 236, 120, 100, 6, '#DCE6F2', INK, 1.8);
    ctx.strokeStyle = INK_BG;
    for (let y = 260; y < 330; y += 28) {
      ctx.beginPath();
      ctx.moveTo(52, y);
      ctx.lineTo(156, y);
      ctx.stroke();
    }
  } else if (bg === '작업장') {
    // 공구 걸이판
    fillStrokeRoundRect(ctx, 50, 40, 270, 150, 8, '#D8C7AE', INK, 1.8);
    ctx.fillStyle = 'rgba(90, 62, 40, 0.12)';
    for (let x = 62; x < 312; x += 18) {
      for (let y = 52; y < 182; y += 18) ctx.fillRect(x, y, 3, 3);
    }
    // 걸린 공구 실루엣
    ctx.strokeStyle = INK;
    ctx.lineWidth = 6;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(92, 70);
    ctx.lineTo(92, 152);
    ctx.moveTo(80, 70);
    ctx.lineTo(104, 70);
    ctx.moveTo(140, 76);
    ctx.lineTo(140, 160);
    ctx.moveTo(126, 76);
    ctx.lineTo(154, 76);
    ctx.stroke();
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(190, 72);
    ctx.lineTo(210, 160);
    ctx.moveTo(232, 72);
    ctx.lineTo(212, 160);
    ctx.stroke();
    fillStrokeRoundRect(ctx, 260, 70, 40, 40, 4, '#F0B84E', INK, 1.8);
    fillStrokeRoundRect(ctx, 268, 110, 24, 42, 4, '#9BB8C9', INK, 1.6);
    // 위험 표시 줄무늬
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 298, W, 22);
    ctx.clip();
    ctx.fillStyle = '#F2C14E';
    ctx.fillRect(0, 298, W, 22);
    ctx.fillStyle = '#3A2A1A';
    for (let x = -30; x < W + 30; x += 44) {
      ctx.beginPath();
      ctx.moveTo(x, 320);
      ctx.lineTo(x + 20, 298);
      ctx.lineTo(x + 40, 298);
      ctx.lineTo(x + 20, 320);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
    // 작업대
    fillStrokeRoundRect(ctx, 610, 258, 170, 24, 4, '#B98A5B', INK, 1.8);
    fillStrokeRoundRect(ctx, 622, 282, 16, 44, 3, '#8E6A46', INK, 1.6);
    fillStrokeRoundRect(ctx, 752, 282, 16, 44, 3, '#8E6A46', INK, 1.6);
    ctx.strokeStyle = accent;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(700, 232, 26, Math.PI * 0.9, Math.PI * 2.1);
    ctx.stroke();
  } else if (bg === '창고') {
    // 창고 선반 racks
    for (const rx of [34, 590]) {
      ctx.strokeStyle = '#5F7A72';
      ctx.lineWidth = 8;
      ctx.beginPath();
      ctx.moveTo(rx, 46);
      ctx.lineTo(rx, 318);
      ctx.moveTo(rx + 170, 46);
      ctx.lineTo(rx + 170, 318);
      ctx.stroke();
      ctx.lineWidth = 6;
      for (let y = 110; y <= 310; y += 62) {
        ctx.beginPath();
        ctx.moveTo(rx, y);
        ctx.lineTo(rx + 170, y);
        ctx.stroke();
      }
      for (let row = 0; row < 3; row++) {
        for (let col = 0; col < 2; col++) {
          const bx = rx + 14 + col * 80, by = 52 + row * 62 + 8;
          fillStrokeRoundRect(ctx, bx, by, 66, 44, 4, col ? '#D9A76C' : '#C99457', INK, 1.6);
          ctx.fillStyle = '#F2E3CB';
          ctx.fillRect(bx + 26, by, 14, 44);
        }
      }
    }
    // 롤러 셔터
    fillStrokeRoundRect(ctx, 250, 62, 300, 248, 6, '#C9D6D3', INK_BG, 1.6);
    ctx.strokeStyle = 'rgba(70, 95, 90, 0.35)';
    ctx.lineWidth = 2;
    for (let y = 76; y < 304; y += 14) {
      ctx.beginPath();
      ctx.moveTo(256, y);
      ctx.lineTo(544, y);
      ctx.stroke();
    }
    ctx.fillStyle = '#4C7F6C';
    ctx.fillRect(250, 56, 300, 12);
    // 바닥 팔레트
    ctx.strokeStyle = '#8A6A48';
    ctx.lineWidth = 5;
    for (let x = 260; x < 540; x += 44) {
      ctx.beginPath();
      ctx.moveTo(x, 322);
      ctx.lineTo(x + 18, 312);
      ctx.stroke();
    }
  } else if (bg === '회의실') {
    // 화이트보드
    fillStrokeRoundRect(ctx, 60, 38, 330, 178, 8, '#FFFFFF', '#5F7A72', 3);
    ctx.strokeStyle = accent;
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(90, 78);
    ctx.lineTo(240, 78);
    ctx.moveTo(90, 112);
    ctx.lineTo(200, 112);
    ctx.stroke();
    ctx.strokeStyle = '#D98B4A';
    ctx.beginPath();
    ctx.moveTo(90, 150);
    ctx.lineTo(170, 178);
    ctx.lineTo(240, 132);
    ctx.stroke();
    ctx.fillStyle = accent;
    for (let i = 0; i < 3; i++) ctx.fillRect(88 + i * 84, 186, 62, 12);
    // 벽시계
    ctx.fillStyle = '#FFFFFF';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(706, 92, 34, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(706, 92);
    ctx.lineTo(706 + Math.cos(t) * 16, 92 + Math.sin(t) * 16);
    ctx.moveTo(706, 92);
    ctx.lineTo(706, 72);
    ctx.stroke();
    // 긴 회의 테이블과 의자
    fillStrokeRoundRect(ctx, 150, 290, 500, 26, 8, '#B98A5B', INK, 1.8);
    for (const cx of [210, 400, 590]) {
      fillStrokeRoundRect(ctx, cx - 34, 268, 68, 24, 10, '#5F8C84', INK, 1.6);
      ctx.strokeStyle = INK;
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(cx - 22, 292);
      ctx.lineTo(cx - 22, 318);
      ctx.moveTo(cx + 22, 292);
      ctx.lineTo(cx + 22, 318);
      ctx.stroke();
    }
  } else {
    // 교육장: 프로젝터 스크린, 강단, 좌석, 현수막
    fillStrokeRoundRect(ctx, 236, 30, 328, 178, 8, '#FFFDF7', INK, 2);
    ctx.fillStyle = '#F7E7C9';
    ctx.fillRect(250, 44, 300, 150);
    ctx.fillStyle = accent;
    ctx.fillRect(276, 66, 170, 16);
    drawAbstractDocLines(ctx, 276, 104, 220, 4, 20, '#C7B092');
    ctx.fillStyle = '#3F6FA8';
    ctx.fillRect(512, 66, 34, 34);
    ctx.fillStyle = '#D98B4A';
    ctx.fillRect(512, 110, 34, 34);
    // 현수막
    fillStrokeRoundRect(ctx, 44, 44, 150, 44, 6, '#F2C14E', INK, 1.8);
    ctx.fillStyle = accent;
    for (let i = 0; i < 3; i++) ctx.fillRect(62 + i * 42, 58, 28, 16);
    // 강단
    fillStrokeRoundRect(ctx, 610, 214, 130, 88, 6, '#C99457', INK, 1.8);
    fillStrokeRoundRect(ctx, 624, 196, 100, 22, 5, '#E2B477', INK, 1.6);
    // 수강 좌석 줄
    for (const [sx, sy] of [[80, 282], [190, 282], [80, 320], [190, 320]]) {
      fillStrokeRoundRect(ctx, sx, sy - 16, 84, 22, 6, '#8FB3D9', INK, 1.6);
    }
  }
}

// 인물은 기존 신입·선배 그림을 쓰고 팔과 손에 든 물건만 동작마다 바꾼다
function drawVisualFigure(ctx, action, progress, index) {
  const t = progress * Math.PI * 2;
  const senior = index === 1;
  const look = { x: 300, y: 228, scale: 1.02, progress, bobY: Math.sin(t) * 2, blink: blinkAmount(progress, [0.4, 0.88], 0.055) };
  const down = action === '조립' || action === '기록';
  const headTilt = (down ? 0.08 : 0) + Math.sin(t) * 0.02;
  if (senior) drawSenior(ctx, { ...look, headTilt, gazeX: 0.5, gazeY: down ? 0.5 : 0.1, mouth: action === '설명' || action === '멈춤' ? 'explain' : 'smile' });
  else drawRookie(ctx, { ...look, headTilt, gazeX: 0.5, gazeY: down ? 0.5 : 0.1, browsUp: 0.3, browTilt: action === '멈춤' ? 0.5 : -0.2, armStyle: 'none', mouth: action === '멈춤' ? 'curious' : index === 2 ? 'joy' : 'attentive' });
}

function drawVisualDesk(ctx) {
  const wood = ctx.createLinearGradient(0, 292, 0, H);
  wood.addColorStop(0, '#E2B486');
  wood.addColorStop(0.25, '#B98658');
  wood.addColorStop(1, '#5D3C27');
  ctx.fillStyle = wood;
  ctx.fillRect(0, 292, W, H - 292);
  ctx.fillStyle = '#F2CEAA';
  ctx.fillRect(0, 292, W, 4);
}

function drawVisualAction(ctx, action, progress, index) {
  const t = progress * Math.PI * 2;
  const s = Math.sin(t * 2) * 4;
  const [sleeve, shade, cuff, skin, skinShade] = index === 1
    ? ['#4B6E6B', '#334D4B', '#FBF6EE', '#F7D5BE', '#DEAD90']
    : ['#F6EFE4', '#DFCDB4', '#FFFFFF', '#FCE0CC', '#E4B193'];
  const arm = (cx, cy, x, y) => drawSmoothSleeve(ctx, 354, 264, cx, cy, x, y, 26, sleeve, shade, cuff);
  const hand = (x, y, rot, pose, scale = 0.96, flip = 1) => drawHand(ctx, { x, y, rot, pose, scale, flip, skin, shade: skinShade });
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (action === '설명') {
    fillStrokeRoundRect(ctx, 424, 58, 132, 84, 18, '#FFFDF8', '#B88464', 2.4);
    ctx.fillStyle = '#FFFDF8';
    ctx.strokeStyle = '#B88464';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(444, 140);
    ctx.lineTo(424, 164);
    ctx.lineTo(472, 140);
    ctx.fill();
    ctx.stroke();
    ctx.fillRect(445, 134, 27, 7);
    drawAbstractDocLines(ctx, 444, 80, 90, 3, 20, '#D59A5C');
    arm(414, 282, 432, 232 + s);
    hand(438, 214 + s, 0.4, 'open');
  } else if (action === '확인') {
    arm(400, 300, 424, 276);
    ctx.save();
    ctx.translate(440, 218 + s * 0.4);
    ctx.rotate(0.06);
    fillStrokeRoundRect(ctx, -48, -62, 98, 126, 7, '#8A6A48', INK, 2.2);
    fillStrokeRoundRect(ctx, -40, -50, 82, 106, 3, '#FFFDF8', INK, 1.6);
    fillStrokeRoundRect(ctx, -18, -70, 38, 16, 5, '#9BA5A8', INK, 1.8);
    for (let i = 0; i < 3; i++) {
      const y = -34 + i * 30;
      fillStrokeRoundRect(ctx, -32, y, 18, 18, 3, '#E8F4EE', INK, 1.5);
      ctx.fillStyle = '#C9BEB0';
      ctx.fillRect(-6, y + 6, 38, 6);
      if (progress * 3 + 1 < i) continue;
      ctx.strokeStyle = '#2F8A5E';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(-29, y + 8);
      ctx.lineTo(-24, y + 14);
      ctx.lineTo(-13, y);
      ctx.stroke();
    }
    ctx.restore();
    hand(402, 272 + s * 0.4, 0.2, 'holdSide', 0.96, -1);
  } else if (action === '조립') {
    const turn = 0.5 + Math.sin(t) * 0.2;
    // 고정 블록과 볼트
    fillStrokeRoundRect(ctx, 424, 270, 128, 34, 5, '#AEB9C2', INK, 2.2);
    fillStrokeRoundRect(ctx, 436, 250, 104, 22, 4, '#C9D2D9', INK, 2);
    for (const x of [456, 520]) fillStrokeRoundRect(ctx, x - 9, 238, 18, 14, 3, '#E0A93A', INK, 1.8);
    ctx.save();
    ctx.translate(520, 240);
    ctx.rotate(turn);
    for (const [color, wide] of [[INK, 17], ['#7C93A6', 12]]) {
      ctx.strokeStyle = color;
      ctx.lineWidth = wide;
      ctx.beginPath();
      ctx.moveTo(-18, 0);
      ctx.lineTo(-104, 0);
      ctx.stroke();
    }
    for (const [color, wide] of [[INK, 13], ['#7C93A6', 8]]) {
      ctx.strokeStyle = color;
      ctx.lineWidth = wide;
      ctx.beginPath();
      ctx.arc(0, 0, 16, 0.75, Math.PI * 2 - 0.75);
      ctx.stroke();
    }
    ctx.restore();
    const hx = 520 - Math.cos(turn) * 92, hy = 240 - Math.sin(turn) * 92;
    // 렌치는 블록에서 위로 뻗고 손이 끝을 잡는다
    arm(404, 288, hx - 8, hy + 16);
    hand(hx, hy, 0.5, 'holdSide', 0.96, -1);
  } else if (action === '기록') {
    ctx.save();
    ctx.translate(462, 282);
    ctx.rotate(-0.05);
    fillStrokeRoundRect(ctx, -70, -26, 142, 56, 5, '#4F7773', INK, 2.2);
    fillStrokeRoundRect(ctx, -64, -30, 130, 54, 3, '#FFFDF8', INK, 1.8);
    drawAbstractDocLines(ctx, -46, -18, 96, 4, 10, '#9FB2C4');
    ctx.restore();
    const x = 456 + progress * 34, y = 268 + s * 0.5;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 11;
    ctx.beginPath();
    ctx.moveTo(x + 2, y - 2);
    ctx.lineTo(x + 26, y - 58);
    ctx.stroke();
    ctx.strokeStyle = '#F2B840';
    ctx.lineWidth = 7;
    ctx.stroke();
    arm(404, 296, x - 12, y - 14);
    hand(x + 6, y - 26, 0.3, 'holdSide', 0.96, -1);
  } else {
    // 멈춤 표지와 앞으로 내민 손바닥
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const ang = Math.PI / 8 + i * Math.PI / 4;
      ctx.lineTo(530 + Math.cos(ang) * 50, 108 + Math.sin(ang) * 50);
    }
    ctx.closePath();
    ctx.fillStyle = '#D3473F';
    ctx.strokeStyle = '#FFFDF8';
    ctx.lineWidth = 8;
    ctx.stroke();
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = '#FFFDF8';
    ctx.fillRect(500, 99, 60, 18);
    arm(414, 284, 424, 216 + s * 0.5);
    hand(428, 188 + s * 0.5, 0.06, 'open', 1.35);
  }
}

function drawVisualProp(ctx, prop, progress) {
  const t = progress * Math.PI * 2;
  ctx.save();
  ctx.translate(676, 316);
  ctx.fillStyle = 'rgba(72, 42, 24, 0.24)';
  ctx.beginPath();
  ctx.ellipse(0, -8, 92, 9, 0, 0, Math.PI * 2);
  ctx.fill();

  if (prop === '공구') {
    const turn = Math.sin(t) * 4;
    // 공구함
    fillStrokeRoundRect(ctx, -70, -78, 140, 68, 8, '#D97B4A', INK, 2);
    fillStrokeRoundRect(ctx, -70, -90, 140, 18, 6, '#B8613A', INK, 1.8);
    ctx.strokeStyle = INK;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(0, -90, 24, Math.PI, 0);
    ctx.stroke();
    ctx.fillStyle = '#F6D2B8';
    ctx.fillRect(-10, -58, 20, 22);
    // 렌치
    ctx.save();
    ctx.translate(24 + turn, -112);
    ctx.rotate(0.5 + Math.sin(t) * 0.2);
    ctx.strokeStyle = INK;
    ctx.lineWidth = 13;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-30, 0);
    ctx.lineTo(28, 0);
    ctx.stroke();
    ctx.strokeStyle = '#B7C0C9';
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.moveTo(-30, 0);
    ctx.lineTo(28, 0);
    ctx.stroke();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.arc(34, -8, 12, Math.PI * 0.85, Math.PI * 2.25);
    ctx.stroke();
    ctx.restore();
    // 드라이버
    ctx.save();
    ctx.translate(-36 - turn, -112);
    ctx.rotate(-0.35);
    fillStrokeRoundRect(ctx, -26, -7, 34, 14, 6, '#3F6FA8', INK, 1.6);
    fillStrokeRoundRect(ctx, 8, -3, 34, 6, 3, '#C6CED6', INK, 1.4);
    ctx.restore();
  } else if (prop === '서류') {
    const flutter = Math.sin(t) * 3;
    for (let i = 0; i < 4; i++) {
      ctx.save();
      ctx.translate(-70 + i * 6, -62 - i * 12);
      ctx.rotate((i - 1.5) * 0.05 + (i === 3 ? Math.sin(t) * 0.03 : 0));
      const w = 128, h = 58;
      fillStrokeRoundRect(ctx, 0, 0, w, h, 5, i % 2 ? '#FFFDF7' : '#F4EEE2', INK, 1.8);
      ctx.fillStyle = i === 3 ? '#3F6FA8' : '#D98B4A';
      ctx.fillRect(8, 8, 34, 7);
      drawAbstractDocLines(ctx, 10, 26 + (i === 3 ? flutter * 0.3 : 0), w - 26, 3, 9, '#C9B8A4');
      ctx.restore();
    }
  } else if (prop === '상자') {
    const bob = Math.sin(t) * 2;
    fillStrokeRoundRect(ctx, -74, -100 + bob, 148, 90, 6, '#D2A066', INK, 2);
    fillStrokeRoundRect(ctx, -74, -100 + bob, 148, 18, 6, '#E3B57C', INK, 1.8);
    ctx.fillStyle = '#F3E4C8';
    ctx.fillRect(-12, -100 + bob, 24, 90);
    ctx.strokeStyle = INK_BG;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-74, -56 + bob);
    ctx.lineTo(74, -56 + bob);
    ctx.stroke();
    // 화살표
    ctx.fillStyle = '#8A5A32';
    ctx.beginPath();
    ctx.moveTo(34, -48 + bob);
    ctx.lineTo(34, -30 + bob);
    ctx.lineTo(46, -30 + bob);
    ctx.lineTo(28, -14 + bob);
    ctx.lineTo(10, -30 + bob);
    ctx.lineTo(22, -30 + bob);
    ctx.lineTo(22, -48 + bob);
    ctx.closePath();
    ctx.fill();
    // 위 상자
    fillStrokeRoundRect(ctx, -48, -150 + bob, 86, 52, 5, '#C99457', INK, 1.8);
    ctx.fillStyle = '#F3E4C8';
    ctx.fillRect(-8, -150 + bob, 16, 52);
  } else if (prop === '보호구') {
    const bob = Math.sin(t) * 2;
    // 안전모
    ctx.save();
    ctx.translate(-8, -70 + bob);
    ctx.fillStyle = '#F2C14E';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, 46, Math.PI, 0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    fillStrokeRoundRect(ctx, -58, -2, 116, 16, 8, '#E0A93A', INK, 1.8);
    ctx.strokeStyle = '#C99457';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(0, -44);
    ctx.lineTo(0, -2);
    ctx.stroke();
    ctx.restore();
    // 장갑
    for (const [gx, gy, rot] of [[-52, -24, -0.18], [52, -24, 0.18]]) {
      ctx.save();
      ctx.translate(gx, gy);
      ctx.rotate(rot);
      fillStrokeRoundRect(ctx, -22, -24, 44, 44, 12, '#E8EEF2', INK, 1.8);
      for (let i = 0; i < 4; i++) {
        fillStrokeRoundRect(ctx, -20 + i * 11, -40, 9, 22, 4, '#E8EEF2', INK, 1.4);
      }
      fillStrokeRoundRect(ctx, -26, -2, 12, 24, 5, '#E8EEF2', INK, 1.4);
      ctx.restore();
    }
    // 고글
    fillStrokeRoundRect(ctx, -38, -128 + bob, 76, 26, 10, '#7FB7D6', INK, 1.8);
    ctx.fillStyle = 'rgba(255,255,255,0.6)';
    ctx.fillRect(-28, -122 + bob, 16, 6);
  } else if (prop === '모니터') {
    const glow = 0.85 + Math.sin(t) * 0.1;
    // 받침
    fillStrokeRoundRect(ctx, -30, -26, 60, 14, 4, '#5A6472', INK, 1.8);
    fillStrokeRoundRect(ctx, -9, -54, 18, 32, 3, '#707B8A', INK, 1.6);
    // 화면
    fillStrokeRoundRect(ctx, -78, -166, 156, 116, 10, '#2E3A4C', INK, 2);
    ctx.fillStyle = `rgba(214, 236, 255, ${glow})`;
    ctx.fillRect(-66, -154, 132, 92);
    // 화면 차트
    const bars = [38, 62, 50, 76];
    bars.forEach((h, i) => {
      ctx.fillStyle = ['#3F6FA8', '#4E8F86', '#D98B4A', '#8B6BB1'][i];
      ctx.fillRect(-54 + i * 28, -62 - h + Math.sin(t + i) * 2, 18, h);
    });
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(-62, -108);
    ctx.lineTo(54, -108);
    ctx.stroke();
    // 받침대 led
    ctx.fillStyle = '#4E8F86';
    ctx.beginPath();
    ctx.arc(0, -19, 3.4, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function paintVisual(ctx, progress, visual, index) {
  drawVisualBackground(ctx, visual.bg, progress);
  drawVisualFigure(ctx, visual.action, progress, index);
  drawVisualDesk(ctx);
  drawVisualProp(ctx, visual.prop, progress);
  drawVisualAction(ctx, visual.action, progress, index);
}

/**
 * Pure Canvas 2D Korean webtoon-style corporate training scene renderer.
 * Designed for a fixed 800x450 logical canvas with bottom 115px kept calm for subtitles.
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} index 0: curious rookie, 1: senior pointing at manual, 2: rookie completed
 * @param {number} progress animation progress in [0, 1]
 * @param {{bg:string, action:string, prop:string}} [visual] 문장 내용에 따른 배경·동작·소품
 */
export function paint(ctx, index = 0, progress = 0, visual = null) {
  const scene = Math.max(0, Math.min(2, Math.round(Number(index) || 0)));
  const p = clamp(Number.isFinite(Number(progress)) ? Number(progress) : 0, 0, 1);
  const v = visual && typeof visual === 'object' &&
    BG_NAMES.includes(visual.bg) && ACTION_NAMES.includes(visual.action) && PROP_NAMES.includes(visual.prop) &&
    // 기본 조합은 원래의 사무실 장면이 그대로 나타낸다
    !(visual.bg === '사무실' && visual.action === '설명' && visual.prop === '서류')
    ? visual : null;

  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, W, H);
  ctx.clip();

  if (v) paintVisual(ctx, p, v, scene);
  else if (scene === 0) paintScene0(ctx, p);
  else if (scene === 1) paintScene1(ctx, p);
  else paintScene2(ctx, p);

  drawSubtitleSafeVignette(ctx);
  ctx.restore();
}
