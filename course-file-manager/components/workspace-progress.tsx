import styles from "./workspace-progress.module.css";

type WorkspaceProgressProps = {
  uploaded: number;
  required: number;
  label?: string;
  compact?: boolean;
  showRemaining?: boolean;
  inLink?: boolean;
};

export function WorkspaceProgress({
  uploaded,
  required,
  label,
  compact = false,
  showRemaining = false,
  inLink = false,
}: WorkspaceProgressProps) {
  const hasRequired = required > 0;
  const complete = hasRequired && uploaded >= required;
  const percentage = hasRequired ? Math.min(100, Math.max(0, (uploaded / required) * 100)) : 0;
  const summary = hasRequired ? `${uploaded} of ${required}` : "No required files";
  const state = complete ? "Complete" : `${Math.max(0, required - uploaded)} remaining`;
  const trackAttributes = inLink
    ? { "aria-hidden": true }
    : {
        role: "progressbar",
        "aria-label": label || "Required files",
        "aria-valuemin": 0,
        "aria-valuemax": required,
        "aria-valuenow": Math.min(required, Math.max(0, uploaded)),
        "aria-valuetext": `${summary}${showRemaining ? `, ${state}` : ""}`,
      };

  return (
    <div className={`${styles.progress} ${compact ? styles.compact : ""}`}>
      <div className={styles.summary} aria-hidden={hasRequired && !inLink}>
        {label && <span className={styles.label}>{label}</span>}
        <span className={styles.count}>{summary}</span>
        {hasRequired && inLink && !label && <span className="sr-only"> required files uploaded</span>}
        {showRemaining && hasRequired && <span className={styles.state}>{state}</span>}
      </div>
      {hasRequired && (
        <div className={styles.track} {...trackAttributes}>
          <span className={`${styles.fill} ${complete ? styles.complete : ""}`} style={{ width: `${percentage}%` }} />
        </div>
      )}
    </div>
  );
}
