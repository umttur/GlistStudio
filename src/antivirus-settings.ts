import { copyText, showTextToCopy } from './clipboard';
import { choiceDialog, noDialogOpen } from './confirm-dialog';
import { t } from './localization';
import { notify } from './notifications';

// Settings > Build > Antivirus, on Windows only: has Microsoft Defender leave
// the Glist folder alone (defender.ts), or read it again. After the first
// build a notice offers it once in each window, until it is done or declined
// for good. The question says which folder, what is given up and what is run.

const section = (): HTMLElement | null => document.querySelector('#antivirus-settings');
const state = (): HTMLElement | null => document.querySelector('#antivirus-state');
const excludeButton = (): HTMLButtonElement | null => document.querySelector('#antivirus-exclude');
const copyButton = (): HTMLButtonElement | null => document.querySelector('#antivirus-copy');

const declinedKey = 'glist-studio-antivirus-offer';
let status: GlistAntivirus | null = null;
let changing = false;
let offered = false;

const fill = (text: string, values: Record<string, string>): string => text.replace(/\{(\w+)\}/g, (whole, name: string) => values[name] ?? whole);

// Also when the language changes.
export const describeAntivirus = (): void => {
  const node = section();
  if (node) node.hidden = status === null;
  if (!status) return;
  const { folder, excluded, possible, defender, others } = status;
  const text = state();
  if (text) {
    text.textContent = fill(t(excluded ? 'antivirusExcluded' : others.length > 0 && !defender ? 'antivirusOther'
      : !defender ? 'antivirusOff' : possible ? 'antivirusOn' : 'antivirusNotPossible'), { folder, name: others.join(', ') });
  }
  const exclude = excludeButton();
  if (exclude) {
    exclude.hidden = !excluded && !(defender && possible);
    exclude.disabled = changing;
    exclude.textContent = t(excluded ? 'includeFolder' : 'excludeFolderEllipsis');
  }
  const copy = copyButton();
  if (copy) copy.hidden = excluded || !defender || !possible;
};

const refresh = async (): Promise<void> => {
  status = await window.glistAPI.antivirusStatus().catch((): null => null);
  describeAntivirus();
};

const copyCommand = async (): Promise<void> => {
  if (!status) return;
  try {
    await copyText(status.command);
    notify({ text: t('commandCopied'), kind: 'success' });
  } catch { showTextToCopy(status.command); }
};

const change = async (exclude: boolean): Promise<void> => {
  if (!status || changing) return;
  const { folder, command } = status;
  if (exclude) {
    const chosen = await choiceDialog(fill(t('excludeQuestion'), { folder, command }), [
      { value: 'copy', label: t('copyCommand') }, { value: 'exclude', label: t('excludeFolder'), primary: true },
    ]);
    if (chosen === 'copy') await copyCommand();
    if (chosen !== 'exclude') return;
  }
  changing = true;
  describeAntivirus();
  const result = await window.glistAPI.setAntivirusExclusion(exclude)
    .catch((error: Error): GlistAntivirusResult => ({ success: false, cancelled: false, message: error.message }));
  changing = false;
  await refresh();
  if (result.success) notify({ text: t(exclude ? 'exclusionDone' : 'exclusionUndone'), kind: 'success' });
  else {
    notify({
      text: t(exclude ? 'exclusionNotDone' : 'exclusionNotUndone'), detail: result.message, kind: result.cancelled ? 'info' : 'error',
      actions: exclude && !result.cancelled ? [{ label: t('copyCommand'), run: () => { void copyCommand(); } }] : [],
    });
  }
};

// After a build: Defender has just read every file it wrote.
export const offerExclusion = async (): Promise<void> => {
  const declined = (): boolean => { try { return window.localStorage.getItem(declinedKey) === 'no'; } catch { return true; } };
  if (offered || declined()) return;
  offered = true;
  await refresh();
  if (!status || status.excluded || !status.defender || !status.possible) return;
  await noDialogOpen();
  notify({
    text: t('antivirusOffer'), detail: t('antivirusOfferDetail'),
    actions: [
      { label: t('excludeFolderEllipsis'), run: () => { void change(true); } },
      { label: t('dontAskAgain'), run: () => { try { window.localStorage.setItem(declinedKey, 'no'); } catch { /* Asked again next time. */ } } },
    ],
  });
};

export const setUpAntivirusSettings = (): void => {
  excludeButton()?.addEventListener('click', () => { if (status) void change(!status.excluded); });
  copyButton()?.addEventListener('click', () => { void copyCommand(); });
};

// Asked for as Settings > Build shows, not at every start: it runs PowerShell.
export const showAntivirus = (): void => { void refresh(); };
