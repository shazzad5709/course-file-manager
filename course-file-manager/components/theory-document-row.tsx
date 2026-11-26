"use client";

import { useEffect, useRef, useState } from "react";
import {
  Check,
  Download,
  FileImage,
  FileSpreadsheet,
  FileText,
  FileType,
  LoaderCircle,
  MoreHorizontal,
  RefreshCw,
  Trash2,
  Upload,
} from "lucide-react";
import { toast } from "sonner";

import { getAcceptedExtensions } from "@/lib/file-extensions";
import type { SlotDefinition } from "@/lib/slots";
import type { FileEntry } from "@/lib/types";
import { downloadBlob } from "@/lib/zip";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import styles from "./theory-document-row.module.css";

type TheoryDocumentRowProps = {
  slot: SlotDefinition;
  fileEntry: FileEntry | null;
  disabledReason?: string;
  displayLabel?: string;
  onUpload: (slot: SlotDefinition, file: File) => Promise<FileEntry>;
  onDelete: (entry: FileEntry) => Promise<void>;
  onReplace?: (slot: SlotDefinition, file: File, entry: FileEntry) => Promise<FileEntry>;
};

export function TheoryDocumentRow({
  slot,
  fileEntry,
  disabledReason,
  displayLabel,
  onUpload,
  onDelete,
  onReplace,
}: TheoryDocumentRowProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const replaceInputRef = useRef<HTMLInputElement>(null);
  const rowRef = useRef<HTMLDivElement>(null);
  const uploadTriggerRef = useRef<HTMLButtonElement>(null);
  const previewTriggerRef = useRef<HTMLButtonElement>(null);
  const actionsTriggerRef = useRef<HTMLButtonElement>(null);
  const replaceRetryRef = useRef<HTMLButtonElement>(null);
  const pdfFrameRef = useRef<HTMLIFrameElement>(null);
  const pdfCheckRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [uploading, setUploading] = useState(false);
  const [replacing, setReplacing] = useState(false);
  const [replacement, setReplacement] = useState<{ file: File; entry: FileEntry } | null>(null);
  const [replaceOpen, setReplaceOpen] = useState(false);
  const [pdfAttempt, setPdfAttempt] = useState(0);
  const [imageAttempt, setImageAttempt] = useState(0);
  const [imageStatus, setImageStatus] = useState<"loading" | "loaded" | "error">("loading");
  const [deleting, setDeleting] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);
  const [pdfViewerEnabled, setPdfViewerEnabled] = useState(false);
  const [pdfViewerFailed, setPdfViewerFailed] = useState(false);
  const [pdfError, setPdfError] = useState("");
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [failedFile, setFailedFile] = useState<File | null>(null);
  const [error, setError] = useState("");
  const [dragging, setDragging] = useState(false);
  const extensions = getAcceptedExtensions(slot);
  const label = displayLabel || slot.label;
  const formats = extensions.map((ext) => ext.slice(1).toUpperCase()).join(" / ");
  const pending =
    uploading ||
    Boolean(fileEntry && (!fileEntry.storage_url || fileEntry.id.startsWith("optimistic:")));
  const canRetryReplacement = Boolean(replacement && error && !replacing);
  const canRetryUpload = failedFile !== null && !disabledReason;
  const extension =
    fileEntry?.renamed_filename.split(".").pop()?.toLowerCase() ?? "";
  const isPdf = extension === "pdf";
  const isImage = ["jpg", "jpeg", "png", "webp"].includes(extension);
  const Icon = ["xlsx", "xls"].includes(slot.expectedExtension.slice(1))
    ? FileSpreadsheet
    : isImage
      ? FileImage
      : slot.expectedExtension === ".pdf"
        ? FileText
        : FileType;

  useEffect(() => {
    setPdfViewerEnabled(navigator.pdfViewerEnabled === true);
  }, []);

  useEffect(() => {
    if (!previewOpen || !isPdf || !fileEntry?.storage_url) return;

    const controller = new AbortController();
    let objectUrl: string | null = null;
    setPdfUrl(null);
    setPdfError("");
    setPdfViewerFailed(false);

    async function loadPdf(url: string) {
      try {
        const response = await fetch(url, { signal: controller.signal });
        if (!response.ok) throw new Error("Could not load the PDF preview.");
        const bytes = await response.arrayBuffer();
        const header = new TextDecoder().decode(bytes.slice(0, 5));
        if (header !== "%PDF-") throw new Error("This file is not a valid PDF.");
        if (controller.signal.aborted) return;
        objectUrl = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
        setPdfUrl(objectUrl);
      } catch (cause) {
        if (!controller.signal.aborted) {
          setPdfError(cause instanceof Error ? cause.message : "Could not load the PDF preview.");
        }
      }
    }

    void loadPdf(fileEntry.storage_url);
    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [previewOpen, isPdf, fileEntry?.storage_url, pdfAttempt]);

  useEffect(() => {
    if (previewOpen && isImage) setImageStatus("loading");
  }, [previewOpen, isImage, fileEntry?.storage_url]);

  function schedulePdfViewerCheck() {
    if (pdfCheckRef.current) clearTimeout(pdfCheckRef.current);
    pdfCheckRef.current = setTimeout(() => {
      try {
        const document = pdfFrameRef.current?.contentDocument;
        if (document?.URL === "about:blank") setPdfViewerFailed(true);
      } catch {
        // Native PDF viewers may use an inaccessible browser-owned document.
      }
    }, 1800);
  }

  useEffect(() => {
    if (previewOpen && pdfUrl && pdfViewerEnabled) schedulePdfViewerCheck();
    return () => {
      if (pdfCheckRef.current) clearTimeout(pdfCheckRef.current);
    };
  }, [previewOpen, pdfUrl, pdfViewerEnabled]);

  function validate(file: File): string {
    if (!file.name.trim()) return "Choose a file with a name.";
    if (file.size === 0) return "Choose a file that is not empty.";
    if (!extensions.some((ext) => file.name.trim().toLowerCase().endsWith(ext))) {
      return `Choose a ${extensions.map((ext) => ext.slice(1).toUpperCase()).join(" or ")} file.`;
    }
    return "";
  }

  function chooseReplacement(file: File | undefined) {
    if (!onReplace || !file || !fileEntry || pending || replacing || deleting || disabledReason) return;
    const validationError = validate(file);
    if (validationError) {
      setReplacement(null);
      setError(validationError);
      return;
    }
    setError("");
    setReplacement({ file, entry: fileEntry });
    setReplaceOpen(true);
  }

  async function replace() {
    if (!onReplace || !replacement || replacing || deleting || pending) return;
    setReplaceOpen(false);
    setReplacing(true);
    setError("");
    try {
      await onReplace(slot, replacement.file, replacement.entry);
      setReplacement(null);
      toast.success("File replaced.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Replacement failed. Please try again.");
    } finally {
      setReplacing(false);
    }
  }

  async function upload(file: File | undefined) {
    if (!file || pending || disabledReason || fileEntry) return;
    const validationError = validate(file);
    if (validationError) {
      setFailedFile(null);
      setError(validationError);
      return;
    }
    setError("");
    if (rowRef.current?.contains(document.activeElement)) {
      rowRef.current.closest<HTMLElement>("[data-document-row-target], [data-theory-row]")?.focus({ preventScroll: true });
    }
    setFailedFile(null);
    setUploading(true);
    try {
      await onUpload(slot, file);
    } catch (cause) {
      setFailedFile(file);
      setError(
        cause instanceof Error ? cause.message : "Upload failed. Please try again.",
      );
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  function openPreview() {
    setImageStatus("loading");
    setImageAttempt((attempt) => attempt + 1);
    setPreviewOpen(true);
  }

  async function download() {
    if (!fileEntry || downloading) return;
    setDownloading(true);
    try {
      const response = await fetch(fileEntry.storage_url);
      if (!response.ok) throw new Error("Download failed.");
      downloadBlob(await response.blob(), fileEntry.renamed_filename);
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "Download failed.");
    } finally {
      setDownloading(false);
    }
  }

  async function remove() {
    if (!fileEntry || deleting || replacing) return;
    setDeleting(true);
    try {
      await onDelete(fileEntry);
      setDeleteOpen(false);
      toast.success("File deleted.");
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "Delete failed.");
    } finally {
      setDeleting(false);
    }
  }

  return (
    <>
      <div
        ref={rowRef}
        className={`${styles.row} ${dragging ? styles.dragging : ""} ${canRetryReplacement || canRetryUpload ? styles.rowWithRetry : ""}`}
        onDragOver={(event) => {
          if (!fileEntry && !disabledReason && !pending) {
            event.preventDefault();
            setDragging(true);
          }
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => {
          event.preventDefault();
          setDragging(false);
          void upload(event.dataTransfer.files[0]);
        }}
      >
        <span className={styles.icon} aria-hidden="true">
          <Icon size={19} strokeWidth={1.7} />
        </span>
        <div className={styles.copy}>
          <div className={styles.title}>
            {label}
            {slot.optional && <span className={styles.optional}>Optional</span>}
          </div>
          <div className={styles.meta} role="status">
            {formats} ·{" "}
            {replacing ? (
              <span className={styles.status}><LoaderCircle className={styles.loader} aria-hidden="true" /> Replacing…</span>
            ) : pending ? (
              <span className={styles.status}>
                <LoaderCircle className={styles.loader} aria-hidden="true" />
                Uploading…
              </span>
            ) : fileEntry ? (
              <span className={styles.status}>
                <Check aria-hidden="true" /> Uploaded
              </span>
            ) : (
              disabledReason || "Not uploaded"
            )}
          </div>
          {error && <div className={styles.error} role="alert">{error}</div>}
        </div>
        <div className={styles.actions}>
          {pending ? null : fileEntry ? (
            <>
              <Button
                ref={previewTriggerRef}
                variant="outline"
                size="sm"
                aria-label={`${isPdf || isImage ? "Preview" : "File details for"} ${slot.label}`}
                onClick={openPreview}
              >
                {isPdf || isImage ? "Preview" : "File details"}
              </Button>
              {canRetryReplacement && (
                <Button ref={replaceRetryRef} variant="ghost" size="sm" aria-label={`Retry replacement for ${slot.label}`} onClick={() => setReplaceOpen(true)}>Retry</Button>
              )}
              <DropdownMenu>
                <DropdownMenuTrigger
                  render={
                    <Button
                      ref={actionsTriggerRef}
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Actions for ${slot.label}`}
                    />
                  }
                >
                  <MoreHorizontal />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-36">
                  <DropdownMenuItem onClick={() => void download()} disabled={downloading}>
                    <Download />
                    {downloading ? "Downloading…" : "Download"}
                  </DropdownMenuItem>
                  {onReplace && (
                    <DropdownMenuItem disabled={replacing || deleting || Boolean(disabledReason)} onClick={() => replaceInputRef.current?.click()}>
                      <RefreshCw /> Replace
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuItem
                    disabled={replacing || deleting}
                    variant="destructive"
                    onClick={() => setDeleteOpen(true)}
                  >
                    <Trash2 /> Delete
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </>
          ) : (
            <>
              {canRetryUpload && (
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={`Retry upload for ${slot.label}`}
                  onClick={() => void upload(failedFile)}
                >
                  Retry
                </Button>
              )}
              <Button
                ref={uploadTriggerRef}
                className={styles.upload}
                variant="outline"
                size="sm"
                disabled={Boolean(disabledReason)}
                aria-label={`Upload ${slot.label}`}
                onClick={() => inputRef.current?.click()}
              >
                <Upload /> Upload
              </Button>
            </>
          )}
        </div>
        <input
          ref={inputRef}
          className={styles.fileInput}
          type="file"
          accept={extensions.join(",")}
          disabled={Boolean(disabledReason) || pending || Boolean(fileEntry)}
          onChange={(event) => {
            void upload(event.target.files?.[0]);
            event.currentTarget.value = "";
          }}
        />
        {onReplace && (
          <input
            ref={replaceInputRef}
            className={styles.fileInput}
            type="file"
            accept={extensions.join(",")}
            disabled={!fileEntry || pending || replacing || deleting || Boolean(disabledReason)}
            onChange={(event) => {
              chooseReplacement(event.target.files?.[0]);
              event.currentTarget.value = "";
            }}
          />
        )}
      </div>
      {fileEntry && !pending && (
        <Dialog open={previewOpen} onOpenChange={setPreviewOpen}>
          <DialogContent className={styles.previewDialog} finalFocus={previewTriggerRef}>
            <DialogHeader>
              <DialogTitle>{slot.label}</DialogTitle>
              <DialogDescription>File details and preview</DialogDescription>
            </DialogHeader>
            {(isPdf || isImage) && (
              <div className={`${styles.preview} ${isPdf && (!pdfViewerEnabled || pdfViewerFailed) ? styles.previewUnavailable : ""}`}>
                {isPdf ? (
                  !pdfViewerEnabled || pdfViewerFailed ? (
                    <div className={styles.previewFallback}>
                      <FileText size={24} aria-hidden="true" />
                      <p>PDF preview isn’t available in this browser.</p>
                      <span>Open the file in a new tab or download it.</span>
                      {pdfError && <><span role="status">{pdfError}</span><Button variant="outline" size="sm" onClick={() => setPdfAttempt((attempt) => attempt + 1)}>Retry preview</Button></>}
                    </div>
                  ) : pdfUrl ? (
                    <iframe
                      ref={pdfFrameRef}
                      title={`Preview of ${slot.label}`}
                      src={pdfUrl}
                      onLoad={schedulePdfViewerCheck}
                    />
                  ) : (
                    <div className={styles.previewMessage} role="status">
                      <p>{pdfError || "Loading PDF preview…"}</p>
                      {pdfError && <Button variant="outline" size="sm" onClick={() => setPdfAttempt((attempt) => attempt + 1)}>Retry preview</Button>}
                    </div>
                  )
                ) : (
                  <>
                    {imageStatus !== "loaded" && (
                      <div className={styles.previewMessage} role="status">
                        <p>{imageStatus === "error" ? "Could not load the image preview." : "Loading image preview…"}</p>
                        {imageStatus === "error" && <Button variant="outline" size="sm" onClick={() => { setImageStatus("loading"); setImageAttempt((attempt) => attempt + 1); }}>Retry preview</Button>}
                      </div>
                    )}
                    {/* Uploaded images use the configured public storage URL. */}
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img key={`${fileEntry.storage_url}-${imageAttempt}`} src={fileEntry.storage_url} alt={`Preview of ${slot.label}`} hidden={imageStatus !== "loaded"} onLoad={() => setImageStatus("loaded")} onError={() => setImageStatus("error")} />
                  </>
                )}
              </div>
            )}
            {(isPdf || isImage) && (
              <a className={styles.openPdf} href={pdfUrl || fileEntry.storage_url} target="_blank" rel="noopener noreferrer">
                Open file in a new tab
              </a>
            )}
            {!isPdf && !isImage && (
              <p className={styles.previewNote}>
                Preview is not available for this file type. Download it to open it.
              </p>
            )}
            <dl className={styles.details}>
              <div>
                <dt>Generated filename</dt>
                <dd className="font-mono">{fileEntry.renamed_filename}</dd>
              </div>
              <div>
                <dt>Original filename</dt>
                <dd className="font-mono">{fileEntry.original_filename}</dd>
              </div>
            </dl>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void download()}
              disabled={downloading}
            >
              <Download /> {downloading ? "Downloading…" : "Download"}
            </Button>
          </DialogContent>
        </Dialog>
      )}
      {onReplace && <AlertDialog open={replaceOpen} onOpenChange={setReplaceOpen}>
        <AlertDialogContent
          className={styles.confirmDialog}
          finalFocus={() => replaceRetryRef.current ?? actionsTriggerRef.current}
        >
          <AlertDialogHeader>
            <AlertDialogTitle>Replace {slot.label}?</AlertDialogTitle>
            <AlertDialogDescription>
              The current file remains available until replacement succeeds. Accepted format: {formats}.
            </AlertDialogDescription>
            <dl className={styles.replaceDetails}>
              <div><dt>Current file</dt><dd className="font-mono">{replacement?.entry.original_filename}</dd></div>
              <div><dt>New file</dt><dd className="font-mono">{replacement?.file.name}</dd></div>
            </dl>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => setReplacement(null)}>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => void replace()}>Replace file</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>}
      <AlertDialog
        open={deleteOpen}
        onOpenChange={(open) => {
          if (!deleting) setDeleteOpen(open);
        }}
      >
        <AlertDialogContent
          className={styles.confirmDialog}
          finalFocus={() => fileEntry ? actionsTriggerRef.current : uploadTriggerRef.current}
        >
          <AlertDialogHeader>
            <AlertDialogTitle>Delete uploaded file?</AlertDialogTitle>
            <AlertDialogDescription>
              This will delete the file for {slot.label}. This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-white hover:bg-destructive/90"
              onClick={() => void remove()}
              disabled={deleting}
            >
              {deleting ? "Deleting…" : "Delete"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
