"use client";

import { useActionState } from "react";
import { copyTemplate, setDefaultTemplate, type TemplateState } from "@/app/(app)/templates/actions";

const btn = "rounded-xl border border-line px-3 py-1.5 text-xs font-semibold transition hover:bg-blue-soft disabled:cursor-not-allowed disabled:opacity-60";

/** "Make a copy" and "Use for new lessons" for one template card (or the built-in look, with `id` = "builtin"). */
export default function TemplateCardActions({ id, isDefault }: { id: string; isDefault: boolean }) {
  const [copyState, copy, copying] = useActionState<TemplateState, FormData>(copyTemplate, null);
  const [defState, setDefault, settingDefault] = useActionState<TemplateState, FormData>(setDefaultTemplate, null);
  const error = copyState?.error ?? defState?.error;

  return (
    <div className="grid gap-1">
      <div className="flex flex-wrap items-center gap-2">
        <form action={copy}>
          <input type="hidden" name="from" value={id} />
          <button type="submit" disabled={copying} className={btn}>{copying ? "Copying…" : "Make a copy"}</button>
        </form>
        {!isDefault && (
          <form action={setDefault}>
            <input type="hidden" name="id" value={id} />
            <button type="submit" disabled={settingDefault} className={btn}>{settingDefault ? "Saving…" : "Use for new lessons"}</button>
          </form>
        )}
      </div>
      {error && <p role="alert" className="text-xs text-[#b0281f]">{error}</p>}
    </div>
  );
}
