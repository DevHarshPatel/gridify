"use client";

import {
  ArrowLeft,
  ArrowRight,
  Check,
  Download,
  FileImage,
  ImagePlus,
  Layers3,
  Minus,
  MoveHorizontal,
  Plus,
  SlidersHorizontal,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { ChangeEvent, DragEvent, PointerEvent as ReactPointerEvent, useEffect, useMemo, useRef, useState } from "react";

type SortMode = "name" | "added" | "modified";
type ExportFormat = "png" | "jpeg";
type Orientation = "portrait" | "landscape";
type PhotoMark = "none" | "success" | "unsuccessful";

type Photo = {
  id: string;
  name: string;
  caption: string;
  mark: PhotoMark;
  file: File;
  sourceUrl: string;
  thumbnailUrl: string;
  addedAt: number;
  modifiedAt: number;
};

const THUMBNAIL_SIZE = 720;
const A4_RATIO = Math.SQRT2;
const EXPORT_LONG_EDGE = 2400;
const SWIPE_THRESHOLD = 90;

// Exam-board colour coding: green = successful, red = not successful.
const MARK_STYLES: Record<Exclude<PhotoMark, "none">, { background: string; ink: string }> = {
  success: { background: "#c8ecc0", ink: "#163a1d" },
  unsuccessful: { background: "#f8c9c3", ink: "#6d1f16" },
};

function truncateToWidth(context: CanvasRenderingContext2D, text: string, maxWidth: number) {
  if (context.measureText(text).width <= maxWidth) return text;
  let result = text;
  while (result.length > 1 && context.measureText(`${result}…`).width > maxWidth) result = result.slice(0, -1);
  return `${result}…`;
}

function makeId(file: File, index: number) {
  return `${file.name}-${file.size}-${file.lastModified}-${index}`;
}

async function createThumbnail(file: File): Promise<string> {
  const sourceUrl = URL.createObjectURL(file);

  try {
    let width: number;
    let height: number;
    let drawable: ImageBitmap | HTMLImageElement;

    if ("createImageBitmap" in window) {
      drawable = await createImageBitmap(file);
      width = drawable.width;
      height = drawable.height;
    } else {
      const image = new Image();
      image.src = sourceUrl;
      await new Promise<void>((resolve, reject) => {
        image.onload = () => resolve();
        image.onerror = () => reject(new Error("This image could not be read."));
      });
      drawable = image;
      width = image.naturalWidth;
      height = image.naturalHeight;
    }

    const scale = Math.min(1, THUMBNAIL_SIZE / Math.max(width, height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const context = canvas.getContext("2d");

    if (!context) throw new Error("Canvas is not supported in this browser.");
    context.drawImage(drawable, 0, 0, canvas.width, canvas.height);
    if ("close" in drawable) drawable.close();
    return canvas.toDataURL("image/jpeg", 0.9);
  } finally {
    URL.revokeObjectURL(sourceUrl);
  }
}

function fileIsImage(file: File) {
  return file.type.startsWith("image/") || /\.(jpe?g|png|webp|heic|heif)$/i.test(file.name);
}

function sortPhotos(photos: Photo[], sortMode: SortMode) {
  return [...photos].sort((a, b) => {
    if (sortMode === "name") return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" });
    if (sortMode === "modified") return b.modifiedAt - a.modifiedAt;
    return a.addedAt - b.addedAt;
  });
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("One of the images could not be exported."));
    image.src = url;
  });
}

