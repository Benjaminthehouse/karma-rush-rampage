// A player's face, wherever players are shown: the race track, standings, leaderboards, the
// lobby. Real players show their Reddit avatar when they have one; everyone else is one
// neutral NPC head on a colour plate picked by their name, so a player is never mistaken
// for a house bot. The house bots are themselves: the Lurker, the NPC and AutoMod.
import { botCast, hashStr } from '../shared/daily';
import { actor, type Actor, type ActorMood } from './kit/cast';

/** Six saturated plates from the game's palette. */
const PLATES = ['#ff4b55', '#ffcf3f', '#2fd66f', '#2fd6c4', '#3f8cff', '#b14bff'];

const faces = new WeakMap<HTMLElement, Actor>();

/** A square avatar, 1em on a side: size it with `font-size`. */
export function avatar(name: string, o: { url?: string; bot?: boolean } = {}): HTMLElement {
  const el = document.createElement('span');
  const cast = o.bot ? botCast(name) : undefined;
  el.className = `av${o.bot ? ' bot' : ''}${cast ? ` cast-${cast}` : ''}`;
  if (!cast) el.style.setProperty('--plate', PLATES[hashStr(name) % PLATES.length]);
  const face = actor(cast ?? 'npc', { px: 0.9 / 16 });
  faces.set(el, face);
  el.append(face.el);
  if (o.url) {
    const img = document.createElement('img');
    img.alt = '';
    img.decoding = 'async';
    img.referrerPolicy = 'no-referrer';
    // If the picture cannot be loaded here, the pixel face underneath simply stays.
    img.addEventListener('error', () => img.remove(), { once: true });
    img.src = o.url;
    el.append(img);
  }
  return el;
}

/**
 * Changes an avatar's face (a player shown by their own picture keeps it) and, with `hop`,
 * makes it jump once, so the reaction shows even for a mood the face has no drawing for.
 */
export function react(el: HTMLElement, mood: ActorMood, hop = false) {
  faces.get(el)?.mood(mood);
  if (!hop) return;
  el.classList.remove('hop');
  void el.offsetWidth;
  el.classList.add('hop');
}

/** A Reddit name without its prefix, cut to fit under a marker. */
export const shortName = (name: string, max = 9) => {
  const n = name.replace(/^u\//, '');
  return n.length > max ? `${n.slice(0, max - 1)}…` : n;
};
