import type { ReactNode } from "react";
import shell from "./workspace-shell.module.css";

function SkeletonBlock({ className }: { className: string }) {
  return <div className={`rounded-md bg-[var(--background-alt)] ${className}`} />;
}

function LoadingFrame({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className={shell.workspace}>
      <p role="status" className="sr-only">{label}</p>
      <div aria-hidden="true">{children}</div>
    </div>
  );
}

function CourseCardPlaceholder() {
  return (
    <div className={`${shell.surface} space-y-4 p-[1.1rem]`}>
      <div className="space-y-2">
        <SkeletonBlock className="h-4 w-14" />
        <SkeletonBlock className="h-4 w-2/3" />
      </div>
      <SkeletonBlock className="h-6 w-28" />
      <div className="space-y-2">
        <SkeletonBlock className="h-3.5 w-32" />
        <SkeletonBlock className="h-1.5 w-full" />
      </div>
    </div>
  );
}

function PageHeaderPlaceholder({ section = false }: { section?: boolean }) {
  return (
    <div className={shell.toolbar}>
      <SkeletonBlock className={section ? "mb-3 h-4 w-44" : "mb-3 h-4 w-28"} />
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0 flex-1 space-y-2">
          <SkeletonBlock className="h-7 w-96 max-w-full" />
          <SkeletonBlock className="h-4 w-56 max-w-full" />
        </div>
        <div className="flex gap-2">
          <SkeletonBlock className="h-11 w-28 sm:h-9" />
          {!section && <SkeletonBlock className="size-11 sm:size-9" />}
        </div>
      </div>
      {section && (
        <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <SkeletonBlock className="h-4 w-48" />
          <SkeletonBlock className="h-9 w-full sm:w-48" />
        </div>
      )}
    </div>
  );
}

export function DashboardLoadingSkeleton() {
  return (
    <LoadingFrame label="Loading courses…">
      <div className="grid gap-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div className="space-y-2 pt-2">
            <SkeletonBlock className="h-7 w-24" />
            <SkeletonBlock className="h-4 w-72 max-w-full" />
          </div>
          <SkeletonBlock className="h-11 w-32 sm:h-9" />
        </div>
        <div className="space-y-3">
          <div className="flex flex-col gap-2.5 sm:flex-row">
            <SkeletonBlock className="h-11 sm:h-9 sm:flex-1" />
            <SkeletonBlock className="h-11 sm:h-9 sm:w-44" />
            <SkeletonBlock className="h-11 sm:h-9 sm:w-52" />
          </div>
          <SkeletonBlock className="h-4 w-16" />
        </div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 3 }, (_, index) => (
            <CourseCardPlaceholder key={index} />
          ))}
        </div>
      </div>
    </LoadingFrame>
  );
}

export function CourseDetailLoadingSkeleton() {
  return (
    <LoadingFrame label="Loading course…">
      <PageHeaderPlaceholder />
      <div className="pt-6">
        <div className="mb-4 flex items-start justify-between gap-4">
          <div className="space-y-2">
            <SkeletonBlock className="h-4 w-20" />
            <SkeletonBlock className="h-4 w-28" />
          </div>
          <SkeletonBlock className="h-11 w-28 sm:h-9" />
        </div>
        <div className={`${shell.surface} divide-y divide-[var(--border)]`}>
          {Array.from({ length: 4 }, (_, index) => (
            <div key={index} className="flex items-center gap-3 px-4 py-4">
              <div className="grid min-w-0 flex-1 gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(120px,260px)] sm:items-center">
                <div className="space-y-2">
                  <SkeletonBlock className="h-4 w-24" />
                  <SkeletonBlock className="h-3.5 w-36 max-w-full" />
                </div>
                <div className="space-y-2">
                  <SkeletonBlock className="h-3.5 w-16" />
                  <SkeletonBlock className="h-1 w-full max-w-[260px]" />
                </div>
              </div>
              <SkeletonBlock className="size-11 shrink-0 sm:size-9" />
            </div>
          ))}
        </div>
      </div>
    </LoadingFrame>
  );
}

export function SectionDetailLoadingSkeleton() {
  return (
    <LoadingFrame label="Loading section documents…">
      <PageHeaderPlaceholder section />
      <div className="grid gap-7 pt-6 min-[641px]:grid-cols-[208px_minmax(0,1fr)]">
        <div className="hidden space-y-3 px-2 min-[641px]:block">
          <SkeletonBlock className="h-3 w-20" />
          {Array.from({ length: 6 }, (_, index) => (
            <SkeletonBlock key={index} className="h-7 w-full" />
          ))}
        </div>
        <div className="min-w-0 space-y-3">
          <SkeletonBlock className="h-5 w-36" />
          <div className={`${shell.surface} divide-y divide-[var(--border)]`}>
            {Array.from({ length: 5 }, (_, index) => (
              <div key={index} className="flex items-center gap-3 px-3 py-3">
                <SkeletonBlock className="h-7 w-7 shrink-0" />
                <div className="min-w-0 flex-1 space-y-2">
                  <SkeletonBlock className="h-4 w-48 max-w-full" />
                  <SkeletonBlock className="h-3 w-28 max-w-full" />
                </div>
                <SkeletonBlock className="h-8 w-16 shrink-0" />
              </div>
            ))}
          </div>
        </div>
      </div>
    </LoadingFrame>
  );
}
