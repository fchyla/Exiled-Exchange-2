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
    // No single cut-off reads every box: Otsu loses a lone digit on the
    // textured top-row highlight, and Tesseract flips "5" to "9"/"0" at
    // some stroke weights (screenshots 4, 7, 24). Read at several cut-offs
    // and take the most common read with the expected shape; ties go to
    // the earlier cut-off. If none has the shape, return the Otsu read.
    // ponytail: 5 OCR passes per number box; cache per box if it gets slow.
    const THRESHOLDS = [0, 110, 130, 150, 170];
    const digits = (box: Box, whitelist: string, valid: RegExp) => {
      const reads = THRESHOLDS.map((t) => recognize(box, whitelist, t));
      const good = reads.filter((r) => valid.test(r));
      const votes = (r: string) => good.filter((g) => g === r).length;
      return good.reduce((a, b) => (votes(b) > votes(a) ? b : a), reads[0]);
    };
    // numbers never start with 0 unless it's "0.x"; rejects "00", "09"
    const NUM = String.raw`(0|[1-9]\d*)(\.\d+)?`;
    const ratio = (box: Box) =>
      digits(
        box,
        "0123456789.,:",
        new RegExp(`^${NUM}\\s*:\\s*${NUM}$`),
      ).replace(/\s*:\s*/, " : ");
    const stock = (box: Box) =>
      digits(box, "0123456789,", /^[1-9]\d{0,2}(,\d{3})*$/);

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
