"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Check,
  Columns2,
  Copy,
  Download,
  FileDown,
  FileText,
  GripVertical,
  History,
  Image as ImageIcon,
  LayoutGrid,
  Loader2,
  Maximize2,
  Minimize2,
  MoveHorizontal,
  MoveVertical,
  Plus,
  RotateCw,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import {
  ACCEPTED,
  Block,
  ExportFormat,
  MergeOptions,
  blocksToDocx,
  blocksToMultiPagePdf,
  canvasToBlob,
  canvasToPdf,
  computeLayout,
  downloadBlob,
  formatBytes,
  kindOfFile,
  processDocFile,
  processImageFile,
  processPdfFile,
  renderMerged,
  scaleCanvas,
  uid,
} from "@/lib/mergeEngine";

const BG_PRESETS = ["#ffffff", "#f5f4f0", "#e5e5e5", "#18181b", "#000000", "#fef3c7"];
const FORMATS: { id: ExportFormat; label: string; hint: string; ext: string }[] = [
  { id: "png", label: "PNG", hint: "Lossless, supports transparency", ext: "png" },
  { id: "jpg", label: "JPG", hint: "100% quality, opaque background", ext: "jpg" },
  { id: "webp", label: "WebP", hint: "100% quality, supports transparency", ext: "webp" },
  { id: "pdf", label: "PDF", hint: "Lossless embedded pages", ext: "pdf" },
  { id: "docx", label: "DOCX", hint: "Editable Word document", ext: "docx" },
];

interface JobRow {
  id: number;
  fileName: string;
  format: string;
  layout: string;
  fileCount: number;
  outputWidth: number | null;
  outputHeight: number | null;
  sizeBytes: number | null;
  createdAt: string;
}

