// Lossless merge engine — images, PDF pages, and docs.
// Images are drawn at native resolution (no downscale) unless "fit" is chosen.
// PNG export is pixel-perfect; JPEG/WebP use quality 1.0; PDF embeds PNG losslessly.

export type BlockKind = "image" | "pdf" | "doc";
export type LayoutMode = "vertical" | "horizontal" | "grid";
export type AlignMode = "start" | "center" | "end";
export type FitMode = "native" | "fit";
export type ExportFormat = "png" | "jpg" | "webp" | "pdf" | "docx";

export interface Block {
  id: string;
  name: string;
  kind: BlockKind;
  canvas: HTMLCanvasElement;
  width: number;
  height: number;
  rotation: 0 | 90 | 180 | 270;
  fileSize: number;
  mime: string;
  thumb: string;
  text?: string;
  pdfBytes?: ArrayBuffer;
  pdfPageIndex?: number;
  sourceName: string;
}

export interface MergeOptions {
  layout: LayoutMode;
  columns?: number;
  gap: number;
  padding: number;
  background: string;
  transparent: boolean;
  align: AlignMode;
  fit: FitMode;
}

export interface Placement {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface LayoutResult {
  width: number;
  height: number;
  placements: Placement[];
}

export function uid() {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
}

export function blockDims(b: Block) {
  const rotated = b.rotation === 90 || b.rotation === 270;
  return { w: rotated ? b.height : b.width, h: rotated ? b.width : b.height };
}

export function computeLayout(blocks: Block[], opts: MergeOptions): LayoutResult {
  if (blocks.length === 0) return { width: 0, height: 0, placements: [] };
  const dims = blocks.map(blockDims);

  if (opts.layout === "grid") {
    const cols = Math.max(1, Math.min(blocks.length, opts.columns ?? 2));
    const rows = Math.ceil(blocks.length / cols);
    const maxW = Math.max(...dims.map((d) => d.w));
    const scaled = dims.map((d) => {
      if (opts.fit === "fit") {
        const s = maxW / d.w;
        return { w: Math.round(d.w * s), h: Math.round(d.h * s) };
      }
      return d;
    });

    const colWidths = Array.from({ length: cols }, () => 0);
    const rowHeights = Array.from({ length: rows }, () => 0);
    scaled.forEach((d, idx) => {
      const r = Math.floor(idx / cols);
      const c = idx % cols;
      colWidths[c] = Math.max(colWidths[c], d.w);
      rowHeights[r] = Math.max(rowHeights[r], d.h);
    });

    const colX: number[] = [];
    let cx = opts.padding;
    for (let c = 0; c < cols; c++) {
      colX.push(cx);
      cx += colWidths[c] + opts.gap;
    }

    const rowY: number[] = [];
    let ry = opts.padding;
    for (let r = 0; r < rows; r++) {
      rowY.push(ry);
      ry += rowHeights[r] + opts.gap;
    }

    const placements: Placement[] = scaled.map((d, idx) => {
      const r = Math.floor(idx / cols);
      const c = idx % cols;
      const freeX = colWidths[c] - d.w;
      const freeY = rowHeights[r] - d.h;
      const offset = (free: number) =>
        opts.align === "start" ? 0 : opts.align === "center" ? free / 2 : free;
      return {
        x: Math.round(colX[c] + offset(freeX)),
        y: Math.round(rowY[r] + offset(freeY)),
        w: d.w,
        h: d.h,
      };
    });

    const totalW =
      colWidths.reduce((a, b) => a + b, 0) + opts.gap * Math.max(0, cols - 1) + opts.padding * 2;
    const totalH =
      rowHeights.reduce((a, b) => a + b, 0) + opts.gap * Math.max(0, rows - 1) + opts.padding * 2;

    return { width: Math.round(totalW), height: Math.round(totalH), placements };
  }

  const cross = opts.layout === "vertical" ? dims.map((d) => d.w) : dims.map((d) => d.h);
  const crossSize = Math.max(...cross);

  const scaled = dims.map((d) => {
    if (opts.fit === "fit") {
      const s = crossSize / (opts.layout === "vertical" ? d.w : d.h);
      return { w: Math.round(d.w * s), h: Math.round(d.h * s) };
    }
    return d;
  });

  const scaledCross = scaled.map((d) => (opts.layout === "vertical" ? d.w : d.h));
  const scaledMain = scaled.map((d) => (opts.layout === "vertical" ? d.h : d.w));
  const maxCross = Math.max(...scaledCross);
  const sumMain = scaledMain.reduce((a, b) => a + b, 0);

  const width =
    opts.layout === "vertical"
      ? maxCross + opts.padding * 2
      : sumMain + opts.gap * (blocks.length - 1) + opts.padding * 2;
  const height =
    opts.layout === "vertical"
      ? sumMain + opts.gap * (blocks.length - 1) + opts.padding * 2
      : maxCross + opts.padding * 2;

  const placements: Placement[] = [];
  let cursor = opts.padding;
  scaled.forEach((d) => {
    let x = 0,
      y = 0;
    if (opts.layout === "vertical") {
      y = cursor;
      cursor += d.h + opts.gap;
      const free = maxCross - d.w;
      x = opts.padding + (opts.align === "start" ? 0 : opts.align === "center" ? free / 2 : free);
    } else {
      x = cursor;
      cursor += d.w + opts.gap;
      const free = maxCross - d.h;
      y = opts.padding + (opts.align === "start" ? 0 : opts.align === "center" ? free / 2 : free);
    }
    placements.push({ x: Math.round(x), y: Math.round(y), w: d.w, h: d.h });
  });

  return { width: Math.round(width), height: Math.round(height), placements };
}

export function renderMerged(blocks: Block[], opts: MergeOptions, layout: LayoutResult): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, layout.width);
  canvas.height = Math.max(1, layout.height);
  const ctx = canvas.getContext("2d")!;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  if (!opts.transparent) {
    ctx.fillStyle = opts.background;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  blocks.forEach((b, i) => {
    const p = layout.placements[i];
    if (!p) return;
    ctx.save();
    if (b.rotation === 0) {
      ctx.drawImage(b.canvas, p.x, p.y, p.w, p.h);
    } else {
      const cx = p.x + p.w / 2;
      const cy = p.y + p.h / 2;
      const swapped = b.rotation === 90 || b.rotation === 270;
      const drawW = swapped ? p.h : p.w;
      const drawH = swapped ? p.w : p.h;
      ctx.translate(cx, cy);
      ctx.rotate((b.rotation * Math.PI) / 180);
      ctx.drawImage(b.canvas, -drawW / 2, -drawH / 2, drawW, drawH);
    }
    ctx.restore();
  });
  return canvas;
}

