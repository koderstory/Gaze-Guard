import type { ProtectionSettings } from '../src/shared/settings';
export type ImageClassification =
  | 'no_human'
  | 'human_likely'
  | 'needs_check'
  | 'male_inside'
  | 'female_inside'
  | 'uncertain';
export interface NormalizedRegion {
  x: number;
  y: number;
  width: number;
  height: number;
}
export interface ImageRequest {
  type: 'analyze';
  source: string;
  settings?: ProtectionSettings;
  /** Natural pixel size, when the page knows it, so the image decodes at scan size instead of full resolution. */
  width?: number;
  height?: number;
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
  /** Body-only mask rectangles normalized to 0-1, each with the head cut out. */
  regions?: NormalizedRegion[];
  error?: string;
}
