import { icon } from './icons';
import { t } from './localization';

// What an export made, in a tab of its own: the files, what they run on and
// what they are no use for, and then what comes next, each with the button that
// does it here or opens the site or the program where it is done.

export interface ExportedPage {
  made: GlistExported;
  // Putting it on a phone: going on, or how it went.
  phone: { busy: boolean; success: boolean; message: string } | null;
  act: {
    show(file: string): void;
    // The dialog again, with what to make chosen.
    exportFor(target: GlistExportTarget, choice?: ExportChoice): void;
    installOnPhone(): void;
    openInXcode(): void;
    openArchive(): void;
    runWeb(): void;
    share(): void;
  };
  error?: string;
}
export interface ExportChoice { iosFor?: GlistAppleExport['for']; signing?: 'test' | 'own'; universal?: boolean }

type Word = Parameters<typeof t>[0];
interface Step { title: Word; text: Word[]; action?: { label: Word; run: () => void; primary?: boolean; outside?: boolean }; phone?: boolean }

const sites = { apple: 'https://appstoreconnect.apple.com/apps', play: 'https://play.google.com/console', itch: 'https://itch.io/game/new' };
const visit = (site: keyof typeof sites) => (): void => { window.open(sites[site], '_blank', 'noopener'); };

const element = <K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = ''): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
};

const titles = {
  desktop: 'afterDesktop', web: 'afterWeb', simulator: 'afterSimulator', devices: 'afterDevices', store: 'afterStore', 'android-test': 'afterAndroidTest', 'android-own': 'afterAndroidOwn',
} as const;
const limits = {
  web: 'afterWebLimits', simulator: 'afterSimulatorLimits', devices: 'afterDevicesLimits', store: 'afterStoreLimits', 'android-test': 'afterAndroidTestLimits', 'android-own': 'afterAndroidOwnLimits',
} as const;
const systems = { macOS: 'afterMacLimits', Windows: 'afterWindowsLimits', Linux: 'afterLinuxLimits' } as const;

const stepsFor = ({ made, act }: ExportedPage): Step[] => {
  const onPhone: Step = { title: 'afterCable', text: ['afterCableText'], action: { label: 'afterInstall', run: act.installOnPhone, primary: true }, phone: true };
  const forStore: Step['action'] = { label: 'afterForStore', run: () => act.exportFor('ios', { iosFor: 'store' }) };
  switch (made.kind) {
    case 'desktop': return [
      { title: 'afterSend', text: [made.files[1] ? 'afterSendText' : 'afterSendFolder', ...({ macOS: ['afterMacUnsigned'], Windows: ['afterWindowsUnsigned'], Linux: [] } as const)[made.system]] },
      ...(made.files[1] ? [{ title: 'afterDownload', text: ['afterDownloadText'], action: { label: 'afterItch', run: visit('itch'), outside: true } } as Step] : []),
      { title: 'afterOthers', text: ['afterOthersText'], action: { label: 'afterForWeb', run: () => act.exportFor('web') } },
    ];
    case 'web': return [
      { title: 'afterTryWeb', text: ['afterTryWebText'], action: { label: 'runWeb', run: act.runWeb } },
      { title: 'afterShare', text: ['afterShareText'], action: { label: 'share', run: act.share } },
      { title: 'afterSite', text: ['afterSiteText', ...(made.large ? ['afterSiteLarge' as const] : [])], action: { label: 'afterItch', run: visit('itch'), outside: true } },
      { title: 'afterOwnSite', text: ['afterOwnSiteText'] },
    ];
    case 'simulator': return [
      { title: 'afterToDevices', text: ['afterToDevicesText'], action: { label: 'afterForDevices', run: () => act.exportFor('ios', { iosFor: 'devices' }) } },
      { title: 'afterToStore', text: ['afterToStoreText'], action: forStore },
      { title: 'afterXcode', text: ['afterXcodeText'], action: { label: 'openInXcode', run: act.openInXcode } },
    ];
    case 'devices': return [
      { title: 'afterOnDevice', text: ['afterOnDeviceText', 'afterOnDeviceHub'], action: { label: 'openInXcode', run: act.openInXcode, primary: true } },
      { title: 'afterToStore', text: ['afterToStoreText'], action: forStore },
    ];
    case 'store': return [
      { title: 'afterUpload', text: ['afterUploadText'], action: { label: 'afterUploadGo', run: act.openArchive, primary: true } },
      { title: 'afterTestFlight', text: ['afterTestFlightText'], action: { label: 'afterAppStoreConnect', run: visit('apple'), outside: true } },
      { title: 'afterRelease', text: ['afterReleaseText'] },
      { title: 'afterNext', text: ['afterNextText'] },
    ];
    case 'android-test': return [
      onPhone, { title: 'afterSendApk', text: ['afterSendApkText'] },
      { title: 'afterToPlay', text: ['afterToPlayText'], action: { label: 'afterForPlay', run: () => act.exportFor('android', { signing: 'own' }) } },
    ];
    case 'android-own': return [
      onPhone, { title: 'afterPlay', text: ['afterPlayText'], action: { label: 'afterPlayConsole', run: visit('play'), outside: true } },
      { title: 'afterRelease', text: ['afterPlayRelease'] }, { title: 'afterKey', text: ['afterKeyText'] }, { title: 'afterNext', text: ['afterNextText'] },
    ];
  }
};

