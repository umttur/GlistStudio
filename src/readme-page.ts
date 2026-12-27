// eslint-disable-next-line import/no-unresolved
import { Uri } from 'monaco-editor/editor/editor.api';
// Monaco's own Markdown renderer, the one its hovers use: marked, then DOMPurify
// with the tags and attributes VS Code allows in extensions' Markdown. It is not
// part of Monaco's public API, so a new monaco-editor may move it.
// eslint-disable-next-line import/no-unresolved
import { renderMarkdown } from 'monaco-editor/base/browser/markdownRenderer.js';
import { icon } from './icons';
import { t } from './localization';

// A plugin's README in a tab of its own, opened from the Plugins view. It comes
// from its server or the plugin's folder, so it is never trusted: no commands and no
// scripts, only the HTML Markdown may have. Links open in the browser, and
// images it names by a relative path come from raw.githubusercontent.com, or
// from the GitLab server it is on.

export interface ReadmePage {
  name: string;
  // Its page on GitHub or a GitLab server, for one listed there; empty otherwise.
  url: string;
  readme?: GlistPluginReadme;
  error?: string;
}

// A /blob/ address is GitHub's page about a file; the file itself is on raw.githubusercontent.com.
const blobPage = /^https:\/\/github\.com\/([^/]+\/[^/]+)\/blob\//;

// GitLab's /-/blob/ page has the file itself under /-/raw/.
const gitlabPage = /^(https?:\/\/[^?#]+?)\/-\/blob\//;

// Above the README, staying in sight while it scrolls: its page, in the browser.
const toolbar = (page: ReadmePage): HTMLElement[] => {
  if (!/^https?:\/\//.test(page.url)) return [];
  const github = /^https:\/\/github\.com\//.test(page.url);
  const bar = document.createElement('div');
  bar.className = 'readme-toolbar';
  const open = document.createElement('button');
  open.type = 'button';
  open.className = 'readme-github';
  open.append(...(github ? [icon('github')] : []), Object.assign(document.createElement('span'), { textContent: t(github ? 'readmeOnGithub' : 'openInBrowser') }));
  open.addEventListener('click', () => { window.open(github ? `${page.url}#readme` : page.url, '_blank', 'noopener'); });
  bar.append(open);
  return [bar];
};

export const renderReadmePage = (target: HTMLElement, page: ReadmePage): { dispose(): void } => {
  const line = (text: string): { dispose(): void } => {
    const paragraph = document.createElement('p');
    paragraph.className = 'readme-status';
    paragraph.textContent = text;
    target.replaceChildren(...toolbar(page), paragraph);
    return { dispose: () => undefined };
  };
  if (page.error) return line(`${t('readmeFailed')}: ${page.error}`);
  if (!page.readme) return line(t('readmeLoading'));
  if (!page.readme.text.trim()) return line(t('readmeNone').replace('{name}', page.name));
  const rendered = renderMarkdown(
    { value: page.readme.text, supportHtml: true, isTrusted: false, baseUri: Uri.parse(page.readme.page) },
    { actionHandler: (link) => { if (/^(https?|mailto):/i.test(link)) window.open(link, '_blank', 'noopener'); } },
  );
  rendered.element.querySelectorAll('img').forEach((image) => {
    const source = image.getAttribute('src') ?? '';
    if (blobPage.test(source)) image.setAttribute('src', source.replace(blobPage, 'https://raw.githubusercontent.com/$1/'));
    else if (gitlabPage.test(source)) image.setAttribute('src', source.replace(gitlabPage, '$1/-/raw/'));
  });
  rendered.element.className = 'readme-body';
  target.replaceChildren(...toolbar(page), rendered.element);
  return rendered;
};
