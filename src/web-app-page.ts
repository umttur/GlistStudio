import { icon, type IconName } from './icons';
import { t } from './localization';

// A web build running in a tab of its own (Run Web Version, web-build.ts), in a
// frame served from this computer. The frame is another site to the studio, so
// Chromium gives it a process of its own: an app that hangs leaves the studio
// working, and one that runs has no way into it. What the app prints comes as
// messages from the page (web-build.ts), which also answers when asked whether
// it still does.
//
// A frame taken out of the page starts over, so it is only ever moved, with
// moveBefore(), into the side that shows the tab, and into a hidden place while
// none does, where it stops drawing as a browser's tab in the background does.

export interface WebAppPage {
  name: string;
  // Where a browser on this computer opens it.
  url: string;
  // The app started from its page for the tab; print takes what it prints from then on.
  start(address: string, print: (text: string) => void): void;
  restart(): void;
  // Closed with its tab.
  stop(): void;
  frame: HTMLIFrameElement;
  // Opens Share Online, and whether the app is shared now.
  share(): void;
  shared: boolean;
  error?: string;
}

const parking = document.createElement('div');
parking.hidden = true;
document.body.append(parking);

// Safari has no moveBefore(): in the browser build there, the app starts over.
const move = (frame: HTMLElement, place: HTMLElement & { moveBefore?(node: Node, before: Node | null): void }): void => {
  if (place.moveBefore) place.moveBefore(frame, null);
  else place.append(frame);
};

// While something is dragged in the studio, such as an edge between two sides
// or a tab, the frames let the pointer through to it (index.css).
let pressed = false;
let dragged = false;
const hold = (change: () => void) => (): void => {
  change();
  document.documentElement.classList.toggle('pointer-held', pressed || dragged);
};
window.addEventListener('pointerdown', hold(() => { pressed = true; }), true);
for (const over of ['pointerup', 'pointercancel']) window.addEventListener(over, hold(() => { pressed = false; }), true);
window.addEventListener('dragstart', hold(() => { dragged = true; }), true);
for (const over of ['dragend', 'drop']) window.addEventListener(over, hold(() => { dragged = false; }), true);

export const createWebAppPage = (share: () => void): WebAppPage => {
  const frame = document.createElement('iframe');
  frame.className = 'web-app-frame';
  // Its own page and what games use; never the window it is in.
  frame.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-pointer-lock allow-popups allow-popups-to-escape-sandbox allow-forms allow-modals allow-downloads');
  frame.allow = 'autoplay; fullscreen; gamepad; clipboard-write; accelerometer; gyroscope';
  // The keys go to the app once it is there, as they do to a program that starts.
  frame.addEventListener('load', () => frame.focus());
  parking.append(frame);
  let print: (text: string) => void = () => undefined;
  let answered: () => void = () => undefined;
  const listen = (event: MessageEvent<{ glistStudioOutput?: unknown; glistStudioHere?: unknown } | null>): void => {
    if (event.source !== frame.contentWindow || !event.data) return;
    const text = event.data.glistStudioOutput;
    if (typeof text === 'string') print(text);
    if (event.data.glistStudioHere) answered();
  };
  window.addEventListener('message', listen);
  // Before the app is left. In an endless loop it answers nothing, not even
  // that it should go: its next page would wait for it for good, and once
  // closed it would run on unseen, so its process is ended.
  const letGo = async (): Promise<void> => {
    if (!frame.src) return;
    const answers = await new Promise<boolean>((resolve) => {
      answered = () => resolve(true);
      window.setTimeout(() => resolve(false), 1000);
      frame.contentWindow?.postMessage({ glistStudioAsks: true }, '*');
    });
    if (!answers) await window.glistAPI.endWebApp();
  };
  // Asked twice, only the last loads.
  let turn = 0;
  const load = async (address: string): Promise<void> => {
    turn += 1;
    const mine = turn;
    await letGo();
    if (mine === turn) frame.src = address;
  };
  return {
    name: '',
    url: '',
    frame,
    share,
    shared: false,
    start: (address, printer) => {
      print = printer;
      void load(address);
    },
    restart: () => { void load(frame.src); },
    stop: () => {
      turn += 1;
      void letGo().finally(() => {
        window.removeEventListener('message', listen);
        frame.remove();
      });
    },
  };
};

export const renderWebAppPage = (target: HTMLElement, page: WebAppPage): { dispose(): void } => {
  const view = document.createElement('div');
  view.className = 'web-app';
  const bar = document.createElement('div');
  bar.className = 'web-app-bar';
  const address = document.createElement('span');
  address.className = 'web-app-address';
  address.textContent = page.url;
  const button = (name: IconName, label: string, run: () => void): HTMLButtonElement => {
    const made = document.createElement('button');
    made.type = 'button';
    made.className = 'readme-github';
    made.append(icon(name), Object.assign(document.createElement('span'), { textContent: label }));
    made.addEventListener('click', run);
    return made;
  };
  bar.append(
    address,
    button('refresh', t('webRestart'), () => page.restart()),
    button('link-external', t('openInBrowser'), () => { window.open(page.url, '_blank', 'noopener'); }),
    button('broadcast', t(page.shared ? 'shareIsOn' : 'share'), page.share),
  );
  const stage = document.createElement('div');
  stage.className = 'web-app-stage';
  view.append(bar, stage);
  target.replaceChildren(view);
  move(page.frame, stage);
  return {
    dispose: () => {
      // Unless another side has taken it already.
      if (page.frame.parentElement === stage) move(page.frame, parking);
      view.remove();
    },
  };
};
