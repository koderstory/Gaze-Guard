export interface Region { x: number; y: number; width: number; height: number }
export interface LocatedPerson { body: Region; head: Region | null; femaleScore: number | null }

export function clampRegion(r: Region, width: number, height: number): Region {
  const x = Math.max(0, Math.min(width, r.x));
  const y = Math.max(0, Math.min(height, r.y));
  return { x, y, width: Math.max(0, Math.min(width, r.x + r.width) - x),
    height: Math.max(0, Math.min(height, r.y + r.height) - y) };
}

/** Subtract only this person's head, never punch a hole through other body masks. */
export function subtractHead(body: Region, head: Region | null): Region[] {
  if (!head) return [body];
  const left = Math.max(body.x, head.x), top = Math.max(body.y, head.y);
  const right = Math.min(body.x + body.width, head.x + head.width);
  const bottom = Math.min(body.y + body.height, head.y + head.height);
  if (right <= left || bottom <= top) return [body];
  return [
    { x: body.x, y: body.y, width: body.width, height: top - body.y },
    { x: body.x, y: bottom, width: body.width, height: body.y + body.height - bottom },
    { x: body.x, y: top, width: left - body.x, height: bottom - top },
    { x: right, y: top, width: body.x + body.width - right, height: bottom - top },
  ].filter(r => r.width > 0 && r.height > 0);
}

export function protectionRegions(people: LocatedPerson[], confidence: number, width: number, height: number): Region[] {
  return people.filter(p => p.femaleScore !== null && p.femaleScore >= confidence)
    .flatMap(p => subtractHead(clampRegion(p.body, width, height),
      p.head ? clampRegion(p.head, width, height) : null))
    .filter(r => r.width > 0 && r.height > 0);
}
