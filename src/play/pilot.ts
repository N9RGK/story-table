// The renderer's hook for anything that drives a hero instead of a keyboard (the testkit's robot heroes).
// The view gives the pilot what the player would see, and the pilot answers with a move and button presses.
import type { Room } from '../game/room';
import type { Snapshot } from '../game/sim';

export interface PilotState { now: number; room: Room; heroId: string; me: { x: number; y: number }; snap: Snapshot; }
/** mx, my: a direction in world tiles (length up to 1). press: a button 0-5. emote: 0-3. */
export interface PilotCmd { mx: number; my: number; press?: number; emote?: number; }
export interface Pilot { step(s: PilotState): PilotCmd; }
