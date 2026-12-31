import { execFile, spawn } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { promisify } from 'util';
import type {
  AvdInfo,
  DeviceInfo,
  DeviceKind,
  EnvironmentStatus,
  InstalledPackage,
  LogEntry,
  LogLevel,
  RunApkOptions,
  RunApkResult,
} from '../shared/types';
import { inspectApkFile } from './apkParser';

const execFileAsync = promisify(execFile);

export type LoggerFn = (level: LogLevel, message: string) => void;

const IS_WIN = process.platform === 'win32';

function exeName(base: string): string {
  return IS_WIN ? `${base}.exe` : base;
}

function batName(base: string): string {
  return IS_WIN ? `${base}.bat` : base;
}

function fileExists(filePath: string | null | undefined): filePath is string {
  if (!filePath) return false;
  try {
    return fs.existsSync(filePath) && fs.statSync(filePath).isFile();
  } catch {
    return false;
  }
}

function dirExists(dirPath: string | null | undefined): dirPath is string {
  if (!dirPath) return false;
  try {
    return fs.existsSync(dirPath) && fs.statSync(dirPath).isDirectory();
  } catch {
    return false;
  }
}

async function whichCommand(cmd: string): Promise<string | null> {
  const finder = IS_WIN ? 'where' : 'which';
  try {
    const { stdout } = await execFileAsync(finder, [cmd], { timeout: 4000 });
    const firstLine = stdout
      .split(/\r?\n/)
      .map((l) => l.trim())
      .find(Boolean);
    return firstLine && fileExists(firstLine) ? firstLine : null;
  } catch {
    return null;
  }
}

export class AndroidEngine {
  private toolsDir: string;
  private logger: LoggerFn;

  constructor(toolsDir: string, logger: LoggerFn) {
    this.toolsDir = toolsDir;
    this.logger = logger;
    fs.mkdirSync(this.toolsDir, { recursive: true });
  }

  getToolsDir(): string {
    return this.toolsDir;
  }

  private log(level: LogLevel, message: string): void {
    this.logger(level, message);
  }

  private findSdkRoot(): string | null {
    const candidates = [
      process.env.ANDROID_HOME,
      process.env.ANDROID_SDK_ROOT,
      IS_WIN ? path.join(process.env.LOCALAPPDATA || '', 'Android', 'Sdk') : null,
      IS_WIN ? 'C:\\Android\\Sdk' : null,
      path.join(os.homedir(), 'Android', 'Sdk'),
      path.join(os.homedir(), 'Library', 'Android', 'sdk'),
    ];
    for (const c of candidates) {
      if (dirExists(c)) return c;
    }
    return null;
  }

  private findScrcpyInTools(): string | null {
    const scrcpyBase = path.join(this.toolsDir, 'scrcpy');
    const direct = path.join(scrcpyBase, exeName('scrcpy'));
    if (fileExists(direct)) return direct;

    // Official scrcpy zip often extracts into a versioned subfolder like scrcpy-win64-v3.1/
    if (dirExists(scrcpyBase)) {
      const entries = fs.readdirSync(scrcpyBase, { withFileTypes: true });
      for (const entry of entries) {
        if (entry.isDirectory()) {
          const nested = path.join(scrcpyBase, entry.name, exeName('scrcpy'));
          if (fileExists(nested)) return nested;
        }
      }
    }
    return null;
  }

