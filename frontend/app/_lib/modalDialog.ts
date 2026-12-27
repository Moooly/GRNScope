const FOCUSABLE =
  'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), summary, [tabindex]:not([tabindex="-1"])';

// Open dialogs, outermost first. Only the last one traps Tab.
const open: HTMLElement[] = [];
let pageOverflow = "";

/**
 * Ref for the panel of a modal dialog: `<div role="dialog" aria-modal="true" ref={modalDialog}>`.
 * While mounted it holds keyboard focus, stops the page behind from scrolling,
 * and on close returns focus to the control that opened it.
 */
export function modalDialog(panel: HTMLElement | null) {
  if (!panel) return;
  const opener = document.activeElement;
  if (open.length === 0) {
    pageOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
  }
  open.push(panel);

  if (!panel.hasAttribute("tabindex")) panel.tabIndex = -1;
  if (!panel.contains(opener)) panel.focus({ preventScroll: true });

  const handleKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "Tab" || open[open.length - 1] !== panel) return;
    const active = document.activeElement;
    // A menu rendered above the dialog (in document.body) keeps its own focus.
    if (active && active !== document.body && !panel.contains(active)) {
      if (!active.closest("header, main, footer")) return;
    }
    const controls = Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE))
      .filter((control) => control.getClientRects().length > 0);
    const first = controls[0];
    const last = controls[controls.length - 1];
    if (!first) {
      event.preventDefault();
      return;
    }
    const outside = !active || active === panel || !panel.contains(active);
    if (event.shiftKey ? outside || active === first : outside || active === last) {
      event.preventDefault();
      (event.shiftKey ? last : first).focus();
    }
  };
  document.addEventListener("keydown", handleKeyDown);

  return () => {
    document.removeEventListener("keydown", handleKeyDown);
    const index = open.indexOf(panel);
    if (index >= 0) open.splice(index, 1);
    if (open.length === 0) document.body.style.overflow = pageOverflow;
    if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true });
  };
}
