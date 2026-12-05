export const MEDIA_ACCEPT = 'image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm,video/quicktime';

export function validateAttachment(file: File): string | null {
  if (!MEDIA_ACCEPT.split(',').includes(file.type)) return 'Choose a JPG, PNG, WebP or GIF image, or an MP4, MOV or WebM video.';
  if (!file.size) return 'This file is empty. Choose another file.';
  const limit = file.type.startsWith('image/') ? 10 : 20;
  if (file.size > limit * 1024 * 1024) return `${file.type.startsWith('image/') ? 'Images' : 'Videos'} must be ${limit} MB or smaller.`;
  return null;
}

export function readAttachment(file: File): Promise<{ mime: string; data: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve({ mime: file.type, data: String(reader.result).split(',')[1] ?? '' });
    reader.onerror = () => reject(new Error('Could not read this attachment. Choose it again.'));
    reader.onabort = () => reject(new Error('Reading the attachment was interrupted. Please try again.'));
    reader.readAsDataURL(file);
  });
}
