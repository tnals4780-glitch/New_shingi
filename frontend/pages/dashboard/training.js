import {api} from '/assets/services/training-api.js';
import {badge, empty, escapeHTML as esc} from '/assets/components/training-ui.js';
import {bindViewSettings} from '/assets/components/view-settings.js';

bindViewSettings();

const $ = (selector, parent = document) => parent.querySelector(selector);
const main = $('#content');
const state = {user: null, page: '', document: null, timer: null};
const admin = () => state.user?.role === 'admin';
const educator = () => state.user?.role === 'educator';
const kinds = [['video','교육 영상'],['quiz','퀴즈'],['game','미니게임']];
const endpoint = (type, id) => `/${type}/${encodeURIComponent(id)}`;
const apiSubmit = (form) => Object.fromEntries(new FormData(form));
const seed = () => ({title:'',detail:'',part:'',tool:'',spec:'',condition:'',caution:'',direction:'',
  locator:'',quote:'',ordered:false,issues:[],image:'',roi:null});

function notify(message = '', error = false) {
  const container = $('#notice');
  container.textContent = message;
  container.hidden = !message;
  container.dataset.error = error;
  if (error) {
    container.setAttribute('tabindex', '-1');
    container.focus();
  }
}

async function action(button, task) {
  if (button) button.disabled = true;
  notify();
  try { await task(); }
  catch (error) {
    if (error.status === 401 && state.user) showLogin();
    notify(error.message || '서버에 연결할 수 없습니다.', true);
  } finally { if (button) button.disabled = false; }
}

function showLogin() {
  clearTimeout(state.timer);
  state.user = null;
  state.page = '';
  state.document = null;
  main.replaceChildren();
  $('#workspace').hidden = $('#sign-out').hidden = true;
  $('#sign-in').hidden = false;
  $('#identity').textContent = '';
}

async function start() {
  try {
    state.user = await api('/session');
    $('#identity').textContent = state.user.username;
    $('#sign-in').hidden = true;
    $('#workspace').hidden = $('#sign-out').hidden = false;
    $('#role-label').textContent = admin() ? '관리자' : educator() ? '교육 담당자' : '학습자';
    $('#headline').textContent = admin() ? '지침서에서 교육까지' : educator() ? '공정별 교육 자료' : '오늘 배울 공정을 선택하세요';
    $('#subhead').textContent = admin() ? '작업 기준을 확인하고 교육 영상, 퀴즈, 미니게임을 게시하세요.' :
      educator() ? '승인된 작업 항목을 검색해 교육을 실행하거나 게시를 요청하세요.' : '영상으로 배우고, 미니게임과 퀴즈로 복습하세요.';
    $('#demo-note').hidden = state.user.mode !== 'demo';
    const menu = admin() ? [['manuals','지침서'], ['courses','콘텐츠'], ['results','학습 기록'], ['accounts','계정 관리'], ['requests','게시 요청']]
      : educator() ? [['catalog','교육 검색'], ['requests','게시 요청']] : [['courses','공정별 학습'], ['results','내 학습 기록']];
    $('#navigation').innerHTML = menu.map(([key, label]) => `<button type="button" data-page="${key}">${label}</button>`).join('');
    $('#navigation').onclick = (event) => {
      const button = event.target.closest('button[data-page]');
      if (button) action(button, () => go(button.dataset.page));
    };
    await go(menu[0][0]);
  } catch (error) {
    showLogin();
    if (error.status !== 401) throw error;
  }
}

$('#login-form').onsubmit = (event) => {
  event.preventDefault();
  action(event.submitter, async () => {
    await api('/login', {method:'POST', data:apiSubmit(event.target)});
    event.target.reset();
    await start();
  });
};
$('#sign-out').onclick = (event) => action(event.currentTarget, async () => {
  await api('/logout', {method:'POST'}); showLogin();
});

async function go(page) {
  clearTimeout(state.timer);
  state.page = page;
  for (const button of $('#navigation').querySelectorAll('button')) {
    if (button.dataset.page === page) button.setAttribute('aria-current','page');
    else button.removeAttribute('aria-current');
  }
  main.innerHTML = empty('불러오는 중…');
  if (page === 'manuals') await manuals();
  if (page === 'courses') await courses();
  if (page === 'results') await results();
  if (page === 'accounts') accounts();
  if (page === 'catalog') await catalog();
  if (page === 'requests') await requests();
}

