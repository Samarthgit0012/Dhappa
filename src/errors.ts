const MESSAGES: Record<string, string> = {
  GAME_NOT_FOUND: 'No game with that code. Check the letters with your host.',
  ALREADY_STARTED: 'That game has already started.',
  GAME_FULL: 'That game is full (24 players).',
  YOU_LEFT: 'You already left this game.',
  SLOW_DOWN: 'Too many tries. Wait a few minutes.',
  BAD_NAME: 'Type a name first.',
  BAD_ZONE: 'That zone is too small, too big or incomplete.',
  BAD_SETTINGS: 'One of those settings is out of range.',
  HOST_ONLY: 'Only the host can do that.',
  NO_ZONE: 'Draw a play zone first.',
  NEED_TWO: 'You need at least 2 ready players.',
  HOST_NOT_READY: 'Accept the rules and allow location first.',
  NOT_HUNTING: 'Tagging opens after the head start.',
  NOT_A_HUNTER: 'Only hunters can tag.',
  YOU_ARE_OUTSIDE: 'Get back inside the zone before tagging.',
  BAD_HIDER: 'That player is not hiding any more.',
  TAG_PENDING: 'A tag is already waiting for an answer.',
  TOO_SOON: 'They said no. Wait 30 seconds before trying again.',
  ALREADY_SETTLED: 'That tag was already settled.',
  NOT_IN_GAME: 'You are no longer in that game.',
  NOT_SCOPE: 'That only works in Scope games.',
  NOT_FIGHTING: 'Shooting opens when the get-ready time ends.',
  YOU_ARE_DOWN: 'You are down. Wait for your respawn.',
  TOO_FAST: 'Easy. Wait a moment between shots.',
  NO_FIX: 'No fresh GPS fix yet. Wait a few seconds in the open.',
  NEED_BOTH_TEAMS: 'Both teams need at least one ready player.',
  BAD_TEAM: 'That is not a team in this game.',
};

export class GameError extends Error {
  code: string;
  constructor(code: string, message?: string) {
    super(message ?? MESSAGES[code] ?? 'Something went wrong. Try again.');
    this.code = code;
  }
}
