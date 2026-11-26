"use client";

import { useId, useRef, useState, type DragEvent } from "react";
import { Check, Files, Upload, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { getAcceptedExtensions, getUploadExtensionOverride } from "@/lib/file-extensions";
import { getSlotKey } from "@/lib/progress";
import type { SlotDefinition } from "@/lib/slots";

export type RepresentativeUpload = { slot: SlotDefinition; file: File };
export type RepresentativeUploadResult = { savedFilename: string } | { error: string };

export function getRepresentativeSlots(slots: SlotDefinition[]) {
  const representatives = slots.filter((slot) => slot.subCategory !== null);
  const families = new Set(representatives.map((slot) =>
    slot.category.replace(/_(highest|average|marginal)$/, ""),
  ));
  return (
    representatives.length === 3 &&
    families.size === 1 &&
    new Set(representatives.map((slot) => slot.subCategory)).size === 3
  ) ? representatives : [];
}

export function RepresentativeBatchButton({
  title, disabled, onClick,
}: {
  title: string;
  disabled: boolean;
  onClick: (button: HTMLButtonElement) => void;
}) {
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      aria-haspopup="dialog"
      aria-label={`Upload representatives for ${title}`}
      className="min-h-8 max-sm:min-h-11 motion-reduce:transition-none"
      disabled={disabled}
      onClick={(event) => onClick(event.currentTarget)}
    >
      <Files aria-hidden="true" />
      Upload representatives
    </Button>
  );
}

type Candidate = {
  id: number;
  file: File;
  slotKey: string;
  status?: "uploading" | "uploaded" | "failed";
  error?: string;
  savedFilename?: string;
};

type Props = {
  title: string;
  slots: SlotDefinition[];
  availableSlots: SlotDefinition[];
  open: boolean;
  onClose: () => void;
  finalFocus: () => HTMLElement | null;
  getFilename: (slot: SlotDefinition, file: File) => string;
  onUpload: (
    files: RepresentativeUpload[],
    onStart: (index: number) => void,
    onFinish: (index: number, result: RepresentativeUploadResult) => void,
  ) => Promise<void>;
};