async function manuals() {
  const items = await api('/manuals');
  if (state.page !== 'manuals') return;
  main.innerHTML = `<div class="split"><section class="panel stack"><div>
      <p class="kicker">01 · 자료 준비</p><h2>지침서 등록</h2></div>
    <form id="upload">
      <label>공정 이름<input name="process" maxlength="100" required></label>
      <label>개정 번호<input name="version" maxlength="60" required></label>
      <label>이전 개정본<select name="previous"><option value="">새 지침서</option>
      ${items.map(m => `<option value="${esc(m.id)}">${esc(m.process)} · ${esc(m.version)}</option>`).join('')}</select></label>
      <label>지침서 파일<input name="file" type="file" accept=".pdf,.txt,.md" required></label>
      <p class="hint">PDF·TXT·MD · 최대 16 MB</p><button class="primary" type="submit">등록하고 정보 추출</button>
    </form><button id="sample" type="button">새 합성 예제 불러오기</button>
    <hr><h3>등록된 지침서</h3>
    ${items.length ? items.map(m => `<button class="item" type="button" data-manual="${esc(m.id)}">
      <span><strong>${esc(m.process)}</strong><small class="meta">${esc(m.version)}</small></span>${badge(m.status)}</button>`).join('') : empty('등록된 지침서가 없습니다.')}
  </section><div id="review-area"></div></div>`;
  $('#upload').onsubmit = (event) => {
    event.preventDefault();
    action(event.submitter, async () => {
      notify('지침서에서 작업 단계를 추출하고 있습니다. 완료되면 원문 검토 화면이 열립니다.');
      const document = await api('/manuals', {method:'POST',data:new FormData(event.target)});
      state.document = document;
      await manuals();
      // 서버는 읽을 수 없는 원문도 검수 이력에 남기므로 HTTP 201과 추출 성공을 구분합니다.
      if (document.status === 'unreadable') {
        notify(document.error || '등록했지만 원문을 읽을 수 없습니다.', true);
      } else if (document.status === 'needs_review') {
        notify('원문 검토에서 확인이 필요한 항목과 분석 안내를 확인해 주세요.');
      } else {
        notify('등록을 완료했습니다. 원문과 추출 결과를 확인해 주세요.');
      }
    });
  };
  const upload = $('#upload');
  upload.elements.previous.onchange = () => {
    const previous = items.find(item => item.id === upload.elements.previous.value);
    upload.elements.process.readOnly = Boolean(previous);
    if (previous) upload.elements.process.value = previous.process;
  };
  $('#sample').onclick = (event) => action(event.currentTarget, async () => {
    state.document = await api('/manuals/sample', {method:'POST'});
    await manuals();
  });
  for (const button of main.querySelectorAll('[data-manual]')) {
    button.onclick = () => action(button, async () => {
      state.document = await api(endpoint('manuals',button.dataset.manual));
      markActive();
      editManual();
    });
  }
  markActive();
  editManual();
}

function markActive() {
  for (const button of main.querySelectorAll('[data-manual]')) {
    if (button.dataset.manual === state.document?.id) button.setAttribute('aria-current','true');
    else button.removeAttribute('aria-current');
  }
}

const attributes = [['title','단계 제목'],['detail','작업 설명'],['part','부품'],['tool','공구'],
  ['spec','규격·수치·단위'],['condition','적용 조건'],['direction','작업 방향'],['caution','주의사항']];

