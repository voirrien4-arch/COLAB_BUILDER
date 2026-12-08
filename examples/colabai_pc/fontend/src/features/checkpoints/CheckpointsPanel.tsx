import { useState } from "react";
import { FileDiff, History, RotateCcw, Save } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Skeleton } from "@/components/ui/skeleton";

import { HonestyBadge } from "../shared/HonestyBadge";
import { formatDateTime } from "../shared/format";
import type { CheckpointEntry } from "./types";

export interface CheckpointsPanelProps {
  checkpoints?: CheckpointEntry[] | null;
  loading?: boolean;
  backendAvailable?: boolean;
  /** Requête confirmée de restauration ; le serveur doit renvoyer 422/409 si
   *  la restauration est impossible (verrouillage, conflit). */
  onRestore?: (entry: CheckpointEntry) => void | Promise<void>;
  className?: string;
}

/**
 * Module C — historique des checkpoints et diff sommaire. Sans endpoint de
 * versions, le panneau affiche un état « nécessite backend » et ne simule
 * aucune sauvegide de fichiers (garde-fou cahier).
 */
export function CheckpointsPanel({
  checkpoints,
  loading = false,
  backendAvailable,
  onRestore,
  className,
}: CheckpointsPanelProps) {
  const [pending, setPending] = useState<CheckpointEntry | null>(null);
  const [restoringId, setRestoringId] = useState<string | null>(null);

  const rows = checkpoints ?? [];
  const showBackendBlock = backendAvailable === false && !loading;
  const showEmpty = !showBackendBlock && !loading && rows.length === 0;

  const confirmRestore = async () => {
    if (!pending || !onRestore) return;
    setRestoringId(pending.id);
    try {
      await onRestore(pending);
    } finally {
      setRestoringId(null);
      setPending(null);
    }
  };

  return (
    <section aria-label="Points de sauvegarde du projet" className={className}>
      <div className="mb-3 flex items-center gap-2">
        <History className="size-4" aria-hidden />
        <h2 className="text-sm font-semibold">Checkpoints</h2>
        {backendAvailable === false ? (
          <HonestyBadge tone="backend" />
        ) : (
          <HonestyBadge tone="partial" label="Liste en attente de la synchronisation" />
        )}
      </div>

      {loading && (
        <div className="space-y-2">
          {Array.from({ length: 2 }).map((_, i) => (
            <Skeleton key={i} className="h-20 w-full" />
          ))}
        </div>
      )}

      {showBackendBlock && (
        <div className="rounded-lg border border-dashed p-4 text-center text-sm text-muted-foreground">
          Les snapshots de versions (fichiers + métadonnées) seront listés ici
          par le module C du backend. Aucune copie locale de fichiers n'est
          présentée comme une sauvegarde serveur.
        </div>
      )}

      {showEmpty && (
        <div className="rounded-lg border border-dashed p-4 text-center text-sm text-muted-foreground">
          Aucun checkpoint. Le premier point sera créé lors d'une génération
          aboutie ou d'un enregistrement manuel.
        </div>
      )}

      {!loading && rows.length > 0 && (
        <ol className="space-y-2">
          {rows.map((cp, index) => {
            const additions = cp.files.reduce(
              (sum, f) => sum + (f.additions ?? 0),
              0,
            );
            const deletions = cp.files.reduce(
              (sum, f) => sum + (f.deletions ?? 0),
              0,
            );
            return (
              <li key={cp.id} className="rounded-lg border bg-card p-3 shadow-xs">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm font-medium">
                      {index === 0 && (
                        <Save className="mr-1.5 inline size-3.5 text-emerald-600" aria-hidden />
                      )}
                      {cp.label}
                    </p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {formatDateTime(cp.createdAt)}
                      {cp.files.length > 0 &&
                        ` · ${cp.files.length} fichier(s) · +${additions} −${deletions}`}
                    </p>
                    {cp.message && (
                      <p className="mt-1 text-xs text-muted-foreground">
                        {cp.message}
                      </p>
                    )}
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="min-h-[36px] shrink-0 gap-1.5"
                    disabled={!onRestore}
                    title={
                      onRestore
                        ? "Restaurer ce checkpoint"
                        : "Restauration disponible une fois le backend des versions branché"
                    }
                    onClick={() => setPending(cp)}
                  >
                    <RotateCcw className="size-3.5" aria-hidden />
                    Restaurer
                  </Button>
                </div>
                {cp.files.length > 0 && (
                  <ul className="mt-2 space-y-1 border-t pt-2">
                    {cp.files.slice(0, 6).map((f) => (
                      <li
                        key={f.path}
                        className="flex items-center gap-2 font-mono text-[11px] text-muted-foreground"
                      >
                        <FileDiff className="size-3 shrink-0" aria-hidden />
                        <span className="truncate">{f.path}</span>
                        {typeof f.additions === "number" && (
                          <span className="ml-auto text-emerald-600">
                            +{f.additions}
                          </span>
                        )}
                        {typeof f.deletions === "number" && (
                          <span className="text-destructive">−{f.deletions}</span>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            );
          })}
        </ol>
      )}

      <AlertDialog
        open={pending !== null}
        onOpenChange={(open) => {
          if (!open) setPending(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Restaurer ce checkpoint ?</AlertDialogTitle>
            <AlertDialogDescription>
              Les fichiers courants seront remplacés par la version du{" "}
              {pending ? formatDateTime(pending.createdAt) : ""}. La version
              actuelle peut être conservée dans un nouveau checkpoint avant
              restauration. Le serveur peut refuser (422 / 409) en cas de
              verrouillage ou de conflit.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Annuler</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                void confirmRestore();
              }}
              disabled={restoringId !== null}
            >
              {restoringId ? "Restauration…" : "Confirmer la restauration"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
