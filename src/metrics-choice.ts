import { noDialogOpen } from './confirm-dialog';

// Whether Glist Studio sends anonymous usage data (metrics-sender.ts): asked
// once, in the first window of the first start that can send it, and in
// Settings > General after that. Nothing is sent before the answer is yes;
// Don't Send, or Escape, is a no. The browser build sends none, so it shows
// neither.

export interface MetricsChoiceControls {
  dialog: HTMLDialogElement;
  settings: HTMLElement;
  share: HTMLInputElement;
}

export const setUpMetricsChoice = async (controls: MetricsChoiceControls): Promise<void> => {
  const choice = await window.glistAPI.metricsChoice().catch((): null => null);
  if (!choice) return;
  controls.settings.hidden = false;
  controls.share.checked = choice.share === true;
  let answered = choice.share !== null;
  const answer = (share: boolean): void => {
    answered = true;
    controls.share.checked = share;
    void window.glistAPI.setMetricsChoice(share);
  };
  controls.share.addEventListener('change', () => answer(controls.share.checked));
  controls.dialog.addEventListener('close', () => answer(controls.dialog.returnValue === 'share'));
  if (!choice.ask) return;
  // After a moment for the window to settle, and after a dialog already open, such as the installer's.
  await new Promise((resolve) => { window.setTimeout(resolve, 1500); });
  await noDialogOpen();
  if (answered || controls.dialog.open) return;
  controls.dialog.returnValue = '';
  controls.dialog.showModal();
};
