#!/usr/bin/env python3
"""pdf-teacher-grid-extract.py 的標頭與格子解析自我檢查（不需要 PDF）。用法：python site/tools/assert-pdf-grid-parse.py"""
import importlib.util
import pathlib
import sys
import types

sys.modules.setdefault("fitz", types.ModuleType("fitz"))  # 只測純文字解析，不需要真的裝 PyMuPDF
path = pathlib.Path(__file__).parent / "adapters" / "pdf-teacher-grid-extract.py"
spec = importlib.util.spec_from_file_location("grid", path)
grid = importlib.util.module_from_spec(spec)
spec.loader.exec_module(grid)

info, stats = grid.parse_header("101 王小明 101導師 基 9 兼 8 輔 0")
assert info == {"number": "101", "name": "王小明", "role": "101導師"}, info
assert (stats["base"], stats["concurrent"], stats["guidance"], stats["reduced"]) == (9, 8, 0, None), stats

info, stats = grid.parse_header("622 林大同 專任 基16 減4 兼0 輔0")
assert info["name"] == "林大同" and info["role"] == "專任" and stats["reduced"] == 4 and stats["base"] == 16, (info, stats)

info, stats = grid.parse_header("684 陳美麗 專任 基 16 兼 -4 輔 0")
assert stats["concurrent"] == -4, stats

info, stats = grid.parse_header("941 Amy Chen 兼課 基 0 兼 5 輔 0")
assert info == {"number": "941", "name": "Amy Chen", "role": "兼課"}, info

assert grid.parse_cell("國文 101") == (["國文"], ["101"])
assert grid.parse_cell("本土 本土1") == (["本土 本土1"], [])  # 分組代碼：跑班，不進班級課表
assert grid.parse_cell("進選 ep23") == (["進選 ep23"], [])
assert grid.parse_cell("音122:222") == (["音122:222"], [])  # 合班寫法保留原文
assert grid.parse_cell("團一 101") == (["團一"], ["101"])
assert grid.join_tokens(["本土 本土", "1"]) == "本土 本土1"  # 折行被裁掉的第二行接回去
print("pdf grid parse ok")
