import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron';
import path from 'path';
import type { DownloadProgress, LogLevel, RunApkOptions } from '../shared/types';
import { AndroidEngine, createLogEntry } from './androidEngine';
import { inspectApkFile } from './apkParser';
import { RecentApkStore } from './recentStore';
import { installAdbTool, installScrcpyTool } from './toolInstaller';

let mainWindow: BrowserWindow | null = null;
let engine: AndroidEngine;
let recentStore: RecentApkStore;

function emitLog(level: LogLevel, message: string): void {
  const entry = createLogEntry(level, message);
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('app:log', entry);
  }
}

function emitProgress(progress: DownloadProgress): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('tools:progress', progress);
  }
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1220,
    height: 820,
    minWidth: 960,
    minHeight: 680,
    title: 'APK Runner PC',
    backgroundColor: '#0b1020',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload', 'index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  const isDev = !app.isPackaged && process.env.VITE_DEV_SERVER_URL !== 'false';
  if (isDev && process.env.NODE_ENV === 'development') {
    mainWindow.loadURL('http://localhost:5173');
  } else {
    mainWindow.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function registerIpcHandlers(): void {
  ipcMain.handle('apk:pick', async () => {
    if (!mainWindow) return null;
    const res = await dialog.showOpenDialog(mainWindow, {
      title: 'Chọn file APK để chạy trên PC',
      filters: [{ name: 'Android Package (*.apk)', extensions: ['apk'] }],
      properties: ['openFile'],
    });
    if (res.canceled || res.filePaths.length === 0) return null;
    return res.filePaths[0];
  });

  ipcMain.handle('apk:inspect', async (_event, apkPath: string) => {
    emitLog('info', `Đang phân tích APK: ${path.basename(apkPath)}`);
    const info = await inspectApkFile(apkPath);
    recentStore.record(info);
    emitLog('success', `Đã đọc APK: ${info.packageName} (v${info.versionName})`);
    return info;
  });

  ipcMain.handle('apk:recent', () => recentStore.list());

  ipcMain.handle('env:status', () => engine.getEnvironmentStatus());

  ipcMain.handle('adb:devices', () => engine.listDevices());

  ipcMain.handle('adb:connect', (_event, address: string) => engine.connectAdb(address));

  ipcMain.handle('wsa:connect', () => engine.connectWsa());

  ipcMain.handle('wsa:launch', () => engine.launchWsa());

  ipcMain.handle('avd:launch', (_event, avdName: string) => engine.launchAvd(avdName));

  ipcMain.handle('apk:run', (_event, options: RunApkOptions) => engine.installAndRunApk(options));

  ipcMain.handle('scrcpy:open', (_event, serial: string, title?: string) =>
    engine.openScrcpy(serial, title)
  );

  ipcMain.handle('adb:packages', (_event, serial: string) => engine.listInstalledApps(serial));

  ipcMain.handle(
    'adb:launch-package',
    (_event, serial: string, packageName: string, activity?: string | null) =>
      engine.launchPackage(serial, packageName, activity)
  );

  ipcMain.handle('adb:uninstall-package', (_event, serial: string, packageName: string) =>
    engine.uninstallPackage(serial, packageName)
  );

  ipcMain.handle('adb:screenshot', (_event, serial: string) => engine.takeScreenshot(serial));

  ipcMain.handle('tools:install', async (_event, tool: 'adb' | 'scrcpy') => {
    emitLog('info', `Bắt đầu tải và cài đặt ${tool.toUpperCase()}...`);
    const toolsDir = engine.getToolsDir();
    const res =
      tool === 'adb'
        ? await installAdbTool(toolsDir, emitProgress)
        : await installScrcpyTool(toolsDir, emitProgress);
    emitLog(res.success ? 'success' : 'error', res.message);
    return res;
  });

  ipcMain.handle('shell:open-url', async (_event, url: string) => {
    if (url.startsWith('https://') || url.startsWith('http://')) {
      await shell.openExternal(url);
    }
  });
}

app.whenReady().then(() => {
  const userDataDir = app.getPath('userData');
  const toolsDir = path.join(userDataDir, 'tools');
  engine = new AndroidEngine(toolsDir, emitLog);
  recentStore = new RecentApkStore(userDataDir);

  registerIpcHandlers();
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
