// 科目規則表自我檢查：讀 public/school-config.js 的 subjectRules，確認課名歸類與領域。
import assert from "node:assert/strict";
import { SCHOOL_CONFIG } from "../public/school-config.js";

const rules = SCHOOL_CONFIG.subjectRules;
const classify = (course) => rules.find(([, , pattern]) => pattern.test(course))?.slice(0, 2).join("/") ?? "";

const expected = {
  化學: "化學/自然", "選修化學：物質與能量": "化學/自然", "物理-探究A": "物理/自然", 選修生物: "生物/自然", 地科: "地球科學/自然",
  科學探索講堂: "自然/自然", 英語聽講: "英文/英文", 日語會話: "日語/日語", 國文: "國文/國文", 國語文: "國文/國文", 閱讀真奇妙: "國文/國文",
  數學甲: "數學/數學", 歷史與生活: "歷史/社會", 空間資訊科技: "地理/社會", "探究與實作：公共議題與社會探究": "公民/社會",
  現代社會與經濟: "公民/社會", 體育: "體育/健體", 健康與護理: "健康/健體", 美術: "美術/藝術", 表演藝術: "表演藝術/藝術",
  資訊科技: "資訊/科技", 生活科技: "生活科技/科技", 會計學: "會計/商業", 經濟學: "經濟/商業", 商業概論: "商管/商業",
  客語文4班: "本土語/本土語", 童軍: "童軍/綜合", 輔導: "輔導/綜合",
  // 跨科課程不歸類，交由教師主科判定
  班會: "", 社團: "", 彈性課程1: "", 專題實作: "", 職業教育2A: "",
};
for (const [course, want] of Object.entries(expected)) assert.equal(classify(course), want, `${course} 應為 ${want || "未分類"}`);
console.log(`assert-subject-rules ok (${Object.keys(expected).length} 項)`);
