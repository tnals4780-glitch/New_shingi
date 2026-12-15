export const escapeHTML = (value) => String(value ?? '').replace(/[&<>"']/g,
  (c) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));

export const statuses = {
  draft: '초안', needs_review: '확인 필요', approved: '승인됨', unreadable: '읽기 실패',
  generating: '생성 중', review: '게시 전 검토', published: '게시됨', stale: '재검토 필요',
  failed: '생성 실패', ready: '검토 가능', pending: '검토 대기', fulfilled: '게시 완료',
  superseded: '새 개정본 확인 필요',
};

export const badge = (status) => `<span class="tag ${['failed','unreadable'].includes(status) ? 'bad' :
  ['stale','needs_review','review'].includes(status) ? 'warn' : ''}">${escapeHTML(statuses[status] ?? status)}</span>`;

export const empty = (text) => `<p class="empty">${escapeHTML(text)}</p>`;
