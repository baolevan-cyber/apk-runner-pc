import { contextBridge, ipcRenderer, webUtils } from 'electron';
import type { DownloadProgress, ElectronApi, LogEntry, RunApkOptions } from '../shared/types';

const api: ElectronApi = {
  getPathForFile: (file: File) => webUtils.getPathForFile(file),
  pickApkFile: () => ipcRenderer.invoke('apk:pick'),
  inspectApk: (apkPath: string) => ipcRenderer.invoke('apk:inspect', apkPath),
  getEnvironment: () => ipcRenderer.invoke('env:status'),
  listDevices: () => ipcRenderer.invoke('adb:devices'),
  connectAdb: (address: string) => ipcRenderer.invoke('adb:connect', address),
  connectWsa: () => ipcRenderer.invoke('wsa:connect'),
  launchAvd: (avdName: string) => ipcRenderer.invoke('avd:launch', avdName),
  launchWsa: () => ipcRenderer.invoke('wsa:launch'),
  installAndRunApk: (options: RunApkOptions) => ipcRenderer.invoke('apk:run', options),
  openScrcpy: (serial: string, title?: string) => ipcRenderer.invoke('scrcpy:open', serial, title),
  listInstalledApps: (serial: string) => ipcRenderer.invoke('adb:packages', serial),
  launchPackage: (serial: string, packageName: string, activity?: string | null) =>
    ipcRenderer.invoke('adb:launch-package', serial, packageName, activity),
  uninstallPackage: (serial: string, packageName: string) =>
    ipcRenderer.invoke('adb:uninstall-package', serial, packageName),
  takeScreenshot: (serial: string) => ipcRenderer.invoke('adb:screenshot', serial),
  installTool: (tool: 'adb' | 'scrcpy') => ipcRenderer.invoke('tools:install', tool),
  openExternalUrl: (url: string) => ipcRenderer.invoke('shell:open-url', url),
  getRecentApks: () => ipcRenderer.invoke('apk:recent'),
  onLog: (callback: (entry: LogEntry) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, entry: LogEntry) => callback(entry);
    ipcRenderer.on('app:log', listener);
    return () => ipcRenderer.removeListener('app:log', listener);
  },
  onDownloadProgress: (callback: (progress: DownloadProgress) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, progress: DownloadProgress) =>
      callback(progress);
    ipcRenderer.on('tools:progress', listener);
    return () => ipcRenderer.removeListener('tools:progress', listener);
  },
};

contextBridge.exposeInMainWorld('apkRunner', api);