  async resolveToolPaths(): Promise<{
    sdkRoot: string | null;
    adbPath: string | null;
    emulatorPath: string | null;
    avdManagerPath: string | null;
    scrcpyPath: string | null;
    wsaInstalled: boolean;
  }> {
    const sdkRoot = this.findSdkRoot();

    // 1. ADB
    const adbCandidates = [
      path.join(this.toolsDir, 'platform-tools', exeName('adb')),
      sdkRoot ? path.join(sdkRoot, 'platform-tools', exeName('adb')) : null,
    ];
    let adbPath = adbCandidates.find((p) => fileExists(p)) || null;
    if (!adbPath) {
      adbPath = await whichCommand('adb');
    }

    // 2. Emulator
    const emuCandidates = [
      sdkRoot ? path.join(sdkRoot, 'emulator', exeName('emulator')) : null,
    ];
    let emulatorPath = emuCandidates.find((p) => fileExists(p)) || null;
    if (!emulatorPath) {
      emulatorPath = await whichCommand('emulator');
    }

    // 3. AVD Manager
    const avdCandidates = [
      sdkRoot ? path.join(sdkRoot, 'cmdline-tools', 'latest', 'bin', batName('avdmanager')) : null,
      sdkRoot ? path.join(sdkRoot, 'tools', 'bin', batName('avdmanager')) : null,
    ];
    let avdManagerPath = avdCandidates.find((p) => fileExists(p)) || null;
    if (!avdManagerPath) {
      avdManagerPath = await whichCommand('avdmanager');
    }

    // 4. scrcpy
    let scrcpyPath = this.findScrcpyInTools();
    if (!scrcpyPath) {
      scrcpyPath = await whichCommand('scrcpy');
    }

    // 5. WSA (Windows Subsystem for Android)
    let wsaInstalled = false;
    if (IS_WIN) {
      const wsaExe = path.join(process.env.LOCALAPPDATA || '', 'Microsoft', 'WindowsApps', 'WsaClient.exe');
      wsaInstalled = fileExists(wsaExe);
    }

    return { sdkRoot, adbPath, emulatorPath, avdManagerPath, scrcpyPath, wsaInstalled };
  }

  async getEnvironmentStatus(): Promise<EnvironmentStatus> {
    const resolved = await this.resolveToolPaths();
    let adbVersion: string | null = null;
    let avds: AvdInfo[] = [];

    if (resolved.adbPath) {
      try {
        const { stdout } = await execFileAsync(resolved.adbPath, ['version'], { timeout: 5000 });
        const firstLine = stdout.split(/\r?\n/)[0]?.trim();
        adbVersion = firstLine || 'ADB Ready';
      } catch {
        adbVersion = null;
      }
    }

    if (resolved.emulatorPath) {
      try {
        const { stdout } = await execFileAsync(resolved.emulatorPath, ['-list-avds'], { timeout: 6000 });
        avds = stdout
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter((l) => Boolean(l) && !l.startsWith('INFO') && !l.startsWith('WARNING'))
          .map((name) => ({ name }));
      } catch {
        avds = [];
      }
    }

    return {
      platform: process.platform,
      adbPath: resolved.adbPath,
      adbVersion,
      emulatorPath: resolved.emulatorPath,
      avdManagerPath: resolved.avdManagerPath,
      scrcpyPath: resolved.scrcpyPath,
      wsaInstalled: resolved.wsaInstalled,
      androidSdkRoot: resolved.sdkRoot,
      avds,
      toolsDir: this.toolsDir,
    };
  }

  private async runAdb(args: string[], timeoutMs = 30000): Promise<{ stdout: string; stderr: string }> {
    const { adbPath } = await this.resolveToolPaths();
    if (!adbPath) {
      throw new Error('Chưa cài đặt ADB (platform-tools). Hãy vào tab "Môi trường" và bấm tải ADB 1-click.');
    }
    this.log('cmd', `adb ${args.join(' ')}`);
    return execFileAsync(adbPath, args, { timeout: timeoutMs, maxBuffer: 10 * 1024 * 1024 });
  }

  private classifyDevice(serial: string): DeviceKind {
    if (serial.startsWith('emulator-')) return 'emulator';
    if (serial === '127.0.0.1:58526' || serial === 'localhost:58526') return 'wsa';
    if (serial.includes(':')) return 'wifi';
    return 'usb';
  }

