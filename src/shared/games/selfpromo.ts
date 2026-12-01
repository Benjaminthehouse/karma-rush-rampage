import { defineGame } from '../meta';

export default defineGame({
  id: 'selfpromo',
  title: 'Shameless Plug',
  shout: 'MODS ASLEEP! SPAM THE COLOUR!',
  how: 'Mash the button under your megaphone while the mod naps. Freeze when they look.',
  labels: ['POST', 'POST', 'POST'],
  duration: 8000,
  kind: 'mash',
  think: 250,
});
