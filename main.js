const { app, BrowserWindow, WebContentsView, session, ipcMain, dialog, Menu } = require('electron');
const path = require('path');
const fs = require('fs');
const { startTor, stopTor, newTorIdentity } = require('./torManager');
const { startWireGuardVpn, stopVpn } = require('./vpnManager');

const TOR_SOCKS_PORT = 19050;
const VPN_SOCKS_PORT = 19060;
const TOP_BAR_HEIGHT = 80;
const PANEL_WIDTH = 320;
const NEWTAB_PATH = path.join(__dirname, 'newtab.html');

const STANDARD_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

app.commandLine.appendSwitch('host-resolver-rules', 'MAP * ~NOTFOUND , EXCLUDE 127.0.0.1');
app.commandLine.appendSwitch('force-webrtc-ip-handling-policy', 'disable_non_proxied_udp');
app.commandLine.appendSwitch('lang', 'en-US');
app.commandLine.appendSwitch('disable-background-networking');
app.commandLine.appendSwitch('disable-sync');
app.commandLine.appendSwitch('no-first-run');

let mainWindow = null;
let ramSession = null;
const tabs = new Map();
let activeTabId = null;
let nextTabId = 1;
let torReady = false;
let networkPanelOpen = false;
let activeProxyAuth = null;
let blockedCookiesCount = 0;

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function safeCloseWebContents(wc) {
  try {
    if (wc && !wc.isDestroyed()) wc.close();
  } catch (_) {}
}

function isNewTabUrl(url) {
  return !url || (url.startsWith('file://') && url.endsWith('newtab.html'));
}

function formatInputToUrl(raw) {
  const input = (raw || '').trim();
  if (!input) return null;
  if (/^https?:\/\//i.test(input)) return input;
  if (/^[a-z2-7]{16,56}\.onion(\/.*)?$/i.test(input)) return `http://${input}`;
  if (input.includes('.') && !input.includes(' ')) return `https://${input}`;
  return `https://duckduckgo.com/?q=${encodeURIComponent(input)}`;
}

function updateActiveViewBounds() {
  if (!mainWindow || mainWindow.isDestroyed() || !activeTabId || !torReady) return;
  const tab = tabs.get(activeTabId);
  if (!tab) return;
  const [width, height] = mainWindow.getContentSize();
  const rightOffset = networkPanelOpen ? PANEL_WIDTH : 0;
  tab.view.setBounds({
    x: 0,
    y: TOP_BAR_HEIGHT,
    width: Math.max(0, width - rightOffset),
    height: Math.max(0, height - TOP_BAR_HEIGHT)
  });
}

function setActiveViewVisible(visible) {
  if (!mainWindow || mainWindow.isDestroyed() || !activeTabId) return;
  const tab = tabs.get(activeTabId);
  if (!tab) return;
  try {
    if (visible) {
      mainWindow.contentView.addChildView(tab.view);
      updateActiveViewBounds();
    } else {
      mainWindow.contentView.removeChildView(tab.view);
    }
  } catch (_) {}
}

function broadcastState() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const tabList = Array.from(tabs.values()).map((t) => ({
    id: t.id,
    title: isNewTabUrl(t.url) ? 'Nowa karta' : (t.title || 'Ładowanie...'),
    url: isNewTabUrl(t.url) ? '' : (t.url || ''),
    isOnion: t.isOnion,
    isLoading: t.isLoading,
    canGoBack: t.view.webContents.navigationHistory.canGoBack(),
    canGoForward: t.view.webContents.navigationHistory.canGoForward()
  }));
  mainWindow.webContents.send('tabs:state', {
    tabs: tabList,
    activeTabId,
    blockedCookies: blockedCookiesCount
  });
}

function attachShortcuts(wc) {
  wc.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    const ctrl = input.control || input.meta;
    const key = input.key.toLowerCase();

    if (ctrl && key === 't') {
      event.preventDefault();
      createTab();
    } else if (ctrl && key === 'w') {
      event.preventDefault();
      if (activeTabId) closeTab(activeTabId);
    } else if (ctrl && key === 'l') {
      event.preventDefault();
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('ui:focus-url');
      }
    } else if ((ctrl && key === 'r') || input.key === 'F5') {
      event.preventDefault();
      const tab = tabs.get(activeTabId);
      if (tab) tab.view.webContents.reload();
    } else if (ctrl && input.shift && key === 'u') {
      event.preventDefault();
      burnSession();
    } else if (input.key === 'F12') {
      event.preventDefault();
      const tab = tabs.get(activeTabId);
      if (tab) tab.view.webContents.toggleDevTools();
    }
  });
}

