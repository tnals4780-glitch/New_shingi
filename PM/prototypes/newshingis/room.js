// OfficeQuest 횡스크롤 픽셀풍 사무실 캔버스 렌더러 (외부 리소스 없음, 순수 ES 모듈)

const WORLD_W = 1600;
const BASE_H = 320;
const FLOOR_TOP = 196;
const SKIRT_TOP = 296;
const ROBOT_X = 200;
const CLASS_X = 670;
const BOARD_X = 1300;
const FONT = '"Malgun Gothic", "Apple SD Gothic Neo", "Noto Sans KR", "Pretendard", system-ui, sans-serif';

const C = {
  ink: '#232d3b',
  ceiling: '#1e293b',
  ceilingMid: '#2a394f',
  ceilingHi: '#3d516d',
  wall: '#fbf6ec',
  wallShade: '#f1e7d3',
  wallStripe: '#f5ecda',
  wainscot: '#dce7f2',
  wainscotDark: '#c5d5e6',
  wainscotHi: '#eef4fb',
  woodHi: '#d9b07a',
  wood: '#b98550',
  woodDark: '#8b5c31',
  woodDeep: '#5b391c',
  floorA: '#dfb882',
  floorB: '#d4a970',
  floorC: '#ca9d62',
  floorSeam: '#a57947',
  floorGrain: '#b88c58',
  primary: '#1d4ed8',
  primaryHi: '#3b82f6',
  primarySoft: '#dbeafe',
  amber: '#f59e0b',
  amberHi: '#fcd34d',
  teal: '#0f766e',
  tealHi: '#2dd4bf',
  coral: '#e15b64',
  leafDark: '#2c784c',
  leafMid: '#48a468',
  leafHi: '#7cd18b',
  potDark: '#994c2f',
  potMid: '#c96f4a',
  potHi: '#e2906c',
  skyTop: '#81cbf8',
  skyMid: '#bce6ff',
  skyLow: '#e8f7ff',
};

const ME_COLORS = {
  blue: { coat: C.primary, coatHi: C.primaryHi },
  teal: { coat: C.teal, coatHi: C.tealHi },
  coral: { coat: '#be3c52', coatHi: C.coral },
};

const PEER_PALETTES = [
  { coat: '#2f8f83', coatHi: '#4eb3a6', hair: '#3d2c2e', style: 0 },
  { coat: '#7c65b8', coatHi: '#9b86d4', hair: '#2c2536', style: 1 },
  { coat: '#d46a6e', coatHi: '#e88b8e', hair: '#543528', style: 2 },
  { coat: '#5b8f4c', coatHi: '#7bb06c', hair: '#312620', style: 3 },
  { coat: '#c98838', coatHi: '#e3a558', hair: '#2b2b30', style: 1 },
  { coat: '#54738f', coatHi: '#7393b0', hair: '#4a3228', style: 0 },
  { coat: '#b85c8a', coatHi: '#d47ca8', hair: '#33242b', style: 2 },
  { coat: '#3f7f9e', coatHi: '#62a3c2', hair: '#2e2924', style: 3 },
];

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

function ri(v) {
  return Math.round(v);
}

function cleanText(value, maxLen, fallback) {
  const s = typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim() : '';
  if (!s) return fallback;
  const chars = Array.from(s);
  return chars.length > maxLen ? `${chars.slice(0, maxLen).join('')}…` : s;
}

