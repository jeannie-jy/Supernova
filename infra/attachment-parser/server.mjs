import { execFile } from "node:child_process";
import { createServer } from "node:http";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";

const exec = promisify(execFile);
const maxBytes = 30 * 1024 * 1024;
const formats = new Map([
  ["text/plain", "text"], ["text/markdown", "text"], ["application/pdf", "pdf"],
  ["image/png", "png_pipe"], ["image/jpeg", "jpeg_pipe"], ["image/webp", "webp_pipe"],
  ["video/mp4", "mov"],
]);

function reject(code) {
  throw new Error(code);
}

async function run(command, args, maxBuffer, signal) {
  try {
    const { stdout } = await exec(command, args, { encoding: "buffer", maxBuffer, signal, timeout: 8_000 });
    return stdout;
  } catch {
    reject("invalid_or_over_limit");
  }
}

async function parse(bytes, format, signal) {
  if (format === "text") return { text: new TextDecoder("utf-8", { fatal: true }).decode(bytes).slice(0, 60_000) };

  const directory = await mkdtemp("/tmp/attachment-");
  try {
    const input = join(directory, "input");
    await writeFile(input, bytes);
    if (format === "pdf") {
      const details = (await run("pdfinfo", [input], 32_768, signal)).toString("utf8");
      const pages = Number(/^Pages:\s+(\d+)/m.exec(details)?.[1]);
      if (!pages || pages > 20) reject("pdf_page_limit");
      const text = await run("pdftotext", ["-enc", "UTF-8", input, "-"], 512 * 1024, signal);
      return { text: text.toString("utf8").slice(0, 60_000) };
    }

    const source = ["-protocol_whitelist", "file,pipe", "-f", format];
    const probe = await run("ffprobe", [
      "-v", "error", ...source, "-show_entries", "stream=codec_type,width,height:format=duration",
      "-of", "json", input,
    ], 65_536, signal);
    const metadata = JSON.parse(probe.toString("utf8"));
    const video = metadata.streams?.find((stream) => stream.codec_type === "video");
    if (!video?.width || !video.height || video.width * video.height > 16_000_000) reject("media_pixel_limit");
    const frame = async (seconds) => {
      const args = ["-v", "error", "-nostdin", "-threads", "1", "-filter_threads", "1"];
      if (seconds !== undefined) args.push("-ss", String(seconds));
      const image = await run("ffmpeg", [
        ...args, ...source, "-i", input, "-map", "0:v:0", "-frames:v", "1",
        "-vf", "scale=1024:1024:force_original_aspect_ratio=decrease:force_divisible_by=2",
        "-threads", "1", "-f", "image2pipe", "-vcodec", "png", "pipe:1",
      ], 6 * 1024 * 1024, signal);
      if (!image.length) reject("invalid_or_over_limit");
      return image.toString("base64");
    };
    if (format !== "mov") return { images: [await frame()] };

    const durationSeconds = Number(metadata.format?.duration);
    if (!Number.isFinite(durationSeconds) || durationSeconds <= 0 || durationSeconds > 30) reject("video_duration_limit");
    const times = durationSeconds < 3 ? [0] : [0, durationSeconds / 3, durationSeconds * 2 / 3];
    const images = [];
    for (const time of times) images.push(await frame(time));
    const hasAudio = metadata.streams.some((stream) => stream.codec_type === "audio");
    const audio = hasAudio ? await run("ffmpeg", [
      "-v", "error", "-nostdin", "-threads", "1", ...source, "-i", input,
      "-map", "0:a:0", "-ac", "1", "-ar", "16000", "-t", "30", "-f", "wav", "pipe:1",
    ], 1024 * 1024, signal) : undefined;
    return { images, durationSeconds, audio: audio?.toString("base64") };
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

const errors = new Set(["pdf_page_limit", "media_pixel_limit", "video_duration_limit", "invalid_or_over_limit"]);
let busy = false;
const server = createServer({ requestTimeout: 15_000 }, async (request, response) => {
  const reply = (status, value) => response.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(value));
  if (request.method !== "POST" || request.url !== "/parse") return reply(404, { error: "not_found" });
  if (busy) return reply(503, { error: "parser_busy" });
  const format = formats.get(request.headers["content-type"]);
  const size = Number(request.headers["content-length"]);
  if (!format || !Number.isInteger(size) || size < 1 || size > maxBytes) return reply(422, { error: "invalid_input" });
  busy = true;
  const signal = AbortSignal.timeout(24_000);
  const stop = () => { if (!request.complete) request.destroy(); };
  signal.addEventListener("abort", stop);
  try {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const bytes = Buffer.concat(chunks);
    if (bytes.length !== size) return reply(422, { error: "invalid_input" });
    reply(200, await parse(bytes, format, signal));
  } catch (error) {
    reply(422, { error: errors.has(error.message) ? error.message : "invalid_or_over_limit" });
  } finally {
    signal.removeEventListener("abort", stop);
    busy = false;
  }
});
server.listen(3002, "0.0.0.0");
