import { copyReport, type ReportError } from './debug-report';
import { icon } from './icons';
import { t } from './localization';

// Balloons in the corner of the window, for what finished in the background:
// "Pushed to origin", or why it could not be done, with buttons to act on it;
// and for what is still downloading, with a bar, until it is done.

export interface NoticeAction {
  label: string;
  run: () => void;
}

export interface Notice {
  text: string;
  kind?: 'info' | 'success' | 'error';
  // A second line in smaller type.
  detail?: string;
  // What failed, for Copy Details: an Error's stack goes into the report.
  error?: unknown;
  actions?: NoticeAction[];
  // What it is about: a later notice about the same takes its place.
  about?: string;
}

const host = document.createElement('div');
host.className = 'notices';
host.setAttribute('role', 'status');
host.setAttribute('aria-live', 'polite');
document.body.append(host);

// Copy Details on an error notice puts a report on the clipboard
// (debug-report.ts) and says Copied for a moment; the notice stays.
const copyButton = (error: ReportError): HTMLButtonElement => {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'notice-copy';
  button.textContent = t('copyDetails');
  let timer = 0;
  button.addEventListener('click', () => {
    void copyReport(error).then((copied) => t(copied ? 'copied' : 'copyDetailsFailed'), () => t('copyDetailsFailed')).then((label) => {
      button.textContent = label;
      window.clearTimeout(timer);
      timer = window.setTimeout(() => { button.textContent = t('copyDetails'); }, 2000);
    });
  });
  return button;
};

// Takes down the notice about something that no longer matters.
export const withdrawNotice = (about: string): void => host.querySelector(`[data-about="${about}"]`)?.remove();

export const notify = ({ text, kind = 'info', detail, error, actions = [], about }: Notice): void => {
  const notice = document.createElement('div');
  if (about) {
    withdrawNotice(about);
    notice.dataset.about = about;
  }
  notice.className = `notice ${kind}`;
  const mark = document.createElement('span');
  mark.className = 'notice-icon';
  mark.append(icon(kind === 'error' ? 'error' : kind === 'success' ? 'check' : 'info'));
  const body = document.createElement('div');
  body.className = 'notice-body';
  const title = document.createElement('p');
  title.className = 'notice-text';
  title.textContent = text;
  body.append(title);
  if (detail) {
    const more = document.createElement('p');
    more.className = 'notice-detail';
    more.textContent = detail;
    body.append(more);
  }
  const dismiss = (): void => notice.remove();
  if (actions.length > 0 || kind === 'error') {
    const buttons = document.createElement('div');
    buttons.className = 'notice-actions';
    actions.forEach((action) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = action.label;
      button.addEventListener('click', () => { dismiss(); action.run(); });
      buttons.append(button);
    });
    if (kind === 'error') buttons.append(copyButton({ text, detail, error }));
    body.append(buttons);
  }
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'notice-close';
  close.title = t('close');
  close.setAttribute('aria-label', t('close'));
  close.append(icon('close'));
  close.addEventListener('click', dismiss);
  notice.append(mark, body, close);
  host.append(notice);
  // Failures and questions stay until they are closed.
  if (kind !== 'error' && actions.length === 0) {
    let timer = window.setTimeout(dismiss, 6000);
    notice.addEventListener('pointerenter', () => window.clearTimeout(timer));
    notice.addEventListener('pointerleave', () => { timer = window.setTimeout(dismiss, 3000); });
  }
  // Only the latest few are kept, and what is still being downloaded.
  const ended = [...host.querySelectorAll('.notice:not(.working)')];
  ended.slice(0, Math.max(0, ended.length - 4)).forEach((old) => old.remove());
};

export interface ProgressNotice {
  show(progress: Omit<GlistDownload, 'id'>): void;
  end(): void;
}

const megabytes = (bytes: number): string => (bytes / 1e6 < 10 ? (bytes / 1e6).toFixed(1) : String(Math.round(bytes / 1e6)));

// One that stays, with a bar that moves without an end in sight until it is
// known how far it has come. Closed by the person, the work goes on without it.
export const notifyProgress = (text: string, about: string): ProgressNotice => {
  withdrawNotice(about);
  const notice = document.createElement('div');
  notice.className = 'notice working';
  notice.dataset.about = about;
  const mark = document.createElement('span');
  mark.className = 'notice-icon';
  mark.append(icon('cloud-download'));
  const body = document.createElement('div');
  body.className = 'notice-body';
  const title = document.createElement('p');
  title.className = 'notice-text';
  title.textContent = text;
  const bar = document.createElement('progress');
  bar.className = 'notice-bar';
  bar.setAttribute('aria-label', text);
  // Each percent read out would drown everything else.
  const detail = document.createElement('p');
  detail.className = 'notice-detail';
  detail.setAttribute('aria-live', 'off');
  detail.textContent = t('progressStarting');
  body.append(title, bar, detail);
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'notice-close';
  close.title = t('progressHide');
  close.setAttribute('aria-label', t('progressHide'));
  close.append(icon('close'));
  close.addEventListener('click', () => notice.remove());
  notice.append(mark, body, close);
  host.append(notice);
  return {
    show: ({ part, received, total, name, unpacking }) => {
      if (part === undefined) bar.removeAttribute('value');
      else bar.value = part;
      const amount = !received ? '' : total ? t('progressAmount').replace('{received}', megabytes(received)).replace('{total}', megabytes(total)) : t('progressReceived').replace('{received}', megabytes(received));
      detail.textContent = [part === undefined ? '' : `${Math.floor(part * 100)}%`, amount, unpacking ? t('progressUnpacking') : '', name ?? ''].filter(Boolean).join(' · ') || t('progressStarting');
    },
    end: () => notice.remove(),
  };
};
