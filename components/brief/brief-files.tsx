"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { FileText, FileUp, X } from "lucide-react";

import { formatFileSize } from "@/lib/format-bytes";
import { BRIEF_MAX_FILE_BYTES, PROJECT_MAX_FILES, projectFileProblem } from "@/lib/leads/project-files";
import { cn } from "@/lib/utils";

export type PickedFile = { id: string; file: File };

const BRIEF_MAX_MB = BRIEF_MAX_FILE_BYTES / (1024 * 1024);

/**
 * Step 5 of the brief: optional files (photos, sketches, PDFs, design files).
 * Up to five of 20 MB each; they are uploaded only when the brief is sent.
 */
export function BriefFiles({
  files,
  onChange,
  disabled,
}: {
  files: PickedFile[];
  onChange: (files: PickedFile[]) => void;
  disabled?: boolean;
}) {
  const t = useTranslations("R.brief");
  const [error, setError] = useState<string | null>(null);
  const [over, setOver] = useState(false);

  function add(list: FileList | null) {
    if (!list?.length) return;
    const next = [...files];
    let problem: string | null = null;
    for (const file of Array.from(list)) {
      // Picking the same file twice adds it once.
      if (next.some((p) => p.file.name === file.name && p.file.size === file.size)) continue;
      const why = projectFileProblem(file, next.length, BRIEF_MAX_FILE_BYTES);
      if (why === "too_many") {
        problem = t("errorTooMany", { count: PROJECT_MAX_FILES });
        break;
      }
      if (why === "too_large") {
        problem = t("errorTooLarge", { name: file.name, size: BRIEF_MAX_MB });
        continue;
      }
      if (why === "empty") {
        problem = t("errorEmpty", { name: file.name });
        continue;
      }
      next.push({ id: crypto.randomUUID(), file });
    }
    onChange(next);
    setError(problem);
  }

  const full = files.length >= PROJECT_MAX_FILES;

  return (
    <div className="flex flex-col gap-3">
      <label
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          if (!disabled && !full) add(e.dataTransfer.files);
        }}
        className={cn(
          "flex cursor-pointer flex-col items-center gap-2 rounded-[14px] border-2 border-dashed bg-white p-8 text-center transition-colors focus-within:border-signal focus-within:ring-2 focus-within:ring-signal/25 sm:p-9",
          over ? "border-signal bg-tint" : "border-line hover:border-signal",
          (disabled || full) && "pointer-events-none opacity-60",
        )}
      >
        <FileUp className="h-6 w-6 text-navy" strokeWidth={1.8} aria-hidden />
        <span className="font-semibold text-navy">{t("filesDrop")}</span>
        <span className="text-sm text-steel">{t("filesHint")}</span>
        <span className="text-sm text-steel">{t("filesLimit", { count: PROJECT_MAX_FILES, size: BRIEF_MAX_MB })}</span>
        <input
          type="file"
          multiple
          disabled={disabled || full}
          className="sr-only"
          onChange={(e) => {
            add(e.target.files);
            // Let the same file be picked again after it was removed.
            e.target.value = "";
          }}
        />
      </label>

      {files.length > 0 && (
        <ul className="flex flex-col gap-2">
          {files.map(({ id, file }) => (
            <li key={id} className="flex items-center gap-3 rounded-[10px] border border-line bg-white px-3 py-1.5">
              <FileText className="h-4 w-4 shrink-0 text-signal" aria-hidden />
              <span className="min-w-0 flex-1 truncate text-[0.9375rem] text-navy" dir="ltr">
                {file.name}
              </span>
              <span className="shrink-0 text-sm text-steel" dir="ltr">
                {formatFileSize(file.size)}
              </span>
              <button
                type="button"
                disabled={disabled}
                onClick={() => {
                  onChange(files.filter((p) => p.id !== id));
                  setError(null);
                }}
                aria-label={t("fileRemove", { name: file.name })}
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[10px] text-steel transition-colors hover:text-red-700 disabled:opacity-50"
              >
                <X className="h-4 w-4" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}

      {error && (
        <p role="alert" className="text-sm font-medium text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}