function createTab(initialUrl = null) {
  if (!torReady) return;
  const id = nextTabId++;
  const view = new WebContentsView({
    webPreferences: {
      session: ramSession,
      preload: path.join(__dirname, 'privacyPreload.js'),
      contextIsolation: false,
      nodeIntegration: false,
      sandbox: true
    }
  });

  const tab = {
    id,
    view,
    title: initialUrl ? 'Ładowanie...' : 'Nowa karta',
    url: initialUrl || '',
    isOnion: Boolean(initialUrl && initialUrl.includes('.onion')),
    isLoading: Boolean(initialUrl)
  };
  tabs.set(id, tab);

  const wc = view.webContents;
  wc.setUserAgent(STANDARD_UA);
  attachShortcuts(wc);

  wc.setWindowOpenHandler(({ url }) => {
    createTab(url);
    return { action: 'deny' };
  });

  wc.on('page-title-updated', (_, title) => {
    tab.title = title;
    broadcastState();
  });

  wc.on('did-start-loading', () => {
    tab.isLoading = true;
    broadcastState();
  });

  wc.on('did-stop-loading', () => {
    tab.isLoading = false;
    broadcastState();
  });

  const syncUrl = (_, url) => {
    tab.url = url;
    tab.isOnion = url.includes('.onion');
    broadcastState();
  };
  wc.on('did-navigate', syncUrl);
  wc.on('did-navigate-in-page', syncUrl);

  const target = formatInputToUrl(initialUrl);
  if (target) wc.loadURL(target);
  else wc.loadFile(NEWTAB_PATH);

  switchTab(id);
}

function switchTab(id) {
  if (!tabs.has(id) || !mainWindow || !torReady) return;
  if (activeTabId && tabs.has(activeTabId)) {
    try { mainWindow.contentView.removeChildView(tabs.get(activeTabId).view); } catch (_) {}
  }
  activeTabId = id;
  mainWindow.contentView.addChildView(tabs.get(id).view);
  updateActiveViewBounds();
  broadcastState();
}

function closeTab(id) {
  if (!tabs.has(id)) return;
  const tab = tabs.get(id);
  if (activeTabId === id) {
    try { mainWindow.contentView.removeChildView(tab.view); } catch (_) {}
    activeTabId = null;
  }
  safeCloseWebContents(tab.view.webContents);
  tabs.delete(id);

  if (tabs.size === 0) createTab();
  else if (!activeTabId) switchTab(Array.from(tabs.keys()).pop());
  else broadcastState();
}

async function burnSession() {
  try {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('ui:circuit-reset', {
        phase: 'start',
        title: 'Czyszczenie sesji i zmiana IP...',
        sub: 'Usuwanie danych stron z RAM oraz budowanie nowego obwodu Tor'
      });
    }

    for (const tab of tabs.values()) {
      try {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.contentView.removeChildView(tab.view);
        }
      } catch (_) {}
      safeCloseWebContents(tab.view.webContents);
    }
    tabs.clear();
    activeTabId = null;

    await ramSession.clearCache();
    await ramSession.clearStorageData({
      storages: ['cookies', 'filesystem', 'indexdb', 'localstorage', 'shadercache', 'serviceworkers', 'cachestorage']
    });
    blockedCookiesCount = 0;

    try { await newTorIdentity(); } catch (_) {}

    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('ui:circuit-reset', {
        phase: 'done',
        title: 'Nowa tożsamość gotowa',
        sub: 'Sesja czysta • Nowy węzeł wyjściowy Tor'
      });
    }
    await wait(380);

    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('ui:circuit-reset', { phase: 'hide' });
    }
    createTab();
    return { ok: true };
  } catch (err) {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('ui:circuit-reset', { phase: 'hide' });
    }
    if (tabs.size === 0) createTab();
    return { ok: false, message: err.message };
  }
}

function showBrowserMenu() {
  const activeTab = tabs.get(activeTabId);
  const wc = activeTab ? activeTab.view.webContents : null;

  const menu = Menu.buildFromTemplate([
    { label: 'Nowa karta', accelerator: 'Ctrl+T', click: () => createTab() },
    { label: 'Zamknij kartę', accelerator: 'Ctrl+W', click: () => { if (activeTabId) closeTab(activeTabId); } },
    { type: 'separator' },
    { label: 'Nowa tożsamość (wyczyść sesję + nowe IP)', accelerator: 'Ctrl+Shift+U', click: () => burnSession() },
    { label: 'Routing sieciowy (Tor / Proxy / VPN)', click: () => mainWindow.webContents.send('ui:toggle-net-panel') },
    { type: 'separator' },
    { label: 'Powiększ (+10%)', enabled: Boolean(wc), click: () => wc && wc.setZoomFactor(Math.min(2.5, wc.getZoomFactor() + 0.1)) },
    { label: 'Pomniejsz (-10%)', enabled: Boolean(wc), click: () => wc && wc.setZoomFactor(Math.max(0.5, wc.getZoomFactor() - 0.1)) },
    { label: 'Resetuj powiększenie (100%)', enabled: Boolean(wc), click: () => wc && wc.setZoomFactor(1.0) },
    { type: 'separator' },
    { label: 'Narzędzia deweloperskie (DevTools)', accelerator: 'F12', enabled: Boolean(wc), click: () => wc && wc.toggleDevTools() },
    { type: 'separator' },
    { label: 'Zamknij Tor-Plus', role: 'quit' }
  ]);

  menu.popup({ window: mainWindow });
}

