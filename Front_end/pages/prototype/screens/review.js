// CVT_REVIEW_01 내용 확인(검수): 확인이 필요한 항목만 원문과 대조해 교육에 쓸 값을 고른다
// 분류 4가지(값이 다름 · 값이 없음 · 뜻이 애매함 · 이름이 다름)는 접어 두고 개수만 보여 준다.
let reviewState = { index: 0, done: [], hold: [], choice: null, open: [] }

Pages['/review'] = {
  title: '내용 확인',
  render() {
    const s = reviewState
    const item = REVIEW_ITEMS[s.index]
    const left = REVIEW_ITEMS.length - s.done.length - s.hold.length
    const cur = item.type
    const group = (g) => {
      const items = REVIEW_ITEMS.map((r, i) => [r, i]).filter(([r]) => r.type === g.type)
      const open = g.type === cur || s.open.includes(g.type)
      return `
        <li class="group">
          <button class="group-head ${open ? 'open' : ''}" data-g="${g.type}">
            <span class="badge ${g.tone}">${g.type}</span><span class="muted small">${g.hint}</span>
            <span class="grow"></span><b>${items.length}</b><span class="chev">${open ? '▴' : '▾'}</span>
          </button>
          ${open ? `<ul class="review-list">${items.map(([r, i]) => `
            <li><button class="item ${i === s.index ? 'sel' : ''} ${s.done.includes(i) ? 'checked' : ''}" data-i="${i}">
              <div>${s.done.includes(i) ? '✓ ' : s.hold.includes(i) ? '보류 · ' : ''}${r.title}</div>
              <div class="diff">${r.diff}</div>
            </button></li>`).join('')}</ul>` : ''}
        </li>`
    }
    return `
      ${header()}
      <main class="page">
        ${steps(1)}
        <div class="title-row">
          <div>
            <h1>내용 확인</h1>
            <p class="sub">확인이 필요한 항목만 골라 보여 드려요. 원문과 비교해 맞는 값을 눌러 주세요.</p>
          </div>
          <div class="title-side"><strong id="left">남은 항목 ${left}개</strong><a href="#/edit" class="btn" id="all">전체 내용 보기·수정</a></div>
        </div>
        <div class="review">
          <ul class="groups">${REVIEW_GROUPS.map(group).join('')}</ul>
          <section class="card">
            <strong class="small">원문 ${item.page}쪽</strong>
            <div class="paper">
              <div class="line w60"></div><div class="line"></div><div class="line w80"></div>
              ${ph('작업 그림', 'tall')}
              <div class="highlight">${item.source}</div>
              <div class="line w70"></div>
            </div>
          </section>
          <section class="card side">
            <h2>${item.title}</h2>
            <div class="notice orange">${item.problem}<br><b>${item.diff}</b></div>
            <strong class="small">교육에 쓸 값을 눌러 주세요</strong>
            ${item.candidates.map(([v, from]) => `
              <button class="choice ${s.choice === v ? 'sel' : ''}" data-v="${v}">
                <span class="choice-value">${v}</span><span class="muted small">${from}</span>
              </button>`).join('')}
            <input class="choice-input" id="typed" placeholder="직접 입력" />
            <button class="link" id="hold">정할 수 없어요 · 보류(사유 남기기)</button>
            <div class="grow"></div>
            <button class="btn primary big" id="next" ${s.choice ? '' : 'disabled'}>확인하고 다음 항목</button>
          </section>
        </div>
      </main>`
  },
  mount() {
    bindLogout()
    const s = reviewState
    const rerender = () => render()
    const nextItem = () => {
      s.choice = null
      const remain = REVIEW_ITEMS.findIndex((_, i) => !s.done.includes(i) && !s.hold.includes(i))
      if (remain === -1) {
        // 다 확인하면 처음 상태로 되돌려 두고 미리보기로 (영상·게임·퀴즈 자동 생성)
        reviewState = { index: 0, done: [], hold: [], choice: null, open: [] }
        go('/preview')
      } else {
        s.index = remain
        rerender()
      }
    }

    document.querySelectorAll('.group-head').forEach((el) => {
      el.onclick = () => {
        const g = el.dataset.g
        s.open = s.open.includes(g) ? s.open.filter((x) => x !== g) : [...s.open, g]
        rerender()
      }
    })
    document.querySelectorAll('.item').forEach((el) => {
      el.onclick = () => {
        const i = Number(el.dataset.i)
        if (!s.done.includes(i)) { s.index = i; s.choice = null; rerender() }
      }
    })
    document.querySelectorAll('.choice').forEach((el) => {
      el.onclick = () => { s.choice = el.dataset.v; rerender() }
    })
    document.getElementById('typed').oninput = (e) => {
      s.choice = e.target.value || null
      document.getElementById('next').disabled = !s.choice
      document.querySelectorAll('.choice').forEach((c) => c.classList.remove('sel'))
    }
    document.getElementById('all').onclick = () => { editState.tab = 'text'; editState.sel = 0 }
    // 보류: 시제품에서는 사유 입력 없이 보류로 표시만 한다 (보류 항목은 강좌 생성에 쓰지 않음)
    document.getElementById('hold').onclick = () => { s.hold.push(s.index); nextItem() }
    document.getElementById('next').onclick = () => { s.done.push(s.index); nextItem() }
  },
}
