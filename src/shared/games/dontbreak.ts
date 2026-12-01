import { defineGame } from '../meta';

export default defineGame({
  id: 'dontbreak',
  title: "Don't Break The Chain",
  shout: 'KEEP THE PATTERN GOING!',
  how: 'The comment chain repeats a pattern. Add the colour that comes next.',
  labels: ['RED', 'GREEN', 'BLUE'],
  duration: 8000,
  kind: 'brain',
  think: 700,
  // The replies run the full width of the thread, so none of them sits over the pad it means.
  stageTaps: false,
});
