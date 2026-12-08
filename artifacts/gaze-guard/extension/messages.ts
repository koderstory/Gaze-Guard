import type { ProtectionSettings } from '../src/shared/settings';
export type ImageClassification =
  | 'no_human'
  | 'human_likely'
  | 'needs_check'
  | 'male_inside'
  | 'female_inside'
  | 'uncertain';
export interface ImageRequest {
  type: 'analyze';
  source: string;
  settings?: ProtectionSettings;
}
export interface ImageReply {
  ok: boolean;
  protected?: boolean;
  keepBlurred?: boolean;
  classification?: ImageClassification;
  score?: number;
  skinPercent?: number;
  elapsedMs?: number;
  backend?: string;
  dataUrl?: string;
  count?: number;
  error?: string;
}