export default function Home() {
  const [blocks, setBlocks] = useState<Block[]>([]);
  const [opts, setOpts] = useState<MergeOptions>({
    layout: "vertical",
    columns: 2,
    gap: 20,
    padding: 24,
    background: "#ffffff",
    transparent: false,
    align: "center",
    fit: "native",
  });
  const [format, setFormat] = useState<ExportFormat>("png");
  const [pdfMode, setPdfMode] = useState<"stitched" | "multipage">("stitched");
  const [fileName, setFileName] = useState("merged");
  const [processing, setProcessing] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [fileDragOver, setFileDragOver] = useState(false);
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [history, setHistory] = useState<JobRow[]>([]);
  const [showHistory, setShowHistory] = useState(false);
  const [showChecker, setShowChecker] = useState(true);
  const [zoomMode, setZoomMode] = useState<"fit" | "actual">("fit");
  const [expanded, setExpanded] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [exportMode, setExportMode] = useState<"full" | "reduced">("full");
  const [reduceScale, setReduceScale] = useState(0.7);
  const [reduceQuality, setReduceQuality] = useState(0.78);
  const [fullBlob, setFullBlob] = useState<Blob | null>(null);
  const [reducedBlob, setReducedBlob] = useState<Blob | null>(null);
  const [calculatingFull, setCalculatingFull] = useState(false);
  const [calculatingReduced, setCalculatingReduced] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const previewRef = useRef<HTMLCanvasElement>(null);
  const mergedRef = useRef<HTMLCanvasElement | null>(null);

  const layout = useMemo(() => computeLayout(blocks, opts), [blocks, opts]);
  const totalInput = useMemo(() => blocks.reduce((a, b) => a + b.fileSize, 0), [blocks]);
  const tooBig = layout.width > 12000 || layout.height > 12000;

  const fetchHistory = useCallback(async () => {
    try {
      const r = await fetch("/api/jobs");
      const j = await r.json();
      setHistory(j.jobs ?? []);
    } catch {}
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/jobs")
      .then((r) => r.json())
      .then((j) => {
        if (!cancelled) setHistory(j.jobs ?? []);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 3200);
    return () => clearTimeout(t);
  }, [notice]);

  // Render merged preview (deferred while dragging so card reorder stays 60fps instant)
  useEffect(() => {
    if (dragIdx !== null) return;
    const canvas = previewRef.current;
    if (!canvas) return;
    if (blocks.length === 0) {
      canvas.width = 800;
      canvas.height = 520;
      const ctx = canvas.getContext("2d")!;
      ctx.clearRect(0, 0, 800, 520);
      mergedRef.current = null;
      return;
    }
    const merged = renderMerged(blocks, opts, layout);
    mergedRef.current = merged;
    canvas.width = merged.width;
    canvas.height = merged.height;
    const ctx = canvas.getContext("2d")!;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(merged, 0, 0);
  }, [blocks, opts, layout, dragIdx]);

  const addFiles = useCallback(async (files: FileList | File[]) => {
    const arr = Array.from(files);
    if (arr.length === 0) return;
    setProcessing(true);
    setError(null);
    const newBlocks: Block[] = [];
    try {
      for (const f of arr) {
        const kind = kindOfFile(f);
        if (!kind) {
          setError(`"${f.name}" is not a supported format. Use PNG, JPG, WebP, SVG, PDF, DOCX, TXT, or MD.`);
          continue;
        }
        if (kind === "image") newBlocks.push(await processImageFile(f));
        else if (kind === "pdf") newBlocks.push(...(await processPdfFile(f)));
        else newBlocks.push(await processDocFile(f));
      }
      if (newBlocks.length) {
        setBlocks((prev) => [...prev, ...newBlocks]);
        setNotice(`Added ${newBlocks.length} ${newBlocks.length === 1 ? "item" : "items"}`);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not read one of the files.");
    } finally {
      setProcessing(false);
    }
  }, []);

  // Support pasting images directly from clipboard
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      const files: File[] = [];
      for (const item of Array.from(items)) {
        if (item.kind === "file") {
          const f = item.getAsFile();
          if (f) files.push(f);
        }
      }
      if (files.length > 0) {
        e.preventDefault();
        addFiles(files);
      }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [addFiles]);

  const move = (idx: number, dir: -1 | 1) => {
    setBlocks((prev) => {
      const next = [...prev];
      const j = idx + dir;
      if (j < 0 || j >= next.length) return prev;
      [next[idx], next[j]] = [next[j], next[idx]];
      return next;
    });
  };

  const reorderLive = (toIdx: number) => {
    if (dragIdx === null || dragIdx === toIdx) return;
    setBlocks((prev) => {
      const next = [...prev];
      const [item] = next.splice(dragIdx, 1);
      if (!item) return prev;
      next.splice(toIdx, 0, item);
      return next;
    });
    setDragIdx(toIdx);
  };

  const rotate = (id: string) => {
    setBlocks((prev) =>
      prev.map((b) =>
        b.id === id ? { ...b, rotation: (((b.rotation + 90) % 360) as 0 | 90 | 180 | 270) } : b
      )
    );
  };

  const duplicate = (idx: number) => {
    setBlocks((prev) => {
      const src = prev[idx];
      if (!src) return prev;
      const copy: Block = { ...src, id: uid(), name: `${src.name} (copy)` };
      const next = [...prev];
      next.splice(idx + 1, 0, copy);
      return next;
    });
  };

  const remove = (id: string) => setBlocks((prev) => prev.filter((b) => b.id !== id));

  const reverseOrder = () => setBlocks((prev) => [...prev].reverse());

  const sortByName = () =>
    setBlocks((prev) => [...prev].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })));

  const addSamples = () => {
    const mk = (name: string, c1: string, c2: string, label: string): Block => {
      const canvas = document.createElement("canvas");
      canvas.width = 1400;
      canvas.height = 900;
      const ctx = canvas.getContext("2d")!;
      const g = ctx.createLinearGradient(0, 0, 1400, 900);
      g.addColorStop(0, c1);
      g.addColorStop(1, c2);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 1400, 900);
      ctx.fillStyle = "rgba(255,255,255,0.92)";
      ctx.font = "600 96px Inter, system-ui, sans-serif";
      ctx.fillText(label, 88, 460);
      ctx.font = "400 36px Inter, system-ui, sans-serif";
      ctx.fillStyle = "rgba(255,255,255,0.72)";
      ctx.fillText("1400 × 900 px", 88, 526);
      const thumb = canvas.toDataURL("image/jpeg", 0.82);
      return {
        id: uid(),
        name,
        sourceName: name,
        kind: "image",
        canvas,
        width: 1400,
        height: 900,
        rotation: 0,
        fileSize: 420000,
        mime: "image/png",
        thumb,
      };
    };
    setBlocks((prev) => [
      ...prev,
      mk("plate-01.png", "#27272a", "#52525b", "Plate 01"),
      mk("plate-02.png", "#1e3a5f", "#3b82f6", "Plate 02"),
      mk("plate-03.png", "#3f2e21", "#9a6b4c", "Plate 03"),
    ]);
    setNotice("Loaded 3 sample plates");
  };

  const buildExportBlob = useCallback(
    async (mode: "full" | "reduced", scaleVal: number, qualityVal: number): Promise<Blob> => {
      const merged = mergedRef.current ?? renderMerged(blocks, opts, layout);
      const scale = mode === "full" ? 1 : scaleVal;
      const quality = mode === "full" ? 1.0 : qualityVal;
      if (format === "png" || format === "jpg" || format === "webp") {
        const target = scaleCanvas(merged, scale);
        return await canvasToBlob(target, format, quality);
      }
      if (format === "pdf") {
        return pdfMode === "multipage"
          ? await blocksToMultiPagePdf(blocks, { scale, quality })
          : await canvasToPdf(merged, { scale, quality });
      }
      return await blocksToDocx(blocks, layout, { scale, quality });
    },
    [blocks, opts, layout, format, pdfMode]
  );

  // Calculate Full Quality file size when export modal opens
  useEffect(() => {
    if (!exportOpen || blocks.length === 0) return;
    let cancelled = false;
    buildExportBlob("full", 1, 1.0)
      .then((b) => {
        if (!cancelled) setFullBlob(b);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setCalculatingFull(false);
      });
    return () => {
      cancelled = true;
    };
  }, [exportOpen, blocks.length, buildExportBlob]);

  // Calculate Size Reducer file size when export modal is open or settings change
  useEffect(() => {
    if (!exportOpen || blocks.length === 0) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      setCalculatingReduced(true);
      buildExportBlob("reduced", reduceScale, reduceQuality)
        .then((b) => {
          if (!cancelled) setReducedBlob(b);
        })
        .catch(() => {})
        .finally(() => {
          if (!cancelled) setCalculatingReduced(false);
        });
    }, 90);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [exportOpen, blocks.length, reduceScale, reduceQuality, buildExportBlob]);

  const openExportDialog = () => {
    if (blocks.length === 0 || processing) return;
    setError(null);
    setFullBlob(null);
    setReducedBlob(null);
    setCalculatingFull(true);
    setCalculatingReduced(true);
    setExportOpen(true);
  };

  const confirmDownload = async () => {
    if (blocks.length === 0 || exporting) return;
    setExporting(true);
    setError(null);
    try {
      const prebuilt = exportMode === "full" ? fullBlob : reducedBlob;
      const blob =
        prebuilt ?? (await buildExportBlob(exportMode, reduceScale, reduceQuality));
      const ext = FORMATS.find((f) => f.id === format)?.ext ?? "png";
      const safe = (fileName.trim() || "merged").replace(/[^\w\- ]+/g, "").trim() || "merged";
      const outW = exportMode === "full" ? layout.width : Math.max(1, Math.round(layout.width * reduceScale));
      const outH = exportMode === "full" ? layout.height : Math.max(1, Math.round(layout.height * reduceScale));
      downloadBlob(blob, `${safe}.${ext}`);
      setExportOpen(false);
      try {
        await fetch("/api/jobs", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            fileName: `${safe}.${ext}`,
            format,
            layout: opts.layout,
            fileCount: blocks.length,
            outputWidth: outW,
            outputHeight: outH,
            sizeBytes: blob.size,
          }),
        });
        fetchHistory();
      } catch {}
      setNotice(`Saved ${safe}.${ext} (${formatBytes(blob.size)})`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Export failed. Try PNG or reduce the canvas size.");
    } finally {
      setExporting(false);
    }
  };

  const effectiveTransparent = opts.transparent && (format === "png" || format === "webp");

  return (
    <div className="flex min-h-screen flex-col bg-[#f5f4f0] text-[#141413]">
      {/* Top Studio Bar */}
      <header className="sticky top-0 z-40 flex h-14 shrink-0 items-center justify-between border-b border-[#e4e2dc] bg-[#f5f4f0]/95 px-4 backdrop-blur-md lg:px-5">
        <div className="flex items-center gap-3">
          <div className="flex h-7 w-7 items-center justify-center rounded-md bg-[#141413] text-white">
            <Columns2 className="h-4 w-4" />
          </div>
          <div className="flex items-baseline gap-2.5">
            <span className="text-[15px] font-semibold tracking-tight">Stitch</span>
            <span className="hidden text-xs text-[#6e6d68] sm:inline">
              Image, PDF &amp; Document Merger
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {blocks.length > 0 && (
            <span className="hidden rounded-md border border-[#e4e2dc] bg-white px-2.5 py-1 text-xs font-medium text-[#6e6d68] tabular-nums md:inline-block">
              {blocks.length} {blocks.length === 1 ? "item" : "items"} · {layout.width} × {layout.height} px
            </span>
          )}

          <div className="relative">
            <button
              onClick={() => setShowHistory((v) => !v)}
              className={`flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium transition ${
                showHistory
                  ? "border-[#141413] bg-[#141413] text-white"
                  : "border-[#e4e2dc] bg-white text-[#141413] hover:bg-[#faf9f6]"
              }`}
            >
              <History className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">History</span>
              {history.length > 0 && (
                <span className={`tabular-nums ${showHistory ? "text-white/80" : "text-[#6e6d68]"}`}>
                  ({history.length})
                </span>
              )}
            </button>

            {showHistory && (
              <div className="absolute right-0 top-10 z-50 w-80 rounded-xl border border-[#e4e2dc] bg-white p-3 shadow-xl">
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-xs font-semibold text-[#141413]">Recent exports</span>
                  <button
                    onClick={() => setShowHistory(false)}
                    className="rounded p-0.5 text-[#6e6d68] hover:bg-[#f5f4f0] hover:text-[#141413]"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
                {history.length === 0 ? (
                  <p className="py-4 text-center text-xs text-[#6e6d68]">No exports yet.</p>
                ) : (
                  <div className="thin-scroll max-h-64 space-y-1.5 overflow-y-auto pr-1">
                    {history.map((j) => (
                      <div
                        key={j.id}
                        className="rounded-lg border border-[#eceae4] bg-[#faf9f6] px-2.5 py-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-xs font-medium text-[#141413]">{j.fileName}</span>
                          <span className="shrink-0 text-[10px] font-medium uppercase text-[#6e6d68]">
                            {j.format}
                          </span>
                        </div>
                        <p className="mt-0.5 text-[11px] text-[#6e6d68] tabular-nums">
                          {j.fileCount} files
                          {j.outputWidth ? ` · ${j.outputWidth}×${j.outputHeight}` : ""}
                          {j.sizeBytes ? ` · ${formatBytes(j.sizeBytes)}` : ""}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          <button
            onClick={() => fileInputRef.current?.click()}
            className="flex items-center gap-1.5 rounded-md border border-[#e4e2dc] bg-white px-3 py-1.5 text-xs font-medium text-[#141413] transition hover:bg-[#faf9f6]"
          >
            <Plus className="h-3.5 w-3.5" /> Add files
          </button>

          <button
            onClick={openExportDialog}
            disabled={blocks.length === 0 || exporting || processing}
            className="flex items-center gap-1.5 rounded-md bg-[#141413] px-3.5 py-1.5 text-xs font-medium text-white transition hover:bg-[#2a2a28] disabled:cursor-not-allowed disabled:opacity-40"
          >
            {exporting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
            <span>{exporting ? "Exporting…" : `Export ${format.toUpperCase()}`}</span>
          </button>
        </div>
      </header>

      {/* Main Studio Workspace */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept={ACCEPTED}
        className="hidden"
        onChange={(e) => {
          if (e.target.files) addFiles(e.target.files);
          e.target.value = "";
        }}
      />

      <main
        onDragOver={(e) => {
          if (dragIdx !== null) return;
          if (e.dataTransfer.types.includes("Files")) {
            e.preventDefault();
            setFileDragOver(true);
          }
        }}
        onDragLeave={(e) => {
          if (e.currentTarget === e.target) setFileDragOver(false);
        }}
        onDrop={(e) => {
          setFileDragOver(false);
          if (dragIdx !== null) return;
          if (e.dataTransfer.files.length > 0) {
            e.preventDefault();
            addFiles(e.dataTransfer.files);
          }
        }}
        className={`relative grid flex-1 grid-cols-1 lg:h-[calc(100vh-3.5rem)] lg:overflow-hidden ${
          expanded
            ? "lg:grid-cols-[minmax(0,1fr)]"
            : "lg:grid-cols-[300px_minmax(0,1fr)_300px]"
        }`}
      >
        {fileDragOver && (
          <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-[#141413]/25 backdrop-blur-[2px]">
            <div className="rounded-xl border border-[#e4e2dc] bg-white px-8 py-6 text-center shadow-2xl">
              <Upload className="mx-auto mb-2 h-6 w-6 text-[#141413]" />
              <p className="text-sm font-semibold">Drop files to add to canvas</p>
              <p className="mt-0.5 text-xs text-[#6e6d68]">PNG, JPG, WebP, SVG, PDF, DOCX, TXT, MD</p>
            </div>
          </div>
        )}

        {/* Left Panel: Queue & Drag Reorder */}
        {!expanded && (
          <aside className="flex flex-col border-b border-[#e4e2dc] bg-white lg:h-full lg:overflow-hidden lg:border-b-0 lg:border-r">
            <div className="flex items-center justify-between border-b border-[#eceae4] px-3.5 py-2.5">
              <div className="flex items-center gap-2">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-[#6e6d68]">
                  Order
                </h2>
                <span className="rounded bg-[#f5f4f0] px-1.5 py-0.5 text-[11px] font-medium text-[#141413] tabular-nums">
                  {blocks.length}
                </span>
              </div>

              {blocks.length > 1 && (
                <div className="flex items-center gap-1">
                  <button
                    onClick={sortByName}
                    title="Sort A–Z"
                    className="rounded px-1.5 py-1 text-[11px] font-medium text-[#6e6d68] hover:bg-[#f5f4f0] hover:text-[#141413]"
                  >
                    A–Z
                  </button>
                  <button
                    onClick={reverseOrder}
                    title="Reverse order"
                    className="rounded p-1 text-[#6e6d68] hover:bg-[#f5f4f0] hover:text-[#141413]"
                  >
                    <ArrowUpDown className="h-3.5 w-3.5" />
                  </button>
                  <button
                    onClick={() => setBlocks([])}
                    className="rounded px-1.5 py-1 text-[11px] font-medium text-[#6e6d68] hover:bg-red-50 hover:text-red-600"
                  >
                    Clear
                  </button>
                </div>
              )}
              {blocks.length === 1 && (
                <button
                  onClick={() => setBlocks([])}
                  className="rounded px-1.5 py-1 text-[11px] font-medium text-[#6e6d68] hover:bg-red-50 hover:text-red-600"
                >
                  Clear
                </button>
              )}
            </div>

            <div className="thin-scroll flex-1 space-y-1.5 overflow-y-auto p-2.5">
              {blocks.length === 0 ? (
                <div className="flex h-full min-h-[260px] flex-col items-center justify-center rounded-lg border border-dashed border-[#dcd9d0] bg-[#faf9f6] p-5 text-center">
                  <Upload className="mb-2.5 h-5 w-5 text-[#6e6d68]" />
                  <p className="text-xs font-medium text-[#141413]">Drop files or paste (Ctrl+V)</p>
                  <p className="mt-1 text-[11px] leading-relaxed text-[#6e6d68]">
                    Images, PDF pages, DOCX, TXT, and MD. Drag items here to reorder.
                  </p>
                  <button
                    onClick={() => fileInputRef.current?.click()}
                    className="mt-3.5 rounded-md bg-[#141413] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#2a2a28]"
                  >
                    Choose files
                  </button>
                  <button
                    onClick={addSamples}
                    className="mt-2 text-[11px] font-medium text-[#6e6d68] underline underline-offset-2 hover:text-[#141413]"
                  >
                    Load 3 sample plates
                  </button>
                </div>
              ) : (
                blocks.map((b, i) => {
                  const isDragging = dragIdx === i;
                  return (
                    <article
                      key={b.id}
                      draggable
                      onDragStart={(e) => {
                        setDragIdx(i);
                        e.dataTransfer.effectAllowed = "move";
                        e.dataTransfer.setData("text/plain", b.id);
                      }}
                      onDragEnter={(e) => {
                        e.preventDefault();
                        if (dragIdx !== null && dragIdx !== i) {
                          reorderLive(i);
                        }
                      }}
                      onDragOver={(e) => {
                        e.preventDefault();
                        e.dataTransfer.dropEffect = "move";
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        setDragIdx(null);
                      }}
                      onDragEnd={() => setDragIdx(null)}
                      className={`group flex items-center gap-2.5 rounded-lg border p-2 select-none ${
                        dragIdx === null ? "transition-colors" : ""
                      } ${
                        isDragging
                          ? "border-[#141413] bg-[#f5f4f0] opacity-55"
                          : "border-[#eceae4] bg-[#faf9f6] hover:border-[#d5d2c8] hover:bg-white"
                      }`}
                    >
                      <div
                        className="cursor-grab text-[#9e9c95] active:cursor-grabbing group-hover:text-[#141413]"
                        title="Drag to reorder"
                      >
                        <GripVertical className="h-4 w-4" />
                      </div>

                      <div className="relative h-12 w-14 shrink-0 overflow-hidden rounded border border-[#e4e2dc] bg-white">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={b.thumb}
                          alt={b.name}
                          draggable={false}
                          className="h-full w-full object-cover"
                        />
                        <span className="absolute left-1 top-1 rounded bg-[#141413]/80 px-1 text-[9px] font-semibold text-white tabular-nums">
                          {i + 1}
                        </span>
                      </div>

                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-medium text-[#141413]" title={b.name}>
                          {b.name}
                        </p>
                        <p className="mt-0.5 text-[11px] text-[#6e6d68] tabular-nums">
                          {b.width}×{b.height} · {formatBytes(b.fileSize)}
                        </p>
                        <div className="mt-1 flex items-center gap-1 text-[10px] text-[#6e6d68]">
                          {b.kind === "image" ? (
                            <ImageIcon className="h-2.5 w-2.5" />
                          ) : b.kind === "pdf" ? (
                            <FileText className="h-2.5 w-2.5" />
                          ) : (
                            <FileDown className="h-2.5 w-2.5" />
                          )}
                          <span className="uppercase">{b.kind}</span>
                          {b.rotation !== 0 && <span>· {b.rotation}°</span>}
                        </div>
                      </div>

                      <div className="flex shrink-0 flex-col items-end gap-1">
                        <div className="flex items-center gap-0.5">
                          <button
                            onClick={() => move(i, -1)}
                            disabled={i === 0}
                            title="Move up"
                            className="rounded p-1 text-[#6e6d68] hover:bg-[#f5f4f0] hover:text-[#141413] disabled:opacity-25"
                          >
                            <ArrowUp className="h-3 w-3" />
                          </button>
                          <button
                            onClick={() => move(i, 1)}
                            disabled={i === blocks.length - 1}
                            title="Move down"
                            className="rounded p-1 text-[#6e6d68] hover:bg-[#f5f4f0] hover:text-[#141413] disabled:opacity-25"
                          >
                            <ArrowDown className="h-3 w-3" />
                          </button>
                        </div>
                        <div className="flex items-center gap-0.5">
                          <button
                            onClick={() => rotate(b.id)}
                            title="Rotate 90°"
                            className="rounded p-1 text-[#6e6d68] hover:bg-[#f5f4f0] hover:text-[#141413]"
                          >
                            <RotateCw className="h-3 w-3" />
                          </button>
                          <button
                            onClick={() => duplicate(i)}
                            title="Duplicate"
                            className="rounded p-1 text-[#6e6d68] hover:bg-[#f5f4f0] hover:text-[#141413]"
                          >
                            <Copy className="h-3 w-3" />
                          </button>
                          <button
                            onClick={() => remove(b.id)}
                            title="Remove"
                            className="rounded p-1 text-[#6e6d68] hover:bg-red-50 hover:text-red-600"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      </div>
                    </article>
                  );
                })
              )}
            </div>

            {/* Always-visible Add More footer */}
            <div className="border-t border-[#eceae4] p-2.5">
              <button
                onClick={() => fileInputRef.current?.click()}
                className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-dashed border-[#d5d2c8] bg-[#faf9f6] py-2 text-xs font-medium text-[#141413] transition hover:border-[#141413] hover:bg-[#f5f4f0]"
              >
                <Plus className="h-3.5 w-3.5" /> Add more files
              </button>
              {blocks.length > 0 && (
                <p className="mt-1.5 text-center text-[11px] text-[#6e6d68] tabular-nums">
                  {formatBytes(totalInput)} total · drag items above to reorder
                </p>
              )}
            </div>
          </aside>
        )}

        {/* Center Panel: Big Preview Window */}
        <section className="flex min-h-[65vh] flex-col bg-[#1c1c1e] text-white lg:h-full lg:overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 px-4 py-2.5">
            <div className="flex items-center gap-3">
              <span className="text-xs font-medium text-white/80">Preview</span>
              <span className="text-xs text-white/45 tabular-nums">
                {blocks.length > 0 ? `${layout.width} × ${layout.height} px` : "Empty canvas"}
              </span>
            </div>

            <div className="flex items-center gap-1.5">
              <div className="flex rounded-md border border-white/10 bg-white/5 p-0.5 text-[11px] font-medium">
                <button
                  onClick={() => setZoomMode("fit")}
                  className={`rounded px-2 py-1 transition ${
                    zoomMode === "fit" ? "bg-white text-[#141413]" : "text-white/70 hover:text-white"
                  }`}
                >
                  Fit
                </button>
                <button
                  onClick={() => setZoomMode("actual")}
                  className={`rounded px-2 py-1 transition ${
                    zoomMode === "actual" ? "bg-white text-[#141413]" : "text-white/70 hover:text-white"
                  }`}
                >
                  100%
                </button>
              </div>

              <button
                onClick={() => setShowChecker((v) => !v)}
                className={`rounded-md border px-2.5 py-1 text-[11px] font-medium transition ${
                  showChecker
                    ? "border-white/25 bg-white/15 text-white"
                    : "border-white/10 bg-transparent text-white/60 hover:text-white"
                }`}
              >
                Grid
              </button>

              <button
                onClick={() => setExpanded((v) => !v)}
                title={expanded ? "Show panels" : "Expand preview"}
                className="flex items-center gap-1 rounded-md border border-white/10 bg-white/5 px-2.5 py-1 text-[11px] font-medium text-white/80 hover:bg-white/15 hover:text-white"
              >
                {expanded ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
                <span className="hidden sm:inline">{expanded ? "Panels" : "Expand"}</span>
              </button>
            </div>
          </div>

          <div
            className={`thin-scroll-dark relative flex flex-1 overflow-auto p-6 ${
              zoomMode === "fit" ? "items-center justify-center" : "items-start justify-start"
            } ${effectiveTransparent && showChecker ? "checker-dark" : ""}`}
          >
            {blocks.length === 0 ? (
              <div className="m-auto max-w-md text-center">
                <p className="text-sm font-medium text-white/85">No files on the canvas yet</p>
                <p className="mt-1.5 text-xs leading-relaxed text-white/45">
                  Drop images, PDFs, or documents anywhere here, paste an image from your clipboard, or load the sample plates to try it out.
                </p>
                <div className="mt-4 flex items-center justify-center gap-2">
                  <button
                    onClick={() => fileInputRef.current?.click()}
                    className="rounded-md bg-white px-3.5 py-1.5 text-xs font-medium text-[#141413] hover:bg-white/90"
                  >
                    Add files
                  </button>
                  <button
                    onClick={addSamples}
                    className="rounded-md border border-white/15 px-3.5 py-1.5 text-xs font-medium text-white/80 hover:bg-white/10"
                  >
                    Load samples
                  </button>
                </div>
              </div>
            ) : (
              <canvas
                ref={previewRef}
                className={
                  zoomMode === "fit"
                    ? "max-h-full max-w-full rounded shadow-2xl ring-1 ring-white/15"
                    : "m-auto rounded shadow-2xl ring-1 ring-white/15"
                }
              />
            )}

            {processing && (
              <div className="absolute inset-0 flex items-center justify-center bg-black/55 backdrop-blur-xs">
                <div className="flex items-center gap-2.5 rounded-lg bg-white px-4 py-2.5 text-xs font-medium text-[#141413] shadow-lg">
                  <Loader2 className="h-4 w-4 animate-spin" /> Reading files…
                </div>
              </div>
            )}
          </div>

          {error && (
            <div className="flex items-center justify-between gap-3 border-t border-red-500/30 bg-red-950/70 px-4 py-2 text-xs text-red-200">
              <span>{error}</span>
              <button onClick={() => setError(null)} className="font-medium underline">
                Dismiss
              </button>
            </div>
          )}
        </section>

        {/* Right Panel: Layout & Export Inspector */}
        {!expanded && (
          <aside className="thin-scroll flex flex-col gap-5 border-t border-[#e4e2dc] bg-white p-4 lg:h-full lg:overflow-y-auto lg:border-l lg:border-t-0">
            {/* Arrangement */}
            <div>
              <h3 className="mb-2.5 text-xs font-semibold uppercase tracking-wider text-[#6e6d68]">
                Layout
              </h3>
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    { id: "vertical", label: "Vertical", icon: MoveVertical },
                    { id: "horizontal", label: "Horizontal", icon: MoveHorizontal },
                    { id: "grid", label: "Grid", icon: LayoutGrid },
                  ] as const
                ).map((m) => {
                  const Icon = m.icon;
                  const active = opts.layout === m.id;
                  return (
                    <button
                      key={m.id}
                      onClick={() => setOpts((o) => ({ ...o, layout: m.id }))}
                      className={`flex flex-col items-center gap-1 rounded-lg border py-2 text-[11px] font-medium transition ${
                        active
                          ? "border-[#141413] bg-[#141413] text-white"
                          : "border-[#e4e2dc] bg-[#faf9f6] text-[#141413] hover:border-[#c8c5bc]"
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      {m.label}
                    </button>
                  );
                })}
              </div>

              {opts.layout === "grid" && (
                <div className="mt-2.5 flex items-center justify-between rounded-lg border border-[#eceae4] bg-[#faf9f6] px-2.5 py-1.5">
                  <span className="text-xs text-[#6e6d68]">Columns</span>
                  <div className="flex gap-1">
                    {[2, 3, 4].map((c) => (
                      <button
                        key={c}
                        onClick={() => setOpts((o) => ({ ...o, columns: c }))}
                        className={`h-6 w-7 rounded text-xs font-medium tabular-nums ${
                          (opts.columns ?? 2) === c
                            ? "bg-[#141413] text-white"
                            : "text-[#6e6d68] hover:bg-white"
                        }`}
                      >
                        {c}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="mt-3.5 space-y-3">
                <label className="block">
                  <div className="mb-1 flex justify-between text-xs">
                    <span className="text-[#6e6d68]">Spacing</span>
                    <span className="font-medium tabular-nums">{opts.gap} px</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={120}
                    value={opts.gap}
                    onChange={(e) => setOpts((o) => ({ ...o, gap: Number(e.target.value) }))}
                    className="w-full"
                  />
                </label>

                <label className="block">
                  <div className="mb-1 flex justify-between text-xs">
                    <span className="text-[#6e6d68]">Margins</span>
                    <span className="font-medium tabular-nums">{opts.padding} px</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={160}
                    value={opts.padding}
                    onChange={(e) => setOpts((o) => ({ ...o, padding: Number(e.target.value) }))}
                    className="w-full"
                  />
                </label>
              </div>

              <div className="mt-3.5 grid grid-cols-2 gap-2">
                <div>
                  <span className="mb-1 block text-[11px] text-[#6e6d68]">Alignment</span>
                  <div className="grid grid-cols-3 rounded-md bg-[#f5f4f0] p-0.5 text-[11px] font-medium">
                    {(["start", "center", "end"] as const).map((a) => (
                      <button
                        key={a}
                        onClick={() => setOpts((o) => ({ ...o, align: a }))}
                        className={`rounded py-1 capitalize ${
                          opts.align === a ? "bg-white text-[#141413] shadow-xs" : "text-[#6e6d68]"
                        }`}
                      >
                        {a === "start" ? "Top" : a === "center" ? "Mid" : "End"}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <span className="mb-1 block text-[11px] text-[#6e6d68]">Sizing</span>
                  <div className="grid grid-cols-2 rounded-md bg-[#f5f4f0] p-0.5 text-[11px] font-medium">
                    <button
                      onClick={() => setOpts((o) => ({ ...o, fit: "native" }))}
                      className={`rounded py-1 ${
                        opts.fit === "native" ? "bg-white text-[#141413] shadow-xs" : "text-[#6e6d68]"
                      }`}
                    >
                      Native
                    </button>
                    <button
                      onClick={() => setOpts((o) => ({ ...o, fit: "fit" }))}
                      className={`rounded py-1 ${
                        opts.fit === "fit" ? "bg-white text-[#141413] shadow-xs" : "text-[#6e6d68]"
                      }`}
                    >
                      Match
                    </button>
                  </div>
                </div>
              </div>
            </div>

            <hr className="border-[#eceae4]" />

            {/* Background */}
            <div>
              <h3 className="mb-2.5 text-xs font-semibold uppercase tracking-wider text-[#6e6d68]">
                Background
              </h3>
              <div className="flex flex-wrap items-center gap-2">
                {BG_PRESETS.map((c) => (
                  <button
                    key={c}
                    onClick={() => setOpts((o) => ({ ...o, background: c, transparent: false }))}
                    className={`h-6 w-6 rounded-full border transition ${
                      opts.background === c && !opts.transparent
                        ? "border-[#141413] ring-2 ring-[#141413]/20"
                        : "border-[#d5d2c8]"
                    }`}
                    style={{ background: c }}
                    title={c}
                  />
                ))}
                <label
                  className="relative flex h-6 w-6 cursor-pointer items-center justify-center rounded-full border border-dashed border-[#c8c5bc] text-xs text-[#6e6d68] hover:border-[#141413]"
                  title="Custom color"
                >
                  +
                  <input
                    type="color"
                    value={opts.background}
                    onChange={(e) =>
                      setOpts((o) => ({ ...o, background: e.target.value, transparent: false }))
                    }
                    className="absolute inset-0 cursor-pointer opacity-0"
                  />
                </label>
              </div>

              <label className="mt-2.5 flex cursor-pointer items-center justify-between rounded-lg border border-[#eceae4] bg-[#faf9f6] px-2.5 py-2">
                <span className="text-xs text-[#141413]">Transparent (PNG / WebP)</span>
                <input
                  type="checkbox"
                  checked={opts.transparent}
                  onChange={(e) => setOpts((o) => ({ ...o, transparent: e.target.checked }))}
                  className="h-4 w-4 accent-[#141413]"
                />
              </label>
            </div>

            <hr className="border-[#eceae4]" />

            {/* Export */}
            <div className="mt-auto">
              <h3 className="mb-2.5 text-xs font-semibold uppercase tracking-wider text-[#6e6d68]">
                Export
              </h3>
              <div className="grid grid-cols-5 gap-1">
                {FORMATS.map((f) => (
                  <button
                    key={f.id}
                    onClick={() => setFormat(f.id)}
                    className={`rounded-md border py-1.5 text-center text-[11px] font-medium transition ${
                      format === f.id
                        ? "border-[#141413] bg-[#141413] text-white"
                        : "border-[#e4e2dc] bg-[#faf9f6] text-[#141413] hover:border-[#c8c5bc]"
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
              <p className="mt-1.5 text-[11px] text-[#6e6d68]">
                {FORMATS.find((f) => f.id === format)?.hint}
              </p>

              {format === "pdf" && (
                <div className="mt-2.5 grid grid-cols-2 rounded-md bg-[#f5f4f0] p-0.5 text-[11px] font-medium">
                  <button
                    onClick={() => setPdfMode("stitched")}
                    className={`rounded py-1.5 ${
                      pdfMode === "stitched" ? "bg-white text-[#141413] shadow-xs" : "text-[#6e6d68]"
                    }`}
                  >
                    Single sheet
                  </button>
                  <button
                    onClick={() => setPdfMode("multipage")}
                    className={`rounded py-1.5 ${
                      pdfMode === "multipage" ? "bg-white text-[#141413] shadow-xs" : "text-[#6e6d68]"
                    }`}
                  >
                    Multi-page
                  </button>
                </div>
              )}

              <div className="mt-3 flex overflow-hidden rounded-lg border border-[#e4e2dc] bg-[#faf9f6] focus-within:border-[#141413]">
                <input
                  value={fileName}
                  onChange={(e) => setFileName(e.target.value)}
                  className="w-full bg-transparent px-2.5 py-2 text-xs font-medium outline-none"
                  placeholder="merged"
                />
                <span className="flex items-center border-l border-[#e4e2dc] bg-[#f5f4f0] px-2.5 text-xs font-medium text-[#6e6d68]">
                  .{FORMATS.find((f) => f.id === format)?.ext}
                </span>
              </div>

              {tooBig && (
                <p className="mt-2.5 rounded-md border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-800">
                  Canvas exceeds 12,000 px on one side. Consider using Match sizing or Grid layout.
                </p>
              )}

              <button
                onClick={openExportDialog}
                disabled={blocks.length === 0 || exporting || processing}
                className="mt-3 flex w-full items-center justify-center gap-2 rounded-lg bg-[#141413] px-4 py-2.5 text-xs font-medium text-white transition hover:bg-[#2a2a28] disabled:cursor-not-allowed disabled:opacity-40"
              >
                {exporting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
                {exporting ? "Preparing file…" : `Download ${format.toUpperCase()}`}
              </button>
            </div>
          </aside>
        )}
      </main>

      {exportOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#141413]/45 p-4 backdrop-blur-[2px]"
          onClick={() => !exporting && setExportOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-xl border border-[#e4e2dc] bg-white p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-[#141413]">Export file</h3>
                <p className="mt-0.5 text-xs text-[#6e6d68] tabular-nums">
                  {(fileName.trim() || "merged").replace(/[^\w\- ]+/g, "").trim() || "merged"}.
                  {FORMATS.find((f) => f.id === format)?.ext} · {blocks.length} {blocks.length === 1 ? "item" : "items"}
                </p>
              </div>
              <button
                onClick={() => setExportOpen(false)}
                disabled={exporting}
                className="rounded p-1 text-[#6e6d68] hover:bg-[#f5f4f0] hover:text-[#141413]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-2.5">
              {/* Full Quality Option */}
              <button
                type="button"
                onClick={() => setExportMode("full")}
                className={`w-full rounded-lg border p-3.5 text-left transition ${
                  exportMode === "full"
                    ? "border-[#141413] bg-[#faf9f6] ring-1 ring-[#141413]"
                    : "border-[#e4e2dc] bg-white hover:border-[#c8c5bc]"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#141413]">Full quality</span>
                  <span className="text-xs font-semibold text-[#141413] tabular-nums">
                    {calculatingFull ? "Calculating…" : fullBlob ? formatBytes(fullBlob.size) : "—"}
                  </span>
                </div>
                <p className="mt-1 text-[11px] text-[#6e6d68] tabular-nums">
                  Native {layout.width} × {layout.height} px · 100% lossless / max quality
                </p>
              </button>

              {/* Size Reducer Option */}
              <div
                onClick={() => setExportMode("reduced")}
                className={`cursor-pointer rounded-lg border p-3.5 transition ${
                  exportMode === "reduced"
                    ? "border-[#141413] bg-[#faf9f6] ring-1 ring-[#141413]"
                    : "border-[#e4e2dc] bg-white hover:border-[#c8c5bc]"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold text-[#141413]">Size reducer</span>
                    {fullBlob && reducedBlob && reducedBlob.size < fullBlob.size && (
                      <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-800 tabular-nums">
                        {Math.max(1, Math.round((1 - reducedBlob.size / fullBlob.size) * 100))}% smaller
                      </span>
                    )}
                  </div>
                  <span className="text-xs font-semibold text-[#141413] tabular-nums">
                    {calculatingReduced ? "Calculating…" : reducedBlob ? formatBytes(reducedBlob.size) : "—"}
                  </span>
                </div>
                <p className="mt-1 text-[11px] text-[#6e6d68] tabular-nums">
                  {Math.max(1, Math.round(layout.width * reduceScale))} ×{" "}
                  {Math.max(1, Math.round(layout.height * reduceScale))} px · {Math.round(reduceScale * 100)}% scale
                  {format !== "png" ? ` · ${Math.round(reduceQuality * 100)}% quality` : ""}
                </p>

                {exportMode === "reduced" && (
                  <div className="mt-3 space-y-2.5 border-t border-[#eceae4] pt-3" onClick={(e) => e.stopPropagation()}>
                    <div className="grid grid-cols-3 gap-1.5">
                      {[
                        { label: "Light", s: 0.85, q: 0.88 },
                        { label: "Balanced", s: 0.7, q: 0.78 },
                        { label: "Compact", s: 0.5, q: 0.65 },
                      ].map((p) => {
                        const active = Math.abs(reduceScale - p.s) < 0.02 && Math.abs(reduceQuality - p.q) < 0.02;
                        return (
                          <button
                            key={p.label}
                            type="button"
                            onClick={() => {
                              setReduceScale(p.s);
                              setReduceQuality(p.q);
                            }}
                            className={`rounded-md border py-1 text-[11px] font-medium ${
                              active
                                ? "border-[#141413] bg-[#141413] text-white"
                                : "border-[#e4e2dc] bg-white text-[#141413] hover:bg-[#f5f4f0]"
                            }`}
                          >
                            {p.label}
                          </button>
                        );
                      })}
                    </div>

                    <label className="block">
                      <div className="mb-1 flex justify-between text-[11px]">
                        <span className="text-[#6e6d68]">Resolution scale</span>
                        <span className="font-medium tabular-nums">{Math.round(reduceScale * 100)}%</span>
                      </div>
                      <input
                        type="range"
                        min={25}
                        max={100}
                        step={5}
                        value={Math.round(reduceScale * 100)}
                        onChange={(e) => setReduceScale(Number(e.target.value) / 100)}
                        className="w-full"
                      />
                    </label>

                    {format !== "png" && (
                      <label className="block">
                        <div className="mb-1 flex justify-between text-[11px]">
                          <span className="text-[#6e6d68]">Compression quality</span>
                          <span className="font-medium tabular-nums">{Math.round(reduceQuality * 100)}%</span>
                        </div>
                        <input
                          type="range"
                          min={30}
                          max={95}
                          step={5}
                          value={Math.round(reduceQuality * 100)}
                          onChange={(e) => setReduceQuality(Number(e.target.value) / 100)}
                          className="w-full"
                        />
                      </label>
                    )}
                  </div>
                )}
              </div>
            </div>

            <div className="mt-4 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setExportOpen(false)}
                disabled={exporting}
                className="rounded-lg border border-[#e4e2dc] bg-white px-3.5 py-2 text-xs font-medium text-[#141413] hover:bg-[#f5f4f0]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmDownload}
                disabled={
                  exporting ||
                  (exportMode === "full" ? calculatingFull : calculatingReduced)
                }
                className="flex items-center gap-1.5 rounded-lg bg-[#141413] px-4 py-2 text-xs font-medium text-white hover:bg-[#2a2a28] disabled:opacity-45"
              >
                {exporting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
                <span>
                  Download{" "}
                  {exportMode === "full"
                    ? fullBlob
                      ? `(${formatBytes(fullBlob.size)})`
                      : ""
                    : reducedBlob
                      ? `(${formatBytes(reducedBlob.size)})`
                      : ""}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      {notice && (
        <div className="fixed bottom-4 left-1/2 z-50 flex -translate-x-1/2 items-center gap-2 rounded-lg border border-white/10 bg-[#141413] px-3.5 py-2 text-xs font-medium text-white shadow-xl">
          <Check className="h-3.5 w-3.5 text-emerald-400" />
          <span>{notice}</span>
        </div>
      )}
    </div>
  );
}
