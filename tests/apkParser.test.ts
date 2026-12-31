import fs from 'fs';
import os from 'os';
import path from 'path';
import AdmZip from 'adm-zip';
import { describe, expect, it } from 'vitest';
import { inspectApkFile, parseBinaryManifest } from '../src/main/apkParser';

const SAMPLE_APK = '/home/antigravity/upload/UniLand-ThucDia-v1.0.0.apk';

describe('APK Offline Parser & Inspector', () => {
  it('throws a clear error when APK file does not exist', async () => {
    await expect(inspectApkFile('/tmp/non-existent-file-12345.apk')).rejects.toThrow(
      /Không tìm thấy file APK/
    );
  });

  it('throws when zip archive does not contain AndroidManifest.xml', async () => {
    const tmpApk = path.join(os.tmpdir(), `invalid-test-${Date.now()}.apk`);
    const zip = new AdmZip();
    zip.addFile('hello.txt', Buffer.from('not an apk'));
    zip.writeZip(tmpApk);

    try {
      await expect(inspectApkFile(tmpApk)).rejects.toThrow(/AndroidManifest\.xml/);
    } finally {
      fs.unlinkSync(tmpApk);
    }
  });

  it('handles truncated binary manifest gracefully', () => {
    const parsed = parseBinaryManifest(Buffer.from([0x01, 0x02, 0x03]));
    expect(parsed.packageName).toBe('');
    expect(parsed.permissions).toEqual([]);
  });

  it('parses the real uploaded UniLand-ThucDia-v1.0.0.apk correctly', async () => {
    if (!fs.existsSync(SAMPLE_APK)) {
      return;
    }
    const info = await inspectApkFile(SAMPLE_APK);
    expect(info.fileName).toBe('UniLand-ThucDia-v1.0.0.apk');
    expect(info.fileSize).toBeGreaterThan(0);
    expect(info.sha256).toHaveLength(64);
    expect(info.packageName).toBeTruthy();
    expect(info.packageName).not.toBe('unknown.package');
    expect(info.compatibilityNote).toBeTruthy();
  });
});
