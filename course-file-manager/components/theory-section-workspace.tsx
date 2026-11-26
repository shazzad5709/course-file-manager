"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArrowDown, FileArchive } from "lucide-react";

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { getRepresentativeSlots, RepresentativeBatchButton } from "@/components/representative-batch-upload";
import { TheoryDocumentRow } from "@/components/theory-document-row";
import { getSlotKey as slotKey } from "@/lib/progress";
import type { SectionSlotGroup } from "@/lib/section-groups";
import { isRequiredSlot, type SlotDefinition } from "@/lib/slots";
import type { Course, FileEntry, Section } from "@/lib/types";
import styles from "./theory-section-workspace.module.css";

type Props = {
  course: Course;
  section: Section;
  groups: SectionSlotGroup[];
  displayEntries: Map<string, FileEntry>;
  completedEntries: Map<string, FileEntry>;
  uploadedCount: number;
  requiredCount: number;
  isExporting: boolean;
  onExport: () => Promise<void>;
  pendingOperations?: boolean;
  onReplace: (slot: SlotDefinition, file: File, entry: FileEntry) => Promise<FileEntry>;
  onUpload: (slot: SlotDefinition, file: File) => Promise<FileEntry>;
  onDelete: (entry: FileEntry) => Promise<void>;
  onOpenBatch: (title: string, slots: SlotDefinition[], button: HTMLButtonElement) => void;
};

function groupId(index: number) {
  return `theory-group-${index}`;
}

