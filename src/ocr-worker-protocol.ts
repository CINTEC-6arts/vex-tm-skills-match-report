export type OcrWorkerCommand =
    | { type: "initialize" }
    | { type: "recognize"; image: ImageBitmap };

export type OcrWorkerRequest = OcrWorkerCommand & { id: number };

export type OcrWorkerResponse =
    | { id: number; type: "ready" }
    | { id: number; type: "recognized"; lines: string[] }
    | { id: number; type: "error"; message: string };
