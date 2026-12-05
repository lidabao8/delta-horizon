import { describe, expect, it } from 'vitest';
import { emptyRecords, withFastestTrip } from '../sim/world/records';
import { formatClock } from './format';
import { recordRows } from './recordsScreen';

describe('recordRows (fastest trips)', () => {
  it('shows fastest-trip rows formatted with formatClock', () => {
    const records = withFastestTrip(withFastestTrip(emptyRecords(), 'tempest', 90_060), 'titanus', 172_800);
    const rows = recordRows(records, (id) => id.charAt(0).toUpperCase() + id.slice(1));
    expect(rows).toContainEqual({ label: 'Fastest trip to Tempest', value: formatClock(90_060) });
    expect(rows).toContainEqual({ label: 'Fastest trip to Titanus', value: formatClock(172_800) });
  });

  it('omits fastest-trip rows when none have been set', () => {
    const rows = recordRows(emptyRecords(), (id) => id);
    expect(rows.some((row) => row.label.startsWith('Fastest trip to'))).toBe(false);
  });
});
