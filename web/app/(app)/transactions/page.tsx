"use client";
import { useSearchParams } from "next/navigation";
import { Download } from "lucide-react";
import { Suspense, useEffect, useMemo, useState } from "react";
import { download } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { TYPE_LABEL } from "@/lib/format";
import TxnList from "@/components/TxnList";
import type { Txn } from "@/components/types";
import { Button, Empty, ErrorState, Field, Input, Modal, PageHeader, Pager, Panel, SearchBox, Segmented, Select, Skeleton, TableBlock } from "@/components/ui";

type Tab = "ALL" | "WALLET_ALLOCATION" | "BENEFICIARY_TRANSFER";

function Transactions() {
  const searchParams = useSearchParams();
  const [tab, setTab] = useState<Tab>("ALL");
  const [f, setF] = useState({ type: "", status: "", from: "", to: "" });
  const [q, setQ] = useState("");
  const [dq, setDq] = useState("");
  const [page, setPage] = useState(1);
  const [stmt, setStmt] = useState(false);
  const today = new Date().toISOString().slice(0, 10);
  const [range, setRange] = useState({ from: today.slice(0, 8) + "01", to: today });
  useEffect(() => { const timer = setTimeout(() => { setDq(q); setPage(1); }, 300); return () => clearTimeout(timer); }, [q]);

  const qs = useMemo(() => {
    const query = new URLSearchParams({ page: String(page), limit: "10" });
    const type = tab === "ALL" ? f.type : tab;
    if (type) query.set("type", type);
    if (f.status) query.set("status", f.status);
    if (f.from) query.set("from", f.from);
    if (f.to) query.set("to", f.to);
    if (dq) query.set("q", dq);
    ["wallet_id", "beneficiary_id"].forEach((key) => { const value = searchParams.get(key); if (value) query.set(key, value); });
    return query.toString();
  }, [f, page, searchParams, tab, dq]);
  const { data, error, mutate } = useApi<{ items: Txn[]; total: number; limit: number }>(`/transactions?${qs}`);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => { setPage(1); setF({ ...f, [k]: e.target.value }); };

  return (
    <>
      <PageHeader title="Transactions" action={<Button onClick={() => setStmt(true)}><Download className="h-4 w-4" aria-hidden /> Export Statement</Button>} />
      <Panel>
        <details className="mb-3 px-2">
          <summary className="cursor-pointer text-sm text-brand-700">More filters</summary>
          <form className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4" onSubmit={(e) => e.preventDefault()} aria-label="Filter transactions">
            <Field label="Type">{(id) => <Select id={id} value={f.type} onChange={set("type")} disabled={tab !== "ALL"}><option value="">All types</option>{Object.entries(TYPE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>}</Field>
            <Field label="Status">{(id) => <Select id={id} value={f.status} onChange={set("status")}><option value="">All statuses</option>{["PENDING", "SUCCESS", "FAILED", "REVERSED"].map((s) => <option key={s} value={s}>{s[0] + s.slice(1).toLowerCase()}</option>)}</Select>}</Field>
            <Field label="From">{(id) => <Input id={id} type="date" value={f.from} onChange={set("from")} max={today} />}</Field>
            <Field label="To">{(id) => <Input id={id} type="date" value={f.to} onChange={set("to")} max={today} />}</Field>
          </form>
        </details>
        <TableBlock title="Transaction & Splits History"
          tools={<><SearchBox value={q} onChange={setQ} /><Segmented label="Transaction type" value={tab} onChange={(v) => { setTab(v); setPage(1); }}
            options={[["ALL", "All"], ["WALLET_ALLOCATION", "Wallet"], ["BENEFICIARY_TRANSFER", "Beneficiary"]]} /></>}
          footer={data && <Pager page={page} total={data.total} limit={data.limit} onPage={setPage} />}>
          {error ? <div className="p-4"><ErrorState error={error} retry={() => mutate()} /></div> : !data ? <Skeleton className="m-4 h-72" />
            : data.items.length === 0 ? <div className="p-4"><Empty title="No transactions found" body="Your salary, allocations and transfers will appear here." /></div>
            : <TxnList items={data.items} />}
        </TableBlock>
      </Panel>

      <Modal open={stmt} onClose={() => setStmt(false)} title="Export statement">
        <div className="space-y-4">
          <p className="text-sm text-muted">Your salary account statement. Opening and closing balances reconcile to every transaction in the period.</p>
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
