import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  AppWindow,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Cpu,
  Download,
  ExternalLink,
  FolderOpen,
  HardDrive,
  Laptop,
  Loader2,
  MonitorPlay,
  Package,
  Play,
  RefreshCw,
  Search,
  Settings,
  Shield,
  Smartphone,
  Terminal,
  Trash2,
  Upload,
  Wifi,
  XCircle,
} from 'lucide-react';
import type {
  ApkInfo,
  DeviceInfo,
  DownloadProgress,
  EnvironmentStatus,
  InstalledPackage,
  LogEntry,
  RecentApkEntry,
} from '../../shared/types';

type TabId = 'runner' | 'devices' | 'apps' | 'setup';

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

function deviceKindBadge(kind: DeviceInfo['kind']): { label: string; className: string } {
  switch (kind) {
    case 'emulator':
      return { label: 'Android Emulator', className: 'bg-indigo-500/20 text-indigo-300 border-indigo-500/30' };
    case 'wsa':
      return { label: 'Windows WSA', className: 'bg-sky-500/20 text-sky-300 border-sky-500/30' };
    case 'wifi':
      return { label: 'ADB Wi-Fi / LAN', className: 'bg-amber-500/20 text-amber-300 border-amber-500/30' };
    default:
      return { label: 'USB Android', className: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30' };
  }
}

export default function App() {
  const [activeTab, setActiveTab] = useState<TabId>('runner');
  const [env, setEnv] = useState<EnvironmentStatus | null>(null);
  const [devices, setDevices] = useState<DeviceInfo[]>([]);
  const [selectedSerial, setSelectedSerial] = useState<string>('');
  const [apkInfo, setApkInfo] = useState<ApkInfo | null>(null);
  const [recentApks, setRecentApks] = useState<RecentApkEntry[]>([]);

  const [isDragging, setIsDragging] = useState(false);
  const [isInspecting, setIsInspecting] = useState(false);
  const [isRunningApk, setIsRunningApk] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [installingTool, setInstallingTool] = useState<'adb' | 'scrcpy' | null>(null);
  const [downloadProgress, setDownloadProgress] = useState<DownloadProgress | null>(null);

  // Run options
  const [grantPermissions, setGrantPermissions] = useState(true);
  const [reinstall, setReinstall] = useState(true);
  const [autoLaunch, setAutoLaunch] = useState(true);
  const [openScrcpy, setOpenScrcpy] = useState(false);

  // Connect ADB input
  const [adbAddress, setAdbAddress] = useState('127.0.0.1:5555');

  // Installed apps tab
  const [installedApps, setInstalledApps] = useState<InstalledPackage[]>([]);
  const [loadingApps, setLoadingApps] = useState(false);
  const [appSearch, setAppSearch] = useState('');

  // Status banner & Logs
  const [banner, setBanner] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(null);
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [showLogs, setShowLogs] = useState(false);
  const logEndRef = useRef<HTMLDivElement | null>(null);

  const readyDevices = useMemo(() => devices.filter((d) => d.state === 'device'), [devices]);

  const showToast = useCallback((type: 'success' | 'error' | 'info', text: string) => {
    setBanner({ type, text });
  }, []);

  const refreshAll = useCallback(async () => {
    setIsRefreshing(true);
    try {
      const [envStatus, devList, recent] = await Promise.all([
        window.apkRunner.getEnvironment(),
        window.apkRunner.listDevices(),
        window.apkRunner.getRecentApks(),
      ]);
      setEnv(envStatus);
      setDevices(devList);
      setRecentApks(recent);
      const ready = devList.filter((d) => d.state === 'device');
      setSelectedSerial((prev) => {
        if (prev && ready.some((d) => d.serial === prev)) return prev;
        return ready[0]?.serial || '';
      });
    } catch (err) {
      showToast('error', `Không thể làm mới trạng thái: ${(err as Error).message}`);
    } finally {
      setIsRefreshing(false);
    }
  }, [showToast]);

  useEffect(() => {
    refreshAll();
    const unsubLog = window.apkRunner.onLog((entry) => {
      setLogs((prev) => [...prev.slice(-200), entry]);
    });
    const unsubProgress = window.apkRunner.onDownloadProgress((prog) => {
      setDownloadProgress(prog);
    });
    return () => {
      unsubLog();
      unsubProgress();
    };
  }, [refreshAll]);

  useEffect(() => {
    if (showLogs && logEndRef.current) {
      logEndRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  }, [logs, showLogs]);

  const handleLoadApkPath = useCallback(
    async (filePath: string) => {
      if (!filePath.toLowerCase().endsWith('.apk')) {
        showToast('error', 'Vui lòng chọn file có định dạng .apk');
        return;
      }
      setIsInspecting(true);
      setBanner(null);
      try {
        const info = await window.apkRunner.inspectApk(filePath);
        setApkInfo(info);
        const recent = await window.apkRunner.getRecentApks();
        setRecentApks(recent);
      } catch (err) {
        showToast('error', `Không thể đọc file APK: ${(err as Error).message}`);
      } finally {
        setIsInspecting(false);
      }
    },
    [showToast]
  );

  const handlePickFile = async () => {
    const picked = await window.apkRunner.pickApkFile();
    if (picked) {
      await handleLoadApkPath(picked);
    }
  };

  const handleDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    const filePath = window.apkRunner.getPathForFile(file);
    if (filePath) {
      await handleLoadApkPath(filePath);
    }
  };

  const handleRunApk = async () => {
    if (!apkInfo) return;
    setIsRunningApk(true);
    setBanner(null);
    try {
      const res = await window.apkRunner.installAndRunApk({
        apkPath: apkInfo.filePath,
        serial: selectedSerial || undefined,
        grantPermissions,
        reinstall,
        autoLaunch,
        openScrcpy,
        packageName: apkInfo.packageName,
        launchableActivity: apkInfo.launchableActivity,
      });
      showToast(res.success ? 'success' : 'error', res.message);
      await refreshAll();
    } catch (err) {
      showToast('error', (err as Error).message);
    } finally {
      setIsRunningApk(false);
    }
  };

  const handleInstallTool = async (tool: 'adb' | 'scrcpy') => {
    setInstallingTool(tool);
    setDownloadProgress({ tool, percent: 2, status: 'Đang chuẩn bị tải...' });
    try {
      const res = await window.apkRunner.installTool(tool);
      showToast(res.success ? 'success' : 'error', res.message);
      await refreshAll();
    } finally {
      setInstallingTool(null);
    }
  };

  const loadInstalledApps = useCallback(
    async (serial: string) => {
      if (!serial) {
        setInstalledApps([]);
        return;
      }
      setLoadingApps(true);
      try {
        const list = await window.apkRunner.listInstalledApps(serial);
        setInstalledApps(list);
      } finally {
        setLoadingApps(false);
      }
    },
    []
  );

  useEffect(() => {
    if (activeTab === 'apps' && selectedSerial) {
      loadInstalledApps(selectedSerial);
    }
  }, [activeTab, selectedSerial, loadInstalledApps]);

  const filteredApps = useMemo(() => {
    const q = appSearch.trim().toLowerCase();
    if (!q) return installedApps;
    return installedApps.filter((a) => a.packageName.toLowerCase().includes(q));
  }, [installedApps, appSearch]);

  return (
    <div className="flex h-screen w-screen flex-col bg-[#0b1020] text-slate-100">
      {/* Main Area */}
      <div className="flex min-h-0 flex-1">
        {/* Sidebar */}
        <aside className="flex w-64 shrink-0 flex-col border-r border-slate-800/80 bg-[#0e1529]">
          <div className="flex items-center gap-3 border-b border-slate-800/80 px-5 py-4">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 to-cyan-500 shadow-lg shadow-indigo-500/25">
              <Smartphone className="h-5 w-5 text-white" />
            </div>
            <div>
              <h1 className="text-sm font-bold tracking-tight text-white">APK Runner PC</h1>
              <p className="text-[11px] text-slate-400">Windows APK Launcher</p>
            </div>
          </div>

          <nav className="flex-1 space-y-1 p-3">
            {[
              { id: 'runner' as TabId, label: 'Chạy file APK', icon: Play },
              { id: 'devices' as TabId, label: 'Thiết bị & Giả lập', icon: Laptop, badge: readyDevices.length },
              { id: 'apps' as TabId, label: 'Ứng dụng đã cài', icon: AppWindow },
              { id: 'setup' as TabId, label: 'Môi trường & Cài đặt', icon: Settings },
            ].map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => setActiveTab(item.id)}
                  className={`flex w-full items-center justify-between rounded-xl px-3.5 py-2.5 text-sm font-medium transition ${
                    active
                      ? 'bg-indigo-500/20 text-indigo-200 ring-1 ring-indigo-500/40'
                      : 'text-slate-400 hover:bg-slate-800/60 hover:text-slate-200'
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <Icon className="h-4 w-4" />
                    {item.label}
                  </span>
                  {item.badge !== undefined && (
                    <span
                      className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                        item.badge > 0
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : 'bg-slate-800 text-slate-400'
                      }`}
                    >
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          {/* Bottom quick status */}
          <div className="border-t border-slate-800/80 p-3.5">
            <div className="rounded-xl bg-slate-900/80 p-3 ring-1 ring-slate-800">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Trạng thái hệ thống
                </span>
                <button
                  onClick={refreshAll}
                  disabled={isRefreshing}
                  className="rounded-md p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
                  title="Làm mới"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
                </button>
              </div>
              <div className="space-y-1.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">ADB</span>
                  <span className={env?.adbPath ? 'text-emerald-400' : 'text-rose-400'}>
                    {env?.adbPath ? 'Sẵn sàng' : 'Chưa cài'}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">Máy ảo / Thiết bị</span>
                  <span className={readyDevices.length > 0 ? 'text-emerald-400' : 'text-amber-400'}>
                    {readyDevices.length > 0 ? `${readyDevices.length} đang chạy` : 'Chưa kết nối'}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">scrcpy</span>
                  <span className={env?.scrcpyPath ? 'text-emerald-400' : 'text-slate-500'}>
                    {env?.scrcpyPath ? 'Sẵn sàng' : 'Tùy chọn'}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </aside>

        {/* Content */}
        <main className="flex min-w-0 flex-1 flex-col overflow-hidden">
          {/* Top Toast Banner */}
          {banner && (
            <div
              className={`flex items-center justify-between border-b px-5 py-2.5 text-sm ${
                banner.type === 'success'
                  ? 'border-emerald-500/30 bg-emerald-500/15 text-emerald-200'
                  : banner.type === 'error'
                    ? 'border-rose-500/30 bg-rose-500/15 text-rose-200'
                    : 'border-sky-500/30 bg-sky-500/15 text-sky-200'
              }`}
            >
              <div className="flex items-center gap-2">
                {banner.type === 'success' ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                ) : banner.type === 'error' ? (
                  <XCircle className="h-4 w-4 shrink-0" />
                ) : (
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                )}
                <span>{banner.text}</span>
              </div>
              <button
                onClick={() => setBanner(null)}
                className="ml-4 text-xs opacity-70 hover:opacity-100"
              >
                Đóng
              </button>
            </div>
          )}

          {/* Tab Panels */}
          <div className="flex-1 overflow-y-auto p-6">
            {/* TAB 1: RUNNER */}
            {activeTab === 'runner' && (
              <div className="mx-auto max-w-4xl space-y-6">
                <div className="flex items-center justify-between">
                  <div>
                    <h2 className="text-xl font-bold text-white">Cài đặt & Chạy file APK trên PC</h2>
                    <p className="mt-1 text-sm text-slate-400">
                      Kéo thả file <code className="rounded bg-slate-800 px-1.5 py-0.5 text-indigo-300">.apk</code> vào đây để phân tích và chạy ngay trên Android Emulator, WSA hoặc điện thoại kết nối ADB.
                    </p>
                  </div>
                  <button
                    onClick={handlePickFile}
                    className="flex items-center gap-2 rounded-xl bg-slate-800 px-4 py-2.5 text-sm font-medium text-slate-200 transition hover:bg-slate-700"
                  >
                    <FolderOpen className="h-4 w-4" />
                    Chọn file APK
                  </button>
                </div>

                {/* Dropzone */}
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setIsDragging(true);
                  }}
                  onDragLeave={() => setIsDragging(false)}
                  onDrop={handleDrop}
                  onClick={handlePickFile}
                  className={`group cursor-pointer rounded-2xl border-2 border-dashed p-8 text-center transition ${
                    isDragging
                      ? 'border-indigo-400 bg-indigo-500/15'
                      : 'border-slate-700/80 bg-slate-900/50 hover:border-indigo-500/60 hover:bg-slate-900/80'
                  }`}
                >
                  {isInspecting ? (
                    <div className="flex flex-col items-center gap-3 py-4">
                      <Loader2 className="h-10 w-10 animate-spin text-indigo-400" />
                      <p className="text-sm font-medium text-slate-300">Đang phân tích cấu trúc APK...</p>
                    </div>
                  ) : (
                    <div className="flex flex-col items-center gap-2.5">
                      <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-indigo-500/15 text-indigo-400 ring-1 ring-indigo-500/30 transition group-hover:scale-105">
                        <Upload className="h-7 w-7" />
                      </div>
                      <p className="text-base font-semibold text-white">
                        Kéo & thả file .apk vào đây hoặc bấm để chọn file
                      </p>
                      <p className="text-xs text-slate-400">
                        Tự động đọc AndroidManifest.xml, kiểm tra kiến trúc CPU, quyền hạn và hỗ trợ chạy 1-click
                      </p>
                    </div>
                  )}
                </div>

                {/* Inspected APK Card */}
                {apkInfo && (
                  <div className="rounded-2xl border border-slate-800 bg-[#111933] p-6 shadow-xl">
                    <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-800 pb-5">
                      <div className="flex items-center gap-4">
                        {apkInfo.iconDataUrl ? (
                          <img
                            src={apkInfo.iconDataUrl}
                            alt={apkInfo.appLabel}
                            className="h-16 w-16 rounded-2xl bg-slate-900 object-contain p-1 ring-1 ring-slate-700"
                          />
                        ) : (
                          <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-indigo-500/20 text-indigo-300 ring-1 ring-indigo-500/30">
                            <Package className="h-8 w-8" />
                          </div>
                        )}
                        <div>
                          <h3 className="text-lg font-bold text-white">{apkInfo.appLabel}</h3>
                          <p className="font-mono text-xs text-indigo-300">{apkInfo.packageName}</p>
                          <div className="mt-2 flex flex-wrap gap-2 text-xs">
                            <span className="rounded-md bg-slate-800 px-2 py-0.5 text-slate-300">
                              v{apkInfo.versionName}
                              {apkInfo.versionCode ? ` (${apkInfo.versionCode})` : ''}
                            </span>
                            <span className="rounded-md bg-slate-800 px-2 py-0.5 text-slate-300">
                              {formatBytes(apkInfo.fileSize)}
                            </span>
                            {apkInfo.minSdkVersion && (
                              <span className="rounded-md bg-slate-800 px-2 py-0.5 text-slate-300">
                                Min SDK {apkInfo.minSdkVersion}
                              </span>
                            )}
                            {apkInfo.targetSdkVersion && (
                              <span className="rounded-md bg-slate-800 px-2 py-0.5 text-slate-300">
                                Target SDK {apkInfo.targetSdkVersion}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      <button
                        onClick={handleRunApk}
                        disabled={isRunningApk}
                        className="flex items-center gap-2 rounded-xl bg-gradient-to-r from-indigo-500 to-cyan-500 px-6 py-3 text-sm font-bold text-white shadow-lg shadow-indigo-500/25 transition hover:brightness-110 disabled:opacity-50"
                      >
                        {isRunningApk ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <Play className="h-4 w-4 fill-current" />
                        )}
                        {isRunningApk ? 'Đang cài đặt & khởi chạy...' : 'Cài đặt & Chạy APK ngay'}
                      </button>
                    </div>

                    {/* Compatibility + Target Device */}
                    <div className="mt-5 grid gap-4 md:grid-cols-2">
                      <div className="rounded-xl bg-slate-900/70 p-4 ring-1 ring-slate-800">
                        <div className="mb-1.5 flex items-center gap-2 text-xs font-semibold text-slate-300">
                          <Cpu className="h-4 w-4 text-cyan-400" />
                          Kiến trúc & Tương thích PC
                        </div>
                        <p className="text-xs leading-relaxed text-slate-400">
                          {apkInfo.compatibilityNote}
                        </p>
                        {apkInfo.abis.length > 0 && (
                          <div className="mt-2 flex flex-wrap gap-1.5">
                            {apkInfo.abis.map((abi) => (
                              <span
                                key={abi}
                                className="rounded bg-cyan-500/15 px-2 py-0.5 font-mono text-[11px] text-cyan-300"
                              >
                                {abi}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="rounded-xl bg-slate-900/70 p-4 ring-1 ring-slate-800">
                        <div className="mb-1.5 flex items-center justify-between text-xs font-semibold text-slate-300">
                          <span className="flex items-center gap-2">
                            <Smartphone className="h-4 w-4 text-indigo-400" />
                            Máy ảo / Thiết bị đích
                          </span>
                          <button
                            onClick={() => setActiveTab('devices')}
                            className="text-[11px] text-indigo-400 hover:underline"
                          >
                            Quản lý thiết bị →
                          </button>
                        </div>
                        {readyDevices.length > 0 ? (
                          <select
                            value={selectedSerial}
                            onChange={(e) => setSelectedSerial(e.target.value)}
                            className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-200 focus:border-indigo-500 focus:outline-none"
                          >
                            {readyDevices.map((d) => (
                              <option key={d.serial} value={d.serial}>
                                {d.model} ({d.serial}) {d.androidVersion ? `- Android ${d.androidVersion}` : ''}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <p className="mt-1 text-xs text-amber-300">
                            Chưa có máy ảo nào đang chạy. Vào tab <b>Thiết bị & Giả lập</b> để bật AVD / WSA hoặc kết nối giả lập.
                          </p>
                        )}
                      </div>
                    </div>

                    {/* Options */}
                    <div className="mt-4 flex flex-wrap gap-5 rounded-xl bg-slate-900/50 px-4 py-3 text-xs text-slate-300">
                      <label className="flex cursor-pointer items-center gap-2">
                        <input
                          type="checkbox"
                          checked={reinstall}
                          onChange={(e) => setReinstall(e.target.checked)}
                          className="accent-indigo-500"
                        />
                        Cài đè giữ dữ liệu (-r)
                      </label>
                      <label className="flex cursor-pointer items-center gap-2">
                        <input
                          type="checkbox"
                          checked={grantPermissions}
                          onChange={(e) => setGrantPermissions(e.target.checked)}
                          className="accent-indigo-500"
                        />
                        Tự cấp quyền runtime (-g)
                      </label>
                      <label className="flex cursor-pointer items-center gap-2">
                        <input
                          type="checkbox"
                          checked={autoLaunch}
                          onChange={(e) => setAutoLaunch(e.target.checked)}
                          className="accent-indigo-500"
                        />
                        Tự mở ứng dụng sau khi cài
                      </label>
                      <label className="flex cursor-pointer items-center gap-2">
                        <input
                          type="checkbox"
                          checked={openScrcpy}
                          onChange={(e) => setOpenScrcpy(e.target.checked)}
                          className="accent-indigo-500"
                        />
                        Mở cửa sổ điều khiển scrcpy
                      </label>
                    </div>

                    {/* Permissions */}
                    {apkInfo.permissions.length > 0 && (
                      <div className="mt-4">
                        <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-slate-400">
                          <Shield className="h-3.5 w-3.5" />
                          Quyền yêu cầu ({apkInfo.permissions.length})
                        </div>
                        <div className="flex max-h-28 flex-wrap gap-1.5 overflow-y-auto">
                          {apkInfo.permissions.map((perm) => (
                            <span
                              key={perm}
                              className="rounded-md border border-slate-800 bg-slate-950/80 px-2 py-0.5 font-mono text-[11px] text-slate-400"
                            >
                              {perm.replace('android.permission.', '')}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* Recent APKs */}
                {recentApks.length > 0 && (
                  <div>
                    <h3 className="mb-3 text-sm font-semibold text-slate-300">File APK mở gần đây</h3>
                    <div className="grid gap-3 sm:grid-cols-2">
                      {recentApks.slice(0, 6).map((item) => (
                        <button
                          key={item.filePath}
                          onClick={() => handleLoadApkPath(item.filePath)}
                          className="flex items-center gap-3 rounded-xl border border-slate-800/80 bg-slate-900/50 p-3 text-left transition hover:border-indigo-500/50 hover:bg-slate-900"
                        >
                          {item.iconDataUrl ? (
                            <img src={item.iconDataUrl} alt="" className="h-10 w-10 rounded-lg object-contain" />
                          ) : (
                            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-slate-800 text-indigo-300">
                              <Package className="h-5 w-5" />
                            </div>
                          )}
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-medium text-white">{item.appLabel}</p>
                            <p className="truncate font-mono text-[11px] text-slate-400">{item.packageName}</p>
                          </div>
                          <span className="text-[11px] text-slate-500">v{item.versionName}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* TAB 2: DEVICES & EMULATORS */}
            {activeTab === 'devices' && (
              <div className="mx-auto max-w-4xl space-y-6">
                <div className="flex items-center justify-between">
                  <div>
                    <h2 className="text-xl font-bold text-white">Thiết bị & Máy ảo Android</h2>
                    <p className="mt-1 text-sm text-slate-400">
                      Khởi động Android Emulator (AVD), Windows Subsystem for Android (WSA) hoặc kết nối giả lập khác qua ADB.
                    </p>
                  </div>
                  <button
                    onClick={refreshAll}
                    disabled={isRefreshing}
                    className="flex items-center gap-2 rounded-xl bg-slate-800 px-4 py-2 text-sm font-medium text-slate-200 hover:bg-slate-700"
                  >
                    <RefreshCw className={`h-4 w-4 ${isRefreshing ? 'animate-spin' : ''}`} />
                    Quét lại
                  </button>
                </div>

                {/* Active Devices */}
                <section className="rounded-2xl border border-slate-800 bg-[#111933] p-5">
                  <h3 className="mb-3 text-sm font-semibold text-white">
                    Thiết bị đang kết nối ({devices.length})
                  </h3>
                  {devices.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-slate-800 p-6 text-center text-sm text-slate-400">
                      Chưa phát hiện thiết bị hoặc máy ảo nào đang hoạt động. Hãy bật AVD, WSA hoặc kết nối ADB bên dưới.
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {devices.map((dev) => {
                        const badge = deviceKindBadge(dev.kind);
                        return (
                          <div
                            key={dev.serial}
                            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-900/70 p-4"
                          >
                            <div className="flex items-center gap-3">
                              <div
                                className={`h-2.5 w-2.5 rounded-full ${
                                  dev.state === 'device' ? 'bg-emerald-400' : 'bg-amber-400'
                                }`}
                              />
                              <div>
                                <div className="flex items-center gap-2">
                                  <span className="font-semibold text-white">{dev.model}</span>
                                  <span
                                    className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${badge.className}`}
                                  >
                                    {badge.label}
                                  </span>
                                </div>
                                <p className="mt-0.5 font-mono text-xs text-slate-400">
                                  {dev.serial}
                                  {dev.androidVersion ? ` • Android ${dev.androidVersion}` : ''}
                                  {dev.abi ? ` • ${dev.abi}` : ''}
                                </p>
                              </div>
                            </div>

                            {dev.state === 'device' && (
                              <div className="flex items-center gap-2">
                                <button
                                  onClick={async () => {
                                    const res = await window.apkRunner.openScrcpy(dev.serial, dev.model);
                                    showToast(res.success ? 'success' : 'error', res.message);
                                  }}
                                  className="flex items-center gap-1.5 rounded-lg bg-indigo-500/20 px-3 py-1.5 text-xs font-medium text-indigo-200 hover:bg-indigo-500/30"
                                >
                                  <MonitorPlay className="h-3.5 w-3.5" />
                                  Chiếu màn hình (scrcpy)
                                </button>
                                <button
                                  onClick={async () => {
                                    const res = await window.apkRunner.takeScreenshot(dev.serial);
                                    showToast(res.success ? 'success' : 'error', res.message);
                                  }}
                                  className="flex items-center gap-1.5 rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
                                >
                                  <Camera className="h-3.5 w-3.5" />
                                  Chụp ảnh
                                </button>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>

                {/* Launch AVD & WSA */}
                <div className="grid gap-4 md:grid-cols-2">
                  {/* Android Emulator AVDs */}
                  <section className="rounded-2xl border border-slate-800 bg-[#111933] p-5">
                    <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-white">
                      <HardDrive className="h-4 w-4 text-indigo-400" />
                      Android Emulator (AVD)
                    </h3>
                    {env?.avds && env.avds.length > 0 ? (
                      <div className="space-y-2">
                        {env.avds.map((avd) => (
                          <div
                            key={avd.name}
                            className="flex items-center justify-between rounded-xl bg-slate-900/70 px-3.5 py-2.5 ring-1 ring-slate-800"
                          >
                            <span className="truncate text-sm font-medium text-slate-200">{avd.name}</span>
                            <button
                              onClick={async () => {
                                const res = await window.apkRunner.launchAvd(avd.name);
                                showToast(res.success ? 'success' : 'error', res.message);
                              }}
                              className="flex items-center gap-1.5 rounded-lg bg-indigo-500 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-400"
                            >
                              <Play className="h-3 w-3 fill-current" />
                              Khởi động
                            </button>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="text-xs leading-relaxed text-slate-400">
                        Chưa tìm thấy máy ảo AVD nào. Hãy cài <b>Android Studio</b> và tạo 1 máy ảo Pixel trong Device Manager — phần mềm sẽ tự nhận diện ngay tại đây.
                      </p>
                    )}
                  </section>

                  {/* WSA + Custom ADB Connect */}
                  <section className="space-y-4 rounded-2xl border border-slate-800 bg-[#111933] p-5">
                    <div>
                      <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold text-white">
                        <Laptop className="h-4 w-4 text-sky-400" />
                        Windows Subsystem for Android (WSA)
                      </h3>
                      <p className="mb-3 text-xs text-slate-400">
                        Bật Chế độ nhà phát triển (Developer Mode) trong WSA rồi kết nối cổng <code className="text-sky-300">127.0.0.1:58526</code>.
                      </p>
                      <div className="flex flex-wrap gap-2">
                        <button
                          onClick={async () => {
                            const res = await window.apkRunner.launchWsa();
                            showToast(res.success ? 'info' : 'error', res.message);
                          }}
                          className="rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
                        >
                          Mở WSA
                        </button>
                        <button
                          onClick={async () => {
                            const res = await window.apkRunner.connectWsa();
                            showToast(res.success ? 'success' : 'error', res.message);
                            await refreshAll();
                          }}
                          className="rounded-lg bg-sky-500/20 px-3 py-1.5 text-xs font-semibold text-sky-300 hover:bg-sky-500/30"
                        >
                          Kết nối WSA (58526)
                        </button>
                      </div>
                    </div>

                    <div className="border-t border-slate-800 pt-4">
                      <h4 className="mb-2 flex items-center gap-2 text-xs font-semibold text-slate-300">
                        <Wifi className="h-3.5 w-3.5 text-amber-400" />
                        Kết nối ADB thủ công (BlueStacks / LDPlayer / Wi-Fi)
                      </h4>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={adbAddress}
                          onChange={(e) => setAdbAddress(e.target.value)}
                          placeholder="127.0.0.1:5555"
                          className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 font-mono text-xs text-white focus:border-indigo-500 focus:outline-none"
                        />
                        <button
                          onClick={async () => {
                            const res = await window.apkRunner.connectAdb(adbAddress);
                            showToast(res.success ? 'success' : 'error', res.message);
                            await refreshAll();
                          }}
                          className="rounded-lg bg-indigo-500 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-400"
                        >
                          Kết nối
                        </button>
                      </div>
                    </div>
                  </section>
                </div>
              </div>
            )}

            {/* TAB 3: INSTALLED APPS */}
            {activeTab === 'apps' && (
              <div className="mx-auto max-w-4xl space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-xl font-bold text-white">Ứng dụng đã cài trên máy ảo</h2>
                    <p className="mt-1 text-sm text-slate-400">
                      Khởi chạy nhanh hoặc gỡ cài đặt các ứng dụng Android trên thiết bị đang chọn.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <select
                      value={selectedSerial}
                      onChange={(e) => setSelectedSerial(e.target.value)}
                      className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-slate-200"
                    >
                      {readyDevices.length === 0 ? (
                        <option value="">Chưa có thiết bị</option>
                      ) : (
                        readyDevices.map((d) => (
                          <option key={d.serial} value={d.serial}>
                            {d.model} ({d.serial})
                          </option>
                        ))
                      )}
                    </select>
                    <button
                      onClick={() => selectedSerial && loadInstalledApps(selectedSerial)}
                      disabled={!selectedSerial || loadingApps}
                      className="rounded-xl bg-slate-800 p-2 text-slate-300 hover:bg-slate-700 disabled:opacity-40"
                    >
                      <RefreshCw className={`h-4 w-4 ${loadingApps ? 'animate-spin' : ''}`} />
                    </button>
                  </div>
                </div>

                <div className="relative">
                  <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-500" />
                  <input
                    type="text"
                    value={appSearch}
                    onChange={(e) => setAppSearch(e.target.value)}
                    placeholder="Tìm kiếm theo tên gói (package name)..."
                    className="w-full rounded-xl border border-slate-800 bg-slate-900/70 py-2.5 pr-4 pl-10 text-sm text-white placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
                  />
                </div>

                {!selectedSerial ? (
                  <div className="rounded-2xl border border-dashed border-slate-800 p-8 text-center text-sm text-slate-400">
                    Chưa có thiết bị hoặc máy ảo Android nào đang kết nối.
                  </div>
                ) : loadingApps ? (
                  <div className="flex items-center justify-center py-12 text-slate-400">
                    <Loader2 className="mr-2 h-5 w-5 animate-spin" />
                    Đang tải danh sách ứng dụng...
                  </div>
                ) : filteredApps.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-slate-800 p-8 text-center text-sm text-slate-400">
                    Không tìm thấy ứng dụng bên thứ 3 nào.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-800/80 overflow-hidden rounded-2xl border border-slate-800 bg-[#111933]">
                    {filteredApps.map((app) => (
                      <div
                        key={app.packageName}
                        className="flex items-center justify-between px-4 py-3 hover:bg-slate-900/50"
                      >
                        <div className="flex items-center gap-3">
                          <Package className="h-4 w-4 text-indigo-400" />
                          <span className="font-mono text-xs text-slate-200">{app.packageName}</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            onClick={async () => {
                              const res = await window.apkRunner.launchPackage(
                                selectedSerial,
                                app.packageName
                              );
                              showToast(res.success ? 'success' : 'error', res.message);
                            }}
                            className="flex items-center gap-1 rounded-lg bg-emerald-500/20 px-3 py-1.5 text-xs font-medium text-emerald-300 hover:bg-emerald-500/30"
                          >
                            <Play className="h-3 w-3 fill-current" />
                            Mở
                          </button>
                          <button
                            onClick={async () => {
                              const res = await window.apkRunner.uninstallPackage(
                                selectedSerial,
                                app.packageName
                              );
                              showToast(res.success ? 'success' : 'error', res.message);
                              if (res.success) await loadInstalledApps(selectedSerial);
                            }}
                            className="flex items-center gap-1 rounded-lg bg-rose-500/15 px-3 py-1.5 text-xs font-medium text-rose-300 hover:bg-rose-500/25"
                          >
                            <Trash2 className="h-3 w-3" />
                            Gỡ
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* TAB 4: ENVIRONMENT & 1-CLICK SETUP */}
            {activeTab === 'setup' && (
              <div className="mx-auto max-w-4xl space-y-6">
                <div>
                  <h2 className="text-xl font-bold text-white">Cấu hình môi trường chạy APK</h2>
                  <p className="mt-1 text-sm text-slate-400">
                    Phần mềm tự động phát hiện công cụ có sẵn trên Windows và hỗ trợ tải 1-click cho ADB & scrcpy.
                  </p>
                </div>

                {downloadProgress && installingTool && (
                  <div className="rounded-2xl border border-indigo-500/40 bg-indigo-500/10 p-4">
                    <div className="mb-2 flex items-center justify-between text-xs font-medium text-indigo-200">
                      <span>{downloadProgress.status}</span>
                      <span>{downloadProgress.percent}%</span>
                    </div>
                    <div className="h-2 overflow-hidden rounded-full bg-slate-900">
                      <div
                        className="h-full bg-gradient-to-r from-indigo-500 to-cyan-400 transition-all"
                        style={{ width: `${downloadProgress.percent}%` }}
                      />
                    </div>
                  </div>
                )}

                <div className="grid gap-4 md:grid-cols-2">
                  {/* ADB */}
                  <div className="rounded-2xl border border-slate-800 bg-[#111933] p-5">
                    <div className="flex items-start justify-between">
                      <div>
                        <h3 className="text-sm font-bold text-white">Android Debug Bridge (ADB)</h3>
                        <p className="mt-1 text-xs text-slate-400">
                          Bắt buộc để cài đặt và điều khiển ứng dụng APK.
                        </p>
                      </div>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                          env?.adbPath
                            ? 'bg-emerald-500/20 text-emerald-300'
                            : 'bg-rose-500/20 text-rose-300'
                        }`}
                      >
                        {env?.adbPath ? 'Đã cài' : 'Thiếu'}
                      </span>
                    </div>
                    {env?.adbPath && (
                      <p className="mt-3 truncate rounded bg-slate-950/70 px-2.5 py-1.5 font-mono text-[11px] text-slate-400">
                        {env.adbPath}
                      </p>
                    )}
                    <button
                      onClick={() => handleInstallTool('adb')}
                      disabled={installingTool !== null}
                      className="mt-4 flex items-center gap-2 rounded-xl bg-indigo-500 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-400 disabled:opacity-50"
                    >
                      <Download className="h-3.5 w-3.5" />
                      {env?.adbPath ? 'Cập nhật lại ADB' : 'Tải & Cài ADB (1-click)'}
                    </button>
                  </div>

                  {/* scrcpy */}
                  <div className="rounded-2xl border border-slate-800 bg-[#111933] p-5">
                    <div className="flex items-start justify-between">
                      <div>
                        <h3 className="text-sm font-bold text-white">scrcpy (Chiếu & Điều khiển)</h3>
                        <p className="mt-1 text-xs text-slate-400">
                          Hiển thị màn hình Android siêu mượt 60fps bằng chuột & bàn phím PC.
                        </p>
                      </div>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                          env?.scrcpyPath
                            ? 'bg-emerald-500/20 text-emerald-300'
                            : 'bg-slate-800 text-slate-400'
                        }`}
                      >
                        {env?.scrcpyPath ? 'Đã cài' : 'Chưa cài'}
                      </span>
                    </div>
                    {env?.scrcpyPath && (
                      <p className="mt-3 truncate rounded bg-slate-950/70 px-2.5 py-1.5 font-mono text-[11px] text-slate-400">
                        {env.scrcpyPath}
                      </p>
                    )}
                    <button
                      onClick={() => handleInstallTool('scrcpy')}
                      disabled={installingTool !== null}
                      className="mt-4 flex items-center gap-2 rounded-xl bg-slate-800 px-4 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-700 disabled:opacity-50"
                    >
                      <Download className="h-3.5 w-3.5" />
                      {env?.scrcpyPath ? 'Cập nhật scrcpy' : 'Tải & Cài scrcpy (1-click)'}
                    </button>
                  </div>

                  {/* Android Emulator */}
                  <div className="rounded-2xl border border-slate-800 bg-[#111933] p-5 md:col-span-2">
                    <div className="flex items-start justify-between">
                      <div>
                        <h3 className="text-sm font-bold text-white">
                          Android Emulator / Android SDK (Máy ảo chạy APK độc lập trên PC)
                        </h3>
                        <p className="mt-1 text-xs text-slate-400">
                          Để chạy mọi file APK trực tiếp trên Windows mà không cần điện thoại, hãy cài Android Studio (có sẵn trình tạo máy ảo Pixel) hoặc dùng WSA / giả lập có bật ADB.
                        </p>
                      </div>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                          env?.emulatorPath
                            ? 'bg-emerald-500/20 text-emerald-300'
                            : 'bg-amber-500/20 text-amber-300'
                        }`}
                      >
                        {env?.emulatorPath ? `${env.avds.length} AVD` : 'Chưa phát hiện'}
                      </span>
                    </div>
                    {env?.androidSdkRoot && (
                      <p className="mt-3 rounded bg-slate-950/70 px-2.5 py-1.5 font-mono text-[11px] text-slate-400">
                        SDK Root: {env.androidSdkRoot}
                      </p>
                    )}
                    <div className="mt-4 flex flex-wrap gap-2">
                      <button
                        onClick={() =>
                          window.apkRunner.openExternalUrl('https://developer.android.com/studio')
                        }
                        className="flex items-center gap-1.5 rounded-xl bg-slate-800 px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-slate-700"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        Tải Android Studio (Chính chủ Google)
                      </button>
                      <button
                        onClick={() =>
                          window.apkRunner.openExternalUrl('https://github.com/Genymobile/scrcpy')
                        }
                        className="flex items-center gap-1.5 rounded-xl bg-slate-800 px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-slate-700"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        Trang chủ scrcpy
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        </main>
      </div>

      {/* Collapsible Console Log Bar */}
      <footer className="border-t border-slate-800/90 bg-[#090e1c]">
        <button
          onClick={() => setShowLogs((v) => !v)}
          className="flex w-full items-center justify-between px-4 py-1.5 text-xs text-slate-400 hover:bg-slate-900/80 hover:text-slate-200"
        >
          <span className="flex items-center gap-2">
            <Terminal className="h-3.5 w-3.5 text-indigo-400" />
            Nhật ký hệ thống & lệnh ADB ({logs.length})
          </span>
          {showLogs ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronUp className="h-3.5 w-3.5" />}
        </button>

        {showLogs && (
          <div className="h-44 overflow-y-auto border-t border-slate-800/80 bg-[#060912] p-3 font-mono text-[11px] select-text">
            {logs.length === 0 ? (
              <p className="text-slate-500">Chưa có nhật ký nào.</p>
            ) : (
              logs.map((entry) => (
                <div key={entry.id} className="leading-5">
                  <span className="mr-2 text-slate-600">[{entry.timestamp}]</span>
                  <span
                    className={
                      entry.level === 'error'
                        ? 'text-rose-400'
                        : entry.level === 'success'
                          ? 'text-emerald-400'
                          : entry.level === 'warn'
                            ? 'text-amber-300'
                            : entry.level === 'cmd'
                              ? 'text-cyan-400'
                              : 'text-slate-300'
                    }
                  >
                    {entry.level === 'cmd' ? `$ ${entry.message}` : entry.message}
                  </span>
                </div>
              ))
            )}
            <div ref={logEndRef} />
          </div>
        )}
      </footer>
    </div>
  );
}
