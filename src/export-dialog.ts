import { t } from './localization';

// Run > Export's dialog: what to export for, and what the app is called and
// known by (export-settings.ts), saved with the project by Save and by Export.
// The icon is the app's own, assets/images/appicon/icon.png; the sizes systems
// want it in are drawn here, as only the window can draw.

const part = <T extends HTMLElement>(id: string): T => document.querySelector<T>(`#export-${id}`) as T;
const sizes = [16, 24, 32, 48, 64, 128, 256, 512, 1024];

const loadPicture = (address: string): Promise<HTMLImageElement> => new Promise((resolve, reject) => {
  const picture = new Image();
  picture.onload = () => resolve(picture);
  picture.onerror = () => reject(new Error(t('exportIconFailed')));
  picture.src = address;
});

// The picture whole in the middle of a square, as a PNG in base64.
const square = (picture: HTMLImageElement, size: number): string => {
  const canvas = Object.assign(document.createElement('canvas'), { width: size, height: size });
  const context = canvas.getContext('2d') as CanvasRenderingContext2D;
  const scale = size / Math.max(picture.naturalWidth, picture.naturalHeight);
  const [width, height] = [picture.naturalWidth * scale, picture.naturalHeight * scale];
  context.imageSmoothingQuality = 'high';
  context.drawImage(picture, (size - width) / 2, (size - height) / 2, width, height);
  return canvas.toDataURL('image/png').replace(/^data:image\/png;base64,/, '');
};

export const setUpExport = (go: (target: 'desktop' | 'web', icons: Record<number, string>) => void): { show(): Promise<void> } => {
  const dialog = part<HTMLDialogElement>('dialog');
  const form = part<HTMLFormElement>('form');
  const [name, id, version, build, isConsole] = ['name', 'id', 'version', 'build', 'console'].map((each) => part<HTMLInputElement>(each));
  const preview = part<HTMLImageElement>('icon');
  const iconFile = part<HTMLInputElement>('icon-file');
  const message = part<HTMLParagraphElement>('message');
  let system: GlistExportState['system'] = 'Windows';
  let picture: HTMLImageElement | null = null;
  // Chosen here and not saved yet.
  let changed = false;
  let busy = false;

  const target = (): 'desktop' | 'web' => (form.querySelector<HTMLInputElement>('input[name="export-target"]:checked')?.value === 'web' ? 'web' : 'desktop');
  const describe = (): void => {
    part('system').textContent = system;
    part('hint').textContent = target() === 'web' ? t('exportWebHint') : t('exportHereHint').replace('{system}', system);
    part('console-row').hidden = target() === 'web';
  };
  const setPicture = (next: HTMLImageElement | null): void => {
    picture = next;
    if (next) preview.src = next.src;
    else preview.removeAttribute('src');
  };
  // True once saved; what is wrong is said in the dialog.
  const save = async (): Promise<boolean> => {
    if (busy) return false;
    busy = true;
    message.textContent = '';
    try {
      await window.glistAPI.setExportSettings(
        { name: name.value, id: id.value, version: version.value, build: Number(build.value), console: isConsole.checked },
        changed && picture ? square(picture, Math.min(1024, Math.max(picture.naturalWidth, picture.naturalHeight))) : undefined,
      );
      changed = false;
      return true;
    } catch (error) {
      message.textContent = error instanceof Error ? error.message : String(error);
      return false;
    } finally {
      busy = false;
    }
  };

  form.addEventListener('change', describe);
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    void save().then((saved) => {
      if (!saved) return;
      dialog.close();
      // None larger than the picture, but for the ones every system asks for.
      const largest = picture ? Math.max(256, picture.naturalWidth, picture.naturalHeight) : 0;
      const icon = picture;
      go(target(), icon ? Object.fromEntries(sizes.filter((size) => size <= largest).map((size) => [size, square(icon, size)])) : {});
    });
  });
  part('save').addEventListener('click', () => { if (form.reportValidity()) void save().then((saved) => { if (saved) dialog.close(); }); });
  part('cancel').addEventListener('click', () => dialog.close());
  part('change-icon').addEventListener('click', () => iconFile.click());
  iconFile.addEventListener('change', () => {
    const file = iconFile.files?.[0];
    iconFile.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      loadPicture(String(reader.result)).then((next) => { setPicture(next); changed = true; message.textContent = ''; }, (error: Error) => { message.textContent = error.message; });
    };
    reader.readAsDataURL(file);
  });

  return {
    show: async () => {
      message.textContent = '';
      changed = false;
      setPicture(null);
      let state: GlistExportState | null = null;
      try {
        state = await window.glistAPI.exportState();
        const { settings } = state;
        system = state.system;
        name.value = settings.name;
        id.value = settings.id;
        version.value = settings.version;
        build.value = String(settings.build);
        isConsole.checked = settings.console;
        if (state.icon) {
          const image = await window.glistAPI.readImage(state.icon);
          setPicture(await loadPicture(`data:${image.type};base64,${image.data}`));
        }
      } catch (error) {
        message.textContent = error instanceof Error ? error.message : String(error);
      }
      // Settings that cannot be read are not saved over.
      [part<HTMLButtonElement>('save'), part<HTMLButtonElement>('go')].forEach((button) => { button.disabled = !state; });
      describe();
      if (!dialog.open) dialog.showModal();
      name.focus();
    },
  };
};
