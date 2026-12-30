// Keeps the page still while typing. The window itself never scrolls: #page does, and it shrinks to the space above
// the on-screen keyboard. iPhones otherwise slide the whole window to make room for the keyboard.
const root = document.documentElement;
const FIELD = 'textarea, input:not([type=checkbox])';
const field = () => (document.activeElement?.matches(FIELD) ? document.activeElement : null);
const scroller = (el) => el.closest('dialog') || document.getElementById('page');

/** Scrolls only as far as needed to show the whole field. */
function reveal(el) {
  const box = scroller(el), b = box.getBoundingClientRect(), r = el.getBoundingClientRect();
  const top = b.top + (box.querySelector('.sheet header')?.offsetHeight || 0) + 8, bottom = b.bottom - 8;
  if (r.top < top) box.scrollTop -= top - r.top;
  else if (r.bottom > bottom) box.scrollTop += Math.min(r.bottom - bottom, r.top - top);
}

export function followKeyboard() {
  const vv = window.visualViewport;
  let open = false;
  const fit = () => {
    if (!vv || vv.scale > 1.01) return; // pinch zoom moves the view on purpose
    const covered = root.clientHeight - vv.height, now = !!field() && covered > 80;
    root.toggleAttribute('data-keyboard', now);
    if (now) {
      root.style.setProperty('--app-h', `${vv.height}px`);
      root.style.setProperty('--keyboard', `${covered}px`);
    } else if (open) {
      root.style.removeProperty('--app-h');
      root.style.removeProperty('--keyboard');
    }
    if (scrollY || ((now || open) && vv.offsetTop)) scrollTo(0, 0);
    if (now && !open) reveal(field());
    open = now;
  };
  vv?.addEventListener('resize', fit);
  vv?.addEventListener('scroll', fit);
  addEventListener('scroll', fit); // only the window's own scrolling, which should never happen
  // Moving between fields while the keyboard stays up.
  addEventListener('focusin', () => requestAnimationFrame(() => { fit(); if (open && field()) reveal(field()); }));
  addEventListener('focusout', () => setTimeout(fit, 100));

  // A keystroke must not move the page, whatever the browser or a redraw does in response to it.
  addEventListener('beforeinput', (e) => {
    const el = e.target;
    if (!el.matches?.(FIELD)) return;
    const box = scroller(el), y = box.scrollTop;
    // Sheets sit on the bottom edge, so a shrinking list of results would drop the field down the screen.
    if (box.matches('dialog') && !box.style.height) box.style.height = `${box.offsetHeight}px`;
    requestAnimationFrame(() => {
      if (!el.isConnected || document.activeElement !== el) return;
      if (box.scrollTop !== y) box.scrollTop = y;
      reveal(el);
      fit();
    });
  });
}