function editManual() {
  const doc = state.document;
  const container = $('#review-area');
  if (!doc) { container.innerHTML = empty('지침서를 등록하거나 목록에서 선택하세요.'); return; }
  const uri = endpoint('manuals',doc.id);
  const editable = doc.status !== 'unreadable';
  container.innerHTML = `<section class="panel"><div class="heading"><div><p class="kicker">02 · 원문 검토</p>
      <h2>${esc(doc.process)}</h2><p class="meta">${esc(doc.filename)} · ${esc(doc.version)}
      ${doc.mode === 'demo' ? ' · 시연용' : ''}</p></div>${badge(doc.status)}</div>
    ${doc.error ? `<p class="warning">${esc(doc.error)}</p>` : ''}
    <div class="actions"><a class="button" href="/api${uri}/source">원본 다운로드</a>
      ${editable && doc.status === 'approved' ? `<button class="primary" type="button" id="generate">영상·퀴즈·게임 생성</button>
      <label>개별 생성<select data-generate-kind><option value="video">교육 영상</option><option value="quiz">퀴즈</option>
      <option value="game">미니게임</option></select></label><button type="button" data-generate-one>선택한 콘텐츠 생성</button>` : ''}</div>
    ${doc.status === 'approved' ? `<details id="video-plan"><summary>영상에 작업실 이미지·음성 연결</summary>
      <p>승인된 단계 중 최대 32개를 원문 순서로 선택합니다. 현장 사진이 있으면 그대로 사용합니다.</p>
      <label>작업실 프로젝트 · 개정<input maxlength="80" data-collection></label>
      <button type="button" data-load-media>단계별 자료 불러오기</button>
      <div class="stack" data-video-steps></div>
      <button type="button" class="primary" data-render hidden>선택 자료와 음성 사용 확인 · 영상 생성</button>
    </details>` : ''}
    <hr><div class="review-grid"><section class="sticky"><h3>원문 확인</h3>
      <label>원문 위치<select id="source-location" aria-label="원문 위치">${doc.sections.map(s =>
        `<option value="${esc(s.locator)}">${esc(s.locator)}</option>`).join('')}</select></label>
      <details id="page-visual" hidden><summary>PDF 원문 이미지</summary><img id="page-image" class="page-image" alt="작업지침서 원본 페이지"></details><pre class="source" id="source-text"></pre>
      ${editable ? `<form id="photo-upload"><label>승인된 현장 사진 추가<input name="file" type="file" accept="image/png,image/jpeg" required></label>
        <button type="submit">사진 등록</button></form>` : ''}</section>
    <section class="stack"><h3>작업 단계</h3><div id="step-fields" class="stack"></div>
      ${editable ? `<div class="actions"><button type="button" id="add-step">단계 추가</button>
      <button type="button" id="save-review">검토 저장</button><button type="button" class="primary" id="approve">원문 대조 완료 · 승인</button></div>` : ''}</section></div></section>`;
  const source = $('#source-location');
  source.onchange = () => displaySource(doc);
  displaySource(doc);
  renderSteps(doc, uri);
  if (!editable) return;
  $('#add-step').onclick = () => {
    const first = doc.sections[0];
    doc.outline.push({...seed(), locator:first?.locator || ''});
    renderSteps(doc,uri,doc.outline.length - 1);
    $('#step-fields').lastElementChild?.querySelector('input')?.focus();
  };
  $('#photo-upload').onsubmit = (event) => {
    event.preventDefault();
    action(event.submitter, async () => {
      const asset = await api(uri+'/photos', {method:'POST', data:new FormData(event.target)});
      doc.assets.push(asset);
      editManual();
      notify('사진을 등록했습니다. 작업 단계에서 사진을 선택하세요.');
    });
  };
  for (const [selector, approve] of [['#save-review',false],['#approve',true]]) {
    $(selector).onclick = (event) => action(event.currentTarget, async () => {
      state.document = await api(uri+'/review', {method:'PUT',data:{steps:doc.outline,revision:doc.revision,approve}});
      await manuals();
      notify(approve ? '작업 기준을 승인했습니다. 콘텐츠를 생성할 수 있습니다.' : '검토 내용을 저장했습니다.');
    });
  }
  if ($('#video-plan', container)) bindVideoPlan(doc, uri);
  for (const button of container.querySelectorAll('#generate, [data-generate-one]')) {
    button.onclick = () => action(button, async () => {
      const kind = button.hasAttribute('data-generate-one') ? $('[data-generate-kind]').value : null;
      const response = await api(uri+'/generate', {method:'POST', data:kind ? {kind} : undefined});
      await go('courses');
      await courseDetail(response.id);
    });
  }
}

