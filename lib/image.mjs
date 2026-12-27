export const maxImageBytes = 1024 * 1024;

/** Reads the type and pixel size of a PNG or JPEG, or returns null. */
export function readImage(buffer) {
  if (buffer.length >= 24 && buffer.subarray(0, 8).toString("hex") === "89504e470d0a1a0a") {
    return { extension: "png", width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
  }
  if (buffer.length < 4 || buffer.readUInt16BE(0) !== 0xffd8) return null;

  let offset = 2;
  while (offset + 9 <= buffer.length) {
    if (buffer[offset] !== 0xff) return null;
    const marker = buffer[offset + 1];
    if (marker === 0xff) {
      offset += 1;
      continue;
    }
    const isFrameHeader = marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker);
    if (isFrameHeader) {
      return {
        extension: "jpg",
        width: buffer.readUInt16BE(offset + 7),
        height: buffer.readUInt16BE(offset + 5),
      };
    }
    const length = buffer.readUInt16BE(offset + 2);
    if (length < 2) return null;
    offset += 2 + length;
  }
  return null;
}

export function imageErrors(buffer) {
  const image = readImage(buffer);
  if (!image) return ["The image must be a PNG or JPEG file."];
  const errors = [];
  if (buffer.length > maxImageBytes) errors.push("The image must be at most 1 MB.");
  const ratio = image.width / image.height;
  if (!(image.width >= 600 && image.width <= 2000 && ratio >= 1.3 && ratio <= 3)) {
    errors.push("The image must be 600 to 2000 pixels wide and in landscape format, ideally 800×400.");
  }
  return errors;
}