function canvasToThumb(canvas: HTMLCanvasElement, max = 320): string {
  const scale = Math.min(1, max / Math.max(canvas.width, canvas.height));
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(canvas.width * scale));
  c.height = Math.max(1, Math.round(canvas.height * scale));
  const ctx = c.getContext("2d")!;
  ctx.drawImage(canvas, 0, 0, c.width, c.height);
  return c.toDataURL("image/jpeg", 0.82);
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => res(img);
    img.onerror = rej;
    img.src = url;
  });
}

export async function processImageFile(file: File): Promise<Block> {
  const url = URL.createObjectURL(file);
  try {
    const img = await loadImage(url);
    const canvas = document.createElement("canvas");
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(img, 0, 0);
    return {
      id: uid(),
      name: file.name,
      sourceName: file.name,
      kind: "image",
      canvas,
      width: canvas.width,
      height: canvas.height,
      rotation: 0,
      fileSize: file.size,
      mime: file.type || "image/png",
      thumb: canvasToThumb(canvas),
    };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function processPdfFile(file: File): Promise<Block[]> {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
  const bytes = await file.arrayBuffer();
  const doc = await pdfjs.getDocument({ data: new Uint8Array(bytes.slice(0)) }).promise;
  const blocks: Block[] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const baseViewport = page.getViewport({ scale: 1 });
    // Render at ~2x for crispness, targeting at least 1600px wide
    const scale = Math.max(2, 1600 / baseViewport.width);
    const viewport = page.getViewport({ scale });
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvas, viewport }).promise;
    blocks.push({
      id: uid(),
      name: `${file.name} · p${i}`,
      sourceName: file.name,
      kind: "pdf",
      canvas,
      width: canvas.width,
      height: canvas.height,
      rotation: 0,
      fileSize: file.size,
      mime: "application/pdf",
      thumb: canvasToThumb(canvas),
      pdfBytes: bytes,
      pdfPageIndex: i - 1,
    });
  }
  return blocks;
}

