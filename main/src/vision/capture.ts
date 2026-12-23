import { desktopCapturer, screen } from "electron";
import type { GameWindow } from "../windowing/GameWindow";
import type { ImageData } from "./utils";

export async function captureGameWindow(
  poeWindow: GameWindow,
  windowTitle: string,
): Promise<ImageData> {
  const { width, height } = poeWindow.bounds;
  if (process.platform === "win32") {
    return { width, height, data: poeWindow.screenshot() };
  }
  const scale = screen.getPrimaryDisplay().scaleFactor;
  const sources = await desktopCapturer.getSources({
    types: ["window"],
    thumbnailSize: {
      width: Math.round(width * scale),
      height: Math.round(height * scale),
    },
  });
  const source = sources.find((s) => s.name === windowTitle);
  if (!source) throw new Error(`Window "${windowTitle}" not found`);
  if (source.thumbnail.isEmpty()) {
    throw new Error(`Window "${windowTitle}" captured an empty image`);
  }
  const size = source.thumbnail.getSize();
  // toBitmap() is BGRA, same as the win32 screenshot
  return { ...size, data: new Uint8Array(source.thumbnail.toBitmap()) };
}
