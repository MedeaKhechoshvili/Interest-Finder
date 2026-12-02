import type { CSSProperties } from "react";

// sorts loaded artwork by its real proportions so each view can frame it well
export type ImageShape = "portrait" | "square" | "landscape";

export interface ImageSize {
  shape: ImageShape;
  // width divided by height
  ratio: number;
  // landscape frames stay between 4:3 and 3:2 so small thumbnails keep some height
  frameRatio: number;
}

export function readImageSize(image: HTMLImageElement): ImageSize | null {
  const width = image.naturalWidth;
  const height = image.naturalHeight;

  if (!width || !height) {
    return null;
  }

  const ratio = width / height;
  let shape: ImageShape = "square";

  if (ratio >= 1.15) {
    shape = "landscape";
  } else if (ratio <= 0.87) {
    shape = "portrait";
  }

  return {
    shape: shape,
    ratio: ratio,
    frameRatio: Math.min(Math.max(ratio, 4 / 3), 3 / 2),
  };
}

// css variables for a frame that follows the image proportions
export function imageSizeStyle(size: ImageSize | null) {
  if (!size) {
    return undefined;
  }

  return {
    "--image-ratio": size.ratio,
    "--frame-ratio": size.frameRatio,
  } as CSSProperties;
}
