import json
import os
import shutil

import eel

# Where the pharmacy data lives: C:\Users\<you>\AppData\Roaming\PharmacyManager\data.json
APP_DIR = os.path.join(os.environ.get("APPDATA") or os.path.expanduser("~"), "PharmacyManager")
DATA_FILE = os.path.join(APP_DIR, "data.json")
BACKUP_FILE = os.path.join(APP_DIR, "data.backup.json")

eel.init("web")


def _read_valid(path):
    """Return the file's text if it exists and is valid JSON, else None."""
    try:
        with open(path, encoding="utf-8") as f:
            text = f.read()
        json.loads(text)
        return text
    except Exception:
        return None


@eel.expose
def load_data():
    return _read_valid(DATA_FILE) or _read_valid(BACKUP_FILE)


@eel.expose
def save_data(text):
    try:
        json.loads(text)                       # never write garbage
        os.makedirs(APP_DIR, exist_ok=True)
        tmp = DATA_FILE + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            f.write(text)
        if _read_valid(DATA_FILE):             # keep the last good copy as a backup
            shutil.copy2(DATA_FILE, BACKUP_FILE)
        os.replace(tmp, DATA_FILE)             # atomic swap
        return True
    except Exception:
        return False


@eel.expose
def read_product_sheet(file_name, b64):
    """Read the first sheet of an .xlsx or a .csv file. Returns {"rows": [[...], ...]} or {"error": "..."}."""
    import base64
    import csv
    import datetime
    import io

    def cell(v):
        if v is None:
            return ""
        if isinstance(v, (datetime.datetime, datetime.date)):
            return v.strftime("%Y-%m-%d")
        if isinstance(v, bool):
            return str(v)
        if isinstance(v, (int, float, str)):
            return v
        return str(v)

    name = (file_name or "").lower()
    try:
        raw = base64.b64decode(b64)
        if name.endswith(".csv"):
            text = raw.decode("utf-8-sig", errors="replace")
            rows = [list(r) for r in csv.reader(io.StringIO(text))]
        elif name.endswith((".xlsx", ".xlsm")):
            import openpyxl
            wb = openpyxl.load_workbook(io.BytesIO(raw), read_only=True, data_only=True)
            ws = wb.worksheets[0]
            rows = [[cell(v) for v in r] for r in ws.iter_rows(values_only=True)]
            wb.close()
        else:
            return {"error": "Please choose an .xlsx or .csv file."}
    except Exception:
        return {"error": "Could not read this file. Close it in Excel if it is open, then try again."}
    if len(rows) > 5000:
        return {"error": "This file has more than 5000 rows. Split it into smaller files."}
    return {"rows": rows}

def _http_get(url, accept="*/*", limit=5 * 1024 * 1024):
    """GET a URL and return (content_type, body_bytes). Raises on network errors."""
    import urllib.request
    req = urllib.request.Request(url, headers={"User-Agent": "PharmacyManager/1.0", "Accept": accept})
    with urllib.request.urlopen(req, timeout=15) as resp:
        return resp.headers.get("Content-Type", ""), resp.read(limit + 1)


@eel.expose
def read_google_sheet(url):
    """Read the first tab of a Google Sheet that is shared as 'Anyone with the link can view'."""
    import csv
    import io
    import re
    import urllib.parse

    m = re.search(r"/spreadsheets/d/([A-Za-z0-9_-]+)", url or "")
    if not m:
        return {"error": "Paste the full Google Sheets link (it contains /spreadsheets/d/)."}
    query = {"format": "csv"}
    gid = re.search(r"[#?&]gid=(\d+)", url)
    if gid:
        query["gid"] = gid.group(1)
    export = "https://docs.google.com/spreadsheets/d/%s/export?%s" % (m.group(1), urllib.parse.urlencode(query))
    try:
        ctype, body = _http_get(export, accept="text/csv")
    except Exception:
        return {"error": "Could not reach Google Sheets. Check the internet connection."}
    if len(body) > 5 * 1024 * 1024:
        return {"error": "This sheet is too large (over 5 MB). Split it into smaller sheets."}
    if "text/html" in ctype or body[:200].lower().lstrip().startswith(b"<!doctype html") or b"<html" in body[:500].lower():
        return {"error": "This sheet is private. In Google Sheets choose Share, then 'Anyone with the link' as Viewer."}
    text = body.decode("utf-8-sig", errors="replace")
    rows = [list(r) for r in csv.reader(io.StringIO(text))]
    if len(rows) > 5000:
        return {"error": "This sheet has more than 5000 rows. Split it into smaller sheets."}
    return {"rows": rows}


