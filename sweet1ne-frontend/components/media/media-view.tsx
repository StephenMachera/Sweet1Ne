"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import JSZip from "jszip";
import { Check, Download, Folder, FolderPlus, FolderUp, FileJson, Search, Trash2 } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { createClient } from "@/lib/supabase/client";
import { useMe, hasPermission } from "@/lib/use-me";
import type { MediaFolder, MediaItem, MediaKind } from "@/lib/use-media-library";
import { AdminLoading } from "@/components/admin/admin-loading";
import { SideSheet } from "@/components/ui/side-sheet";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { ScrollRow } from "@/components/ui/scroll-row";
import { Kpi } from "@/components/reports/report-kit";

const API_URL = process.env.NEXT_PUBLIC_API_URL!;

type Kind = MediaKind;

function kindTag(m: MediaItem) {
  const bits: string[] = [];
  if (m.kind === "video") bits.push("film");
  if (m.kind === "gif") bits.push("GIF");
  if (m.locked) bits.push("house");
  return bits.length ? ` · ${bits.join(" · ")}` : "";
}

function acceptFor(kind: Kind) {
  if (kind === "video") return "video/mp4,video/webm,video/quicktime";
  if (kind === "gif") return "image/gif";
  return "image/jpeg,image/png,image/webp";
}

/** "sunset-terrace_02.jpg" -> "Sunset Terrace 02" — the auto-label used by
   both bulk-import paths when nothing in the source names the picture. */
function labelFromFilename(name: string): string {
  const base = name.replace(/\.[^/.]+$/, "");
  return base
    .replace(/[-_]+/g, " ")
    .trim()
    .replace(/\s+/g, " ")
    .split(" ")
    .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : w))
    .join(" ") || "Untitled";
}

function labelFromUrl(url: string): string {
  try {
    const path = new URL(url).pathname;
    return labelFromFilename(decodeURIComponent(path.split("/").pop() || "Untitled"));
  } catch {
    return "Untitled";
  }
}

/** The reverse of labelFromFilename, for export — a media item's label
   back into a safe filename, keeping the real extension from its URL. */
function filenameFor(label: string, url: string): string {
  const ext = (url.split("?")[0].split(".").pop() || "jpg").toLowerCase().slice(0, 5);
  const base = label.trim().replace(/[^a-z0-9\- _]+/gi, "").replace(/\s+/g, "-") || "media";
  return `${base}.${ext}`;
}

/** A JSON media list — either a bare array, or {"images": [...]}. Each row
   is a plain URL (label auto-derived) or an object for when the file names
   aren't good labels on their own. These point at already-hosted files, so
   importing skips /uploads/images entirely and posts straight to /media. */
type JsonMediaEntry =
  | string
  | { label?: string; src?: string; url?: string; kind?: string; alt?: string; poster?: string };

