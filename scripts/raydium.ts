// Помощники для Raydium CLMM в devnet.
// Чтобы меньше зависеть от изменений SDK, адреса PDA Raydium и математику тиков
// считаем сами — по тем же seeds, что в программе raydium-clmm.
import {
  DEVNET_PROGRAM_ID,
  DEV_API_URLS,
  PoolInfoLayout,
  PositionInfoLayout,
  Raydium,
  TxVersion,
} from "@raydium-io/raydium-sdk-v2";
import { Connection, Keypair, PublicKey } from "@solana/web3.js";

export const CLMM_PROGRAM_ID: PublicKey = DEVNET_PROGRAM_ID.CLMM_PROGRAM_ID; // devi51mZmdwUJGU9hjN27vEz64Gps7uUefqxg27EAtH
export const MEMO_PROGRAM_ID = new PublicKey("MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr");
export const TOKEN_2022_PROGRAM_ID = new PublicKey("TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb");
export const METADATA_PROGRAM_ID = new PublicKey("metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s");
export const txVersion = TxVersion.V0;

export async function initSdk(connection: Connection, owner: Keypair): Promise<Raydium> {
  return Raydium.load({
    owner,
    connection,
    cluster: "devnet",
    disableFeatureCheck: true,
    disableLoadToken: true,
    blockhashCommitment: "finalized",
    urlConfigs: {
      ...DEV_API_URLS,
      BASE_HOST: "https://api-v3-devnet.raydium.io",
      OWNER_BASE_HOST: "https://owner-v1-devnet.raydium.io",
      SWAP_HOST: "https://transaction-v1-devnet.raydium.io",
      CPMM_LOCK: "https://dynamic-ipfs-devnet.raydium.io/lock/cpmm/position",
    },
  });
}

// ---------------- PDA Raydium CLMM ----------------
const i32be = (n: number) => {
  const b = Buffer.alloc(4);
  b.writeInt32BE(n);
  return b;
};
const find = (seeds: Buffer[]) => PublicKey.findProgramAddressSync(seeds, CLMM_PROGRAM_ID)[0];

export const TICK_ARRAY_SIZE = 60;

export const tickArrayPda = (pool: PublicKey, start: number) =>
  find([Buffer.from("tick_array"), pool.toBuffer(), i32be(start)]);
export const protocolPositionPda = (pool: PublicKey, lower: number, upper: number) =>
  find([Buffer.from("position"), pool.toBuffer(), i32be(lower), i32be(upper)]);
export const personalPositionPda = (nftMint: PublicKey) =>
  find([Buffer.from("position"), nftMint.toBuffer()]);
export const bitmapExtensionPda = (pool: PublicKey) =>
  find([Buffer.from("pool_tick_array_bitmap_extension"), pool.toBuffer()]);
export const metadataPda = (mint: PublicKey) =>
  PublicKey.findProgramAddressSync(
    [Buffer.from("metadata"), METADATA_PROGRAM_ID.toBuffer(), mint.toBuffer()],
    METADATA_PROGRAM_ID,
  )[0];

export function tickArrayStart(tick: number, tickSpacing: number) {
  const size = TICK_ARRAY_SIZE * tickSpacing;
  return Math.floor(tick / size) * size;
}

// ---------------- математика цены ----------------
// price — сколько mintB за 1 mintA (в «человеческих» единицах)
export function priceToTick(price: number, decA: number, decB: number, tickSpacing: number) {
  const raw = Math.log(price * 10 ** (decB - decA)) / Math.log(1.0001);
  return Math.round(raw / tickSpacing) * tickSpacing;
}
export function tickToPrice(tick: number, decA: number, decB: number) {
  return 1.0001 ** tick / 10 ** (decB - decA);
}
export function sqrtPriceX64ToPrice(sqrtX64: bigint, decA: number, decB: number) {
  const s = Number(sqrtX64) / 2 ** 64;
  return (s * s) / 10 ** (decB - decA);
}
const sqrtAtTick = (tick: number) => Math.sqrt(1.0001 ** tick);

