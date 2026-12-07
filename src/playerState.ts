/**
 * playerState.ts — 玩家签名（姓名）的全局状态
 * ============================================================
 * ContractScene 里玩家签名后保存，医院身份验证页面读取显示。
 * 用 sessionStorage 持久化，刷新页面后仍然保留。
 */
const STORAGE_KEY = "life-puzzle-player-name";
let playerName = "";

try {
  playerName = sessionStorage.getItem(STORAGE_KEY) ?? "";
} catch {
  playerName = "";
}

export function getPlayerName(): string {
  return playerName;
}

export function setPlayerName(name: string): void {
  playerName = name.trim();
  try {
    sessionStorage.setItem(STORAGE_KEY, playerName);
  } catch {
    /* 隐私模式下忽略存储失败 */
  }
}