async function renderSheet(
  photos: Photo[],
  columns: number,
  rows: number,
  spacing: number,
  imageScale: number,
  previewSheetWidth: number,
  orientation: Orientation,
  showCaptions: boolean,
  format: ExportFormat,
) {
  const canvasLongEdge = Math.round(EXPORT_LONG_EDGE * (imageScale / 100));
  const canvasWidth = orientation === "portrait" ? Math.round(canvasLongEdge / A4_RATIO) : canvasLongEdge;
  const canvasHeight = orientation === "portrait" ? canvasLongEdge : Math.round(canvasLongEdge / A4_RATIO);
  const previewWidth = previewSheetWidth || 960 * (imageScale / 100);
  const exportScale = canvasWidth / previewWidth;
  const exportSpacing = Math.max(0, Math.round(spacing * exportScale));
  const contentWidth = canvasWidth - exportSpacing * 2;
  const contentHeight = canvasHeight - exportSpacing * 2;
  const tileWidth = Math.floor((contentWidth - exportSpacing * (columns - 1)) / columns);
  const tileHeight = Math.floor((contentHeight - exportSpacing * (rows - 1)) / rows);
  const canvas = document.createElement("canvas");
  canvas.width = canvasWidth;
  canvas.height = canvasHeight;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Canvas is not supported in this browser.");

  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, canvas.width, canvas.height);

  const images = await Promise.all(photos.map((photo) => loadImage(photo.sourceUrl)));
  photos.forEach((photo, index) => {
    const image = images[index];
    const column = index % columns;
    const row = Math.floor(index / columns);
    const x = exportSpacing + column * (tileWidth + exportSpacing);
    const y = exportSpacing + row * (tileHeight + exportSpacing);
    const captionHeight = showCaptions ? Math.min(38, Math.round(tileHeight * 0.2)) : 0;
    const frameHeight = Math.max(1, tileHeight - captionHeight);

    // Fit the whole image inside its tile — never crop it. As columns or rows
    // increase the tile shrinks and the image is drawn smaller to match.
    const imageRatio = image.naturalWidth / image.naturalHeight;
    const frameRatio = tileWidth / frameHeight;
    let drawWidth = tileWidth;
    let drawHeight = frameHeight;
    if (imageRatio > frameRatio) drawHeight = tileWidth / imageRatio;
    else drawWidth = frameHeight * imageRatio;
    context.drawImage(image, x + (tileWidth - drawWidth) / 2, y + (frameHeight - drawHeight) / 2, drawWidth, drawHeight);

    if (showCaptions) {
      // Only marked images get a coloured caption bar; unmarked captions sit on the plain sheet.
      const style = photo.mark === "none" ? null : MARK_STYLES[photo.mark];
      if (style) {
        context.fillStyle = style.background;
        context.fillRect(x, y + frameHeight, tileWidth, captionHeight);
      }
      context.fillStyle = style ? style.ink : "#171918";
      context.font = `600 ${Math.max(9, Math.round(captionHeight * 0.55))}px Arial, sans-serif`;
      context.textBaseline = "middle";
      const captionText = truncateToWidth(context, photo.caption || photo.name, Math.max(1, tileWidth - 16));
      context.fillText(captionText, x + 8, y + frameHeight + captionHeight / 2);
    }
  });

  return canvas.toDataURL(format === "png" ? "image/png" : "image/jpeg", format === "png" ? undefined : 0.94);
}

function downloadDataUrl(dataUrl: string, filename: string) {
  const link = document.createElement("a");
  link.href = dataUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
}

