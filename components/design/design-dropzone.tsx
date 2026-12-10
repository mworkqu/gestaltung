"use client";

import { useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { FileUp } from "lucide-react";

import { useRouter } from "@/i18n/navigation";
import { track } from "@/lib/analytics";
import { setPendingUpload } from "@/lib/design/pending-upload";
import { ACCEPT_ATTR, ACCEPT_EXTENSIONS } from "@/lib/design/constants";
import { cn } from "@/lib/utils";

function extOf(name: string) {
  return name.split(".").pop()?.toLowerCase() ?? "";
}

// The upload box on /design. Picking or dropping a file carries it to the
// public /design/quote page (contact details), where it is sent.
export function DesignDropzone() {
  const t = useTranslations("R.part");
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function accept(file: File | undefined) {
    if (!file) return;
    if (!ACCEPT_EXTENSIONS.includes(extOf(file.name))) {
      setError(t("dropError"));
      return;
    }
    setError(null);
    setPendingUpload(file);
    track("path_chosen", { path: "make" });
    router.push("/design/quote");
  }

  return (
    <div className="flex flex-col gap-3">
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          accept(e.dataTransfer.files?.[0]);
        }}
        className={cn(
          "flex flex-col items-center gap-2.5 rounded-2xl border-2 border-dashed border-[#B8C4D4] bg-white px-6 py-12 text-center transition-colors sm:py-14",
          dragging && "border-signal bg-tint",
        )}
      >
        <FileUp className="h-7 w-7 text-navy" strokeWidth={1.8} aria-hidden />
        <p className="text-lg font-semibold text-navy">{t("dropTitle")}</p>
        <p className="g-muted">{t("dropFormats")}</p>
        <button type="button" onClick={() => inputRef.current?.click()} className="g-btn-primary mt-2">
          {t("dropChoose")}
        </button>
        <input
          ref={inputRef}
          type="file"
          accept={ACCEPT_ATTR}
          aria-label={t("dropChoose")}
          tabIndex={-1}
          onChange={(e) => {
            accept(e.target.files?.[0]);
            e.target.value = "";
          }}
          className="sr-only"
        />
      </div>
      {error && (
        <p role="alert" className="text-sm font-medium text-red-600">
          {error}
        </p>
      )}
    </div>
  );
}
