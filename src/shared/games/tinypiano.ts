import { defineGame } from '../meta';

export default defineGame({
  id: 'tinypiano',
  title: 'Tiny Piano',
  shout: 'PLAY THE TUNE! LEFT TO RIGHT!',
  how: 'Read the notes left to right and play each one on the key of its colour.',
  labels: ['DO', 'MI', 'SO'],
  duration: 8000,
  kind: 'react',
  think: 250,
});