function bindVideoPlan(doc, uri) {
  const input = $('[data-collection]'), load = $('[data-load-media]');
  const box = $('[data-video-steps]'), render = $('[data-render]');
  input.value = (doc.process + ' ' + doc.version).slice(0, 80);
  input.oninput = () => {box.replaceChildren(); render.hidden = true;};
  load.onclick = () => action(load, async () => {
    const collection = input.value.trim();
    if (!collection) throw Error('프로젝트 이름을 입력하세요.');
    const assets = await api('/studio-assets?collection=' + encodeURIComponent(collection));
    if (collection !== input.value.trim()) return;
    box.replaceChildren();
    const addChoice = (row, step, kind) => {
      const select = document.createElement('select');
      select.name = kind;
      select.setAttribute('aria-label', kind === 'image' ? '장면 이미지' : '장면 음성');
      select.add(new Option(kind === 'voice' ? '자동 음성 합성' : '이미지 없이', ''));
      for (const asset of assets.filter(a => a.locator === step.locator && a.kind === kind)) {
        select.add(new Option(asset.origin + ' · ' + asset.id.slice(0,8), asset.id));
      }
      const preview = document.createElement(kind === 'image' ? 'img' : 'audio');
      preview.hidden = true;
      preview.controls = true;
      preview.width = 220;
      preview.alt = '선택한 교육 이미지';
      select.onchange = () => {
        preview.hidden = !select.value;
        if (select.value) preview.src = '/api/studio-assets/' + select.value + (kind === 'voice' ? '.wav' : '.png');
        else preview.removeAttribute('src');
      };
      row.append(select, preview);
    };
    doc.outline.forEach((step, i) => {
      const row = document.createElement('div');
      row.innerHTML = `<label><input type="checkbox" value="${i+1}"> ${i+1}. ${esc(step.title)} · ${esc(step.locator)}</label>`;
      if (!step.image) addChoice(row, step, 'image');
      addChoice(row, step, 'voice');
      box.append(row);
    });
    render.hidden = false;
  });
  render.onclick = () => action(render, async () => {
    const checked = [...box.querySelectorAll('input:checked')];
    if (!checked.length || checked.length > 32) throw Error('1~32개 단계를 선택해 주세요.');
    const choices = checked.map(field => {
      const row = field.closest('div');
      return {image:$('[name=image]',row)?.value || null, voice:$('[name=voice]',row).value || null};
    });
    const data = {kind:'video',steps:checked.map(field => Number(field.value)),
                  media:{collection:input.value.trim(),choices,confirmed:true}};
    const next = await api(uri+'/generate',{method:'POST',data});
    await go('courses');
    await courseDetail(next.id);
  });
}

function displaySource(doc, locator) {
  const selector = $('#source-location');
  if (locator) selector.value = locator;
  $('#source-text').textContent = doc.sections.find(s => s.locator === selector.value)?.text ||
    '표시할 원문이 없습니다.';
  const page = /^PDF (\d+)쪽/.exec(selector.value)?.[1];
  const visual = $('#page-visual');
  visual.hidden = !page;
  if (page) {
    const image = $('#page-image');
    const url = '/api' + endpoint('manuals',doc.id) + '/pages/' + page;
    if (image.getAttribute('src') !== url) image.src = url;
  }
}

function renderSteps(doc, uri, focusIndex = 0) {
  const container = $('#step-fields');
  container.innerHTML = doc.outline.length ? '' : empty('추출된 단계가 없습니다. 원문을 확인해 단계를 추가하세요.');
  // Limit DOM size for long manuals. Changes stay in doc.outline across pages.
  const size = 12;
  const start = Math.floor(Math.max(0, Math.min(focusIndex, doc.outline.length - 1)) / size) * size;
  if (doc.outline.length > size) {
    const nav = document.createElement('div');
    nav.className = 'actions';
    nav.innerHTML = '<button type="button">이전</button><span></span><button type="button">다음</button>';
    const [prev, label, next] = nav.children;
    label.textContent = (start+1)+'–'+Math.min(start+size, doc.outline.length)+' / '+doc.outline.length+'단계';
    prev.disabled = start === 0;
    next.disabled = start + size >= doc.outline.length;
    prev.onclick = () => renderSteps(doc,uri,start-size);
    next.onclick = () => renderSteps(doc,uri,start+size);
    container.append(nav);
    displaySource(doc, doc.outline[start].locator);
  }
  doc.outline.slice(start, start + size).forEach((step, offset) => {
    const index = start + offset;
    const field = document.createElement('fieldset');
    field.innerHTML = `<legend>${index+1}단계</legend><div class="fields">
      ${attributes.map(([key,label]) => `<label>${label}${key === 'detail' ?
        `<textarea data-field="${key}">${esc(step[key])}</textarea>` :
        `<input data-field="${key}" value="${esc(step[key])}">`}</label>`).join('')}
      <label>근거 위치<select data-field="locator"><option value="">선택</option>${doc.sections.map(s =>
        `<option value="${esc(s.locator)}" ${s.locator===step.locator ? 'selected' : ''}>${esc(s.locator)}</option>`).join('')}</select></label>
      <label>근거 문구<textarea data-field="quote" placeholder="원문에서 실제 문구를 가져오세요.">${esc(step.quote)}</textarea></label>
      <label class="check"><input type="checkbox" data-field="ordered" ${step.ordered ? 'checked' : ''}> 원문에 순서가 명시됨</label>
      ${step.issues.length ? `<div class="warning">${step.issues.map(v=>`<p>${esc(v)}</p>`).join('')}
      <button type="button" data-clear>검토 표시 해제</button></div>` : ''}
      <label>단계 사진<select data-image><option value="">사진 없음</option>${doc.assets.map(a =>
        `<option value="${esc(a.name)}" ${a.name===step.image?'selected':''}>${esc(a.locator)} · ${esc(a.name.slice(0,14))}</option>`).join('')}</select></label>
      <div data-photo></div>
      <div class="actions"><button type="button" data-view>원문 위치 보기</button><button type="button" data-remove class="danger">단계 삭제</button></div></div>`;
    field.addEventListener('input', (event) => {
      const input = event.target;
      if (input.dataset.field) step[input.dataset.field] = input.type === 'checkbox' ? input.checked : input.value;
    });
    $('[data-field="locator"]',field).onchange = (event) => {
      step.locator = event.target.value; displaySource(doc,step.locator);
    };
    $('[data-view]',field).onclick = () => {
      displaySource(doc,step.locator); $('#source-location').focus();
    };
    $('[data-remove]',field).onclick = () => {doc.outline.splice(index,1);renderSteps(doc,uri,start);};
    const clear = $('[data-clear]',field);
    if (clear) clear.onclick = () => {step.issues = [];renderSteps(doc,uri,start);};
    $('[data-image]',field).onchange = (event) => {
      step.image = event.target.value; step.roi = null; renderPhoto(field,uri,step);
    };
    container.append(field);
    renderPhoto(field,uri,step);
  });
}

