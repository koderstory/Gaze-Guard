// Shipped detection thresholds. Kept in their own module so the offline harness and the detector cannot drift,
// and so importing them under Node does not pull the browser bundle.
/** BlazeFace box score below this is noise (balls, marbles, logos). */
export const MIN_FACE_SCORE = 0.6;
/** faceres margin (0..1 from 50/50) required to cover; tuned on user-reported YouTube samples. */
export const FEMALE_MIN_MARGIN = 0.15;
export const MALE_MIN_MARGIN = 0.02;
// Female-first: a face is called female when its most female-leaning crop reaches this probability (0.5 is a
// coin flip). A wrong "male" leaves a woman visible, which is the failure that matters; a borderline man under a
// cover is the cheaper mistake. Measured: 0.62 catches the headscarf and sunglasses portrait at p=0.56, while
// unambiguous male portraits sit at p>=0.65.
export const FEMALE_LEANING_MAX_PROBABILITY = 0.62;
