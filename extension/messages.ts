/// <reference types="chrome" />
import type { PageCounts } from '../src/src/shared/counters';
import type { ProtectionSettings } from '../src/src/shared/settings';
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
  elapsedMs?: number;
  backend?: string;
  count?: number;
  /** Body-only mask rectangles normalized to 0-1, each with the head cut out. */
  regions?: NormalizedRegion[];
  error?: string;
}

/** A content script's running tally for its own page; the background stores it per tab. */
export interface CountersRequest {
  type: 'counters';
  counts: PageCounts;
}

export interface HealthReport {
  type: 'health';
  health: import('../src/src/shared/health').DetectorHealth;
}

export type ExtensionRequest = ImageRequest | CountersRequest | HealthReport;
