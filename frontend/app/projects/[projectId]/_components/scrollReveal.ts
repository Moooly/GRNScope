/** Track one-time visual states per project visit (kept lightweight with zero DOM observers). */
const played = new Set<string>();
export const hasPlayed = (key: string) => played.has(key);
export const markPlayed = (key: string) => { played.add(key); };