  async listDevices(): Promise<DeviceInfo[]> {
    const { adbPath } = await this.resolveToolPaths();
    if (!adbPath) return [];

    try {
      const { stdout } = await execFileAsync(adbPath, ['devices', '-l'], { timeout: 8000 });
      const lines = stdout
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter((l) => l && !l.startsWith('List of devices') && !l.startsWith('* '));

      const devices: DeviceInfo[] = [];

      for (const line of lines) {
        const parts = line.split(/\s+/);
        if (parts.length < 2) continue;
        const serial = parts[0];
        const rawState = parts[1];
        const state: DeviceInfo['state'] =
          rawState === 'device' || rawState === 'offline' || rawState === 'unauthorized'
            ? rawState
            : 'unknown';

        const modelMatch = /model:(\S+)/.exec(line);
        const productMatch = /product:(\S+)/.exec(line);
        let model = modelMatch ? modelMatch[1].replace(/_/g, ' ') : serial;
        const product = productMatch ? productMatch[1] : '';
        let androidVersion = '';
        let abi = '';

        if (state === 'device') {
          try {
            const [verRes, abiRes, modelRes] = await Promise.all([
              execFileAsync(adbPath, ['-s', serial, 'shell', 'getprop', 'ro.build.version.release'], { timeout: 3000 }),
              execFileAsync(adbPath, ['-s', serial, 'shell', 'getprop', 'ro.product.cpu.abi'], { timeout: 3000 }),
              execFileAsync(adbPath, ['-s', serial, 'shell', 'getprop', 'ro.product.model'], { timeout: 3000 }),
            ]);
            androidVersion = verRes.stdout.trim();
            abi = abiRes.stdout.trim();
            const propModel = modelRes.stdout.trim();
            if (propModel) model = propModel;
          } catch {
            // Keep basic info if getprop fails
          }
        }

        devices.push({
          serial,
          state,
          model,
          product,
          androidVersion,
          abi,
          kind: this.classifyDevice(serial),
        });
      }

      return devices;
    } catch (err) {
      this.log('warn', `Không thể quét thiết bị ADB: ${(err as Error).message}`);
      return [];
    }
  }

  async connectAdb(address: string): Promise<{ success: boolean; message: string }> {
    const trimmed = address.trim();
    if (!trimmed) {
      return { success: false, message: 'Vui lòng nhập địa chỉ IP:Port (ví dụ 127.0.0.1:58526).' };
    }
    try {
      const { stdout, stderr } = await this.runAdb(['connect', trimmed], 10000);
      const output = (stdout || stderr).trim();
      const ok = output.toLowerCase().includes('connected to') || output.toLowerCase().includes('already connected');
      this.log(ok ? 'success' : 'warn', output);
      return { success: ok, message: output };
    } catch (err) {
      const msg = (err as Error).message;
      this.log('error', `Lỗi kết nối ADB (${trimmed}): ${msg}`);
      return { success: false, message: msg };
    }
  }

  async connectWsa(): Promise<{ success: boolean; message: string }> {
    this.log('info', 'Đang kết nối tới Windows Subsystem for Android (127.0.0.1:58526)...');
    return this.connectAdb('127.0.0.1:58526');
  }

  async launchWsa(): Promise<{ success: boolean; message: string }> {
    if (!IS_WIN) {
      return { success: false, message: 'WSA chỉ khả dụng trên Windows 11.' };
    }
    const wsaExe = path.join(process.env.LOCALAPPDATA || '', 'Microsoft', 'WindowsApps', 'WsaClient.exe');
    if (!fileExists(wsaExe)) {
      return { success: false, message: 'Không tìm thấy Windows Subsystem for Android (WsaClient.exe) trên máy.' };
    }
    try {
      this.log('info', 'Đang khởi động Windows Subsystem for Android (WSA)...');
      const child = spawn(wsaExe, ['/launch', 'wsa://system'], { detached: true, stdio: 'ignore' });
      child.unref();
      return {
        success: true,
        message: 'Đã gửi lệnh khởi động WSA. Hãy đợi vài giây rồi bấm "Kết nối WSA (58526)".',
      };
    } catch (err) {
      const msg = (err as Error).message;
      this.log('error', `Lỗi khởi động WSA: ${msg}`);
      return { success: false, message: msg };
    }
  }

  async launchAvd(avdName: string): Promise<{ success: boolean; message: string }> {
    const { emulatorPath } = await this.resolveToolPaths();
    if (!emulatorPath) {
      return {
        success: false,
        message: 'Không tìm thấy Android Emulator. Hãy cài đặt Android Studio / Android SDK trước.',
      };
    }
    try {
      this.log('info', `Đang khởi động máy ảo Android AVD: ${avdName}...`);
      const child = spawn(emulatorPath, ['-avd', avdName, '-netdelay', 'none', '-netspeed', 'full'], {
        detached: true,
        stdio: 'ignore',
      });
      child.unref();
      this.log('success', `Đã khởi chạy AVD "${avdName}". Máy ảo sẽ xuất hiện trong danh sách thiết bị sau 10-25 giây.`);
      return { success: true, message: `Đã khởi động máy ảo ${avdName}.` };
    } catch (err) {
      const msg = (err as Error).message;
      this.log('error', `Lỗi khởi động AVD: ${msg}`);
      return { success: false, message: msg };
    }
  }

