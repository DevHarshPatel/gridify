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
  Plus,
  SlidersHorizontal,
  Upload,
} from "lucide-react";
import { ChangeEvent, DragEvent, useEffect, useMemo, useRef, useState } from "react";

type SortMode = "name" | "added" | "modified";
type ExportFormat = "png" | "jpeg";
type Orientation = "portrait" | "landscape";

type Photo = {
  id: string;
  name: string;
  caption: string;
  file: File;
  sourceUrl: string;
  thumbnailUrl: string;
  addedAt: number;
  modifiedAt: number;
};

const THUMBNAIL_SIZE = 720;
const A4_RATIO = Math.SQRT2;
const EXPORT_LONG_EDGE = 2400;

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
    const imageHeight = tileHeight;

    context.save();
    context.beginPath();
    context.rect(x, y, tileWidth, imageHeight);
    context.clip();
    const imageRatio = image.naturalWidth / image.naturalHeight;
    const tileRatio = tileWidth / imageHeight;
    let drawWidth = tileWidth;
    let drawHeight = imageHeight;
    if (imageRatio > tileRatio) drawWidth = imageHeight * imageRatio;
    else drawHeight = tileWidth / imageRatio;
    context.drawImage(image, x + (tileWidth - drawWidth) / 2, y + (imageHeight - drawHeight) / 2, drawWidth, drawHeight);
    context.restore();

    if (showCaptions) {
      const captionGradient = context.createLinearGradient(0, y + imageHeight - 78, 0, y + imageHeight);
      captionGradient.addColorStop(0, "rgba(0, 0, 0, 0)");
      captionGradient.addColorStop(1, "rgba(0, 0, 0, 0.68)");
      context.fillStyle = captionGradient;
      context.fillRect(x, y + imageHeight - 78, tileWidth, 78);
      context.fillStyle = "#ffffff";
      context.font = "500 22px Arial, sans-serif";
      context.textBaseline = "bottom";
      context.fillText(photo.caption, x + 18, y + imageHeight - 16, tileWidth - 36);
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

  const sortedPhotos = useMemo(() => sortPhotos(photos, sortMode), [photos, sortMode]);
  const capacity = columns * rows;
  const sheets = useMemo(() => {
    const pages: Photo[][] = [];
    for (let index = 0; index < sortedPhotos.length; index += capacity) pages.push(sortedPhotos.slice(index, index + capacity));
    return pages;
  }, [sortedPhotos, capacity]);
  const currentSheet = sheets[activeSheet] ?? [];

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

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="wordmark" aria-label="Gridify home">
          <span className="wordmark-mark" aria-hidden="true"><span /></span>
          <span>Gridify</span><span className="byline">By Harsh Patel</span>
        </div>
        <div className="topbar-meta">
          <span>Made for the Creatives.</span>
        </div>
      </header>

      <main className="main">
        <section className="intro" aria-labelledby="page-title">
          <div>
            <div className="eyebrow">Contact sheet maker / 01</div>
            <h1 id="page-title">Your images,<br />in formation.</h1>
          </div>
          <p className="intro-copy">Drop a batch of photos, find the right rhythm, and export a sheet ready to share.</p>
        </section>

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
                <label className="secondary-button" htmlFor="photo-upload"><Plus size={15} aria-hidden="true" /> Add photos<input ref={inputRef} id="photo-upload" className="file-input" type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif" multiple onChange={onInputChange} /></label>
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
                          <img src={photo.thumbnailUrl} alt={photo.caption || photo.name} />
                          {showCaptions && <figcaption>{photo.caption || photo.name}</figcaption>}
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
                  <div className="toggle-copy"><strong>Show captions</strong><small>Editable below the preview</small></div>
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
            <div className="caption-editor-header"><h2 id="caption-title">Captions</h2><span className="section-meta">{showCaptions ? "Visible on sheet" : "Hidden on sheet"}</span></div>
            <div className="caption-list">
              {sortedPhotos.map((photo) => <label className="caption-field" key={photo.id}><img src={photo.thumbnailUrl} alt="" /><input aria-label={`Caption for ${photo.name}`} value={photo.caption} onChange={(event) => updateCaption(photo.id, event.target.value)} /></label>)}
            </div>
          </section>
        )}

        {photos.length === 0 && !isProcessing && error && <p className="status error" role="alert">{error}</p>}
      </main>
    </div>
  );
}
