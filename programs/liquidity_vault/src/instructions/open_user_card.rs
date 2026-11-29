use anchor_lang::prelude::*;

use crate::constants::*;
use crate::errors::VaultError;
use crate::events::UserCardOpened;
use crate::state::{UserCard, Vault};

/// «Открыть позицию пользователя»: пользователь создаёт свою карточку.
/// Адрес карточки = PDA(["user", vault, owner]) — её всегда можно найти
/// по адресу кошелька, не храня список всех пользователей.
#[derive(Accounts)]
pub struct OpenUserCard<'info> {
    #[account(mut)]
    pub owner: Signer<'info>,

    #[account(mut, seeds = [VAULT_SEED, vault.base_mint.as_ref()], bump = vault.bump)]
    pub vault: Account<'info, Vault>,

    #[account(
        init,
        payer = owner,
        space = 8 + UserCard::INIT_SPACE,
        seeds = [USER_SEED, vault.key().as_ref(), owner.key().as_ref()],
        bump
    )]
    pub user_card: Account<'info, UserCard>,

    pub system_program: Program<'info, System>,
}

pub fn handler(ctx: Context<OpenUserCard>) -> Result<()> {
    let card = &mut ctx.accounts.user_card;
    card.owner = ctx.accounts.owner.key();
    card.vault = ctx.accounts.vault.key();
    card.deposited = 0;
    card.bump = ctx.bumps.user_card;

    let vault = &mut ctx.accounts.vault;
    vault.users_count = vault
        .users_count
        .checked_add(1)
        .ok_or(VaultError::MathOverflow)?;

    emit!(UserCardOpened { vault: card.vault, owner: card.owner });
    Ok(())
}
