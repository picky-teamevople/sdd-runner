import { randomUUID } from "node:crypto";

// Windows에서 파일/폴더명에 쓸 수 없는 문자 (\ / : * ? " < > |)
const WINDOWS_UNSAFE_CHARS = /[\\/:*?"<>|]/g;

function toDateStamp(isoTimestamp: string): string {
  return isoTimestamp.slice(0, 10).replace(/-/g, ""); // "2026-07-24" -> "20260724"
}

function toSummary(idea: string, maxLength = 30): string {
  const cleaned = idea
    .trim()
    .replace(WINDOWS_UNSAFE_CHARS, "")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned.slice(0, maxLength) || "무제";
}

// 예: "[20260724 아이콘 생성 웹서비스]-a1b2c3d4"
// 대괄호 안(날짜+요약)은 폴더 목록에서 사람이 바로 알아보라고 두는 것이고, 뒤에 붙는
// 8자리는 같은 날 같은 아이디어로 여러 번 실행해도 폴더가 서로 덮어써지지 않게 막는
// 구분자다(runs/, projects/ 둘 다 이 함수로 이름을 생성한다).
export function buildRunFolderName(isoTimestamp: string, idea: string): string {
  const dateStamp = toDateStamp(isoTimestamp);
  const summary = toSummary(idea);
  const disambiguator = randomUUID().slice(0, 8);
  return `[${dateStamp} ${summary}]-${disambiguator}`;
}
