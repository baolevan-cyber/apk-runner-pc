import AdmZip from 'adm-zip';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { ApkInfo } from '../shared/types';

// Android Binary XML (AXML) chunk types
const RES_STRING_POOL_TYPE = 0x0001;
const RES_XML_TYPE = 0x0003;
const RES_XML_START_ELEMENT_TYPE = 0x0102;
const RES_XML_END_ELEMENT_TYPE = 0x0103;
const RES_XML_RESOURCE_MAP_TYPE = 0x0180;

// Typed value types
const TYPE_STRING = 0x03;
const TYPE_INT_DEC = 0x10;
const TYPE_INT_HEX = 0x11;
const TYPE_INT_BOOLEAN = 0x12;

interface ParsedManifest {
  packageName: string;
  appLabel: string;
  versionName: string;
  versionCode: number | null;
  minSdkVersion: number | null;
  targetSdkVersion: number | null;
  permissions: string[];
  activities: string[];
  launchableActivity: string | null;
}

function readUtf8Length(buf: Buffer, offset: number): { length: number; bytesRead: number } {
  const first = buf.readUInt8(offset);
  if ((first & 0x80) !== 0) {
    const second = buf.readUInt8(offset + 1);
    return { length: ((first & 0x7f) << 8) | second, bytesRead: 2 };
  }
  return { length: first, bytesRead: 1 };
}

function readUtf16Length(buf: Buffer, offset: number): { length: number; bytesRead: number } {
  const first = buf.readUInt16LE(offset);
  if ((first & 0x8000) !== 0) {
    const second = buf.readUInt16LE(offset + 2);
    return { length: ((first & 0x7fff) << 16) | second, bytesRead: 4 };
  }
  return { length: first, bytesRead: 2 };
}

function parseStringPool(buf: Buffer, chunkOffset: number): string[] {
  const stringCount = buf.readUInt32LE(chunkOffset + 8);
  const flags = buf.readUInt32LE(chunkOffset + 16);
  const stringsStart = buf.readUInt32LE(chunkOffset + 20);
  const isUtf8 = (flags & (1 << 8)) !== 0;

  const offsetsBase = chunkOffset + 28;
  const dataBase = chunkOffset + stringsStart;
  const strings: string[] = [];

  for (let i = 0; i < stringCount; i++) {
    const strRelOffset = buf.readUInt32LE(offsetsBase + i * 4);
    let pos = dataBase + strRelOffset;
    if (pos >= buf.length) {
      strings.push('');
      continue;
    }

    if (isUtf8) {
      const charLen = readUtf8Length(buf, pos);
      pos += charLen.bytesRead;
      const byteLen = readUtf8Length(buf, pos);
      pos += byteLen.bytesRead;
      const end = Math.min(pos + byteLen.length, buf.length);
      strings.push(buf.subarray(pos, end).toString('utf8'));
    } else {
      const charLen = readUtf16Length(buf, pos);
      pos += charLen.bytesRead;
      const end = Math.min(pos + charLen.length * 2, buf.length);
      strings.push(buf.subarray(pos, end).toString('utf16le'));
    }
  }

  return strings;
}

