import { ApiError } from './api';

/** The longest side that is sent. The server makes its own smaller copies. */
const side = 1600;

/** Makes a photo small enough for a weak line. Drawing it again also leaves out the place and time a phone writes inside. */
export async function shrink(file: File): Promise<Blob> {
  const address = URL.createObjectURL(file);
  try {
    const picture = new Image();
    picture.src = address;
    await picture.decode().catch(() => {
      throw new ApiError(422, 'unreadable_photo');
    });
    const scale = Math.min(1, side / Math.max(picture.naturalWidth, picture.naturalHeight)),
      canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(picture.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(picture.naturalHeight * scale));
    const pen = canvas.getContext('2d');
    if (!pen) throw new ApiError(422, 'unreadable_photo');
    pen.fillStyle = '#fff'; // JPEG has no see-through parts.
    pen.fillRect(0, 0, canvas.width, canvas.height);
    pen.drawImage(picture, 0, 0, canvas.width, canvas.height);
    const small = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', 0.85));
    if (!small) throw new ApiError(422, 'photo_too_big');
    return small;
  } finally {
    URL.revokeObjectURL(address);
  }
}
