// Which animal a player is. Plain logic, so the screens and the map agree.
const NAMES = [
  'bear', 'buffalo', 'chick', 'chicken', 'cow', 'crocodile', 'dog', 'duck', 'elephant', 'frog',
  'giraffe', 'goat', 'gorilla', 'hippo', 'horse', 'monkey', 'moose', 'narwhal', 'owl', 'panda',
  'parrot', 'penguin', 'pig', 'rabbit', 'rhino', 'sloth', 'snake', 'walrus', 'whale', 'zebra',
] as const;
export type Animal = (typeof NAMES)[number];

/** Your animal comes from your name, so every phone in the game draws you the same. */
export function animalFor(name: string): Animal {
  const key = name.replace(/\s*\(computer\)$/, '').trim().toLowerCase();
  if (!key) return 'panda';
  let hash = 2166136261;
  for (let i = 0; i < key.length; i++) hash = Math.imul(hash ^ key.charCodeAt(i), 16777619);
  return NAMES[(hash >>> 0) % NAMES.length]!;
}
