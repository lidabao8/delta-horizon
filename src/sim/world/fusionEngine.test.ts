import { describe, expect, it } from 'vitest';
import { G0_MS2 } from '../constants';
import { PartSchema, type PartDef } from '../data/partSchema';
import type { Assembly, StackPart } from '../vessel/assemble';
import {
  fusionPowerW,
  ignitionCost,
  radiatorThrottleLimit,
  standbyFlowKgS,
  thrustShare,
} from './fusionEngine';

const FUSION_DRIVE: PartDef = PartSchema.parse({
  id: 'fusion-drive',
  name: 'Fusion Drive',
  dryMassKg: 8000,
  diameterM: 2,
  heightM: 3,
  crashToleranceMS: 8,
  costFunds: 60000,
  drag: { topCd: 0.9375, bottomCd: 1.5625 },
  engine: {
    thrustVacN: 6000,
    ispVacS: 20000,
    ispSlS: 1000,
    gimbalDeg: 1,
    fusion: {
      helium3: { thrustVacN: 4000, ispVacS: 50000, ispSlS: 2500 },
      ignitionKg: 25,
      ignitionJ: 1_000_000,
      spoolS: 30,
      standbyFraction: 0.04,
      powerW: 30_000,
      wasteW: 6_000_000,
    },
    heatFraction: 0.00001,
    burnWarp: true,
  },
});

const FUSION_TORCH: PartDef = PartSchema.parse({
  id: 'fusion-torch',
  name: 'Fusion Torch',
  dryMassKg: 25000,
  diameterM: 3.5,
  heightM: 5,
  crashToleranceMS: 8,
  costFunds: 150000,
  drag: { topCd: 0.9375, bottomCd: 1.5625 },
  engine: {
    thrustVacN: 60000,
    ispVacS: 12000,
    ispSlS: 600,
    gimbalDeg: 1,
    fusion: {
      helium3: { thrustVacN: 45000, ispVacS: 30000, ispSlS: 1500 },
      ignitionKg: 100,
      ignitionJ: 4_000_000,
      spoolS: 45,
      standbyFraction: 0.04,
      powerW: 100_000,
      wasteW: 30_000_000,
    },
    heatFraction: 0.00001,
    burnWarp: true,
  },
});

const ION_ENGINE: PartDef = PartSchema.parse({
  id: 'engine-ion',
  name: 'Ion Engine',
  dryMassKg: 250,
  diameterM: 0.75,
  heightM: 0.75,
  crashToleranceMS: 8,
  costFunds: 9000,
  drag: { topCd: 0.9375, bottomCd: 1.5625 },
  engine: {
    thrustVacN: 1500,
    ispVacS: 4000,
    ispSlS: 150,
    drawW: 1000,
    burnWarp: true,
  },
});

const makeRadiator = (rejectW: number, overlay = false): PartDef =>
  PartSchema.parse({
    id: `rad-${rejectW}-${overlay ? 'ov' : 'side'}`,
    name: 'Test Radiator',
    dryMassKg: 200,
    diameterM: 1,
    heightM: 2,
    crashToleranceMS: 8,
    costFunds: 5000,
    drag: { topCd: 0.5, bottomCd: 0.5 },
    ...(overlay ? { overlay: true } : { sideMount: true }),
    radiator: { rejectW },
  });

const makePart = (instanceId: string, def: PartDef, column = 0): StackPart => ({
  instanceId,
  def,
  diameterM: def.diameterM,
  heightM: def.heightM,
  dryMassKg: def.dryMassKg,
  propellantCapacityKg: 0,
  thrustLimit: 1,
  parentId: null,
  stage: null,
  crossfeed: false,
  bottomM: 0,
  centreM: def.heightM / 2,
  acrossM: 0,
  column,
});

const makeAssembly = (parts: readonly StackPart[], overlays?: readonly StackPart[]): Assembly => ({
  core: parts.filter((p) => p.column === 0),
  allParts: parts,
  columns: [parts.filter((p) => p.column === 0)],
  sideParts: parts.filter((p) => p.column === -1),
  heightM: 5,
  maxDiameterM: 3.5,
  lowestM: 0,
  ...(overlays ? { overlays } : {}),
});

describe('ignitionCost', () => {
  it('returns ignition fuel and energy for fusion engines', () => {
    expect(ignitionCost(FUSION_DRIVE)).toEqual({ fuelKg: 25, energyJ: 1_000_000 });
    expect(ignitionCost(FUSION_TORCH)).toEqual({ fuelKg: 100, energyJ: 4_000_000 });
  });

  it('returns zero cost for non-fusion parts', () => {
    expect(ignitionCost(ION_ENGINE)).toEqual({ fuelKg: 0, energyJ: 0 });
    expect(ignitionCost(makeRadiator(1_000_000))).toEqual({ fuelKg: 0, energyJ: 0 });
  });
});

