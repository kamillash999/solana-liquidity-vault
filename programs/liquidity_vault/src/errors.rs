use anchor_lang::prelude::*;

#[error_code]
pub enum VaultError {
    #[msg("Только администратор vault может выполнить это действие")]
    Unauthorized,
    #[msg("Арифметическое переполнение")]
    MathOverflow,
    #[msg("Сумма должна быть больше нуля")]
    ZeroAmount,
    #[msg("Сумма слишком мала: получилось 0 share-токенов")]
    ZeroShares,
    #[msg("Недостаточно share-токенов")]
    InsufficientShares,
}
