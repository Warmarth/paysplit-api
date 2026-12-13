import calendar
import re
from datetime import date

SUPPORTED_COUNTRIES = {"NG", "GH", "KE", "ZA", "UG", "TZ", "US", "GB", "CA"}
E164 = re.compile(r"^\+[1-9]\d{7,14}$")
NG_MOBILE = re.compile(r"^\+234[789]\d{9}$")


def normalize_phone(country: str, phone: str) -> str:
    """Returns E.164 or raises ValueError with a user-facing message."""
    raw = re.sub(r"[\s\-()]", "", phone)
    if country == "NG":
        if re.fullmatch(r"0[789]\d{9}", raw):
            raw = "+234" + raw[1:]
        elif re.fullmatch(r"234[789]\d{9}", raw):
            raw = "+" + raw
        if not NG_MOBILE.fullmatch(raw):
            raise ValueError("Enter a valid Nigerian mobile number, e.g. 0803 123 4567")
        return raw
    if not E164.fullmatch(raw):
        raise ValueError("Enter the phone number in international format, e.g. +14155550123")
    return raw


def next_expected_salary_date(day: int | None, today: date | None = None) -> date | None:
    """Day-of-month clamped to the month's length (31 -> Feb 28/29). Today counts."""
    if not day:
        return None
    today = today or date.today()

    def clamp(y: int, m: int) -> date:
        return date(y, m, min(day, calendar.monthrange(y, m)[1]))

    candidate = clamp(today.year, today.month)
    if candidate < today:
        y, m = (today.year + 1, 1) if today.month == 12 else (today.year, today.month + 1)
        candidate = clamp(y, m)
    return candidate
