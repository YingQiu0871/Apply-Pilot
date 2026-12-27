// Run a scan's sources side by side. Sources on the same site stay in one lane
// and run one after another, so no site gets more requests at a time than before.

/** "acme.wd3.myworkdayjobs.com" and "other.wd5.myworkdayjobs.com" are one site. */
export function siteOf(url) {
  try { return new URL(url).hostname.toLowerCase().split('.').slice(-2).join('.'); } catch { return String(url || ''); }
}

/** Calls run(item) for every item; the results keep the order of the items. */
export async function inLanes(items, laneOf, run, width = 6) {
  const lanes = new Map();
  items.forEach((item, i) => {
    const key = laneOf(item);
    if (!lanes.has(key)) lanes.set(key, []);
    lanes.get(key).push(i);
  });
  const waiting = [...lanes.values()];
  const results = new Array(items.length);
  const worker = async () => {
    for (let lane = waiting.shift(); lane; lane = waiting.shift()) for (const i of lane) results[i] = await run(items[i]);
  };
  await Promise.all(Array.from({ length: Math.min(width, waiting.length) }, worker));
  return results;
}
