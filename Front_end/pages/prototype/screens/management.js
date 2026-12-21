// 기존 계정, 학습 기록과 게시 요청 API를 팀 화면에서 엽니다.
function managementPage(title, content) {
  return `${header()}<main class="page"><h1>${title}</h1>${content}</main>`
}

Pages['/accounts'] = {
  title: '계정 관리',
  render() {
    if (!LIVE || Store.company?.role !== 'admin') return managementPage(this.title, '<p>관리자 권한이 필요합니다.</p>')
    return managementPage(this.title, `<form id="account-form" class="card">
      <h2>교육 담당자·학습자 계정 추가</h2>
      <p><label>아이디 <input name="username" required minlength="2" maxlength="40" autocomplete="off"></label></p>
      <p><label>임시 암호 <input name="password" type="password" required minlength="12" autocomplete="new-password"></label></p>
      <p><label>역할 <select name="role"><option value="learner">학습자</option><option value="educator">교육 담당자</option></select></label></p>
      <button class="btn primary" type="submit">계정 추가</button><p role="status" id="account-status"></p>
    </form>`)
  },
  mount() {
    bindLogout()
    const form = document.getElementById('account-form')
    if (!form) return
    const status = document.getElementById('account-status')
    form.onsubmit = async (event) => {
      event.preventDefault()
      const button = event.submitter
      button.disabled = true
      status.textContent = ''
      try {
        const account = await Api.call('/learners', {
          method: 'POST', data: Object.fromEntries(new FormData(form)),
        })
        form.reset()
        status.textContent = `계정 ${account.username}을 만들었습니다.`
      } catch (error) {
        status.textContent = error.message
      } finally {
        button.disabled = false
      }
    }
  },
}

Pages['/results'] = {
  title: '학습 기록',
  render() {
    return managementPage(this.title, '<div id="learning-results" aria-live="polite"></div>')
  },
  async mount() {
    bindLogout()
    const list = document.getElementById('learning-results')
    try {
      const rows = await Api.call('/results')
      list.innerHTML = rows.map(row => `<details class="card">
        <summary>${esc(row.process)} · ${row.kind === "quiz" ? "퀴즈" : "미니게임"} · ${esc(row.score)} / ${esc(row.total)}</summary>
        <p class="muted">${esc(row.username)} · ${esc(row.version)} · ${ymd(row.created)}</p>
        <ol>${row.details.map(item => `<li>${item.correct ? '정답' : '오답'} · ${esc(item.expected)}<p>${esc(item.explanation)}</p></li>`).join('')}</ol>
      </details>`).join('') || '<p>제출된 학습 결과가 없습니다.</p>'
    } catch (error) {
      list.textContent = error.message
    }
  },
}

Pages['/requests'] = {
  title: '게시 요청',
  render() {
    const search = Store.company?.role === 'educator' ? `<form id="publication-search" class="card">
      <label>공정명 또는 작업 항목 <input name="q" maxlength="100"></label>
      <button class="btn primary" type="submit">검색</button><div id="publication-matches"></div>
    </form>` : ''
    return managementPage(this.title, search + '<div id="publication-requests" aria-live="polite"></div>')
  },
  async mount() {
    bindLogout()
    const list = document.getElementById('publication-requests')
    const form = document.getElementById('publication-search')
    async function showRequests() {
      try {
        const rows = await Api.call('/publication-requests')
        list.replaceChildren(...rows.map(row => {
          const item = document.createElement('article')
          item.className = 'card'
          const name = document.createElement('p')
          const status = { pending: '검토 대기', fulfilled: '게시됨', superseded: '개정으로 종료' }
          name.textContent = `${row.process} · ${row.version} · ${row.requester} · ${status[row.status] ?? row.status}`
          item.append(name)
          if (Store.company?.role === 'admin' && row.status === 'pending') {
            const link = document.createElement('a')
            link.href = '#/preview'
            link.textContent = '승인 지침서 열기'
            link.onclick = () => {
              Store.job = { id: row.manual, name: row.process, rev: row.version }
              previewState = freshPreview()
            }
            item.append(link)
          }
          return item
        }))
        if (!rows.length) list.textContent = '등록된 요청이 없습니다.'
      } catch (error) {
        list.textContent = error.message
      }
    }
    if (form) form.onsubmit = async (event) => {
      event.preventDefault()
      const matches = document.getElementById('publication-matches')
      const submit = event.submitter
      submit.disabled = true
      try {
        const rows = await Api.call('/catalog?q=' + encodeURIComponent(form.elements.q.value))
        matches.innerHTML = rows.map(row => `<article>
          <p>${esc(row.process)} · ${esc(row.version)} · ${esc(row.titles.join(' · '))}</p>
          ${row.course ? `<a class="btn" href="?course=${encodeURIComponent(row.course)}#/pkg">교육 실행</a>` :
            `<button class="btn" type="button" data-manual="${esc(row.id)}">게시 요청</button>`}
        </article>`).join('') || '<p>검색 조건에 맞는 승인 지침서가 없습니다.</p>'
        for (const button of matches.querySelectorAll('[data-manual]')) button.onclick = async () => {
          button.disabled = true
          try {
            await Api.call('/publication-requests/' + encodeURIComponent(button.dataset.manual), { method: 'POST' })
            button.textContent = '요청 완료'
            await showRequests()
          } catch (error) {
            list.textContent = error.message
            button.disabled = false
          }
        }
      } catch (error) {
        matches.textContent = error.message
      } finally {
        submit.disabled = false
      }
    }
    await showRequests()
  },
}
