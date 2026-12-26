// Turns a video this browser cannot show into one it can, here on the device: nothing is uploaded. It is for iPhone
// clips (HEVC) on a computer whose browser has no HEVC. The parts it needs are only fetched when such a clip turns up.
const LONG = 1920; // the longest side of the new video: plenty for an effect, and it keeps a 4K clip from taking for ever
let kit = null;
const load = () =>
  (kit ??= Promise.all([import('../vendor/video/mediabunny.js'), import('../vendor/video/hevc-plugin.js')])
    .then(async ([M, H]) => {
      await H.registerHevcDecoder();
      return M;
    })
    .catch(e => {
      kit = null;
      throw e;
    }));

/** Gives back a new file, or null when this is not a clip that converting would help. onStep gets 0 to 1. */
export async function convertVideo(file, onStep = () => {}, stop = () => false) {
  if (typeof VideoEncoder === 'undefined') return null;
  const M = await load(),
    input = new M.Input({ source: new M.BlobSource(file), formats: M.ALL_FORMATS });
  try {
    const video = await input.getPrimaryVideoTrack().catch(() => null);
    if (!video || !(await video.canDecode())) return null;
    const audio = await input.getPrimaryAudioTrack(),
      w = video.displayWidth,
      h = video.displayHeight,
      k = Math.min(1, LONG / Math.max(w, h)),
      size = { width: Math.round((w * k) / 2) * 2, height: Math.round((h * k) / 2) * 2 },
      bitrate = Math.round(Math.max(2e6, size.width * size.height * 5)),
      codec = await M.getFirstEncodableVideoCodec(['avc', 'vp9', 'vp8'], { ...size, bitrate });
    if (!codec) return null;
    const mp4 = codec === 'avc',
      target = new M.BufferTarget(),
      output = new M.Output({ format: mp4 ? new M.Mp4OutputFormat({ fastStart: 'in-memory' }) : new M.WebMOutputFormat(), target }),
      job = await M.Conversion.init({
        input,
        output,
        // phones also tuck away motion and location tracks: only the picture and the main sound are wanted
        video: t =>
          t === video
            ? { ...size, fit: 'fill', codec, bitrate, frameRate: 30, forceTranscode: true, keyFrameInterval: 1 }
            : { discard: true },
        audio: t => (t === audio ? {} : { discard: true }),
        tags: {},
        showWarnings: false,
      });
    if (!job.isValid || !job.utilizedTracks.includes(video)) return null;
    job.onProgress = p => {
      if (stop()) job.cancel();
      else onStep(p);
    };
    await job.execute();
    const type = mp4 ? 'video/mp4' : 'video/webm';
    return new File([target.buffer], file.name.replace(/\.[^.]*$/, '') + (mp4 ? '.mp4' : '.webm'), { type });
  } finally {
    input.dispose?.();
  }
}
