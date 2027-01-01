import index from "./index.html";

async function serveOcrWorker(): Promise<Response> {
    const result = await Bun.build({
        entrypoints: ["./src/ocr-worker.ts"],
        target: "browser",
    });
    if (!result.success) {
        for (const log of result.logs) console.error(log);
        return new Response("Could not build the OCR worker.", { status: 500 });
    }

    const workerBundle = result.outputs[0];
    if (!workerBundle) {
        console.error("Bun produced no OCR worker output.");
        return new Response("Could not build the OCR worker.", { status: 500 });
    }
    return new Response(workerBundle);
}

const port = Number(Bun.env.PORT ?? 5173);
const server = Bun.serve({
    hostname: "127.0.0.1",
    port,
    development: true,
    routes: {
        "/": index,
        "/src/ocr-worker.js": serveOcrWorker,
    },
});

console.log(`Development server listening at ${server.url}`);