function renderPhoto(field, uri, step) {
  const area = $('[data-photo]',field);
  area.replaceChildren();
  if (!step.image) return;
  area.innerHTML = '<div class="photo-stage"><img alt="작업 위치를 표시할 사진"><canvas aria-label="마우스로 작업 위치 표시"></canvas></div><p class="hint">사진 위를 드래그해 작업 위치를 표시하세요.</p><button type="button">위치 표시 지우기</button>';
  const image = $('img',area), canvas = $('canvas',area), ctx = canvas.getContext('2d');
  const redraw = (region) => {
    ctx.clearRect(0,0,canvas.width,canvas.height);
    if (!region) return;
    ctx.strokeStyle = '#fcf880'; ctx.lineWidth = Math.max(3,canvas.width/175);
    ctx.strokeRect(region[0]*canvas.width,region[1]*canvas.height,region[2]*canvas.width,region[3]*canvas.height);
  };
  image.onload = () => {canvas.width=image.naturalWidth;canvas.height=image.naturalHeight;redraw(step.roi);};
  image.onerror = () => notify('작업 사진을 불러올 수 없습니다.',true);
  image.src = '/api'+uri+'/photos/'+encodeURIComponent(step.image);
  const point = (event) => {
    const box = canvas.getBoundingClientRect();
    return [Math.max(0, Math.min(1,(event.clientX-box.left)/box.width)),
      Math.max(0, Math.min(1,(event.clientY-box.top)/box.height))];
  };
  let start;
  function region(event) {
    const end=point(event);
    return [Math.min(start[0],end[0]), Math.min(start[1],end[1]),
      Math.abs(start[0]-end[0]), Math.abs(start[1]-end[1])];
  }
  canvas.onpointerdown = (event) => {start=point(event);canvas.setPointerCapture(event.pointerId);};
  canvas.onpointermove = (event) => {if(start) redraw(region(event));};
  canvas.onpointerup = (event) => {
    if (!start) return;
    const value=region(event); start=null;
    if (value[2] > .005 && value[3] > .005) step.roi=value;
    redraw(step.roi);
  };
  canvas.onpointercancel = () => {start=null;redraw(step.roi);};
  $('button',area).onclick=()=>{step.roi=null;redraw(null);};
}

async function courses() {
  const items = await api('/courses');
  if (state.page !== 'courses') return;
  main.innerHTML = `<section class="panel"><div class="heading"><div><p class="kicker">${admin()?'03 · 검토 및 게시':'공정별 학습'}</p>
    <h2>${admin()?'콘텐츠 작업 목록':'이용 가능한 교육'}</h2></div>
    <button type="button" id="reload">새로고침</button></div>
    <div class="courses">${items.map(c => `<article class="card">${badge(c.status)}<h3>${esc(c.process)}</h3>
    <p class="meta">${esc(c.version)}${c.mode==='demo'?' · 시연용':''}</p>
    ${admin() && c.generated ? `<p class="meta">생성 ${Math.round(c.generated-c.created)}초 · 등록부터 승인까지 ${c.reviewed ?
      Math.round(c.reviewed-c.registered)+'초' : '기록 없음'}</p>` : ''}
    <button type="button" data-course="${esc(c.id)}">${admin()?'상세 보기':'학습하기'}</button></article>`).join('')}</div>
    ${!items.length?empty(admin()?'승인된 지침서에서 콘텐츠를 생성하세요.':'아직 게시된 강좌가 없습니다.'):''}</section>
    <div id="course-detail"></div>`;
  $('#reload').onclick = (e) => action(e.currentTarget,()=>go('courses'));
  for(const button of main.querySelectorAll('[data-course]')) {
    button.onclick=()=>action(button,()=>courseDetail(button.dataset.course));
  }
}

