export type CountdownPulse = { active: boolean; entryId: number | null; seconds: number; remainingMs: number; phase: string; volume?: number; revision?:number };
export type CountdownSound = { sync(pulse: CountdownPulse): void; stop(): void; dispose(): void };
export function installCountdownSound(): CountdownSound;
