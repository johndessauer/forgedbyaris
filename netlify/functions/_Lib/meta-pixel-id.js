// The only copy of the fallback pixel id. Browser and server both resolve
// META_PIXEL_ID through pixelId(). The publish step writes the result into
// assets/js/meta-pixel.js. The Conversions API reads it at request time.

const FALLBACK_PIXEL_ID = '485470295356699';
const PIXEL_PLACEHOLDER = '__META_PIXEL_ID__';

function pixelId(env) {
  const raw = String(env && env.META_PIXEL_ID || '').trim();
  if (/^\d{5,20}$/.test(raw)) return raw;
  return FALLBACK_PIXEL_ID;
}

function stampPixelScript(source, env) {
  const text = String(source || '');
  if (!text.includes(PIXEL_PLACEHOLDER)) {
    throw new Error('meta-pixel.js is missing ' + PIXEL_PLACEHOLDER);
  }
  return text.split(PIXEL_PLACEHOLDER).join(pixelId(env));
}

module.exports = {
  FALLBACK_PIXEL_ID,
  PIXEL_PLACEHOLDER,
  pixelId,
  stampPixelScript,
};