async function courseDetail(id) {
  clearTimeout(state.timer);
  const uri = endpoint('courses', id);
  const course = await api(uri);
  const box = $('#course-detail');
  if (!['courses', 'catalog'].includes(state.page) || !box) return;
  const {status, body} = course;
  const hasVideo = Boolean(body.scenes?.length);
  const allReady = kinds.every(([kind]) => body.items?.[kind]?.status === 'ready');
  const canRevise = admin() && ['review','published','failed'].includes(status) && body.items;
  box.innerHTML = `<section class="panel stack"><div class="heading"><div>
    <h2>${esc(course.process)}</h2><p class="meta">${esc(course.version)} · ${course.mode==='demo'?'시연용 · ':''}
    ${hasVideo ? esc(body.format)+(body.voice==='demo-en'?' · 데모 영어 음성':' · 로컬 음성') : ''}</p></div>${badge(status)}</div>
    ${course.error ? `<p class="warning">${esc(course.error)}</p>` : ''}
    ${status==='generating' ? empty('콘텐츠 생성 중입니다. 유형별 진행 상태가 여기에 표시됩니다.') : ''}
    ${admin() && body.items ? `<div class="courses">${kinds.map(([kind, label]) => {
      const item = body.items[kind];
      return `<article class="card"><h3>${label}</h3>${badge(item?.status ?? '미생성')}
        ${item?.error ? `<p class="warning">${esc(item.error)}</p>` : ''}
        ${canRevise ? `<form data-regenerate="${kind}"><label>작업 단계 번호
          <input name="steps" placeholder="자동 선택 또는 1, 2, 3" value="${esc(item?.step_ids?.join(', ') ?? '')}"></label>
          <button type="submit">${item ? '이 콘텐츠만 재생성' : '이 콘텐츠 생성'}</button></form>` : ''}</article>`;
    }).join('')}</div>` : ''}
    ${hasVideo ? `<video controls playsinline preload="metadata" class="course-video" src="/api${uri}/video"></video>` : ''}
    ${(body.study_steps?.length ? body.study_steps : body.scenes)?.length ? `<details><summary>작업 단계와 원문 위치</summary><div class="stack">
      ${(body.study_steps?.length ? body.study_steps : body.scenes).map(s=>`<article id="step-${s.id}" class="card" tabindex="-1"><h3>${s.id}. ${esc(s.title)}</h3>
      <p>${esc(s.detail)}</p><p class="meta">${esc(s.locator)}</p></article>`).join('')}</div></details>` : ''}
    ${admin() ? `<div id="preview-game"></div>${body.quiz?.length ? `<details><summary>퀴즈 미리보기와 정답</summary>
      ${body.quiz.map(q=>`<article class="card"><strong>${esc(q.prompt)}</strong><p>정답 · ${esc(q.choices[q.correct])}</p>
      <p>${esc(q.explanation)}</p><span class="meta">${esc(q.locator)}</span></article>`).join('')}</details>` : ''}
      ${status==='review' && (allReady || !body.items) ? '<label class="check"><input type="checkbox" id="publish-check"> 영상·퀴즈·게임을 원문과 대조했습니다.</label><button type="button" class="primary" id="publish" disabled>승인하고 게시</button>' : ''}`
      : '<div id="play-game"></div><div id="play-quiz"></div>'}</section>`;
  if (status === 'generating') {
    state.timer = setTimeout(() => {
      if (state.page === 'courses') action(null, () => courseDetail(id));
    }, 2000);
  }
  if (admin()) {
    if (body.cards?.length) renderGame($('#preview-game'), course, '');
    for (const form of box.querySelectorAll('[data-regenerate]')) {
      form.onsubmit = (event) => {
        event.preventDefault();
        action(event.submitter, async () => {
          const value = form.elements.steps.value.trim();
          if (value && !/^\d+(\s*,\s*\d+)*$/.test(value)) throw new Error('단계 번호를 쉼표로 구분하세요.');
          const data = {kind: form.dataset.regenerate, base: id};
          if (value) data.steps = value.split(',').map(Number);
          const next = await api(endpoint('manuals', course.manual)+'/generate',{method:'POST',data});
          await courseDetail(next.id);
        });
      };
    }
    const publish = $('#publish');
    if (publish) {
      $('#publish-check').onchange = (event) => {publish.disabled=!event.target.checked;};
      publish.onclick = () => action(publish, async () => {
        await api(uri+'/publish',{method:'POST'});
        await go('courses');
        await courseDetail(id);
        notify('콘텐츠를 게시했습니다. 학습자 계정에서 열 수 있습니다.');
      });
    }
  } else if (body.cards?.length && body.quiz?.length) {
    renderGame($('#play-game'), course, uri);
    renderQuiz($('#play-quiz'), course, uri);
  }
}

