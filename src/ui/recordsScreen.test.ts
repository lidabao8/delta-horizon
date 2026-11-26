import { describe, expect, it } from 'vitest';
import { emptyRecords, withLanding, withSample } from '../sim/world/records';
import { recordRows } from './recordsScreen';

describe('records (Milestone UX)', () => {
  it('keep the best of each, and only change when something is beaten', () => {
    let records = withSample(emptyRecords(), { bodyId: 'cradle', altitudeM: 80_000, orbitalSpeedMS: 2_300, fromHomeM: 720_000, missionTimeS: 600 });
    const same = withSample(records, { bodyId: 'cradle', altitudeM: 50_000, orbitalSpeedMS: 2_000, fromHomeM: 700_000, missionTimeS: 300 });
    expect(same).toBe(records);
    records = withLanding(withLanding(records, 'lumen'), 'lumen');
    const rows = recordRows(records, (id) => id[0]!.toUpperCase() + id.slice(1));
    expect(rows.find((row) => row.label === 'Highest above Cradle')!.value).toMatch(/80/);
    expect(rows.find((row) => row.label === 'Landings on Lumen')!.value).toBe('2');
  });
});