describe('thrustShare', () => {
  it('ramps linearly from 0 to 1 over spoolS', () => {
    expect(thrustShare(100, 100, FUSION_DRIVE)).toBe(0);
    expect(thrustShare(100, 115, FUSION_DRIVE)).toBeCloseTo(0.5);
    expect(thrustShare(100, 130, FUSION_DRIVE)).toBe(1);
    expect(thrustShare(100, 200, FUSION_DRIVE)).toBe(1);
  });

  it('clamps to 0 before ignition time and when unlit', () => {
    expect(thrustShare(100, 90, FUSION_DRIVE)).toBe(0);
    expect(thrustShare(null, 150, FUSION_DRIVE)).toBe(0);
    expect(thrustShare(undefined, 150, FUSION_DRIVE)).toBe(0);
  });

  it('uses each fusion engine spool time', () => {
    expect(thrustShare(10, 25, FUSION_TORCH)).toBeCloseTo(1 / 3);
    expect(thrustShare(10, 55, FUSION_TORCH)).toBe(1);
  });

  it('returns 1 immediately for non-fusion engines', () => {
    expect(thrustShare(100, 100, ION_ENGINE)).toBe(1);
    expect(thrustShare(null, 100, ION_ENGINE)).toBe(1);
  });
});

describe('standbyFlowKgS', () => {
  it('computes standbyFraction * thrustVacN / (ispS * g0)', () => {
    const expectedDrive = (0.04 * 6000) / (20000 * G0_MS2);
    expect(standbyFlowKgS(FUSION_DRIVE, 20000)).toBeCloseTo(expectedDrive);
    expect(standbyFlowKgS(FUSION_DRIVE)).toBeCloseTo(expectedDrive);

    const expectedTorch = (0.04 * 60000) / (12000 * G0_MS2);
    expect(standbyFlowKgS(FUSION_TORCH, 12000)).toBeCloseTo(expectedTorch);
  });

  it('uses the supplied ispS and optional helium-3 engine stats', () => {
    expect(standbyFlowKgS(FUSION_DRIVE, 10000)).toBeCloseTo((0.04 * 6000) / (10000 * G0_MS2));
    expect(standbyFlowKgS(FUSION_DRIVE, undefined, 'helium3')).toBeCloseTo(
      (0.04 * 4000) / (50000 * G0_MS2),
    );
    expect(standbyFlowKgS(FUSION_TORCH, 30000, 'helium3')).toBeCloseTo(
      (0.04 * 45000) / (30000 * G0_MS2),
    );
  });

  it('returns 0 for non-fusion parts or non-positive Isp', () => {
    expect(standbyFlowKgS(ION_ENGINE, 4000)).toBe(0);
    expect(standbyFlowKgS(FUSION_DRIVE, 0)).toBe(0);
    expect(standbyFlowKgS(FUSION_DRIVE, -100)).toBe(0);
  });
});

describe('fusionPowerW', () => {
  it('sums powerW only for lit fusion engines on the assembly', () => {
    const assembly = makeAssembly([
      makePart('drive-1', FUSION_DRIVE),
      makePart('torch-1', FUSION_TORCH),
      makePart('ion-1', ION_ENGINE),
    ]);

    expect(fusionPowerW(assembly, [])).toBe(0);
    expect(fusionPowerW(assembly, ['drive-1'])).toBe(30_000);
    expect(fusionPowerW(assembly, new Set(['drive-1', 'torch-1']))).toBe(130_000);
    expect(fusionPowerW(assembly, ['ion-1', 'missing-engine'])).toBe(0);
  });
});

describe('radiatorThrottleLimit', () => {
  it('returns 1 when no fusion engines are present', () => {
    const assembly = makeAssembly([makePart('ion-1', ION_ENGINE)]);
    expect(radiatorThrottleLimit(assembly)).toBe(1);
  });

  it('returns 0 when fusion engines have no radiators', () => {
    const assembly = makeAssembly([makePart('drive-1', FUSION_DRIVE)]);
    expect(radiatorThrottleLimit(assembly)).toBe(0);
  });

  it('returns the fraction of wasteW that radiators can reject, capped at 1', () => {
    const half = makeAssembly([
      makePart('drive-1', FUSION_DRIVE),
      makePart('rad-1', makeRadiator(3_000_000), -1),
    ]);
    expect(radiatorThrottleLimit(half)).toBeCloseTo(0.5);

    const excess = makeAssembly([
      makePart('drive-1', FUSION_DRIVE),
      makePart('rad-1', makeRadiator(10_000_000), -1),
    ]);
    expect(radiatorThrottleLimit(excess)).toBe(1);
  });

  it('counts multiple engines, side radiators and overlay radiators', () => {
    const assembly = makeAssembly(
      [
        makePart('drive-1', FUSION_DRIVE),
        makePart('torch-1', FUSION_TORCH),
        makePart('rad-side', makeRadiator(12_000_000), -1),
      ],
      [makePart('rad-ov', makeRadiator(6_000_000, true), -1)],
    );
    // Total wasteW = 6 MW + 30 MW = 36 MW; total rejectW = 12 MW + 6 MW = 18 MW.
    expect(radiatorThrottleLimit(assembly)).toBeCloseTo(0.5);
  });

  it('can evaluate only currently lit engines when litEngineIds is passed', () => {
    const assembly = makeAssembly([
      makePart('drive-1', FUSION_DRIVE),
      makePart('torch-1', FUSION_TORCH),
      makePart('rad-1', makeRadiator(6_000_000), -1),
    ]);
    expect(radiatorThrottleLimit(assembly, ['drive-1'])).toBe(1);
    expect(radiatorThrottleLimit(assembly, ['torch-1'])).toBeCloseTo(0.2);
    expect(radiatorThrottleLimit(assembly, [])).toBe(1);
  });
});
