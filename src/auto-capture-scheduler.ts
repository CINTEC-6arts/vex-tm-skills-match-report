export const MIN_AUTO_CAPTURE_INTERVAL_MS = 1000;

export function getNextCaptureDelayMs(
    ocrDurationMs: number,
    elapsedSinceCaptureMs: number
): number {
    const targetIntervalMs = Math.max(
        MIN_AUTO_CAPTURE_INTERVAL_MS,
        ocrDurationMs
    );
    return Math.max(0, targetIntervalMs - elapsedSinceCaptureMs);
}
