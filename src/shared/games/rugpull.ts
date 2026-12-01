import { defineGame } from '../meta';

export default defineGame({
  id: 'rugpull',
  title: 'Rug Pull',
  shout: 'SELL BEFORE IT CRASHES!',
  how: 'Each button sells the coin above it. Sell in the gold band, before it hits the top!',
  labels: ['SELL', 'SELL', 'SELL'],
  duration: 8000,
  kind: 'timing',
  think: 0,
});