// What each file is for, by its ending: the app, then what goes to others.
const useOf = (made: GlistExported, index: number): Word => {
  if (made.kind === 'desktop') return index === 0 ? 'fileApp' : 'fileSend';
  if (made.kind === 'web') return index === 0 ? 'filePage' : 'fileSite';
  if (made.kind === 'android-own') return index === 0 ? 'filePhones' : 'filePlay';
  return ({ simulator: 'fileSimulator', devices: 'fileDevices', store: 'fileStore', 'android-test': 'filePhones' } as const)[made.kind];
};

export const renderExportedPage = (target: HTMLElement, page: ExportedPage): { dispose(): void } => {
  const { made, act, phone } = page;
  const values: Record<string, string> = {
    name: made.name, version: made.version, build: String(made.build), next: String(made.build + 1), id: made.id, minimum: made.minimum, processor: made.processor,
    system: made.system, archive: (made.files[1] ?? made.files[0]).split(/[\\/]/).pop() ?? '', key: made.key ?? '', simulator: made.simulator ?? '',
  };
  const say = (word: Word): string => t(word).replace(/\{(\w+)\}/g, (whole, name: string) => values[name] ?? whole);
  const button = (label: string, run: () => void, primary = false): HTMLButtonElement => {
    const node = element('button', `database-button${primary ? ' primary' : ''}`, label);
    node.type = 'button';
    node.addEventListener('click', run);
    return node;
  };

  const files = element('ul', 'exported-files');
  files.append(...made.files.map((file, index) => {
    const item = element('li');
    const words = element('div');
    words.append(element('strong', '', file.split(/[\\/]/).pop()), element('span', '', say(useOf(made, index))));
    item.append(icon('package'), words, button(t('showInFolder'), () => act.show(file)));
    return item;
  }));

  // Numbered when they come one after the other, rather than being a choice.
  const steps = element(made.kind === 'store' || made.kind === 'android-own' ? 'ol' : 'ul', 'exported-steps');
  steps.append(...stepsFor(page).map(({ title, text, action, phone: onPhone }) => {
    const item = element('li');
    item.append(element('h2', '', say(title)), ...text.map((word) => element('p', '', say(word))));
    if (action) {
      const node = button(say(action.label), action.run, action.primary);
      if (action.outside) node.append(icon('link-external'));
      if (onPhone && phone?.busy) { node.disabled = true; node.textContent = t('afterInstalling'); }
      item.append(node);
    }
    if (onPhone && phone && !phone.busy) {
      const said = element('p', phone.success ? 'exported-good' : 'exported-bad', phone.message);
      said.setAttribute('role', phone.success ? 'status' : 'alert');
      if (phone.success) said.prepend(icon('check'));
      item.append(said);
    }
    return item;
  }));

  const view = element('div', 'share-page exported-page');
  const about = element('p', 'share-hint', say('afterVersion'));
  view.append(
    element('h1', '', say(made.kind === 'simulator' && made.simulator ? 'afterSimulatorOn' : titles[made.kind])), about, files,
    element('p', '', say(made.kind !== 'desktop' ? limits[made.kind] : made.universal ? 'afterEveryMac' : systems[made.system])),
    // Stores refuse the ID a new project starts with, which nobody can change once an app is out.
    ...((made.kind === 'store' || made.kind === 'android-own') && /^com\.example\./i.test(made.id) ? [element('p', 'exported-warning', say('afterExampleId'))] : []),
    element('h2', 'exported-next', t('afterWhatNow')), steps,
  );
  target.replaceChildren(view);
  return { dispose: () => view.remove() };
};
