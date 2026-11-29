//! Liquidity Vault — учебный DeFi-vault на Solana.
//!
//! Неделя 8: каркас — настройки vault, share-токен, хранилище, карточка пользователя.
//! Неделя 9: депозит и share-токены.
//! Неделя 10: CPI и вывод.
//! Неделя 12: второе хранилище и swap через Raydium CLMM.
use anchor_lang::prelude::*;

pub mod constants;
pub mod errors;
pub mod events;
pub mod instructions;
pub mod math;
pub mod raydium;
pub mod state;

use instructions::*;

declare_id!("E1y2kSDPhHsKBBzpoAwoCSVscdQdKxYn3aHUteB253LA");

#[program]
pub mod liquidity_vault {
    use super::*;

    /// Неделя 8: создать vault (настройки + share-mint + хранилище)
    pub fn initialize_vault(ctx: Context<InitializeVault>) -> Result<()> {
        instructions::initialize_vault::handler(ctx)
    }

    /// Неделя 8: пользователь открывает свою карточку
    pub fn open_user_card(ctx: Context<OpenUserCard>) -> Result<()> {
        instructions::open_user_card::handler(ctx)
    }

    /// Неделя 9: внести base-токены и получить share-токены
    pub fn deposit(ctx: Context<Deposit>, amount: u64) -> Result<()> {
        instructions::deposit::handler(ctx, amount)
    }

    /// Неделя 10: вернуть share-токены и забрать свою долю base
    pub fn withdraw(ctx: Context<Withdraw>, shares: u64) -> Result<()> {
        instructions::withdraw::handler(ctx, shares)
    }

    /// Неделя 12: привязать vault к CLMM-пулу и создать хранилище второго токена
    pub fn init_strategy(ctx: Context<InitStrategy>) -> Result<()> {
        instructions::init_strategy::handler(ctx)
    }

    /// Неделя 12: обмен через Raydium CLMM (только админ, подписывает PDA)
    pub fn swap<'info>(
        ctx: Context<'_, '_, '_, 'info, VaultSwap<'info>>,
        amount_in: u64,
        minimum_amount_out: u64,
        base_to_quote: bool,
    ) -> Result<()> {
        instructions::swap::handler(ctx, amount_in, minimum_amount_out, base_to_quote)
    }
}
