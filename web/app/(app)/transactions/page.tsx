"use client";
import { useSearchParams } from "next/navigation";
import { Download } from "lucide-react";
import { Suspense, useMemo, useState } from "react";
import { download } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { TYPE_LABEL } from "@/lib/format";
import TxnList from "@/components/TxnList";
import type { Txn } from "@/components/types";
import { Button, Card, Empty, ErrorState, Field, Input, Modal, PageHeader, Pager, Select, Skeleton } from "@/components/ui";

function Transactions() {
  const params = useSearchParams();
  const [f, setF] = useState({ type: "", status: "", from: "", to: "", q: "" });
  const [page, setPage] = useState(1);
  const [stmt, setStmt] = useState(false);
  const today = new Date().toISOString().slice(0, 10);
  const monthStart = today.slice(0, 8) + "01";
  const [range, setRange] = useState({ from: monthStart, to: today });

  const qs = useMemo(() => {
    const p = new URLSearchParams({ page: String(page), limit: "20" });
    Object.entries(f).forEach(([k, v]) => v && p.set(k, v));
    ["wallet_id", "beneficiary_id"].forEach((k) => params.get(k) && p.set(k, params.get(k)!));
    return p.toString();
  }, [f, page, params]);
  const { data, error, mutate } = useApi<{ items: Txn[]; total: number; limit: number }>(`/transactions?${qs}`);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => { setPage(1); setF({ ...f, [k]: e.target.value }); };
  const filtered = Object.values(f).some(Boolean) || params.get("wallet_id") || params.get("beneficiary_id");

  return (
    <>
      <PageHeader title="Transactions" subtitle="Every movement of your salary, with its status."
        action={<Button variant="secondary" onClick={() => setStmt(true)}><Download className="h-4 w-4" aria-hidden /> Statement</Button>} />
      <Card className="mb-4">
        <form className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5" onSubmit={(e) => e.preventDefault()} aria-label="Filter transactions">
          <Field label="Search">{(id) => <Input id={id} type="search" placeholder="Reference or description" value={f.q} onChange={set("q")} />}</Field>
          <Field label="Type">{(id) => <Select id={id} value={f.type} onChange={set("type")}><option value="">All types</option>{Object.entries(TYPE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>}</Field>
          <Field label="Status">{(id) => <Select id={id} value={f.status} onChange={set("status")}><option value="">All statuses</option>{["PENDING", "SUCCESS", "FAILED", "REVERSED"].map((s) => <option key={s} value={s}>{s[0] + s.slice(1).toLowerCase()}</option>)}</Select>}</Field>
          <Field label="From">{(id) => <Input id={id} type="date" value={f.from} onChange={set("from")} max={today} />}</Field>
          <Field label="To">{(id) => <Input id={id} type="date" value={f.to} onChange={set("to")} max={today} />}</Field>
        </form>
      </Card>
      {error ? <ErrorState error={error} retry={() => mutate()} /> : !data ? <Skeleton className="h-80" />
        : data.items.length === 0 ? <Empty title={filtered ? "No matching transactions" : "No transactions yet"} body={filtered ? "Try different filters." : "Your salary, allocations and transfers will appear here."} />
        : <Card><TxnList items={data.items} /><Pager page={page} total={data.total} limit={data.limit} onPage={setPage} /></Card>}

      <Modal open={stmt} onClose={() => setStmt(false)} title="Download statement">
        <div className="space-y-4">
          <p className="text-sm text-muted">Your salary account statement, with opening and closing balances that reconcile to every transaction in the period.</p>
          <div className="grid grid-cols-2 gap-3">
            <Field label="From">{(id) => <Input id={id} type="date" value={range.from} max={range.to} onChange={(e) => setRange({ ...range, from: e.target.value })} />}</Field>
            <Field label="To">{(id) => <Input id={id} type="date" value={range.to} max={today} onChange={(e) => setRange({ ...range, to: e.target.value })} />}</Field>
          </div>
          <div className="flex gap-2">
            <Button onClick={() => download(`/statements?from=${range.from}&to=${range.to}&format=pdf`)}>Download PDF</Button>
            <Button variant="secondary" onClick={() => download(`/statements?from=${range.from}&to=${range.to}&format=csv`)}>Download CSV</Button>
          </div>
        </div>
      </Modal>
    </>
  );
}

export default function Page() {
  return <Suspense><Transactions /></Suspense>;
}