export async function processDocFile(file: File): Promise<Block> {
  let text = "";
  const lower = file.name.toLowerCase();
  if (lower.endsWith(".docx")) {
    const mammoth = await import("mammoth");
    const buf = await file.arrayBuffer();
    const result = await mammoth.extractRawText({ arrayBuffer: buf });
    text = result.value || "";
  } else {
    text = await file.text();
  }
  if (!text.trim()) text = "(empty document)";
  const canvas = renderTextToCanvas(text, file.name);
  return {
    id: uid(),
    name: file.name,
    sourceName: file.name,
    kind: "doc",
    canvas,
    width: canvas.width,
    height: canvas.height,
    rotation: 0,
    fileSize: file.size,
    mime: file.type || "text/plain",
    thumb: canvasToThumb(canvas),
    text,
  };
}

function renderTextToCanvas(text: string, title: string): HTMLCanvasElement {
  const W = 1200;
  const pad = 72;
  const fontSize = 30;
  const lineHeight = 44;
  const measure = document.createElement("canvas").getContext("2d")!;
  const font = `${fontSize}px Inter, system-ui, -apple-system, "Segoe UI", sans-serif`;
  measure.font = font;
  const maxW = W - pad * 2;
  const lines: string[] = [];
  const paragraphs = text.split(/\n+/);
  for (const para of paragraphs) {
    const words = para.split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      lines.push("");
      continue;
    }
    let line = words[0];
    for (let i = 1; i < words.length; i++) {
      const test = line + " " + words[i];
      if (measure.measureText(test).width > maxW) {
        lines.push(line);
        line = words[i];
      } else line = test;
    }
    lines.push(line);
  }
  const titleH = 96;
  const H = Math.max(420, pad * 2 + titleH + lines.length * lineHeight + 40);
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, W, H);
  // header rule
  ctx.fillStyle = "#0f172a";
  ctx.font = `700 26px Inter, system-ui, sans-serif`;
  ctx.fillText(title.length > 52 ? title.slice(0, 52) + "…" : title, pad, pad + 8);
  ctx.fillStyle = "#e2e8f0";
  ctx.fillRect(pad, pad + 28, W - pad * 2, 2);
  ctx.fillStyle = "#1e293b";
  ctx.font = font;
  let y = pad + titleH;
  for (const line of lines) {
    ctx.fillText(line, pad, y);
    y += lineHeight;
  }
  return canvas;
}

export function scaleCanvas(canvas: HTMLCanvasElement, scale: number): HTMLCanvasElement {
  if (scale >= 0.999) return canvas;
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(canvas.width * scale));
  c.height = Math.max(1, Math.round(canvas.height * scale));
  const ctx = c.getContext("2d")!;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(canvas, 0, 0, c.width, c.height);
  return c;
}

export function canvasToBlob(
  canvas: HTMLCanvasElement,
  format: ExportFormat,
  quality = 1.0
): Promise<Blob> {
  const q = Math.max(0.1, Math.min(1, quality));
  return new Promise((res, rej) => {
    if (format === "png") canvas.toBlob((b) => (b ? res(b) : rej(new Error("PNG export failed"))), "image/png");
    else if (format === "jpg") canvas.toBlob((b) => (b ? res(b) : rej(new Error("JPG export failed"))), "image/jpeg", q);
    else if (format === "webp") canvas.toBlob((b) => (b ? res(b) : rej(new Error("WebP export failed"))), "image/webp", q);
    else rej(new Error("Unsupported image format"));
  });
}

export async function canvasToPdf(
  canvas: HTMLCanvasElement,
  options?: { quality?: number; scale?: number }
): Promise<Blob> {
  const { PDFDocument } = await import("pdf-lib");
  const pdf = await PDFDocument.create();
  const target = scaleCanvas(canvas, options?.scale ?? 1);
  const quality = options?.quality ?? 1.0;
  const useJpg = quality < 0.99;

  const imgBytes = await new Promise<Uint8Array>((res, rej) =>
    target.toBlob(
      async (b) => {
        if (!b) return rej(new Error("PDF render failed"));
        res(new Uint8Array(await b.arrayBuffer()));
      },
      useJpg ? "image/jpeg" : "image/png",
      useJpg ? quality : undefined
    )
  );
  const img = useJpg ? await pdf.embedJpg(imgBytes) : await pdf.embedPng(imgBytes);
  const page = pdf.addPage([target.width, target.height]);
  page.drawImage(img, { x: 0, y: 0, width: target.width, height: target.height });
  const bytes = await pdf.save();
  return new Blob([bytes as unknown as BlobPart], { type: "application/pdf" });
}

