"use client";

import { Button } from "@/components/ui/button";
import { useAppStore } from "@/lib/store";
import { cn } from "@/lib/utils";
import { Clock, Star, Trash2, X } from "lucide-react";

export function HistoryDrawer({
  open,
  onClose,
  onRestore,
}: {
  open: boolean;
  onClose: () => void;
  onRestore: (curl: string) => void;
}) {
  const history = useAppStore((s) => s.history);
  const saved = useAppStore((s) => s.saved);
  const removeSaved = useAppStore((s) => s.removeSaved);

  if (!open) return null;

  return (
    <>
      <button
        type="button"
        className="fixed inset-0 z-40 bg-black/40"
        aria-label="Close drawer"
        onClick={onClose}
      />
      <aside
        className={cn(
          "fixed right-0 top-0 z-50 flex h-full w-full max-w-md flex-col border-l border-border bg-card shadow-xl",
        )}
      >
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <h2 className="text-sm font-semibold">History &amp; saved</h2>
          <Button variant="ghost" size="icon" onClick={onClose}>
            <X className="h-4 w-4" />
          </Button>
        </div>
        <div className="flex-1 overflow-y-auto p-4 space-y-6">
          <section>
            <h3 className="mb-2 flex items-center gap-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
              <Star className="h-3.5 w-3.5" /> Saved
            </h3>
            {saved.length === 0 ? (
              <p className="text-sm text-muted-foreground">No saved requests yet.</p>
            ) : (
              <ul className="space-y-2">
                {saved.map((item) => (
                  <li
                    key={item.id}
                    className="rounded-lg border border-border bg-muted/30 p-3"
                  >
                    <div className="mb-2 flex items-start justify-between gap-2">
                      <button
                        type="button"
                        className="text-left text-sm font-medium hover:underline"
                        onClick={() => {
                          onRestore(item.curl);
                          onClose();
                        }}
                      >
                        {item.name}
                      </button>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7 shrink-0"
                        onClick={() => removeSaved(item.id)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                    <pre className="max-h-24 overflow-hidden text-xs text-muted-foreground font-mono line-clamp-4">
                      {item.curl}
                    </pre>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section>
            <h3 className="mb-2 flex items-center gap-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
              <Clock className="h-3.5 w-3.5" /> Recent
            </h3>
            {history.length === 0 ? (
              <p className="text-sm text-muted-foreground">Send a request to build history.</p>
            ) : (
              <ul className="space-y-2">
                {history.map((item) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      className="w-full rounded-lg border border-border bg-muted/30 p-3 text-left hover:bg-accent/50"
                      onClick={() => {
                        onRestore(item.curl);
                        onClose();
                      }}
                    >
                      <p className="mb-1 text-xs text-muted-foreground">
                        {new Date(item.createdAt).toLocaleString()}
                      </p>
                      <pre className="max-h-20 overflow-hidden text-xs font-mono line-clamp-3">
                        {item.curl}
                      </pre>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </aside>
    </>
  );
}
