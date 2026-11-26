"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { FileArchive } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import styles from "./course-detail.module.css";
import shell from "./workspace-shell.module.css";

type CourseExportReviewProps = {
  requiredUploaded: number;
  fileCount: number;
  pendingFiles: boolean;
  missingSections: { id: string; label: string; href: string; labels: string[] }[];
  missingCourseFiles: { id: string; label: string }[];
  onExport: () => Promise<void>;
};

export function CourseExportReview({
  requiredUploaded,
  fileCount,
  pendingFiles,
  missingSections,
  missingCourseFiles,
  onExport,
}: CourseExportReviewProps) {
  const [open, setOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState("");
  const exportInFlight = useRef(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const focusDestination = useRef<string | null>(null);
  const navigatingToSection = useRef(false);
  const missingCount = missingCourseFiles.length +
    missingSections.reduce((total, section) => total + section.labels.length, 0);

  function openReview() {
    focusDestination.current = null;
    navigatingToSection.current = false;
    setError("");
    setOpen(true);
  }

  async function exportFiles() {
    if (!fileCount || pendingFiles || exportInFlight.current) return;
    exportInFlight.current = true;
    setExporting(true);
    setError("");
    try {
      await onExport();
      setOpen(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The ZIP could not be created. Try again.");
    } finally {
      exportInFlight.current = false;
      setExporting(false);
    }
  }

  function focusCourseFileAfterClose(id: string) {
    focusDestination.current = id;
    setOpen(false);
  }

  function focusCourseFile(id: string) {
    // Base UI can restore focus during cleanup after the close callback.
    requestAnimationFrame(() => {
      if (focusDestination.current !== id) return;
      const target = document.getElementById(id);
      if (!target) return;
      target.scrollIntoView({ block: "start", behavior: "instant" });
      target.focus({ preventScroll: true });
    });
  }

  return (
    <>
      <Button ref={triggerRef} variant="outline" className={shell.secondaryButton} onClick={openReview}>
        <FileArchive /> Export ZIP
      </Button>
      <Dialog
        open={open}
        onOpenChange={(nextOpen) => { if (!exportInFlight.current) setOpen(nextOpen); }}
        onOpenChangeComplete={(nextOpen) => {
          if (!nextOpen && focusDestination.current) focusCourseFile(focusDestination.current);
        }}
      >
        <DialogContent
          className={styles.exportDialog}
          initialFocus={cancelRef}
          finalFocus={() => focusDestination.current || navigatingToSection.current ? false : triggerRef.current}
          showCloseButton={!exporting}
        >
          <DialogHeader>
            <DialogTitle>Export course files</DialogTitle>
            <DialogDescription>Review missing documents or export the files already uploaded.</DialogDescription>
          </DialogHeader>
          <div className={styles.exportCounts}>
            <p><strong>{requiredUploaded}</strong> required uploaded</p>
            <p><strong>{missingCount}</strong> required missing</p>
            <p><strong>{fileCount}</strong> files in ZIP</p>
          </div>
          {missingCount > 0 && (
            <div className={styles.exportGaps}>
              {missingSections.length > 0 && (
                <div>
                  <h3>Missing by section</h3>
                  {missingSections.map((section) => (
                    <details key={section.id} open={missingSections.length === 1 || undefined}>
                      <summary>Section {section.label} <span>· {section.labels.length} missing</span></summary>
                      <ul>
                        {section.labels.map((label, index) => <li key={index}>{label}</li>)}
                      </ul>
                      {!exporting && (
                        <Link href={section.href} onNavigate={() => {
                          navigatingToSection.current = true;
                          setOpen(false);
                        }}>
                          Open Section {section.label}
                        </Link>
                      )}
                    </details>
                  ))}
                </div>
              )}
              {missingCourseFiles.length > 0 && (
                <div>
                  <h3>Missing Module Leader files</h3>
                  <ul>
                    {missingCourseFiles.map(({ id, label }) => (
                      <li key={id}>
                        <button type="button" disabled={exporting} onClick={() => focusCourseFileAfterClose(id)}>
                          {label}
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
          {!missingCount && fileCount > 0 && <p className={styles.exportMessage}>All required files are uploaded.</p>}
          {!fileCount && <p className={styles.exportMessage}>Upload a file before exporting.</p>}
          {pendingFiles && <p className={styles.exportMessage} role="status">Wait for uploads and deletions to finish before exporting.</p>}
          {error && <p className={styles.exportError} role="alert">{error}</p>}
          {exporting && <p className="sr-only" role="status">Creating ZIP…</p>}
          <div className={styles.exportActions}>
            <Button ref={cancelRef} variant="outline" disabled={exporting} onClick={() => setOpen(false)}>Cancel</Button>
            <Button disabled={!fileCount || pendingFiles || exporting} onClick={() => void exportFiles()}>
              {exporting ? "Creating ZIP…" : missingCount ? "Export available files" : "Export ZIP"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