  async openScrcpy(serial: string, title?: string): Promise<{ success: boolean; message: string }> {
    const { scrcpyPath, adbPath } = await this.resolveToolPaths();
    if (!scrcpyPath) {
      return {
        success: false,
        message: 'Chưa có scrcpy. Hãy vào tab "Môi trường" và bấm tải scrcpy 1-click.',
      };
    }
    try {
      const args = ['-s', serial];
      if (title) {
        args.push('--window-title', title);
      }
      this.log('cmd', `scrcpy ${args.join(' ')}`);
      const env = { ...process.env };
      if (adbPath) {
        env.ADB = adbPath;
      }
      const child = spawn(scrcpyPath, args, { detached: true, stdio: 'ignore', env });
      child.unref();
      this.log('success', `Đã mở cửa sổ điều khiển scrcpy cho thiết bị ${serial}.`);
      return { success: true, message: `Đã mở scrcpy cho ${serial}.` };
    } catch (err) {
      const msg = (err as Error).message;
      this.log('error', `Lỗi mở scrcpy: ${msg}`);
      return { success: false, message: msg };
    }
  }

  async installAndRunApk(options: RunApkOptions): Promise<RunApkResult> {
    try {
      const { adbPath } = await this.resolveToolPaths();
      if (!adbPath) {
        return {
          success: false,
          message: 'Chưa có ADB. Hãy vào tab "Môi trường" và bấm "Tải ADB (1-click)" trước.',
        };
      }

      if (!fileExists(options.apkPath)) {
        return { success: false, message: `Không tìm thấy file APK: ${options.apkPath}` };
      }

      // Resolve target device
      let serial = options.serial;
      if (!serial) {
        let devices = await this.listDevices();
        let ready = devices.filter((d) => d.state === 'device');
        if (ready.length === 0 && IS_WIN) {
          // Try auto-connecting WSA silently
          await this.connectAdb('127.0.0.1:58526');
          devices = await this.listDevices();
          ready = devices.filter((d) => d.state === 'device');
        }
        if (ready.length === 0) {
          return {
            success: false,
            message:
              'Không tìm thấy máy ảo Android hoặc thiết bị nào đang chạy. Hãy khởi động một AVD / WSA / giả lập trước khi chạy APK.',
          };
        }
        serial = ready[0].serial;
      }

      // Inspect APK if packageName wasn't provided
      let packageName = options.packageName;
      let launchableActivity = options.launchableActivity;
      let appLabel = path.basename(options.apkPath, '.apk');

      if (!packageName) {
        const info = await inspectApkFile(options.apkPath);
        packageName = info.packageName;
        launchableActivity = info.launchableActivity;
        appLabel = info.appLabel;
      }

      // 1. Install APK
      this.log('info', `Đang cài đặt "${path.basename(options.apkPath)}" lên ${serial}...`);
      const installArgs = ['-s', serial, 'install'];
      if (options.reinstall) installArgs.push('-r');
      if (options.grantPermissions) installArgs.push('-g');
      installArgs.push(options.apkPath);

      const { stdout, stderr } = await this.runAdb(installArgs, 120000);
      const output = `${stdout}\n${stderr}`.trim();
      if (!output.includes('Success')) {
        this.log('error', `Cài đặt thất bại: ${output}`);
        return { success: false, message: `Cài đặt APK thất bại: ${output}` };
      }
      this.log('success', `Cài đặt thành công gói ${packageName}!`);

      // 2. Auto Launch App
      if (options.autoLaunch && packageName && packageName !== 'unknown.package') {
        const launchRes = await this.launchPackage(serial, packageName, launchableActivity);
        if (!launchRes.success) {
          this.log('warn', `Đã cài nhưng không thể tự mở app: ${launchRes.message}`);
        }
      }

      // 3. Optional scrcpy window
      if (options.openScrcpy) {
        await this.openScrcpy(serial, `${appLabel} (${serial})`);
      }

      return {
        success: true,
        message: `Đã cài đặt và khởi chạy ${appLabel} trên ${serial}.`,
        serial,
        packageName,
      };
    } catch (err) {
      const msg = (err as Error).message;
      this.log('error', `Lỗi chạy APK: ${msg}`);
      return { success: false, message: msg };
    }
  }

