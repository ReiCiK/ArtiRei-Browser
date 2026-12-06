const api = window.artireiSettings;
const $ = (s) => document.querySelector(s);
let data = null;
let built = false;

function buildEngines() {
  const box = $('#engines');
  for (const e of data.engines) {
    const b = document.createElement('button');
    b.className = 'opt';
    b.setAttribute('role', 'radio');
    b.dataset.value = e.key;
    b.innerHTML = '<span class="dot"></span><span class="txt"><span class="name"></span></span>';
    b.querySelector('.name').textContent = e.name;
    box.appendChild(b);
  }
  built = true;
}

function render() {
  if (!data) return;
  if (!built) buildEngines();
  const s = data.settings;
  $('#glass-sec').hidden = !data.glassSupported;

  document.querySelectorAll('.sw[data-key]').forEach((el) => {
    el.setAttribute('aria-checked', String(!!s[el.dataset.key]));
  });
  document.querySelectorAll('.opts').forEach((group) => {
    group.querySelectorAll('.opt').forEach((o) => {
      o.setAttribute('aria-checked', String(s[group.dataset.key] === o.dataset.value));
    });
  });

  const page = $('#startup-page');
  page.hidden = s.startup !== 'page';
  if (document.activeElement !== page) page.value = s.startupPage || '';
}

async function update(promise) {
  const next = await promise;
  if (next) { data = next; render(); }
}

document.addEventListener('click', (e) => {
  const sw = e.target.closest('.sw[data-key]');
  if (sw) { update(api.set(sw.dataset.key, !data.settings[sw.dataset.key])); return; }

  const opt = e.target.closest('.opt');
  if (opt) { update(api.set(opt.parentElement.dataset.key, opt.dataset.value)); return; }

  if (e.target.closest('#close')) api.close();
});

$('#clear').addEventListener('click', async (e) => {
  const btn = e.currentTarget;
  btn.disabled = true;
  btn.textContent = 'Siliniyor…';
  await api.clearData();
  btn.textContent = 'Silindi';
  setTimeout(() => { btn.textContent = 'Sil'; btn.disabled = false; }, 2000);
});

const page = $('#startup-page');
page.addEventListener('change', () => update(api.set('startupPage', page.value)));
page.addEventListener('keydown', (e) => { if (e.key === 'Enter') page.blur(); });

document.addEventListener('keydown', (e) => { if (e.key === 'Escape') api.close(); });

api.onShow(() => api.get().then((d) => { if (d) { data = d; render(); } }));
api.get().then((d) => { if (d) { data = d; render(); } });
