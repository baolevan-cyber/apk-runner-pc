import type { ElectronApi } from '../../shared/types';

declare global {
  interface Window {
    apkRunner: ElectronApi;
  }
}

export {};