function hashStr(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function r(ctx, x, y, w, h, color) {
  ctx.fillStyle = color;
  ctx.fillRect(ri(x), ri(y), ri(w), ri(h));
}

function box(ctx, x, y, w, h, fill, border = C.ink, hi = null, shade = null) {
  const ix = ri(x);
  const iy = ri(y);
  const iw = ri(w);
  const ih = ri(h);
  r(ctx, ix, iy, iw, ih, border);
  if (iw > 2 && ih > 2) {
    r(ctx, ix + 1, iy + 1, iw - 2, ih - 2, fill);
    if (hi && iw > 3) r(ctx, ix + 1, iy + 1, iw - 2, 1, hi);
    if (shade && iw > 3) r(ctx, ix + 1, iy + ih - 2, iw - 2, 1, shade);
  }
}

function drawText(ctx, text, x, y, size, color, align = 'center', weight = '700') {
  ctx.font = `${weight} ${size}px ${FONT}`;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillStyle = color;
  ctx.fillText(text, ri(x), ri(y));
}

function fitText(ctx, text, maxW, size, weight = '700') {
  ctx.font = `${weight} ${size}px ${FONT}`;
  if (ctx.measureText(text).width <= maxW) return text;
  const chars = Array.from(text);
  while (chars.length > 1 && ctx.measureText(`${chars.join('')}…`).width > maxW) {
    chars.pop();
  }
  return `${chars.join('')}…`;
}

function drawPill(ctx, cx, cy, text, bg, fg, border = C.ink, size = 11, padX = 7, h = 18) {
  ctx.font = `700 ${size}px ${FONT}`;
  const tw = Math.ceil(ctx.measureText(text).width);
  const w = tw + padX * 2;
  const x = ri(cx - w / 2);
  const y = ri(cy - h / 2);
  // 픽셀 모서리 깎은 배지
  r(ctx, x + 1, y, w - 2, h, border);
  r(ctx, x, y + 1, w, h - 2, border);
  r(ctx, x + 2, y + 1, w - 4, h - 2, bg);
  r(ctx, x + 1, y + 2, w - 2, h - 4, bg);
  r(ctx, x + 2, y + 1, w - 4, 1, 'rgba(255,255,255,0.22)');
  drawText(ctx, text, cx, cy + 0.5, size, fg, 'center', '700');
  return { x, y, w, h };
}

function drawShadow(ctx, cx, cy, rx, ry, alpha = 0.2) {
  ctx.save();
  ctx.fillStyle = `rgba(30, 41, 59, ${alpha})`;
  ctx.beginPath();
  ctx.ellipse(ri(cx), ri(cy), rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawCeilingAndWall(ctx, cam, vw) {
  const start = Math.max(0, Math.floor(cam / 32) * 32 - 32);
  const end = Math.min(WORLD_W, cam + vw + 64);

  // 상단 벽면 기본 배경
  r(ctx, cam, 24, vw, 114, C.wall);
  // 은은한 세로 줄무늬 벽지
  for (let wx = start; wx < end; wx += 24) {
    r(ctx, wx, 24, 6, 114, C.wallStripe);
  }
  // 구역별 미세 벽면 톤 차이
  r(ctx, 534, 24, 282, 114, 'rgba(219, 234, 254, 0.34)'); // 교육장 시원한 블루 톤
  r(ctx, 1190, 24, 224, 114, 'rgba(254, 243, 199, 0.28)'); // 게시판 따뜻한 크림 톤
  r(ctx, 1424, 24, 160, 114, 'rgba(253, 232, 215, 0.26)'); // 카페 코지 톤

  // 상단 그림자 띠
  r(ctx, cam, 24, vw, 5, 'rgba(30, 41, 59, 0.08)');
  r(ctx, cam, 29, vw, 3, 'rgba(30, 41, 59, 0.04)');

  // 웨인스코팅 (하단 벽 패널)
  r(ctx, cam, 138, vw, 50, C.wainscot);
  for (let wx = start; wx < end; wx += 48) {
    r(ctx, wx + 6, 148, 36, 32, C.wainscotDark);
    r(ctx, wx + 7, 149, 34, 30, C.wainscot);
    r(ctx, wx + 7, 149, 34, 2, C.wainscotHi);
    r(ctx, wx + 7, 149, 2, 30, C.wainscotHi);
  }
  // 체어 레일 (중간 나무 몰딩)
  r(ctx, cam, 134, vw, 7, C.wood);
  r(ctx, cam, 134, vw, 2, C.woodHi);
  r(ctx, cam, 140, vw, 1, C.woodDeep);
  r(ctx, cam, 141, vw, 2, 'rgba(30,41,59,0.08)');

  // 걸레받이 (베이스보드)
  r(ctx, cam, 186, vw, 10, C.woodDark);
  r(ctx, cam, 186, vw, 2, C.wood);
  r(ctx, cam, 194, vw, 2, C.woodDeep);

  // 구역 구분 세로 기둥 (필라스터)
  for (const px of [356, 526, 816, 1184, 1416]) {
    if (px < cam - 24 || px > cam + vw + 24) continue;
    box(ctx, px, 24, 10, 172, C.wood, C.woodDeep, C.woodHi, C.woodDark);
    r(ctx, px + 3, 28, 2, 162, C.woodHi);
    box(ctx, px - 2, 186, 14, 10, C.woodDark, C.woodDeep, C.wood);
  }

  // 양 끝 벽 기둥
  box(ctx, 0, 24, 16, 272, C.ceilingMid, C.ink, C.ceilingHi);
  box(ctx, WORLD_W - 16, 24, 16, 272, C.ceilingMid, C.ink, C.ceilingHi);

  // 천장 슬래브
  r(ctx, cam, 0, vw, 24, C.ceiling);
  r(ctx, cam, 22, vw, 2, C.ceilingHi);
  r(ctx, cam, 24, vw, 1, C.ink);
}

function drawFloor(ctx, cam, vw) {
  r(ctx, cam, FLOOR_TOP, vw, SKIRT_TOP - FLOOR_TOP, C.floorB);

  const rowH = 12;
  const plankW = 48;
  for (let row = 0; row < 9; row += 1) {
    const ry = FLOOR_TOP + row * rowH;
    if (ry >= SKIRT_TOP) break;
    const h = Math.min(rowH, SKIRT_TOP - ry);
    const offset = (row % 2) * 24;
    const colStart = Math.max(0, Math.floor((cam - offset) / plankW) * plankW + offset);
    for (let px = colStart - plankW; px < cam + vw + plankW; px += plankW) {
      const pick = Math.abs(Math.floor(px / plankW) + row * 3) % 3;
      const col = pick === 0 ? C.floorA : pick === 1 ? C.floorB : C.floorC;
      r(ctx, px, ry, plankW, h, col);
      r(ctx, px, ry, plankW, 1, 'rgba(255,244,218,0.22)');
      r(ctx, px, ry + h - 1, plankW, 1, C.floorSeam);
      r(ctx, px, ry, 1, h, C.floorSeam);
      // 미세 나뭇결
      if (pick !== 1 && h >= 8) {
        r(ctx, px + 10 + (row % 3) * 8, ry + 4, 12, 1, C.floorGrain);
        r(ctx, px + 26 - (row % 2) * 6, ry + 7, 9, 1, C.floorGrain);
      }
    }
  }
  // 벽 하단 접합 그림자
  r(ctx, cam, FLOOR_TOP, vw, 6, 'rgba(59, 36, 18, 0.2)');
  r(ctx, cam, FLOOR_TOP + 6, vw, 4, 'rgba(59, 36, 18, 0.08)');

  // 전면 러그들 (구역 식별력 강화)
  drawRug(ctx, 26, 206, 84, 34, '#36588a', '#648dc4', '#e8f1fc'); // 로비 현관 매트
  drawRug(ctx, 548, 208, 246, 70, '#5a8ad1', '#a5c6f2', '#e4effd'); // 교육장 대형 러그
  drawRug(ctx, 1204, 208, 192, 66, '#cb805b', '#eab89a', '#fcf1e6'); // 게시판 따뜻한 러그

  // 하단 앞쪽 바닥 단면 프레임
  r(ctx, cam, SKIRT_TOP, vw, 2, C.woodDeep);
  r(ctx, cam, SKIRT_TOP + 2, vw, 22, C.ceiling);
  r(ctx, cam, SKIRT_TOP + 2, vw, 2, C.ceilingHi);
}

function drawRug(ctx, x, y, w, h, trim, border, fill) {
  r(ctx, x, y, w, h, 'rgba(30,41,59,0.12)');
  r(ctx, x, y, w, h - 1, trim);
  r(ctx, x + 3, y + 3, w - 6, h - 7, border);
  r(ctx, x + 7, y + 6, w - 14, h - 13, fill);
  // 양옆 프린지 (술)
  for (let fy = y + 4; fy < y + h - 4; fy += 5) {
    r(ctx, x - 3, fy, 3, 2, '#f8fafc');
    r(ctx, x + w, fy, 3, 2, '#f8fafc');
  }
  // 중앙 마름모 포인트
  const cx = ri(x + w / 2);
  const cy = ri(y + (h - 1) / 2);
  for (let dy = -6; dy <= 6; dy += 2) {
    const hw = Math.max(0, 14 - Math.abs(dy) * 2);
    if (hw > 0) r(ctx, cx - hw, cy + dy, hw * 2, 2, 'rgba(255,255,255,0.48)');
  }
}

function drawWindow(ctx, x, y, w, h, cam, withSill = true) {
  // 바깥 프레임 그림자
  r(ctx, x + 2, y + 3, w, h, 'rgba(30,41,59,0.1)');
  box(ctx, x, y, w, h, C.wood, C.woodDeep, C.woodHi);

  const ix = x + 5;
  const iy = y + 5;
  const iw = w - 10;
  const ih = h - 10;

  ctx.save();
  ctx.beginPath();
  ctx.rect(ix, iy, iw, ih);
  ctx.clip();

  // 하늘 그라디언트 (픽셀 밴드)
  r(ctx, ix, iy, iw, ih * 0.42, C.skyTop);
  r(ctx, ix, iy + ih * 0.42, iw, ih * 0.32, C.skyMid);
  r(ctx, ix, iy + ih * 0.74, iw, ih * 0.28, C.skyLow);

  // 태양
  const sunX = ri(ix + iw * 0.76);
  const sunY = ri(iy + ih * 0.25);
  r(ctx, sunX - 8, sunY - 6, 16, 12, '#fef08a');
  r(ctx, sunX - 6, sunY - 8, 12, 16, '#fef08a');
  r(ctx, sunX - 4, sunY - 4, 8, 8, '#ffffff');

  // 패럴랙스 구름
  const cloudShift = ri(cam * 0.22);
  for (let i = 0; i < 4; i += 1) {
    const cx = ix + ((i * 58 - cloudShift) % (iw + 80) + (iw + 80)) % (iw + 80) - 24;
    const cy = iy + 14 + (i % 2) * 14;
    r(ctx, cx, cy, 24, 6, '#ffffff');
    r(ctx, cx + 4, cy - 4, 14, 5, '#ffffff');
    r(ctx, cx + 2, cy + 5, 20, 2, '#dff2ff');
  }

  // 원경 도시 스카이라인
  const cityShift = ri(cam * 0.14);
  for (let i = 0; i < 12; i += 1) {
    const bx = ix + ((i * 22 - cityShift) % (iw + 48) + (iw + 48)) % (iw + 48) - 16;
    const bh = 22 + ((i * 17) % 28);
    const col = i % 2 === 0 ? '#9ab7d1' : '#b2cae0';
    r(ctx, bx, iy + ih - bh, 18, bh, col);
    for (let wy = iy + ih - bh + 5; wy < iy + ih - 8; wy += 7) {
      r(ctx, bx + 4, wy, 3, 4, '#eaf6ff');
      r(ctx, bx + 11, wy, 3, 4, '#eaf6ff');
    }
  }

  // 근경 초록 나무 상단
  for (let tx = ix - 8; tx < ix + iw + 12; tx += 18) {
    const ty = iy + ih - 10 - (Math.abs(tx) % 6);
    r(ctx, tx, ty, 18, 16, '#5ea974');
    r(ctx, tx + 3, ty - 4, 12, 8, '#81cf8e');
  }

  // 유리 광택 사선
  ctx.fillStyle = 'rgba(255,255,255,0.22)';
  ctx.beginPath();
  ctx.moveTo(ix + 10, iy);
  ctx.lineTo(ix + 24, iy);
  ctx.lineTo(ix + 2, iy + ih);
  ctx.lineTo(ix - 8, iy + ih);
  ctx.closePath();
  ctx.fill();

  ctx.restore();

  // 창틀 격자
  const midX = ri(ix + iw / 2);
  r(ctx, midX - 2, iy, 4, ih, C.wood);
  r(ctx, midX - 1, iy, 1, ih, C.woodHi);
  r(ctx, ix, ri(iy + ih * 0.62), iw, 3, C.wood);
  r(ctx, ix, ri(iy + ih * 0.62), iw, 1, C.woodHi);

  // 바닥으로 떨어지는 사선 햇살
  ctx.save();
  ctx.fillStyle = 'rgba(255, 248, 214, 0.14)';
  ctx.beginPath();
  ctx.moveTo(ix, y + h);
  ctx.lineTo(ix + iw, y + h);
  ctx.lineTo(ix + iw + 44, FLOOR_TOP + 74);
  ctx.lineTo(ix + 26, FLOOR_TOP + 74);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  if (withSill) {
    box(ctx, x - 4, y + h - 2, w + 8, 8, C.woodHi, C.woodDeep, '#ecd2a4', C.wood);
  }
}

function drawPendantLamp(ctx, cx, cam, vw) {
  if (cx < cam - 100 || cx > cam + vw + 100) return;
  // 따뜻한 조명 원뿔
  ctx.save();
  const grad = ctx.createLinearGradient(cx, 54, cx, 196);
  grad.addColorStop(0, 'rgba(255, 238, 175, 0.22)');
  grad.addColorStop(1, 'rgba(255, 238, 175, 0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.moveTo(cx - 10, 54);
  ctx.lineTo(cx + 10, 54);
  ctx.lineTo(cx + 66, 196);
  ctx.lineTo(cx - 66, 196);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // 전선 + 갓 + 전구
  r(ctx, cx - 1, 22, 2, 20, C.ink);
  r(ctx, cx - 12, 42, 24, 3, C.ink);
  r(ctx, cx - 14, 45, 28, 7, C.ink);
  r(ctx, cx - 11, 43, 22, 3, '#334155');
  r(ctx, cx - 13, 45, 26, 6, '#f59e0b');
  r(ctx, cx - 12, 46, 24, 2, '#fcd34d');
  r(ctx, cx - 4, 51, 8, 4, '#fef9c3');
}

function drawPlant(ctx, cx, floorY, scale = 1, style = 'tall') {
  drawShadow(ctx, cx, floorY + 2, 13 * scale, 4 * scale, 0.18);
  const pw = Math.round(18 * scale);
  const ph = Math.round(16 * scale);
  const px = ri(cx - pw / 2);
  const py = ri(floorY - ph);

  // 테라코타 화분
  box(ctx, px + 1, py + 4, pw - 2, ph - 4, C.potMid, C.ink, C.potHi, C.potDark);
  box(ctx, px - 1, py, pw + 2, 6, C.potHi, C.ink, '#f2b191', C.potDark);
  r(ctx, px + 3, py + 7, 3, ph - 10, C.potHi);

  if (style === 'tall') {
    r(ctx, cx - 1, py - 24, 3, 24, '#5a3d24');
    const leaves = [
      [-14, -18, 12, 8],
      [3, -22, 13, 8],
      [-12, -32, 12, 9],
      [2, -34, 13, 9],
      [-6, -42, 13, 10],
    ];
    for (const [lx, ly, lw, lh] of leaves) {
      r(ctx, cx + lx - 1, py + ly - 1, lw + 2, lh + 2, C.ink);
      r(ctx, cx + lx, py + ly, lw, lh, C.leafMid);
      r(ctx, cx + lx + 1, py + ly + 1, lw - 3, 3, C.leafHi);
      r(ctx, cx + lx + 2, py + ly + lh - 2, lw - 3, 2, C.leafDark);
    }
  } else if (style === 'snake') {
    const blades = [
      [-7, -26, 4, 26],
      [-1, -34, 5, 34],
      [5, -24, 4, 24],
    ];
    for (const [bx, by, bw, bh] of blades) {
      r(ctx, cx + bx - 1, py + by - 1, bw + 2, bh + 1, C.ink);
      r(ctx, cx + bx, py + by, bw, bh, C.leafMid);
      r(ctx, cx + bx, py + by, 1, bh, C.leafHi);
      r(ctx, cx + bx + bw - 1, py + by + 4, 1, bh - 4, C.leafDark);
    }
  } else {
    // 작은 다육/미니 화분
    r(ctx, cx - 7, py - 9, 14, 9, C.ink);
    r(ctx, cx - 6, py - 8, 12, 7, C.leafMid);
    r(ctx, cx - 4, py - 11, 8, 5, C.leafHi);
  }
}

function drawHangingSign(ctx, cx, text, bg, accent, icon) {
  ctx.font = `800 13px ${FONT}`;
  const tw = Math.ceil(ctx.measureText(text).width);
  const w = Math.max(82, tw + 38);
  const h = 25;
  const x = ri(cx - w / 2);
  const y = 32;

  // 천장 고리 체인
  r(ctx, x + 12, 22, 2, 10, '#64748b');
  r(ctx, x + w - 14, 22, 2, 10, '#64748b');
  r(ctx, x + 11, 30, 4, 3, C.amber);
  r(ctx, x + w - 15, 30, 4, 3, C.amber);

  // 그림자 + 본체 명판
  r(ctx, x + 2, y + 3, w, h, 'rgba(30,41,59,0.2)');
  box(ctx, x, y, w, h, bg, C.ink, accent);
  box(ctx, x + 2, y + 2, w - 4, h - 4, bg, 'rgba(255,255,255,0.28)');

  // 작은 아이콘 배지
  const ix = x + 10;
  const iy = y + 7;
  if (icon === 'class') {
    // 칠판/책 아이콘
    box(ctx, ix, iy, 12, 11, '#fef3c7', C.ink);
    r(ctx, ix + 5, iy + 2, 1, 7, '#d97706');
    r(ctx, ix + 2, iy + 3, 2, 1, '#92400e');
    r(ctx, ix + 8, iy + 3, 2, 1, '#92400e');
  } else {
    // 압정/메모 아이콘
    box(ctx, ix, iy + 1, 11, 10, '#fef08a', C.ink);
    r(ctx, ix + 4, iy - 1, 3, 3, C.coral);
    r(ctx, ix + 2, iy + 5, 7, 1, '#b45309');
    r(ctx, ix + 2, iy + 8, 5, 1, '#b45309');
  }
  drawText(ctx, text, cx + 8, y + h / 2 + 0.5, 13, '#ffffff', 'center', '800');
}

function drawLobbyZone(ctx, deptLabel) {
  // 출입문 유리 양개문 (x=24..108)
  box(ctx, 24, 52, 84, 146, '#94a3b8', C.ink, '#cbd5e1', '#475569');
  r(ctx, 30, 58, 34, 134, '#c7ebff');
  r(ctx, 68, 58, 34, 134, '#c7ebff');
  // 유리 반사 및 외부 가로선
  r(ctx, 30, 120, 34, 14, '#e0f2fe');
  r(ctx, 68, 120, 34, 14, '#e0f2fe');
  r(ctx, 30, 150, 34, 42, '#a3d1f0');
  r(ctx, 68, 150, 34, 42, '#a3d1f0');
  r(ctx, 36, 58, 6, 134, 'rgba(255,255,255,0.4)');
  r(ctx, 74, 58, 6, 134, 'rgba(255,255,255,0.4)');
  // 손잡이
  r(ctx, 59, 118, 3, 18, C.amberHi);
  r(ctx, 70, 118, 3, 18, C.amberHi);
  // 출입문 안내판
  box(ctx, 38, 34, 56, 18, '#0f766e', C.ink, '#2dd4bf');
  drawText(ctx, '출입문', 66, 43.5, 10, '#ffffff', 'center', '700');
  // 문 위 초록 안내등
  r(ctx, 62, 54, 8, 3, '#4ade80');

  // 우산꽂이 (화분과 겹치지 않게 문 바로 옆에 배치)
  drawShadow(ctx, 118, 212, 8, 3, 0.16);
  box(ctx, 111, 188, 14, 24, '#64748b', C.ink, '#94a3b8');
  r(ctx, 113, 173, 3, 16, C.coral);
  r(ctx, 118, 169, 3, 20, '#38bdf8');
  r(ctx, 122, 176, 2, 13, C.amberHi);
  r(ctx, 112, 170, 5, 3, C.amberHi);

  // 벽면 회사/부서 명판
  box(ctx, 126, 62, 92, 48, '#ffffff', C.ink, '#f8fafc', '#cbd5e1');
  box(ctx, 130, 66, 84, 40, '#eff6ff', '#93c5fd');
  r(ctx, 136, 73, 16, 14, C.primary);
  r(ctx, 139, 76, 10, 8, '#eff6ff');
  r(ctx, 142, 70, 4, 3, C.primary);
  drawText(ctx, 'OFFICE', 180, 80, 10, C.primary, 'center', '800');
  const plateDept = fitText(ctx, deptLabel, 76, 10, '700');
  drawText(ctx, plateDept, 172, 96, 10, '#334155', 'center', '700');

  // 벽걸이 아날로그 시계 (x=250, y=68)
  r(ctx, 238, 56, 24, 24, C.ink);
  r(ctx, 240, 58, 20, 20, '#ffffff');
  r(ctx, 249, 59, 2, 2, '#64748b');
  r(ctx, 249, 75, 2, 2, '#64748b');
  r(ctx, 241, 67, 2, 2, '#64748b');
  r(ctx, 257, 67, 2, 2, '#64748b');
  r(ctx, 249, 62, 2, 7, C.ink);
  r(ctx, 249, 67, 6, 2, C.coral);

  // 액자 풍경화 (x=284..342, y=68..112)
  box(ctx, 284, 68, 58, 44, C.wood, C.woodDeep, C.woodHi);
  r(ctx, 289, 73, 48, 34, '#bae6fd');
  r(ctx, 294, 78, 12, 4, '#ffffff');
  r(ctx, 297, 76, 6, 2, '#ffffff');
  r(ctx, 322, 77, 8, 8, '#fef08a');
  r(ctx, 289, 94, 48, 13, '#86efac');
  r(ctx, 293, 86, 18, 14, '#4ade80');
  r(ctx, 297, 83, 10, 4, '#86efac');
  r(ctx, 311, 89, 24, 11, '#22c55e');
  r(ctx, 289, 102, 48, 5, '#15803d');

  // 안내 로봇 옆 미니 키오스크 단말기 (x=244)
  drawShadow(ctx, 254, 216, 14, 4, 0.2);
  box(ctx, 246, 194, 16, 22, '#cbd5e1', C.ink, '#f8fafc', '#94a3b8');
  box(ctx, 240, 170, 28, 26, '#334155', C.ink, '#64748b');
  box(ctx, 243, 173, 22, 16, '#0ea5e9', C.ink, '#7dd3fc');
  r(ctx, 246, 177, 12, 2, '#e0f2fe');
  r(ctx, 246, 181, 16, 2, '#bae6fd');
  r(ctx, 246, 185, 9, 2, '#fef08a');
  r(ctx, 260, 191, 3, 2, '#4ade80');

  // 대형 화분
  drawPlant(ctx, 146, 214, 1.05, 'tall');
  drawPlant(ctx, 336, 212, 0.9, 'snake');
}

function drawHallwayWindows(ctx, cam) {
  // 첫 번째 대형 창문 & 대기 벤치
  drawWindow(ctx, 376, 48, 138, 86, cam, true);
  // 창틀 미니 화분 & 머그
  drawPlant(ctx, 394, 133, 0.55, 'mini');
  box(ctx, 488, 124, 9, 8, '#f8fafc', C.ink);
  r(ctx, 497, 126, 2, 4, C.ink);
  r(ctx, 490, 125, 5, 2, '#7c3f1c');

  // 오크 벤치 + 쿠션 (x=396..492)
  drawShadow(ctx, 444, 219, 46, 4, 0.18);
  r(ctx, 404, 204, 5, 15, C.woodDeep);
  r(ctx, 479, 204, 5, 15, C.woodDeep);
  box(ctx, 396, 196, 96, 10, C.woodHi, C.woodDeep, '#f0d2a2', C.wood);
  // 쿠션 두 개
  box(ctx, 404, 188, 22, 9, C.amberHi, C.ink, '#fef08a', C.amber);
  box(ctx, 462, 188, 22, 9, '#93c5fd', C.ink, '#dbeafe', '#3b82f6');
  // 벤치 위 작은 안내 책자
  box(ctx, 434, 191, 18, 6, '#e2e8f0', C.ink, '#ffffff');
}

function drawTrainingZone(ctx) {
  drawHangingSign(ctx, CLASS_X, '교육장', C.primary, '#60a5fa', 'class');

  // 화이트보드 위 소형 빔 프로젝터 브라켓 (표지와 겹치지 않게 천장 바에 부착)
  box(ctx, CLASS_X - 11, 22, 22, 6, '#f8fafc', C.ink, '#ffffff', '#cbd5e1');
  r(ctx, CLASS_X - 3, 25, 6, 2, '#38bdf8');

  // 대형 화이트보드 (x=576..764, y=68..148)
  r(ctx, 578, 70, 188, 80, 'rgba(30,41,59,0.14)');
  box(ctx, 576, 68, 188, 80, C.wood, C.woodDeep, C.woodHi);
  box(ctx, 582, 74, 176, 68, '#fcfdfd', '#cbd5e1', '#ffffff', '#e2e8f0');

  // 보드 내용: 교육 제목 바 + 체크리스트 + 막대 그래프
  r(ctx, 592, 82, 62, 10, '#dbeafe');
  drawText(ctx, '핵심 매뉴얼', 623, 87.5, 9, C.primary, 'center', '800');
  const checks = [
    [98, '#22c55e', 44],
    [110, '#22c55e', 56],
    [122, '#f59e0b', 38],
  ];
  for (const [cy, dot, lw] of checks) {
    r(ctx, 594, cy, 8, 8, dot);
    r(ctx, 596, cy + 3, 4, 2, '#ffffff');
    r(ctx, 606, cy + 2, lw, 4, '#94a3b8');
  }
  // 우측 간이 막대그래프
  r(ctx, 684, 84, 62, 48, '#f1f5f9');
  r(ctx, 692, 114, 10, 14, '#93c5fd');
  r(ctx, 706, 102, 10, 26, '#3b82f6');
  r(ctx, 720, 92, 10, 36, '#1d4ed8');
  r(ctx, 734, 98, 8, 30, '#22c55e');
  r(ctx, 688, 128, 56, 2, '#64748b');

  // 보드 트레이 & 마커
  box(ctx, 600, 145, 140, 6, C.woodHi, C.woodDeep, '#f2d5a7');
  r(ctx, 616, 142, 14, 3, '#ef4444');
  r(ctx, 634, 142, 14, 3, '#1d4ed8');
  r(ctx, 654, 141, 16, 4, '#334155');

  // 수료 인증 액자 (우측 벽)
  box(ctx, 774, 78, 30, 34, C.wood, C.woodDeep, C.woodHi);
  r(ctx, 778, 82, 22, 26, '#fffbeb');
  r(ctx, 782, 87, 14, 2, '#b45309');
  r(ctx, 782, 92, 14, 2, '#cbd5e1');
  r(ctx, 782, 96, 10, 2, '#cbd5e1');
  r(ctx, 792, 100, 5, 5, C.coral);

  // 강연대 (x=550, floor 220)
  drawShadow(ctx, 558, 222, 15, 4, 0.2);
  box(ctx, 546, 186, 24, 34, C.wood, C.woodDeep, C.woodHi, C.woodDark);
  box(ctx, 542, 182, 32, 6, C.woodHi, C.woodDeep, '#f3d8ab');
  // 노트북
  box(ctx, 550, 173, 16, 10, '#475569', C.ink, '#94a3b8');
  r(ctx, 552, 175, 12, 6, '#bae6fd');

  // 교육용 책상 두 세트 (전면 보행 레인 뒤쪽)
  drawTrainingDesk(ctx, 600, 222);
  drawTrainingDesk(ctx, 686, 222);

  // 코너 화분
  drawPlant(ctx, 798, 218, 0.95, 'tall');
}

function drawTrainingDesk(ctx, x, floorY) {
  drawShadow(ctx, x + 28, floorY + 2, 30, 4, 0.16);
  // 의자 등받이 & 다리
  for (const cx of [x + 12, x + 44]) {
    box(ctx, cx - 7, floorY - 30, 14, 10, '#3b82f6', C.ink, '#93c5fd');
    r(ctx, cx - 2, floorY - 20, 4, 12, '#475569');
  }
  // 책상 다리
  r(ctx, x + 4, floorY - 18, 4, 18, '#475569');
  r(ctx, x + 48, floorY - 18, 4, 18, '#475569');
  // 책상 상판
  box(ctx, x, floorY - 22, 56, 7, C.woodHi, C.woodDeep, '#f3d8ab', C.wood);
  box(ctx, x + 4, floorY - 15, 48, 5, C.wood, C.woodDeep);
  // 책상 위 공책/태블릿
  box(ctx, x + 8, floorY - 26, 14, 4, '#ffffff', C.ink);
  box(ctx, x + 34, floorY - 27, 14, 5, '#334155', C.ink);
  r(ctx, x + 36, floorY - 26, 10, 2, '#7dd3fc');
}

function drawMidOfficeZone(ctx, cam) {
  // 대형 책장 (자료실, x=838..914)
  drawShadow(ctx, 876, 218, 40, 4, 0.2);
  box(ctx, 838, 72, 76, 146, C.woodDark, C.woodDeep, C.wood);
  const shelfYs = [84, 114, 144, 174];
  const bookColors = ['#ef4444', '#3b82f6', '#22c55e', '#f59e0b', '#8b5cf6', '#0d9488', '#e11d48', '#64748b'];
  shelfYs.forEach((sy, row) => {
    r(ctx, 844, sy, 64, 24, '#472c18');
    let bx = 846;
    for (let i = 0; i < 8; i += 1) {
      const bw = 5 + ((i + row) % 3);
      const bh = 16 + ((i * 5 + row * 3) % 7);
      const col = bookColors[(i + row * 3) % bookColors.length];
      box(ctx, bx, sy + 24 - bh, bw, bh, col, C.ink);
      r(ctx, bx + 1, sy + 24 - bh + 4, bw - 2, 2, 'rgba(255,255,255,0.45)');
      bx += bw + 1;
      if (bx > 898) break;
    }
    r(ctx, 842, sy + 24, 68, 6, C.wood);
    r(ctx, 842, sy + 24, 68, 2, C.woodHi);
  });
  // 책장 위 작은 화분 & 바인더 상자
  drawPlant(ctx, 856, 72, 0.6, 'mini');
  box(ctx, 882, 56, 24, 16, '#dbeafe', C.ink, '#eff6ff', '#93c5fd');
  drawText(ctx, '자료', 894, 64.5, 8, C.primary, 'center', '700');

  // 두 번째 창문 (x=936..1068)
  drawWindow(ctx, 936, 48, 132, 86, cam, true);
  drawPlant(ctx, 1048, 133, 0.55, 'mini');

  // 응원 포스터 (x=1086..1130, y=68..116)
  box(ctx, 1086, 68, 44, 48, C.ink, C.ink, '#475569');
  r(ctx, 1090, 72, 36, 40, '#eff6ff');
  r(ctx, 1096, 78, 24, 14, '#fef3c7');
  r(ctx, 1105, 81, 6, 8, C.amber);
  drawText(ctx, '함께', 1108, 99, 9, C.primary, 'center', '800');
  drawText(ctx, '성장', 1108, 108, 9, '#334155', 'center', '700');

  // 정수기 (x=1144..1170)
  drawShadow(ctx, 1157, 218, 14, 4, 0.18);
  // 물통
  box(ctx, 1148, 144, 18, 26, '#bae6fd', '#0284c7', '#e0f2fe', '#7dd3fc');
  r(ctx, 1151, 148, 3, 18, 'rgba(255,255,255,0.6)');
  // 본체
  box(ctx, 1145, 170, 24, 46, '#f8fafc', C.ink, '#ffffff', '#cbd5e1');
  r(ctx, 1149, 178, 16, 12, '#e2e8f0');
  r(ctx, 1152, 181, 3, 4, '#ef4444');
  r(ctx, 1159, 181, 3, 4, '#3b82f6');
  r(ctx, 1149, 193, 16, 2, '#94a3b8');

  // 창가 아래 작은 화분
  drawPlant(ctx, 1002, 214, 0.85, 'snake');
}

function drawBoardZone(ctx, deptLabel) {
  drawHangingSign(ctx, BOARD_X, '게시판', '#b45309', '#fbbf24', 'board');

  // 양옆 따뜻한 벽등 (스콘스)
  for (const lx of [1199, 1401]) {
    ctx.save();
    const g = ctx.createRadialGradient(lx, 90, 2, lx, 90, 28);
    g.addColorStop(0, 'rgba(254, 240, 138, 0.38)');
    g.addColorStop(1, 'rgba(254, 240, 138, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(lx - 28, 62, 56, 56);
    ctx.restore();
    box(ctx, lx - 4, 84, 8, 10, '#fef08a', C.ink, '#ffffff');
    r(ctx, lx - 2, 94, 4, 4, C.woodDark);
  }

  // 대형 코르크 게시판 (x=1208..1392, y=68..154)
  r(ctx, 1210, 70, 184, 88, 'rgba(30,41,59,0.16)');
  box(ctx, 1208, 68, 184, 86, C.wood, C.woodDeep, C.woodHi, C.woodDark);
  box(ctx, 1214, 74, 172, 74, '#c89262', '#8c5d32', '#d7a577', '#b27b4b');

  // 코르크 텍스처 도트
  for (let cy = 78; cy < 146; cy += 7) {
    for (let cx = 1220; cx < 1382; cx += 11) {
      r(ctx, cx + (cy % 5), cy, 2, 2, (cx + cy) % 2 === 0 ? '#b27b4b' : '#d7a87d');
    }
  }

  // 메모지 & 사진 카드 & 압정
  const notes = [
    { x: 1222, y: 82, w: 30, h: 28, bg: '#fef08a', pin: C.coral },
    { x: 1258, y: 80, w: 36, h: 32, bg: '#ffffff', pin: C.primary },
    { x: 1300, y: 82, w: 28, h: 26, bg: '#bbf7d0', pin: '#0f766e' },
    { x: 1334, y: 80, w: 42, h: 30, bg: '#dbeafe', pin: C.amber },
    { x: 1228, y: 116, w: 38, h: 24, bg: '#fecdd3', pin: '#be123c' },
    { x: 1272, y: 118, w: 26, h: 24, bg: '#fde68a', pin: C.primary },
    { x: 1306, y: 114, w: 36, h: 28, bg: '#ffffff', pin: C.coral },
    { x: 1348, y: 116, w: 28, h: 24, bg: '#e9d5ff', pin: '#7c3aed' },
  ];
  notes.forEach((n, i) => {
    r(ctx, n.x + 1, n.y + 2, n.w, n.h, 'rgba(60,30,10,0.2)');
    box(ctx, n.x, n.y, n.w, n.h, n.bg, '#6b4728');
    // 미니 텍스트 라인 또는 작은 차트
    if (i === 3) {
      r(ctx, n.x + 5, n.y + 18, 6, 6, '#3b82f6');
      r(ctx, n.x + 14, n.y + 12, 6, 12, '#1d4ed8');
      r(ctx, n.x + 23, n.y + 15, 6, 9, '#22c55e');
    } else if (i === 6) {
      // 미니 폴라로이드 느낌
      r(ctx, n.x + 4, n.y + 5, n.w - 8, 14, '#bae6fd');
      r(ctx, n.x + 6, n.y + 13, n.w - 12, 6, '#4ade80');
    } else {
      r(ctx, n.x + 4, n.y + 9, n.w - 9, 2, 'rgba(51,65,85,0.45)');
      r(ctx, n.x + 4, n.y + 14, n.w - 13, 2, 'rgba(51,65,85,0.32)');
      if (n.h > 25) r(ctx, n.x + 4, n.y + 19, n.w - 16, 2, 'rgba(51,65,85,0.25)');
    }
    // 압정
    r(ctx, n.x + ri(n.w / 2) - 2, n.y + 1, 4, 4, n.pin);
    r(ctx, n.x + ri(n.w / 2) - 1, n.y + 1, 1, 1, '#ffffff');
  });

  // 게시판 바로 아래 작은 부서 명판
  const boardDept = fitText(ctx, `${deptLabel} 소식`, 128, 10, '700');
  drawPill(ctx, BOARD_X, 166, boardDept, '#fff7ed', '#9a3412', '#b45309', 10, 9, 17);

  // 좌측 의견함 스탠드 (x=1198)
  drawShadow(ctx, 1198, 218, 10, 3, 0.18);
  r(ctx, 1196, 194, 4, 22, '#475569');
  box(ctx, 1186, 172, 24, 22, '#f59e0b', C.ink, '#fcd34d', '#b45309');
  r(ctx, 1191, 177, 14, 3, C.ink);
  drawText(ctx, '의견', 1198, 187, 8, '#451a03', 'center', '800');

  // 우측 화분
  drawPlant(ctx, 1396, 218, 0.9, 'mini');
}

function drawCafeZone(ctx, cam) {
  // 칠판 메뉴판 (x=1432..1492)
  box(ctx, 1432, 52, 60, 32, C.wood, C.woodDeep, C.woodHi);
  r(ctx, 1436, 56, 52, 24, '#24342e');
  r(ctx, 1442, 64, 8, 8, '#fef3c7');
  r(ctx, 1450, 66, 2, 4, '#fef3c7');
  drawText(ctx, '카페', 1468, 68, 10, '#fef9c3', 'center', '800');

  // 작은 카페 창문
  drawWindow(ctx, 1506, 54, 62, 74, cam, true);

  // 머그 선반
  box(ctx, 1430, 102, 64, 5, C.wood, C.woodDeep, C.woodHi);
  for (const [mx, col] of [[1438, '#fef3c7'], [1454, '#fecdd3'], [1470, '#bae6fd']]) {
    box(ctx, mx, 93, 9, 9, col, C.ink);
    r(ctx, mx + 9, 95, 2, 5, C.ink);
  }

  // 커피 카운터 (x=1428..1542)
  drawShadow(ctx, 1485, 218, 56, 4, 0.2);
  box(ctx, 1430, 184, 110, 34, C.wood, C.woodDeep, C.woodHi, C.woodDark);
  r(ctx, 1438, 192, 42, 18, C.woodDark);
  r(ctx, 1488, 192, 42, 18, C.woodDark);
  r(ctx, 1474, 200, 3, 4, C.amberHi);
  r(ctx, 1492, 200, 3, 4, C.amberHi);
  // 대리석 상판
  box(ctx, 1426, 178, 118, 8, '#f8fafc', C.ink, '#ffffff', '#cbd5e1');

  // 에스프레소 머신
  box(ctx, 1438, 152, 30, 26, '#e15b64', C.ink, '#f28b92', '#a83c44');
  r(ctx, 1443, 158, 20, 8, '#334155');
  r(ctx, 1446, 160, 4, 4, '#4ade80');
  r(ctx, 1446, 168, 12, 8, '#1e293b');
  r(ctx, 1449, 171, 6, 5, '#fef3c7');
  // 귀여운 김(스팀) 픽셀
  r(ctx, 1451, 146, 2, 4, 'rgba(255,255,255,0.75)');
  r(ctx, 1455, 142, 2, 5, 'rgba(255,255,255,0.55)');

  // 디저트 유리 돔
  box(ctx, 1484, 172, 24, 6, '#e2e8f0', C.ink);
  r(ctx, 1486, 162, 20, 10, 'rgba(224,242,254,0.85)');
  r(ctx, 1489, 160, 14, 3, 'rgba(255,255,255,0.9)');
  r(ctx, 1491, 166, 10, 6, '#f59e0b');
  r(ctx, 1493, 164, 6, 3, '#fcd34d');

  // 컵 스택
  box(ctx, 1518, 166, 10, 12, '#fef3c7', C.ink);
  box(ctx, 1519, 158, 8, 9, '#ffffff', C.ink);

  // 분리수거함
  box(ctx, 1548, 190, 22, 28, '#64748b', C.ink, '#94a3b8');
  r(ctx, 1551, 194, 16, 4, '#1e293b');
  r(ctx, 1553, 204, 12, 6, '#bbf7d0');

  // 스툴 두 개
  for (const sx of [1454, 1502]) {
    drawShadow(ctx, sx, 228, 10, 3, 0.16);
    r(ctx, sx - 6, 214, 2, 13, C.woodDeep);
    r(ctx, sx + 4, 214, 2, 13, C.woodDeep);
    r(ctx, sx - 6, 220, 12, 2, C.woodDark);
    box(ctx, sx - 9, 208, 18, 7, C.coral, C.ink, '#f28b92');
  }
}

function drawRobotNPC(ctx) {
  const cx = ROBOT_X;
  const feetY = 212;
  drawShadow(ctx, cx, feetY + 2, 19, 5, 0.22);

  // 받침대 & 발
  box(ctx, cx - 12, feetY - 7, 10, 7, '#64748b', C.ink, '#94a3b8');
  box(ctx, cx + 2, feetY - 7, 10, 7, '#64748b', C.ink, '#94a3b8');
  r(ctx, cx - 9, feetY - 12, 5, 6, '#475569');
  r(ctx, cx + 4, feetY - 12, 5, 6, '#475569');

  // 몸통 (민트 화이트)
  box(ctx, cx - 15, feetY - 36, 30, 26, '#e6f8f5', C.ink, '#ffffff', '#9dd9cf');
  // 가슴 미니 화면
  box(ctx, cx - 9, feetY - 31, 18, 13, '#0f172a', C.ink);
  r(ctx, cx - 6, feetY - 27, 4, 5, '#2dd4bf');
  r(ctx, cx - 1, feetY - 29, 3, 7, '#38bdf8');
  r(ctx, cx + 3, feetY - 25, 4, 3, '#fbbf24');

  // 왼팔 (반갑게 손 흔드는 각도)
  box(ctx, cx - 22, feetY - 36, 7, 14, '#b8e8e0', C.ink, '#e6f8f5');
  box(ctx, cx - 23, feetY - 40, 8, 6, '#2dd4bf', C.ink, '#99f6e4');
  // 오른팔 + 미니 클립보드
  box(ctx, cx + 15, feetY - 31, 7, 14, '#b8e8e0', C.ink, '#e6f8f5');
  box(ctx, cx + 17, feetY - 24, 9, 11, C.woodHi, C.ink, '#fef3c7');
  r(ctx, cx + 19, feetY - 21, 5, 6, '#ffffff');

  // 머리 (둥근 도트 돔)
  r(ctx, cx - 15, feetY - 60, 30, 24, C.ink);
  r(ctx, cx - 14, feetY - 61, 28, 26, C.ink);
  r(ctx, cx - 13, feetY - 59, 26, 22, '#e6f8f5');
  r(ctx, cx - 12, feetY - 59, 24, 3, '#ffffff');
  r(ctx, cx - 12, feetY - 39, 24, 2, '#9dd9cf');
  // 귀 헤드셋
  box(ctx, cx - 19, feetY - 53, 5, 10, '#0f766e', C.ink, '#2dd4bf');
  box(ctx, cx + 14, feetY - 53, 5, 10, '#0f766e', C.ink, '#2dd4bf');
  // 얼굴 바이저 화면
  box(ctx, cx - 11, feetY - 55, 22, 14, '#0f172a', C.ink, '#334155');
  // 웃는 눈 ^ ^
  r(ctx, cx - 7, feetY - 50, 5, 2, '#7dd3fc');
  r(ctx, cx - 8, feetY - 48, 2, 2, '#38bdf8');
  r(ctx, cx - 3, feetY - 48, 2, 2, '#38bdf8');
  r(ctx, cx + 2, feetY - 50, 5, 2, '#7dd3fc');
  r(ctx, cx + 1, feetY - 48, 2, 2, '#38bdf8');
  r(ctx, cx + 6, feetY - 48, 2, 2, '#38bdf8');
  // 볼터치 LED
  r(ctx, cx - 9, feetY - 44, 3, 2, '#fda4af');
  r(ctx, cx + 6, feetY - 44, 3, 2, '#fda4af');

  // 안테나
  r(ctx, cx - 1, feetY - 68, 2, 8, C.ink);
  box(ctx, cx - 4, feetY - 73, 8, 6, C.amber, C.ink, '#fef08a');

  // 명확한 표지 배지
  drawPill(ctx, cx, feetY - 86, '안내 로봇', '#0f766e', '#ffffff', C.ink, 11, 8, 19);
}

function drawPerson(ctx, cx, feetY, opts) {
  const { coat, coatHi, hair, style, isMe, label, phase, hat, glasses, cape } = opts;
  const step = Math.round(Math.sin(phase) * 1.5);
  const bob = Math.abs(Math.sin(phase)) > 0.75 ? -1 : 0;
  const y = feetY + bob;

  // 바닥 그림자 & 내 캐릭터 강조 링
  if (isMe) {
    ctx.save();
    ctx.fillStyle = 'rgba(29, 78, 216, 0.22)';
    ctx.beginPath();
    ctx.ellipse(ri(cx), ri(feetY + 2), 20, 6, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#fcd34d';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(ri(cx), ri(feetY + 2), 18, 5, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  } else {
    drawShadow(ctx, cx, feetY + 2, 13, 4, 0.2);
  }

  // 망토 (5단계 소품, 몸통 뒤에 그려 자연스럽게 드리움)
  if (cape) {
    const sway = -step;
    box(ctx, cx - 14 + sway, y - 34, 28, 26, '#6d28d9', C.ink, '#a78bfa', '#4c1d95');
    r(ctx, cx - 12 + sway, y - 10, 24, 2, C.amberHi);
    r(ctx, cx - 15 + sway, y - 22, 3, 14, C.ink);
    r(ctx, cx - 14 + sway, y - 22, 2, 13, '#5b21b6');
    r(ctx, cx + 12 + sway, y - 22, 3, 14, C.ink);
    r(ctx, cx + 12 + sway, y - 22, 2, 13, '#5b21b6');
  }

  // 다리 & 신발 (수직 스텝으로 깔끔하게 분리)
  const leftStep = Math.max(0, step);
  const rightStep = Math.max(0, -step);
  box(ctx, cx - 7, y - 16, 6, 12 - leftStep, isMe ? '#1e293b' : '#475569', C.ink);
  box(ctx, cx + 1, y - 16, 6, 12 - rightStep, isMe ? '#1e293b' : '#475569', C.ink);
  box(ctx, cx - 8, y - 5 - leftStep, 8, 5, isMe ? '#7c2d12' : '#334155', C.ink);
  box(ctx, cx + 0, y - 5 - rightStep, 8, 5, isMe ? '#7c2d12' : '#334155', C.ink);

  // 몸통 & 셔츠
  box(ctx, cx - 10, y - 36, 20, 22, coat, C.ink, coatHi);
  r(ctx, cx - 3, y - 34, 6, 14, '#f8fafc');
  // 내 캐릭터 사원증 목걸이 & 배지
  if (isMe) {
    r(ctx, cx - 4, y - 35, 2, 8, C.coral);
    r(ctx, cx + 2, y - 35, 2, 8, C.coral);
    box(ctx, cx - 3, y - 27, 6, 7, '#fef08a', C.ink);
    r(ctx, cx - 1, y - 25, 2, 2, C.primary);
  } else {
    r(ctx, cx - 1, y - 34, 2, 8, 'rgba(30,41,59,0.28)');
  }

  // 양팔
  box(ctx, cx - 14, y - 34 + rightStep, 5, 16, coat, C.ink, coatHi);
  box(ctx, cx + 9, y - 34 + leftStep, 5, 16, coat, C.ink, coatHi);
  r(ctx, cx - 13, y - 20 + rightStep, 3, 4, '#f4c9a6');
  r(ctx, cx + 10, y - 20 + leftStep, 3, 4, '#f4c9a6');

  // 망토 어깨 잠금쇠 (5단계)
  if (cape) {
    r(ctx, cx - 9, y - 36, 18, 3, '#7c3aed');
    r(ctx, cx - 3, y - 36, 6, 3, C.amberHi);
  }

  // 얼굴
  box(ctx, cx - 10, y - 56, 20, 20, '#f6d0b1', C.ink, '#fce4cd');
  // 머리카락 스타일
  r(ctx, cx - 11, y - 59, 22, 8, hair);
  r(ctx, cx - 11, y - 54, 4, style === 2 ? 16 : 9, hair);
  r(ctx, cx + 7, y - 54, 4, style === 2 ? 16 : 9, hair);
  if (style === 0) {
    // 둥근 앞머리
    r(ctx, cx - 7, y - 53, 5, 4, hair);
    r(ctx, cx + 1, y - 53, 5, 3, hair);
  } else if (style === 1) {
    // 톡 솟은 귀여운 머리 가닥
    r(ctx, cx - 2, y - 62, 5, 4, hair);
  } else if (style === 3) {
    // 단정한 캡/베레 포인트
    r(ctx, cx - 11, y - 59, 22, 5, '#fef3c7');
    r(ctx, cx - 12, y - 55, 24, 2, '#d97706');
  }
  // 눈 & 볼터치
  r(ctx, cx - 6, y - 47, 3, 4, C.ink);
  r(ctx, cx + 3, y - 47, 3, 4, C.ink);
  r(ctx, cx - 5, y - 47, 1, 2, '#ffffff');
  r(ctx, cx + 4, y - 47, 1, 2, '#ffffff');
  r(ctx, cx - 8, y - 43, 3, 2, '#f9a8a8');
  r(ctx, cx + 5, y - 43, 3, 2, '#f9a8a8');
  // 미소
  r(ctx, cx - 2, y - 41, 4, 1, '#9a5b42');

  // 안경 (4단계 소품)
  if (glasses) {
    r(ctx, cx - 9, y - 49, 1, 2, C.ink);
    r(ctx, cx + 8, y - 49, 1, 2, C.ink);
    box(ctx, cx - 8, y - 49, 7, 6, 'rgba(219, 234, 254, 0.45)', '#0f172a');
    box(ctx, cx + 1, y - 49, 7, 6, 'rgba(219, 234, 254, 0.45)', '#0f172a');
    r(ctx, cx - 1, y - 47, 2, 1, '#0f172a');
    r(ctx, cx - 6, y - 47, 3, 4, C.ink);
    r(ctx, cx + 3, y - 47, 3, 4, C.ink);
    r(ctx, cx - 5, y - 47, 1, 2, '#ffffff');
    r(ctx, cx + 4, y - 47, 1, 2, '#ffffff');
    r(ctx, cx - 7, y - 48, 2, 1, 'rgba(255,255,255,0.75)');
    r(ctx, cx + 2, y - 48, 2, 1, 'rgba(255,255,255,0.75)');
  }

  // 모자 (3단계 소품)
  if (hat) {
    box(ctx, cx - 12, y - 64, 24, 9, '#0f172a', C.ink, '#334155');
    r(ctx, cx - 11, y - 58, 22, 2, C.amberHi);
    box(ctx, cx - 13, y - 57, 26, 3, '#1e293b', C.ink, '#475569');
    r(ctx, cx - 2, y - 66, 4, 2, C.amberHi);
  }

  // 이름 배지
  if (isMe) {
    // 황금 역삼각형 표시
    const ay = hat ? y - 74 : y - 68;
    r(ctx, cx - 6, ay - 6, 12, 3, C.ink);
    r(ctx, cx - 4, ay - 3, 8, 3, C.ink);
    r(ctx, cx - 2, ay, 4, 2, C.ink);
    r(ctx, cx - 4, ay - 5, 8, 2, C.amberHi);
    r(ctx, cx - 2, ay - 3, 4, 2, C.amber);
    drawPill(ctx, cx, hat ? y - 90 : y - 84, '나', C.primary, '#ffffff', C.amberHi, 11, 8, 18);
  } else if (label) {
    drawPill(ctx, cx, hat ? y - 76 : y - 70, label, 'rgba(30,41,59,0.88)', '#f8fafc', '#94a3b8', 10, 6, 16);
  }
}

function drawHUD(ctx, vw, cam, playerX, peers, deptLabel) {
  // 상단 좌측 부서 표시 배지 (천장 영역 안에 깔끔하게 배치)
  const deptText = fitText(ctx, `부서: ${deptLabel}`, Math.min(180, vw - 160), 10, '700');
  drawPill(ctx, 8 + Math.ceil(ctx.measureText(deptText).width / 2) + 7, 12, deptText, '#0f172a', '#f8fafc', '#3b82f6', 10, 7, 16);

  // 상단 우측 좌표/인원 요약 (좁은 360px에서도 겹치지 않게 간결하게)
  const rightInfo = vw >= 440
    ? `동료 ${peers.length}명 · ${ri(playerX)}m`
    : `동료 ${peers.length}`;
  ctx.font = `700 10px ${FONT}`;
  const rw = Math.ceil(ctx.measureText(rightInfo).width) + 14;
  drawPill(ctx, vw - 8 - rw / 2, 12, rightInfo, '#0f172a', '#e2e8f0', '#475569', 10, 7, 16);

  // 하단 단면 바: 미니맵 (전체 월드 대비 현재 화면 + 주요 지점)
  const mapW = Math.min(460, vw - 32);
  const mapX = ri((vw - mapW) / 2);
  const mapY = SKIRT_TOP + 5;
  const toMapX = (wx) => ri(mapX + (clamp(wx, 0, WORLD_W) / WORLD_W) * mapW);

  // 바 배경
  box(ctx, mapX, mapY, mapW, 5, '#334155', '#0f172a', '#475569');
  // 현재 카메라 뷰포트 범위 하이라이트
  const vx1 = toMapX(cam);
  const vx2 = toMapX(cam + vw);
  r(ctx, vx1, mapY + 1, Math.max(8, vx2 - vx1), 3, '#64748b');

  // 고정 랜드마크 점 & 하단 분리 라벨 (내 마커와 겹치지 않음)
  const marks = [
    { wx: ROBOT_X, color: '#2dd4bf', name: '안내 로봇' },
    { wx: CLASS_X, color: '#60a5fa', name: '교육장' },
    { wx: BOARD_X, color: '#fbbf24', name: '게시판' },
  ];
  for (const m of marks) {
    const mx = toMapX(m.wx);
    r(ctx, mx - 2, mapY - 1, 5, 7, '#0f172a');
    r(ctx, mx - 1, mapY, 3, 5, m.color);
    drawText(ctx, m.name, mx, SKIRT_TOP + 17, 9, m.color, 'center', '700');
  }
  // 동료 점
  for (const p of peers) {
    const mx = toMapX(p.x);
    r(ctx, mx - 1, mapY + 1, 3, 3, '#e2e8f0');
  }
  // 내 위치 마커
  const px = toMapX(playerX);
  r(ctx, px - 3, mapY - 3, 7, 11, '#0f172a');
  r(ctx, px - 2, mapY - 2, 5, 9, C.amberHi);
  r(ctx, px - 1, mapY, 3, 5, C.primary);
}

/**
 * OfficeQuest 횡스크롤 픽셀풍 사무실을 캔버스에 그린다.
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} x 내 캐릭터 중심 월드 좌표 (30~1570)
 * @param {Array<{id: string, x: number, avatar?: object}>} peers 동료 목록 (avatar는 본인이 공개한 경우만)
 * @param {string} dept 부서명
 * @param {{color?: string, hat?: boolean, glasses?: boolean, cape?: boolean}} [avatar] 내 캐릭터 꾸미기
 */
export function draw(ctx, x, peers, dept, avatar) {
  if (!ctx || !ctx.canvas) return;
  const vw = Math.max(1, ri(ctx.canvas.width || 360));
  const vh = Math.max(1, ri(ctx.canvas.height || BASE_H));

  const playerX = Number.isFinite(x) ? clamp(x, 30, 1570) : ROBOT_X;
  const deptLabel = cleanText(dept, 16, '공통 부서');
  const safePeers = Array.isArray(peers)
    ? peers
        .filter((p) => p && Number.isFinite(Number(p.x)))
        .map((p) => ({
          id: cleanText(String(p.id ?? ''), 10, '동료'),
          x: clamp(Number(p.x), 30, 1570),
          avatar: p.avatar,
        }))
        .sort((a, b) => a.x - b.x)
    : [];

  const maxCam = Math.max(0, WORLD_W - vw);
  const cam = clamp(ri(playerX - vw / 2), 0, maxCam);

  ctx.save();
  ctx.imageSmoothingEnabled = false;

  // 배경 전체 클리어 (세로 높이가 다를 때도 안전하게 채움)
  r(ctx, 0, 0, vw, vh, C.ceiling);

  // 월드 좌표계 변환
  ctx.save();
  ctx.translate(-cam, 0);

  drawCeilingAndWall(ctx, cam, vw);
  drawFloor(ctx, cam, vw);

  // 배경 구역 장식 (가시 범위 내만 호출해도 되지만 단순하고 매우 빠름)
  drawLobbyZone(ctx, deptLabel);
  drawHallwayWindows(ctx, cam);
  drawTrainingZone(ctx);
  drawMidOfficeZone(ctx, cam);
  drawBoardZone(ctx, deptLabel);
  drawCafeZone(ctx, cam);

  // 천장 펜던트 조명 (표지판과 겹치지 않는 대칭 배치)
  for (const lx of [312, 558, 782, 1108, 1218, 1382]) {
    drawPendantLamp(ctx, lx, cam, vw);
  }

  // 고정 안내 로봇 (x = 200, 살짝 뒤쪽 Z-depth로 내 캐릭터와 겹침 방지)
  drawRobotNPC(ctx);

  // 동료 캐릭터들 (내 캐릭터보다 뒤에 배치)
  safePeers.forEach((p, idx) => {
    const pal = PEER_PALETTES[hashStr(p.id) % PEER_PALETTES.length];
    const footY = 250 + (idx % 3) * 2;
    drawPerson(ctx, p.x, footY, {
      ...pal,
      ...(p.avatar && { ...p.avatar, ...ME_COLORS[p.avatar.color] }),
      isMe: false,
      label: p.id,
      phase: p.x * 0.16 + idx,
    });
  });

  // 내 캐릭터 (항상 가장 앞, 선택한 색상·소품 + 황금 표시 + '나' 배지)
  const myColor = ME_COLORS[avatar?.color] || ME_COLORS.blue;
  drawPerson(ctx, playerX, 272, {
    coat: myColor.coat,
    coatHi: myColor.coatHi,
    hair: '#3b2820',
    style: 1,
    isMe: true,
    label: '나',
    phase: playerX * 0.18,
    hat: Boolean(avatar?.hat),
    glasses: Boolean(avatar?.glasses),
    cape: Boolean(avatar?.cape),
  });

  ctx.restore();

  // 화면 고정 HUD (상단 부서/인원 배지 + 하단 단면 미니맵)
  drawHUD(ctx, vw, cam, playerX, safePeers, deptLabel);

  ctx.restore();
}