export function RepresentativeBatchUpload({
  title, slots, availableSlots, open, onClose, finalFocus, getFilename, onUpload,
}: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const browseRef = useRef<HTMLButtonElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  const workingRef = useRef(false);
  const nextId = useRef(0);
  const selectId = useId();
  const [files, setFiles] = useState<Candidate[]>([]);
  const [working, setWorking] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState("");
  const pending = files.filter((candidate) => candidate.status !== "uploaded");
  const uploaded = files.length - pending.length;
  const capacity = Math.max(0, availableSlots.length - pending.length);
  const availableKeys = new Set(availableSlots.map(getSlotKey));
  const accepted = Array.from(new Set(slots.flatMap(getAcceptedExtensions)));
  const formats = accepted.map((extension) => extension.slice(1).toUpperCase()).join(" or ");
  const anyFailed = pending.some((candidate) => candidate.status === "failed");
  const ready = pending.length > 0 && pending.every((candidate) => {
    const slot = availableSlots.find((option) => getSlotKey(option) === candidate.slotKey);
    return slot !== undefined && getUploadExtensionOverride(slot, candidate.file.name) !== undefined;
  }) && new Set(pending.map((candidate) => candidate.slotKey)).size === pending.length;

  function addFiles(incoming: FileList | File[]) {
    if (workingRef.current || !incoming.length) return;
    if (incoming.length > capacity) {
      setError(capacity
        ? `Choose up to ${capacity} more ${capacity === 1 ? "file" : "files"}.`
        : "Remove a file before adding another.");
      return;
    }
    const additions = Array.from(incoming);
    const invalid = additions.find((file) => !file.size || !availableSlots.some((slot) =>
      getUploadExtensionOverride(slot, file.name) !== undefined,
    ));
    if (invalid) {
      setError(invalid.size
        ? `“${invalid.name}” is not a supported format. Choose ${formats} files.`
        : `“${invalid.name}” is empty. Choose a non-empty file.`);
      return;
    }
    const candidates = additions.map((file) => ({
      id: nextId.current++,
      file,
      slotKey: "",
    }));
    setError("");
    setFiles((current) => [...current, ...candidates]);
    requestAnimationFrame(() => {
      document.getElementById(`${selectId}-${candidates[0].id}`)?.focus();
    });
  }

  function dropFiles(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragging(false);
    addFiles(event.dataTransfer.files);
  }

  async function confirm() {
    if (workingRef.current || !ready) return;
    const slotByKey = new Map(availableSlots.map((slot) => [getSlotKey(slot), slot]));
    const selections = pending.flatMap((candidate) => {
      const slot = slotByKey.get(candidate.slotKey);
      return slot ? [{ slot, file: candidate.file }] : [];
    });
    if (selections.length !== pending.length) return;

    function setStatus(index: number, update: Partial<Candidate>) {
      setFiles((current) => current.map((candidate) => candidate.id === pending[index].id
        ? { ...candidate, ...update }
        : candidate,
      ));
    }

    workingRef.current = true;
    setWorking(true);
    setError("");
    try {
      await onUpload(
        selections,
        (index) => setStatus(index, { status: "uploading", error: undefined }),
        (index, result) => setStatus(index, "error" in result
          ? { status: "failed", error: result.error }
          : { status: "uploaded", savedFilename: result.savedFilename },
        ),
      );
    } catch (uploadError) {
      setError(uploadError instanceof Error ? uploadError.message : "Upload could not start. Try again.");
    } finally {
      workingRef.current = false;
      setWorking(false);
      requestAnimationFrame(() => {
        const next = confirmRef.current;
        (next && !next.disabled ? next : closeRef.current)?.focus();
      });
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen && !workingRef.current) onClose();
      }}
      onOpenChangeComplete={(nextOpen) => {
        if (!nextOpen) {
          setFiles([]);
          setError("");
          setDragging(false);
        }
      }}
      disablePointerDismissal
    >
      <DialogContent
        className="max-h-[85dvh] overflow-y-auto bg-[var(--elevated)] text-[var(--text-default)] sm:max-w-xl motion-reduce:animate-none"
        showCloseButton={false}
        initialFocus={browseRef}
        finalFocus={finalFocus}
      >
        <DialogHeader>
          <DialogTitle className="text-lg font-semibold">Upload representatives</DialogTitle>
          <DialogDescription>
            {title} · Assign each file to an open slot and check its new name before uploading.
          </DialogDescription>
        </DialogHeader>

        <input
          ref={inputRef}
          type="file"
          multiple
          accept={accepted.join(",")}
          hidden
          onChange={(event) => {
            if (event.target.files) addFiles(event.target.files);
            event.target.value = "";
          }}
        />
        {capacity > 0 && (
          <div
            className={`grid justify-items-center gap-2 rounded-lg border border-dashed px-4 py-3 text-center ${dragging ? "border-ring bg-muted" : "border-[var(--border)]"}`}
            onDragOver={(event) => {
              if (!event.dataTransfer.types.includes("Files")) return;
              event.preventDefault();
              if (!workingRef.current) setDragging(true);
            }}
            onDragLeave={(event) => {
              if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) {
                setDragging(false);
              }
            }}
            onDrop={dropFiles}
          >
            <p className="text-sm">Drop up to {capacity} {formats} {capacity === 1 ? "file" : "files"} here</p>
            <Button
              ref={browseRef}
              type="button"
              variant="outline"
              className="min-h-9 max-sm:min-h-11"
              disabled={working}
              onClick={() => inputRef.current?.click()}
            >
              <Upload aria-hidden="true" />
              Choose files
            </Button>
          </div>
        )}
        {error && <p role="alert" className="text-sm break-words text-destructive">{error}</p>}
        {files.length > 0 && (
          <ul className="overflow-hidden rounded-lg border border-[var(--border)]">
            {files.map((candidate) => {
              const slot = slots.find((option) => getSlotKey(option) === candidate.slotKey);
              const reserved = new Set(pending
                .filter((other) => other.id !== candidate.id)
                .map((other) => other.slotKey));
              const unavailable = slot && !availableKeys.has(candidate.slotKey) && candidate.status !== "uploaded";
              return (
                <li key={candidate.id} className="space-y-2 border-b border-[var(--border)] p-3 last:border-b-0">
                  <div className="flex min-w-0 items-start justify-between gap-2">
                    <p className="min-w-0 font-mono text-xs leading-5 [overflow-wrap:anywhere]">{candidate.file.name}</p>
                    {candidate.status !== "uploaded" && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`Remove ${candidate.file.name}`}
                        className="max-sm:size-11"
                        disabled={working}
                        onClick={() => {
                          setFiles((current) => current.filter((item) => item.id !== candidate.id));
                          setError("");
                        }}
                      ><X aria-hidden="true" /></Button>
                    )}
                  </div>
                  {candidate.status === "uploaded" ? (
                    <p className="flex items-center gap-1.5 text-sm">
                      <Check aria-hidden="true" size={15} /> {slot?.subCategory} · Uploaded
                    </p>
                  ) : (
                    <label className="flex flex-wrap items-center gap-2 text-sm">
                      Slot
                      <select
                        id={`${selectId}-${candidate.id}`}
                        aria-label={`Slot for ${candidate.file.name}`}
                        className="min-h-8 rounded-md border border-[var(--border)] bg-[var(--background)] px-2 text-sm max-sm:min-h-11"
                        value={candidate.slotKey}
                        disabled={working}
                        onChange={(event) => {
                          const slotKey = event.target.value;
                          setFiles((current) => current.map((item) => item.id === candidate.id
                            ? { ...item, slotKey, status: undefined, error: undefined }
                            : item,
                          ));
                        }}
                      >
                        <option value="">Choose a slot</option>
                        {slots.map((option) => {
                          const key = getSlotKey(option);
                          const blocked = !availableKeys.has(key);
                          const compatible = getUploadExtensionOverride(option, candidate.file.name) !== undefined;
                          return (
                            <option key={key} value={key} disabled={blocked || reserved.has(key) || !compatible}>
                              {option.subCategory}{blocked ? " (unavailable)" : ""}
                            </option>
                          );
                        })}
                      </select>
                    </label>
                  )}
                  {slot && (
                    <p className="text-xs text-[var(--text-faded)]">
                      {candidate.status === "uploaded" ? "Saved as " : "Will be saved as "}
                      <span className="font-mono [overflow-wrap:anywhere]">
                        {candidate.savedFilename ?? getFilename(slot, candidate.file)}
                      </span>
                    </p>
                  )}
                  {candidate.status === "uploading" && <p className="text-sm text-[var(--text-faded)]">Uploading…</p>}
                  {candidate.error && <p className="text-sm break-words text-destructive">{candidate.error}</p>}
                  {unavailable && !working && <p className="text-sm text-destructive">This slot is no longer available. Choose an open slot or remove this file.</p>}
                </li>
              );
            })}
          </ul>
        )}
        {files.length > 0 && (
          <p role="status" className="text-sm text-[var(--text-faded)]">
            {uploaded} of {files.length} uploaded{anyFailed && !working ? " · Review the failed files and retry." : ""}
          </p>
        )}
        <DialogFooter>
          <Button ref={closeRef} type="button" variant="outline" disabled={working} className="max-sm:min-h-11" onClick={() => {
            if (!workingRef.current) onClose();
          }}>
            {uploaded ? pending.length ? "Close" : "Done" : "Cancel"}
          </Button>
          {pending.length > 0 && (
            <Button ref={confirmRef} type="button" className="max-sm:min-h-11" disabled={working || !ready} onClick={confirm}>
              {working ? "Uploading…" : anyFailed ? `Retry ${pending.length === 1 ? "file" : "files"}` : `Upload ${pending.length} ${pending.length === 1 ? "file" : "files"}`}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
