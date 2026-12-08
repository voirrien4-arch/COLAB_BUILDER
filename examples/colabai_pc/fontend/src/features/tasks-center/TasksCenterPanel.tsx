import { useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  CircleDashed,
  Loader2,
  OctagonX,
  Play,
  RefreshCw,
  XCircle,
} from "lucide-react";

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
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";

import { HonestyBadge } from "../shared/HonestyBadge";
import { formatDateTime } from "../shared/format";
import type { AgentTask, TaskStatus } from "./types";
import { TASK_STATUS_LABEL } from "./types";

const STATUS_ICON: Record<TaskStatus, typeof CircleDashed> = {
  pending: CircleDashed,
  running: Play,
  completed: CheckCircle2,
  failed: XCircle,
  cancelled: OctagonX,
};

const STATUS_CLASS: Record<TaskStatus, string> = {
  pending: "text-muted-foreground",
  running: "text-sky-600 dark:text-sky-400",
  completed: "text-emerald-600 dark:text-emerald-400",
  failed: "text-destructive",
  cancelled: "text-muted-foreground",
};

export interface TasksCenterPanelProps {
  /** Tâches injectées depuis l'API (`GET /api/v1/tasks`). `undefined` = non branché. */
  tasks?: AgentTask[] | null;
  loading?: boolean;
  /** `false` = backend connu indisponible ; l'état honnête s'affiche. */
  backendAvailable?: boolean;
  onRefresh?: () => void;
  onCancel?: (task: AgentTask) => void | Promise<void>;
  onOpen?: (task: AgentTask) => void;
  className?: string;
}

/**
 * Centre des tâches longues (Module I, TEST 7). Le panneau fonctionne sans
 * réseau : il distingue « backend indisponible » de « aucune tâche » et ne
 * fabrique aucune tâche factice.
 */
export function TasksCenterPanel({
  tasks,
  loading = false,
  backendAvailable,
  onRefresh,
  onCancel,
  onOpen,
  className,
}: TasksCenterPanelProps) {
  const [pendingCancel, setPendingCancel] = useState<AgentTask | null>(null);
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [localCancelled, setLocalCancelled] = useState<Record<string, boolean>>(
    {},
  );

  const rows = useMemo<AgentTask[]>(() => {
    const list = tasks ?? [];
    return list.map((t) =>
      localCancelled[t.id]
        ? { ...t, status: "cancelled" as TaskStatus }
        : t,
    );
  }, [tasks, localCancelled]);

  const showBackendBlock = backendAvailable === false && !loading;
  const showEmpty = !showBackendBlock && !loading && rows.length === 0;

  const confirmCancel = async () => {
    if (!pendingCancel) return;
    const target = pendingCancel;
    setCancellingId(target.id);
    try {
      await onCancel?.(target);
      setLocalCancelled((prev) => ({ ...prev, [target.id]: true }));
    } finally {
      setCancellingId(null);
      setPendingCancel(null);
    }
  };

  return (
    <section
      aria-label="Centre des tâches longues"
      className={className}
    >
      <div className="mb-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h2 className="text-sm font-semibold">Tâches longues</h2>
          {backendAvailable === false ? (
            <HonestyBadge tone="backend" />
          ) : (
            <HonestyBadge tone="partial" label="Vue locale des statuts" />
          )}
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onRefresh}
          disabled={loading || !onRefresh}
          aria-busy={loading}
          className="min-h-[36px]"
        >
          {loading ? (
            <Loader2 className="size-3.5 animate-spin" aria-hidden />
          ) : (
            <RefreshCw className="size-3.5" aria-hidden />
          )}
          Actualiser
        </Button>
      </div>

      {loading && (
        <div className="space-y-2" role="status" aria-label="Chargement des tâches">
          {Array.from({ length: 3 }).map((_, i) => (
            <Skeleton key={i} className="h-16 w-full" />
          ))}
        </div>
      )}

      {showBackendBlock && (
        <div className="rounded-lg border border-dashed p-4 text-center">
          <AlertTriangle className="mx-auto mb-2 size-5 text-amber-600" aria-hidden />
          <p className="text-sm font-medium">Backend des tâches indisponible</p>
          <p className="mt-1 text-xs text-muted-foreground">
            Les tâches longues (génération de projet, sandbox, exports) seront
            suivies ici via <code>GET /api/v1/tasks</code>.
          </p>
        </div>
      )}

      {showEmpty && (
        <div className="rounded-lg border border-dashed p-4 text-center text-sm text-muted-foreground">
          Aucune tâche longue pour le moment. Les tâches lancées depuis une
          conversation apparaîtront dans cette liste.
        </div>
      )}

      {!loading && !showBackendBlock && rows.length > 0 && (
        <ul className="space-y-2">
          {rows.map((task) => {
            const Icon = STATUS_ICON[task.status];
            const cancellable =
              (task.status === "pending" || task.status === "running") &&
              Boolean(onCancel);
            return (
              <li
                key={task.id}
                className="rounded-lg border bg-card p-3 shadow-xs"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <Icon
                        className={`size-4 shrink-0 ${STATUS_CLASS[task.status]}`}
                        aria-hidden
                      />
                      <button
                        type="button"
                        className="min-h-[32px] truncate text-left text-sm font-medium outline-none focus-visible:underline focus-visible:underline-offset-2"
                        onClick={() => onOpen?.(task)}
                        disabled={!onOpen}
                      >
                        {task.title}
                      </button>
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {task.agentName ? `${task.agentName} · ` : ""}
                      {formatDateTime(task.createdAt)} ·{" "}
                      {TASK_STATUS_LABEL[task.status]}
                    </p>
                    {task.summary && (
                      <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">
                        {task.summary}
                      </p>
                    )}
                    {task.errorMessage && (
                      <p className="mt-1 rounded bg-destructive/10 px-2 py-1 text-xs text-destructive">
                        {task.errorMessage}
                      </p>
                    )}
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1.5">
                    {(task.status === "running" || task.status === "pending") &&
                    typeof task.progress === "number" ? (
                      <Progress value={task.progress} className="h-1.5 w-28" />
                    ) : null}
                    {cancellable && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="min-h-[36px] text-xs text-destructive"
                        onClick={() => setPendingCancel(task)}
                      >
                        Annuler
                      </Button>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <AlertDialog
        open={pendingCancel !== null}
        onOpenChange={(open) => {
          if (!open) setPendingCancel(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Annuler cette tâche ?</AlertDialogTitle>
            <AlertDialogDescription>
              La tâche « {pendingCancel?.title} » sera signalée comme annulée au
              serveur. Les sorties déjà produites sont conservées ; seul le
              traitement en cours est interrompu.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Reprendre la tâche</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                void confirmCancel();
              }}
              disabled={cancellingId !== null}
              className="bg-destructive text-white hover:bg-destructive/90"
            >
              {cancellingId ? "Annulation…" : "Confirmer l'annulation"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
