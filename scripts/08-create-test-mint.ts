// Неделя 8 (шаг 0): создаём тестовый базовый токен VLT и выпускаем себе 1 000 000.
// На неделях 8–10 vault принимает этот токен. С недели 12 базовым станет токен A из пула.
import { createMint, getOrCreateAssociatedTokenAccount, mintTo } from "@solana/spl-token";
import { connection, explorerAddr, loadKeypair, run, saveDeployed } from "./common";

const DECIMALS = 6;

run(async () => {
  const conn = connection();
  const payer = loadKeypair();
  const mint = await createMint(conn, payer, payer.publicKey, null, DECIMALS);
  const ata = await getOrCreateAssociatedTokenAccount(conn, payer, mint, payer.publicKey);
  await mintTo(conn, payer, mint, ata.address, payer, 1_000_000n * 10n ** BigInt(DECIMALS));
  saveDeployed({ baseMint: mint.toBase58(), baseDecimals: DECIMALS });
  console.log("Базовый тестовый токен:", explorerAddr(mint));
  console.log("Мой ATA:", ata.address.toBase58(), "— выпущено 1 000 000");
});
