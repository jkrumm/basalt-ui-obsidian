/** How many chart tokens folder colours cycle through, `--basalt-chart-1` on. */
export const FOLDER_TONES = 5

/**
 * The chart token a top folder is dealt, 1 to `FOLDER_TONES`, in the order of `folders`; none for the
 * vault root or a folder not listed, which take the faint ink. The canvas, the key and the settings
 * list all ask here, so one folder has one colour.
 */
export function folderTone(folders: readonly string[], folder: string): number | undefined {
  if (folder === '') return undefined
  const slot = folders.filter((f) => f !== '').indexOf(folder)
  return slot === -1 ? undefined : (slot % FOLDER_TONES) + 1
}
