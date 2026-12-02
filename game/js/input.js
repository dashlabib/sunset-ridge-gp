// input.js — keyboard and mouse, in one place. The game reads this object
// every frame; menus read the edge-triggered `pressed` set. Keys are tracked
// by `code` so WASD and arrows both work and layouts do not matter.

export function makeInput() {
  const input = {
    keys: new Set(),
    pressed: new Set(),
    mouse: { x: 0, y: 0, clicked: false },
    attach() {
      window.addEventListener('keydown', (e) => {
        if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
          e.preventDefault();
        }
        if (!e.repeat) input.pressed.add(e.code);
        input.keys.add(e.code);
      });
      window.addEventListener('keyup', (e) => {
        input.keys.delete(e.code);
      });
      window.addEventListener('blur', () => {
        input.keys.clear();
      });
      window.addEventListener('mousemove', (e) => {
        input.mouse.x = e.clientX;
        input.mouse.y = e.clientY;
      });
      window.addEventListener('mousedown', () => {
        input.mouse.clicked = true;
      });
      window.addEventListener('mouseup', () => {
        input.mouse.clicked = false;
      });
    },
    // Driving state, read every physics step.
    drive() {
      const up = input.keys.has('ArrowUp') || input.keys.has('KeyW');
      const down = input.keys.has('ArrowDown') || input.keys.has('KeyS');
      const left = input.keys.has('ArrowLeft') || input.keys.has('KeyA');
      const right = input.keys.has('ArrowRight') || input.keys.has('KeyD');
      return {
        throttle: up ? 1 : 0,
        brake: down ? 1 : 0,
        steer: (left ? -1 : 0) + (right ? 1 : 0),
        handbrake: input.keys.has('Space'),
      };
    },
    wasPressed(code) {
      return input.pressed.has(code);
    },
    endFrame() {
      input.pressed.clear();
    },
  };
  return input;
}
