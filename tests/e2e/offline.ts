import { fakeFolder, fakeInternet } from './fake-cloudflared.mjs';

// Imported by serve.ts before the backend: a flow's shared app (share.mjs) is
// never online, so its link is answered by its stand-in for cloudflared.
globalThis.fetch = fakeInternet(fakeFolder(process.env.GLIST_STUDIO_HOME ?? ''), globalThis.fetch) as typeof fetch;
