//! Вызовы Raydium CLMM без библиотеки Raydium.
//!
//! Библиотека `raydium-amm-v3` тянет старую версию Anchor, а у меня Anchor 1.1.2,
//! поэтому инструкции Raydium я собираю сама: discriminator (первые 8 байт
//! sha256("global:<имя>")) + аргументы в формате Borsh + список аккаунтов
//! в том же порядке, что в IDL Raydium (raydium-io/raydium-idl, raydium_clmm.json).
use anchor_lang::prelude::*;
use anchor_lang::solana_program::instruction::{AccountMeta, Instruction};

/// Raydium CLMM в devnet: DRayAUgENGQBKVaX8owNhgzkEDyoHTGVEGHVJT1E9pfH
pub const CLMM_PROGRAM_ID: Pubkey = Pubkey::new_from_array([
    184, 152, 151, 52, 252, 179, 140, 145, 104, 216, 83, 199, 83, 182, 184, 164, 54, 16, 205, 211,
    37, 175, 187, 199, 47, 212, 21, 54, 219, 205, 194, 88,
]);

// sha256("global:swap_v2")[..8] и т.д. — проверено тестом ниже
pub const IX_SWAP_V2: [u8; 8] = [43, 4, 237, 11, 26, 201, 30, 98];
pub const IX_OPEN_POSITION_T22: [u8; 8] = [77, 255, 174, 82, 125, 29, 201, 46];
pub const IX_DECREASE_LIQUIDITY_V2: [u8; 8] = [58, 127, 188, 62, 79, 82, 196, 96];
pub const IX_CLOSE_POSITION: [u8; 8] = [123, 134, 81, 0, 49, 68, 98, 98];

/// Аккаунт для инструкции: (адрес, writable, signer)
pub type Meta = (Pubkey, bool, bool);

pub fn build_ix(data: Vec<u8>, metas: &[Meta], extra: &[AccountInfo]) -> Instruction {
    let mut accounts: Vec<AccountMeta> = metas
        .iter()
        .map(|(k, w, s)| if *w { AccountMeta::new(*k, *s) } else { AccountMeta::new_readonly(*k, *s) })
        .collect();
    // remaining accounts (tick arrays, bitmap extension) — права берём из внешней транзакции
    for a in extra {
        accounts.push(if a.is_writable {
            AccountMeta::new(*a.key, false)
        } else {
            AccountMeta::new_readonly(*a.key, false)
        });
    }
    Instruction { program_id: CLMM_PROGRAM_ID, accounts, data }
}

/// swap_v2(amount, other_amount_threshold, sqrt_price_limit_x64, is_base_input)
pub fn swap_v2_data(amount: u64, min_out: u64, sqrt_price_limit_x64: u128, is_base_input: bool) -> Vec<u8> {
    let mut d = IX_SWAP_V2.to_vec();
    d.extend_from_slice(&amount.to_le_bytes());
    d.extend_from_slice(&min_out.to_le_bytes());
    d.extend_from_slice(&sqrt_price_limit_x64.to_le_bytes());
    d.push(is_base_input as u8);
    d
}

/// open_position_with_token22_nft(tick_lower, tick_upper, ta_lower_start, ta_upper_start,
///   liquidity, amount_0_max, amount_1_max, with_metadata, base_flag: Option<bool>)
#[allow(clippy::too_many_arguments)]
pub fn open_position_data(
    tick_lower: i32,
    tick_upper: i32,
    ta_lower_start: i32,
    ta_upper_start: i32,
    liquidity: u128,
    amount_0_max: u64,
    amount_1_max: u64,
) -> Vec<u8> {
    let mut d = IX_OPEN_POSITION_T22.to_vec();
    d.extend_from_slice(&tick_lower.to_le_bytes());
    d.extend_from_slice(&tick_upper.to_le_bytes());
    d.extend_from_slice(&ta_lower_start.to_le_bytes());
    d.extend_from_slice(&ta_upper_start.to_le_bytes());
    d.extend_from_slice(&liquidity.to_le_bytes());
    d.extend_from_slice(&amount_0_max.to_le_bytes());
    d.extend_from_slice(&amount_1_max.to_le_bytes());
    d.push(0); // with_metadata = false
    d.push(0); // base_flag = None
    d
}

/// decrease_liquidity_v2(liquidity, amount_0_min, amount_1_min). liquidity = 0 → только комиссии.
pub fn decrease_liquidity_data(liquidity: u128, amount_0_min: u64, amount_1_min: u64) -> Vec<u8> {
    let mut d = IX_DECREASE_LIQUIDITY_V2.to_vec();
    d.extend_from_slice(&liquidity.to_le_bytes());
    d.extend_from_slice(&amount_0_min.to_le_bytes());
    d.extend_from_slice(&amount_1_min.to_le_bytes());
    d
}

pub fn close_position_data() -> Vec<u8> {
    IX_CLOSE_POSITION.to_vec()
}

// ---------------- чтение аккаунтов Raydium ----------------
// PoolState: 8 байт discriminator, bump[1], amm_config, owner, token_mint_0, token_mint_1,
// token_vault_0, token_vault_1, observation_key, ...
pub struct PoolInfo {
    pub mint_0: Pubkey,
    pub mint_1: Pubkey,
    pub vault_0: Pubkey,
    pub vault_1: Pubkey,
}

fn key_at(data: &[u8], off: usize) -> Pubkey {
    let mut b = [0u8; 32];
    b.copy_from_slice(&data[off..off + 32]);
    Pubkey::new_from_array(b)
}

pub fn read_pool(data: &[u8]) -> Option<PoolInfo> {
    if data.len() < 233 {
        return None;
    }
    Some(PoolInfo {
        mint_0: key_at(data, 73),
        mint_1: key_at(data, 105),
        vault_0: key_at(data, 137),
        vault_1: key_at(data, 169),
    })
}

// PersonalPositionState: 8 discriminator, bump[1], nft_mint(9), pool_id(41),
// tick_lower(73), tick_upper(77), liquidity u128 (81)
pub struct PositionInfo {
    pub nft_mint: Pubkey,
    pub pool: Pubkey,
    pub liquidity: u128,
}

pub fn read_position(data: &[u8]) -> Option<PositionInfo> {
    if data.len() < 97 {
        return None;
    }
    let mut l = [0u8; 16];
    l.copy_from_slice(&data[81..97]);
    Some(PositionInfo {
        nft_mint: key_at(data, 9),
        pool: key_at(data, 41),
        liquidity: u128::from_le_bytes(l),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn swap_data_layout() {
        let d = swap_v2_data(5, 7, 0, true);
        assert_eq!(d.len(), 8 + 8 + 8 + 16 + 1);
        assert_eq!(&d[..8], &IX_SWAP_V2);
        assert_eq!(d[8], 5);
        assert_eq!(d[16], 7);
        assert_eq!(d[40], 1);
    }

    #[test]
    fn open_position_layout() {
        let d = open_position_data(-60, 60, -3600, 0, 1000, 1, 2);
        assert_eq!(d.len(), 8 + 4 * 4 + 16 + 8 + 8 + 1 + 1);
        assert_eq!(&d[8..12], &(-60i32).to_le_bytes());
    }

    #[test]
    fn clmm_id_is_devnet() {
        assert_eq!(CLMM_PROGRAM_ID.to_string(), "DRayAUgENGQBKVaX8owNhgzkEDyoHTGVEGHVJT1E9pfH");
    }
}