export async function blocksToMultiPagePdf(
  blocks: Block[],
  options?: { quality?: number; scale?: number }
): Promise<Blob> {
  const { PDFDocument } = await import("pdf-lib");
  const pdf = await PDFDocument.create();
  const scale = options?.scale ?? 1;
  const quality = options?.quality ?? 1.0;
  const useJpg = quality < 0.99;

  for (const b of blocks) {
    if (!useJpg && scale >= 0.999 && b.kind === "pdf" && b.pdfBytes && b.pdfPageIndex !== undefined) {
      try {
        const src = await PDFDocument.load(b.pdfBytes.slice(0));
        const [copied] = await pdf.copyPages(src, [b.pdfPageIndex]);
        pdf.addPage(copied);
        continue;
      } catch {
        // fall through to image embed
      }
    }
    const target = scaleCanvas(b.canvas, scale);
    const imgBytes = await new Promise<Uint8Array>((res, rej) =>
      target.toBlob(
        async (blob) => {
          if (!blob) return rej(new Error("render failed"));
          res(new Uint8Array(await blob.arrayBuffer()));
        },
        useJpg ? "image/jpeg" : "image/png",
        useJpg ? quality : undefined
      )
    );
    const img = useJpg ? await pdf.embedJpg(imgBytes) : await pdf.embedPng(imgBytes);
    const page = pdf.addPage([target.width, target.height]);
    page.drawImage(img, { x: 0, y: 0, width: target.width, height: target.height });
  }
  const bytes = await pdf.save();
  return new Blob([bytes as unknown as BlobPart], { type: "application/pdf" });
}

export async function blocksToDocx(
  blocks: Block[],
  layout: LayoutResult,
  options?: { quality?: number; scale?: number }
): Promise<Blob> {
  const { Document, Packer, Paragraph, TextRun, ImageRun, AlignmentType } = await import("docx");
  const children: unknown[] = [];
  const imgScale = options?.scale ?? 1;
  const imgQuality = options?.quality ?? 1.0;
  const useJpg = imgQuality < 0.99;

  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    const p = layout.placements[i];
    if (b.kind === "doc" && b.text) {
      const paras = b.text.split(/\n+/).filter((s) => s.trim().length > 0);
      for (const para of paras) {
        children.push(new Paragraph({ children: [new TextRun({ text: para, size: 22 })], spacing: { after: 160 } }));
      }
      children.push(new Paragraph({ children: [new TextRun({ text: "", size: 12 })] }));
    } else {
      const target = scaleCanvas(b.canvas, imgScale);
      const blob = await canvasToBlob(target, useJpg ? "jpg" : "png", imgQuality);
      const buf = new Uint8Array(await blob.arrayBuffer());
      const maxW = 620;
      const scale = Math.min(1, maxW / (p?.w ?? b.width));
      const w = Math.round((p?.w ?? b.width) * scale);
      const h = Math.round((p?.h ?? b.height) * scale);
      children.push(
        new Paragraph({
          alignment: AlignmentType.CENTER,
          children: [
            new ImageRun({
              data: buf,
              type: useJpg ? "jpg" : "png",
              transformation: { width: w, height: h },
            } as never),
          ],
        })
      );
      children.push(new Paragraph({ children: [new TextRun({ text: "", size: 12 })] }));
    }
  }
  const doc = new Document({ sections: [{ children: children as never }] });
  return await Packer.toBlob(doc);
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export const ACCEPTED = ".png,.jpg,.jpeg,.webp,.gif,.bmp,.avif,.svg,.pdf,.docx,.txt,.md";

export function kindOfFile(file: File): BlockKind | null {
  const t = file.type;
  const n = file.name.toLowerCase();
  if (t.startsWith("image/") || /\.(png|jpe?g|webp|gif|bmp|avif|svg)$/.test(n)) return "image";
  if (t === "application/pdf" || n.endsWith(".pdf")) return "pdf";
  if (n.endsWith(".docx") || n.endsWith(".txt") || n.endsWith(".md") || t.startsWith("text/")) return "doc";
  return null;
}
