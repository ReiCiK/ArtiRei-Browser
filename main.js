const { app, BrowserWindow, WebContentsView, ipcMain, Menu, session, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { spawn, execFile } = require('child_process');
const { pathToFileURL } = require('url');
const { AD_HOSTS, TRACKER_HOSTS } = require('./blocklist');

const TABSTRIP_H = 38;
const TOOLBAR_H = 46;
const CHROME_H = TABSTRIP_H + TOOLBAR_H;
const NEWTAB = pathToFileURL(path.join(__dirname, 'ui', 'newtab.html')).href;
const NEWTAB_PRIVATE = pathToFileURL(path.join(__dirname, 'ui', 'newtab-private.html')).href;
const PRIVATE_PARTITION = 'artirei-private'; // 'persist:' yok: gizli sekmeler yalnizca bellekte tutulur
const UNINSTALL = process.argv.includes('--uninstall');

// Sayfa alani pencereden hafif iceride ve yuvarlak kosel durur (degerleri 0 yaparsan duz olur)
const PAGE_INSET = 8;
const PAGE_RADIUS = 12;

const isNewTabUrl = (u) => u.startsWith(NEWTAB) || u.startsWith(NEWTAB_PRIVATE);
function clearPrivateData() {
  const ps = session.fromPartition(PRIVATE_PARTITION);
  ps.clearStorageData().catch(() => {});
  ps.clearCache().catch(() => {});
}

const ENGINES = {
  google: { name: 'Google', url: 'https://www.google.com/search?q=' },
  brave: { name: 'Brave', url: 'https://search.brave.com/search?q=' },
  yahoo: { name: 'Yahoo!', url: 'https://search.yahoo.com/search?p=' },
  duckduckgo: { name: 'DuckDuckGo', url: 'https://duckduckgo.com/?q=' },
};

/* ---------- Ayarlar ---------- */
const DEFAULTS = {
  searchEngine: 'duckduckgo',
  adBlock: true,
  trackerBlock: true,
  sendDnt: true,
  clearOnExit: false,
  startup: 'newtab', // 'newtab' | 'restore' | 'page'
  startupPage: '',
  launchAtLogin: false,
  glass: true,
  allowSites: [],
};
const settings = { ...DEFAULTS, allowSites: [] };
const BOOLS = ['adBlock', 'trackerBlock', 'sendDnt', 'clearOnExit', 'launchAtLogin', 'glass'];
let settingsPath = '';
let sessionPath = '';

/* ---------- Saydam (bulanik) yeni sekme sayfasi: Windows 11 ---------- */
const GLASS_OK = process.platform === 'win32' && (Number(os.release().split('.')[2]) || 0) >= 22621;
function glassOn() { return GLASS_OK && settings.glass; }
function tabBackground(isNewTab) {
  return isNewTab ? (glassOn() ? '#00000000' : '#0A1128') : '#FFFFFF';
}
function applyGlass() {
  if (!win || win.isDestroyed()) return;
  const on = glassOn();
  try { win.setBackgroundMaterial(on ? 'acrylic' : 'none'); } catch (err) { /* desteklenmiyor */ }
  win.setBackgroundColor(on ? '#00000000' : '#0A1128');
  for (const t of tabs.values()) {
    t.view.setBackgroundColor(tabBackground(isNewTabUrl(t.view.webContents.getURL())));
  }
}

function loadSettings() {
  try {
    const s = JSON.parse(fs.readFileSync(settingsPath, 'utf8'));
    for (const k of Object.keys(DEFAULTS)) {
      if (k in s && typeof s[k] === typeof DEFAULTS[k]) settings[k] = s[k];
    }
    if (!ENGINES[settings.searchEngine]) settings.searchEngine = DEFAULTS.searchEngine;
    if (!['newtab', 'restore', 'page'].includes(settings.startup)) settings.startup = 'newtab';
    settings.allowSites = Array.isArray(settings.allowSites)
      ? settings.allowSites.filter((x) => typeof x === 'string') : [];
  } catch (err) { /* ilk acilis: varsayilanlar */ }
}
function saveSettings() {
  try { fs.writeFileSync(settingsPath, JSON.stringify(settings)); } catch (err) { /* yazilamadi */ }
}
function searchUrl(q) {
  return ENGINES[settings.searchEngine].url + encodeURIComponent(q);
}
function applyLoginItem() {
  try {
    app.setLoginItemSettings({
      openAtLogin: settings.launchAtLogin,
      path: process.execPath,
      args: app.isPackaged ? [] : [app.getAppPath()],
    });
  } catch (err) { /* desteklenmiyor */ }
}

function applySetting(key, value) {
  if (BOOLS.includes(key) && typeof value === 'boolean') settings[key] = value;
  else if (key === 'searchEngine' && ENGINES[value]) settings[key] = value;
  else if (key === 'startup' && ['newtab', 'restore', 'page'].includes(value)) settings[key] = value;
  else if (key === 'startupPage' && typeof value === 'string') settings[key] = value.trim().slice(0, 500);
  else return;

  if (key === 'launchAtLogin') applyLoginItem();
  if (key === 'adBlock') { settings.trackerBlock = value; applyBlocker(); }
  if (key === 'glass') applyGlass();
  if (key === 'startup') {
    if (value === 'restore') saveSession();
    else { try { fs.unlinkSync(sessionPath); } catch (err) { /* dosya yok */ } }
  }
  saveSettings();
  push();
}

/* ---------- Adres cubugu girdisini cozumleme ---------- */
function toUrl(input) {
  const t = String(input || '').trim();
  if (!t) return null;
  const scheme = t.match(/^([a-z][a-z0-9+.-]*):\/\//i);
  if (scheme) {
    const p = scheme[1].toLowerCase();
    return p === 'http' || p === 'https' ? t : null;
  }
  if (/^localhost(:\d+)?([\/?#]|$)/i.test(t) || /^\d{1,3}(\.\d{1,3}){3}(:\d+)?([\/?#]|$)/.test(t)) {
    return 'http://' + t;
  }
  if (!/\s/.test(t) && /^[^\s\/]+\.[a-z]{2,}(:\d+)?([\/?#].*)?$/i.test(t)) {
    return 'https://' + t;
  }
  return searchUrl(t);
}

/* ---------- Pencere ve sekme durumu ---------- */
let win = null;
const tabs = new Map();
let order = [];
let activeId = null;
let nextId = 1;

function activeTab() { return tabs.get(activeId) || null; }

function displayUrl(wc) {
  const u = wc.getURL();
  return isNewTabUrl(u) ? '' : u;
}

function push() {
  if (!win || win.isDestroyed()) return;
  const a = activeTab();
  const nav = a ? a.view.webContents.navigationHistory : null;
  win.webContents.send('state', {
    activeId,
    maximized: win.isMaximized(),
    glass: glassOn(),
    engine: ENGINES[settings.searchEngine].name,
    canGoBack: nav ? nav.canGoBack() : false,
    canGoForward: nav ? nav.canGoForward() : false,
    tabs: order.map((id) => {
      const t = tabs.get(id);
      return { id, title: t.title, favicon: t.favicon, loading: t.loading, private: t.private, url: displayUrl(t.view.webContents) };
    }),
  });
  scheduleSave();
}

function layout() {
  if (!win || win.isDestroyed()) return;
  const [w, h] = win.getContentSize();
  for (const [id, t] of tabs) {
    t.view.setBounds(
      id === activeId
        ? { x: PAGE_INSET, y: CHROME_H, width: Math.max(0, w - 2 * PAGE_INSET), height: Math.max(0, h - CHROME_H - PAGE_INSET) }
        : { x: 0, y: CHROME_H, width: 0, height: 0 }
    );
  }
  if (settingsOpen && settingsView) settingsView.setBounds(settingsBounds());
}

/* ---------- Sekmeleri hatirlama ---------- */
let saveTimer = null;
function scheduleSave() {
  if (settings.startup !== 'restore') return;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveSession, 600);
}
function saveSession() {
  if (settings.startup !== 'restore' || !tabs.size) return;
  const items = order
    .filter((id) => !tabs.get(id).private) // gizli sekmeler kaydedilmez
    .map((id) => {
      const u = tabs.get(id).view.webContents.getURL();
      return { id, url: u.startsWith(NEWTAB) ? 'newtab' : u };
    })
    .filter((x) => x.url === 'newtab' || /^https?:\/\//i.test(x.url));
  if (!items.length) return;
  const data = {
    active: Math.max(0, items.findIndex((x) => x.id === activeId)),
    tabs: items.map((x) => x.url),
  };
  try { fs.writeFileSync(sessionPath, JSON.stringify(data)); } catch (err) { /* yazilamadi */ }
}

function startTabs() {
  let restored = false;
  if (settings.startup === 'restore') {
    try {
      const data = JSON.parse(fs.readFileSync(sessionPath, 'utf8'));
      const list = (Array.isArray(data.tabs) ? data.tabs : [])
        .filter((u) => u === 'newtab' || (typeof u === 'string' && /^https?:\/\//i.test(u)))
        .slice(0, 40);
      if (list.length) {
        const ids = list.map((u) => createTab(u === 'newtab' ? NEWTAB : u, false));
        switchTab(ids[Math.min(Math.max(0, Number(data.active) | 0), ids.length - 1)]);
        restored = true;
      }
    } catch (err) { /* kayit yok */ }
  }
  if (!restored) {
    const page = settings.startup === 'page' ? toUrl(settings.startupPage) : null;
    createTab(page || NEWTAB);
  }
}

/* ---------- Sekmeler ---------- */
function createTab(url, activate = true, priv = false) {
  const view = new WebContentsView({
    webPreferences: {
      sandbox: true, contextIsolation: true, nodeIntegration: false,
      preload: path.join(__dirname, 'page-preload.js'),
      ...(priv ? { partition: PRIVATE_PARTITION } : {}),
    },
  });
  const id = nextId++;
  const tab = { id, view, title: priv ? 'Gizli sekme' : 'Yeni sekme', favicon: '', loading: false, blocked: 0, private: priv };
  tabs.set(id, tab);
  order.push(id);
  view.setBackgroundColor(tabBackground(!url || isNewTabUrl(url)));
  if (typeof view.setBorderRadius === 'function') view.setBorderRadius(PAGE_RADIUS);
  win.contentView.addChildView(view);

  const wc = view.webContents;
  wc.setWindowOpenHandler(({ url: u }) => {
    const target = toUrl(u);
    if (target) createTab(target, true, priv);
    return { action: 'deny' };
  });
  wc.on('page-title-updated', (e, title) => { tab.title = title; push(); });
  wc.on('page-favicon-updated', (e, icons) => { tab.favicon = icons[0] || ''; push(); });
  wc.on('did-start-loading', () => { tab.loading = true; push(); });
  wc.on('did-stop-loading', () => { tab.loading = false; push(); });
  wc.on('did-navigate', () => {
    tab.favicon = ''; tab.blocked = 0;
    view.setBackgroundColor(tabBackground(isNewTabUrl(wc.getURL())));
    push();
  });
  wc.on('did-navigate-in-page', push);
  wc.on('before-input-event', handleKey);
  wc.on('will-navigate', (e, navUrl) => {
    // Yeni sekme sayfasindaki arama kutusu: secili arama motoruyla ara
    const base = navUrl.split('?')[0];
    if (base === NEWTAB || base === NEWTAB_PRIVATE) {
      e.preventDefault();
      const target = toUrl(new URL(navUrl).searchParams.get('q'));
      if (target) wc.loadURL(target);
    }
  });

  wc.loadURL(url || (priv ? NEWTAB_PRIVATE : NEWTAB));
  if (activate) switchTab(id);
  else { view.setVisible(false); layout(); push(); }
  return id;
}

function switchTab(id) {
  if (!tabs.has(id)) return;
  activeId = id;
  for (const [tid, t] of tabs) t.view.setVisible(tid === id);
  layout();
  const wc = tabs.get(id).view.webContents;
  if (displayUrl(wc) === '') {
    win.webContents.focus();
    win.webContents.send('focus-url');
  } else {
    wc.focus();
  }
  push();
}

function closeTab(id) {
  const t = tabs.get(id);
  if (!t) return;
  if (tabs.size === 1) { win.close(); return; }
  const idx = order.indexOf(id);
  order.splice(idx, 1);
  tabs.delete(id);
  win.contentView.removeChildView(t.view);
  t.view.webContents.close();
  if (t.private && ![...tabs.values()].some((x) => x.private)) clearPrivateData();
  if (activeId === id) switchTab(order[Math.min(idx, order.length - 1)]);
  else push();
}

function cycleTab(step) {
  if (order.length < 2) return;
  const i = order.indexOf(activeId);
  switchTab(order[(i + step + order.length) % order.length]);
}

/* ---------- Klavye kisayollari ---------- */
function handleKey(event, input) {
  if (input.type !== 'keyDown') return;
  const key = input.key.toLowerCase();
  const ctrl = input.control || input.meta;
  const a = activeTab();
  let handled = true;

  if (ctrl && key === 't') createTab();
  else if (ctrl && key === 'w') closeTab(activeId);
  else if (ctrl && key === 'l') { win.webContents.focus(); win.webContents.send('focus-url'); }
  else if ((ctrl && key === 'r') || key === 'f5') a && a.view.webContents.reload();
  else if (input.alt && key === 'arrowleft') a && a.view.webContents.navigationHistory.goBack();
  else if (input.alt && key === 'arrowright') a && a.view.webContents.navigationHistory.goForward();
  else if (ctrl && key === 'tab') cycleTab(input.shift ? -1 : 1);
  else if (ctrl && input.shift && key === 'n') createTab(NEWTAB_PRIVATE, true, true);
  else if (key === 'f12' || (ctrl && input.shift && key === 'i')) a && a.view.webContents.toggleDevTools();
  else if (key === 'f11') win.setFullScreen(!win.isFullScreen());
  else handled = false;

  if (handled) event.preventDefault();
}

/* ---------- Reklam ve izleyici engelleyici ---------- */
function hostOf(u) {
  try { return new URL(u).hostname.toLowerCase(); } catch (err) { return ''; }
}
function siteHost(u) {
  try {
    const x = new URL(u);
    return /^https?:$/.test(x.protocol) ? x.hostname.toLowerCase().replace(/^www\./, '') : '';
  } catch (err) { return ''; }
}
function inList(host, set) {
  let h = host;
  while (h) {
    if (set.has(h)) return true;
    const i = h.indexOf('.');
    if (i < 0) break;
    h = h.slice(i + 1);
  }
  return false;
}
function isAllowed(host) {
  return settings.allowSites.some((s) => host === s || host.endsWith('.' + s));
}

function setupRequestFilters(ses) {

  ses.webRequest.onBeforeRequest(
    { urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] },
    (details, cb) => {
      if ((!settings.adBlock && !settings.trackerBlock) || details.resourceType === 'mainFrame') return cb({});
      const host = hostOf(details.url);
      const hit =
        (settings.adBlock && inList(host, AD_HOSTS)) ||
        (settings.trackerBlock && inList(host, TRACKER_HOSTS));
      if (!hit) return cb({});
      const top = details.webContents ? siteHost(details.webContents.getURL()) : '';
      if (top && isAllowed(top)) return cb({});
      for (const t of tabs.values()) {
        if (t.view.webContents.id === details.webContentsId) { t.blocked++; break; }
      }
      cb({ cancel: true });
    }
  );

  ses.webRequest.onBeforeSendHeaders((details, cb) => {
    const h = details.requestHeaders;
    if (settings.sendDnt) { h['DNT'] = '1'; h['Sec-GPC'] = '1'; }
    // Client hints icindeki "Electron" markasini cikar (tarayici kimligiyle tutarsiz kaliyor)
    for (const k of Object.keys(h)) {
      const lk = k.toLowerCase();
      if (lk === 'sec-ch-ua' || lk === 'sec-ch-ua-full-version-list') {
        h[k] = String(h[k]).split(/,\s*/).filter((p) => !/electron/i.test(p)).join(', ');
      }
    }
    cb({ requestHeaders: h });
  });
}

/* ---------- Reklam engelleyici: uBlock Origin filtre listeleriyle calisan motor ----------
   Gercek uBlock Origin eklentisi Electron'da calismaz (gereken API'yi sunmuyor). Bunun yerine
   uBlock Origin ile uyumlu acik kaynakli Ghostery motoru, uBO'nun varsayilan listeleriyle calisir.
   Motor yuklenene kadar yukaridaki kisa yerlesik liste devrededir. */
let blocker = null;
const blockSessions = () => [session.defaultSession, session.fromPartition(PRIVATE_PARTITION)];

async function initBlocker() {
  try {
    const { ElectronBlocker } = require('@ghostery/adblocker-electron');
    const cache = path.join(app.getPath('userData'), 'adblock-engine.bin');
    // Listeler haftada bir yenilenir
    try { if (Date.now() - fs.statSync(cache).mtimeMs > 5 * 86400000) fs.unlinkSync(cache); } catch (err) { /* onbellek yok */ }
    blocker = await ElectronBlocker.fromPrebuiltAdsAndTracking(fetch, {
      path: cache,
      read: fs.promises.readFile,
      write: fs.promises.writeFile,
    });
    applyBlocker();
  } catch (err) { /* indirilemedi ya da paket yok: yerlesik kisa liste calismaya devam eder */ }
}

function applyBlocker() {
  if (!blocker) return;
  for (const ses of blockSessions()) {
    try {
      if (settings.adBlock) blocker.enableBlockingInSession(ses);
      else if (blocker.isBlockingEnabled(ses)) blocker.disableBlockingInSession(ses);
    } catch (err) { /* zaten acik ya da kapali */ }
  }
}

/* ---------- Ayarlar paneli (sag ustte acilan katman) ---------- */
let settingsView = null;
let settingsOpen = false;
let lastSettingsHide = 0;

function settingsBounds() {
  const [w, h] = win.getContentSize();
  const width = Math.min(400, w - 16);
  const top = CHROME_H + 4;
  return { x: Math.max(8, w - width - 12), y: top, width, height: Math.max(220, Math.min(700, h - top - 12)) };
}

function showSettings() {
  if (!settingsView) {
    settingsView = new WebContentsView({
      webPreferences: {
        preload: path.join(__dirname, 'settings-preload.js'),
        sandbox: true, contextIsolation: true, nodeIntegration: false,
      },
    });
    settingsView.setBackgroundColor('#101C3D');
    if (typeof settingsView.setBorderRadius === 'function') settingsView.setBorderRadius(16);
    const wc = settingsView.webContents;
    wc.setWindowOpenHandler(() => ({ action: 'deny' }));
    wc.on('will-navigate', (e) => e.preventDefault());
    wc.on('blur', () => hideSettings(false)); // baska yere tiklayinca kapan
    wc.loadFile(path.join(__dirname, 'ui', 'settings.html'));
  }
  settingsOpen = true;
  win.contentView.addChildView(settingsView); // en uste getir
  settingsView.setBounds(settingsBounds());
  settingsView.webContents.send('settings:show');
  settingsView.webContents.focus();
}

function hideSettings(refocus) {
  if (!settingsOpen) return;
  settingsOpen = false;
  lastSettingsHide = Date.now();
  try { win.contentView.removeChildView(settingsView); } catch (err) { /* zaten kaldirilmis */ }
  if (refocus) {
    const a = activeTab();
    if (a && displayUrl(a.view.webContents) !== '') a.view.webContents.focus();
  }
}

function siteInfo() {
  const a = activeTab();
  if (!a) return null;
  const host = siteHost(a.view.webContents.getURL());
  if (!host) return null;
  return { host, allowed: isAllowed(host), blocked: a.blocked };
}

function settingsPayload() {
  const { allowSites, ...rest } = settings;
  return {
    settings: rest,
    glassSupported: GLASS_OK,
    site: siteInfo(),
    engines: Object.entries(ENGINES).map(([key, e]) => ({ key, name: e.name })),
  };
}

const fromSettings = (e) => settingsView && e.sender === settingsView.webContents;

ipcMain.on('settings:toggle', () => {
  if (settingsOpen) hideSettings(true);
  else if (Date.now() - lastSettingsHide > 250) showSettings();
});
ipcMain.on('settings:close', (e) => { if (fromSettings(e)) hideSettings(true); });
ipcMain.handle('settings:get', (e) => (fromSettings(e) ? settingsPayload() : null));
ipcMain.handle('settings:set', (e, key, value) => {
  if (!fromSettings(e)) return null;
  applySetting(key, value);
  return settingsPayload();
});
ipcMain.handle('settings:site-allow', (e, allow) => {
  if (!fromSettings(e)) return null;
  const info = siteInfo();
  if (info) {
    if (allow) { if (!isAllowed(info.host)) settings.allowSites.push(info.host); }
    else settings.allowSites = settings.allowSites.filter((s) => !(info.host === s || info.host.endsWith('.' + s)));
    saveSettings();
    const a = activeTab();
    if (a) a.view.webContents.reload();
  }
  return settingsPayload();
});
ipcMain.handle('settings:clear-data', async (e) => {
  if (!fromSettings(e)) return false;
  const s = session.defaultSession;
  await s.clearStorageData();
  await s.clearCache();
  return true;
});

/* ---------- Pencere ---------- */
function createWindow() {
  win = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 520,
    minHeight: 360,
    title: 'ArtiRei Browser',
    frame: false,
    roundedCorners: true,
    icon: path.join(__dirname, 'assets', 'icon.ico'),
    backgroundColor: glassOn() ? '#00000000' : '#0A1128',
    ...(glassOn() ? { backgroundMaterial: 'acrylic' } : {}),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.webContents.on('before-input-event', handleKey);
  win.on('resize', layout);
  win.on('maximize', push);
  win.on('unmaximize', push);
  win.on('enter-full-screen', layout);
  win.on('leave-full-screen', layout);
  win.on('close', saveSession);

  win.loadFile(path.join(__dirname, 'ui', 'index.html'));
  win.webContents.once('did-finish-load', startTabs);
  win.on('closed', () => { win = null; settingsView = null; settingsOpen = false; tabs.clear(); order = []; });
}

/* ---------- Pencere ve gezinme komutlari ---------- */
ipcMain.on('ui:ready', push);
ipcMain.on('tab:new', () => createTab());
ipcMain.on('tab:new-private', () => createTab(NEWTAB_PRIVATE, true, true));
ipcMain.on('tab:close', (e, id) => closeTab(id));
ipcMain.on('tab:switch', (e, id) => switchTab(id));
ipcMain.on('nav:go', (e, text) => {
  const target = toUrl(text);
  const a = activeTab();
  if (target && a) { a.view.webContents.loadURL(target); a.view.webContents.focus(); }
});
ipcMain.on('nav:back', () => { const a = activeTab(); a && a.view.webContents.navigationHistory.goBack(); });
ipcMain.on('nav:forward', () => { const a = activeTab(); a && a.view.webContents.navigationHistory.goForward(); });
ipcMain.on('nav:reload', () => { const a = activeTab(); a && a.view.webContents.reload(); });
ipcMain.on('nav:stop', () => { const a = activeTab(); a && a.view.webContents.stop(); });
ipcMain.on('win:minimize', () => win && win.minimize());
ipcMain.on('win:maximize', () => {
  if (!win) return;
  if (win.isMaximized()) win.unmaximize(); else win.maximize();
});
ipcMain.on('win:close', () => win && win.close());
ipcMain.on('engine:menu', (e, pos) => {
  const menu = Menu.buildFromTemplate(
    Object.entries(ENGINES).map(([key, eng]) => ({
      label: eng.name,
      type: 'radio',
      checked: key === settings.searchEngine,
      click: () => applySetting('searchEngine', key),
    }))
  );
  menu.popup({ window: win, x: Math.round(pos.x), y: Math.round(pos.y) });
});

/* ---------- Kaldirma (Ayarlar > Uygulamalar'dan ya da ArtiRei.exe --uninstall) ---------- */
async function runUninstall() {
  const local = process.env.LOCALAPPDATA || '';
  const exeDir = path.dirname(app.getPath('exe'));
  // Yalnizca kurulu kopyada calis; gelistirme klasorunu yanlislikla silmesin
  if (!local || exeDir.toLowerCase() !== path.join(local, 'Programs', 'ArtiRei').toLowerCase()) {
    dialog.showErrorBox('ArtiRei Browser', 'Kaldırma yalnızca kurulu uygulamadan çalışır.');
    app.quit();
    return;
  }
  const r = await dialog.showMessageBox({
    type: 'question', buttons: ['Kaldır', 'Vazgeç'], defaultId: 1, cancelId: 1,
    title: 'ArtiRei Browser', message: 'ArtiRei Browser bu bilgisayardan kaldırılsın mı?',
    checkboxLabel: 'Ayarlarımı ve tarayıcı verilerimi de sil', checkboxChecked: false,
  });
  if (r.response !== 0) { app.quit(); return; }

  const dataDir = app.getPath('userData');
  const rm = (p) => { try { fs.rmSync(p, { force: true }); } catch (err) { /* yok */ } };
  rm(path.join(app.getPath('desktop'), 'ArtiRei Browser.lnk'));
  rm(path.join(process.env.APPDATA || '', 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'ArtiRei Browser.lnk'));
  execFile('reg', ['delete', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\ArtiRei', '/f'], () => {});

  await dialog.showMessageBox({ type: 'info', buttons: ['Tamam'], title: 'ArtiRei Browser', message: 'ArtiRei Browser kaldırıldı.' });
  let cmd = `ping 127.0.0.1 -n 3 >nul & rmdir /s /q "${exeDir}"`;
  if (r.checkboxChecked) cmd += ` & rmdir /s /q "${dataDir}"`;
  spawn('cmd.exe', ['/c', cmd], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
  app.quit();
}

/* ---------- Uygulama ---------- */
app.whenReady().then(() => {
  if (UNINSTALL) { runUninstall(); return; }
  app.setAppUserModelId('com.artirei.browser');
  Menu.setApplicationMenu(null);
  settingsPath = path.join(app.getPath('userData'), 'settings.json');
  sessionPath = path.join(app.getPath('userData'), 'session.json');
  loadSettings();
  if (settings.launchAtLogin) applyLoginItem();

  // Sitelerin "Electron" yazan kullanici kimligi yuzunden sorun cikarmamasi icin temizle
  const major = String(process.versions.chrome || '130').split('.')[0];
  const ua = `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 Safari/537.36`;
  // Normal ve gizli oturumun ikisine de ayni gizlilik kurallari uygulanir
  for (const ses of [session.defaultSession, session.fromPartition(PRIVATE_PARTITION)]) {
    ses.setUserAgent(ua);
    // Izin istekleri reddedilir (tam ekran ve pano yazma haric)
    ses.setPermissionRequestHandler((wc, permission, cb) => {
      cb(permission === 'fullscreen' || permission === 'clipboard-sanitized-write');
    });
    setupRequestFilters(ses);
  }
  createWindow();
  initBlocker();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});

// "Kapanirken site verilerini sil" ayari aciksa cerezleri ve onbellegi temizle
let cleaned = false;
app.on('before-quit', (e) => {
  if (settings.clearOnExit && !cleaned) {
    e.preventDefault();
    cleaned = true;
    const s = session.defaultSession;
    Promise.all([s.clearStorageData(), s.clearCache()]).catch(() => {}).finally(() => app.quit());
  }
});

app.on('window-all-closed', () => app.quit());
