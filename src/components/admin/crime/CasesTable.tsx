import React, { useEffect, useMemo, useState } from "react";
import { type ColumnDef } from "@tanstack/react-table";
import { DataTable } from "../../ui/DataTable";
import { AdminBadge, CellPrimary, CellSecondary, CellText, RowActions, EditAction, DeleteAction } from "../../ui/admin/primitives";
import { categoryUi, crimeCasesService } from "../../../lib/crime-cases";
import { showToast, confirmDialog } from "../../../lib/admin-ui";
import type { CrimeCaseSummary } from "../../../types/crime-cases";

const STATUS: Record<string, { label: string; variant: "neutral" | "info" | "success" | "warning" | "danger" }> = {
  charged: { label: "Charged", variant: "info" },
  on_trial: { label: "On trial", variant: "info" },
  convicted: { label: "Convicted", variant: "success" },
  under_appeal: { label: "Under appeal", variant: "warning" },
  closed: { label: "Closed", variant: "neutral" },
};

const nameOf = (r: CrimeCaseSummary) => r.title || r.accused.map((a) => a.name).join(", ") || `Case ${r.id}`;

export const CasesTable = () => {
  const [data, setData] = useState<CrimeCaseSummary[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    crimeCasesService.list()
      .then(setData)
      .catch((error) => console.error("Failed to load crime cases:", error))
      .finally(() => setIsLoading(false));
  }, []);

  const handleDelete = async (row: CrimeCaseSummary) => {
    const ok = await confirmDialog({
      title: "Delete case",
      message: `Delete "${nameOf(row)}" with its people, ${row.charges} charge(s), sources and photos? This cannot be undone.`,
      confirmText: "Delete",
      cancelText: "Cancel",
      variant: "danger",
    });
    if (!ok) return;
    try {
      await crimeCasesService.remove(row.id);
      setData((prev) => prev.filter((item) => item.id !== row.id));
    } catch {
      showToast({ type: "error", title: "Delete failed", message: "Failed to delete the case." });
    }
  };

  const columns: ColumnDef<CrimeCaseSummary>[] = useMemo(
    () => [
      {
        id: "case",
        header: "Case",
        accessorFn: nameOf,
        cell: ({ row }) => (
          <div className="min-w-0">
            <CellPrimary>{nameOf(row.original)}</CellPrimary>
            <CellSecondary>
              {categoryUi(row.original.category).label}
              {row.original.accused.length > 1 ? ` · ${row.original.accused.length} accused` : ""}
            </CellSecondary>
          </div>
        ),
      },
      {
        accessorKey: "incidentDate",
        header: "Incident",
        cell: ({ row }) => <CellText>{[row.original.incidentDate, row.original.location].filter(Boolean).join(" · ") || "-"}</CellText>,
      },
      {
        accessorKey: "status",
        header: "Standing",
        cell: ({ row }) => {
          const s = STATUS[row.original.status] ?? { label: row.original.status, variant: "neutral" as const };
          return <AdminBadge variant={s.variant}>{s.label}</AdminBadge>;
        },
      },
      {
        accessorKey: "charges",
        header: "Charges",
        cell: ({ row }) => <CellText>{row.original.charges}</CellText>,
      },
      {
        accessorKey: "published",
        header: "Status",
        cell: ({ row }) =>
          row.original.published ? <AdminBadge variant="success" dot>Published</AdminBadge> : <AdminBadge variant="warning" dot>Draft</AdminBadge>,
      },
      {
        accessorKey: "updatedAt",
        header: "Updated",
        cell: ({ row }) => <CellText>{row.original.updatedAt.slice(0, 10)}</CellText>,
      },
      {
        id: "actions",
        header: "Actions",
        size: 110,
        enableSorting: false,
        cell: ({ row }) => (
          <RowActions>
            <EditAction href={`/admin/crime/cases/edit?id=${row.original.id}`} label={`Edit ${nameOf(row.original)}`} />
            <DeleteAction onClick={() => handleDelete(row.original)} label={`Delete ${nameOf(row.original)}`} />
          </RowActions>
        ),
      },
    ],
    [],
  );

  return (
    <DataTable
      columns={columns}
      data={data}
      isLoading={isLoading}
      emptyTitle="No cases yet"
      emptyDescription="Add a case from its news or court links - the AI draft fills the people and charges."
    />
  );
};
