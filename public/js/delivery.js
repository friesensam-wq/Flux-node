// Getting recordings and pictures off the device in a form people can use.
// MP4 (H.264) comes first: iPhone's Photos app, Instagram and TikTok take it, and every desktop plays it.
// WebM is the fallback for browsers that can't record MP4 (Firefox).
export const VIDEO_TYPES = [
  'video/mp4;codecs=avc1.640028',
  'video/mp4;codecs=avc1.4d0028',
  'video/mp4;codecs=avc1',
  'video/mp4',
  'video/webm;codecs=vp9',
  'video/webm;codecs=vp8',
  'video/webm',
];
// the same, for a recording that has sound in it
export const SOUND_TYPES = [
  'video/mp4;codecs=avc1.640028,mp4a.40.2',
  'video/mp4;codecs=avc1.4d0028,mp4a.40.2',
  'video/mp4;codecs=avc1.640028,opus',
  'video/mp4',
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp8,opus',
  'video/webm',
];
export function pickVideoType(supports = t => !!window.MediaRecorder?.isTypeSupported?.(t), types = VIDEO_TYPES) {
  for (const t of types) {
    try {
      if (supports(t)) return t;
    } catch {
      /* a browser that throws on a type just doesn't support it */
    }
  }
  return null;
}
export const extFor = type => (/mp4/i.test(type) ? 'mp4' : /webm/i.test(type) ? 'webm' : /png/i.test(type) ? 'png' : 'bin');
// The share sheet can save a file straight to Photos on a phone; desktops download it instead.
export function canShareFile(file) {
  try {
    return !!navigator.canShare?.({ files: [file] });
  } catch {
    return false;
  }
}