export function TheorySectionWorkspace({
  course, section, groups, displayEntries, completedEntries, uploadedCount,
  requiredCount, isExporting, onExport, onUpload, onDelete, onReplace, onOpenBatch,
  pendingOperations = false,
}: Props) {
  const searchParams = useSearchParams();
  const reviewRequested = searchParams.get("review") === "missing";
  const requestedSlot = reviewRequested ? searchParams.get("slot") : null;
  const [filter, setFilter] = useState<"all" | "missing">(reviewRequested ? "missing" : "all");
  const [activeGroup, setActiveGroup] = useState(0);
  const [exportOpen, setExportOpen] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [restored, setRestored] = useState(false);
  const restoring = useRef(true);
  const exportPending = useRef(false);
  const reviewMissingPending = useRef(false);
  const storageKey = `theory-workspace:${course.id}:${section.id}`;
  const currentStorageKey = useRef(storageKey);
  currentStorageKey.current = storageKey;
  const lastMissingKey = useRef<string | null>(null);
  const categoryScrollTop = useRef<number | null>(null);
  const preferredGroup = useRef<number | null>(null);
  const workspaceRef = useRef<HTMLDivElement>(null);
  const toolbarRef = useRef<HTMLDivElement>(null);
  const allFilterRef = useRef<HTMLButtonElement>(null);
  const missingFilterRef = useRef<HTMLButtonElement>(null);
  const exportTriggerRef = useRef<HTMLButtonElement>(null);
  const focusedRowRef = useRef<HTMLElement | null>(null);
  const missing = useMemo(
    () => groups.flatMap((group) => group.slots).filter(
      (slot) => isRequiredSlot(slot) && !completedEntries.has(slotKey(slot)),
    ),
    [groups, completedEntries],
  );
  const reviewTarget = useRef<{ key?: string; filter: "all" | "missing" }>({ filter: "missing" });
  if (reviewRequested) {
    const requestedGroup = requestedSlot === null ? undefined : groups.find((group) =>
      group.slots.some((slot) => slot.category === requestedSlot && isRequiredSlot(slot)),
    );
    const firstInRequestedGroup = requestedGroup?.slots.find(
      (slot) => isRequiredSlot(slot) && !completedEntries.has(slotKey(slot)),
    );
    const target = firstInRequestedGroup ?? (requestedGroup
      ? requestedGroup.slots.find((slot) => slot.category === requestedSlot)
      : missing[0]);
    reviewTarget.current = {
      key: target ? slotKey(target) : undefined,
      filter: requestedGroup && !firstInRequestedGroup ? "all" : "missing",
    };
  }
  const visibleGroups = groups.map((group, index) => ({
    ...group,
    index,
    visibleSlots: filter === "all" ? group.slots : group.slots.filter(
      (slot) => isRequiredSlot(slot) && !completedEntries.has(slotKey(slot)),
    ),
  })).filter((group) => group.visibleSlots.length > 0);

  const optionalUploaded = groups.flatMap((group) => group.slots).filter(
    (slot) => !isRequiredSlot(slot) && completedEntries.has(slotKey(slot)),
  ).length;
  const persistedCount = uploadedCount + optionalUploaded;

  const focusMissingSlot = useCallback((key: string) => {
    const target = document.getElementById(`theory-slot-${encodeURIComponent(key)}`);
    if (!target) return;
    target.scrollIntoView({ block: "start", behavior: "instant" });
    target.focus({ preventScroll: true });
    const group = target.closest<HTMLElement>("[data-theory-group]");
    if (group) {
      const index = Number(group.dataset.groupIndex);
      preferredGroup.current = index;
      setActiveGroup(index);
      categoryScrollTop.current = window.scrollY;
    }
  }, []);

  useEffect(() => {
    restoring.current = true;
    categoryScrollTop.current = null;
    let saved: { filter?: unknown; activeGroup?: unknown; preferredGroup?: unknown; scrollY?: unknown } = {};
    if (!reviewRequested) {
      try { saved = JSON.parse(sessionStorage.getItem(storageKey) ?? "{}"); } catch { /* Storage can be unavailable. */ }
    }
    const target = reviewRequested ? reviewTarget.current : null;
    setFilter(target?.filter ?? (saved?.filter === "missing" ? "missing" : "all"));
    const readGroup = (value: unknown) => typeof value === "number" &&
      Number.isInteger(value) && value >= 0 && value < groups.length ? value : null;
    const savedGroup = readGroup(saved?.activeGroup);
    preferredGroup.current = readGroup(saved?.preferredGroup);
    const scrollY = typeof saved?.scrollY === "number" && Number.isFinite(saved.scrollY) && saved.scrollY >= 0 ? saved.scrollY : null;
    const frame = requestAnimationFrame(() => {
      if (target?.key) {
        lastMissingKey.current = target.key;
        focusMissingSlot(target.key);
      } else {
        // A breadcrumb may scroll the page to the top before navigating away.
        // Keep the last category the user chose or worked in alongside scrollspy.
        const preferred = preferredGroup.current;
        const preferredSection = preferred === null ? null : document.getElementById(groupId(preferred));
        if (preferredSection && preferred !== savedGroup) {
          preferredSection.scrollIntoView({ block: "start", behavior: "instant" });
        } else if (scrollY !== null) {
          window.scrollTo({ top: scrollY, behavior: "instant" });
        }
        const restoreGroup = preferredSection ? preferred : savedGroup;
        if (restoreGroup !== null && document.getElementById(groupId(restoreGroup))) {
          setActiveGroup(restoreGroup);
          categoryScrollTop.current = window.scrollY;
        }
      }
      restoring.current = false;
      setRestored(true);
    });
    return () => cancelAnimationFrame(frame);
  }, [storageKey, groups.length, reviewRequested, requestedSlot, focusMissingSlot]);

  useEffect(() => {
    if (!restored) return;
    let frame: number | null = null;
    let lastScrollY = window.scrollY;
    const save = () => {
      if (restoring.current) return;
      try {
        sessionStorage.setItem(storageKey, JSON.stringify({
          filter, activeGroup, preferredGroup: preferredGroup.current, scrollY: lastScrollY,
        }));
      } catch { /* Storage can be unavailable. */ }
    };
    const scheduleSave = () => {
      lastScrollY = window.scrollY;
      if (frame !== null) return;
      frame = requestAnimationFrame(() => {
        frame = null;
        save();
      });
    };
    save();
    window.addEventListener("scroll", scheduleSave, { passive: true });
    window.addEventListener("pagehide", save);
    return () => {
      if (frame !== null) cancelAnimationFrame(frame);
      window.removeEventListener("scroll", scheduleSave);
      window.removeEventListener("pagehide", save);
      // Save only the key owned by this mounted workspace; on a section switch,
      // its scroll position may already belong to the next workspace.
      if (storageKey === currentStorageKey.current && !restoring.current) save();
    };
  }, [storageKey, restored, filter, activeGroup]);

  useLayoutEffect(() => {
    const toolbar = toolbarRef.current;
    const workspace = workspaceRef.current;
    if (!toolbar || !workspace) return;
    const updateHeight = () => {
      workspace.style.setProperty("--workspace-toolbar-height", `${toolbar.offsetHeight}px`);
    };
    updateHeight();
    const observer = new ResizeObserver(updateHeight);
    observer.observe(toolbar);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    function updateActiveGroup() {
      const sections = Array.from(workspaceRef.current?.querySelectorAll<HTMLElement>("[data-theory-group]") ?? []);
      if (!sections.length || restoring.current) return;
      if (categoryScrollTop.current === window.scrollY) return;
      categoryScrollTop.current = null;
      // Allow for the 12px scroll margin used by category navigation.
      const threshold = (toolbarRef.current?.offsetHeight ?? 0) + 16;
      const current = sections.filter((node) => node.getBoundingClientRect().top <= threshold).at(-1) ?? sections[0];
      setActiveGroup(Number(current.dataset.groupIndex));
    }
    updateActiveGroup();
    window.addEventListener("scroll", updateActiveGroup, { passive: true });
    return () => window.removeEventListener("scroll", updateActiveGroup);
  }, [filter, completedEntries, restored]);

  useLayoutEffect(() => {
    const row = focusedRowRef.current;
    if (!row || row.isConnected) return;
    focusedRowRef.current = null;
    if (filter === "missing" && document.activeElement === document.body) {
      missingFilterRef.current?.focus();
    }
  }, [completedEntries, filter]);

  function goToGroup(index: number) {
    preferredGroup.current = index;
    setActiveGroup(index);
    const firstInOrAfterGroup = groups.slice(index).flatMap((group) => group.slots)
      .find((slot) => isRequiredSlot(slot) && !completedEntries.has(slotKey(slot)));
    const firstIndex = firstInOrAfterGroup
      ? missing.findIndex((slot) => slotKey(slot) === slotKey(firstInOrAfterGroup))
      : 0;
    lastMissingKey.current = missing.length
      ? slotKey(missing[(firstIndex - 1 + missing.length) % missing.length])
      : null;
    document.getElementById(groupId(index))?.scrollIntoView({ block: "start", behavior: "instant" });
    // A category near the end may be visible without reaching the toolbar.
    categoryScrollTop.current = window.scrollY;
  }

  async function confirmExport() {
    if (exportPending.current || isExporting || pendingOperations || !persistedCount) return;
    exportPending.current = true;
    setExportError(null);
    try {
      await onExport();
      setExportOpen(false);
    } catch (error) {
      setExportError(error instanceof Error && error.message
        ? `${error.message} Please try again.`
        : "The ZIP could not be created. Please try again.");
    } finally {
      exportPending.current = false;
    }
  }

  function reviewMissing() {
    reviewMissingPending.current = true;
    setFilter("missing");
    setExportOpen(false);
  }

  function goToNextMissing() {
    if (!missing.length) return;
    const previousIndex = missing.findIndex((slot) => slotKey(slot) === lastMissingKey.current);
    const next = missing[(previousIndex + 1) % missing.length];
    lastMissingKey.current = slotKey(next);
    focusMissingSlot(slotKey(next));
  }

  return (
    <div className={styles.workspace} ref={workspaceRef}>
      <div className={styles.toolbarMain}>
        <div className={styles.heading}>
          <nav className={styles.breadcrumbs} aria-label="Breadcrumb">
            <Link href="/">Dashboard</Link>
            <span aria-hidden="true">/</span>
            <Link href={`/courses/${course.id}`}>{course.course_code}</Link>
            <span aria-hidden="true">/</span>
            <span>Section {section.section_label}</span>
          </nav>
          <h1>
            <span className="font-mono text-[.88em]">{course.course_code}</span>{" "}
            <span className={styles.titleSeparator} aria-hidden="true">/</span>{" "}
            Section {section.section_label}
          </h1>
          <p>
            {course.course_name} · {course.semester} · Teacher {section.teacher_initial}
            {(section.role === "Module Leader" || section.role === "Both") &&
              ` · Module Leader ${section.teacher_initial}`}
          </p>
        </div>
        <button
          ref={exportTriggerRef}
          className={styles.export}
          type="button"
          onClick={() => {
            reviewMissingPending.current = false;
            setExportError(null);
            setExportOpen(true);
          }}
          disabled={isExporting}
        >
          <FileArchive size={16} aria-hidden="true" />
          {isExporting ? "Exporting…" : "Export ZIP"}
        </button>
      </div>
      <div className={styles.toolbar} ref={toolbarRef}>
        <div className={styles.toolbarBottom}>
          <p role="status">
            <strong>{uploadedCount} of {requiredCount}</strong> required complete
            <span>·</span> {requiredCount - uploadedCount} remaining
          </p>
          <div className={styles.controls}>
            <div className={styles.filter} role="group" aria-label="Document filter">
              <button ref={allFilterRef} type="button" data-batch-focus-fallback aria-pressed={filter === "all"} onClick={() => {
                categoryScrollTop.current = null;
                setFilter("all");
              }}>
                All
              </button>
              <button ref={missingFilterRef} type="button" aria-pressed={filter === "missing"} onClick={() => {
                categoryScrollTop.current = null;
                setFilter("missing");
              }}>
                Missing <span>{missing.length}</span>
              </button>
            </div>
            <button type="button" className={styles.next} disabled={!missing.length} onClick={goToNextMissing}>
              Next missing <ArrowDown size={14} aria-hidden="true" />
            </button>
          </div>
        </div>
        {visibleGroups.length > 0 && (
          <label className={styles.mobileSelect}>
            Category
            <select
              value={visibleGroups.some((group) => group.index === activeGroup) ? activeGroup : visibleGroups[0].index}
              onChange={(event) => goToGroup(Number(event.target.value))}
            >
              {visibleGroups.map((group) => (
                <option key={group.title} value={group.index}>{group.title}</option>
              ))}
            </select>
          </label>
        )}
      </div>
      <div className={styles.layout}>
        <aside className={styles.sidebar} aria-label="Document categories">
          <p>Documents</p>
          {visibleGroups.map((group) => {
            const required = group.slots.filter(isRequiredSlot);
            const complete = required.filter((slot) => completedEntries.has(slotKey(slot))).length;
            return (
              <button
                type="button"
                key={group.title}
                className={activeGroup === group.index ? styles.active : undefined}
                onClick={() => goToGroup(group.index)}
                onKeyDown={(event) => {
                  const position = visibleGroups.findIndex((item) => item.index === group.index);
                  let next = position;
                  if (event.key === "ArrowDown") next = (position + 1) % visibleGroups.length;
                  else if (event.key === "ArrowUp") next = (position - 1 + visibleGroups.length) % visibleGroups.length;
                  else if (event.key === "Home") next = 0;
                  else if (event.key === "End") next = visibleGroups.length - 1;
                  else return;
                  event.preventDefault();
                  const index = visibleGroups[next].index;
                  goToGroup(index);
                  document.getElementById(`theory-category-${index}`)?.focus();
                }}
                id={`theory-category-${group.index}`}
                aria-current={activeGroup === group.index ? "location" : undefined}
              >
                <span>{group.title}</span>
                <span>{complete}/{required.length}</span>
              </button>
            );
          })}
        </aside>
        <div className={styles.content}>
          {uploadedCount === 0 && filter === "all" && (
            <p className={styles.instruction}>
              Add files to the matching documents below. Files are renamed automatically when uploaded.
            </p>
          )}
          {visibleGroups.length === 0 ? (
            <div className={styles.empty}>
              <h2>All required documents are complete</h2>
              <p>Optional documents are available in the full list.</p>
              <button type="button" onClick={() => {
                setFilter("all");
                allFilterRef.current?.focus();
              }}>Show all documents</button>
            </div>
          ) : (
            <div className={styles.list}>
              {visibleGroups.map((group) => {
                const required = group.slots.filter(isRequiredSlot);
                const complete = required.filter((slot) => completedEntries.has(slotKey(slot))).length;
                const representatives = getRepresentativeSlots(group.slots);
                const hasOpenRepresentativeSlot = representatives.some(
                  (slot) => !displayEntries.has(slotKey(slot)),
                );
                return (
                  <section
                    key={group.title}
                    id={groupId(group.index)}
                    data-theory-group
                    data-group-index={group.index}
                    className={styles.group}
                  >
                    <div className={styles.groupHeader}>
                      <h2>{group.title}</h2>
                      <div className={styles.groupActions}>
                        <span>{complete} / {required.length} required</span>
                        {hasOpenRepresentativeSlot && (
                          <RepresentativeBatchButton
                            title={group.title}
                            disabled={pendingOperations || isExporting}
                            onClick={(button) => onOpenBatch(group.title, representatives, button)}
                          />
                        )}
                      </div>
                    </div>
                    {group.visibleSlots.map((slot) => {
                      const setB = slot.category.match(/^theory_quiz_([123])_question_set_b$/);
                      const setAKey = setB
                        ? `theory_quiz_${setB[1]}_question::${slot.quizNumber ?? ""}`
                        : null;
                      const disabledReason = setAKey && !completedEntries.has(setAKey)
                        ? "Upload Set A first"
                        : undefined;
                      const displayLabel = slot.subCategory ?? (group.slots.length > 1
                        ? slot.label.replace(new RegExp(`^${group.title}\\s+`, "i"), "")
                        : slot.label);
                      return (
                        <div
                          key={slotKey(slot)}
                          id={`theory-slot-${encodeURIComponent(slotKey(slot))}`}
                          tabIndex={-1}
                          role="group"
                          aria-label={slot.label}
                          data-theory-row
                          className={styles.rowTarget}
                          onFocusCapture={(event) => {
                            if (!event.currentTarget.contains(event.target)) return;
                            preferredGroup.current = group.index;
                            focusedRowRef.current = event.currentTarget;
                            const target = event.target;
                            // The browser can consider an item visible even under the sticky toolbar.
                            const toolbarBottom = toolbarRef.current?.getBoundingClientRect().bottom ?? 0;
                            if (target.getBoundingClientRect().top < toolbarBottom) {
                              target.scrollIntoView({ block: "start", behavior: "instant" });
                            }
                          }}
                          onBlurCapture={(event) => {
                            if (event.relatedTarget instanceof Node && !event.currentTarget.contains(event.relatedTarget)) {
                              focusedRowRef.current = null;
                            }
                          }}
                        >
                          <TheoryDocumentRow
                            slot={slot}
                            displayLabel={displayLabel}
                            fileEntry={displayEntries.get(slotKey(slot)) ?? null}
                            disabledReason={disabledReason}
                            onUpload={onUpload}
                            onReplace={onReplace}
                            onDelete={onDelete}
                          />
                        </div>
                      );
                    })}
                  </section>
                );
              })}
            </div>
          )}
        </div>
      </div>
      <Dialog
        open={exportOpen}
        onOpenChange={(open) => { if (!isExporting) setExportOpen(open); }}
        onOpenChangeComplete={(open) => {
          if (open || !reviewMissingPending.current) return;
          // Keep the close intent until the next open so Base UI's focus cleanup
          // cannot restore the export trigger after this handoff.
          requestAnimationFrame(() => {
            if (!reviewMissingPending.current || !workspaceRef.current) return;
            if (missing.length) {
              focusMissingSlot(slotKey(missing[0]));
              lastMissingKey.current = slotKey(missing[0]);
            } else {
              missingFilterRef.current?.focus();
            }
          });
        }}
      >
        <DialogContent
          className={styles.exportDialog}
          showCloseButton={!isExporting}
          finalFocus={() => reviewMissingPending.current ? false : exportTriggerRef.current}
        >
          <DialogHeader>
            <DialogTitle>Export section files</DialogTitle>
            <DialogDescription>Review the section before creating your ZIP.</DialogDescription>
          </DialogHeader>
          <div className={styles.exportCounts}>
            <p><strong>{uploadedCount}</strong> required uploaded</p>
            <p><strong>{missing.length}</strong> required missing</p>
            <p><strong>{optionalUploaded}</strong> optional uploaded</p>
          </div>
          {missing.length > 0 ? (
            <div className={styles.missingList}>
              <h3>Missing required documents</h3>
              {groups.map((group) => {
                const slots = group.slots.filter((slot) => isRequiredSlot(slot) && !completedEntries.has(slotKey(slot)));
                return slots.length ? (
                  <div key={group.title}>
                    <h4>{group.title}</h4>
                    <ul>
                      {slots.map((slot) => <li key={slotKey(slot)}>{slot.label}</li>)}
                    </ul>
                  </div>
                ) : null;
              })}
            </div>
          ) : <p className={styles.exportMessage}>All required documents are complete.</p>}
          {pendingOperations && (
            <p className={styles.exportMessage} role="status">
              Wait for uploads and replacements to finish before exporting.
            </p>
          )}
          {!persistedCount && <p className={styles.exportMessage}>Upload a file before exporting.</p>}
          {exportError && <p className={styles.exportError} role="alert">{exportError}</p>}
          {isExporting && <p className={styles.exportMessage} role="status">Creating ZIP…</p>}
          <div className={styles.exportActions}>
            <button type="button" onClick={() => setExportOpen(false)} disabled={isExporting}>
              Cancel
            </button>
            {missing.length > 0 && (
              <button type="button" onClick={reviewMissing} disabled={isExporting}>
                Review missing
              </button>
            )}
            <button
              type="button"
              onClick={confirmExport}
              disabled={!persistedCount || pendingOperations || isExporting}
            >
              Export available files
            </button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
