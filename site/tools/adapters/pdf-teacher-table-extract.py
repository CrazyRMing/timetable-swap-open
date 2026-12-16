#!/usr/bin/env python3
"""把「一頁一位教師」的教師課表 PDF（教師大表）抽成原始資料 JSON。

用法：python site/tools/adapters/pdf-teacher-table-extract.py <教師大表.pdf> <輸出的原始檔.json>

版面假設（常見的學校教師課表列印格式）：
  - 每頁一位教師，標頭有「XXX 老師」與「基：12 兼：3 輔：3 實：0」之類的時數統計；
  - 表格 5 欄（星期一～星期五）× N 節（節次數字在最左欄）；
  - 每格上方是課名（可能多行，最後一行可能是「兼課」「輔導」之類標記），下方細條是班號。
需要 PyMuPDF（pip install pymupdf）。輸出含教師姓名，請勿提交到公開 repo。
"""
import json
import re
import sys

sys.stdout.reconfigure(encoding="utf-8")  # Windows 主控台預設不是 UTF-8，中文訊息會變亂碼

import fitz  # PyMuPDF

DAYS = ["星期一", "星期二", "星期三", "星期四", "星期五"]
EN_DAYS = ["Mon.", "Tue.", "Wed.", "Thu.", "Fri."]
EN_ALIASES = {"Fir.": "Fri."}  # 原檔把 Fri 打成 Fir
CLASS_RE = re.compile(r"^\d{3}$")


def join_tokens(tokens):
    """相鄰兩個字都是英數時中間補空格，否則直接相接（中文課名不加空格）。"""
    out = ""
    for token in tokens:
        if out and re.search(r"[A-Za-z0-9]$", out) and re.match(r"[A-Za-z0-9]", token):
            out += " "
        out += token
    return out


def lines_of(words):
    """把一格內的字依 y 座標分行（同一行內依 x 排序後直接相接）。"""
    rows = []
    for w in sorted(words, key=lambda w: ((w[1] + w[3]) / 2, w[0])):
        yc = (w[1] + w[3]) / 2
        if rows and abs(rows[-1]["y"] - yc) <= 4:
            rows[-1]["words"].append(w)
        else:
            rows.append({"y": yc, "words": [w]})
    return [join_tokens([w[4] for w in sorted(r["words"], key=lambda w: w[0])]) for r in rows]


