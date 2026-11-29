// Подставляет реальные адреса и ссылки devnet в отчёты недель 8–15 и README.
// Данные берутся из deployed/devnet.json (его заполняют скрипты недель 8–13).
// Запуск: npm run fill
import fs from "fs";
import path from "path";
import { PublicKey } from "@solana/web3.js";
import { userCardPda, vaultPdas } from "./pda";

const ROOT = path.resolve(__dirname, "..");
const d: any = JSON.parse(fs.readFileSync(path.join(ROOT, "deployed/devnet.json"), "utf8"));
const txs: Record<string, string> = d.txs ?? {};
const DEC = 10 ** (d.tokenDecimals ?? 6);

const short = (s: string) => `${s.slice(0, 6)}…${s.slice(-4)}`;
const addr = (a?: string) =>
  a ? `[\`${short(a)}\`](https://explorer.solana.com/address/${a}?cluster=devnet)` : undefined;
const tx = (url?: string) => (url ? `[${short(url.split("/tx/")[1].split("?")[0])}](${url})` : undefined);
const txKeys = (prefix: string, not?: string) =>
  Object.keys(txs).filter((k) => k.startsWith(prefix) && (!not || !k.startsWith(not)));
const firstTx = (prefix: string, not?: string) => tx(txs[txKeys(prefix, not)[0]]);
const lastTx = (prefix: string) => {
  const k = txKeys(prefix);
  return tx(txs[k[k.length - 1]]);
};
const amt = (raw?: string | number) => (raw === undefined ? "?" : (Number(raw) / DEC).toLocaleString("ru-RU"));
const range = (p: any) =>
  p ? `${Number(p.lowPrice).toFixed(4)} – ${Number(p.highPrice).toFixed(4)} tokenB за 1 tokenA (ticks ${p.tickLower} … ${p.tickUpper})` : undefined;

const programId = d.programId ? new PublicKey(d.programId) : null;
const w8Base = d.legacyBaseMint ?? d.baseMint;
const w8 = programId && w8Base ? vaultPdas(programId, new PublicKey(w8Base)) : null;
const firstClosed = d.closedPositions?.[0];

const values: Record<string, string | undefined> = {
  program: addr(d.programId),
  w8_vault: addr(w8?.vault.toBase58()),
  w8_authority: addr(w8?.vaultAuthority.toBase58()),
  w8_share_mint: addr(w8?.shareMint.toBase58()),
  w8_base_vault: addr(w8?.baseVault.toBase58()),
  w8_card: w8 && d.admin ? addr(userCardPda(programId!, w8.vault, new PublicKey(d.admin)).toBase58()) : undefined,
  tx_initialize_vault: tx(txs.initialize_vault),
  tx_open_user_card: firstTx("open_user_card"),
  tx_deposit: firstTx("deposit_", "deposit_pool_token"),
  tx_withdraw: firstTx("withdraw_"),
  tokenA: addr(d.tokenA),
  tokenB: addr(d.tokenB),
  pool: addr(d.pool),
  manual_nft: addr(d.manualPosition?.nftMint),
  tx_create_pool: tx(txs.create_pool),
  tx_manual_position: tx(txs.manual_open_position),
  pool_price: d.poolPrice !== undefined ? Number(d.poolPrice).toFixed(6) : undefined,
  manual_range: d.manualPosition ? `${range(d.manualPosition)}, то есть ±10%` : undefined,
  tx_init_strategy: tx(txs.init_strategy),
  quote_vault: addr(d.quoteVault),
  tx_swap_ok: firstTx("swap_base_to_quote"),
  tx_swap_fail: tx(txs.swap_rejected_slippage),
  swap_price_change: d.firstSwap
    ? `${Number(d.firstSwap.priceBefore).toFixed(6)} → ${Number(d.firstSwap.priceAfter).toFixed(6)} ` +
      `(отдали ${amt(d.firstSwap.amountIn)} tokenA, ожидали ${amt(d.firstSwap.expected)}, получили ${amt(d.firstSwap.got)} tokenB)`
    : undefined,
  vault_range: range(firstClosed ?? d.vaultPosition),
  tx_open_position: firstTx("open_position_"),
  tx_collect: firstTx("collect_fees_"),
  fees: d.lastFees ? `token0 = ${amt(d.lastFees.token0)}, token1 = ${amt(d.lastFees.token1)} (в минимальных единицах: ${d.lastFees.token0} / ${d.lastFees.token1})` : undefined,
  tx_close: firstTx("close_position_"),
  returned: firstClosed ? `token0 = ${amt(firstClosed.returned0)}, token1 = ${amt(firstClosed.returned1)}` : undefined,
  tx_push: firstTx("trader_push"),
  tx_rebalance_open: lastTx("open_position_"),
  app_url: d.appUrl,
  demo_video: d.demoVideo,
  tx_app_deposit: d.appDepositTx ? tx(d.appDepositTx) : undefined,
  tx_app_withdraw: d.appWithdrawTx ? tx(d.appWithdrawTx) : undefined,
};

const files = [path.join(ROOT, "README.md")].concat(
  fs.readdirSync(path.join(ROOT, "weeks")).map((w) => path.join(ROOT, "weeks", w, "REPORT.md")),
);
const missing = new Set<string>();
for (const f of files) {
  if (!fs.existsSync(f)) continue;
  const text = fs.readFileSync(f, "utf8").replace(/\{\{(\w+)\}\}/g, (m, key) => {
    const v = values[key];
    if (v === undefined) missing.add(key);
    return v ?? m;
  });
  fs.writeFileSync(f, text);
}
console.log("Отчёты обновлены.");
if (missing.size) {
  console.log("Ещё не заполнено (нет данных в deployed/devnet.json):", [...missing].join(", "));
  console.log("Ручные поля можно добавить в deployed/devnet.json: appUrl, demoVideo, appDepositTx, appWithdrawTx");
}
