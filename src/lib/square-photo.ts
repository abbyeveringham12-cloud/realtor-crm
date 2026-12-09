/** Browser only: center-crop a photo to a square and shrink it to a 320px JPEG data: URL. */
export async function squarePhoto(file: File): Promise<string> {
  const img = await createImageBitmap(file);
  const portrait = img.height > img.width;
  // Headshots are usually portrait with the face in the upper middle: zoom in there.
  const side = portrait ? Math.round(img.width * 0.62) : Math.min(img.width, img.height);
  const sx = (img.width - side) / 2;
  const sy = portrait ? Math.round(img.height * 0.07) : (img.height - side) / 2;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 320;
  canvas.getContext("2d")!.drawImage(img, sx, sy, side, side, 0, 0, 320, 320);
  return canvas.toDataURL("image/jpeg", 0.85);
}
