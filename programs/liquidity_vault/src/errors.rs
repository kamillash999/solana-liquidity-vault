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
    #[msg("Пул уже настроен для этого vault")]
    StrategyAlreadySet,
    #[msg("Второй токен пула не может совпадать с базовым")]
    SameMint,
    #[msg("Получено меньше минимума (slippage)")]
    SlippageExceeded,
    #[msg("Это не тот пул Raydium (владелец или токены не совпадают)")]
    InvalidPool,
    #[msg("Позиция уже открыта")]
    PositionAlreadyOpen,
    #[msg("Нет открытой позиции")]
    NoOpenPosition,
    #[msg("Пока средства в позиции, депозит и вывод недоступны — админ должен закрыть позицию")]
    PositionOpen,
    #[msg("Нижняя граница диапазона должна быть меньше верхней")]
    InvalidRange,
    #[msg("Переданы не те хранилища vault")]
    WrongVaultAccounts,
}