def parse_page(page):
    words = page.get_text("words")
    # 教師姓名：中文頁是標頭「老師」前面的字，英文頁是「Teacher」後面的字
    sorted_words = sorted(words, key=lambda w: w[0])
    teacher_word = next((w for w in words if w[4] == "老師"), None)
    english = False
    if teacher_word:
        ty = (teacher_word[1] + teacher_word[3]) / 2
        name = "".join(w[4] for w in sorted_words if abs((w[1] + w[3]) / 2 - ty) <= 5 and w[2] <= teacher_word[0] + 1)
        header_line = " ".join(w[4] for w in sorted_words if abs((w[1] + w[3]) / 2 - ty) <= 5)
    else:
        def same_line(word):
            return [x[4] for x in words if abs((x[1] + x[3]) / 2 - (word[1] + word[3]) / 2) <= 5]
        # 標題「Teacher timetable for …」也有一個 Teacher：要找後面接姓名的那個
        label = next((w for w in words if w[4] == "Teacher" and "timetable" not in same_line(w)), None)
        if not label:
            return None
        english = True
        ty = (label[1] + label[3]) / 2
        header_words = [w for w in sorted_words if abs((w[1] + w[3]) / 2 - ty) <= 5 and w[0] > label[2] - 1 and w[0] < 500]
        name = join_tokens([w[4] for w in header_words])
        header_line = " ".join(w[4] for w in sorted_words if abs((w[1] + w[3]) / 2 - ty) <= 5)
    stats = {}
    for key, mark in (("base", "基"), ("concurrent", "兼"), ("guidance", "輔"), ("actual", "實")):
        m = re.search(mark + r"：\s*(\d+)", header_line)
        stats[key] = int(m.group(1)) if m else None
    printed = re.search(r"(\d{4}/\d{1,2}/\d{1,2})", header_line)

    # 欄：星期標頭的 x 中心；列：左欄節次數字的 y 中心
    if english:
        headers = {EN_ALIASES.get(w[4], w[4]): (w[0] + w[2]) / 2 for w in words if EN_ALIASES.get(w[4], w[4]) in EN_DAYS}
        day_keys = EN_DAYS
    else:
        headers = {w[4]: (w[0] + w[2]) / 2 for w in words if w[4] in DAYS}
        day_keys = DAYS
    if len(headers) != 5:
        return {"name": name, "stats": stats, "error": "找不到完整的星期標頭", "cells": []}
    col_x = [headers[d] for d in day_keys]
    half = (col_x[1] - col_x[0]) / 2
    # 版面位置一律相對於星期欄推算（不寫死座標）：星期一欄的左緣以左是節次與時間欄。
    grid_left = col_x[0] - half
    periods = sorted(
        ((int(w[4]), (w[1] + w[3]) / 2) for w in words if w[2] <= grid_left and re.fullmatch(r"[1-9]", w[4]) and (w[3] - w[1]) > 15),
        key=lambda p: p[0],
    )
    if not periods:
        return {"name": name, "stats": stats, "error": "找不到節次", "cells": []}
    centers = [c for _, c in periods]
    row_half = (centers[1] - centers[0]) / 2  # 同一半天內相鄰兩節的距離；午休帶在列與列之間，落在範圍之外
    lows = [c - row_half for c in centers]
    highs = [c + row_half for c in centers]
    times = {}
    for w in words:
        if w[2] <= grid_left and re.fullmatch(r"\d{4}", w[4]):
            yc = (w[1] + w[3]) / 2
            for idx, (number, _) in enumerate(periods):
                if lows[idx] <= yc < highs[idx]:
                    times.setdefault(number, []).append(w[4])

    cells = []
    for pi, (number, center) in enumerate(periods):
        for di in range(5):
            x_lo, x_hi = col_x[di] - half, col_x[di] + half
            inside = [w for w in words if x_lo <= (w[0] + w[2]) / 2 < x_hi and lows[pi] <= (w[1] + w[3]) / 2 < highs[pi]]
            if not inside:
                continue
            class_tokens = [w for w in inside if CLASS_RE.match(w[4]) and (w[1] + w[3]) / 2 > center + 10]
            text_words = [w for w in inside if w not in class_tokens]
            cell_lines = lines_of(text_words)
            if not cell_lines and not class_tokens:
                continue
            cells.append({
                "day": di + 1,
                "period": number,
                "lines": cell_lines,
                "classes": [w[4] for w in sorted(class_tokens, key=lambda w: w[0])],
            })
    return {"name": name, "stats": stats, "printed": printed.group(1) if printed else "", "times": {str(k): v for k, v in times.items()}, "english": english, "cells": cells}


def main():
    pdf_path, out_path = sys.argv[1:3]
    doc = fitz.open(pdf_path)
    teachers = []
    skipped = []
    teacher_pages = []
    for index, page in enumerate(doc):
        parsed = parse_page(page)
        if parsed is None:
            skipped.append(index + 1)
        else:
            teachers.append(parsed)
            teacher_pages.append((index + 1, parsed))
    with open(out_path, "w", encoding="utf-8") as handle:
        json.dump({"pages": len(doc), "teachers": teachers, "skippedPages": skipped}, handle, ensure_ascii=False)
    errors = [t for t in teachers if t.get("error")]
    # 時數驗證：標頭「基／兼／輔／實」加起來應等於有課的格子數；對不上的頁要回頭看（只印頁碼，不印姓名）。
    mismatched = []
    for page_no, teacher in teacher_pages:
        stats = teacher.get("stats") or {}
        if all(value is None for value in stats.values()):
            continue
        if sum(value or 0 for value in stats.values()) != len(teacher["cells"]):
            mismatched.append(page_no)
    print(f"時數驗證：{len(teacher_pages) - len(mismatched)} 頁吻合，{len(mismatched)} 頁不合" + (f"（第 {'、'.join(map(str, mismatched))} 頁，請對照 PDF）" if mismatched else ""))
    print(f"完成：{len(doc)} 頁、{len(teachers)} 位教師、{sum(len(t['cells']) for t in teachers)} 個有課的格子；略過 {len(skipped)} 頁、錯誤 {len(errors)} 位")


if __name__ == "__main__":
    main()
