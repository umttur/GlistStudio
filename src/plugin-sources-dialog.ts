import { confirmDialog } from './confirm-dialog';
import { t } from './localization';

// The Plugin Sources dialog, from the Plugins view's header: the sources the
// view lists plugins from beside GlistPlugins, what each one gives or why it
// cannot be read, and a form to add one (plugin-sources.ts). Adding a source
// that is there already changes its server's access token.

const part = <T extends HTMLElement>(id: string): T => document.querySelector<T>(`#plugin-source${id}`) as T;
const shown = (address: string): string => address.replace(/^https?:\/\//, '');
const server = (address: string): string => new URL(address).origin;

// changed: a source was added or removed, so the view lists its plugins again.
export const setUpPluginSources = (changed: () => void): { show(): void } => {
  const dialog = part<HTMLDialogElement>('s-dialog');
  const form = part<HTMLFormElement>('-form');
  const list = part<HTMLUListElement>('s-list');
  const address = part<HTMLInputElement>('-address');
  const token = part<HTMLInputElement>('-token');
  const tokenPage = part<HTMLButtonElement>('-token-page');
  const message = part<HTMLParagraphElement>('-message');
  const add = part<HTMLButtonElement>('-add');
  let sources: GlistPluginSource[] = [];
  let page = '';
  let busy = false;

  const say = (text: string, working = false): void => {
    message.textContent = text;
    message.classList.toggle('busy', working);
  };
  const row = (text: string, detail: string, failed: boolean, buttons: Array<{ label: string; run: () => void }>): HTMLLIElement => {
    const item = document.createElement('li');
    const words = document.createElement('div');
    words.append(
      Object.assign(document.createElement('strong'), { textContent: text }),
      Object.assign(document.createElement('span'), { textContent: detail, className: failed ? 'failed' : '' }),
    );
    item.append(words, ...buttons.map(({ label, run }) => {
      const button = Object.assign(document.createElement('button'), { type: 'button', textContent: label, disabled: busy });
      button.addEventListener('click', run);
      return button;
    }));
    return item;
  };
  const describe = (): void => {
    add.disabled = busy;
    tokenPage.hidden = !page;
    list.replaceChildren(row('github.com/GlistPlugins', t('pluginSourceBuiltIn'), false, []), ...sources.map((source) => row(
      shown(source.address),
      source.error ?? [t('pluginSourceCount').replace('{count}', String(source.plugins)), ...(source.token ? [t('pluginSourceWithToken')] : [])].join(' · '),
      Boolean(source.error),
      [
        ...(server(source.address) === 'https://github.com' ? [] : [{ label: t('pluginSourceChangeToken'), run: () => { address.value = source.address; token.value = ''; token.focus(); } }]),
        { label: t('pluginRemove'), run: () => { void remove(source); } },
      ],
    )));
  };
  const load = async (): Promise<void> => {
    sources = await window.glistAPI.pluginSources().catch((): GlistPluginSource[] => []);
    describe();
  };

  const remove = async (source: GlistPluginSource): Promise<void> => {
    const last = source.token && !sources.some((other) => other !== source && server(other.address) === server(source.address));
    if (!(await confirmDialog([t('pluginSourceRemove').replace('{source}', shown(source.address)), ...(last ? [t('pluginSourceRemoveToken')] : [])].join(' ')))) return;
    await window.glistAPI.removePluginSource(source.address).catch((error: Error) => say(error.message));
    await load();
    changed();
  };

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (busy) return;
    busy = true;
    page = '';
    say(t('pluginWorking'), true);
    describe();
    void window.glistAPI.addPluginSource(address.value, token.value)
      .catch((error: Error): GlistPluginSourceResult => ({ success: false, message: error.message }))
      .then(async (result) => {
        busy = false;
        page = result.tokenPage ?? '';
        say(result.message);
        if (result.success) {
          form.reset();
          await load();
          changed();
        } else {
          describe();
          (page ? token : address).focus();
        }
      });
  });
  tokenPage.addEventListener('click', () => { window.open(page, '_blank', 'noopener'); });
  part<HTMLButtonElement>('s-close').addEventListener('click', () => dialog.close());
  // A token typed and not added is not left in the window.
  dialog.addEventListener('close', () => { form.reset(); });

  return {
    show: () => {
      page = '';
      say('');
      describe();
      dialog.showModal();
      address.focus();
      void load();
    },
  };
};
