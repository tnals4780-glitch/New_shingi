// CVT_REVIEW_01 내용 확인(검수): 오류·모순·확인 필요 항목만 원문과 대조해 값을 고른다
let reviewState = { index: 0, done: [], choice: null }

Pages['/review'] = {
  title: '내용 확인',
  render() {
    const s = reviewState
    const item = REVIEW_ITEMS[s.index]
    const left = REVIEW_ITEMS.length - s.done.length
    return `
      ${header()}
      <main class="page">
        ${steps(1)}
        <div class="title-row">
          <div>
            <h1>내용 확인</h1>
            <p class="sub">확인이 필요한 항목만 골라 보여 드려요. 원문과 비교해 맞는 값을 눌러 주세요.</p>
          </div>
          <strong>남은 항목 ${left}개</strong>
        </div>
        <div class="review">
          <ul class="review-list">
            ${REVIEW_ITEMS.map((r, i) => `
              <li><button class="item ${i === s.index ? 'sel' : ''} ${s.done.includes(i) ? 'checked' : ''}" data-i="${i}">
                <span class="badge ${r.tone}">${s.done.includes(i) ? '✓ 확인함' : r.type}</span>
                <div>${r.title}</div>
              </button></li>`).join('')}
          </ul>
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
            <div class="notice orange">${item.problem}</div>
            <strong class="small">교육에 쓸 값을 눌러 주세요</strong>
            ${item.candidates.map(([v, from]) => `
              <button class="choice ${s.choice === v ? 'sel' : ''}" data-v="${v}">
                <span class="choice-value">${v}</span><span class="muted small">${from}</span>
              </button>`).join('')}
            <input class="choice-input" id="typed" placeholder="직접 입력" />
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
    document.getElementById('next').onclick = () => {
      s.done.push(s.index)
      s.choice = null
      const remain = REVIEW_ITEMS.findIndex((_, i) => !s.done.includes(i))
      if (remain === -1) {
        // 다 확인하면 처음 상태로 되돌려 두고 미리보기로 (영상·게임·퀴즈 자동 생성)
        reviewState = { index: 0, done: [], choice: null }
        go('/preview')
      } else {
        s.index = remain
        rerender()
      }
    }
  },
}
