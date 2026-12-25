// One light for everything you can press. The Sun stands where the pointer is, or drifts by
// itself where there is none, and each button is shaded as if it were a piece of the Moon.
function createLight({ calm }) {
  const at = { x: innerWidth * 0.8, y: innerHeight * 0.3 }, sun = { ...at };
  let real = 0, t0 = performance.now();
  const last = new WeakMap();
  const move = (e) => {
    if (e.pointerType === 'touch') return;
    at.x = e.clientX;
    at.y = e.clientY;
    real = performance.now();
  };
  addEventListener('pointermove', move, { passive: true });
  const away = () => {
    real = 0;
  };
  document.documentElement.addEventListener('pointerleave', away);
  return {
    sun,
    get real() {
      return real > 0;
    },
    // Without a pointer the light swings across whatever is lit.
    step(t, lit) {
      if (!real && lit.length) {
        const a = lit[0].getBoundingClientRect(),
          b = lit.at(-1).getBoundingClientRect(),
          k = calm ? 0.8 : (t - t0) / 1000;
        at.x = (a.left + a.right) / 2 + Math.sin(k * 0.8) * a.width * 0.75;
        at.y = (a.top + b.bottom) / 2 + Math.cos(k * 0.62) * Math.max(60, (b.bottom - a.top) * 0.45);
      }
      sun.x += (at.x - sun.x) * (calm ? 1 : 0.16);
      sun.y += (at.y - sun.y) * (calm ? 1 : 0.16);
    },
    // How near the light is, from 0 to 1, and the shading that follows from it.
    fall(n, b = n.getBoundingClientRect()) {
      if (!b.width) return 0;
      const dx = Math.max(b.left - sun.x, 0, sun.x - b.right),
        dy = Math.max(b.top - sun.y, 0, sun.y - b.bottom),
        near = Math.exp(-Math.hypot(dx, dy) / 190),
        x = Math.max(-60, Math.min(160, (sun.x - b.left) / b.width * 100)),
        y = Math.max(-160, Math.min(260, (sun.y - b.top) / b.height * 100)),
        key = `${x.toFixed(0)},${y.toFixed(0)},${near.toFixed(2)}`;
      if (last.get(n) !== key) {
        last.set(n, key);
        n.style.setProperty('--lx', x.toFixed(1) + '%');
        n.style.setProperty('--ly', y.toFixed(1) + '%');
        n.style.setProperty('--near', near.toFixed(3));
      }
      return near;
    },
    // A button leans a little towards a pointer that comes close.
    lean(n, b, far = 6) {
      if (calm || !real) {
        n.style.translate = '';
        return;
      }
      const dx = sun.x - (b.left + b.width / 2),
        dy = sun.y - (b.top + b.height / 2),
        k = Math.exp(
          -Math.max(0, Math.hypot(Math.max(0, Math.abs(dx) - b.width / 2), Math.max(0, Math.abs(dy) - b.height / 2))) /
            70,
        );
      n.style.translate = `${(Math.tanh(dx / b.width) * far * k).toFixed(2)}px ${
        (Math.tanh(dy / b.height / 1.5) * far * 0.7 * k).toFixed(2)
      }px`;
    },
    free() {
      removeEventListener('pointermove', move);
      document.documentElement.removeEventListener('pointerleave', away);
    },
  };
}
