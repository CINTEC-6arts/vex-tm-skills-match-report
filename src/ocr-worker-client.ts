import type {
    OcrWorkerCommand,
    OcrWorkerRequest,
    OcrWorkerResponse,
} from "#src/ocr-worker-protocol";

interface PendingRequest {
    resolve: (response: OcrWorkerResponse) => void;
    reject: (error: Error) => void;
}

export class OcrWorkerClient {
    private worker: Worker | null = null;
    private initialization: Promise<void> | null = null;
    private nextRequestId = 0;
    private readonly pendingRequests = new Map<number, PendingRequest>();

    async initialize(): Promise<void> {
        if (!this.initialization) {
            this.initialization = this.send({ type: "initialize" }).then(
                (response) => {
                    if (response.type !== "ready") {
                        throw new Error("The OCR worker returned an unexpected response.");
                    }
                }
            );
        }

        try {
            await this.initialization;
        } catch (error) {
            this.failWorker(this.asError(error));
            throw error;
        }
    }

    async recognize(canvas: HTMLCanvasElement): Promise<string[]> {
        await this.initialize();
        const image = await createImageBitmap(canvas);

        try {
            const response = await this.send(
                { type: "recognize", image },
                [image]
            );
            if (response.type !== "recognized") {
                throw new Error("The OCR worker returned an unexpected response.");
            }
            return response.lines;
        } catch (error) {
            image.close();
            throw error;
        }
    }

    private send(
        command: OcrWorkerCommand,
        transfer: Transferable[] = []
    ): Promise<OcrWorkerResponse> {
        const worker = this.getWorker();
        const id = ++this.nextRequestId;

        return new Promise<OcrWorkerResponse>((resolve, reject) => {
            this.pendingRequests.set(id, { resolve, reject });
            try {
                const request: OcrWorkerRequest =
                    command.type === "initialize"
                        ? { id, type: "initialize" }
                        : { ...command, id };
                worker.postMessage(request, transfer);
            } catch (error) {
                this.pendingRequests.delete(id);
                reject(this.asError(error));
            }
        });
    }

    private getWorker(): Worker {
        if (this.worker) return this.worker;

        const worker = new Worker("/src/ocr-worker.js", { type: "module" });
        worker.addEventListener(
            "message",
            (event: MessageEvent<OcrWorkerResponse>) => {
                const pending = this.pendingRequests.get(event.data.id);
                if (!pending) return;
                this.pendingRequests.delete(event.data.id);
                if (event.data.type === "error") {
                    pending.reject(new Error(event.data.message));
                } else {
                    pending.resolve(event.data);
                }
            }
        );
        worker.addEventListener("error", (event: ErrorEvent) => {
            this.failWorker(
                new Error(event.message || "The OCR worker failed to load or run.")
            );
        });
        worker.addEventListener("messageerror", () => {
            this.failWorker(new Error("The OCR worker returned an unreadable response."));
        });
        this.worker = worker;
        return worker;
    }

    private failWorker(error: Error): void {
        this.worker?.terminate();
        this.worker = null;
        this.initialization = null;
        for (const pending of this.pendingRequests.values()) {
            pending.reject(error);
        }
        this.pendingRequests.clear();
    }

    private asError(error: unknown): Error {
        return error instanceof Error ? error : new Error(String(error));
    }
}
