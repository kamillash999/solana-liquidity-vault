//! Seeds для всех PDA программы. Клиент вычисляет те же адреса (scripts/pda.ts).

/// Настройки vault: PDA(["vault", base_mint])
pub const VAULT_SEED: &[u8] = b"vault";
/// Подписант vault (без данных): PDA(["authority", vault]).
/// Он — mint authority share-токена, владелец хранилищ и (с недели 13) NFT позиции.
pub const AUTHORITY_SEED: &[u8] = b"authority";
/// Share-токен: PDA(["share_mint", vault])
pub const SHARE_MINT_SEED: &[u8] = b"share_mint";
/// Хранилище базового токена: PDA(["base_vault", vault])
pub const BASE_VAULT_SEED: &[u8] = b"base_vault";
/// Карточка пользователя: PDA(["user", vault, owner])
pub const USER_SEED: &[u8] = b"user";
/// Хранилище второго токена пула: PDA(["quote_vault", vault])
pub const QUOTE_VAULT_SEED: &[u8] = b"quote_vault";
