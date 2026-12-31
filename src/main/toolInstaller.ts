import AdmZip from 'adm-zip';
import fs from 'fs';
import https from 'https';
import path from 'path';
import type { DownloadProgress } from '../shared/types';

type ProgressCb = (progress: DownloadProgress) => void;

function downloadFileWithRedirects(
  url: string,
  destPath: string,
  tool: 'adb' | 'scrcpy',
  onProgress: ProgressCb,
  maxRedirects = 5
): Promise<void> {
  return new Promise((resolve, reject) => {
    const req = https.get(
      url,
      {
        headers: {
          'User-Agent': 'APK-Runner-PC/1.0.0',
        },
      },
      (res) => {
        if (
          res.statusCode &&
          res.statusCode >= 300 &&
          res.statusCode < 400 &&
          res.headers.location
        ) {
          if (maxRedirects <= 0) {
            reject(new Error('Quá nhiều lần chuyển hướng (redirect) khi tải file.'));
            return;
          }
          res.resume();
          downloadFileWithRedirects(res.headers.location, destPath, tool, onProgress, maxRedirects - 1)
            .then(resolve)
            .catch(reject);
          return;
        }

        if (res.statusCode !== 200) {
          res.resume();
          reject(new Error(`Tải thất bại với mã HTTP ${res.statusCode}`));
          return;
        }

        const totalBytes = parseInt(res.headers['content-length'] || '0', 10);
        let downloaded = 0;

        const fileStream = fs.createWriteStream(destPath);
        res.on('data', (chunk: Buffer) => {
          downloaded += chunk.length;
          if (totalBytes > 0) {
            const percent = Math.min(95, Math.round((downloaded / totalBytes) * 95));
            onProgress({
              tool,
              percent,
              status: `Đang tải (${(downloaded / 1024 / 1024).toFixed(1)} MB / ${(totalBytes / 1024 / 1024).toFixed(1)} MB)...`,
            });
          } else {
            onProgress({
              tool,
              percent: 50,
              status: `Đang tải (${(downloaded / 1024 / 1024).toFixed(1)} MB)...`,
            });
          }
        });

        res.pipe(fileStream);
        fileStream.on('finish', () => {
          fileStream.close(() => resolve());
        });
        fileStream.on('error', (err) => {
          fs.unlink(destPath, () => reject(err));
        });
      }
    );

    req.on('error', reject);
  });
}

function fetchJson<T>(url: string): Promise<T> {
  return new Promise((resolve, reject) => {
    https
      .get(
        url,
        {
          headers: {
            'User-Agent': 'APK-Runner-PC/1.0.0',
            Accept: 'application/vnd.github+json',
          },
        },
        (res) => {
          if (res.statusCode !== 200) {
            res.resume();
            reject(new Error(`GitHub API trả về HTTP ${res.statusCode}`));
            return;
          }
          let body = '';
          res.on('data', (chunk) => (body += chunk));
          res.on('end', () => {
            try {
              resolve(JSON.parse(body) as T);
            } catch (err) {
              reject(err);
            }
          });
        }
      )
      .on('error', reject);
  });
}

export async function installAdbTool(
  toolsDir: string,
  onProgress: ProgressCb
): Promise<{ success: boolean; path?: string; message: string }> {
  const platformKey =
    process.platform === 'win32'
      ? 'windows'
      : process.platform === 'darwin'
        ? 'darwin'
        : 'linux';
  const url = `https://dl.google.com/android/repository/platform-tools-latest-${platformKey}.zip`;
  const zipPath = path.join(toolsDir, `platform-tools-${platformKey}.zip`);

  try {
    fs.mkdirSync(toolsDir, { recursive: true });
    onProgress({ tool: 'adb', percent: 5, status: 'Đang kết nối máy chủ Google Android...' });
    await downloadFileWithRedirects(url, zipPath, 'adb', onProgress);

    onProgress({ tool: 'adb', percent: 96, status: 'Đang giải nén platform-tools...' });
    const zip = new AdmZip(zipPath);
    zip.extractAllTo(toolsDir, true);
    fs.unlinkSync(zipPath);

    const adbBin = path.join(
      toolsDir,
      'platform-tools',
      process.platform === 'win32' ? 'adb.exe' : 'adb'
    );
    if (process.platform !== 'win32' && fs.existsSync(adbBin)) {
      fs.chmodSync(adbBin, 0o755);
    }

    onProgress({ tool: 'adb', percent: 100, status: 'Đã cài đặt ADB thành công!' });
    return { success: true, path: adbBin, message: `Đã cài đặt ADB tại ${adbBin}` };
  } catch (err) {
    return { success: false, message: `Lỗi tải ADB: ${(err as Error).message}` };
  }
}

interface GithubRelease {
  tag_name: string;
  assets: Array<{ name: string; browser_download_url: string }>;
}

export async function installScrcpyTool(
  toolsDir: string,
  onProgress: ProgressCb
): Promise<{ success: boolean; path?: string; message: string }> {
  if (process.platform !== 'win32') {
    return {
      success: false,
      message: 'Tải scrcpy tự động hỗ trợ trực tiếp trên Windows 64-bit. Trên Linux/macOS hãy cài bằng apt hoặc brew.',
    };
  }

  try {
    fs.mkdirSync(toolsDir, { recursive: true });
    onProgress({ tool: 'scrcpy', percent: 5, status: 'Đang tìm phiên bản scrcpy mới nhất trên GitHub...' });

    const release = await fetchJson<GithubRelease>(
      'https://api.github.com/repos/Genymobile/scrcpy/releases/latest'
    );
    const asset = release.assets.find(
      (a) => a.name.toLowerCase().includes('win64') && a.name.toLowerCase().endsWith('.zip')
    );
    if (!asset) {
      return { success: false, message: 'Không tìm thấy gói scrcpy-win64.zip trên GitHub Releases.' };
    }

    const zipPath = path.join(toolsDir, asset.name);
    await downloadFileWithRedirects(asset.browser_download_url, zipPath, 'scrcpy', onProgress);

    onProgress({ tool: 'scrcpy', percent: 96, status: 'Đang giải nén scrcpy...' });
    const scrcpyDir = path.join(toolsDir, 'scrcpy');
    fs.mkdirSync(scrcpyDir, { recursive: true });
    const zip = new AdmZip(zipPath);
    zip.extractAllTo(scrcpyDir, true);
    fs.unlinkSync(zipPath);

    onProgress({ tool: 'scrcpy', percent: 100, status: `Đã cài đặt scrcpy ${release.tag_name}!` });
    return {
      success: true,
      path: scrcpyDir,
      message: `Đã cài đặt scrcpy ${release.tag_name} thành công.`,
    };
  } catch (err) {
    return { success: false, message: `Lỗi tải scrcpy: ${(err as Error).message}` };
  }
}
