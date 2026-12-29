export type MediaSyncInput={entryId:number|null;revision:number;targetMs:number;currentMs:number;nowMs:number;playing:boolean;canSeek:boolean;buffering?:boolean};
export type MediaSyncDecision={seekMs:number|null;rate:number;limited:boolean;reason:string|null};
export function createMediaSynchronizer():{reset():void;sample(input:MediaSyncInput):MediaSyncDecision};
export function installMediaSync():{createMediaSynchronizer:typeof createMediaSynchronizer};
export function createMissingMediaRecovery():{reset():void;sample(input:{entryId:number|null;missing:boolean;nowMs:number}):boolean};
