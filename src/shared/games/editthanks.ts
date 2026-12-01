import { defineGame } from '../meta';

export default defineGame({
  id: 'editthanks',
  title: 'Edit: Thanks!',
  shout: 'ADD THE RIGHT EDIT!',
  how: 'A typo, an award or a flood of replies hits your comment. Add the edit that fits.',
  labels: ['TYPO', 'THANKS!', 'RIP INBOX'],
  duration: 7000,
  kind: 'sort',
  think: 450,
  // Everything lands on the one comment in the middle, so where it sits says nothing about the pad.
  stageTaps: false,
});
