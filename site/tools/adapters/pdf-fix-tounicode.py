#!/usr/bin/env python3
"""修復「看得到中文、複製或給 AI 讀卻是亂碼」的 PDF。

用法：python site/tools/adapters/pdf-fix-tounicode.py <原始.pdf> <修復後.pdf>

原因：有些報表系統（例如 Microsoft Reporting Services 匯出的教師課表）用 Identity-H 內嵌中文字型，
卻沒附 /ToUnicode 對照表；畫面正常，但抽文字只拿到字形編號，ChatGPT、pdftotext、複製貼上都變亂碼。
判斷：`pdffonts 檔案.pdf` 的 uni 欄是 no，且 encoding 是 Identity-H。
修法：內嵌的子集字型通常還保留自己的 cmap（字元→字形），反過來就是字形→字元；把它寫成 /ToUnicode 補回去。
內嵌字型連 cmap 都沒有時無法用這招，改成把頁面轉圖片後用 OCR／看圖讀。
需要 pypdf 與 fontTools（pip install pypdf fonttools）。輸出含原檔內容（教師姓名），請勿提交到公開 repo。
"""
import io
import sys

from fontTools.ttLib import TTFont
from pypdf import PdfReader, PdfWriter
from pypdf.generic import DecodedStreamObject, NameObject


def is_basic_cjk(cp):
    return 0x4E00 <= cp <= 0x9FFF


def glyph_to_unicode(font_bytes):
    """內嵌字型的 cmap 反查：字形編號 → Unicode；同一字形對到多個字時優先取基本漢字區（避開相容漢字）。"""
    font = TTFont(io.BytesIO(font_bytes), fontNumber=0)
    cmap = font.getBestCmap() or {}
    best = {}
    for cp, name in cmap.items():
        gid = font.getGlyphID(name)
        old = best.get(gid)
        if old is None or (not is_basic_cjk(old), old) > (not is_basic_cjk(cp), cp):
            best[gid] = cp
    return best


def cid_to_gid(descendant):
    mapping = descendant.get("/CIDToGIDMap")
    if mapping is None or mapping == "/Identity":
        return None  # CID 就是字形編號
    data = mapping.get_object().get_data()
    return {i // 2: (data[i] << 8) | data[i + 1] for i in range(0, len(data) - 1, 2)}


def to_unicode_cmap(cid_map):
    """產生 /ToUnicode CMap（bfchar，每段最多 100 筆，PDF 規範上限）。"""
    items = sorted(cid_map.items())
    lines = [
        "/CIDInit /ProcSet findresource begin", "12 dict begin", "begincmap",
        "/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def",
        "/CMapName /Adobe-Identity-UCS def", "/CMapType 2 def",
        "1 begincodespacerange", "<0000> <FFFF>", "endcodespacerange",
    ]
    for start in range(0, len(items), 100):
        chunk = items[start:start + 100]
        lines.append(f"{len(chunk)} beginbfchar")
        for cid, cp in chunk:
            utf16 = chr(cp).encode("utf-16-be").hex().upper()
            lines.append(f"<{cid:04X}> <{utf16}>")
        lines.append("endbfchar")
    lines += ["endcmap", "CMapName currentdict /CMap defineresource pop", "end", "end"]
    stream = DecodedStreamObject()
    stream.set_data("\n".join(lines).encode("ascii"))
    return stream


def fix_font(font, writer, stats):
    if font.get("/Subtype") != "/Type0" or "/ToUnicode" in font:
        return
    if font.get("/Encoding") not in ("/Identity-H", "/Identity-V"):
        stats["skipped"].add(str(font.get("/BaseFont")))
        return
    descendant = font["/DescendantFonts"][0].get_object()
    descriptor = descendant.get("/FontDescriptor")
    descriptor = descriptor.get_object() if descriptor else {}
    file_ref = descriptor.get("/FontFile2") or descriptor.get("/FontFile3")
    if file_ref is None:
        stats["skipped"].add(str(font.get("/BaseFont")))
        return
    try:
        g2u = glyph_to_unicode(file_ref.get_object().get_data())
    except Exception:  # 不是 TrueType/OpenType、或字型壞掉
        stats["skipped"].add(str(font.get("/BaseFont")))
        return
    if not g2u:
        stats["skipped"].add(str(font.get("/BaseFont")))
        return
    c2g = cid_to_gid(descendant)
    if c2g is None:
        cid_map = g2u
    else:
        cid_map = {cid: g2u[gid] for cid, gid in c2g.items() if gid in g2u}
    font[NameObject("/ToUnicode")] = writer._add_object(to_unicode_cmap(cid_map))
    stats["fixed"].add(str(font.get("/BaseFont")))


def walk_resources(resources, writer, stats, seen):
    if not resources:
        return
    resources = resources.get_object()
    for ref in (resources.get("/Font") or {}).values():
        key = getattr(ref, "idnum", id(ref))
        if key in seen:
            continue
        seen.add(key)
        fix_font(ref.get_object(), writer, stats)
    for ref in (resources.get("/XObject") or {}).values():
        xobj = ref.get_object()
        key = getattr(ref, "idnum", id(ref))
        if xobj.get("/Subtype") == "/Form" and key not in seen:
            seen.add(key)
            walk_resources(xobj.get("/Resources"), writer, stats, seen)


def main():
    if len(sys.argv) != 3:
        print(__doc__)
        sys.exit(2)
    src, dst = sys.argv[1:3]
    writer = PdfWriter(clone_from=PdfReader(src))
    stats = {"fixed": set(), "skipped": set()}
    seen = set()
    for page in writer.pages:
        walk_resources(page.get("/Resources"), writer, stats, seen)
    with open(dst, "wb") as handle:
        writer.write(handle)
    print(f"已補上 ToUnicode 的字型：{len(stats['fixed'])} 個 {sorted(stats['fixed'])}")
    if stats["skipped"]:
        print(f"無法自動修復（請改用 OCR／看圖）：{sorted(stats['skipped'])}")
    print(f"輸出：{dst}")


if __name__ == "__main__":
    main()
