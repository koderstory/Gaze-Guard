// Shipped detection thresholds. Kept in their own module so the offline harness and the detector cannot drift,
// and so importing them under Node does not pull the browser bundle.
/** BlazeFace box score below this is noise (balls, marbles, logos). */
export const MIN_FACE_SCORE = 0.6;
/** faceres margin (0..1 from 50/50) required to cover; tuned on user-reported YouTube samples. */
export const FEMALE_MIN_MARGIN = 0.15;
export const MALE_MIN_MARGIN = 0.02;
