import { AlertTriangle, Wallet } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";

import { HonestyBadge } from "../shared/HonestyBadge";
import { formatDateTime } from "../shared/format";
import { MODEL_ESTIMATES } from "./modelCosts";

export interface BudgetTransaction {
  id: string;
  label: string;
  /** Négatif pour une dépense, positif pour un rechargement. */
  amount: number;
  date: string;
}

export interface BudgetPanelProps {
  /** Solde fourni par `GET /api/v1/credits` ; `null` = non connecté. */
  credits?: number | null;
  /** Plafond de comparaison local (indicatif, jamais un achat). */
  ceiling?: number;
  transactions?: BudgetTransaction[];
  /** Callback de rechargement branché par Core ; absent = bouton désactivé. */
  onTopUp?: () => void;
  loading?: boolean;
  className?: string;
}

const LOW_THRESHOLD = 10;

/**
 * Module D — vue budgétaire honnête : le serveur reste source de vérité du
 * solde ; les comparaisons de coûts sont des estimations marquées `estimation`.
 * Aucun achat simulé n'est affiché comme réussi.
 */
export function BudgetPanel({
  credits,
  ceiling = 500,
  transactions = [],
  onTopUp,
  loading = false,
  className,
}: BudgetPanelProps) {
  const connected = typeof credits === "number";
  const percent = connected
    ? Math.max(0, Math.min(100, (credits / ceiling) * 100))
    : 0;
  const low = connected && credits <= LOW_THRESHOLD;

  return (
    <section aria-label="Budget et crédits" className={className}>
      <div className="mb-3 flex items-center gap-2">
        <Wallet className="size-4" aria-hidden />
        <h2 className="text-sm font-semibold">Budget</h2>
        {connected ? (
          <HonestyBadge tone="partial" label="Solde serveur + estimations locales" />
        ) : (
          <HonestyBadge tone="backend" />
        )}
      </div>

      <div className="rounded-lg border bg-card p-3 shadow-xs">
        <div className="flex items-baseline justify-between gap-2">
          <span className="text-xs text-muted-foreground">Solde disponible</span>
          {connected ? (
            <span className="text-lg font-semibold tabular-nums">
              {credits} crédits
            </span>
          ) : (
            <span className="text-sm text-muted-foreground">
              Solde serveur non connecté
            </span>
          )}
        </div>
        <Progress
          value={percent}
          className="mt-2"
          aria-label={`Solde à ${Math.round(percent)} % du plafond indicatif`}
        />
        <p className="mt-1 text-[10.5px] text-muted-foreground">
          Plafond de comparaison local indicatif : {ceiling} crédits. Le solde
          réel est fourni par le backend ; cette jauge ne débite rien.
        </p>
        {low && (
          <p className="mt-2 flex items-start gap-1.5 rounded bg-amber-500/10 px-2 py-1.5 text-xs text-amber-700 dark:text-amber-300">
            <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
            Solde inférieur à {LOW_THRESHOLD} crédits : la génération peut être
            bloquée par `budget_exceeded` côté serveur.
          </p>
        )}
        <Button
          type="button"
          className="mt-3 min-h-[44px] w-full"
          disabled={!onTopUp || loading}
          onClick={onTopUp}
          title={
            onTopUp
              ? "Ouvrir le rechargement"
              : "Le rechargement sera branché sur la boutique backend"
          }
        >
          {loading ? "Vérification du solde…" : "Recharger des crédits"}
        </Button>
        {!onTopUp && (
          <p className="mt-1.5 text-center text-[10.5px] text-muted-foreground">
            Rechargement réel indisponible tant que la route de paiement
            backend n'est pas branchée.
          </p>
        )}
      </div>

      <div className="mt-3 rounded-lg border bg-card p-3 shadow-xs">
        <div className="mb-2 flex items-center justify-between gap-2">
          <p className="text-sm font-medium">Comparaison indicative des modèles</p>
          <HonestyBadge tone="estimation" />
        </div>
        <ul className="divide-y">
          {MODEL_ESTIMATES.map((m) => (
            <li key={m.id} className="flex items-start justify-between gap-2 py-2">
              <div className="min-w-0">
                <p className="text-sm font-medium">
                  {m.label}
                  <span className="ml-2 text-xs font-normal text-muted-foreground">
                    {m.speedLabel}
                  </span>
                </p>
                <p className="text-xs text-muted-foreground">{m.bestFor}</p>
              </div>
              <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                ~{m.creditsPerMessage} crédits / message
              </span>
            </li>
          ))}
        </ul>
      </div>

      {transactions.length > 0 && (
        <div className="mt-3 rounded-lg border bg-card p-3 shadow-xs">
          <p className="mb-2 text-sm font-medium">Historique récent</p>
          <ul className="divide-y text-xs">
            {transactions.slice(0, 8).map((tx) => (
              <li key={tx.id} className="flex items-center justify-between py-1.5">
                <span className="min-w-0 truncate">{tx.label}</span>
                <span className="ml-2 shrink-0 tabular-nums">
                  {tx.amount > 0 ? "+" : ""}
                  {tx.amount}
                </span>
                <span className="ml-2 shrink-0 text-muted-foreground">
                  {formatDateTime(tx.date)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
