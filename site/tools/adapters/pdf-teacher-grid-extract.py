#!/usr/bin/env python3
"""把「一頁多位教師」的教師課表 PDF 抽成原始資料 JSON（格式同 pdf-teacher-table-extract.py，可直接接 teacher-table-raw-to-schedule.mjs）。

用法：python site/tools/adapters/pdf-teacher-grid-extract.py <教師課表.pdf> <輸出的原始檔.json> [給人／AI 讀的 .md]

版面假設（例如 Microsoft Reporting Services 印的「教師課表」：每頁 2 欄 × 4 列共 8 位教師）：
  - 每位教師一塊：標頭一行「教師編號 姓名 角色（101導師／專任）　基 9 兼 8 輔 0」，下面是 5 欄（星期一～星期五）× N 節的表格；
  - 節次數字在每塊表格的最左欄；每格是「科目 班號」，班號三碼數字（101）才是班級，
    其他代碼（本土1、校必1、ep23、c06）是跑班／分組代碼，保留在課名裡、不進班級課表；
  - 格子太窄時文字會折到第二行並被裁掉一半（例：「本土 本土」＋「1」），依上緣歸格後接回同一格。
文字是亂碼（pdffonts 的 uni 欄是 no）時，先用 pdf-fix-tounicode.py 修復再跑本程式。
需要 PyMuPDF（pip install pymupdf）。輸出含教師姓名，請勿提交到公開 repo。
"""
import json
import re
import sys

import fitz  # PyMuPDF

DAYS = ["星期一", "星期二", "星期三", "星期四", "星期五"]
CLASS_RE = re.compile(r"^\d{3}$")
STAT_MARKS = {"base": "基", "reduced": "減", "concurrent": "兼", "guidance": "輔", "actual": "實"}


def parse_header(header):
    """「101 姓名 101導師　基 9 兼 8 輔 0」「622 姓名 專任 基16 減4 兼0 輔0」「941 Amy Chen 兼課 基 0 兼 5 輔 0」。"""
    stats = {}
    for key, mark in STAT_MARKS.items():
        m = re.search(mark + r"[：:]?\s*(-?\d+)", header)
        stats[key] = int(m.group(1)) if m else None
    pre = re.split(r"\s基[：:]?\s*-?\d", header)[0].split()
    if stats["base"] is None or len(pre) < 2:
        return {"number": "", "name": header, "role": ""}, stats
    if len(pre) == 2:
        return {"number": pre[0], "name": pre[1], "role": ""}, stats
    return {"number": pre[0], "name": " ".join(pre[1:-1]), "role": pre[-1]}, stats


def join_tokens(tokens):
    """相鄰兩段都是英數時中間補空格，否則直接相接。"""
    out = ""
    for token in tokens:
        if out and re.search(r"[A-Za-z0-9]$", out) and re.match(r"[A-Za-z0-9]", token):
            out += " "
        out += token
    return out


def spans_of(page):
    seen = set()
    spans = []
    for block in page.get_text("dict")["blocks"]:
        for line in block.get("lines", []):
            for s in line["spans"]:
                text = s["text"].replace("　", " ").strip()
                key = (text, round(s["bbox"][0]), round(s["bbox"][1]))
                if text and key not in seen:  # 假粗體會把同一段字畫兩次
                    seen.add(key)
                    x0, y0, x1, y1 = s["bbox"]
                    spans.append({"text": text, "x0": x0, "y0": y0, "x1": x1, "y1": y1, "xc": (x0 + x1) / 2, "yc": (y0 + y1) / 2})
    return spans


def parse_cell(text):
    """「國文 101」→ 課名「國文」、班號 101；「進選 ep23」不是班號，整段當課名（跑班）。"""
    head, _, tail = text.rpartition(" ")
    codes = re.split(r"[,、/]", tail) if head else []
    if codes and all(CLASS_RE.match(c) for c in codes):
        return [head], codes
    return [text], []


