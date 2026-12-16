const sharp = require('sharp');

const MAX_INPUT_BYTES = 512 * 1024;
const MAX_LOGO_BYTES = 96 * 1024;
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;
const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

function rasterFormat(bytes) {
  if (bytes.subarray(0, 8).equals(PNG_SIGNATURE)) return 'png';
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpeg';
  if (bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') return 'webp';
  return null;
}

function isLogoPayload(value) {
  return typeof value === 'string' &&
    value.length <= 4 * Math.ceil(MAX_LOGO_BYTES / 3) &&
    BASE64.test(value);
}

async function normalizeLogo(value) {
  if (value === null) return null;
  if (typeof value !== 'string' || value.length > 4 * Math.ceil(MAX_INPUT_BYTES / 3) ||
      value.length % 4 !== 0 || !BASE64.test(value)) {
    throw new Error('Choose a PNG, JPEG, or WebP image no larger than 512 KB.');
  }

  const bytes = Buffer.from(value, 'base64');
  if (bytes.length > MAX_INPUT_BYTES) throw new Error('Choose an image no larger than 512 KB.');

  try {
    const expectedFormat = rasterFormat(bytes);
    if (!expectedFormat) throw new Error('Unsupported image format');
    const image = sharp(bytes, { limitInputPixels: 4_000_000, failOn: 'warning' });
    const { format, pages } = await image.metadata();
    if (format !== expectedFormat || pages > 1) throw new Error('Unsupported image');
    const logo = await image.rotate()
      .resize(144, 144, { fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 88 })
      .toBuffer();
    if (logo.length > MAX_LOGO_BYTES) throw new Error('Encoded image is too large');
    return logo.toString('base64');
  } catch {
    throw new Error('Use a valid, still PNG, JPEG, or WebP image under 4 megapixels.');
  }
}

module.exports = { isLogoPayload, normalizeLogo };