async function applySessionProxy(proxyRules) {
  await ramSession.setProxy({
    mode: 'fixed_servers',
    proxyRules,
    proxyBypassRules: '<local>'
  });
}

app.on('login', (event, webContents, details, authInfo, callback) => {
  if (authInfo.isProxy && activeProxyAuth && activeProxyAuth.username) {
    event.preventDefault();
    callback(activeProxyAuth.username, activeProxyAuth.password || '');
  }
});

async function createWindow() {
  ramSession = session.fromPartition('tor-plus-ram');
  ramSession.setUserAgent(STANDARD_UA);
  ramSession.setPermissionRequestHandler((_, __, cb) => cb(false));

  await applySessionProxy(`socks5://127.0.0.1:${TOR_SOCKS_PORT}`);

  ramSession.webRequest.onBeforeSendHeaders((details, callback) => {
    for (const h of Object.keys(details.requestHeaders)) {
      const lower = h.toLowerCase();
      if (lower === 'cookie') {
        delete details.requestHeaders[h];
        blockedCookiesCount++;
      } else if (lower.startsWith('sec-ch-ua')) {
        delete details.requestHeaders[h];
      }
    }
    details.requestHeaders['User-Agent'] = STANDARD_UA;
    details.requestHeaders['Accept-Language'] = 'en-US,en;q=0.9';
    details.requestHeaders['DNT'] = '1';
    callback({ requestHeaders: details.requestHeaders });
  });

  ramSession.webRequest.onHeadersReceived((details, callback) => {
    let blocked = false;
    if (details.responseHeaders) {
      for (const h of Object.keys(details.responseHeaders)) {
        if (h.toLowerCase() === 'set-cookie') {
          const val = details.responseHeaders[h];
          blockedCookiesCount += Array.isArray(val) ? val.length : 1;
          delete details.responseHeaders[h];
          blocked = true;
        }
      }
    }
    if (blocked) broadcastState();
    callback({ responseHeaders: details.responseHeaders });
  });

  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 860,
    minHeight: 600,
    show: false,
    opacity: 0,
    title: 'Tor-Plus',
    icon: path.join(__dirname, 'logo-nobg.png'),
    backgroundColor: '#120E1B',
    titleBarStyle: 'hidden',
    titleBarOverlay: {
      color: '#120E1B',
      symbolColor: '#B8B2CC',
      height: 40
    },
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  mainWindow.on('resize', updateActiveViewBounds);
  attachShortcuts(mainWindow.webContents);

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
    let op = 0;
    const fadeIn = setInterval(() => {
      if (!mainWindow || mainWindow.isDestroyed()) return clearInterval(fadeIn);
      op = Math.min(1, op + 0.12);
      mainWindow.setOpacity(op);
      if (op >= 1) clearInterval(fadeIn);
    }, 16);
  });

  mainWindow.loadFile(path.join(__dirname, 'index.html'));

  mainWindow.webContents.once('did-finish-load', async () => {
    try {
      await startTor(TOR_SOCKS_PORT, (percent, status) => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('tor:progress', { percent, status });
        }
      });

      torReady = true;
      mainWindow.webContents.send('tor:ready');

      setTimeout(() => {
        if (mainWindow && !mainWindow.isDestroyed()) createTab();
      }, 320);
    } catch (err) {
      console.error('[Tor-Plus Błąd]:', err.message);
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('tor:error', err.message);
      }
    }
  });
}

