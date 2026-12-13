"""Receipts and statements (CSV / PDF). Every figure comes from the ledger and transactions table."""
import csv
import io
from datetime import date, datetime, time, timedelta, timezone

from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

from .notify import naira

LAGOS = timezone(timedelta(hours=1))  # statements are cut on Nigerian calendar days
TYPE_LABEL = {"SALARY_IN": "Salary received", "WALLET_ALLOCATION": "Wallet allocation",
              "BENEFICIARY_TRANSFER": "Beneficiary transfer", "WALLET_TO_SALARY": "Wallet to salary account",
              "FEE": "Fee", "REVERSAL": "Reversal / refund"}
GREEN = colors.HexColor("#0b5d4b")


def _fmt_dt(d: datetime) -> str:
    return d.astimezone(LAGOS).strftime("%d %b %Y, %H:%M")


def period_bounds(start: date, end: date) -> tuple[datetime, datetime]:
    return datetime.combine(start, time.min, LAGOS), datetime.combine(end + timedelta(days=1), time.min, LAGOS)


def statement_data(conn, user_id, salary_account_id, start: date, end: date) -> dict:
    lo, hi = period_bounds(start, end)

    def bal(at):
        return conn.execute("SELECT COALESCE(SUM(amount_minor),0)::bigint AS b FROM ledger_entries WHERE account_id=%s AND created_at < %s",
                            (salary_account_id, at)).fetchone()["b"] if salary_account_id else 0

    lines = conn.execute(
        """SELECT t.reference, t.type, t.status, t.description, t.created_at, t.amount_minor,
                  COALESCE((SELECT SUM(e.amount_minor) FROM ledger_entries e WHERE e.transaction_id = t.id AND e.account_id = %s), 0)::bigint AS salary_effect
           FROM transactions t WHERE t.user_id = %s AND t.created_at >= %s AND t.created_at < %s ORDER BY t.created_at""",
        (salary_account_id, user_id, lo, hi)).fetchall()
    opening, closing = bal(lo), bal(hi)
    money_in = sum(r["salary_effect"] for r in lines if r["salary_effect"] > 0)
    money_out = -sum(r["salary_effect"] for r in lines if r["salary_effect"] < 0)
    assert opening + money_in - money_out == closing, "statement does not reconcile with the ledger"
    return {"start": start, "end": end, "opening_minor": opening, "closing_minor": closing,
            "money_in_minor": money_in, "money_out_minor": money_out, "lines": lines}


def amt(minor: int) -> str:
    """Plain decimal for CSV, integer maths only."""
    return ("-" if minor < 0 else "") + f"{abs(minor) // 100}.{abs(minor) % 100:02d}"


def statement_csv(data: dict) -> str:
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(["PaySplit salary account statement", f"{data['start']} to {data['end']}"])
    writer.writerow(["Opening balance (NGN)", amt(data['opening_minor'])])
    writer.writerow([])
    writer.writerow(["Date", "Reference", "Type", "Description", "Status", "Amount (NGN)", "Salary account effect (NGN)"])
    for r in data["lines"]:
        writer.writerow([_fmt_dt(r["created_at"]), r["reference"], TYPE_LABEL.get(r["type"], r["type"]), r["description"] or "",
                    r["status"], amt(r["amount_minor"]), amt(r["salary_effect"])])
    writer.writerow([])
    for label, k in (("Money in", "money_in_minor"), ("Money out", "money_out_minor"), ("Closing balance", "closing_minor")):
        writer.writerow([f"{label} (NGN)", amt(data[k])])
    return buf.getvalue()


def _pdf(build) -> bytes:
    buf = io.BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=A4, leftMargin=18 * mm, rightMargin=18 * mm, topMargin=16 * mm, bottomMargin=16 * mm,
                            title="PaySplit", author="PaySplit")
    styles = getSampleStyleSheet()
    doc.build(build(styles))
    return buf.getvalue()


def _table(rows, widths, header=True):
    table = Table(rows, colWidths=widths, repeatRows=1 if header else 0)
    style = [("FONTSIZE", (0, 0), (-1, -1), 8.5), ("VALIGN", (0, 0), (-1, -1), "TOP"),
             ("LINEBELOW", (0, 0), (-1, -1), 0.25, colors.HexColor("#dddddd"))]
    if header:
        style += [("BACKGROUND", (0, 0), (-1, 0), GREEN), ("TEXTCOLOR", (0, 0), (-1, 0), colors.white)]
    table.setStyle(TableStyle(style))
    return table


def statement_pdf(data: dict, owner: str, account: dict | None) -> bytes:
    def build(s):
        story = [Paragraph("<font color='#0b5d4b'><b>PaySplit</b></font> — Salary account statement", s["Title"]),
                 Paragraph(f"{owner}<br/>{account['bank_name']} · {account['account_number']}" if account else owner, s["Normal"]),
                 Paragraph(f"Period: {data['start']:%d %b %Y} – {data['end']:%d %b %Y} (Africa/Lagos)", s["Normal"]),
                 Spacer(1, 6 * mm),
                 _table([["Opening balance", naira(data["opening_minor"])], ["Money in", naira(data["money_in_minor"])],
                         ["Money out", naira(data["money_out_minor"])], ["Closing balance", naira(data["closing_minor"])]],
                        [60 * mm, 50 * mm], header=False),
                 Spacer(1, 6 * mm)]
        rows = [["Date", "Reference", "Type", "Status", "Amount", "Salary effect"]]
        rows += [[_fmt_dt(r["created_at"]), r["reference"], TYPE_LABEL.get(r["type"], r["type"]), r["status"],
                  naira(r["amount_minor"]), naira(r["salary_effect"])] for r in data["lines"]]
        if len(rows) == 1:
            rows.append(["No transactions in this period", "", "", "", "", ""])
        story.append(_table(rows, [30 * mm, 32 * mm, 36 * mm, 20 * mm, 28 * mm, 28 * mm]))
        story.append(Spacer(1, 4 * mm))
        story.append(Paragraph("Amounts in Nigerian naira. Wallet allocations and transfers are shown with their effect on the "
                               "salary account. Generated from PaySplit's ledger; test-mode data.", s["Italic"]))
        return story
    return _pdf(build)


def receipt_pdf(t: dict, owner: str) -> bytes:
    def build(s):
        rows = [["Reference", t["reference"]], ["Type", TYPE_LABEL.get(t["type"], t["type"])], ["Status", t["status"]],
                ["Amount", naira(t["amount_minor"])], ["Fee", naira(t.get("fee_minor") or 0)],
                ["Date", _fmt_dt(t["created_at"])], ["From", t["source_label"]], ["To", t["destination_label"]]]
        if t.get("narration"):
            rows.append(["Narration", t["narration"]])
        if t.get("provider_ref"):
            rows.append(["Provider reference", t["provider_ref"]])
        return [Paragraph("<font color='#0b5d4b'><b>PaySplit</b></font> — Transaction receipt", s["Title"]),
                Paragraph(f"Issued to {owner}", s["Normal"]), Spacer(1, 6 * mm),
                _table(rows, [45 * mm, 110 * mm], header=False), Spacer(1, 6 * mm),
                Paragraph("This receipt reflects PaySplit's record of the transaction at the time it was generated. "
                          "Test-mode transaction: no real money moved.", s["Italic"])]
    return _pdf(build)
