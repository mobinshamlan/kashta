"use client";

import { useEffect } from "react";
import { RotateCcw } from "lucide-react";
import { useI18n } from "@/components/locale-provider";
import { LoneNight } from "@/components/ui";

export default function Error({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const { dict } = useI18n();
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <div className="frame quiet-page" role="alert">
      <LoneNight />
      <h1 className="page-title">{dict.errors.internal}</h1>
      <button type="button" className="btn-main" onClick={reset}>
        <RotateCcw aria-hidden size={18} />
        {dict.common.retry}
      </button>
    </div>
  );
}
