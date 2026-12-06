const strip = document.getElementById('tabs');
const addBtn = document.getElementById('newtab');
const urlInput = document.getElementById('url');
const backBtn = document.getElementById('back');
const fwdBtn = document.getElementById('forward');
const reloadBtn = document.getElementById('reload');
const engineName = document.getElementById('engine-name');

const CLOSE_SVG = '<svg viewBox="0 0 16 16"><path d="M4 4l8 8M12 4l-8 8"/></svg>';
const HOME_SVG = '<svg viewBox="0 0 16 16"><path d="M2.5 7.5L8 3l5.5 4.5"/><path d="M4 6.5V13h8V6.5"/><path d="M6.8 13V9.5h2.4V13"/></svg>';
const GLOBE_SVG = '<svg viewBox="0 0 16 16"><circle cx="8" cy="8" r="5.5"/><path d="M2.5 8h11"/><path d="M8 2.5c-2.2 2-2.2 9 0 11M8 2.5c2.2 2 2.2 9 0 11"/></svg>';

const MASK_SVG = '<svg viewBox="0 0 16 16"><path d="M1.5 8s2.3-4 6.5-4 6.5 4 6.5 4-2.3 4-6.5 4-6.5-4-6.5-4z"/><circle cx="8" cy="8" r="1.8"/><path d="M3 13L13 3"/></svg>';

let state = { tabs: [], activeId: null, canGoBack: false, canGoForward: false };
const els = new Map();           // sekme id -> eleman (yerinde guncellenir, yeniden olusturulmaz)
const startedAt = performance.now();

function iconEl(svg) {
  const s = document.createElement('span');
  s.className = 'fav fav-icon';
  s.innerHTML = svg;
  return s;
}

function makeFav(t) {
  if (t.private) return iconEl(MASK_SVG);
  if (t.favicon) {
    const img = document.createElement('img');
    img.className = 'fav';
    img.src = t.favicon;
    img.alt = '';
    img.onerror = () => img.replaceWith(iconEl(GLOBE_SVG));
    return img;
  }
  return iconEl(t.url === '' ? HOME_SVG : GLOBE_SVG);
}

function buildTab(t) {
  const el = document.createElement('div');
  el.className = 'tab';
  el.dataset.id = t.id;

  const title = document.createElement('span');
  title.className = 'title';

  const close = document.createElement('button');
  close.className = 'tab-close';
  close.title = 'Sekmeyi kapat (Ctrl+W)';
  close.setAttribute('aria-label', 'Sekmeyi kapat');
  close.innerHTML = CLOSE_SVG;

  el.append(makeFav(t), title, close);
  el.dataset.fav = t.private ? 'private' : (t.favicon || (t.url === '' ? 'home' : 'globe'));
  if (t.private) el.classList.add('private');

  // Yeni sekme asagidan yukari kayarak gelir (acilistaki ilk yukleme haric)
  if (performance.now() - startedAt > 1200) {
    el.classList.add('enter');
    el.addEventListener('animationend', () => el.classList.remove('enter'), { once: true });
  }
  return el;
}

function updateTab(el, t) {
  el.classList.toggle('active', t.id === state.activeId);

  const favKey = t.private ? 'private' : (t.favicon || (t.url === '' ? 'home' : 'globe'));
  if (el.dataset.fav !== favKey) {
    el.replaceChild(makeFav(t), el.firstChild);
    el.dataset.fav = favKey;
  }
  const title = el.querySelector('.title');
  const text = t.title || 'Yeni sekme';
  if (title.textContent !== text) title.textContent = text;
}

function isLive(n) { return n !== addBtn && !n.classList.contains('leave'); }
function nextLive(n) {
  let x = n.nextElementSibling;
  while (x && !isLive(x)) x = x.nextElementSibling;
  return x;
}
function firstLive() {
  let x = strip.firstElementChild;
  while (x && !isLive(x)) x = x.nextElementSibling;
  return x;
}

// Kapanan sekme asagi kayip solarak kaybolur, yanindakiler yerine kayar
function removeTab(el) {
  const w = el.getBoundingClientRect().width;
  el.style.flex = '0 0 ' + w + 'px';
  el.classList.remove('active', 'enter');
  el.classList.add('leave');
  el.addEventListener('animationend', () => el.remove(), { once: true });
  setTimeout(() => el.remove(), 400); // animasyon kapaliysa yedek
}

function render() {
  const ids = new Set(state.tabs.map((t) => t.id));
  for (const [id, el] of els) {
    if (!ids.has(id)) { els.delete(id); removeTab(el); }
  }

  let prev = null;
  for (const t of state.tabs) {
    let el = els.get(t.id);
    if (!el) { el = buildTab(t); els.set(t.id, el); }
    updateTab(el, t);
    const wanted = prev ? nextLive(prev) : firstLive();
    if (wanted !== el) strip.insertBefore(el, wanted || addBtn);
    prev = el;
  }

  const active = state.tabs.find((t) => t.id === state.activeId);
  document.body.classList.toggle('loading', !!(active && active.loading));
  document.documentElement.classList.toggle('glass', !!(state.glass && active && active.url === ''));
  backBtn.disabled = !state.canGoBack;
  fwdBtn.disabled = !state.canGoForward;
  document.body.classList.toggle('maximized', !!state.maximized);
  document.getElementById('wmax').title = state.maximized ? 'Pencere boyutuna getir' : 'Ekranı kapla';
  engineName.textContent = state.engine || '';
  if (active && document.activeElement !== urlInput) urlInput.value = active.url;
}

strip.addEventListener('click', (e) => {
  const tab = e.target.closest('.tab');
  if (!tab) return;
  const id = Number(tab.dataset.id);
  if (e.target.closest('.tab-close')) window.artirei.closeTab(id);
  else window.artirei.switchTab(id);
});
strip.addEventListener('auxclick', (e) => {
  const tab = e.target.closest('.tab');
  if (tab && e.button === 1) window.artirei.closeTab(Number(tab.dataset.id));
});

addBtn.addEventListener('click', () => window.artirei.newTab());
backBtn.addEventListener('click', () => window.artirei.back());
fwdBtn.addEventListener('click', () => window.artirei.forward());
reloadBtn.addEventListener('click', () => {
  if (document.body.classList.contains('loading')) window.artirei.stop();
  else window.artirei.reload();
});

document.getElementById('urlform').addEventListener('submit', (e) => {
  e.preventDefault();
  window.artirei.go(urlInput.value);
  urlInput.blur();
});
urlInput.addEventListener('focus', () => urlInput.select());
urlInput.addEventListener('blur', () => {
  const active = state.tabs.find((t) => t.id === state.activeId);
  if (active) urlInput.value = active.url;
});

document.getElementById('wmin').addEventListener('click', () => window.artirei.minimize());
document.getElementById('wmax').addEventListener('click', () => window.artirei.toggleMaximize());
document.getElementById('wclose').addEventListener('click', () => window.artirei.closeWindow());
document.getElementById('private-btn').addEventListener('click', () => window.artirei.newPrivateTab());
document.getElementById('settings-btn').addEventListener('click', () => window.artirei.toggleSettings());
document.getElementById('engine').addEventListener('click', (e) => {
  const r = e.currentTarget.getBoundingClientRect();
  window.artirei.engineMenu(r.left, r.bottom);
});

window.artirei.onState((s) => { state = s; render(); });
window.artirei.onFocusUrl(() => { urlInput.focus(); urlInput.select(); });
window.artirei.ready();
