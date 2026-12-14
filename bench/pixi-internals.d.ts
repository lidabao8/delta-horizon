// Bench support: Pixi's internal modules used to build triangles the way its renderer does.
declare module '*/buildContextBatches.mjs' {
  export function buildContextBatches(context: unknown, gpuContext: unknown): void;
}
declare module '*/GraphicsContextSystem.mjs' {
  export class GpuGraphicsContext {
    geometryData: { vertices: number[]; uvs: number[]; indices: number[] };
    reset(): void;
  }
}
