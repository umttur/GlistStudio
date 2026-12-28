// How a project looked when it was last open, to open it the same way again:
// the tabs on each side of the editor and the one in front of each, the side
// that had the keys, the explorer's open folders, and where each file was
// scrolled to and its cursor. Kept in local storage by the project's folder.

export interface ProjectSession {
  groups: Array<{ tabs: string[]; active: string | null }>;
  focused: number;
  expanded: string[];
  // Monaco's view states, by file.
  views: Record<string, unknown>;
}

const storageKey = (root: string): string => `glist-studio-session:${root}`;

// Tabs of files and images come back; a diff, a README or a web build is opened again from where it came.
export const restorableTab = (key: string): boolean => !key.startsWith('diff:') && !key.startsWith('readme:') && !key.startsWith('web:');

export const loadSession = (root: string): ProjectSession | null => {
  try {
    const saved = JSON.parse(window.localStorage.getItem(storageKey(root)) ?? 'null') as Partial<ProjectSession> | null;
    if (!saved || !Array.isArray(saved.groups)) return null;
    const strings = (value: unknown): string[] => (Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string') : []);
    return {
      groups: saved.groups.slice(0, 2).map((group) => {
        const tabs = strings(group?.tabs).filter(restorableTab);
        return { tabs, active: typeof group?.active === 'string' && tabs.includes(group.active) ? group.active : tabs[0] ?? null };
      }).filter((group) => group.tabs.length > 0),
      focused: Number.isInteger(saved.focused) ? saved.focused as number : 0,
      expanded: strings(saved.expanded),
      views: saved.views && typeof saved.views === 'object' ? saved.views : {},
    };
  } catch {
    return null;
  }
};

export const saveSession = (root: string, session: ProjectSession): void => {
  try { window.localStorage.setItem(storageKey(root), JSON.stringify(session)); } catch { /* Storage may be unavailable or full. */ }
};

// What was remembered of a project (its tabs, breakpoints, arguments and the
// like, each under a name ending in its folder) while it was opened with its
// folder in another case, before projects opened as the disk spells them
// (studio-places.ts). Not on Linux, where that is another folder.
export const followSpelling = (root: string, storage: Storage = window.localStorage): void => {
  const inJson = (folder: string): string => JSON.stringify(folder).slice(1, -1);
  try {
    for (const key of Array.from({ length: storage.length }, (_, index) => storage.key(index) ?? '')) {
      const [, start, folder] = /^(glist-studio-[a-z-]+:)(.+)$/.exec(key) ?? [];
      if (!folder || folder === root || folder.toLowerCase() !== root.toLowerCase()) continue;
      if (storage.getItem(start + root) === null) storage.setItem(start + root, (storage.getItem(key) ?? '').split(inJson(folder)).join(inJson(root)));
      storage.removeItem(key);
    }
  } catch { /* Storage may be unavailable or full. */ }
};
