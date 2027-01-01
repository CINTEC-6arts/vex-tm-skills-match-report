import { describe, expect, it } from "bun:test";
import { getNextCaptureDelayMs } from "#src/auto-capture-scheduler";

describe("getNextCaptureDelayMs", () => {
    it("enforces a one-second minimum interval when OCR is faster", () => {
        expect(getNextCaptureDelayMs(250, 300)).toBe(700);
        expect(getNextCaptureDelayMs(250, 1300)).toBe(0);
    });

    it("uses OCR duration for slower captures without overlapping OCR", () => {
        expect(getNextCaptureDelayMs(2200, 2000)).toBe(200);
        expect(getNextCaptureDelayMs(2200, 2450)).toBe(0);
    });
});
