import { useEffect, useState, type ReactNode } from "react";
import { Button } from "../../components/Button";
import { DeleteLessonButton } from "./DeleteLessonButton";
import { ListRow, ListRows } from "../../components/ListRow";
import { ProgressRing } from "../../components/ProgressRing";
import { useRetryStudyPackage } from "../../hooks/useStudyPackage";
import type { Folder, Material } from "../../api/types";
import { formatRelativeTime } from "../../lib/date";
import {
  lessonIcon,
  lessonPath,
  lessonTitle,
  progressLabel,
  progressValue,
  type LessonProgress,
} from "../../lib/lessons";
import {
  clearMaterialProcessing,
  deriveMaterialStatus,
  isProcessingStale,
  processingStamp,
  useAllMaterialProcessing,
} from "../../lib/materialProcessing";

/* A list of lessons, the same everywhere it appears — Home, Subjects and a
 * subject's own page (webapp/DESIGN.md 0.4). Each row says what subject it's
 * in (unless the page is already that subject), when it was added, and how
 * far along it is; a lesson whose notes are still being written or failed
 * says so, and a failed one can be retried from the row. */
export function LessonRows({
  lessons,
  progress,
  folders,
  showSubject = true,
  label = "Lessons",
  rowExtras,
}: {
  lessons: Material[];
  progress: Map<string, LessonProgress>;
  folders: Folder[];
  showSubject?: boolean;
  label?: string;
  /** A subject's own page adds to each row: a word before the meta line
   *  ("Next up") and controls beside the ring (move up, move down). */
  rowExtras?: (lesson: Material, index: number) => { note?: string; controls?: ReactNode };
}) {
  const records = useAllMaterialProcessing();
  const retry = useRetryStudyPackage();
  /* Re-check staleness while the page sits open. */
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);
  const byId = new Map(folders.map((f) => [f.id, f]));

  return (
    <ListRows label={label}>
      {lessons.map((m, index) => {
        const extras = rowExtras?.(m, index);
        const folder = m.folder_id ? byId.get(m.folder_id) : undefined;
        const retrying =
          retry.isPending &&
          retry.variables !== undefined &&
          (typeof retry.variables === "string" ? retry.variables : retry.variables.materialId) === m.id;
        const status = retrying ? "processing" : deriveMaterialStatus(m, 1, records[m.id]).status;
        const stale =
          status === "processing" &&
          !retrying &&
          isProcessingStale(status, processingStamp(m, records[m.id]), now);
        const p = progress.get(m.id);
        const parts = [
          extras?.note ?? null,
          showSubject ? (folder?.name ?? "No subject") : null,
          stale
            ? "This is taking too long"
            : status === "processing"
            ? "Writing notes…"
            : status === "failed"
              ? "Notes didn't finish"
              : `added ${formatRelativeTime(m.created_at)}`,
        ].filter(Boolean);
        return (
          <ListRow
            key={m.id}
            icon={lessonIcon(m.type)}
            tint={folder?.color ?? null}
            title={lessonTitle(m)}
            meta={parts.join(" · ")}
            to={lessonPath(m.id)}
            trailing={
              status === "failed" || stale ? (
                <>
                  <Button size="sm" variant="secondary" onClick={() => retry.mutate(m.id)}>
                    Retry
                  </Button>
                  <DeleteLessonButton
                    lesson={m}
                    onDeleted={() => clearMaterialProcessing(m.id)}
                  />
                </>
              ) : (
                <>
                  {extras?.controls}
                  <ProgressRing
                    value={progressValue(p)}
                    label={progressLabel(p)}
                    center={p && p.total > 0 ? String(p.practised) : undefined}
                  />
                </>
              )
            }
          />
        );
      })}
    </ListRows>
  );
}
