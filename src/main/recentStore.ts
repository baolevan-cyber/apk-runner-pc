import fs from 'fs';
import path from 'path';
import type { ApkInfo, RecentApkEntry } from '../shared/types';

export class RecentApkStore {
  private storePath: string;
  private maxItems = 12;

  constructor(userDataDir: string) {
    this.storePath = path.join(userDataDir, 'recent-apks.json');
  }

  list(): RecentApkEntry[] {
    try {
      if (!fs.existsSync(this.storePath)) return [];
      const raw = fs.readFileSync(this.storePath, 'utf8');
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  record(info: ApkInfo): RecentApkEntry[] {
    const existing = this.list().filter((item) => item.filePath !== info.filePath);
    const entry: RecentApkEntry = {
      filePath: info.filePath,
      fileName: info.fileName,
      packageName: info.packageName,
      appLabel: info.appLabel,
      versionName: info.versionName,
      iconDataUrl: info.iconDataUrl,
      lastUsedAt: new Date().toISOString(),
    };
    const next = [entry, ...existing].slice(0, this.maxItems);
    try {
      fs.mkdirSync(path.dirname(this.storePath), { recursive: true });
      fs.writeFileSync(this.storePath, JSON.stringify(next, null, 2), 'utf8');
    } catch {
      // Ignore write error
    }
    return next;
  }
}