export function parseBinaryManifest(buf: Buffer): ParsedManifest {
  const result: ParsedManifest = {
    packageName: '',
    appLabel: '',
    versionName: '',
    versionCode: null,
    minSdkVersion: null,
    targetSdkVersion: null,
    permissions: [],
    activities: [],
    launchableActivity: null,
  };

  if (buf.length < 8) {
    return result;
  }

  const rootType = buf.readUInt16LE(0);
  if (rootType !== RES_XML_TYPE) {
    return result;
  }

  let offset = buf.readUInt16LE(2); // header size (usually 8)
  let strings: string[] = [];
  let resourceIds: number[] = [];

  let currentActivity: string | null = null;
  let inIntentFilter = false;
  let hasMainAction = false;
  let hasLauncherCategory = false;

  const getStr = (idx: number): string => {
    if (idx < 0 || idx >= strings.length) return '';
    return strings[idx];
  };

  while (offset + 8 <= buf.length) {
    const chunkType = buf.readUInt16LE(offset);
    const headerSize = buf.readUInt16LE(offset + 2);
    const chunkSize = buf.readUInt32LE(offset + 4);

    if (chunkSize < 8 || offset + chunkSize > buf.length) {
      break;
    }

    if (chunkType === RES_STRING_POOL_TYPE) {
      strings = parseStringPool(buf, offset);
    } else if (chunkType === RES_XML_RESOURCE_MAP_TYPE) {
      const count = Math.floor((chunkSize - headerSize) / 4);
      resourceIds = [];
      for (let i = 0; i < count; i++) {
        resourceIds.push(buf.readUInt32LE(offset + headerSize + i * 4));
      }
    } else if (chunkType === RES_XML_START_ELEMENT_TYPE) {
      const nameIdx = buf.readInt32LE(offset + 20);
      const attrStart = buf.readUInt16LE(offset + 24);
      const attrSize = buf.readUInt16LE(offset + 26);
      const attrCount = buf.readUInt16LE(offset + 28);
      const tagName = getStr(nameIdx);

      const attrs: Record<string, { str: string; intVal: number | null; rawType: number }> = {};
      const attrBase = offset + 16 + attrStart;

      for (let i = 0; i < attrCount; i++) {
        const aOff = attrBase + i * attrSize;
        if (aOff + 20 > buf.length) break;

        const attrNameIdx = buf.readInt32LE(aOff + 4);
        const attrRawValueIdx = buf.readInt32LE(aOff + 8);
        const valueType = buf.readUInt8(aOff + 15);
        const valueData = buf.readInt32LE(aOff + 16);

        const attrName = getStr(attrNameIdx) || `res_${resourceIds[attrNameIdx]?.toString(16) ?? i}`;
        let strVal = '';
        let intVal: number | null = null;

        if (valueType === TYPE_STRING) {
          strVal = getStr(valueData);
        } else if (attrRawValueIdx >= 0 && attrRawValueIdx < strings.length) {
          strVal = getStr(attrRawValueIdx);
        }

        if (valueType === TYPE_INT_DEC || valueType === TYPE_INT_HEX || valueType === TYPE_INT_BOOLEAN) {
          intVal = valueData;
          if (!strVal) strVal = String(valueData);
        }

        attrs[attrName] = { str: strVal, intVal, rawType: valueType };
      }

      if (tagName === 'manifest') {
        if (attrs.package?.str) result.packageName = attrs.package.str;
        if (attrs.versionName?.str) result.versionName = attrs.versionName.str;
        if (attrs.versionCode?.intVal !== null && attrs.versionCode?.intVal !== undefined) {
          result.versionCode = attrs.versionCode.intVal;
        }
      } else if (tagName === 'uses-sdk') {
        if (attrs.minSdkVersion?.intVal !== null && attrs.minSdkVersion?.intVal !== undefined) {
          result.minSdkVersion = attrs.minSdkVersion.intVal;
        }
        if (attrs.targetSdkVersion?.intVal !== null && attrs.targetSdkVersion?.intVal !== undefined) {
          result.targetSdkVersion = attrs.targetSdkVersion.intVal;
        }
      } else if (tagName === 'uses-permission' || tagName === 'uses-permission-sdk-23') {
        const perm = attrs.name?.str;
        if (perm && !result.permissions.includes(perm)) {
          result.permissions.push(perm);
        }
      } else if (tagName === 'application') {
        if (attrs.label?.rawType === TYPE_STRING && attrs.label.str) {
          result.appLabel = attrs.label.str;
        }
      } else if (tagName === 'activity' || tagName === 'activity-alias') {
        const actName = attrs.name?.str || '';
        currentActivity = actName;
        if (actName && !result.activities.includes(actName)) {
          result.activities.push(actName);
        }
      } else if (tagName === 'intent-filter' && currentActivity) {
        inIntentFilter = true;
        hasMainAction = false;
        hasLauncherCategory = false;
      } else if (tagName === 'action' && inIntentFilter) {
        if (attrs.name?.str === 'android.intent.action.MAIN') {
          hasMainAction = true;
        }
      } else if (tagName === 'category' && inIntentFilter) {
        if (attrs.name?.str === 'android.intent.category.LAUNCHER') {
          hasLauncherCategory = true;
        }
      }
    } else if (chunkType === RES_XML_END_ELEMENT_TYPE) {
      const nameIdx = buf.readInt32LE(offset + 20);
      const tagName = getStr(nameIdx);
      if (tagName === 'intent-filter') {
        if (inIntentFilter && hasMainAction && hasLauncherCategory && currentActivity && !result.launchableActivity) {
          result.launchableActivity = currentActivity;
        }
        inIntentFilter = false;
        hasMainAction = false;
        hasLauncherCategory = false;
      } else if (tagName === 'activity' || tagName === 'activity-alias') {
        currentActivity = null;
      }
    }

    offset += chunkSize;
  }

  return result;
}

