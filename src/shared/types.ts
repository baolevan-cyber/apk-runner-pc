export interface ApkInfo {
  filePath: string;
  fileName: string;
  fileSize: number;
  sha256: string;
  packageName: string;
  appLabel: string;
  versionName: string;
  versionCode: number | null;
  minSdkVersion: number | null;
  targetSdkVersion: number | null;
  permissions: string[];
  activities: string[];
  launchableActivity: string | null;
  abis: string[];
  iconDataUrl: string | null;
  compatibilityNote: string;
}

export type DeviceKind = 'emulator' | 'wsa' | 'usb' | 'wifi';

export interface DeviceInfo {
  serial: string;
  state: 'device' | 'offline' | 'unauthorized' | 'unknown';
  model: string;
  product: string;
  androidVersion: string;
  abi: string;
  kind: DeviceKind;
}

export interface AvdInfo {
  name: string;
}

export interface EnvironmentStatus {
  platform: string;
  adbPath: string | null;
  adbVersion: string | null;
  emulatorPath: string | null;
  avdManagerPath: string | null;
  scrcpyPath: string | null;
  wsaInstalled: boolean;
  androidSdkRoot: string | null;
  avds: AvdInfo[];
  toolsDir: string;
}

export interface InstalledPackage {
  packageName: string;
}

export type LogLevel = 'info' | 'success' | 'warn' | 'error' | 'cmd';

export interface LogEntry {
  id: string;
  timestamp: string;
  level: LogLevel;
  message: string;
}

export interface RunApkOptions {
  apkPath: string;
  serial?: string;
  grantPermissions: boolean;
  reinstall: boolean;
  autoLaunch: boolean;
  openScrcpy: boolean;
  packageName?: string;
  launchableActivity?: string | null;
}

export interface RunApkResult {
  success: boolean;
  message: string;
  serial?: string;
  packageName?: string;
}

export interface DownloadProgress {
  tool: 'adb' | 'scrcpy';
  percent: number;
  status: string;
}

export interface RecentApkEntry {
  filePath: string;
  fileName: string;
  packageName: string;
  appLabel: string;
  versionName: string;
  iconDataUrl: string | null;
  lastUsedAt: string;
}

export interface ElectronApi {
  getPathForFile: (file: File) => string;
  pickApkFile: () => Promise<string | null>;
  inspectApk: (apkPath: string) => Promise<ApkInfo>;
  getEnvironment: () => Promise<EnvironmentStatus>;
  listDevices: () => Promise<DeviceInfo[]>;
  connectAdb: (address: string) => Promise<{ success: boolean; message: string }>;
  connectWsa: () => Promise<{ success: boolean; message: string }>;
  launchAvd: (avdName: string) => Promise<{ success: boolean; message: string }>;
  launchWsa: () => Promise<{ success: boolean; message: string }>;
  installAndRunApk: (options: RunApkOptions) => Promise<RunApkResult>;
  openScrcpy: (serial: string, title?: string) => Promise<{ success: boolean; message: string }>;
  listInstalledApps: (serial: string) => Promise<InstalledPackage[]>;
  launchPackage: (serial: string, packageName: string, activity?: string | null) => Promise<{ success: boolean; message: string }>;
  uninstallPackage: (serial: string, packageName: string) => Promise<{ success: boolean; message: string }>;
  takeScreenshot: (serial: string) => Promise<{ success: boolean; filePath?: string; message: string }>;
  installTool: (tool: 'adb' | 'scrcpy') => Promise<{ success: boolean; path?: string; message: string }>;
  openExternalUrl: (url: string) => Promise<void>;
  getRecentApks: () => Promise<RecentApkEntry[]>;
  onLog: (callback: (entry: LogEntry) => void) => () => void;
  onDownloadProgress: (callback: (progress: DownloadProgress) => void) => () => void;
}
