import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, session, shell, Tray } from 'electron';
import { useShellEnv } from '../server/claude.js';
import { serve } from '../server/serve.js';
import { createNotices } from './notices.js';

const NAME = 'Agent Hood';
const LIMITS = [2, 4, 6, 10];
// The page's own settings belong to its address, so the port should stay the same.
const PORTS = [47190, 0];

app.setName(NAME);
app.setPath('userData', process.env.AGENT_HOOD_DATA || path.join(app.getPath('appData'), NAME));

let hood;
let window = null;
let tray;
let closing = false;

function openOutside(url) {
  if (/^(https?|mailto):/.test(url)) shell.openExternal(url);
}

/**
 * Shows the island, on `agent` if there is one. The window is made anew each
 * time, so it takes no memory while it is closed.
 */
function showWindow(agent) {
  if (!hood || closing) return;
  if (window) {
    if (agent) window.webContents.send('open-agent', agent);
    if (window.isMinimized()) window.restore();
    window.show();
    window.focus();
    return;
  }
  window = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 480,
    minHeight: 480,
    title: NAME,
    backgroundColor: '#d8eef0',
    webPreferences: {
      preload: path.join(import.meta.dirname, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: true,
    },
  });
  window.on('closed', () => (window = null));
  window.webContents.setWindowOpenHandler(({ url }) => {
    openOutside(url);
    return { action: 'deny' };
  });
  window.webContents.on('will-navigate', (event, url) => {
    if (new URL(url).origin === hood.url) return;
    event.preventDefault();
    openOutside(url);
  });
  window.loadURL(agent ? `${hood.url}/#${encodeURIComponent(agent)}` : hood.url);
}

/** Only this app's own page gets the key, so nothing else on the computer can use its server. */
function protectServer(key) {
  session.defaultSession.webRequest.onBeforeSendHeaders({ urls: [`${hood.url}/*`] }, ({ requestHeaders }, done) =>
    done({ requestHeaders: { ...requestHeaders, 'x-agent-hood-key': key } }));
  session.defaultSession.setPermissionRequestHandler((contents, permission, done) => done(false));
  session.defaultSession.setPermissionCheckHandler(() => false);
}

ipcMain.handle('choose-folder', async (event, current) => {
  if (!window || event.senderFrame !== window.webContents.mainFrame || event.senderFrame.origin !== hood.url) return null;
  const { canceled, filePaths } = await dialog.showOpenDialog(window, {
    title: 'Choose the folder to work in',
    buttonLabel: 'Choose',
    defaultPath: typeof current === 'string' && existsSync(current) ? current : app.getPath('home'),
    properties: ['openDirectory', 'createDirectory'],
  });
  return canceled ? null : filePaths[0];
});

function createMenu() {
  const limits = LIMITS.includes(hood.limit()) ? LIMITS : [...LIMITS, hood.limit()].sort((a, b) => a - b);
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { role: 'appMenu' },
    { label: 'File', submenu: [{ label: 'Show Island', accelerator: 'CmdOrCtrl+N', click: () => showWindow() }, { role: 'close' }] },
    { role: 'editMenu' },
    {
      label: 'Agents',
      submenu: [{
        label: 'Working at Once',
        submenu: limits.map((limit) => ({
          label: `Up to ${limit}`,
          type: 'radio',
          checked: limit === hood.limit(),
          click: () => hood.setLimit(limit).catch((error) => dialog.showErrorBox('That could not be saved', error.message)),
        })),
      }],
    },
    {
      label: 'View',
      submenu: [
        { role: 'reload' },
        ...(app.isPackaged ? [] : [{ role: 'toggleDevTools' }]),
        { type: 'separator' },
        { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
    { role: 'windowMenu' },
  ]));
}

/** The menu bar item, which shows who is working while the window is closed. */
function createTray() {
  const icon = nativeImage.createFromPath(path.join(import.meta.dirname, 'trayTemplate.png'));
  icon.setTemplateImage(true);
  tray = new Tray(icon);
  tray.setToolTip(NAME);
  let shown;
  const update = () => {
    const working = hood.working();
    const waiting = working.filter((run) => run.questions.length);
    const lines = working.map((run) => `${run.agent} ${run.questions.length ? 'needs your answer' : 'is working'}`);
    // Runs change many times a second, but this rarely does.
    if (lines.join() === shown) return;
    shown = lines.join();
    app.setBadgeCount(waiting.length);
    tray.setTitle(waiting.length ? `${waiting.length} waiting` : working.length ? String(working.length) : '');
    tray.setContextMenu(Menu.buildFromTemplate([
      ...(lines.length ? working.map((run, i) => ({ label: lines[i], click: () => showWindow(run.agent) })) : [{ label: 'Nobody is working', enabled: false }]),
      { type: 'separator' },
      { label: 'Show Island', click: () => showWindow() },
      { label: `Quit ${NAME}`, role: 'quit' },
    ]));
  };
  hood.watch(update);
  update();
}

function mayQuit() {
  const names = hood.working().map((run) => run.agent);
  if (!names.length) return true;
  const options = {
    type: 'warning',
    message: `${names.length === 1 ? `${names[0]} is` : `${names.length} agents are`} still working`,
    detail: `Quitting stops ${names.join(', ')}. Anything already changed stays as it is.`,
    buttons: ['Stop and Quit', 'Keep Working'],
    defaultId: 1,
    cancelId: 1,
  };
  return (window ? dialog.showMessageBoxSync(window, options) : dialog.showMessageBoxSync(options)) === 0;
}

app.on('before-quit', (event) => {
  if (!hood) return;
  event.preventDefault();
  if (closing || !mayQuit()) return;
  closing = true;
  session.defaultSession.flushStorageData();
  // Asking to quit a second time is not always heard, so this leaves directly.
  hood.close().catch((error) => console.error(error)).finally(() => app.exit());
});

app.on('window-all-closed', () => {}); // Agents carry on, and the menu bar item brings the island back.
app.on('activate', () => showWindow());
app.on('second-instance', () => showWindow());

async function start() {
  await app.whenReady();
  if (!app.isPackaged) app.dock?.setIcon(path.join(import.meta.dirname, '../build/icon.png'));
  // A terminal has already set these up.
  if (!process.env.TERM) await useShellEnv();
  const key = randomUUID();
  const data = app.getPath('userData');
  hood = await serve({ ports: PORTS, key, dataDir: data, agentsFile: path.join(data, 'created-agents.json') });
  protectServer(key);
  createMenu();
  createTray();
  hood.watch(createNotices({ isWatching: () => Boolean(window?.isFocused()), open: showWindow }));
  showWindow();
}

if (app.requestSingleInstanceLock()) {
  start().catch((error) => {
    dialog.showErrorBox(`${NAME} could not start`, error.message);
    app.exit(1);
  });
} else app.exit();
