// Each game's star: the cast member the game itself is about, who stands on its title card
// (and its free-retry card). `mood` is the face it pulls when the last shouted word lands.
// Worked out from each game's own `actor()` calls; games still drawing old faces take the
// cast member their rework names. An id missing here (a game added later) gets OP.
import { actor, type ActorMood, type Who } from './kit/cast';

export type Star = { who: Who; mood: ActorMood };

const S = (who: Who, mood: ActorMood): Star => ({ who, mood });

export const STARS: Record<string, Star> = {
  aitaverdict: S('modbear', 'peep'),
  anypercent: S('op', 'happy'),
  automodsays: S('automod', 'talk'),
  bananascale: S('op', 'happy'),
  banevasion: S('modbear', 'peep'),
  cakeday: S('op', 'happy'),
  chartcrime: S('dev', 'happy'),
  commentchain: S('op', 'happy'),
  controversial: S('troll', 'angry'),
  cookiewall: S('troll', 'happy'),
  copypasta: S('op', 'happy'),
  crosspost: S('op', 'happy'),
  deepfry: S('troll', 'shock'),
  dodge: S('op', 'shock'),
  doomscroll: S('npc', 'shock'),
  dumpsterfire: S('modbear', 'angry'),
  firstcomment: S('op', 'happy'),
  flair: S('modbear', 'happy'),
  fridaydeploy: S('dev', 'shock'),
  haikubot: S('automod', 'talk'),
  hypeballoon: S('dev', 'happy'),
  jackpot: S('ape', 'cool'),
  maincharacter: S('op', 'wink'),
  microwave: S('dev', 'shock'),
  modmail: S('modbear', 'angry'),
  modqueue: S('modbear', 'peep'),
  ninetynine: S('dev', 'happy'),
  notarobot: S('automod', 'shock'),
  npccheck: S('npc', 'shock'),
  oddlystack: S('op', 'happy'),
  peak: S('op', 'happy'),
  poll: S('modbear', 'peep'),
  popuppanic: S('op', 'shock'),
  rant: S('op', 'angry'),
  regenerate: S('automod', 'talk'),
  repostradar: S('lurker', 'peep'),
  rugpull: S('troll', 'wink'),
  selfpromo: S('modbear', 'sleep'),
  servers: S('dev', 'shock'),
  settleit: S('troll', 'wink'),
  sideeye: S('npc', 'angry'),
  sixfingers: S('automod', 'shock'),
  slashs: S('troll', 'happy'),
  sortbynew: S('lurker', 'peep'),
  sortbytop: S('lurker', 'cool'),
  stonks: S('ape', 'cool'),
  tinypiano: S('op', 'sad'),
  tothemoon: S('ape', 'happy'),
  upvote: S('op', 'happy'),
  voidcanvas: S('op', 'happy'),
  votemath: S('automod', 'talk'),
  worksonmine: S('dev', 'cool'),
};

/** The star of game `id`; OP for a game this file does not know yet. */
export const starOf = (id: string): Star => STARS[id] ?? S('op', 'happy');

/** The whole cast in a row, each bobbing in two steps a beat after the last: the splash and menu foot. */
export function castRow(): HTMLElement {
  const row = document.createElement('div');
  row.className = 'cast-row';
  row.setAttribute('aria-hidden', 'true');
  const line: [Who, ActorMood][] = [
    ['op', 'happy'],
    ['modbear', 'peep'],
    ['troll', 'wink'],
    ['dev', 'cool'],
    ['ape', 'cool'],
    ['lurker', 'peep'],
    ['automod', 'happy'],
    ['npc', 'happy'],
  ];
  line.forEach(([who, mood], i) => {
    const bob = document.createElement('div');
    bob.className = 'bob';
    bob.style.setProperty('--d', String(i));
    bob.append(actor(who, { mood, px: 0.21 }).el);
    row.append(bob);
  });
  return row;
}