export function MediaView({ redirectTo }: { redirectTo: string }) {
  const router = useRouter();
  const { me, loading: meLoading } = useMe();
  const canManage = hasPermission(me, "manage_media");

  const [items, setItems] = useState<MediaItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [kind, setKind] = useState<Kind>("still");
  const [label, setLabel] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [posterFile, setPosterFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);

  const [importing, setImporting] = useState(false);
  const [importMsg, setImportMsg] = useState<string | null>(null);

  const [exportLabel, setExportLabel] = useState("");
  const [exporting, setExporting] = useState(false);
  const [exportMsg, setExportMsg] = useState<string | null>(null);

  // Clicking a tile used to delete it on the spot — now it opens this
  // review lightbox instead, with Delete as an explicit choice inside it.
  const [reviewing, setReviewing] = useState<MediaItem | null>(null);
  // While on, clicking a tile toggles it into `selected` instead of
  // opening the review lightbox, so several can be removed in one go.
  const [selectMode, setSelectMode] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<"one" | "many" | null>(null);
  const [filter, setFilter] = useState<"all" | Kind>("all");
  const [query, setQuery] = useState("");

  const [folders, setFolders] = useState<MediaFolder[]>([]);
  // "all", "none" (unsorted) or a folder id.
  const [openFolder, setOpenFolder] = useState("all");
  // Where new uploads and imports are filed; "" is unsorted.
  const [uploadTo, setUploadTo] = useState("");
  // The folder being named: "new" creates, a folder renames, null is closed.
  const [naming, setNaming] = useState<"new" | MediaFolder | null>(null);
  const [folderName, setFolderName] = useState("");
  const [folderError, setFolderError] = useState<string | null>(null);
  const [savingFolder, setSavingFolder] = useState(false);
  const [removingFolder, setRemovingFolder] = useState<MediaFolder | null>(null);

  const load = useCallback(
    () =>
      apiFetch("/media")
        .then(setItems)
        .catch((e) => setError(e.message))
        .finally(() => setLoading(false)),
    []
  );

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    apiFetch("/media/folders")
      .then(setFolders)
      .catch((e) => setError(e.message));
  }, []);

  function showFolder(id: string) {
    setOpenFolder(id);
    setSelected(new Set());
  }

  function openAdd() {
    setUploadTo(openFolder === "all" || openFolder === "none" ? "" : openFolder);
    setAddOpen(true);
  }

  const byName = (a: MediaFolder, b: MediaFolder) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" });

  async function saveFolder(e: React.FormEvent) {
    e.preventDefault();
    if (!naming) return;
    setSavingFolder(true);
    setFolderError(null);
    try {
      const saved: MediaFolder = await apiFetch(naming === "new" ? "/media/folders" : `/media/folders/${naming.id}`, {
        method: naming === "new" ? "POST" : "PATCH",
        body: JSON.stringify({ name: folderName }),
      });
      setFolders((prev) => [...prev.filter((f) => f.id !== saved.id), saved].sort(byName));
      if (naming === "new") showFolder(saved.id);
      setNaming(null);
    } catch (err) {
      setFolderError(err instanceof Error ? err.message : "Couldn't save that folder.");
    } finally {
      setSavingFolder(false);
    }
  }

  async function removeFolder(folder: MediaFolder) {
    setRemovingFolder(null);
    setError(null);
    try {
      await apiFetch(`/media/folders/${folder.id}`, { method: "DELETE" });
      setFolders((prev) => prev.filter((f) => f.id !== folder.id));
      setItems((prev) => prev.map((m) => (m.folder_id === folder.id ? { ...m, folder_id: null } : m)));
      showFolder("all");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't remove that folder.");
    }
  }

  /** File pictures into a folder ("" takes them out of any). */
  async function moveTo(ids: string[], folderId: string) {
    if (ids.length === 0) return;
    setError(null);
    try {
      const moved: MediaItem[] = await apiFetch("/media/move", {
        method: "POST",
        body: JSON.stringify({ ids, folder_id: folderId || null }),
      });
      const byId = new Map(moved.map((m) => [m.id, m]));
      setItems((prev) => prev.map((m) => byId.get(m.id) ?? m));
      setReviewing((r) => (r ? byId.get(r.id) ?? r : r));
      setSelected(new Set());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't move that.");
    }
  }

  useEffect(() => {
    if (meLoading || !me) return;
    if (!canManage) router.replace(redirectTo);
  }, [meLoading, me, canManage, redirectTo, router]);

  async function uploadFile(f: File): Promise<string> {
    const {
      data: { session },
    } = await createClient().auth.getSession();

    const formData = new FormData();
    formData.append("file", f);

    const res = await fetch(`${API_URL}/uploads/images?folder=media`, {
      method: "POST",
      headers: session ? { Authorization: `Bearer ${session.access_token}` } : {},
      body: formData,
    });
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      throw new Error(body.detail ?? "Upload failed.");
    }
    const { url } = await res.json();
    return url;
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);

    if (!file) {
      setError("Please choose a file.");
      return;
    }
    if (kind === "video" && !posterFile) {
      setError("Please choose a still for the film's poster.");
      return;
    }

    const form = e.currentTarget;
    setSaving(true);
    try {
      const src = await uploadFile(file);
      const poster = kind === "video" && posterFile ? await uploadFile(posterFile) : null;

      const created = await apiFetch("/media", {
        method: "POST",
        body: JSON.stringify({ label, kind, src, poster, alt: label, folder_id: uploadTo || null }),
      });

      setItems((prev) => [created, ...prev]);
      form.reset();
      setKind("still");
      setLabel("");
      setFile(null);
      setPosterFile(null);
      setAddOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't add that.");
    } finally {
      setSaving(false);
    }
  }

  /** Import every image in a chosen folder at once — one upload + one
     /media row per file, label auto-derived from its filename. Videos
     aren't supported here (a film needs a separately-chosen poster, which
     a folder drop can't express), so non-images are counted and skipped
     rather than failing the whole batch. */
  async function importFolder(fileList: FileList | null) {
    if (!fileList || fileList.length === 0) return;

    const files = Array.from(fileList).filter((f) => f.type.startsWith("image/"));
    const skipped = fileList.length - files.length;
    if (files.length === 0) {
      setImportMsg(skipped ? `No images in that folder — ${skipped} file(s) skipped.` : "No files found.");
      return;
    }

    setImporting(true);
    setError(null);
    setImportMsg(null);

    const created: MediaItem[] = [];
    const failures: string[] = [];

    for (const f of files) {
      try {
        const src = await uploadFile(f);
        const rowLabel = labelFromFilename(f.name);
        const rowKind: Kind = f.type === "image/gif" ? "gif" : "still";
        const row = await apiFetch("/media", {
          method: "POST",
          body: JSON.stringify({ label: rowLabel, kind: rowKind, src, poster: null, alt: rowLabel, folder_id: uploadTo || null }),
        });
        created.push(row);
      } catch (err) {
        failures.push(`${f.name}: ${err instanceof Error ? err.message : "failed"}`);
      }
    }

    setItems((prev) => [...created, ...prev]);
    setImporting(false);
    setImportMsg(
      `Added ${created.length} of ${files.length} image(s)` +
        (skipped ? ` (${skipped} non-image file(s) skipped)` : "") +
        "." +
        (failures.length ? ` Failed: ${failures.join("; ")}` : "")
    );
  }

  /** Import a JSON list of already-hosted images/films — skips
     /uploads/images entirely since these point at existing URLs, and posts
     straight to /media. Accepts a bare array or {"images": [...]}, each
     row a plain URL or an object when the URL's filename isn't a good
     label on its own. */
  async function importJsonFile(jsonFile: File | null) {
    if (!jsonFile) return;

    setImporting(true);
    setError(null);
    setImportMsg(null);

    try {
      const parsed = JSON.parse(await jsonFile.text());
      const rows: JsonMediaEntry[] = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed?.images)
        ? parsed.images
        : [];

      if (rows.length === 0) {
        setImportMsg('That JSON file doesn\'t look like a media list — expected an array, or an "images" array.');
        setImporting(false);
        return;
      }

      const created: MediaItem[] = [];
      const failures: string[] = [];

      for (const entry of rows) {
        const obj = typeof entry === "string" ? { src: entry } : entry;
        const src = obj.src || obj.url;
        if (!src) {
          failures.push("(entry missing src/url)");
          continue;
        }
        const rowKind: Kind = obj.kind === "video" || obj.kind === "gif" ? obj.kind : "still";
        if (rowKind === "video" && !obj.poster) {
          failures.push(`${src}: a film needs a "poster" URL in the JSON too`);
          continue;
        }
        const rowLabel = obj.label || labelFromUrl(src);
        try {
          const row = await apiFetch("/media", {
            method: "POST",
            body: JSON.stringify({
              label: rowLabel,
              kind: rowKind,
              src,
              poster: obj.poster ?? null,
              alt: obj.alt || rowLabel,
              folder_id: uploadTo || null,
            }),
          });
          created.push(row);
        } catch (err) {
          failures.push(`${rowLabel}: ${err instanceof Error ? err.message : "failed"}`);
        }
      }

      setItems((prev) => [...created, ...prev]);
      setImportMsg(
        `Added ${created.length} of ${rows.length} from the file.` +
          (failures.length ? ` Failed: ${failures.join("; ")}` : "")
      );
    } catch {
      setImportMsg("Couldn't read that as JSON.");
    } finally {
      setImporting(false);
    }
  }

  /** Bundle every item in the library into one .zip for download — a
     backup, or just a way to get everything out of here at once. Each
     item's own file (src) goes in named after its label; a film's poster
     goes in too, suffixed "-poster", since it's a distinct asset that a
     backup would otherwise lose. Fetched directly from Supabase storage in
     the browser — public bucket URLs, no auth needed for the GET itself. */
  async function exportAll() {
    if (items.length === 0) {
      setExportMsg("Nothing to export — the library is empty.");
      return;
    }

    setExporting(true);
    setError(null);
    setExportMsg(null);

    const zip = new JSZip();
    const used = new Set<string>();
    const failures: string[] = [];

    function uniqueName(label: string, url: string): string {
      let name = filenameFor(label, url);
      let n = 2;
      while (used.has(name)) {
        name = filenameFor(`${label}-${n}`, url);
        n += 1;
      }
      used.add(name);
      return name;
    }

    for (const item of items) {
      try {
        const res = await fetch(item.src);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        zip.file(uniqueName(item.label, item.src), await res.blob());
      } catch (err) {
        failures.push(`${item.label}: ${err instanceof Error ? err.message : "failed"}`);
      }

      if (item.kind === "video" && item.poster) {
        try {
          const res = await fetch(item.poster);
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          zip.file(uniqueName(`${item.label}-poster`, item.poster), await res.blob());
        } catch (err) {
          failures.push(`${item.label} (poster): ${err instanceof Error ? err.message : "failed"}`);
        }
      }
    }

    const archiveName = exportLabel.trim() || `sweet1ne-media-${new Date().toISOString().slice(0, 10)}`;

    try {
      const blob = await zip.generateAsync({ type: "blob" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${archiveName.replace(/[^a-z0-9\- _]+/gi, "").replace(/\s+/g, "-") || "sweet1ne-media"}.zip`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);

      setExportMsg(
        `Downloaded ${used.size} file(s) in ${archiveName}.zip.` +
          (failures.length ? ` Failed: ${failures.join("; ")}` : "")
      );
    } catch (err) {
      setExportMsg(err instanceof Error ? `Couldn't build the zip: ${err.message}` : "Couldn't build the zip.");
    } finally {
      setExporting(false);
    }
  }

  async function remove(item: MediaItem) {
    setError(null);
    try {
      await apiFetch(`/media/${item.id}`, { method: "DELETE" });
      setItems((prev) => prev.filter((m) => m.id !== item.id));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't remove that.");
    }
  }

  async function deleteReviewing() {
    if (!reviewing) return;
    setConfirmDelete(null);
    await remove(reviewing);
    setReviewing(null);
  }

  function toggleSelectMode() {
    setSelectMode((v) => !v);
    setSelected(new Set());
  }

  function toggleSelected(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function onTileClick(item: MediaItem) {
    if (selectMode) {
      if (item.locked) return;
      toggleSelected(item.id);
    } else {
      setReviewing(item);
    }
  }

  async function deleteSelected() {
    const ids = Array.from(selected);
    setConfirmDelete(null);
    if (ids.length === 0) return;

    setBulkDeleting(true);
    setError(null);
    const failed: string[] = [];
    for (const id of ids) {
      try {
        await apiFetch(`/media/${id}`, { method: "DELETE" });
      } catch {
        failed.push(id);
      }
    }
    setItems((prev) => prev.filter((m) => !ids.includes(m.id) || failed.includes(m.id)));
    setSelected(new Set(failed));
    setBulkDeleting(false);
    if (failed.length) {
      setError(`Couldn't remove ${failed.length} of ${ids.length} selected item(s).`);
    }
  }

  if (meLoading || !me || !canManage) {
    return <AdminLoading />;
  }

  const count = (k: Kind) => items.filter((m) => m.kind === k).length;
  const q = query.trim().toLowerCase();
  const inFolder = items.filter((m) =>
    openFolder === "all" ? true : openFolder === "none" ? !m.folder_id : m.folder_id === openFolder,
  );
  const shown = inFolder.filter(
    (m) => (filter === "all" || m.kind === filter) && (!q || m.label.toLowerCase().includes(q)),
  );
  const current = folders.find((f) => f.id === openFolder) ?? null;
  const unsorted = items.filter((m) => !m.folder_id);
  const tiles = [
    { id: "all", name: "All media", pictures: items },
    ...folders.map((f) => ({ id: f.id, name: f.name, pictures: items.filter((m) => m.folder_id === f.id) })),
    ...(unsorted.length || openFolder === "none" ? [{ id: "none", name: "Unsorted", pictures: unsorted }] : []),
  ];
  const folderOptions = (
    <>
      <option value="">Unsorted</option>
      {folders.map((f) => (
        <option key={f.id} value={f.id}>{f.name}</option>
      ))}
    </>
  );

  return (
    <>
      <header className="od-head">
        <div>
          <h1>Media</h1>
          <p className="od-sub">
            <strong>{items.length} in the library</strong> · photos, films and GIFs for mail, nights and the menu
          </p>
        </div>
        <span className="od-head-acts">
          <button type="button" className="admin-edit" onClick={toggleSelectMode}>
            {selectMode ? "Done selecting" : "Select"}
          </button>
          <button type="button" className="admin-edit" onClick={() => setExportOpen(true)}>
            <Download size={14} className="-mt-0.5 mr-1 inline" />
            Export
          </button>
          <button type="button" className="admin-book" onClick={openAdd}>
            + Add media
          </button>
        </span>
      </header>

      {error && <p className="st-error" role="alert">{error}</p>}
      {(importMsg || exportMsg) && <p className="od-notice">{importMsg ?? exportMsg}</p>}

      <section className="rp-kpis is-four" aria-label="Summary">
        <Kpi label="All media" value={items.length} note="In the library" />
        <Kpi label="Photos" value={count("still")} note="Stills" />
        <Kpi label="GIFs" value={count("gif")} note="Moving pictures" />
        <Kpi label="Films" value={count("video")} note="With a poster each" />
      </section>

      <section className="mf-folders" aria-label="Folders">
        {tiles.map((t) => {
          const covers = t.pictures.map((m) => (m.kind === "video" ? m.poster : m.src)).filter(Boolean).slice(0, 4);
          return (
            <button
              key={t.id}
              type="button"
              className={`mf-folder${openFolder === t.id ? " is-on" : ""}`}
              aria-pressed={openFolder === t.id}
              onClick={() => showFolder(t.id)}
            >
              <span className="mf-cover">
                {covers.length === 0 ? (
                  <Folder size={30} strokeWidth={1.4} aria-hidden />
                ) : (
                  // eslint-disable-next-line @next/next/no-img-element
                  covers.map((src, i) => <img key={i} src={src as string} alt="" loading="lazy" />)
                )}
              </span>
              <strong>{t.name}</strong>
              <em>{t.pictures.length} {t.pictures.length === 1 ? "item" : "items"}</em>
            </button>
          );
        })}
        <button
          type="button"
          className="mf-folder is-new"
          onClick={() => {
            setFolderName("");
            setFolderError(null);
            setNaming("new");
          }}
        >
          <FolderPlus size={28} strokeWidth={1.4} aria-hidden />
          <strong>New folder</strong>
        </button>
      </section>

      <div className="mf-head">
        <h2>{current?.name ?? (openFolder === "none" ? "Unsorted" : "All media")}</h2>
        {current && (
          <span>
            <button
              type="button"
              className="admin-edit"
              onClick={() => {
                setFolderName(current.name);
                setFolderError(null);
                setNaming(current);
              }}
            >
              Rename
            </button>
            <button type="button" className="admin-edit" onClick={() => setRemovingFolder(current)}>
              Delete folder
            </button>
          </span>
        )}
      </div>

      <div className="ix-bar">
        <ScrollRow className="od-seg no-scrollbar">
          {([["all", "All"], ["still", "Photos"], ["gif", "GIFs"], ["video", "Films"]] as const).map(([k, l]) => (
            <button key={k} type="button" className={filter === k ? "is-on" : undefined} onClick={() => setFilter(k)}>
              {l}
            </button>
          ))}
        </ScrollRow>
        <label className="md-search">
          <Search size={15} aria-hidden />
          <input type="search" placeholder="Search by label" value={query} onChange={(e) => setQuery(e.target.value)} />
        </label>
      </div>

      {selectMode && (
        <div className="md-selbar" role="status">
          <span>{selected.size ? `${selected.size} selected` : "Tap pictures to select them"}</span>
          <span className="md-selacts">
            <select
              aria-label="Move selected to a folder"
              value="pick"
              disabled={selected.size === 0}
              onChange={(e) => moveTo(Array.from(selected), e.target.value)}
            >
              <option value="pick" disabled>Move to…</option>
              {folderOptions}
            </select>
            <button
              type="button"
              className="admin-book"
              disabled={selected.size === 0 || bulkDeleting}
              onClick={() => setConfirmDelete("many")}
            >
              <Trash2 size={14} className="-mt-0.5 mr-1 inline" />
              {bulkDeleting ? "Removing…" : "Delete selected"}
            </button>
          </span>
        </div>
      )}

      {loading ? (
        <AdminLoading />
      ) : shown.length === 0 ? (
        <p className="od-empty">
          {items.length === 0
            ? "The library is empty. Add a photo, GIF or film to begin."
            : inFolder.length === 0
              ? "This folder is empty. Add media here, or select pictures elsewhere and move them in."
              : "Nothing matches that."}
        </p>
      ) : (
        <div className="admin-media-grid md-grid">
          {shown.map((m) => {
            const thumb = m.kind === "video" ? m.poster : m.src;
            const isSelected = selectMode && selected.has(m.id);
            return (
              <button
                key={m.id}
                type="button"
                className={[m.kind === "video" && !thumb ? "is-film" : "", isSelected ? "is-on" : ""].filter(Boolean).join(" ") || undefined}
                title={selectMode ? (m.locked ? "Locked — can't be removed" : isSelected ? "Selected" : "Select") : "Review"}
                disabled={selectMode && m.locked}
                onClick={() => onTileClick(m)}
              >
                {thumb && <img src={thumb} alt="" />}
                {isSelected && (
                  <span className="admin-media-check" aria-hidden>
                    <Check size={14} />
                  </span>
                )}
                <span>
                  {m.label}
                  {kindTag(m)}
                </span>
              </button>
            );
          })}
        </div>
      )}

      <SideSheet
        open={addOpen}
        onOpenChange={setAddOpen}
        title="Add media"
        description="Upload one file, or bring in a whole folder or a JSON list."
      >
        <form className="ss-form" onSubmit={handleSubmit}>
          <label className="ss-field">
            <span>Folder</span>
            <select value={uploadTo} onChange={(e) => setUploadTo(e.target.value)}>
              {folderOptions}
            </select>
          </label>
          <div className="ss-two">
            <label className="ss-field">
              <span>Type</span>
              <select
                value={kind}
                onChange={(e) => {
                  setKind(e.target.value as Kind);
                  setFile(null);
                  setPosterFile(null);
                }}
              >
                <option value="still">Photo</option>
                <option value="gif">GIF</option>
                <option value="video">Film</option>
              </select>
            </label>
            <label className="ss-field">
              <span>Label</span>
              <input placeholder="Label" required value={label} onChange={(e) => setLabel(e.target.value)} />
            </label>
          </div>
          <label className="ss-field">
            <span>{kind === "video" ? "Film file" : "File"}</span>
            <input key={`file-${kind}`} type="file" accept={acceptFor(kind)} required onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          </label>
          {kind === "video" && (
            <label className="ss-field">
              <span>Poster still</span>
              <input type="file" accept="image/jpeg,image/png,image/webp" required onChange={(e) => setPosterFile(e.target.files?.[0] ?? null)} />
            </label>
          )}
          <div className="md-bulk">
            <label className="admin-edit" style={{ cursor: importing ? "default" : "pointer" }}>
              <FolderUp size={14} className="-mt-0.5 mr-1 inline" />
              {importing ? "Importing…" : "Import folder"}
              <input
                type="file"
                accept="image/*"
                multiple
                disabled={importing}
                style={{ display: "none" }}
                {...({ webkitdirectory: "", directory: "" } as Record<string, string>)}
                onChange={(e) => {
                  importFolder(e.target.files);
                  e.target.value = "";
                  setAddOpen(false);
                }}
              />
            </label>
            <label className="admin-edit" style={{ cursor: importing ? "default" : "pointer" }}>
              <FileJson size={14} className="-mt-0.5 mr-1 inline" />
              {importing ? "Importing…" : "Import JSON"}
              <input
                type="file"
                accept="application/json"
                disabled={importing}
                style={{ display: "none" }}
                onChange={(e) => {
                  importJsonFile(e.target.files?.[0] ?? null);
                  e.target.value = "";
                  setAddOpen(false);
                }}
              />
            </label>
          </div>
          <div className="ss-actions">
            <button className="admin-book" type="submit" disabled={saving}>
              {saving ? "Adding…" : "Add"}
            </button>
            <button type="button" className="ss-ghost" onClick={() => setAddOpen(false)}>
              Cancel
            </button>
          </div>
        </form>
      </SideSheet>

      <SideSheet
        open={exportOpen}
        onOpenChange={setExportOpen}
        title="Export the library"
        description="Everything in one .zip, films' posters included. A backup, or a way to take it all with you."
      >
        <div className="ss-form">
          <label className="ss-field">
            <span>File name</span>
            <input
              placeholder={`sweet1ne-media-${new Date().toISOString().slice(0, 10)}`}
              value={exportLabel}
              onChange={(e) => setExportLabel(e.target.value)}
              disabled={exporting}
            />
          </label>
          <div className="ss-actions">
            <button
              type="button"
              className="admin-book"
              disabled={exporting}
              onClick={async () => {
                await exportAll();
                setExportOpen(false);
              }}
            >
              {exporting ? "Exporting…" : "Export all (.zip)"}
            </button>
            <button type="button" className="ss-ghost" onClick={() => setExportOpen(false)}>
              Cancel
            </button>
          </div>
        </div>
      </SideSheet>

      <SideSheet
        open={reviewing !== null}
        onOpenChange={(o) => !o && setReviewing(null)}
        title={reviewing?.label ?? ""}
        description={
          reviewing
            ? `${reviewing.kind === "video" ? "Film" : reviewing.kind === "gif" ? "GIF" : "Photo"}${reviewing.locked ? " · house — can't be removed" : ""}`
            : undefined
        }
      >
        {reviewing && (
          <div className="ss-form">
            {reviewing.kind === "video" ? (
              <video className="md-preview" src={reviewing.src} poster={reviewing.poster ?? undefined} controls />
            ) : (
              // eslint-disable-next-line @next/next/no-img-element
              // eslint-disable-next-line @next/next/no-img-element
              <img className="md-preview" src={reviewing.src} alt="" />
            )}
            <label className="ss-field">
              <span>Folder</span>
              <select value={reviewing.folder_id ?? ""} onChange={(e) => moveTo([reviewing.id], e.target.value)}>
                {folderOptions}
              </select>
            </label>
            <div className="ss-actions">
              <button type="button" className="admin-book" disabled={reviewing.locked} onClick={() => setConfirmDelete("one")}>
                Delete
              </button>
              <button type="button" className="ss-ghost" onClick={() => setReviewing(null)}>
                Close
              </button>
            </div>
          </div>
        )}
      </SideSheet>

      <SideSheet
        open={naming !== null}
        onOpenChange={(o) => !o && setNaming(null)}
        title={naming === "new" ? "New folder" : "Rename folder"}
        description="Folders only organise the library. Moving a picture never breaks where it's already used."
      >
        <form className="ss-form" onSubmit={saveFolder}>
          {folderError && <p className="ss-error" role="alert">{folderError}</p>}
          <label className="ss-field">
            <span>Folder name</span>
            <input required maxLength={60} placeholder="Wallpapers" value={folderName} onChange={(e) => setFolderName(e.target.value)} />
          </label>
          <div className="ss-actions">
            <button type="submit" className="admin-book" disabled={savingFolder}>
              {savingFolder ? "Saving…" : "Save"}
            </button>
            <button type="button" className="ss-ghost" onClick={() => setNaming(null)}>
              Cancel
            </button>
          </div>
        </form>
      </SideSheet>

      <ConfirmDialog
        open={removingFolder !== null}
        title={`Delete the “${removingFolder?.name ?? ""}” folder?`}
        confirmLabel="Delete folder"
        onConfirm={() => removingFolder && removeFolder(removingFolder)}
        onCancel={() => setRemovingFolder(null)}
      >
        Only the folder goes. Its pictures stay in the library under Unsorted.
      </ConfirmDialog>

      <ConfirmDialog
        open={confirmDelete !== null}
        title={confirmDelete === "many" ? `Delete ${selected.size} pictures?` : "Delete this picture?"}
        confirmLabel="Delete"
        onConfirm={() => (confirmDelete === "many" ? deleteSelected() : deleteReviewing())}
        onCancel={() => setConfirmDelete(null)}
      >
        {confirmDelete === "many"
          ? "They leave the library for good. Anything still using one of them will lose it."
          : `${reviewing?.label ?? "This one"} leaves the library for good. Anything still using it will lose it.`}
      </ConfirmDialog>
    </>
  );
}
