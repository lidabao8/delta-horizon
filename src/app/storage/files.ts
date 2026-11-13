/** Offers `data` to the player as a JSON file to save. */
export function downloadJson(fileName: string, data: unknown): void {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.append(link);
  link.click();
  link.remove();
  // Give the browser a moment to start the download before the link is withdrawn.
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/**
 * Asks the player to choose a JSON file and returns its parsed contents with
 * its name. Resolves to null if they cancel. Rejects with a readable message
 * if the file is not JSON.
 */
export function pickJsonFile(): Promise<{ name: string; data: unknown } | null> {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,application/json';
    input.addEventListener('cancel', () => resolve(null));
    input.addEventListener('change', () => {
      const file = input.files?.[0];
      if (!file) {
        resolve(null);
        return;
      }
      file
        .text()
        .then((text) => resolve({ name: file.name, data: JSON.parse(text) as unknown }))
        .catch(() => reject(new Error(`"${file.name}" is not a file this game can read.`)));
    });
    input.click();
  });
}
