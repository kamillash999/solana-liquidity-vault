use anchor_lang::prelude::*;
use anchor_lang::solana_program::program::invoke_signed;
use anchor_spl::token::{Mint, Token, TokenAccount};

use crate::constants::*;
use crate::errors::VaultError;
use crate::events::Swapped;
use crate::raydium::{build_ix, read_pool, swap_v2_data, CLMM_PROGRAM_ID};
use crate::state::Vault;

/// Неделя 12: vault меняет токены через мой CLMM-пул (CPI в Raydium `swap_v2`).
/// Запускает только админ, но подписывает обмен ПРОГРАММА за PDA vault_authority —
/// токены vault не проходят через кошелёк админа.
///
/// remaining_accounts: [tick_array_bitmap_extension, tick_array_0, tick_array_1, ...]
#[derive(Accounts)]
pub struct VaultSwap<'info> {
    pub admin: Signer<'info>,

    #[account(
        seeds = [VAULT_SEED, vault.base_mint.as_ref()],
        bump = vault.bump,
        has_one = admin @ VaultError::Unauthorized,
        has_one = base_vault,
        has_one = quote_vault,
        has_one = pool,
    )]
    pub vault: Box<Account<'info, Vault>>,

    /// CHECK: PDA-подписант vault
    #[account(seeds = [AUTHORITY_SEED, vault.key().as_ref()], bump = vault.authority_bump)]
    pub vault_authority: UncheckedAccount<'info>,

    #[account(mut)]
    pub base_vault: Box<Account<'info, TokenAccount>>,
    #[account(mut)]
    pub quote_vault: Box<Account<'info, TokenAccount>>,

    #[account(address = vault.base_mint)]
    pub base_mint: Box<Account<'info, Mint>>,
    #[account(address = vault.quote_mint)]
    pub quote_mint: Box<Account<'info, Mint>>,

    /// CHECK: программа Raydium CLMM
    #[account(address = CLMM_PROGRAM_ID)]
    pub clmm_program: UncheckedAccount<'info>,
    /// CHECK: AmmConfig пула — проверяет Raydium
    pub amm_config: UncheckedAccount<'info>,
    /// CHECK: PoolState = vault.pool (has_one)
    #[account(mut)]
    pub pool: UncheckedAccount<'info>,
    /// CHECK: хранилище пула для входящего токена (сверяю с данными пула)
    #[account(mut)]
    pub input_pool_vault: UncheckedAccount<'info>,
    /// CHECK: хранилище пула для исходящего токена (сверяю с данными пула)
    #[account(mut)]
    pub output_pool_vault: UncheckedAccount<'info>,
    /// CHECK: ObservationState пула — проверяет Raydium
    #[account(mut)]
    pub observation_state: UncheckedAccount<'info>,

    pub token_program: Program<'info, Token>,
    /// CHECK: Token-2022 program (нужен Raydium)
    pub token_program_2022: UncheckedAccount<'info>,
    /// CHECK: Memo program (нужен Raydium)
    pub memo_program: UncheckedAccount<'info>,
}

pub fn handler<'info>(
    ctx: Context<'_, '_, '_, 'info, VaultSwap<'info>>,
    amount_in: u64,
    minimum_amount_out: u64,
    base_to_quote: bool,
) -> Result<()> {
    require!(amount_in > 0, VaultError::ZeroAmount);
    let a = &ctx.accounts;

    // какие хранилища vault и пула участвуют
    let (input_acc, output_acc, input_mint, output_mint) = if base_to_quote {
        (&a.base_vault, &a.quote_vault, &a.base_mint, &a.quote_mint)
    } else {
        (&a.quote_vault, &a.base_vault, &a.quote_mint, &a.base_mint)
    };
    {
        let data = a.pool.try_borrow_data()?;
        let pool = read_pool(&data).ok_or(VaultError::InvalidPool)?;
        let expected_in = if input_mint.key() == pool.mint_0 { pool.vault_0 } else { pool.vault_1 };
        let expected_out = if output_mint.key() == pool.mint_0 { pool.vault_0 } else { pool.vault_1 };
        require_keys_eq!(a.input_pool_vault.key(), expected_in, VaultError::InvalidPool);
        require_keys_eq!(a.output_pool_vault.key(), expected_out, VaultError::InvalidPool);
    }
    let out_before = output_acc.amount;

    // инструкция Raydium swap_v2 — аккаунты строго в порядке IDL
    let ix = build_ix(
        swap_v2_data(amount_in, minimum_amount_out, 0, true),
        &[
            (a.vault_authority.key(), false, true), // payer = PDA vault (подпись программы)
            (a.amm_config.key(), false, false),
            (a.pool.key(), true, false),
            (input_acc.key(), true, false),
            (output_acc.key(), true, false),
            (a.input_pool_vault.key(), true, false),
            (a.output_pool_vault.key(), true, false),
            (a.observation_state.key(), true, false),
            (a.token_program.key(), false, false),
            (a.token_program_2022.key(), false, false),
            (a.memo_program.key(), false, false),
            (input_mint.key(), false, false),
            (output_mint.key(), false, false),
        ],
        ctx.remaining_accounts,
    );
    let mut infos = vec![
        a.vault_authority.to_account_info(),
        a.amm_config.to_account_info(),
        a.pool.to_account_info(),
        input_acc.to_account_info(),
        output_acc.to_account_info(),
        a.input_pool_vault.to_account_info(),
        a.output_pool_vault.to_account_info(),
        a.observation_state.to_account_info(),
        a.token_program.to_account_info(),
        a.token_program_2022.to_account_info(),
        a.memo_program.to_account_info(),
        input_mint.to_account_info(),
        output_mint.to_account_info(),
        a.clmm_program.to_account_info(),
    ];
    infos.extend(ctx.remaining_accounts.iter().cloned());

    let vault_key = a.vault.key();
    let bump = [a.vault.authority_bump];
    let seeds: &[&[u8]] = &[AUTHORITY_SEED, vault_key.as_ref(), &bump];
    // minimum_amount_out → other_amount_threshold: если пул отдаст меньше, Raydium откатит обмен
    invoke_signed(&ix, &infos, &[seeds])?;

    // своя проверка поверх проверки Raydium
    let output_info = output_acc.to_account_info();
    let out_after = TokenAccount::try_deserialize(&mut &output_info.data.borrow()[..])?.amount;
    let received = out_after.checked_sub(out_before).ok_or(VaultError::MathOverflow)?;
    require!(received >= minimum_amount_out, VaultError::SlippageExceeded);

    emit!(Swapped { vault: vault_key, base_to_quote, amount_in, amount_out: received, minimum_amount_out });
    msg!("Swap: отдали {} -> получили {} (минимум {})", amount_in, received, minimum_amount_out);
    Ok(())
}