def parse_page(page):
    spans = spans_of(page)
    mondays = sorted((s for s in spans if s["text"] == DAYS[0]), key=lambda s: (s["x0"], s["y0"]))
    teachers = []
    for mon in mondays:
        # 同一行、在星期一右邊最近的星期二～五
        cols = [mon]
        for day in DAYS[1:]:
            nxt = min((s for s in spans if s["text"] == day and abs(s["yc"] - mon["yc"]) < 3 and s["x0"] > cols[-1]["x0"]), key=lambda s: s["x0"], default=None)
            if not nxt:
                break
            cols.append(nxt)
        if len(cols) != 5:
            teachers.append({"name": "", "error": f"第 {page.number + 1} 頁找不到完整的星期標頭", "cells": []})
            continue
        col_x = [c["xc"] for c in cols]
        half = (col_x[1] - col_x[0]) / 2
        left, right = mon["x0"] - 40, col_x[-1] + half
        # 本塊的下界：同一欄下一塊的星期一
        below = [m["y0"] for m in mondays if m is not mon and abs(m["x0"] - mon["x0"]) < 5 and m["y0"] > mon["y0"]]
        bottom = min(below) if below else page.rect.height
        numbers = sorted(
            (s for s in spans if re.fullmatch(r"\d{1,2}", s["text"]) and left <= s["x0"] and s["x1"] <= mon["x0"] + 1 and mon["y1"] < s["y0"] < bottom),
            key=lambda s: s["y0"],
        )
        # 只取從 1 開始連續遞增的節次，避免下一塊的標頭數字混入
        periods = []
        for s in numbers:
            if int(s["text"]) == len(periods) + 1:
                periods.append(s)
        if not periods:
            teachers.append({"name": "", "error": f"第 {page.number + 1} 頁找不到節次", "cells": []})
            continue
        row_h = periods[1]["y0"] - periods[0]["y0"] if len(periods) > 1 else 16
        tops = [p["y0"] - 2 for p in periods] + [periods[-1]["y0"] - 2 + row_h]

        # 標頭：星期一上方、同一塊左右範圍內最靠近的一行
        above = [s for s in spans if s["y1"] <= mon["y0"] + 1 and left <= s["x0"] < right]
        header = ""
        if above:
            hy = max(s["yc"] for s in above)
            header = " ".join(s["text"] for s in sorted((s for s in above if abs(s["yc"] - hy) < 3), key=lambda s: s["x0"]))
        info, stats = parse_header(header)

        cells = []
        for pi, period in enumerate(periods):
            for di in range(5):
                inside = sorted(
                    (s for s in spans if col_x[di] - half <= s["xc"] < col_x[di] + half and tops[pi] <= s["y0"] < tops[pi + 1] and s["x0"] > mon["x0"] - 10),
                    key=lambda s: (round(s["y0"]), s["x0"]),
                )
                if not inside:
                    continue
                lines, classes = parse_cell(join_tokens([s["text"] for s in inside]))
                cells.append({"day": di + 1, "period": int(period["text"]), "lines": lines, "classes": classes})
        teachers.append({
            **info,
            "stats": stats,
            "periods": [int(p["text"]) for p in periods],
            "page": page.number + 1,
            "cells": cells,
        })
    # 閱讀順序：先上後下、同列先左後右
    return sorted(teachers, key=lambda t: t.get("number", ""))


def to_markdown(teachers):
    out = ["# 教師課表（由 PDF 抽出，格子內是「科目 班號／代碼」）", ""]
    for t in teachers:
        s = t.get("stats", {})
        out += [f"## {t.get('number', '')} {t['name']} {t.get('role', '')}　" + " ".join(f"{mark} {s[key]}" for key, mark in STAT_MARKS.items() if s.get(key) is not None), "",
                "| 節 | " + " | ".join(DAYS) + " |", "|---|" + "---|" * 5]
        grid = {(c["day"], c["period"]): " ".join(c["lines"] + c["classes"]) for c in t["cells"]}
        for p in t.get("periods", []):
            out.append(f"| {p} | " + " | ".join(grid.get((d, p), "") for d in range(1, 6)) + " |")
        out.append("")
    return "\n".join(out)


def main():
    if len(sys.argv) not in (3, 4):
        print(__doc__)
        sys.exit(2)
    doc = fitz.open(sys.argv[1])
    teachers = []
    for page in doc:
        teachers += parse_page(page)
    with open(sys.argv[2], "w", encoding="utf-8") as handle:
        json.dump({"pages": len(doc), "teachers": teachers, "skippedPages": []}, handle, ensure_ascii=False)
    if len(sys.argv) == 4:
        with open(sys.argv[3], "w", encoding="utf-8") as handle:
            handle.write(to_markdown(teachers))
    errors = [t for t in teachers if t.get("error")]
    unparsed = [t for t in teachers if not t.get("error") and t["stats"]["base"] is None]
    print(f"完成：{len(doc)} 頁、{len(teachers)} 位教師、{sum(len(t['cells']) for t in teachers)} 個有課的格子；錯誤 {len(errors)} 位；標頭沒認出時數 {len(unparsed)} 位")
    for t in errors + unparsed:
        print(f"  請檢查：第 {t.get('page', '?')} 頁 {t.get('number', '')} {t.get('error', '標頭格式不符')}")
    # 時數核對（僅供人工抽查）：各校計算方式不同（團體活動常不計、行政減授會讓兼課變負數），差很多的才值得看
    far = [t for t in teachers if not t.get("error") and t["stats"]["base"] is not None
           and abs(sum(t["stats"][k] or 0 for k in ("base", "concurrent", "guidance")) - (t["stats"]["reduced"] or 0) - len(t["cells"])) > 2]
    print(f"基＋兼＋輔 與格子數相差超過 2 的教師 {len(far)} 位（請對照 PDF 抽查）：" + "、".join(f"p{t['page']}#{t['number']}" for t in far))

if __name__ == "__main__":
    main()
