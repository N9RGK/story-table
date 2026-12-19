// The testkit switched off (TESTKIT=0 npm run build): same functions as index.ts, doing nothing, so none
// of the robot or telemetry code is in the game at all.
import type { GmSession, KidSession } from '../net/session';
import type { Pilot } from '../play/pilot';
export const ENABLED = false;
export function boot(_a: unknown) { return false; }
export function attachGm(_s: GmSession): HTMLElement[] { return []; }
export function attachKid(_s: KidSession, _watch: boolean): { pilot?: Pilot; autoPick: boolean } { return { autoPick: false }; }
export function kidLeftTable(_userLeft = false) {}
export function robotButton(_t: unknown, _look: 'side' | 'ghost'): HTMLElement[] { return []; }
export function advancedPanel(): HTMLElement[] { return []; }
export function isRobotPage() { return false; }
