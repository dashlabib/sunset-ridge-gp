// input.js — keyboard state for Sunset Ridge Grand Prix.
// Keys are tracked as a live set so holding a key down reads true every
// frame; the game polls this object rather than reacting to single events.

const GAME_KEYS = new Set([
  'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' ',
  'w', 'a', 's', 'd', 'W', 'A', 'S', 'D',
  'm', 'M', 'r', 'R', 'p', 'P', 'Escape', 'Enter',
]);

export function makeInput() {
  const keys = new Set();
  const pressed = new Set(); // edge-triggered: consumed by the game each frame
  const input = { keys, pressed };

  input.attach = () => {
    window.addEventListener('keydown', (e) => {
      if (GAME_KEYS.has(e.key)) {
        if (!e.repeat) pressed.add(e.key);
        keys.add(e.key);
        // Keep the page from scrolling on arrows / space.
        if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].includes(e.key)) e.preventDefault();
      }
    });
    window.addEventListener('keyup', (e) => keys.delete(e.key));
    window.addEventListener('blur', () => keys.clear());
  };

  input.down = (key) => keys.has(key);
  input.wasPressed = (key) => pressed.has(key);
  input.endFrame = () => pressed.clear();

  // Driving controls, read as a single object each frame.
  input.drive = () => ({
    throttle: (input.down('ArrowUp') || input.down('w') || input.down('W')) ? 1
      : (input.down('ArrowDown') || input.down('s') || input.down('S')) ? -1 : 0,
    steer: (input.down('ArrowLeft') || input.down('a') || input.down('A')) ? -1
      : (input.down('ArrowRight') || input.down('d') || input.down('D')) ? 1 : 0,
    drift: input.down(' '),
  });

  return input;
}
