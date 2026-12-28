import { notifyProgress, type ProgressNotice } from './notifications';

// Something that downloads, with a notice that stays until it has ended and
// shows how far it has come, wherever it was started from. How it ended is
// told by whoever started it. The backend tells how far under the same id
// (download:progress). One that is often over at once waits a moment first.
export const withDownload = async <T>(id: string, text: string, task: () => Promise<T>, wait = 0): Promise<T> => {
  let notice: ProgressNotice | null = null;
  let latest: GlistDownload | null = null;
  const begin = (): void => {
    notice = notifyProgress(text, `download:${id}`);
    if (latest) notice.show(latest);
  };
  const stop = window.glistAPI.onDownload((progress) => {
    if (progress.id !== id) return;
    latest = progress;
    notice?.show(progress);
  });
  const timer = wait ? window.setTimeout(begin, wait) : 0;
  if (!wait) begin();
  try {
    return await task();
  } finally {
    stop();
    window.clearTimeout(timer);
    notice?.end();
  }
};
