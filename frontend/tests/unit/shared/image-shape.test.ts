import { describe, expect, it } from "vitest";
import { imageSizeStyle, readImageSize } from "@/lib/image-shape";

function image(width: number, height: number) {
  return { naturalWidth: width, naturalHeight: height } as HTMLImageElement;
}

describe("image shape", function () {
  it("sorts posters, albums and photos by their proportions", function () {
    expect(readImageSize(image(260, 376))?.shape).toBe("portrait");
    expect(readImageSize(image(316, 316))?.shape).toBe("square");
    expect(readImageSize(image(321, 309))?.shape).toBe("square");
    expect(readImageSize(image(500, 333))?.shape).toBe("landscape");
  });

  it("keeps landscape frames between 4:3 and 3:2", function () {
    expect(readImageSize(image(500, 229))?.frameRatio).toBe(3 / 2);
    expect(readImageSize(image(500, 340))?.frameRatio).toBe(500 / 340);
    expect(readImageSize(image(500, 403))?.frameRatio).toBe(4 / 3);
  });

  it("ignores images that have no size yet", function () {
    expect(readImageSize(image(0, 0))).toBeNull();
    expect(imageSizeStyle(null)).toBeUndefined();
  });

  it("turns a size into css variables", function () {
    const size = readImageSize(image(300, 450));
    expect(imageSizeStyle(size)).toEqual({ "--image-ratio": 300 / 450, "--frame-ratio": 4 / 3 });
  });
});
