/** Streams JSON values as server-sent events. Work continues if the client disconnects. */
export function sse(run: (send: (data: unknown) => void) => Promise<void>): Response {
  const encoder = new TextEncoder();
  let open = true;
  const stream = new ReadableStream({
    async start(controller) {
      try {
        await run((data) => { if (open) controller.enqueue(encoder.encode(`data: ${JSON.stringify(data)}\n\n`)); });
      } catch (e) {
        console.error("stream failed:", e);
      } finally {
        if (open) controller.close();
      }
    },
    cancel() { open = false; },
  });
  return new Response(stream, { headers: { "content-type": "text/event-stream", "cache-control": "no-cache, no-transform", "x-accel-buffering": "no" } });
}