/** Ликвидность и нужные количества токенов для позиции [lower, upper] (оценка в float). */
export function liquidityForAmounts(
  sqrtPriceX64: bigint,
  tickLower: number,
  tickUpper: number,
  amountA: bigint,
  amountB: bigint,
) {
  const sp = Number(sqrtPriceX64) / 2 ** 64;
  const sa = sqrtAtTick(tickLower);
  const sb = sqrtAtTick(tickUpper);
  const a = Number(amountA);
  const b = Number(amountB);
  let L: number;
  if (sp <= sa) L = (a * sa * sb) / (sb - sa);
  else if (sp >= sb) L = b / (sb - sa);
  else L = Math.min((a * sp * sb) / (sb - sp), b / (sp - sa));
  // сколько реально уйдёт каждого токена при этой ликвидности
  const needA = sp >= sb ? 0 : (L * (sb - Math.max(sp, sa))) / (Math.max(sp, sa) * sb);
  const needB = sp <= sa ? 0 : L * (Math.min(sp, sb) - sa);
  return {
    liquidity: BigInt(Math.floor(L * 0.995)), // небольшой запас на округления
    needA: BigInt(Math.ceil(needA)),
    needB: BigInt(Math.ceil(needB)),
  };
}

// ---------------- чтение аккаунтов Raydium ----------------
export async function fetchPool(connection: Connection, pool: PublicKey) {
  const info = await connection.getAccountInfo(pool);
  if (!info) throw new Error("Пул не найден: " + pool.toBase58());
  const s: any = PoolInfoLayout.decode(info.data);
  return {
    address: pool,
    ammConfig: s.ammConfig as PublicKey,
    mintA: s.mintA as PublicKey,
    mintB: s.mintB as PublicKey,
    vaultA: s.vaultA as PublicKey,
    vaultB: s.vaultB as PublicKey,
    observation: s.observationId as PublicKey,
    decA: Number(s.mintDecimalsA),
    decB: Number(s.mintDecimalsB),
    tickSpacing: Number(s.tickSpacing),
    tickCurrent: Number(s.tickCurrent),
    sqrtPriceX64: BigInt(s.sqrtPriceX64.toString()),
    liquidity: BigInt(s.liquidity.toString()),
    price: sqrtPriceX64ToPrice(BigInt(s.sqrtPriceX64.toString()), Number(s.mintDecimalsA), Number(s.mintDecimalsB)),
  };
}
export type PoolState = Awaited<ReturnType<typeof fetchPool>>;

export async function fetchPersonalPosition(connection: Connection, nftMint: PublicKey) {
  const info = await connection.getAccountInfo(personalPositionPda(nftMint));
  if (!info) return null;
  const p: any = PositionInfoLayout.decode(info.data);
  return {
    tickLower: Number(p.tickLower),
    tickUpper: Number(p.tickUpper),
    liquidity: BigInt(p.liquidity.toString()),
    feesOwedA: BigInt(p.tokenFeesOwedA.toString()),
    feesOwedB: BigInt(p.tokenFeesOwedB.toString()),
  };
}

/** Tick arrays для swap: текущий и следующие в направлении обмена (только существующие). */
export async function swapTickArrays(connection: Connection, pool: PoolState, zeroForOne: boolean) {
  const size = TICK_ARRAY_SIZE * pool.tickSpacing;
  const start = tickArrayStart(pool.tickCurrent, pool.tickSpacing);
  const starts = [0, 1, 2, 3, 4].map((i) => (zeroForOne ? start - i * size : start + i * size));
  const keys = starts.map((s) => tickArrayPda(pool.address, s));
  const infos = await connection.getMultipleAccountsInfo(keys);
  return keys.filter((_, i) => infos[i] !== null);
}
