"use client";

import { Loader2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { coverRect, pdfPreviewErrorText, previewCanvasSize } from "@/lib/businessCard";

// One page of an uploaded PDF, drawn onto a canvas with pdf.js and scaled to
// COVER its box, centred: the same way the API puts it on the bleed page. The
// browser's own PDF viewer (<object>) was used before: in Chrome it showed a
// grey frame, a scrollbar and a sliver of the other page, so the card didn't
// fill the box and the trim line didn't match; phones show nothing at all.
//
// Loaded with next/dynamic (ssr: false), so pdf.js stays out of the server
// bundle (the web app runs on Cloudflare Workers). The worker is a separate
// file webpack emits from `new URL(..., import.meta.url)`, served as a static
// asset like any other chunk.

type PdfJs = typeof import("pdfjs-dist/legacy/build/pdf.mjs");
type PdfDoc = Awaited<ReturnType<PdfJs["getDocument"]>["promise"]>;

let pdfjsPromise: Promise<PdfJs> | null = null;
function loadPdfJs(): Promise<PdfJs> {
  pdfjsPromise ??= import("pdfjs-dist/legacy/build/pdf.mjs")
    .then((pdfjs) => {
      if (!pdfjs.GlobalWorkerOptions.workerPort) {
        pdfjs.GlobalWorkerOptions.workerPort = new Worker(new URL("pdfjs-dist/legacy/build/pdf.worker.min.mjs", import.meta.url), { type: "module" });
      }
      return pdfjs;
    })
    .catch((err) => {
      pdfjsPromise = null; // let a later preview try again
      throw err;
    });
  return pdfjsPromise;
}

// One parsed document per object URL: the front box and the page-2 box share it.
const docs = new Map<string, Promise<PdfDoc>>();
function loadDoc(url: string): Promise<PdfDoc> {
  let p = docs.get(url);
  if (!p) {
    p = loadPdfJs().then((pdfjs) => pdfjs.getDocument({ url }).promise);
    p.catch(() => docs.delete(url));
    docs.set(url, p);
    // Keep the last few files only (each upload is a new object URL).
    for (const [old, doc] of docs) {
      if (docs.size <= 4) break;
      docs.delete(old);
      void doc.then((d) => d.loadingTask.destroy()).catch(() => undefined);
    }
  }
  return p;
}

export default function PdfPagePreview({ url, page, label }: { url: string; page: number; label: string }) {
  const boxRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const [state, setState] = useState<{ key: string; status: "drawn" | "error"; text?: string } | null>(null);

  // Track the box size, so the page is redrawn sharp when the column resizes.
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const measure = () => {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) setSize((s) => (s && Math.abs(s.w - r.width) < 1 && Math.abs(s.h - r.height) < 1 ? s : { w: r.width, h: r.height }));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const key = `${url}#${page}`;
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!size || !canvas) return;
    let live = true;
    let task: { cancel: () => void; promise: Promise<void> } | null = null;
    let pages: number | null = null;
    (async () => {
      const doc = await loadDoc(url);
      pages = doc.numPages;
      if (page > doc.numPages) throw new Error("no such page");
      const p = await doc.getPage(page);
      if (!live) return;
      const base = p.getViewport({ scale: 1 });
      const px = previewCanvasSize(size.w, size.h, window.devicePixelRatio);
      const r = coverRect(base.width, base.height, px.width, px.height);
      canvas.width = px.width;
      canvas.height = px.height;
      task = p.render({ canvas, viewport: p.getViewport({ scale: r.scale, offsetX: r.x, offsetY: r.y }) });
      await task.promise;
      if (live) setState({ key, status: "drawn" });
    })().catch((err: unknown) => {
      if (!live || (err instanceof Error && err.name === "RenderingCancelledException")) return;
      console.error("PDF preview failed", err);
      setState({ key, status: "error", text: pdfPreviewErrorText(page, pages) });
    });
    return () => {
      live = false;
      task?.cancel();
    };
  }, [url, page, key, size]);

  const shown = state?.key === key ? state : null;
  return (
    <div ref={boxRef} className="absolute inset-0">
      <canvas ref={canvasRef} role="img" aria-label={label} className={shown?.status === "drawn" ? "size-full" : "invisible size-full"} />
      {!shown ? (
        <div className="absolute inset-0 flex items-center justify-center">
          <Loader2 className="size-5 animate-spin text-zinc-400" aria-label="Drawing the preview" />
        </div>
      ) : shown.status === "error" ? (
        <p className="absolute inset-0 flex items-center justify-center bg-zinc-50 p-3 text-center text-xs text-red-700" role="alert">
          {shown.text}
        </p>
      ) : null}
    </div>
  );
}
