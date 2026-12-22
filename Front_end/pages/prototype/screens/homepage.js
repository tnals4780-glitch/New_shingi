'use strict';
const root = document.documentElement;
const all = (selector) => [...document.querySelectorAll(selector)];
const byId = (id) => document.getElementById(id);

const theme = document.querySelector('.theme');
function label() { theme.setAttribute('aria-label', root.dataset.theme === 'dark' ? '라이트 모드로 바꾸기' : '다크 모드로 바꾸기'); }
theme.addEventListener('click', () => {
  root.dataset.theme = root.dataset.theme === 'dark' ? 'light' : 'dark';
  try { localStorage.setItem('wisync-theme', root.dataset.theme); } catch { /* 저장이 막혀도 지금 화면에는 적용된다. */ }
  label();
});
label();

// 단계 탭과 제목의 파란 말이 함께 넘어간다. 사용자가 고르면 자동 넘김을 멈춘다.
const tabs = all('[role=tab]');
const scenes = all('.scene');
const words = ['현장 교육이', '현장 교육이', '교육 영상이', '퀴즈가'];
const play = document.querySelector('.play');
let now = 0;
let timer = null;
function show(index) {
  now = (index + tabs.length) % tabs.length;
  tabs.forEach((tab, i) => { tab.setAttribute('aria-selected', String(i === now)); tab.tabIndex = i === now ? 0 : -1; });
  scenes.forEach((scene, i) => { scene.hidden = i !== now; scene.classList.toggle('on', i === now); });
  const word = byId('word');
  if (word.textContent !== words[now]) {
    word.textContent = words[now];
    word.classList.remove('in');
    void word.offsetWidth;
    word.classList.add('in');
  }
}
function run(on) {
  clearInterval(timer);
  timer = on ? setInterval(() => show(now + 1), 5000) : null;
  play.classList.toggle('still', !on);
  play.setAttribute('aria-label', on ? '자동 넘김 멈추기' : '자동으로 넘기기');
}
tabs.forEach((tab, i) => {
  tab.addEventListener('click', () => { run(false); show(i); });
  tab.addEventListener('keydown', (event) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    run(false);
    show(i + step);
    tabs[now].focus();
  });
});
play.addEventListener('click', () => run(!timer));
run(!matchMedia('(prefers-reduced-motion: reduce)').matches);

all('#quiz button').forEach((button) => button.addEventListener('click', () => {
  run(false);
  const right = button.textContent === 'M10';
  all('#quiz button').forEach((other) => { other.className = ''; });
  button.className = right ? 'right' : 'wrong';
  byId('answer').textContent = right ? '정답입니다. 원문 5쪽에서 확인한 값입니다.' : '다시 풀어 보세요. 영상 자막에 답이 있습니다.';
}));
