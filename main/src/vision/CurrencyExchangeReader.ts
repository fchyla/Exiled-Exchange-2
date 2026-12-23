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
    // threshold: 0 = Otsu, >0 = fixed cut-off, null = invert only (names)
    const crop = (box: Box, threshold: number | null) => {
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
      if (threshold !== null) {
        // light digits on textured dark background -> black on white
        const mode = threshold === 0 ? cv.THRESH_OTSU : 0;
        cv.threshold(out, out, threshold, 255, cv.THRESH_BINARY_INV | mode);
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
    const recognize = (
      box: Box,
      whitelist: string,
      threshold: number | null,
    ) => {
      const mat = crop(box, threshold);
      Bindings.ocrSetImage(mat.data, mat.cols, mat.rows, mat.channels());
      mat.delete();
      tessApi.SetVariable("tessedit_pageseg_mode", "7"); // single line
      tessApi.SetVariable("tessedit_char_whitelist", whitelist);
      tessApi.Recognize();
      return (tessApi.GetUTF8Text() as string).trim().replace(/\s+/g, " ");
    };
    const ocr = (box: Box, whitelist: string) =>
      recognize(box, whitelist, null);
    // Otsu reads most rows, but when a box is mostly the textured top-row
    // highlight (a lone "1" or "4" in stock) it picks the texture and loses
    // the digit. Retry with fixed cut-offs at the cream text brightness and
    // keep the first read that has the expected shape.
    // ponytail: brute-force retries, ~3x OCR time on bad rows only.
    const THRESHOLDS = [0, 150, 130];
    const digits = (box: Box, whitelist: string, valid: RegExp) => {
      let first = "";
      for (const t of THRESHOLDS) {
        const text = recognize(box, whitelist, t);
        if (valid.test(text)) return text;
        if (t === 0) first = text;
      }
      return first;
    };
    const ratio = (box: Box) =>
      digits(box, "0123456789.,:", /^\d+(\.\d+)?\s*:\s*\d+(\.\d+)?$/).replace(
        /\s*:\s*/,
        " : ",
      );
    const stock = (box: Box) =>
      digits(box, "0123456789,", /^\d{1,3}(,\d{3})*$/);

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
