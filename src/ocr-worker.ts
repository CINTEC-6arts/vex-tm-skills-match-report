/// <reference lib="webworker" />

import { PaddleOcrService } from "ppu-paddle-ocr/web";
import type { OcrWorkerRequest, OcrWorkerResponse } from "#src/ocr-worker-protocol";

const service = new PaddleOcrService();
let initialization: Promise<void> | null = null;
let requestQueue = Promise.resolve();

function initializeService(): Promise<void> {
    if (!initialization) {
        initialization = service.initialize();
    }
    return initialization;
}

function errorMessage(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}

function sendResponse(response: OcrWorkerResponse): void {
    self.postMessage(response);
}

async function handleRequest(request: OcrWorkerRequest): Promise<void> {
    try {
        await initializeService();
        if (request.type === "initialize") {
            sendResponse({ id: request.id, type: "ready" });
            return;
        }

        const canvas = new OffscreenCanvas(
            request.image.width,
            request.image.height
        );
        const context = canvas.getContext("2d");
        if (!context) {
            throw new Error("Could not prepare the screenshot for OCR.");
        }
        context.drawImage(request.image, 0, 0);
        const result = await service.recognize(canvas, { noCache: true });
        const lines = result.lines.map((line) =>
            line
                .map((item) => item.text)
                .join(" ")
                .trim()
                .replace(/\s+/g, " ")
        );
        sendResponse({ id: request.id, type: "recognized", lines });
    } catch (error) {
        sendResponse({
            id: request.id,
            type: "error",
            message: errorMessage(error),
        });
    } finally {
        if (request.type === "recognize") {
            request.image.close();
        }
    }
}

self.addEventListener("message", (event: MessageEvent<OcrWorkerRequest>) => {
    requestQueue = requestQueue.then(() => handleRequest(event.data));
});
