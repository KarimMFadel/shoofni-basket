/**
 * Cuts a clip and makes it small in the browser, before it uses the family's
 * data plan. The page loads this only when a clip is about to be sent.
 */
import { BlobSource, BufferTarget, Conversion, Input, MATROSKA, MP4, Mp4OutputFormat, Output, QTFF, Quality, WEBM } from 'mediabunny';

/** This browser can't cut or shrink the clip. */
export class CannotShrink extends Error {}

/** Nobody ever watches more than 720p, and it is 5 to 8 times smaller than what phones record. */
const shortSide = 720,
  bitsPerSecond = 3_000_000;

/** `from` and `to` are milliseconds. */
export async function shrink(file: Blob, from: number, to: number, progress: (part: number) => void): Promise<Blob> {
  if (!('VideoEncoder' in window)) throw new CannotShrink();
  const input = new Input({ source: new BlobSource(file), formats: [MP4, QTFF, WEBM, MATROSKA] });
  try {
    const target = new BufferTarget();
    const work = await Conversion.init({
      input,
      output: new Output({ format: new Mp4OutputFormat(), target }),
      tracks: 'primary',
      trim: { start: from / 1000, end: to / 1000 },
      video: async (track) => {
        const [w, h] = [await track.getDisplayWidth(), await track.getDisplayHeight()];
        const small = Math.min(w, h) <= shortSide ? {} : w < h ? { width: shortSide } : { height: shortSide };
        return { ...small, codec: 'avc', quality: new Quality({ bitrate: bitsPerSecond }), frameRate: 30 };
      },
      // Older Safari can't write sound, but the sound can be taken as it is if a few milliseconds more are fine.
      copy: { shiftTolerance: 0.05, boundaryTolerance: 0.05 },
      tags: () => ({}), // The place and the phone's name stay on the phone.
      showWarnings: false,
    });
    if (!work.isValid || !work.utilizedTracks.some((t) => t.type === 'video')) throw new CannotShrink();
    work.onProgress = progress;
    await work.execute();
    if (!target.buffer) throw new CannotShrink();
    return new Blob([target.buffer], { type: 'video/mp4' });
  } catch (error) {
    throw error instanceof CannotShrink ? error : new CannotShrink('conversion failed', { cause: error });
  } finally {
    input.dispose();
  }
}
