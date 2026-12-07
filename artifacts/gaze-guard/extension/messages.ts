import type { ProtectionSettings } from '../src/shared/settings';
export interface ImageRequest {
  type: 'analyze';
  source: string;
  settings?: ProtectionSettings;
}
export interface ImageReply {
  ok: boolean;
  protected?: boolean;
  dataUrl?: string;
  count?: number;
  error?: string;
}