ipcMain.on('tab:new', (_, url) => createTab(url));
ipcMain.on('tab:switch', (_, id) => switchTab(id));
ipcMain.on('tab:close', (_, id) => closeTab(id));
ipcMain.on('tab:navigate', (_, input) => {
  const tab = tabs.get(activeTabId);
  if (!tab) return;
  const target = formatInputToUrl(input);
  if (target) tab.view.webContents.loadURL(target);
  else tab.view.webContents.loadFile(NEWTAB_PATH);
});
ipcMain.on('tab:back', () => {
  const tab = tabs.get(activeTabId);
  if (tab && tab.view.webContents.navigationHistory.canGoBack()) {
    tab.view.webContents.navigationHistory.goBack();
  }
});
ipcMain.on('tab:forward', () => {
  const tab = tabs.get(activeTabId);
  if (tab && tab.view.webContents.navigationHistory.canGoForward()) {
    tab.view.webContents.navigationHistory.goForward();
  }
});
ipcMain.on('tab:reload', () => {
  const tab = tabs.get(activeTabId);
  if (tab) tab.view.webContents.reload();
});
ipcMain.on('tab:home', () => {
  const tab = tabs.get(activeTabId);
  if (tab) tab.view.webContents.loadFile(NEWTAB_PATH);
});
ipcMain.handle('session:burn', () => burnSession());
ipcMain.on('app:open-menu', () => showBrowserMenu());

ipcMain.on('net:panel-toggle', (_, isOpen) => {
  networkPanelOpen = Boolean(isOpen);
  updateActiveViewBounds();
});

ipcMain.handle('net:new-circuit', async () => {
  try {
    setActiveViewVisible(false);
    mainWindow.webContents.send('ui:circuit-reset', {
      phase: 'start',
      title: 'Zmienianie obwodu Tor...',
      sub: 'Losowanie nowych węzłów Guard → Relay → Exit'
    });

    await Promise.all([newTorIdentity(), wait(420)]);

    mainWindow.webContents.send('ui:circuit-reset', {
      phase: 'done',
      title: 'Nowy adres IP aktywny',
      sub: 'Przeładowywanie bieżącej strony...'
    });
    await wait(340);

    mainWindow.webContents.send('ui:circuit-reset', { phase: 'hide' });
    setActiveViewVisible(true);

    const tab = tabs.get(activeTabId);
    if (tab) tab.view.webContents.reload();
    return { ok: true, message: 'Utworzono nowy obwód Tor.' };
  } catch (err) {
    mainWindow.webContents.send('ui:circuit-reset', { phase: 'hide' });
    setActiveViewVisible(true);
    return { ok: false, message: err.message };
  }
});

ipcMain.handle('net:pick-wg-file', async () => {
  const res = await dialog.showOpenDialog(mainWindow, {
    title: 'Wybierz plik konfiguracyjny WireGuard (.conf)',
    filters: [{ name: 'WireGuard Config', extensions: ['conf'] }],
    properties: ['openFile']
  });
  if (res.canceled || !res.filePaths.length) return null;
  return fs.readFileSync(res.filePaths[0], 'utf8');
});

ipcMain.handle('net:apply', async (_, cfg) => {
  try {
    activeProxyAuth = null;

    if (cfg.mode === 'tor') {
      stopVpn();
      await startTor(TOR_SOCKS_PORT);
      await applySessionProxy(`socks5://127.0.0.1:${TOR_SOCKS_PORT}`);
      return { ok: true, label: 'Tor aktywny', message: 'Ruch przekierowany przez sieć Tor.' };
    }

    if (cfg.mode === 'proxy') {
      stopVpn();
      const proto = cfg.protocol || 'socks5';
      const host = (cfg.host || '').trim();
      const port = (cfg.port || '').trim();
      if (!host || !port) throw new Error('Podaj host i port proxy.');
      if (cfg.username) activeProxyAuth = { username: cfg.username, password: cfg.password || '' };
      await applySessionProxy(`${proto}://${host}:${port}`);
      return { ok: true, label: `Proxy (${proto.toUpperCase()})`, message: `Połączono przez ${host}:${port}` };
    }

    if (cfg.mode === 'vpn') {
      await startWireGuardVpn(cfg.wgConfig, VPN_SOCKS_PORT);
      if (cfg.chainTor) {
        await startTor(TOR_SOCKS_PORT, () => {}, {
          upstreamSocks5: `127.0.0.1:${VPN_SOCKS_PORT}`
        });
        await applySessionProxy(`socks5://127.0.0.1:${TOR_SOCKS_PORT}`);
        return { ok: true, label: 'VPN + Tor', message: 'Multi-Hop aktywny (VPN → Tor).' };
      } else {
        await applySessionProxy(`socks5://127.0.0.1:${VPN_SOCKS_PORT}`);
        return { ok: true, label: 'VPN aktywny', message: 'Połączono przez tunel VPN (WireGuard).' };
      }
    }

    throw new Error('Nieznany tryb sieci.');
  } catch (err) {
    return { ok: false, message: err.message };
  }
});

app.whenReady().then(createWindow);
app.on('will-quit', () => {
  stopTor();
  stopVpn();
});
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
