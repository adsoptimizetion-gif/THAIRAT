"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Layers,
  ArrowDownToLine,
  ArrowUpFromLine,
  Plus,
  AlertTriangle,
  ArrowRightLeft,
} from "lucide-react";
import { AuthUser, Branch } from "@/lib/helpers";

interface StockRow {
  branch_stock_id: number;
  branch_id: number;
  branch_name: string;
  inventory_item_id: number;
  part_code: string;
  part_name: string;
  unit: string;
  unit_price: number;
  stock_qty: number;
  min_stock_qty: number;
}

interface TxRow {
  id: number;
  tx_date: string;
  tx_type: "in" | "out" | "return" | "transfer";
  qty: number;
  note: string | null;
  branch_name: string;
  target_branch_name: string | null;
  part_code: string;
  part_name: string;
  unit: string;
  license_plate: string | null;
  user_name: string | null;
}

interface ActiveJobOpt {
  branch_id: number;
  id: number;
  erp_job_id: string;
  license_plate: string;
  brand: string | null;
  model: string | null;
}

interface Props {
  user: AuthUser;
  branches: Branch[];
  selectedBranch: string;
  notify: (msg: string) => void;
}

export default function StockView({
  user,
  branches,
  selectedBranch,
  notify,
}: Props) {
  const [subTab, setSubTab] = useState<"balance" | "in" | "out">("balance");
  const [items, setItems] = useState<StockRow[]>([]);
  const [transactions, setTransactions] = useState<TxRow[]>([]);
  const [saving, setSaving] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [manual, setManual] = useState(false);
  const [plate, setPlate] = useState("");
  const [jobQuery, setJobQuery] = useState("");
  const [requester, setRequester] = useState("");
  const [requesters, setRequesters] = useState<{ id: number; full_name: string; branch_id: number }[]>([]);
  const [activeJobs, setActiveJobs] = useState<ActiveJobOpt[]>([]);
  const [itemQuery, setItemQuery] = useState("");
  const [fromTransaction, setFromTransaction] = useState(false);
  const [showAddSku, setShowAddSku] = useState(false);

  const defaultBranchId =
    selectedBranch !== "ALL"
      ? selectedBranch
      : String(user.branch_id || branches[0]?.id || 1);

  const [newSku, setNewSku] = useState({
    part_code: "",
    part_name: "",
    unit: "ชิ้น",
    stock_qty: "0",
    min_stock_qty: "5",
    unit_price: "0",
    branch_id: defaultBranchId,
  });

  const [txForm, setTxForm] = useState({
    tx_type: "in" as "in" | "out" | "return" | "transfer",
    branch_id: defaultBranchId,
    target_branch_id: "",
    inventory_item_id: "",
    qty: "1",
    repair_job_id: "",
    note: "",
  });

  const loadStock = useCallback(async () => {
    try {
      const res = await fetch(
        `/api/stock?branch_id=${encodeURIComponent(selectedBranch)}`
      );
      if (!res.ok) throw new Error();
      const data = await res.json();
      setItems(data.items || []);
      setTransactions(data.transactions || []);
      setActiveJobs(data.activeJobs || []);
      setRequesters(data.requesters || []);
      setLoadFailed(false);
      return true;
    } catch {
      setLoadFailed(true);
      return false;
    }
  }, [selectedBranch]);

  useEffect(() => {
    loadStock();
  }, [loadStock]);

  async function handleCreateSku(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/stock", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "create_item", ...newSku, ...(fromTransaction ? { stock_qty: 0, branch_id: txForm.branch_id } : {}) }),
    });
    const data = await res.json();
    if (!res.ok) return notify(data.error || "เพิ่มรายการไม่สำเร็จ");
    notify("เพิ่มรายการสินค้าเข้าคลังเรียบร้อย");
    setShowAddSku(false);
    if (fromTransaction) {
      setTxForm((form) => ({ ...form, inventory_item_id: String(data.itemId) }));
      setItemQuery(`${newSku.part_code.trim().toUpperCase()} - ${newSku.part_name.trim()}`);
      setFromTransaction(false);
    }
    setNewSku({
      ...newSku,
      part_code: "",
      part_name: "",
      stock_qty: "0",
    });
    loadStock();
  }

  async function handleSubmitTx(e: React.FormEvent) {
    e.preventDefault();
    if (!txForm.inventory_item_id) return notify("กรุณาเลือกรายการจากคำแนะนำก่อนบันทึก");
    if (saving) return;
    setSaving(true);
    try {
      const res = await fetch("/api/stock", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "tx", ...txForm,
          repair_job_id: manual ? "" : txForm.repair_job_id,
          manual_plate: manual ? plate : "",
          requester_id: requester || (requesters.some((person) => Number(person.id) === Number(user.id) && String(person.branch_id) === txForm.branch_id) ? user.id : ""),
        }),
      });
      const data = await res.json();
      if (!res.ok) return notify(data.error || "บันทึกรายการไม่สำเร็จ");
      setTxForm((form) => ({ ...form, qty: "1", note: "", repair_job_id: "" }));
      setPlate("");
      const refreshed = await loadStock();
      notify(`รายการ #${data.id} · ${data.branch_name} · ${data.part_name} ${txForm.qty} · คงเหลือ ${data.balance}${refreshed ? "" : " · บันทึกแล้ว แต่ยังโหลดข้อมูลล่าสุดไม่ได้"}`);
    } catch {
      notify("ไม่ได้รับผลการบันทึก กรุณาตรวจประวัติก่อนส่งซ้ำ");
      await loadStock();
    } finally {
      setSaving(false);
    }
  }

  const uniqueCatalog = Array.from(
    new Map(items.filter((item) => String(item.branch_id) === txForm.branch_id).map((i) => [i.inventory_item_id, i])).values()
  );

  return (
    <div className="space-y-6">
      {loadFailed && <button type="button" onClick={() => loadStock()} className="rounded border p-2 text-sm">โหลดสต๊อกไม่สำเร็จ · ลองใหม่</button>}
      {/* แถบเมนูย่อย */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="bg-white rounded-2xl border border-slate-200/80 p-1.5 inline-flex flex-wrap gap-1.5 shadow-2xs">
          <button
            onClick={() => setSubTab("balance")}
            className={`px-5 py-2.5 rounded-xl text-sm font-semibold flex items-center gap-2 transition cursor-pointer ${
              subTab === "balance"
                ? "bg-[#122546] text-white shadow-xs"
                : "text-slate-600 hover:bg-sky-50 hover:text-[#122546]"
            }`}
          >
            <Layers className="w-4 h-4" />
            ยอดคงเหลือ ({items.length})
          </button>
          <button
            onClick={() => {
              setSubTab("in");
              setTxForm((p) => ({ ...p, tx_type: "in" }));
            }}
            className={`px-5 py-2.5 rounded-xl text-sm font-semibold flex items-center gap-2 transition cursor-pointer ${
              subTab === "in"
                ? "bg-[#122546] text-white shadow-xs"
                : "text-slate-600 hover:bg-sky-50 hover:text-[#122546]"
            }`}
          >
            <ArrowDownToLine className="w-4 h-4" />
            รับของเข้า / คืนอะไหล่
          </button>
          <button
            onClick={() => {
              setSubTab("out");
              setTxForm((p) => ({ ...p, tx_type: "out" }));
            }}
            className={`px-5 py-2.5 rounded-xl text-sm font-semibold flex items-center gap-2 transition cursor-pointer ${
              subTab === "out"
                ? "bg-[#122546] text-white shadow-xs"
                : "text-slate-600 hover:bg-sky-50 hover:text-[#122546]"
            }`}
          >
            <ArrowUpFromLine className="w-4 h-4" />
            เบิกออกผูกใบงาน / โอนย้ายสาขา
          </button>
        </div>

        <button
          onClick={() => setShowAddSku((v) => !v)}
          className="px-4 py-2.5 bg-[#2c4874] hover:bg-[#20385e] text-white rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-xs transition cursor-pointer"
        >
          <Plus className="w-4 h-4" /> เพิ่มรหัสอะไหล่/วัสดุใหม่
        </button>
      </div>

      {/* ฟอร์มเพิ่มรายการอะไหล่ใหม่ */}
      {showAddSku && (
        <form
          onSubmit={handleCreateSku}
          className="bg-white rounded-2xl border border-sky-200 p-6 shadow-2xs grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3"
        >
          <div className="sm:col-span-2 lg:col-span-6 font-bold text-sm text-[#122546]">
            ลงทะเบียนรายการอะไหล่ / วัสดุสิ้นเปลืองใหม่
          </div>
          <input
            required
            placeholder="รหัส เช่น CLR-2K-01"
            value={newSku.part_code}
            onChange={(e) => setNewSku({ ...newSku, part_code: e.target.value })}
            className="px-3.5 py-2 rounded-xl border border-slate-200 text-sm outline-none"
          />
          <input
            required
            placeholder="ชื่ออะไหล่ / วัสดุ"
            value={newSku.part_name}
            onChange={(e) => setNewSku({ ...newSku, part_name: e.target.value })}
            className="px-3.5 py-2 rounded-xl border border-slate-200 text-sm outline-none lg:col-span-2"
          />
          <input
            placeholder="หน่วยนับ (เช่น ชิ้น, แกลลอน)"
            value={newSku.unit}
            onChange={(e) => setNewSku({ ...newSku, unit: e.target.value })}
            className="px-3.5 py-2 rounded-xl border border-slate-200 text-sm outline-none"
          />
          <input
            type="number"
            placeholder="ยอดตั้งต้น"
            value={newSku.stock_qty}
            onChange={(e) => setNewSku({ ...newSku, stock_qty: e.target.value })}
            className="px-3.5 py-2 rounded-xl border border-slate-200 text-sm outline-none"
          />
          <button
            type="submit"
            className="bg-[#122546] hover:bg-sky-700 text-white font-semibold rounded-xl px-4 py-2 text-sm cursor-pointer"
          >
            บันทึกเข้าคลัง
          </button>
        </form>
      )}

      {/* ตารางยอดคงเหลือ */}
      {subTab === "balance" && (
        <div className="bg-white rounded-2xl border border-slate-200/80 overflow-hidden shadow-2xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="bg-sky-50/70 text-[#122546] text-xs uppercase border-b border-sky-100">
                  <th className="py-3.5 px-4">รหัสอะไหล่</th>
                  <th className="py-3.5 px-4">ชื่อรายการ</th>
                  <th className="py-3.5 px-4">สาขา</th>
                  <th className="py-3.5 px-4 text-center">ยอดคงเหลือ</th>
                  <th className="py-3.5 px-4 text-center">เกณฑ์ขั้นต่ำ</th>
                  <th className="py-3.5 px-4 text-center">สถานะ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {items.map((it) => {
                  const isLow = it.stock_qty <= it.min_stock_qty;
                  return (
                    <tr key={it.branch_stock_id} className="hover:bg-sky-50/30">
                      <td className="py-3.5 px-4 font-mono text-xs font-bold text-[#122546]">
                        {it.part_code}
                      </td>
                      <td className="py-3.5 px-4 font-semibold text-slate-800">
                        {it.part_name}
                      </td>
                      <td className="py-3.5 px-4 text-xs text-slate-600">
                        {it.branch_name}
                      </td>
                      <td className="py-3.5 px-4 text-center font-bold">
                        {it.stock_qty} {it.unit}
                      </td>
                      <td className="py-3.5 px-4 text-center text-slate-500">
                        {it.min_stock_qty} {it.unit}
                      </td>
                      <td className="py-3.5 px-4 text-center">
                        {isLow ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-50 text-amber-700 text-xs font-bold">
                            <AlertTriangle className="w-3.5 h-3.5" /> ใกล้หมด
                          </span>
                        ) : (
                          <span className="px-2.5 py-0.5 rounded-full bg-teal-50 text-teal-700 text-xs font-bold">
                            ปกติ
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
                {items.length === 0 && (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-slate-400">
                      ยังไม่มีรายการอะไหล่ในคลัง กดปุ่ม &ldquo;เพิ่มรหัสอะไหล่/วัสดุใหม่&rdquo; ด้านบนเพื่อเริ่มต้น
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ฟอร์มรับเข้า / เบิกออก / คืนอะไหล่ / โอนสาขา */}
      {(subTab === "in" || subTab === "out") && (
        <form
          onSubmit={handleSubmitTx}
          className="bg-white rounded-2xl border border-slate-200/80 p-6 max-w-3xl shadow-2xs space-y-4"
        >
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <h3 className="text-base font-bold text-slate-800 flex items-center gap-2">
              <ArrowRightLeft className="w-5 h-5 text-[#122546]" />
              {subTab === "in"
                ? "บันทึกรับของเข้าคลัง / คืนอะไหล่เหลือใช้"
                : "บันทึกเบิกอะไหล่ใช้งาน (ผูกทะเบียนรถ) / โอนย้ายสาขา"}
            </h3>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                ประเภทรายการ
              </label>
              <select
                value={txForm.tx_type}
                onChange={(e) =>
                  setTxForm({
                    ...txForm,
                    tx_type: e.target.value as "in" | "out" | "return" | "transfer",
                  })
                }
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm bg-white outline-none"
              >
                {subTab === "in" ? (
                  <>
                    <option value="in">รับของเข้าคลัง (+)</option>
                    <option value="return">รับคืนอะไหล่เข้าคลัง (+)</option>
                  </>
                ) : (
                  <>
                    <option value="out">เบิกออกไปซ่อมรถ (-)</option>
                    <option value="transfer">โอนย้ายไปสาขาอื่น (-)</option>
                  </>
                )}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                สาขาที่ทำรายการ
              </label>
              <select
                value={txForm.branch_id}
                onChange={(e) =>
                  { setTxForm({ ...txForm, branch_id: e.target.value, repair_job_id: "", inventory_item_id: "" }); setRequester(""); setJobQuery(""); setItemQuery(""); }
                }
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm bg-white outline-none"
              >
                {branches.map((b) => (
                  <option key={b.id} value={String(b.id)}>
                    {b.branch_name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                จำนวน
              </label>
              <input
                type="number"
                step="0.5"
                min="0.5"
                required
                value={txForm.qty}
                onChange={(e) => setTxForm({ ...txForm, qty: e.target.value })}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                เลือกรายการอะไหล่ / วัสดุ
              </label>
              <input aria-label="เลือกรายการอะไหล่ / วัสดุ" list="stock-items" required value={itemQuery}
                onChange={(event) => {
                  const value = event.target.value;
                  const match = uniqueCatalog.find((item) => `${item.part_code} - ${item.part_name}` === value);
                  setItemQuery(value);
                  setTxForm((form) => ({ ...form, inventory_item_id: match ? String(match.inventory_item_id) : "" }));
                }}
                placeholder="พิมพ์รหัสหรือชื่อวัสดุ" className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm" />
              <datalist id="stock-items">
                {uniqueCatalog.map((item) => <option key={item.inventory_item_id} value={`${item.part_code} - ${item.part_name}`} />)}
              </datalist>
              {itemQuery.trim() && !txForm.inventory_item_id && !uniqueCatalog.some((item) =>
                [item.part_code, item.part_name].some((value) => value.toLowerCase() === itemQuery.trim().toLowerCase())) &&
                <button type="button" onClick={() => {
                  setNewSku((sku) => ({ ...sku, part_code: "", part_name: itemQuery.trim(), stock_qty: "0", branch_id: txForm.branch_id }));
                  setFromTransaction(true);
                  setShowAddSku(true);
                  window.scrollTo({ top: 0, behavior: "smooth" });
                }} className="mt-2 rounded border px-3 py-2 text-sm">+ เพิ่มรายการ “{itemQuery.trim()}”</button>}

            </div>

            {txForm.tx_type === "transfer" ? (
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  สาขาปลายทางที่รับโอน
                </label>
                <select
                  required
                  value={txForm.target_branch_id}
                  onChange={(e) =>
                    setTxForm({ ...txForm, target_branch_id: e.target.value })
                  }
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm bg-white outline-none"
                >
                  <option value="">-- เลือกสาขาปลายทาง --</option>
                  {branches
                    .filter((b) => String(b.id) !== txForm.branch_id)
                    .map((b) => (
                      <option key={b.id} value={String(b.id)}>
                        {b.branch_name}
                      </option>
                    ))}
                </select>
              </div>
            ) : (
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  ผูกกับทะเบียนรถ / ใบงาน (ถ้ามี)
                </label>
                <label className="mb-2 flex gap-2 text-sm"><input type="checkbox" checked={manual} onChange={(e) => {
                  setManual(e.target.checked); setTxForm({ ...txForm, repair_job_id: "" }); setPlate("");
                }} />กรอกทะเบียนเอง</label>
                {manual ? <input required value={plate} onChange={(e) => setPlate(e.target.value)} placeholder="ทะเบียนรถ" className="w-full rounded border p-2" /> : <>
                  <input aria-label="ค้นทะเบียนหรือเลขใบงาน" value={jobQuery} onChange={(e) => setJobQuery(e.target.value)} placeholder="ค้นทะเบียนหรือเลขใบงาน" className="mb-2 w-full rounded border p-2" />
                <select
                  value={txForm.repair_job_id}
                  onChange={(e) =>
                    setTxForm({ ...txForm, repair_job_id: e.target.value })
                  }
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm bg-white outline-none"
                >
                  <option value="">-- ไม่ระบุคันรถ --</option>
                  {activeJobs.filter((job) => String(job.branch_id) === txForm.branch_id && (job.id === Number(txForm.repair_job_id) || `${job.license_plate} ${job.erp_job_id}`.toLowerCase().includes(jobQuery.trim().toLowerCase()))).map((j) => (
                    <option key={j.id} value={j.id}>
                      {j.license_plate} ({j.erp_job_id})
                    </option>
                  ))}
                </select></>}
              </div>
            )}
          </div>

          {txForm.tx_type === "out" && <label className="block text-sm">ผู้เบิก
            <select required className="ml-2 rounded border p-2" value={requester || (requesters.some((person) => Number(person.id) === Number(user.id) && String(person.branch_id) === txForm.branch_id) ? String(user.id) : "")}
              onChange={(e) => setRequester(e.target.value)}>
              <option value="">เลือกผู้เบิก</option>
              {requesters.filter((person) => String(person.branch_id) === txForm.branch_id).map((person) => <option key={person.id} value={person.id}>{person.full_name}</option>)}
            </select>
          </label>}
          <input
            type="text"
            placeholder="หมายเหตุ เช่น เลขบิลร้านอะไหล่ หรือเบิกใช้พ่นสีกันชนหน้า..."
            value={txForm.note}
            onChange={(e) => setTxForm({ ...txForm, note: e.target.value })}
            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm outline-none"
          />

          <button
            type="submit"
            disabled={saving}
            className="px-6 py-2.5 bg-[#2c4874] hover:bg-[#20385e] text-white font-bold rounded-xl text-sm shadow-xs transition cursor-pointer"
          >
            {saving ? "กำลังบันทึก…" : "ยืนยันบันทึกรายการสต๊อก"}
          </button>
        </form>
      )}

      {/* ประวัติความเคลื่อนไหวสต๊อกล่าสุด */}
      <div className="bg-white rounded-2xl border border-slate-200/80 overflow-hidden shadow-2xs">
        <div className="px-5 py-3.5 border-b border-slate-100 font-bold text-sm text-slate-800">
          ประวัติรับเข้า - เบิกออกล่าสุด
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="bg-sky-50/70 text-[#122546] uppercase">
                <th className="py-3 px-4">ประเภท</th>
                <th className="py-3 px-4">รายการ</th>
                <th className="py-3 px-4 text-center">จำนวน</th>
                <th className="py-3 px-4">สาขา</th>
                <th className="py-3 px-4">ทะเบียนรถ</th>
                <th className="py-3 px-4">ผู้ทำรายการ / หมายเหตุ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {transactions.map((t) => (
                <tr key={t.id}>
                  <td className="py-3 px-4">
                    <span
                      className={`px-2 py-0.5 rounded-full font-bold ${
                        t.tx_type === "in" || t.tx_type === "return"
                          ? "bg-teal-50 text-teal-700"
                          : "bg-sky-50 text-[#122546]"
                      }`}
                    >
                      {t.tx_type === "in" && "รับเข้า"}
                      {t.tx_type === "return" && "คืนคลัง"}
                      {t.tx_type === "out" && "เบิกออก"}
                      {t.tx_type === "transfer" && "โอนย้าย"}
                    </span>
                  </td>
                  <td className="py-3 px-4 font-semibold text-slate-800">
                    {t.part_code} - {t.part_name}
                  </td>
                  <td className="py-3 px-4 text-center font-bold">
                    {t.qty} {t.unit}
                  </td>
                  <td className="py-3 px-4 text-slate-600">
                    {t.branch_name}
                    {t.target_branch_name ? ` → ${t.target_branch_name}` : ""}
                  </td>
                  <td className="py-3 px-4 font-mono font-bold text-[#122546]">
                    {t.license_plate || "-"}
                  </td>
                  <td className="py-3 px-4 text-slate-500">
                    {t.user_name || "-"} {t.note ? `(${t.note})` : ""}
                  </td>
                </tr>
              ))}
              {transactions.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-400">
                    ยังไม่มีประวัติความเคลื่อนไหวสต๊อก
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}