const W = 800;
const H = 400;
const COLS = 4;
const ROWS = 2;
const LABELS = ["A", "B", "C", "D", "E", "F", "G", "H"];

function clamp(n, min, max) {
  return Math.min(max, Math.max(min, n));
}

function parsePoints(text) {
  const points = [];
  for (const line of String(text || "").split(/\r?\n/)) {
    const m = line.trim().match(/^(-?\d+)\s*,\s*(-?\d+)$/);
    if (!m) continue;
    const x = Number(m[1]);
    const y = Number(m[2]);
    if (Number.isFinite(x) && Number.isFinite(y)) points.push({ x, y });
  }
  return points;
}

function pointToCanvas(p) {
  return {
    x: clamp(p.x, 0, 1000) / 1000 * W,
    y: clamp(p.y, 0, 1000) / 1000 * H,
  };
}

function drawBoard(ctx, points) {
  ctx.clearRect(0, 0, W, H);
  if(ctx.canvas.photo)ctx.drawImage(ctx.canvas.photo,0,0,W,H);
  else{
  ctx.fillStyle = "#f7f7f2";
  ctx.fillRect(0, 0, W, H);

  const cw = W / COLS;
  const ch = H / ROWS;

  ctx.strokeStyle = "#555";
  ctx.lineWidth = 2;
  for (let c = 0; c <= COLS; c++) {
    const x = c * cw;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, H);
    ctx.stroke();
  }
  for (let r = 0; r <= ROWS; r++) {
    const y = r * ch;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(W, y);
    ctx.stroke();
  }

  ctx.fillStyle = "#222";
  ctx.font = "bold 28px sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const i = r * COLS + c;
      const label = LABELS[i] || "";
      ctx.fillText(label, c * cw + cw / 2, r * ch + ch / 2);
    }
  }

  }
  points.forEach((p, i) => {
    const pt = pointToCanvas(p);
    ctx.fillStyle = "#d9382a";
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#fff";
    ctx.lineWidth = 2;
    ctx.stroke();

    const n = String(i + 1);
    ctx.fillStyle = "#111";
    ctx.font = "bold 14px sans-serif";
    ctx.textAlign = "left";
    ctx.textBaseline = "bottom";
    ctx.fillText(n, pt.x + 9, pt.y - 6);
  });
}

function normalizeClick(canvas, event) {
  const rect = canvas.getBoundingClientRect();
  const x = Math.round(clamp((event.clientX - rect.left) / rect.width, 0, 1) * 1000);
  const y = Math.round(clamp((event.clientY - rect.top) / rect.height, 0, 1) * 1000);
  return { x, y };
}

function ensureCanvas(form) {
  let canvas = form.querySelector("canvas");
  if (!canvas) {
    canvas = document.createElement("canvas");
    form.appendChild(canvas);
  }
  canvas.width = W;
  canvas.height = H;
  return canvas;
}

function ensureHidden(form, name) {
  let input = form.querySelector("input[type=hidden][name='" + name + "']");
  if (!input) {
    input = document.createElement("input");
    input.type = "hidden";
    input.name = name;
    form.appendChild(input);
  }
  return input;
}

async function loadImage(canvas,id){
  canvas.hidden=true;
  const img=new Image();
  img.src='/drawing/'+id;
  await img.decode();
  canvas.photo=img;
  canvas.style.aspectRatio=img.naturalWidth+'/'+img.naturalHeight;
  canvas.hidden=false;
}
async function setupPlay(form) {
  const canvas = ensureCanvas(form);
  const ctx = canvas.getContext("2d");
  if(form.dataset.image)await loadImage(canvas,form.dataset.image);
  if(form.dataset.drill==='review'){
    drawBoard(ctx,JSON.parse(form.dataset.points).map(([x,y])=>({x,y})));
    return;
  }
  const xInput = ensureHidden(form, "x");
  const yInput = ensureHidden(form, "y");
  drawBoard(ctx, []);
  canvas.addEventListener("click", (event) => {
    const p = normalizeClick(canvas, event);
    xInput.value = String(p.x);
    yInput.value = String(p.y);
    drawBoard(ctx, [p]);
    if (typeof form.requestSubmit === "function") form.requestSubmit();
    else form.submit();
  });
}

async function setupEdit(form) {
  const canvas = ensureCanvas(form);
  const ctx = canvas.getContext("2d");
  if(form.dataset.image)await loadImage(canvas,form.dataset.image);
  const textarea = form.querySelector("textarea[name='source']");
  const redraw = () => {
    const points = textarea ? parsePoints(textarea.value) : [];
    drawBoard(ctx, points);
  };

  redraw();

  if (textarea) {
    const select=form.elements.drawing;
    if(select)select.addEventListener('change',async()=>{
      const output=form.querySelector('output'),button=form.querySelector('button');
      textarea.value='';
      canvas.photo=null;
      canvas.style.aspectRatio='';
      output.textContent='';
      button.disabled=select.disabled=true;
      try{
        if(select.value){
          await loadImage(canvas,select.value);
          const marks=JSON.parse(select.selectedOptions[0].dataset.marks);
          textarea.value=marks.map(m=>m.x+','+m.y).join('\n');
          output.textContent=marks.length?'후보 번호 및 중심 좌표 · '+marks.map(m=>m.index+'번 '+m.x+','+m.y).join(' / '):'표시가 없습니다. 수동 지정하세요.';
        }
        canvas.hidden=false;
        redraw();
        button.disabled=false;
      }catch{output.textContent='도면을 불러올 수 없습니다.'}
      finally{select.disabled=false}
    });
    textarea.addEventListener("input", redraw);
  }

  canvas.addEventListener("click", (event) => {
    const p = normalizeClick(canvas, event);
    if (textarea) {
      const line = p.x + "," + p.y;
      const value = String(textarea.value || "");
      textarea.value = value && !value.endsWith("\n") ? value + "\n" + line : value + line;
    }
    redraw();
  });
}

function init() {
  const forms = document.querySelectorAll("form[data-drill]");
  for (const form of forms) {
    const mode = form.getAttribute("data-drill");
    if(mode==='play'||mode==='review')setupPlay(form).catch(()=>form.textContent='도면을 불러올 수 없습니다.');
    else if (mode === "edit") setupEdit(form).catch(()=>form.textContent='도면 연결을 확인하세요.');
    else {
      const canvas = ensureCanvas(form);
      const ctx = canvas.getContext("2d");
      drawBoard(ctx, []);
    }
  }
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", init);
} else {
  init();
}
