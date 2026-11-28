"use client";

import { useState, type ReactNode } from "react";
import { Folder } from "lucide-react";
import { useMediaFolders, type MediaItem } from "@/lib/use-media-library";

/** Folder pills above any picture picker. Hands the pictures of the chosen
 *  folder to `children`. Opens on the `prefer` folder ("Menu" in the dish
 *  editor, say) when it has something in it, otherwise on everything. Only
 *  folders with pictures are offered, and nothing shows until one exists. */
export function MediaFolderFilter({
  media,
  prefer,
  children,
}: {
  media: MediaItem[];
  prefer?: string;
  children: (shown: MediaItem[]) => ReactNode;
}) {
  const { folders } = useMediaFolders();
  // null = the staff member hasn't chosen yet.
  const [choice, setChoice] = useState<string | null>(null);

  const filled = folders
    .map((f) => ({ ...f, count: media.filter((m) => m.folder_id === f.id).length }))
    .filter((f) => f.count > 0);
  if (filled.length === 0) return <>{children(media)}</>;

  const unsorted = media.filter((m) => !m.folder_id).length;
  const preferred = filled.find((f) => f.name.toLowerCase() === prefer?.toLowerCase())?.id;
  const active = choice ?? preferred ?? "all";
  const shown =
    active === "all"
      ? media
      : media.filter((m) => (active === "none" ? !m.folder_id : m.folder_id === active));

  const pills = [
    { id: "all", name: "All", count: media.length },
    ...filled,
    ...(unsorted ? [{ id: "none", name: "Unsorted", count: unsorted }] : []),
  ];

  return (
    <>
      <div className="mf-chips" role="group" aria-label="Picture folder">
        {pills.map((p) => (
          <button
            key={p.id}
            type="button"
            className={active === p.id ? "is-on" : undefined}
            aria-pressed={active === p.id}
            onClick={() => setChoice(p.id)}
          >
            {p.id !== "all" && <Folder size={12} aria-hidden />}
            {p.name}
            <span>{p.count}</span>
          </button>
        ))}
      </div>
      {children(shown)}
    </>
  );
}