_DOSE_FORM_WORDS = ("oral", "tablet", "capsule", "injection", "injectable", "solution", "syrup",
                    "suspension", "cream", "ointment", "gel", "drops", "inhaler", "powder", "sachet", "topical")


def _ingredient_from_name(name):
    """
    'Paracetamol 500 MG Oral Tablet' -> 'Paracetamol'
    'acetaminophen 21.7 MG/ML / dextromethorphan hydrobromide 1 MG/ML Oral Solution'
        -> 'acetaminophen + dextromethorphan hydrobromide'
    """
    import re
    # cut off the dose form, e.g. " Oral Solution"
    m = re.search(r"\s(?:" + "|".join(_DOSE_FORM_WORDS) + r")\b", name, re.I)
    base = name[:m.start()] if m else name
    parts = []
    for seg in re.split(r"\s+/\s+", base):
        # remove the strength, e.g. " 21.7 MG/ML" or " 500 MG"
        seg = re.sub(r"\s*[\d.,]+\s*(?:mg|mcg|g|ml|%|unt|meq|iu)(?:/\w+)?\b", "", seg, flags=re.I).strip()
        if seg and seg not in parts:
            parts.append(seg)
    return " + ".join(parts)


def _form_from_name(name):
    """Dosage form only, e.g. 'Tablet' or 'Syrup'. The strength is shown in the results list instead."""
    lower = name.lower()
    for word, label in (("tablet", "Tablet"), ("capsule", "Capsule"), ("oral solution", "Syrup"),
                        ("syrup", "Syrup"), ("suspension", "Suspension"), ("injectable", "Injection"),
                        ("injection", "Injection"), ("cream", "Cream"), ("ointment", "Ointment"),
                        ("gel", "Gel"), ("drops", "Drops"), ("inhaler", "Inhaler"),
                        ("powder", "Powder"), ("sachet", "Sachet")):
        if word in lower:
            return label
    return ""


@eel.expose
def search_medicine_online(term):
    """Look up a medicine name in RxNorm (US National Library of Medicine, free, no key)."""
    import json
    import urllib.parse

    term = (term or "").strip()[:80]
    if len(term) < 2:
        return {"error": "Type at least 2 letters."}
    try:
        _, body = _http_get("https://rxnav.nlm.nih.gov/REST/drugs.json?" + urllib.parse.urlencode({"name": term}),
                            accept="application/json", limit=2 * 1024 * 1024)
        data = json.loads(body.decode("utf-8", errors="replace"))
    except Exception:
        return {"error": "Online search is not available. Check the internet connection."}
    found = {}
    for group in ((data or {}).get("drugGroup") or {}).get("conceptGroup") or []:
        generic_group = group.get("tty") in ("SCD", "SCDC", "SCDG", "IN", "PIN")
        for prop in group.get("conceptProperties") or []:
            n = (prop.get("name") or "").strip()
            if n and (n not in found or generic_group):
                found[n] = generic_group
    # generic entries first; brand-name entries leave the generic field blank
    ordered = sorted(found.items(), key=lambda kv: (not kv[1], len(kv[0])))
    results = [{"name": n,
                "generic": _ingredient_from_name(n) if is_generic else "",
                "form": _form_from_name(n)} for n, is_generic in ordered[:10]]
    return {"results": results, "source": "RxNorm, US National Library of Medicine"}


@eel.expose
def open_web_search(term):
    """Open a Google search for a medicine in the default browser (useful for Bangladeshi brand names and prices)."""
    import urllib.parse
    import webbrowser
    term = (term or "").strip()[:80]
    if len(term) < 2:
        return False
    webbrowser.open("https://www.google.com/search?q=" + urllib.parse.quote(term + " medicine Bangladesh price"))
    return True

if __name__ == "__main__":
    try:
        eel.start("index.html", size=(1200, 800), port=0)
    except EnvironmentError:
        eel.start("index.html", size=(1200, 800), port=0, mode="edge")
