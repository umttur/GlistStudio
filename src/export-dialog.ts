import { t } from './localization';

// Run > Export's dialog: what to export for, and what the app is called and
// known by (export-settings.ts), saved with the project by Save and by Export.
// The icon is the app's own, assets/images/appicon/icon.png; the sizes systems
// want it in are drawn here, as only the window can draw. Which key an app for
// Android is signed with is this computer's own matter, so it is kept here
// rather than with the project, and its passwords nowhere.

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

// The color of the picture's corner, which goes on behind the icon where a phone
// cuts it to a shape of its own; white when it is see-through there.
const cornerColor = (picture: HTMLImageElement): string => {
  const canvas = Object.assign(document.createElement('canvas'), { width: 64, height: 64 });
  const context = canvas.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D;
  context.drawImage(picture, 0, 0, 64, 64);
  const [red, green, blue, alpha] = context.getImageData(0, 0, 1, 1).data;
  return alpha < 250 ? '#ffffff' : `#${[red, green, blue].map((value) => value.toString(16).padStart(2, '0')).join('')}`;
};

const keyStorage = (projectRoot: string): string => `glist-studio-android-key:${projectRoot}`;

export type ExportRequest = Parameters<typeof window.glistAPI.exportProject>;

export const setUpExport = (projectRoot: () => string, go: (...request: ExportRequest) => void): { show(): Promise<void> } => {
  const dialog = part<HTMLDialogElement>('dialog');
  const form = part<HTMLFormElement>('form');
  const [name, id, version, build, isConsole] = ['name', 'id', 'version', 'build', 'console'].map((each) => part<HTMLInputElement>(each));
  const preview = part<HTMLImageElement>('icon');
  const iconFile = part<HTMLInputElement>('icon-file');
  const message = part<HTMLParagraphElement>('message');
  const orientation = part<HTMLSelectElement>('orientation');
  const fullscreen = part<HTMLInputElement>('fullscreen');
  const permissions = [...dialog.querySelectorAll<HTMLInputElement>('.export-permissions input')];
  const otherPermissions = part<HTMLInputElement>('other-permissions');
  const signing = part<HTMLSelectElement>('signing');
  const ownKey = part<HTMLFieldSetElement>('own-key');
  const [keyFile, keyAlias, keyPassword, keyOwnPassword, keyPicker] = ['key-file', 'key-alias', 'key-password', 'key-own-password', 'key-picker'].map((each) => part<HTMLInputElement>(each));
  let system: GlistExportState['system'] = 'Windows';
  let picture: HTMLImageElement | null = null;
  // Chosen here and not saved yet.
  let changed = false;
  let busy = false;

  const target = (): GlistExportTarget => (form.querySelector<HTMLInputElement>('input[name="export-target"]:checked')?.value ?? 'desktop') as GlistExportTarget;
  const describe = (): void => {
    part('system').textContent = system;
    part('hint').textContent = { web: t('exportWebHint'), android: t('exportAndroidHint'), desktop: t('exportHereHint').replace('{system}', system) }[target()];
    part('console-row').hidden = target() !== 'desktop';
    part('phone').hidden = target() !== 'android';
    part('key').hidden = target() !== 'android';
    // Fields that do not show are not asked for either.
    ownKey.hidden = signing.value !== 'own';
    ownKey.disabled = ownKey.hidden || target() !== 'android';
  };
  const say = (text: string, good = false): void => {
    message.textContent = text;
    message.classList.toggle('busy', good);
  };
  const readKey = (): void => {
    let saved: { own?: boolean; file?: string; alias?: string } = {};
    try { saved = JSON.parse(window.localStorage.getItem(keyStorage(projectRoot())) ?? '{}'); } catch { /* None is remembered. */ }
    signing.value = saved.own ? 'own' : 'test';
    keyFile.value = saved.file ?? '';
    keyAlias.value = saved.alias ?? 'upload';
    keyPassword.value = '';
    keyOwnPassword.value = '';
  };
  const rememberKey = (): void => {
    try {
      window.localStorage.setItem(keyStorage(projectRoot()), JSON.stringify({ own: signing.value === 'own', file: keyFile.value.trim(), alias: keyAlias.value.trim() }));
    } catch { /* Storage may be unavailable. */ }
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
    say('');
    try {
      await window.glistAPI.setExportSettings(
        {
          name: name.value, id: id.value, version: version.value, build: Number(build.value), console: isConsole.checked,
          orientation: orientation.value as GlistExportSettings['orientation'], fullscreen: fullscreen.checked,
          permissions: [...permissions.filter((box) => box.checked).map((box) => box.value), ...otherPermissions.value.split(/[\s,;]+/).filter(Boolean)],
        },
        changed && picture ? square(picture, Math.min(1024, Math.max(picture.naturalWidth, picture.naturalHeight))) : undefined,
      );
      changed = false;
      rememberKey();
      return true;
    } catch (error) {
      say(error instanceof Error ? error.message : String(error));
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
      const icons = icon ? Object.fromEntries(sizes.filter((size) => size <= largest).map((size) => [size, square(icon, size)])) : {};
      if (target() !== 'android') { go(target(), icons); return; }
      go('android', icons, icon ? cornerColor(icon) : undefined, signing.value === 'own'
        ? { file: keyFile.value.trim(), alias: keyAlias.value.trim(), password: keyPassword.value, ...(keyOwnPassword.value ? { keyPassword: keyOwnPassword.value } : {}) } : undefined);
    });
  });
  part('save').addEventListener('click', () => { if ([name, id, version, build].every((field) => field.reportValidity())) void save().then((saved) => { if (saved) dialog.close(); }); });
  part('cancel').addEventListener('click', () => dialog.close());
  part('change-icon').addEventListener('click', () => iconFile.click());
  iconFile.addEventListener('change', () => {
    const file = iconFile.files?.[0];
    iconFile.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      loadPicture(String(reader.result)).then((next) => { setPicture(next); changed = true; say(''); }, (error: Error) => say(error.message));
    };
    reader.readAsDataURL(file);
  });
  // A page in a browser does not learn where a file is, so there its path is typed.
  part('choose-key').hidden = !window.glistFiles;
  part('choose-key').addEventListener('click', () => keyPicker.click());
  keyPicker.addEventListener('change', () => {
    const file = keyPicker.files?.[0];
    if (file && window.glistFiles) keyFile.value = window.glistFiles.pathForFile(file);
    keyPicker.value = '';
  });
  // Named after the app's ID, so the settings are saved first.
  part('new-key').addEventListener('click', () => {
    void save().then(async (saved) => {
      if (!saved) return;
      try {
        keyFile.value = await window.glistAPI.createSigningKey(keyAlias.value.trim(), keyPassword.value);
        rememberKey();
        say(t('exportKeyMade').replace('{file}', () => keyFile.value), true);
      } catch (error) {
        say(error instanceof Error ? error.message : String(error));
      }
    });
  });

  return {
    show: async () => {
      say('');
      changed = false;
      setPicture(null);
      readKey();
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
        orientation.value = settings.orientation;
        fullscreen.checked = settings.fullscreen;
        permissions.forEach((box) => { box.checked = settings.permissions.includes(box.value); });
        otherPermissions.value = settings.permissions.filter((each) => !permissions.some((box) => box.value === each)).join(' ');
        if (state.icon) {
          const image = await window.glistAPI.readImage(state.icon);
          setPicture(await loadPicture(`data:${image.type};base64,${image.data}`));
        }
      } catch (error) {
        say(error instanceof Error ? error.message : String(error));
      }
      // Settings that cannot be read are not saved over.
      [part<HTMLButtonElement>('save'), part<HTMLButtonElement>('go')].forEach((button) => { button.disabled = !state; });
      describe();
      if (!dialog.open) dialog.showModal();
      name.focus();
    },
  };
};
