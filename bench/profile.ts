import { Session } from 'node:inspector/promises';

/** Bench support: runs fn under the V8 sampling profiler and prints the functions with the most self time. */
export async function profile(label: string, fn: () => void, top = 30): Promise<void> {
  const session = new Session();
  session.connect();
  await session.post('Profiler.enable');
  await session.post('Profiler.setSamplingInterval', { interval: 100 });
  await session.post('Profiler.start');
  fn();
  const { profile: p } = (await session.post('Profiler.stop')) as { profile: { nodes: { id: number; callFrame: { functionName: string; url: string; lineNumber: number }; hitCount: number }[]; samples: number[] } };
  session.disconnect();
  const self = new Map<string, number>();
  let total = 0;
  for (const node of p.nodes) {
    const key = `${node.callFrame.functionName || '(anon)'} ${node.callFrame.url.replace(/.*delta-horizon\//, '')}:${node.callFrame.lineNumber + 1}`;
    self.set(key, (self.get(key) ?? 0) + node.hitCount);
    total += node.hitCount;
  }
  console.log(`\n== profile: ${label} (${total} samples)`);
  for (const [k, v] of [...self.entries()].sort((a, b) => b[1] - a[1]).slice(0, top)) console.log(`${((100 * v) / total).toFixed(1).padStart(5)}%  ${k}`);
}
