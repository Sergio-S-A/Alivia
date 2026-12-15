export const PUBLIC_CODE_REGEX: RegExp;
export function formatSequentialPublicCode(
  kind: 'request' | 'dispatch',
  seqNum: number | bigint,
  minWidth?: number,
): string;
export function publicTrackingCode(kind: 'request' | 'dispatch', entityId: string): string;
