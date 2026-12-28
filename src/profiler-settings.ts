import { withDownload } from './download-notice';
import { notify } from './notifications';
import { t } from './localization';

// Settings > Run and Debug > Profiler: Tracy's viewer of the version the
// project's Glist Engine builds in (tracy.ts), installed from Tracy's own
// release and checked against its pinned SHA-256. Profile with Tracy offers
// the same when it is missing.

const section = (): HTMLElement | null => document.querySelector('#profiler-settings');
const state = (): HTMLElement | null => document.querySelector('#profiler-state');
const button = (): HTMLButtonElement | null => document.querySelector('#profiler-install');

let status: GlistProfilerStatus | null = null;
let installing = false;

// Also when the language changes, and when a project opens, whose engine may pin another version.
export const describeProfiler = (): void => {
  const node = section();
  if (node) node.hidden = status === null;
  if (!status) return;
  const text = state();
  const version = status.version ?? '';
  if (text) {
    text.textContent = !status.version ? t('profilerNoTracy')
      : !status.available ? t('profilerNoViewer').replace('{version}', version)
        : status.installed ? t('profilerInstalledText').replace('{version}', version)
          : t('profilerNotInstalled').replace('{version}', version).replace('{size}', `${Math.round(status.size / 1e6)} MB`);
  }
  const install = button();
  if (install) install.hidden = !status.available || status.installed;
};

export const refreshProfiler = async (): Promise<void> => {
  status = await window.glistAPI.profilerStatus().catch(() => status);
  describeProfiler();
};

// True once the viewer is there, for Profile with Tracy to go on.
export const installProfiler = async (): Promise<boolean> => {
  if (installing) return false;
  installing = true;
  const install = button();
  if (install) install.disabled = true;
  const stop = window.glistAPI.onDownload(({ id, part = 1 }) => {
    const line = state();
    if (id === 'profiler' && line) line.textContent = t('installingProfiler').replace('{percent}', String(Math.floor(part * 100)));
  });
  const result = await withDownload('profiler', t('progressInstalling').replace('{name}', 'Tracy'), () => window.glistAPI.installProfiler())
    .catch((error: Error) => ({ success: false, message: error.message }));
  stop();
  installing = false;
  if (install) install.disabled = false;
  await refreshProfiler();
  notify(result.success ? { text: result.message, kind: 'success' } : { text: t('profilerInstallFailed'), detail: result.message, kind: 'error' });
  return result.success;
};

export const setUpProfilerSettings = async (): Promise<void> => {
  button()?.addEventListener('click', () => { void installProfiler(); });
  await refreshProfiler();
};
