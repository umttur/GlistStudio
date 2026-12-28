import type { ExportChoice } from './exported-page';
import { t } from './localization';

// Run > Export's dialog: what to export for, and what the app is called and
// known by (export-settings.ts), saved with the project by Save and by Export.
// The icon is the app's own, assets/images/appicon/icon.png; the sizes systems
// want it in are drawn here, as only the window can draw. Which key an app for
// Android is signed with, and which team signs one for iOS, is this computer's
// own matter, so it is kept here rather than with the project, and passwords nowhere.

const part = <T extends HTMLElement>(id: string): T => document.querySelector<T>(`#export-${id}`) as T;
const sizes = [16, 24, 32, 48, 64, 128, 256, 512, 1024];

const loadPicture = (address: string): Promise<HTMLImageElement> => new Promise((resolve, reject) => {
  const picture = new Image();
  picture.onload = () => resolve(picture);
  picture.onerror = () => reject(new Error(t('exportIconFailed')));
  picture.src = address;
});

// The picture whole in the middle of a square, as a PNG in base64; with a color
// behind it, for iOS, which takes no see-through icons.
const square = (picture: HTMLImageElement, size: number, behind?: string): string => {
  const canvas = Object.assign(document.createElement('canvas'), { width: size, height: size });
  const context = canvas.getContext('2d') as CanvasRenderingContext2D;
  const scale = size / Math.max(picture.naturalWidth, picture.naturalHeight);
  const [width, height] = [picture.naturalWidth * scale, picture.naturalHeight * scale];
  context.imageSmoothingQuality = 'high';
  if (behind) {
    context.fillStyle = behind;
    context.fillRect(0, 0, size, size);
  }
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
const appleStorage = (projectRoot: string): string => `glist-studio-ios-export:${projectRoot}`;
const remembered = <T>(key: string): Partial<T> => {
  try { return JSON.parse(window.localStorage.getItem(key) ?? '{}') ?? {}; } catch { return {}; }
};
const remember = (key: string, value: object): void => {
  try { window.localStorage.setItem(key, JSON.stringify(value)); } catch { /* Storage may be unavailable. */ }
};

export type ExportRequest = Parameters<typeof window.glistAPI.exportProject>;
// What to have chosen when it opens, rather than what was chosen last.
export interface ExportPreset extends ExportChoice { target: GlistExportTarget }

export const setUpExport = (
  projectRoot: () => string, go: (...request: ExportRequest) => void, showLast: (made: GlistExported) => void,
): { show(preset?: ExportPreset): Promise<void> } => {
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
  const reason = part<HTMLInputElement>('reason');
  const reasonPart = part<HTMLFieldSetElement>('reason-part');
  const macs = part<HTMLSelectElement>('macs');
  const iosFor = part<HTMLSelectElement>('ios-for');
  const team = part<HTMLInputElement>('team');
  const teamPart = part<HTMLFieldSetElement>('team-part');
  const signing = part<HTMLSelectElement>('signing');
  const ownKey = part<HTMLFieldSetElement>('own-key');
  const [keyFile, keyAlias, keyPassword, keyOwnPassword, keyPicker] = ['key-file', 'key-alias', 'key-password', 'key-own-password', 'key-picker'].map((each) => part<HTMLInputElement>(each));
  const [last, buildHint, nextBuild] = ['last', 'build-hint', 'next-build'].map((each) => part<HTMLButtonElement>(each));
  let system: GlistExportState['system'] = 'Windows';
  let downloads = false;
  let before: Pick<GlistExportState, 'last' | 'stores'> = { last: null, stores: {} };
  let picture: HTMLImageElement | null = null;
  // Chosen here and not saved yet.
  let changed = false;
  let busy = false;

  const target = (): GlistExportTarget => (form.querySelector<HTMLInputElement>('input[name="export-target"]:checked')?.value ?? 'desktop') as GlistExportTarget;
  // Stores take a build number once: Apple's for each version, Google's for good.
  const usedBuild = (): number | null => {
    const used = target() === 'ios' && iosFor.value === 'store' ? before.stores.ios : target() === 'android' && signing.value === 'own' ? before.stores.android : undefined;
    if (!used || (target() === 'ios' && used.version !== version.value.trim())) return null;
    return Number(build.value) <= used.build ? used.build : null;
  };
  const describe = (): void => {
    part('system').textContent = system;
    part('hint').textContent = { web: t('exportWebHint'), android: t('exportAndroidHint'), ios: t('exportIosHint'), desktop: t('exportHereHint').replace('{system}', system) }[target()];
    part('console-row').hidden = target() !== 'desktop';
    part('mac').hidden = target() !== 'desktop' || system !== 'macOS';
    part('macs-hint').textContent = t(macs.value === 'this' ? 'exportThisMacHint' : downloads ? 'exportEveryMacDownloads' : 'exportEveryMacHint');
    part('phone').hidden = target() !== 'android' && target() !== 'ios';
    dialog.querySelectorAll<HTMLElement>('.export-android').forEach((each) => { each.hidden = target() !== 'android'; });
    part('key').hidden = target() !== 'android';
    part('apple').hidden = target() !== 'ios';
    part('ios-hint').textContent = t(({ simulator: 'exportSimulatorHint', devices: 'exportDevicesHint', store: 'exportStoreHint' } as const)[iosFor.value as GlistAppleExport['for']]);
    part('signing-hint').textContent = t(signing.value === 'own' ? 'exportOwnKeyHint' : 'exportTestKeyHint');
    const used = usedBuild();
    part('build-used').hidden = used === null;
    if (used !== null) {
      buildHint.textContent = t('exportBuildUsed').replace('{build}', String(used));
      nextBuild.textContent = t('exportBuildNext').replace('{next}', String(used + 1));
    }
    // Fields that do not show are not asked for either.
    const shows = (fields: HTMLFieldSetElement, show: boolean): void => { fields.hidden = !show; fields.disabled = !show; };
    shows(ownKey, target() === 'android' && signing.value === 'own');
    shows(teamPart, target() === 'ios' && iosFor.value !== 'simulator');
    shows(reasonPart, target() === 'ios' && permissions.some((box) => box.checked && ['camera', 'microphone', 'location'].includes(box.value)));
  };
  const say = (text: string, good = false): void => {
    message.textContent = text;
    message.classList.toggle('busy', good);
  };
  const readSigning = (): void => {
    const key = remembered<{ own: boolean; file: string; alias: string }>(keyStorage(projectRoot()));
    signing.value = key.own ? 'own' : 'test';
    keyFile.value = key.file ?? '';
    keyAlias.value = key.alias ?? 'upload';
    keyPassword.value = '';
    keyOwnPassword.value = '';
    const apple = remembered<GlistAppleExport>(appleStorage(projectRoot()));
    iosFor.value = apple.for ?? 'simulator';
    team.value = apple.team ?? '';
  };
  const rememberSigning = (): void => {
    remember(keyStorage(projectRoot()), { own: signing.value === 'own', file: keyFile.value.trim(), alias: keyAlias.value.trim() });
    remember(appleStorage(projectRoot()), { for: iosFor.value, team: team.value });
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
          name: name.value, id: id.value, version: version.value, build: Number(build.value), console: isConsole.checked, universal: macs.value === 'every',
          orientation: orientation.value as GlistExportSettings['orientation'], fullscreen: fullscreen.checked,
          permissions: [...permissions.filter((box) => box.checked).map((box) => box.value), ...otherPermissions.value.split(/[\s,;]+/).filter(Boolean)],
          reason: reason.value,
        },
        changed && picture ? square(picture, Math.min(1024, Math.max(picture.naturalWidth, picture.naturalHeight))) : undefined,
      );
      changed = false;
      rememberSigning();
      return true;
    } catch (error) {
      say(error instanceof Error ? error.message : String(error));
      return false;
    } finally {
      busy = false;
    }
  };

  form.addEventListener('change', describe);
  [version, build].forEach((field) => field.addEventListener('input', describe));
  nextBuild.addEventListener('click', () => {
    build.value = String((usedBuild() ?? Number(build.value)) + 1);
    describe();
    build.focus();
  });
  last.addEventListener('click', () => {
    dialog.close();
    if (before.last) showLast(before.last);
  });
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    void save().then((saved) => {
      if (!saved) return;
      dialog.close();
      const icon = picture;
      const color = icon ? cornerColor(icon) : undefined;
      if (target() === 'ios') {
        go('ios', icon ? { 1024: square(icon, 1024, color) } : {}, { apple: { for: iosFor.value as GlistAppleExport['for'], team: team.value } });
        return;
      }
      // None larger than the picture, but for the ones every system asks for.
      const largest = icon ? Math.max(256, icon.naturalWidth, icon.naturalHeight) : 0;
      const icons = icon ? Object.fromEntries(sizes.filter((size) => size <= largest).map((size) => [size, square(icon, size)])) : {};
      if (target() !== 'android') { go(target(), icons); return; }
      go('android', icons, {
        iconColor: color,
        ...(signing.value === 'own'
          ? { key: { file: keyFile.value.trim(), alias: keyAlias.value.trim(), password: keyPassword.value, ...(keyOwnPassword.value ? { keyPassword: keyOwnPassword.value } : {}) } } : {}),
      });
    });
  });
  part('save').addEventListener('click', () => { if ([name, id, version, build].every((field) => field.reportValidity())) void save().then((saved) => { if (saved) dialog.close(); }); });
  part('cancel').addEventListener('click', () => dialog.close());
  part('change-icon').addEventListener('click', () => iconFile.click());
  team.addEventListener('input', () => { team.value = team.value.toUpperCase(); });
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
        rememberSigning();
        say(t('exportKeyMade').replace('{file}', () => keyFile.value), true);
      } catch (error) {
        say(error instanceof Error ? error.message : String(error));
      }
    });
  });

  return {
    show: async (preset) => {
      say('');
      changed = false;
      setPicture(null);
      readSigning();
      if (preset) {
        form.querySelectorAll<HTMLInputElement>('input[name="export-target"]').forEach((radio) => { radio.checked = radio.value === preset.target; });
        iosFor.value = preset.iosFor ?? iosFor.value;
        signing.value = preset.signing ?? signing.value;
      }
      let state: GlistExportState | null = null;
      try {
        state = await window.glistAPI.exportState();
        const { settings } = state;
        system = state.system;
        downloads = state.downloads;
        before = state;
        // Apple's tools are for Macs only.
        part('ios').hidden = system !== 'macOS';
        name.value = settings.name;
        id.value = settings.id;
        version.value = settings.version;
        build.value = String(settings.build);
        isConsole.checked = settings.console;
        macs.value = preset?.universal ?? settings.universal ? 'every' : 'this';
        part('this-mac').textContent = t('exportThisMac').replace('{processor}', state.processor);
        orientation.value = settings.orientation;
        fullscreen.checked = settings.fullscreen;
        reason.value = settings.reason;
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
      last.hidden = !state?.last;
      last.textContent = t('exportLast').replace('{file}', () => state?.last?.files[0].split(/[\\/]/).pop() ?? '');
      describe();
      if (!dialog.open) dialog.showModal();
      name.focus();
    },
  };
};
