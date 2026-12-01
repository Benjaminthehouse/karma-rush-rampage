import { defineGame } from '../meta';

export default defineGame({
  id: 'upvote',
  title: 'Upvote Crisis',
  shout: 'MASH THE ARROW’S COLOUR!',
  how: 'Mash the button under the arrow. The wrong one drags your post down.',
  labels: ['UPVOTE', 'UPVOTE', 'UPVOTE'],
  duration: 7000,
  kind: 'mash',
  think: 250,
});
