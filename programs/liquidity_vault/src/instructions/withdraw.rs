use anchor_lang::prelude::*;
use anchor_spl::token::{self, Burn, Mint, Token, TokenAccount, Transfer};

use crate::constants::*;
use crate::errors::VaultError;
use crate::events::Withdrawn;
use crate::math;
use crate::state::{UserCard, Vault};

/// «Вывести»: пользователь возвращает share и забирает свою долю base.
#[derive(Accounts)]
pub struct Withdraw<'info> {
    #[account(mut)]
    pub user: Signer<'info>,

    #[account(
        mut,
        seeds = [VAULT_SEED, vault.base_mint.as_ref()],
        bump = vault.bump,
        has_one = base_vault,
        has_one = share_mint,
    )]
    pub vault: Box<Account<'info, Vault>>,

    /// CHECK: PDA-подписант vault, проверяется seeds
    #[account(seeds = [AUTHORITY_SEED, vault.key().as_ref()], bump = vault.authority_bump)]
    pub vault_authority: UncheckedAccount<'info>,

    #[account(
        mut,
        seeds = [USER_SEED, vault.key().as_ref(), user.key().as_ref()],
        bump = user_card.bump,
        constraint = user_card.owner == user.key() @ VaultError::Unauthorized,
    )]
    pub user_card: Box<Account<'info, UserCard>>,

    #[account(mut)]
    pub base_vault: Box<Account<'info, TokenAccount>>,

    #[account(mut)]
    pub share_mint: Box<Account<'info, Mint>>,

    #[account(mut, token::mint = vault.base_mint, token::authority = user)]
    pub user_base_account: Box<Account<'info, TokenAccount>>,

    #[account(mut, token::mint = share_mint, token::authority = user)]
    pub user_share_account: Box<Account<'info, TokenAccount>>,

    pub token_program: Program<'info, Token>,
}

pub fn handler(ctx: Context<Withdraw>, shares: u64) -> Result<()> {
    require!(shares > 0, VaultError::ZeroAmount);
    // неделя 13: упрощение учебной версии — вывод только когда позиция закрыта
    require!(!ctx.accounts.vault.position_open, VaultError::PositionOpen);
    let user_shares = ctx.accounts.user_share_account.amount;
    require!(shares <= user_shares, VaultError::InsufficientShares);

    // 1) сколько base положено: shares ÷ supply × в_хранилище
    let total_assets = ctx.accounts.base_vault.amount;
    let total_shares = ctx.accounts.share_mint.supply;
    let amount = math::assets_for_shares(shares, total_assets, total_shares)
        .ok_or(VaultError::MathOverflow)?;
    require!(amount > 0, VaultError::ZeroAmount);

    // 2) сжигаем share пользователя — подписывает ПОЛЬЗОВАТЕЛЬ (CPI Token::Burn)
    token::burn(
        CpiContext::new(
            ctx.accounts.token_program.key(),
            Burn {
                mint: ctx.accounts.share_mint.to_account_info(),
                from: ctx.accounts.user_share_account.to_account_info(),
                authority: ctx.accounts.user.to_account_info(),
            },
        ),
        shares,
    )?;

    // 3) отдаём base из хранилища — подписывает ПРОГРАММА от имени PDA (CPI Token::Transfer)
    let vault_key = ctx.accounts.vault.key();
    let bump = [ctx.accounts.vault.authority_bump];
    let seeds: &[&[u8]] = &[AUTHORITY_SEED, vault_key.as_ref(), &bump];
    token::transfer(
        CpiContext::new_with_signer(
            ctx.accounts.token_program.key(),
            Transfer {
                from: ctx.accounts.base_vault.to_account_info(),
                to: ctx.accounts.user_base_account.to_account_info(),
                authority: ctx.accounts.vault_authority.to_account_info(),
            },
            &[seeds],
        ),
        amount,
    )?;

    // 4) учёт: уменьшаем «внесено» пропорционально выведенным share
    let card = &mut ctx.accounts.user_card;
    let principal = math::principal_for_shares(card.deposited, shares, user_shares);
    card.deposited = card.deposited.saturating_sub(principal);
    let vault = &mut ctx.accounts.vault;
    vault.total_deposited = vault.total_deposited.saturating_sub(principal);

    emit!(Withdrawn {
        vault: vault_key,
        user: ctx.accounts.user.key(),
        shares,
        amount,
    });
    msg!("Вывод: сожжено {} share → выдано {} base", shares, amount);
    Ok(())
}