  async listInstalledApps(serial: string): Promise<InstalledPackage[]> {
    try {
      const { stdout } = await this.runAdb(['-s', serial, 'shell', 'pm', 'list', 'packages', '-3'], 15000);
      return stdout
        .split(/\r?\n/)
        .map((l) => l.trim().replace(/^package:/, ''))
        .filter(Boolean)
        .sort()
        .map((packageName) => ({ packageName }));
    } catch (err) {
      this.log('error', `Không thể lấy danh sách app: ${(err as Error).message}`);
      return [];
    }
  }

  async launchPackage(
    serial: string,
    packageName: string,
    activity?: string | null
  ): Promise<{ success: boolean; message: string }> {
    try {
      if (activity) {
        const fullComponent = activity.startsWith('.')
          ? `${packageName}/${packageName}${activity}`
          : activity.includes('/')
            ? activity
            : `${packageName}/${activity}`;
        try {
          const { stdout, stderr } = await this.runAdb(
            ['-s', serial, 'shell', 'am', 'start', '-n', fullComponent],
            15000
          );
          const out = `${stdout}\n${stderr}`;
          if (!out.toLowerCase().includes('error')) {
            this.log('success', `Đã mở ứng dụng ${fullComponent}`);
            return { success: true, message: `Đã mở ${packageName}` };
          }
        } catch {
          // Fallback to monkey
        }
      }

      const { stdout } = await this.runAdb(
        ['-s', serial, 'shell', 'monkey', '-p', packageName, '-c', 'android.intent.category.LAUNCHER', '1'],
        15000
      );
      if (stdout.includes('Events injected: 1')) {
        this.log('success', `Đã mở ứng dụng ${packageName}`);
        return { success: true, message: `Đã mở ${packageName}` };
      }
      return { success: false, message: stdout.trim() || 'Không tìm thấy Launcher Activity.' };
    } catch (err) {
      const msg = (err as Error).message;
      this.log('error', `Lỗi mở app ${packageName}: ${msg}`);
      return { success: false, message: msg };
    }
  }

  async uninstallPackage(serial: string, packageName: string): Promise<{ success: boolean; message: string }> {
    try {
      const { stdout, stderr } = await this.runAdb(['-s', serial, 'uninstall', packageName], 30000);
      const output = `${stdout}\n${stderr}`.trim();
      const ok = output.includes('Success');
      this.log(ok ? 'success' : 'error', `Gỡ ${packageName}: ${output}`);
      return { success: ok, message: output };
    } catch (err) {
      const msg = (err as Error).message;
      this.log('error', `Lỗi gỡ cài đặt ${packageName}: ${msg}`);
      return { success: false, message: msg };
    }
  }

  async takeScreenshot(
    serial: string
  ): Promise<{ success: boolean; filePath?: string; message: string }> {
    const { adbPath } = await this.resolveToolPaths();
    if (!adbPath) {
      return { success: false, message: 'Chưa có ADB.' };
    }

    const outDir = path.join(os.homedir(), 'Pictures', 'APK-Runner-PC');
    fs.mkdirSync(outDir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const filePath = path.join(outDir, `screenshot-${stamp}.png`);

    return new Promise((resolve) => {
      this.log('cmd', `adb -s ${serial} exec-out screencap -p > ${filePath}`);
      const child = spawn(adbPath, ['-s', serial, 'exec-out', 'screencap', '-p']);
      const chunks: Buffer[] = [];
      child.stdout.on('data', (chunk: Buffer) => chunks.push(chunk));
      child.on('error', (err) => {
        this.log('error', `Lỗi chụp màn hình: ${err.message}`);
        resolve({ success: false, message: err.message });
      });
      child.on('close', (code) => {
        const buf = Buffer.concat(chunks);
        if (code === 0 && buf.length > 0) {
          fs.writeFileSync(filePath, buf);
          this.log('success', `Đã lưu ảnh chụp màn hình: ${filePath}`);
          resolve({ success: true, filePath, message: `Đã lưu tại ${filePath}` });
        } else {
          resolve({ success: false, message: 'Không thể chụp màn hình từ thiết bị.' });
        }
      });
    });
  }
}

export function createLogEntry(level: LogLevel, message: string): LogEntry {
  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    timestamp: new Date().toLocaleTimeString('vi-VN', { hour12: false }),
    level,
    message,
  };
}
