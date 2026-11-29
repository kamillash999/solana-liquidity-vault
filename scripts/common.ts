// Общие помощники для скриптов недель 8–13.
import * as anchor from "@anchor-lang/core";
import { AnchorProvider, Program, Wallet } from "@anchor-lang/core";
import { Connection, Keypair, PublicKey, clusterApiUrl } from "@solana/web3.js";
import fs from "fs";
import os from "os";
import path from "path";

// IDL появляется после `anchor build`
// eslint-disable-next-line @typescript-eslint/no-var-requires
const idl = require("../target/idl/liquidity_vault.json");

export const ROOT = path.resolve(__dirname, "..");
const DEPLOYED = path.join(ROOT, "deployed", "devnet.json");

export function loadKeypair(file?: string): Keypair {
  const p = file ?? process.env.WALLET ?? path.join(os.homedir(), ".config", "solana", "id.json");
  return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(p, "utf8"))));
}

export function connection(): Connection {
  return new Connection(process.env.RPC_URL ?? clusterApiUrl("devnet"), "confirmed");
}

export function getProgram(kp: Keypair = loadKeypair()) {
  const provider = new AnchorProvider(connection(), new Wallet(kp), {
    commitment: "confirmed",
  });
  anchor.setProvider(provider);
  const programId = new PublicKey(
    process.env.PROGRAM_ID ?? idl.address,
  );
  const program = new Program({ ...idl, address: programId.toBase58() }, provider);
  return { program, provider, wallet: kp };
}

// ---------- адреса, которые сохраняем между скриптами (НЕ секреты) ----------
export type Deployed = Record<string, any>;

export function readDeployed(): Deployed {
  return fs.existsSync(DEPLOYED) ? JSON.parse(fs.readFileSync(DEPLOYED, "utf8")) : {};
}

export function saveDeployed(patch: Deployed) {
  const next = { ...readDeployed(), ...patch };
  fs.writeFileSync(DEPLOYED, JSON.stringify(next, null, 2));
  return next;
}

export function recordTx(name: string, sig: string) {
  const d = readDeployed();
  d.txs = { ...(d.txs ?? {}), [name]: explorerTx(sig) };
  fs.writeFileSync(DEPLOYED, JSON.stringify(d, null, 2));
  console.log(`  ✔ ${name}: ${explorerTx(sig)}`);
}

export const explorerTx = (sig: string) => `https://explorer.solana.com/tx/${sig}?cluster=devnet`;
export const explorerAddr = (a: PublicKey | string) =>
  `https://explorer.solana.com/address/${a.toString()}?cluster=devnet`;

export function pk(v: string | undefined, name: string): PublicKey {
  if (!v) throw new Error(`Нет адреса "${name}" в deployed/devnet.json — запустите предыдущий шаг`);
  return new PublicKey(v);
}

export async function run(main: () => Promise<void>) {
  try {
    await main();
  } catch (e: any) {
    console.error(e);
    if (e.logs) console.error(e.logs.join("\n"));
    process.exit(1);
  }
}
