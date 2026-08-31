# Product Requirements Document: Gridify

## 1. Overview

**Gridify** is a minimalist, fast web app that lets photographers turn a large batch of photos (up to ~100+) into a clean, shareable contact sheet image — optimized for portfolio and social sharing use cases.

**Problem:** Existing contact sheet tools are clunky, slow with large batches, or bloated with features photographers on social/portfolio workflows don't need.

**Goal:** A no-friction, drag-and-drop-to-export flow: upload photos → adjust grid → export PNG/JPEG.

## 2. Target User

Photographers who want to quickly generate a visual index/grid of a shoot to share on portfolios or social media — not for client proofing or print production.

## 3. Core User Flow

1. User drags/drops a batch of photos (up to ~100+) onto the app.
2. Photos populate a live grid preview.
3. User adjusts columns/rows and spacing; grid updates in real time.
4. User optionally adds a small caption per photo.
5. If the photo count exceeds what fits cleanly in one sheet, the app auto-paginates into multiple sheets (sheet 1 of N, etc.).
6. User exports the sheet(s) as PNG/JPEG (one image per sheet).

## 4. Functional Requirements

### 4.1 Photo Upload
- Drag-and-drop local file upload only (no cloud import for MVP).
- Support multi-file drop (up to ~100+ images) and standard image formats (JPEG, PNG, WebP, HEIC if feasible).
- Show upload progress / thumbnail generation feedback for large batches.

### 4.2 Grid Layout
- Adjustable number of columns and rows.
- Adjustable spacing/gutter between photos.
- Grid recalculates and re-renders live as settings change.
- No manual drag-to-reorder — photos are arranged by sort order only.

### 4.3 Sorting
- Sort options: filename (A–Z), date added/modified.
- No manual reordering (drag-and-drop within the grid) in MVP.

### 4.4 Captions
- Optional small caption per photo.
- Caption is off by default; user can toggle a "show captions" mode and edit text per photo (default to filename, editable).
- Captions should be visually minimal (small label under/over each thumbnail).

### 4.5 Pagination
- If the photo set doesn't fit cleanly into a single grid given the chosen columns/rows, auto-paginate into multiple sheets.
- Each sheet is a separate export (e.g., "Sheet 1 of 3").
- Provide simple navigation between sheet previews before export.

### 4.6 Export
- Export each sheet as a PNG or JPEG image (user picks format).
- Export should render at a resolution suitable for sharing (e.g., ~2000–3000px on the long edge) rather than screen resolution only.
- Batch export all sheets at once (zip or sequential downloads) if multiple sheets exist.

### 4.7 No Branding/Watermark
- No logo, watermark, or header/footer branding elements in MVP.

## 5. Non-Functional Requirements

### 5.1 Performance (critical given ~100-photo batches)
- Generate thumbnails client-side (e.g., via `createImageBitmap` + canvas downscaling) rather than rendering full-resolution originals in the live preview, to keep the UI responsive.
- Use lazy rendering/virtualization for the on-screen grid preview so 100+ images don't all render at full DOM cost simultaneously.
- Offload heavy image resizing/export work to a Web Worker where possible to avoid blocking the main thread.
- For MVP, favor **client-side-only processing** (no backend/server upload) — this avoids upload latency, keeps photos private, and is the fastest path to ship. Revisit server-side processing later only if client performance becomes a bottleneck on lower-end devices.

### 5.2 UI/UX
- Minimalist design, in the spirit of Vercel's design language: clean typography, generous whitespace, neutral color palette, subtle borders/shadows, no visual clutter.
- Primary font: **Satoshi**.
- Single-page app feel — no unnecessary navigation or multi-step wizards.

### 5.3 Browser Support
- Modern evergreen browsers (Chrome, Firefox, Safari, Edge). No IE support needed.

## 6. Suggested Tech Stack

- **Framework:** Next.js (App Router), TypeScript
- **Styling:** Tailwind CSS, Satoshi as the primary font (self-hosted or via `next/font/local`)
- **Image handling:** Browser Canvas API / `createImageBitmap` for thumbnailing and resizing; a Web Worker for offloading resize/export work on large batches
- **Export rendering:** Canvas-based composition of the final grid image (rather than DOM-to-image screenshot libraries, for better control over resolution and layout fidelity)
- **State management:** Local component state / lightweight store (e.g., Zustand) — no need for a backend or database in MVP since there's no persistence requirement

## 7. Out of Scope (MVP)

- Cloud storage import (Google Drive, Dropbox, etc.)
- User accounts, saved projects, or persistence across sessions
- Client proofing features (selection, comments, approval flows)
- PDF export
- Branding/watermark/logo placement
- Manual drag-to-reorder of photos
- Full EXIF metadata overlay

## 8. Acceptance Criteria

- A user can drop 100 photos and see a responsive, non-frozen grid preview within a few seconds.
- Changing columns/rows/spacing updates the preview without noticeable lag.
- Captions can be toggled on/off and edited per photo.
- When the photo count exceeds one sheet's capacity, the app cleanly splits into multiple labeled sheets.
- Exported PNG/JPEG accurately reflects the on-screen grid layout at a resolution suitable for sharing (not pixelated when viewed at normal social/portfolio sizes).
- No manual reordering UI is present; sorting controls (filename/date) work correctly.