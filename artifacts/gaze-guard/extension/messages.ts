import type { ProtectionSettings } from '../src/shared/settings';
export type ImageClassification = 'no_human' | 'male_inside' | 'female_inside' | 'uncertain';
export interface ImageRequest {
  type: 'analyze';
  source: string;
  settings?: ProtectionSettings;
}
export interface ImageReply {
  ok: boolean;
  protected?: boolean;
  classification?: ImageClassification;
  elapsedMs?: number;
  backend?: string;
  dataUrl?: string;
  count?: number;
  error?: string;
}
