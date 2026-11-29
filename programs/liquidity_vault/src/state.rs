use anchor_lang::prelude::*;

/// Настройки vault. Хранит, кто администратор, какой токен принимаем,
/// какой у нас share-токен и сколько всего внесено.
#[account]
#[derive(InitSpace)]
pub struct Vault {
    /// Администратор (управляет стратегией, но НЕ может забрать токены)
    pub admin: Pubkey,
    /// Токен, который принимает vault
    pub base_mint: Pubkey,
    /// Share-токен (квитанция о доле), mint authority = vault_authority
    pub share_mint: Pubkey,
    /// Хранилище базового токена, owner = vault_authority
    pub base_vault: Pubkey,
    /// Сколько всего внесено пользователями (статистика, в единицах base)
    pub total_deposited: u64,
    /// Сколько пользователей открыли карточку
    pub users_count: u64,
    pub bump: u8,
    pub authority_bump: u8,
    // ---- неделя 12: стратегия в Raydium CLMM ----
    /// CLMM-пул, с которым работает vault (Pubkey::default(), пока не настроен)
    pub pool: Pubkey,
    /// Второй токен пула
    pub quote_mint: Pubkey,
    /// Хранилище второго токена, owner = vault_authority
    pub quote_vault: Pubkey,
    // ---- неделя 13: позиция в CLMM ----
    /// Открыта ли сейчас позиция (пока открыта — депозит и вывод запрещены)
    pub position_open: bool,
    /// Mint NFT текущей позиции (владелец NFT — vault_authority)
    pub position_nft_mint: Pubkey,
    pub tick_lower: i32,
    pub tick_upper: i32,
    /// Сколько комиссий vault собрал за всё время (token0 / token1 пула)
    pub fees_collected_0: u64,
    pub fees_collected_1: u64,
}

/// Карточка пользователя. Адрес = PDA(["user", vault, owner]),
/// поэтому её всегда можно найти по адресу кошелька.
#[account]
#[derive(InitSpace)]
pub struct UserCard {
    pub owner: Pubkey,
    pub vault: Pubkey,
    /// Сколько базовых токенов пользователь внёс (за вычетом выведенного)
    pub deposited: u64,
    pub bump: u8,
}
