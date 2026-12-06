import { Button } from "../../components/Button";
import type { Material } from "../../api/types";
import { lessonTitle } from "../../lib/lessons";
import { useLibraryActions } from "../library/useLibraryActions";

/* Delete action for a lesson whose notes are stuck. A component of its own so
 * the dialog/toast hooks it needs are only used when it renders (a stuck
 * lesson), not by every list or page that can show one. */
export function DeleteLessonButton({
  lesson,
  label = "Delete",
  onDeleted,
}: {
  lesson: Material;
  label?: string;
  onDeleted?: () => void;
}) {
  const { removeMaterial } = useLibraryActions();
  return (
    <Button
      size="sm"
      variant="secondary"
      onClick={() =>
        void removeMaterial(lesson.id, lessonTitle(lesson), lesson.storage_path ?? null).then(
          (gone) => {
            if (gone) onDeleted?.();
          },
        )
      }
    >
      {label}
    </Button>
  );
}
