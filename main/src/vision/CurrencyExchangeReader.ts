import * as Bindings from "./wasm-bindings";
import { cv, tessApi } from "./wasm-bindings";
import { ImageData } from "./utils";

const REFERENCE_HEIGHT = 1440;

// Boxes in reference-height pixels: x relative to the window's horizontal
// centre, y from the top. Measured on a 3440x1440 screenshot.
// ponytail: fixed boxes, find the header by template match if the panel moves.
interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
const HEADER: Box = { x: -550, y: 225, w: 255, h: 30 };
const WANT_NAME: Box = { x: -870, y: 300, w: 235, h: 40 };
const HAVE_NAME: Box = { x: -205, y: 300, w: 240, h: 40 };
const AVAILABLE_RATIO: Box = { x: -555, y: 290, w: 135, h: 27 };
const AVAILABLE_STOCK: Box = { x: -420, y: 290, w: 125, h: 27 };
const COMPETING_RATIO: Box = { x: -555, y: 551, w: 135, h: 27 };
const COMPETING_STOCK: Box = { x: -420, y: 551, w: 125, h: 27 };
// With no competing orders the "Available Trades" header is gone: the book
// moves up so its "Ratio | Stock" row sits in the HEADER box.
const NO_COMPETING_SHIFT = -36;
const shifted = (box: Box): Box => ({ ...box, y: box.y + NO_COMPETING_SHIFT });

export class CurrencyExchangeReader {
  static create(): CurrencyExchangeReader {
    return new CurrencyExchangeReader();
  }

  // [wantName, haveName, availableRatio, availableStock, competingRatio, competingStock]
  // or [] when the panel isn't on screen.
  read(screenshot: ImageData): string[] {
    const colorMat = Bindings.cvMatFromImage(screenshot);
    const gray = new cv.Mat();
    cv.cvtColor(colorMat, gray, cv.COLOR_BGRA2GRAY);
    colorMat.delete();

    const scale = screenshot.height / REFERENCE_HEIGHT;
    const centreX = screenshot.width / 2;
    const crop = (box: Box, binarize: boolean) => {
      const x = Math.max(0, Math.round(centreX + box.x * scale));
      const y = Math.max(0, Math.round(box.y * scale));
      const w = Math.min(Math.round(box.w * scale), gray.cols - x);
      const h = Math.min(Math.round(box.h * scale), gray.rows - y);
      const roi = gray.roi(new cv.Rect(x, y, w, h));
      // normalise to the reference size, then upscale x3 for tesseract
      const out = new cv.Mat();
      cv.resize(
        roi,
        out,
        new cv.Size(box.w * 3, box.h * 3),
        0,
        0,
        cv.INTER_CUBIC,
      );
      roi.delete();
      if (binarize) {
        // light digits on textured dark background -> black on white
        cv.threshold(out, out, 0, 255, cv.THRESH_BINARY_INV | cv.THRESH_OTSU);
        cv.copyMakeBorder(
          out,
          out,
          10,
          10,
          10,
          10,
          cv.BORDER_CONSTANT,
          new cv.Scalar(255),
        );
      } else {
        cv.bitwise_not(out, out);
      }
      return out;
    };
    const ocr = (box: Box, whitelist: string) => {
      const mat = crop(box, whitelist !== "");
      Bindings.ocrSetImage(mat.data, mat.cols, mat.rows, mat.channels());
      mat.delete();
      tessApi.SetVariable("tessedit_pageseg_mode", "7"); // single line
      tessApi.SetVariable("tessedit_char_whitelist", whitelist);
      tessApi.Recognize();
      return (tessApi.GetUTF8Text() as string).trim().replace(/\s+/g, " ");
    };
    const ratio = (box: Box) =>
      ocr(box, "0123456789.,:").replace(/\s*:\s*/, " : ");
    const stock = (box: Box) => ocr(box, "0123456789,");

    try {
      const header = ocr(HEADER, "");
      // no sellers: only the competing book, drawn where the available one sits
      if (/competing/i.test(header)) {
        return [
          ocr(WANT_NAME, ""),
          ocr(HAVE_NAME, ""),
          "",
          "",
          ratio(AVAILABLE_RATIO),
          stock(AVAILABLE_STOCK),
        ];
      }
      if (!/available/i.test(header)) {
        if (!/ratio|stock/i.test(header)) return [];
        return [
          ocr(WANT_NAME, ""),
          ocr(HAVE_NAME, ""),
          ratio(shifted(AVAILABLE_RATIO)),
          stock(shifted(AVAILABLE_STOCK)),
          "",
          "",
        ];
      }
      return [
        ocr(WANT_NAME, ""),
        ocr(HAVE_NAME, ""),
        ratio(AVAILABLE_RATIO),
        stock(AVAILABLE_STOCK),
        ratio(COMPETING_RATIO),
        stock(COMPETING_STOCK),
      ];
    } finally {
      gray.delete();
      tessApi.SetVariable("tessedit_char_whitelist", "");
    }
  }
}
