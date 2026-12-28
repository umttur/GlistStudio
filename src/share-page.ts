import makeCode from 'qrcode-generator';
import { copyText } from './clipboard';
import { icon } from './icons';
import { t } from './localization';

// Share Online in a tab of its own: what sharing means before anything is
// shared, how far it has come, and then the link, as text and as a code to
// point a phone at, with one button that ends it. The sharing itself is the
// backend's (web-share.ts).

export interface SharePage {
  // The app's name, as the project gives it.
  name: string;
  state: GlistShare;
  // The web version is being built first.
  building: boolean;
  start(): void;
  stop(): void;
  error?: string;
}

const terms = 'https://www.cloudflare.com/website-terms/';

const element = <K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = ''): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
};
const button = (label: string, run: (button: HTMLButtonElement) => void, className = ''): HTMLButtonElement => {
  const made = element('button', `database-button ${className}`.trim(), label);
  made.type = 'button';
  made.addEventListener('click', () => run(made));
  return made;
};

// Black on white with its white margin, whatever the theme, or phones cannot read it.
const code = (url: string): SVGSVGElement => {
  const qr = makeCode(0, 'M');
  qr.addData(url);
  qr.make();
  const size = qr.getModuleCount();
  let dark = '';
  for (let row = 0; row < size; row += 1) for (let column = 0; column < size; column += 1) if (qr.isDark(row, column)) dark += `M${column + 4} ${row + 4}h1v1h-1z`;
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', `0 0 ${size + 8} ${size + 8}`);
  svg.setAttribute('class', 'share-code');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', t('shareCode'));
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', dark);
  svg.append(path);
  return svg;
};

const before = (page: SharePage): HTMLElement[] => {
  const warning = element('section', 'share-warning');
  const title = element('h2', '', t('shareWarning'));
  title.prepend(icon('warning'));
  const points = element('ul');
  points.append(...(['shareAnyone', 'shareFiles', 'shareOnly'] as const).map((key) => element('li', '', t(key))));
  const cloudflare = element('li', '', `${t('shareCloudflare')} `);
  const link = element('button', 'link-button', t('shareTerms'));
  link.type = 'button';
  link.addEventListener('click', () => { window.open(terms, '_blank', 'noopener'); });
  cloudflare.append(link);
  points.append(cloudflare);
  warning.append(title, points);
  const { problem, detail, download } = page.state;
  const failed = element('div', 'share-problem');
  if (problem) {
    failed.setAttribute('role', 'alert');
    failed.append(element('p', '', problem), ...(detail ? [element('p', 'share-detail', detail)] : []));
  }
  return [
    ...(problem ? [failed] : []),
    element('p', '', t('shareIntro').replace('{name}', () => page.name)), warning,
    ...(download ? [element('p', 'share-hint', t('shareDownload').replace('{size}', String(Math.round(download / 1e6))))] : []),
    button(t(problem ? 'shareAgain' : 'shareStart'), page.start, 'primary share-start'),
  ];
};

const steps = ['build', 'download', 'connect', 'open'] as const;
const during = (page: SharePage): HTMLElement[] => {
  const at = page.building ? 0 : steps.indexOf(page.state.step ?? 'download');
  const list = element('ol', 'share-steps');
  list.append(...steps.map((name, index) => {
    const item = element('li', index < at ? 'done' : index === at ? 'now' : '', t(`shareStep_${name}`));
    if (index === at) item.setAttribute('aria-current', 'step');
    const mark = element('span', 'share-mark');
    if (index < at) mark.append(icon('check'));
    item.prepend(mark);
    if (index === at && page.state.progress !== undefined) item.append(Object.assign(element('progress', 'share-progress'), { value: page.state.progress }));
    return item;
  }));
  return [list, button(t('cancel'), page.stop)];
};

const shared = (page: SharePage): HTMLElement[] => {
  const { url = '', connected, reached } = page.state;
  const link = element('div', 'share-link');
  const field = element('input');
  field.readOnly = true;
  field.value = url;
  field.setAttribute('aria-label', t('shareLink'));
  field.addEventListener('focus', () => field.select());
  link.append(field, button(t('shareCopy'), (made) => {
    void copyText(url).then(() => {
      made.textContent = t('copied');
      window.setTimeout(() => { made.textContent = t('shareCopy'); }, 2000);
    });
  }, 'primary'), button(t('openInBrowser'), () => { window.open(url, '_blank', 'noopener'); }));
  const phone = element('div', 'share-phone');
  phone.append(code(url) as unknown as HTMLElement, element('p', '', t('sharePhone')));
  const trouble = !connected ? 'shareLost' : !reached ? 'shareUnreached' : null;
  return [
    ...(trouble ? [Object.assign(element('p', 'share-trouble', t(trouble)), { role: 'status' })] : []),
    element('p', '', t('shareOnHint')), link, phone,
    element('p', 'share-hint', t('shareUpdate')),
    button(t('shareStop'), page.stop, 'danger share-stop'),
  ];
};

export const renderSharePage = (target: HTMLElement, page: SharePage): { dispose(): void } => {
  const { status } = page.state;
  const view = element('div', 'share-page');
  const title = element('h1', '', t(status === 'on' ? 'shareOn' : page.building || status === 'starting' ? 'shareStarting' : 'shareTitle').replace('{name}', () => page.name));
  if (status === 'on') title.prepend(element('span', page.state.connected ? 'share-dot' : 'share-dot lost'));
  view.append(title, ...(status === 'on' ? shared(page) : page.building || status === 'starting' ? during(page) : before(page)));
  target.replaceChildren(view);
  return { dispose: () => view.remove() };
};
