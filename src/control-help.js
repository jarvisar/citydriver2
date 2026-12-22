const storageKey = 'citydriver-control-help-dismissed', stickKey = 'citydriver-stick-help';
let dismissed = false;
let drivingHelpStarted = false;
try { dismissed = localStorage.getItem(storageKey) === 'true'; } catch { /* Storage is optional. */ }

export const controlHelpDismissed = () => dismissed;

export function updateControlHelp(speed) {
  if (drivingHelpStarted || Math.abs(speed) < .5) return;
  drivingHelpStarted = true;
  // Use elapsed time so the hint lasts five seconds even at low frame rates.
  setTimeout(() => {
    document.body.dataset.drivingHelpExpired = 'true';
    // (someone who has driven by touch has no more need of the stick's)
    if (matchMedia('(pointer: coarse)').matches) try { localStorage.setItem(stickKey, 'known'); } catch { /* Told again next visit. */ }
  }, 5000);
}

export function setupControlHelp() {
  document.body.dataset.controlHelpDismissed = String(dismissed);
  // The touch stick's goes by itself after the first drive: a close button
  // there was under the steering thumb
  try { document.querySelector('#stick-help').hidden = localStorage.getItem(stickKey) === 'known'; } catch { /* Storage is optional. */ }
  for (const help of document.querySelectorAll('.controller-hint, .controls > span:first-child')) {
    help.setAttribute('data-control-help', '');
    const close = document.createElement('button');
    close.type = 'button'; close.className = 'dismiss-control-help';
    close.setAttribute('aria-label', 'Dismiss control help');
    close.innerHTML = '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="m7 7 10 10M17 7 7 17" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';
    // Don't stop key events here. Space and Enter on a button already skip the
    // driving shortcuts (see Input), and stopping the rest swallowed Escape and P.
    close.addEventListener('click', event => {
      event.stopPropagation(); dismissed = true;
      document.body.dataset.controlHelpDismissed = 'true';
      try { localStorage.setItem(storageKey, 'true'); } catch { /* Still dismiss for this visit. */ }
    });
    help.append(close);
  }
}