export default function Home() {
  const inputRef = useRef<HTMLInputElement>(null);
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [columns, setColumns] = useState(4);
  const [rows, setRows] = useState(3);
  const [spacing, setSpacing] = useState(12);
  const [imageScale, setImageScale] = useState(100);
  const [orientation, setOrientation] = useState<Orientation>("portrait");
  const [sortMode, setSortMode] = useState<SortMode>("name");
  const [showCaptions, setShowCaptions] = useState(false);
  const [format, setFormat] = useState<ExportFormat>("png");
  const [activeSheet, setActiveSheet] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [progress, setProgress] = useState(0);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const sheetRef = useRef<HTMLDivElement>(null);
  const [previewSheetWidth, setPreviewSheetWidth] = useState(0);
  const [isReviewing, setIsReviewing] = useState(false);
  const [reviewIndex, setReviewIndex] = useState(0);
  const [reviewOffset, setReviewOffset] = useState({ x: 0, y: 0 });
  const [reviewExit, setReviewExit] = useState<"left" | "right" | null>(null);
  const [isCardDragging, setIsCardDragging] = useState(false);
  const [hasReviewed, setHasReviewed] = useState(false);
  const reviewPanelRef = useRef<HTMLDivElement>(null);
  const reviewTriggerRef = useRef<HTMLButtonElement>(null);
  const dragOriginRef = useRef<{ x: number; y: number } | null>(null);
  const offsetRef = useRef({ x: 0, y: 0 });
  const exitTimerRef = useRef<number | null>(null);

  const sortedPhotos = useMemo(() => sortPhotos(photos, sortMode), [photos, sortMode]);
  const successCount = sortedPhotos.filter((photo) => photo.mark === "success").length;
  const unsuccessfulCount = sortedPhotos.filter((photo) => photo.mark === "unsuccessful").length;
  const capacity = columns * rows;
  const sheets = useMemo(() => {
    const pages: Photo[][] = [];
    for (let index = 0; index < sortedPhotos.length; index += capacity) pages.push(sortedPhotos.slice(index, index + capacity));
    return pages;
  }, [sortedPhotos, capacity]);
  const currentSheet = sheets[activeSheet] ?? [];
  const reviewPhoto = sortedPhotos[reviewIndex];
  const reviewTotal = sortedPhotos.length;

  useEffect(() => {
    setActiveSheet((sheet) => Math.min(sheet, Math.max(0, sheets.length - 1)));
  }, [sheets.length]);

  useEffect(() => {
    const element = sheetRef.current;
    if (!element) return;
    const updateWidth = () => setPreviewSheetWidth(element.clientWidth);
    updateWidth();
    const observer = new ResizeObserver(updateWidth);
    observer.observe(element);
    return () => observer.disconnect();
  }, [currentSheet.length, columns, rows, imageScale, spacing, orientation]);

  const addFiles = async (files: FileList | File[]) => {
    const imageFiles = Array.from(files).filter(fileIsImage);
    if (!imageFiles.length) {
      setError("Please choose image files in JPEG, PNG, WebP, or HEIC format.");
      return;
    }

    setError("");
    setIsProcessing(true);
    setProgress(0);
    setStatus(`Preparing ${imageFiles.length} ${imageFiles.length === 1 ? "photo" : "photos"}...`);
    const addedAt = Date.now();
    const prepared: Photo[] = [];

    for (let index = 0; index < imageFiles.length; index += 1) {
      const file = imageFiles[index];
      try {
        const thumbnailUrl = await createThumbnail(file);
        prepared.push({
          id: makeId(file, index),
          name: file.name,
          caption: file.name.replace(/\.[^/.]+$/, ""),
          mark: "none",
          file,
          sourceUrl: URL.createObjectURL(file),
          thumbnailUrl,
          addedAt: addedAt + index,
          modifiedAt: file.lastModified,
        });
        setProgress(Math.round(((index + 1) / imageFiles.length) * 100));
      } catch {
        setError(`Could not read ${file.name}. It was skipped.`);
      }
    }

    setPhotos((existing) => [...existing, ...prepared]);
    setActiveSheet(0);
    setIsProcessing(false);
    setStatus(prepared.length ? `${prepared.length} ${prepared.length === 1 ? "photo" : "photos"} ready` : "");
    if (inputRef.current) inputRef.current.value = "";
  };

  const onInputChange = (event: ChangeEvent<HTMLInputElement>) => {
    if (event.target.files) void addFiles(event.target.files);
  };

  const onDrop = (event: DragEvent<HTMLLabelElement>) => {
    event.preventDefault();
    setIsDragging(false);
    if (event.dataTransfer.files.length) void addFiles(event.dataTransfer.files);
  };

  const updateCaption = (id: string, caption: string) => {
    setPhotos((existing) => existing.map((photo) => photo.id === id ? { ...photo, caption } : photo));
  };

  const setPhotoMark = (id: string, mark: PhotoMark) => {
    setPhotos((existing) => existing.map((photo) => photo.id === id ? { ...photo, mark: photo.mark === mark ? "none" : mark } : photo));
  };

  const removePhoto = (id: string) => {
    const target = photos.find((photo) => photo.id === id);
    if (target) URL.revokeObjectURL(target.sourceUrl);
    setPhotos((existing) => existing.filter((photo) => photo.id !== id));
    setStatus(target ? `Removed ${target.name}` : "");
  };

  const openReview = () => {
    const firstUnmarked = sortedPhotos.findIndex((photo) => photo.mark === "none");
    offsetRef.current = { x: 0, y: 0 };
    setReviewOffset({ x: 0, y: 0 });
    setReviewExit(null);
    setReviewIndex(firstUnmarked === -1 ? 0 : firstUnmarked);
    setHasReviewed(true);
    setIsReviewing(true);
  };

  const closeReview = () => {
    setIsReviewing(false);
    setReviewOffset({ x: 0, y: 0 });
    setReviewExit(null);
    window.setTimeout(() => reviewTriggerRef.current?.focus(), 0);
  };

  // Animate the card off-screen, then write the mark and move to the next image.
  const swipeReviewPhoto = (direction: "left" | "right") => {
    if (!reviewPhoto || reviewExit) return;
    const photo = reviewPhoto;
    setReviewExit(direction);
    setReviewOffset({ x: 0, y: 0 });
    offsetRef.current = { x: 0, y: 0 };
    setIsCardDragging(false);
    exitTimerRef.current = window.setTimeout(() => {
      setPhotos((existing) => existing.map((item) => item.id === photo.id
        ? { ...item, mark: direction === "right" ? "success" : "unsuccessful" }
        : item));
      setReviewExit(null);
      setReviewIndex((index) => index + 1);
    }, 220);
  };

  const deleteReviewPhoto = () => {
    if (!reviewPhoto || reviewExit) return;
    removePhoto(reviewPhoto.id);
    setReviewOffset({ x: 0, y: 0 });
    offsetRef.current = { x: 0, y: 0 };
  };

  const undoReview = () => {
    if (reviewExit) return;
    setReviewOffset({ x: 0, y: 0 });
    offsetRef.current = { x: 0, y: 0 };
    setReviewIndex((index) => Math.max(0, index - 1));
  };

  const onReviewPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (reviewExit) return;
    dragOriginRef.current = { x: event.clientX, y: event.clientY };
    setIsCardDragging(true);
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const onReviewPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const origin = dragOriginRef.current;
    if (!origin) return;
    const next = { x: event.clientX - origin.x, y: event.clientY - origin.y };
    offsetRef.current = next;
    setReviewOffset(next);
  };

  const endReviewDrag = () => {
    if (!dragOriginRef.current) return;
    dragOriginRef.current = null;
    setIsCardDragging(false);
    if (Math.abs(offsetRef.current.x) > SWIPE_THRESHOLD) swipeReviewPhoto(offsetRef.current.x > 0 ? "right" : "left");
    else {
      offsetRef.current = { x: 0, y: 0 };
      setReviewOffset({ x: 0, y: 0 });
    }
  };

  // Keyboard shortcuts read through a ref so the listener never goes stale.
  const reviewActionsRef = useRef({ swipeReviewPhoto, deleteReviewPhoto, closeReview, undoReview });
  reviewActionsRef.current = { swipeReviewPhoto, deleteReviewPhoto, closeReview, undoReview };

  useEffect(() => {
    if (!isReviewing) return;
    reviewPanelRef.current?.focus();
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const onKeyDown = (event: KeyboardEvent) => {
      const actions = reviewActionsRef.current;
      if (event.key === "Escape") {
        event.preventDefault();
        actions.closeReview();
        return;
      }
      if (event.key === "ArrowLeft") {
        event.preventDefault();
        actions.swipeReviewPhoto("left");
        return;
      }
      if (event.key === "ArrowRight") {
        event.preventDefault();
        actions.swipeReviewPhoto("right");
        return;
      }
      if (event.key === "Delete" || event.key === "Backspace") {
        event.preventDefault();
        actions.deleteReviewPhoto();
        return;
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z") {
        event.preventDefault();
        actions.undoReview();
        return;
      }
      if (event.key === "Tab") {
        const panel = reviewPanelRef.current;
        if (!panel) return;
        const focusable = Array.from(panel.querySelectorAll<HTMLElement>("button:not(:disabled)"));
        if (!focusable.length) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [isReviewing]);

  useEffect(() => () => {
    if (exitTimerRef.current) window.clearTimeout(exitTimerRef.current);
  }, []);

  useEffect(() => {
    if (isReviewing && photos.length === 0) setIsReviewing(false);
  }, [isReviewing, photos.length]);

  const changeColumns = (value: number) => setColumns(Math.min(20, Math.max(2, value)));
  const changeRows = (value: number) => setRows(Math.min(20, Math.max(1, value)));

  const exportSheet = async (sheetIndex: number) => {
    if (!sheets[sheetIndex]?.length || isExporting) return;
    setError("");
    setIsExporting(true);
    setStatus(`Rendering sheet ${sheetIndex + 1}...`);
    try {
      const dataUrl = await renderSheet(sheets[sheetIndex], columns, rows, spacing, imageScale, previewSheetWidth, orientation, showCaptions, format);
      downloadDataUrl(dataUrl, `gridify-sheet-${sheetIndex + 1}.${format === "png" ? "png" : "jpg"}`);
      setStatus(`Sheet ${sheetIndex + 1} downloaded`);
    } catch (exportError) {
      setError(exportError instanceof Error ? exportError.message : "Export failed. Please try again.");
    } finally {
      setIsExporting(false);
    }
  };

  const exportAll = async () => {
    if (!sheets.length || isExporting) return;
    setError("");
    setIsExporting(true);
    try {
      for (let index = 0; index < sheets.length; index += 1) {
        setStatus(`Rendering sheet ${index + 1} of ${sheets.length}...`);
        const dataUrl = await renderSheet(sheets[index], columns, rows, spacing, imageScale, previewSheetWidth, orientation, showCaptions, format);
        downloadDataUrl(dataUrl, `gridify-sheet-${index + 1}.${format === "png" ? "png" : "jpg"}`);
        await new Promise((resolve) => setTimeout(resolve, 180));
      }
      setStatus(`${sheets.length} ${sheets.length === 1 ? "sheet" : "sheets"} downloaded`);
    } catch (exportError) {
      setError(exportError instanceof Error ? exportError.message : "Export failed. Please try again.");
    } finally {
      setIsExporting(false);
    }
  };

  const swipeProgress = Math.max(-1, Math.min(1, reviewOffset.x / SWIPE_THRESHOLD));
  const cardTransform = reviewExit
    ? `translate(${(reviewExit === "left" ? -1 : 1) * 760}px, 60px) rotate(${(reviewExit === "left" ? -1 : 1) * 16}deg)`
    : `translate(${reviewOffset.x}px, ${reviewOffset.y}px) rotate(${reviewOffset.x / 22}deg)`;
  const reviewProgress = reviewTotal ? Math.round((Math.min(reviewIndex, reviewTotal) / reviewTotal) * 100) : 0;

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="wordmark" aria-label="Gridify home">
          <span className="wordmark-mark" aria-hidden="true"><span /></span>
          <span>Gridify</span><span className="byline">By Harsh Patel</span>
        </div>
        <div className="topbar-meta">
          <span>Made for artists.</span>
        </div>
      </header>

      <main className="main">
        <h1 className="visually-hidden">Gridify contact sheet maker</h1>

        {photos.length === 0 && !isProcessing ? (
          <label
            className={`upload-zone${isDragging ? " is-dragging" : ""}`}
            htmlFor="photo-upload"
            onDragEnter={(event) => { event.preventDefault(); setIsDragging(true); }}
            onDragOver={(event) => event.preventDefault()}
            onDragLeave={(event) => { if (event.currentTarget === event.target) setIsDragging(false); }}
            onDrop={onDrop}
          >
            <div className="upload-inner">
              <div className="upload-icon"><Upload size={20} strokeWidth={1.7} aria-hidden="true" /></div>
              <p className="upload-title">Drop your photos here</p>
              <p className="upload-detail">Up to 100+ images · JPEG, PNG, WebP, HEIC</p>
              <span className="primary-button"><ImagePlus size={16} aria-hidden="true" /> Choose files</span>
              <input ref={inputRef} id="photo-upload" className="file-input" type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif" multiple onChange={onInputChange} />
            </div>
          </label>
        ) : (
          <div className="workspace">
            <section className="preview-section" aria-labelledby="preview-title">
              <div className="workspace-header">
                <div>
                  <span className="section-title" id="preview-title">Live preview</span>
                  <span className="section-meta"> &nbsp;·&nbsp; {photos.length} {photos.length === 1 ? "image" : "images"}</span>
                </div>
                <div className="workspace-actions">
                  {!hasReviewed && (
                    <span className="review-coach" aria-hidden="true">
                      <span>Swipe to colour code images</span>
                      <svg className="review-coach-arrow" viewBox="0 0 46 26" fill="none">
                        <path d="M4 20C14 24 34 14 40 14" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
                        <path d="M32 9.5L40 14L32 18.5" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                    </span>
                  )}
                  <button ref={reviewTriggerRef} type="button" className="primary-button review-cta" onClick={openReview}><MoveHorizontal size={16} aria-hidden="true" /> Review</button>
                  <label className="secondary-button" htmlFor="photo-upload"><Plus size={15} aria-hidden="true" /> Add photos<input ref={inputRef} id="photo-upload" className="file-input" type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif" multiple onChange={onInputChange} /></label>
                </div>
              </div>
              <div className="preview-wrap">
                {isProcessing ? (
                  <div className="preview-empty" aria-live="polite" aria-busy="true">
                    <div className="preview-empty-inner">
                      <Layers3 size={32} strokeWidth={1.4} aria-hidden="true" />
                      <p>Generating thumbnails<br /><strong>{progress}% ready</strong></p>
                    </div>
                  </div>
                ) : (                    <div ref={sheetRef} className="sheet-canvas" style={{ width: `${imageScale}%`, aspectRatio: orientation === "portrait" ? "1 / 1.4142" : "1.4142 / 1", padding: `${spacing}px` }}>
                    <div className="sheet-grid" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`, gridTemplateRows: `repeat(${rows}, minmax(0, 1fr))`, gap: `${spacing}px` }}>
                      {currentSheet.map((photo) => (
                        <figure className="photo-tile" key={photo.id}>
                          <div className="photo-frame"><img src={photo.thumbnailUrl} alt={photo.caption || photo.name} /></div>
                          {showCaptions && <figcaption className={`mark-${photo.mark}`}>{photo.caption || photo.name}</figcaption>}
                        </figure>
                      ))}
                    </div>
                  </div>
                )}
              </div>
              {sheets.length > 0 && !isProcessing && (
                <div className="sheet-nav" aria-label="Sheet navigation">
                  <button className="icon-button" type="button" aria-label="Previous sheet" onClick={() => setActiveSheet((sheet) => Math.max(0, sheet - 1))} disabled={activeSheet === 0}><ArrowLeft size={15} aria-hidden="true" /></button>
                  <span className="sheet-indicator">SHEET {activeSheet + 1} / {sheets.length}</span>
                  <button className="icon-button" type="button" aria-label="Next sheet" onClick={() => setActiveSheet((sheet) => Math.min(sheets.length - 1, sheet + 1))} disabled={activeSheet === sheets.length - 1}><ArrowRight size={15} aria-hidden="true" /></button>
                </div>
              )}
              <div className={`status${error ? " error" : ""}`} role={error ? "alert" : "status"} aria-live="polite">{error || status}</div>
            </section>

            <aside className="control-panel" aria-label="Grid controls">
              <h2><SlidersHorizontal size={15} style={{ verticalAlign: "-3px", marginRight: 6 }} aria-hidden="true" /> Sheet settings</h2>
              <div className="control-group">
                <div className="control-label"><span>Canvas</span><span className="control-value">A4</span></div>
                <select className="select" aria-label="Canvas orientation" value={orientation} onChange={(event) => setOrientation(event.target.value as Orientation)}>
                  <option value="portrait">Portrait · 210 × 297 mm</option>
                  <option value="landscape">Landscape · 297 × 210 mm</option>
                </select>
              </div>
              <div className="control-group">
                <div className="control-label"><span>Grid</span><span className="control-value">{capacity} / SHEET</span></div>
                <div className="control-row">
                  <label className="field"><span>COL</span><input aria-label="Columns" type="number" min="2" max="20" value={columns} onChange={(event) => changeColumns(Number(event.target.value))} /></label>
                  <label className="field"><span>ROW</span><input aria-label="Rows" type="number" min="1" max="20" value={rows} onChange={(event) => changeRows(Number(event.target.value))} /></label>
                </div>
              </div>
              <div className="control-group">
                <div className="control-label"><span>Image size</span><span className="control-value">{imageScale}%</span></div>
                <input className="range" aria-label="Image size" type="range" min="85" max="125" step="5" value={imageScale} onChange={(event) => setImageScale(Number(event.target.value))} />
                <div className="control-hint">Scale every tile together</div>
              </div>
              <div className="control-group">
                <div className="control-label"><span>Spacing</span><span className="control-value">{spacing}px</span></div>
                <input className="range" aria-label="Spacing" type="range" min="0" max="32" step="1" value={spacing} onChange={(event) => setSpacing(Number(event.target.value))} />
              </div>
              <div className="control-group">
                <div className="control-label"><span>Sort by</span></div>
                <select className="select" aria-label="Sort photos" value={sortMode} onChange={(event) => { setSortMode(event.target.value as SortMode); setActiveSheet(0); }}>
                  <option value="name">Filename (A–Z)</option>
                  <option value="added">Date added</option>
                  <option value="modified">Date modified</option>
                </select>
              </div>
              <div className="control-group">
                <div className="toggle-row">
                  <div className="toggle-copy"><strong>Show captions</strong><small>{successCount} successful · {unsuccessfulCount} not</small></div>
                  <button type="button" className={`switch${showCaptions ? " on" : ""}`} role="switch" aria-checked={showCaptions} aria-label="Show captions" onClick={() => setShowCaptions((visible) => !visible)}><span>{showCaptions && <Check size={11} color="#171918" aria-hidden="true" />}</span></button>
                </div>
              </div>
              <div className="export-panel">
                <label className="export-label" htmlFor="format">Export format</label>
                <div className="export-row">
                  <select className="select" id="format" value={format} onChange={(event) => setFormat(event.target.value as ExportFormat)}>
                    <option value="png">PNG · lossless</option>
                    <option value="jpeg">JPEG · lightweight</option>
                  </select>
                  <button type="button" className="primary-button" aria-label="Export current sheet" onClick={() => void exportSheet(activeSheet)} disabled={isProcessing || isExporting}><Download size={15} aria-hidden="true" /> Export</button>
                </div>
                {sheets.length > 1 && <button type="button" className="secondary-button export-all" onClick={() => void exportAll()} disabled={isProcessing || isExporting}><Download size={14} aria-hidden="true" /> Export all {sheets.length} sheets</button>}
              </div>
            </aside>
          </div>
        )}

        {photos.length === 0 && isProcessing && (
          <div className="preview-wrap" style={{ marginTop: 24 }}><div className="preview-empty" aria-live="polite" aria-busy="true"><div className="preview-empty-inner"><FileImage size={32} strokeWidth={1.4} aria-hidden="true" /><p>Generating thumbnails<br /><strong>{progress}% ready</strong></p></div></div></div>
        )}

        {photos.length > 0 && !isProcessing && (
          <section className="caption-editor" aria-labelledby="caption-title">
            <div className="caption-editor-header">
              <h2 id="caption-title">Images &amp; captions</h2>
              <div className="caption-editor-actions">
                <span className="section-meta">
                  {successCount} successful · {unsuccessfulCount} not · {showCaptions ? "captions on sheet" : "captions hidden"}
                </span>
                <button type="button" className="secondary-button" onClick={openReview}><MoveHorizontal size={14} aria-hidden="true" /> Review</button>
              </div>
            </div>
            <p className="control-hint mark-legend">
              Mark each image green for successful or red for not successful — the caption on the contact sheet carries the same colour.
            </p>
            <div className="caption-list">
              {sortedPhotos.map((photo) => (
                <div className={`caption-field mark-${photo.mark}`} key={photo.id}>
                  <img src={photo.thumbnailUrl} alt="" />
                  <input aria-label={`Caption for ${photo.name}`} value={photo.caption} onChange={(event) => updateCaption(photo.id, event.target.value)} />
                  <div className="mark-group" role="group" aria-label={`Mark ${photo.name}`}>
                    <button
                      type="button"
                      className="mark-button success"
                      aria-pressed={photo.mark === "success"}
                      aria-label={`Mark ${photo.name} as successful`}
                      title="Successful"
                      onClick={() => setPhotoMark(photo.id, "success")}
                    >
                      <Check size={13} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      className="mark-button unsuccessful"
                      aria-pressed={photo.mark === "unsuccessful"}
                      aria-label={`Mark ${photo.name} as not successful`}
                      title="Not successful"
                      onClick={() => setPhotoMark(photo.id, "unsuccessful")}
                    >
                      <X size={13} aria-hidden="true" />
                    </button>
                  </div>
                  <button
                    type="button"
                    className="remove-button"
                    aria-label={`Remove ${photo.name}`}
                    title="Remove image"
                    onClick={() => removePhoto(photo.id)}
                  >
                    <Trash2 size={13} aria-hidden="true" />
                  </button>
                </div>
              ))}
            </div>
          </section>
        )}

        {photos.length === 0 && !isProcessing && error && <p className="status error" role="alert">{error}</p>}
      </main>

      {isReviewing && (
        <div className="review-overlay" role="dialog" aria-modal="true" aria-labelledby="review-title">
          <div className="review-panel" ref={reviewPanelRef} tabIndex={-1}>
            <div className="review-head">
              <div className="review-head-copy">
                <span className="section-title" id="review-title">Review images</span>
                <span className="review-progress">{reviewTotal ? `${Math.min(reviewIndex + 1, reviewTotal)} / ${reviewTotal}` : "0 / 0"}</span>
              </div>
              <button type="button" className="icon-button" aria-label="Close review" onClick={closeReview}><X size={15} aria-hidden="true" /></button>
            </div>
            <div className="review-bar" aria-hidden="true"><span style={{ width: `${reviewProgress}%` }} /></div>

            {reviewPhoto ? (
              <>
                <div className="review-stage">
                  <div
                    key={reviewPhoto.id}
                    className={`review-card${isCardDragging ? " is-dragging" : ""}`}
                    style={{
                      transform: cardTransform,
                      transition: isCardDragging ? "none" : "transform 220ms ease-out, opacity 220ms ease-out",
                      opacity: reviewExit ? 0 : 1,
                    }}
                    onPointerDown={onReviewPointerDown}
                    onPointerMove={onReviewPointerMove}
                    onPointerUp={endReviewDrag}
                    onPointerCancel={endReviewDrag}
                  >
                    <img src={reviewPhoto.thumbnailUrl} alt={reviewPhoto.caption || reviewPhoto.name} draggable={false} />
                    <span className="review-stamp not" style={{ opacity: Math.max(0, -swipeProgress) }} aria-hidden="true">Not successful</span>
                    <span className="review-stamp yes" style={{ opacity: Math.max(0, swipeProgress) }} aria-hidden="true">Successful</span>
                  </div>
                </div>
                <p className="review-caption">{reviewPhoto.caption || reviewPhoto.name}</p>
                <div className="review-actions">
                  <button type="button" className="review-btn reject" aria-label="Mark as not successful" title="Not successful" onClick={() => swipeReviewPhoto("left")}><X size={22} aria-hidden="true" /></button>
                  <button type="button" className="review-btn accept" aria-label="Mark as successful" title="Successful" onClick={() => swipeReviewPhoto("right")}><Check size={22} aria-hidden="true" /></button>
                </div>
                <div className="review-secondary">
                  <button type="button" className="text-button" onClick={undoReview} disabled={reviewIndex === 0}>Undo</button>
                  <button type="button" className="text-button review-delete" onClick={deleteReviewPhoto}>Delete image</button>
                </div>
                <p className="review-hint">Swipe, or press <kbd>←</kbd> not successful · <kbd>→</kbd> successful · <kbd>Ctrl Z</kbd> undo · <kbd>Del</kbd> delete · <kbd>Esc</kbd> close</p>
              </>
            ) : (
              <div className="review-done">
                <p className="review-done-title">Every image reviewed</p>
                <p className="review-done-copy">{successCount} successful · {unsuccessfulCount} not successful</p>
                <div className="review-done-actions">
                  <button type="button" className="secondary-button" onClick={() => { setReviewIndex(0); setReviewOffset({ x: 0, y: 0 }); }}>Review again</button>
                  <button type="button" className="primary-button" onClick={closeReview}>Back to sheet</button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
