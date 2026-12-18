/** Longest edge of a photo after scaling down, in pixels. */
export const PHOTO_EDGE = 1600;

/** Width and height that fit into `edge` without changing the proportions; never larger than the original. */
export function fitWithin(width: number, height: number, edge: number = PHOTO_EDGE): { width: number; height: number } {
  const factor = Math.min(1, edge / Math.max(width, height, 1));
  return { width: Math.max(1, Math.round(width * factor)), height: Math.max(1, Math.round(height * factor)) };
}

/**
 * Scales a photo down to a JPEG before it is sent: phone photos are far larger than a report
 * needs. Whatever goes wrong, the original file is sent instead.
 */
export async function downscalePhoto(file: File): Promise<File> {
  try {
    const bitmap = await createImageBitmap(file);
    const size = fitWithin(bitmap.width, bitmap.height);
    const canvas = document.createElement('canvas');
    canvas.width = size.width;
    canvas.height = size.height;
    const context = canvas.getContext('2d');
    if (!context) return file;
    context.drawImage(bitmap, 0, 0, size.width, size.height);
    bitmap.close();
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.8));
    if (!blob || blob.size >= file.size) return file;
    return new File([blob], file.name.replace(/\.[^.]+$/, '') + '.jpg', { type: 'image/jpeg' });
  } catch {
    return file;
  }
}
