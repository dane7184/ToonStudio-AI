/** Imported images of the open project: relative asset reference -> data URL. */
const urls = new Map<string, string>();

export const projectAssets = {
  replaceAll(entries: Record<string, string>): void {
    urls.clear();
    for (const [ref, url] of Object.entries(entries)) urls.set(ref, url);
  },
  set(ref: string, url: string): void {
    urls.set(ref, url);
  },
  resolve(ref: string): string | null {
    return urls.get(ref) ?? null;
  },
};