async function catalog() {
  main.innerHTML = `<section class="panel stack"><h2>교육 자료 검색</h2>
    <form data-search><label>공정명 또는 작업 항목<input name="q" maxlength="100"></label>
    <button class="primary" type="submit">검색</button></form>
    <div data-matches class="courses"></div></section><div id="course-detail"></div>`;
  const form = $('[data-search]');
  const area = $('[data-matches]');
  async function display() {
    const rows = await api('/catalog?q=' + encodeURIComponent(form.elements.q.value));
    if (!area.isConnected) return;
    $('#course-detail').replaceChildren();
    area.innerHTML = rows.map(row => `<article class="card"><h3>${esc(row.process)}</h3>
      <p class="meta">${esc(row.version)} · ${esc(row.titles.join(' · '))}</p>
      ${row.course ? `<button type="button" data-open="${esc(row.course)}">교육 실행</button>` :
        `<button type="button" data-request="${esc(row.id)}">게시 요청</button>`}</article>`).join('') ||
      empty('검색 조건에 맞는 승인 지침서가 없습니다.');
    for (const button of area.querySelectorAll('[data-open], [data-request]')) {
      button.onclick = () => action(button, async () => {
        if (button.dataset.open) await courseDetail(button.dataset.open);
        else {
          await api(endpoint('publication-requests', button.dataset.request), {method:'POST'});
          await go('requests');
          notify('게시 요청을 등록했습니다.');
        }
      });
    }
  }
  form.onsubmit = (event) => {event.preventDefault(); action(event.submitter, display);};
  await display();
}

async function requests() {
  const rows = await api('/publication-requests');
  if (state.page !== 'requests') return;
  main.innerHTML = `<section class="panel stack"><h2>게시 요청</h2>
    ${rows.map(row => `<article class="card"><h3>${esc(row.process)} · ${esc(row.version)}</h3>
      <p class="meta">${esc(row.requester)}</p>${badge(row.status)}
      ${admin() && row.status==='pending' ? `<button type="button" data-review-manual="${esc(row.manual)}">승인 지침서 열기</button>` : ''}</article>`).join('') ||
      empty('등록된 요청이 없습니다.')}</section>`;
  for (const button of main.querySelectorAll('[data-review-manual]')) {
    button.onclick = () => action(button, async () => {
      state.document = await api(endpoint('manuals', button.dataset.reviewManual));
      await go('manuals');
    });
  }
}

function showScore(element, result, isQuiz) {
  element.innerHTML = `<h3>${result.score} / ${result.total}</h3><div class="results">${result.details.map((r,i) =>
    `<div class="score-row ${r.correct?'':'wrong'}"><strong>${i+1}. ${r.correct?'정답':'다시 확인'} · ${esc(r.expected)}</strong>
     <p>${!isQuiz && !r.correct ? '이 순서에 해당하는 작업입니다. ' : ''}${esc(r.explanation)}</p>
     ${r.step ? `<a href="#step-${r.step}">작업 단계 ${r.step} 복습</a>` : ''}
     ${isQuiz ? `<span class="meta">${esc(r.locator)}</span>` : ''}</div>`).join('')}</div>`;
  for (const link of element.querySelectorAll('a')) link.onclick=()=>{
    const target=$(link.getAttribute('href'));
    if (target) {target.closest('details').open=true;target.focus();}
  };
}