function extractBestIconDataUrl(zip: AdmZip): string | null {
  const entries = zip.getEntries();
  const candidates = entries
    .filter((entry) => {
      if (entry.isDirectory) return false;
      const lower = entry.entryName.toLowerCase();
      const isImage = lower.endsWith('.png') || lower.endsWith('.webp');
      const looksLikeIcon =
        lower.includes('ic_launcher') ||
        lower.includes('app_icon') ||
        lower.includes('icon');
      return isImage && looksLikeIcon && !lower.includes('round_background') && !lower.includes('monochrome');
    })
    .sort((a, b) => {
      const score = (name: string): number => {
        const lower = name.toLowerCase();
        let s = 0;
        if (lower.includes('ic_launcher.')) s += 50;
        if (lower.includes('xxxhdpi')) s += 40;
        else if (lower.includes('xxhdpi')) s += 35;
        else if (lower.includes('xhdpi')) s += 30;
        else if (lower.includes('hdpi')) s += 20;
        else if (lower.includes('mdpi')) s += 10;
        if (lower.endsWith('.png')) s += 5;
        return s;
      };
      return score(b.entryName) - score(a.entryName);
    });

  if (candidates.length === 0) return null;

  try {
    const best = candidates[0];
    const data = best.getData();
    const mime = best.entryName.toLowerCase().endsWith('.webp') ? 'image/webp' : 'image/png';
    return `data:${mime};base64,${data.toString('base64')}`;
  } catch {
    return null;
  }
}

export async function inspectApkFile(apkPath: string): Promise<ApkInfo> {
  if (!fs.existsSync(apkPath)) {
    throw new Error(`Không tìm thấy file APK: ${apkPath}`);
  }

  const stat = fs.statSync(apkPath);
  const fileBuffer = fs.readFileSync(apkPath);
  const sha256 = crypto.createHash('sha256').update(fileBuffer).digest('hex');

  const zip = new AdmZip(fileBuffer);
  const manifestEntry = zip.getEntry('AndroidManifest.xml');
  if (!manifestEntry) {
    throw new Error('File không hợp lệ: không tìm thấy AndroidManifest.xml bên trong APK.');
  }

  const manifestData = manifestEntry.getData();
  const parsed = parseBinaryManifest(manifestData);

  // Extract native ABI folders (lib/<abi>/*.so)
  const abiSet = new Set<string>();
  for (const entry of zip.getEntries()) {
    const match = /^lib\/([^/]+)\/.+\.so$/i.exec(entry.entryName);
    if (match) {
      abiSet.add(match[1]);
    }
  }
  const abis = Array.from(abiSet).sort();

  let compatibilityNote = 'Tương thích tốt với mọi máy ảo Android (không chứa thư viện native C/C++).';
  if (abis.length > 0) {
    const hasX86 = abis.includes('x86_64') || abis.includes('x86');
    if (hasX86) {
      compatibilityNote = `Hỗ trợ trực tiếp CPU PC (${abis.join(', ')}) — chạy rất nhanh trên Android Emulator & WSA.`;
    } else {
      compatibilityNote = `Chỉ chứa mã ARM (${abis.join(', ')}) — cần Android Emulator Android 11+ (hỗ trợ ARM translation) hoặc WSA.`;
    }
  }

  const fileName = path.basename(apkPath);
  const appLabel = parsed.appLabel || parsed.packageName || fileName.replace(/\.apk$/i, '');

  return {
    filePath: apkPath,
    fileName,
    fileSize: stat.size,
    sha256,
    packageName: parsed.packageName || 'unknown.package',
    appLabel,
    versionName: parsed.versionName || '1.0',
    versionCode: parsed.versionCode,
    minSdkVersion: parsed.minSdkVersion,
    targetSdkVersion: parsed.targetSdkVersion,
    permissions: parsed.permissions,
    activities: parsed.activities,
    launchableActivity: parsed.launchableActivity,
    abis,
    iconDataUrl: extractBestIconDataUrl(zip),
    compatibilityNote,
  };
}