function renderGame(element,course,uri) {
  const game = [...course.body.cards];
  function refresh() {
    element.innerHTML=`<section class="stack"><h3>미니게임 · 작업 순서 맞추기</h3>
      <p class="hint">위·아래 버튼으로 카드를 배열하세요.</p>
      ${game.map((card,i)=>`<div class="card-row"><span>${i+1}. ${esc(card.title)}</span><div class="actions">
      <button type="button" data-move="${i}" data-by="-1" aria-label="${i+1}번 카드 위로" ${i===0?'disabled':''}>↑</button>
      <button type="button" data-move="${i}" data-by="1" aria-label="${i+1}번 카드 아래로" ${i===game.length-1?'disabled':''}>↓</button>
      </div></div>`).join('')}
      <button type="button" data-grade>순서 확인</button><div data-feedback aria-live="polite"></div></section>`;
    for(const button of element.querySelectorAll('[data-move]')) button.onclick=()=>{
      const current=Number(button.dataset.move),delta=Number(button.dataset.by),next=current+delta;
      [game[current],game[next]]=[game[next],game[current]];refresh();
      const buttons=element.querySelectorAll(`[data-move="${next}"]`);
      (Number(buttons[0].dataset.by)===delta && !buttons[0].disabled ? buttons[0] : [...buttons].find(b=>!b.disabled))?.focus();
    };
    $('[data-grade]',element).onclick=(event)=>action(event.currentTarget,async()=>{
      let result;
      if(uri) result=await api(uri+'/results/game',{method:'POST',data:{answers:game.map(c=>c.id)}});
      else {
        const details=course.body.order.map((id,i)=>{
          const card=game.find(c=>c.id===id);
          return {step:id,correct:id===game[i].id,expected:card.title,explanation:card.detail};
        });
        result={score:details.filter(r=>r.correct).length,total:details.length,details};
      }
      showScore($('[data-feedback]',element),result,false);
    });
  }
  refresh();
}

function renderQuiz(element,course,uri) {
  element.innerHTML=`<section class="stack"><h3>퀴즈 · 이해도 확인</h3><form>
    ${course.body.quiz.map((question,i)=>`<fieldset class="stack"><legend>${i+1}. ${esc(question.prompt)}</legend>
      ${question.choices.map((choice,j)=>`<label class="option"><input type="radio" required name="q${i}" value="${j}">${esc(choice)}</label>`).join('')}</fieldset>`).join('')}
    <button class="primary" type="submit">퀴즈 채점</button></form><div aria-live="polite" data-feedback></div></section>`;
  $('form',element).onsubmit=(event)=>{
    event.preventDefault();
    action(event.submitter,async()=>{
      const form=new FormData(event.target);
      const answers=course.body.quiz.map((_,i)=>Number(form.get('q'+i)));
      const result=await api(uri+'/results/quiz',{method:'POST',data:{answers}});
      showScore($('[data-feedback]',element),result,true);
    });
  };
}

async function results() {
  const items = await api('/results');
  if (state.page !== 'results') return;
  main.innerHTML = `<section class="panel stack"><h2>학습 기록</h2>${items.map(item => `<details class="card">
    <summary>${esc(item.process)} · ${item.kind==='quiz'?'퀴즈':'미니게임'} · <strong>${item.score} / ${item.total}</strong></summary>
    <p class="meta">${esc(item.username)} · ${esc(item.version)} · ${esc(new Date(item.created * 1000).toLocaleString('ko-KR'))}</p>
    ${item.details.map((row,i)=>`<p>${i+1}. ${row.correct?'정답':'오답'} · ${esc(row.expected)}<br>${esc(row.explanation)}</p>`).join('')}</details>`).join('') ||
    empty('제출된 학습 결과가 없습니다.')}</section>`;
}

function accounts() {
  main.innerHTML = `<section class="panel stack"><h2>교육 담당자·학습자 계정 추가</h2><form id="account-form">
    <label>아이디<input name="username" pattern="[a-zA-Z0-9_.\\-]{2,40}" required autocomplete="off"></label>
    <label>임시 암호<input name="password" type="password" minlength="12" required autocomplete="new-password"></label>
    <p class="hint">영문·숫자·점·밑줄·하이픈을 입력하세요. 암호는 12자 이상입니다.</p>
    <label>역할<select name="role"><option value="learner">학습자</option><option value="educator">교육 담당자</option></select></label><button class="primary" type="submit">계정 추가</button></form></section>`;
  $('#account-form').onsubmit=(event)=>{
    event.preventDefault();
    action(event.submitter,async()=>{
      const result=await api('/learners',{method:'POST',data:apiSubmit(event.target)});
      event.target.reset();
      notify(`계정 ${result.username}을 만들었습니다.`);
    });
  };
}

action(null,start);
