# Как запустить проект

На Windows Solana и Anchor работают через **WSL (Ubuntu)**.

## 1. Окружение (один раз)
PowerShell **от администратора**:
```powershell
wsl --install -d Ubuntu
```
Перезагрузить компьютер, открыть «Ubuntu», задать логин и пароль Linux. Дальше всё в терминале Ubuntu (в VS Code: Terminal → New Terminal → «Ubuntu (WSL)»):
```bash
sudo apt update && sudo apt install -y build-essential pkg-config libssl-dev libudev-dev git curl
# Rust + Solana CLI + Anchor + Node одной командой (официальный установщик из docs Solana)
curl --proto '=https' --tlsv1.2 -sSfL https://solana-install.solana.workers.dev | bash
source ~/.bashrc
avm install 1.1.2 && avm use 1.1.2
rustc --version && solana --version && anchor --version && node --version && yarn --version
```

## 2. Кошелёк devnet
```bash
solana-keygen new          # seed-фразу записать себе, никому не отправлять
solana config set --url devnet
solana address
```
Пополнить на https://faucet.solana.com (вход через GitHub), нужно **~10 SOL**: деплой ≈ 4–6 SOL, остальное — rent и комиссии.

## 3. Код
```bash
cd ~ && git clone https://github.com/kamillash999/solana-liquidity-vault.git
cd solana-liquidity-vault
yarn install
anchor keys sync && anchor build
anchor test --provider.cluster localnet    # тесты недель 8–10
```

## 4. Всё в devnet одной командой
```bash
bash scripts/devnet-all.sh
```
Скрипт деплоит программу, проходит шаги недель 8–13 и в конце запускает `npm run fill` — в отчётах `{{…}}` заменяются на настоящие ссылки Explorer.

## 5. Интерфейс
```bash
cd app && npm install && npm run dev     # http://localhost:5173
```
Phantom → Settings → Developer Settings → Testnet Mode → Solana Devnet.

## 6. Сохранить и запушить
```bash
git add -A && git commit -m "Devnet: адреса и ссылки на транзакции" && git push
bash scripts/github-links.sh            # ссылки для таблицы students-commits
```

## Частые проблемы
| Ошибка | Что делать |
|---|---|
| `Program ... does not match declare_id` | `anchor keys sync && anchor build && anchor deploy --provider.cluster devnet` |
| `insufficient funds` при деплое | пополнить на faucet; `solana program close --buffers` вернёт SOL из зависших буферов |
| `Blockhash not found`, таймауты | повторить шаг; или свой RPC: `export RPC_URL=https://...` |
| Raydium SDK поменял API (неделя 11) | сверить с `raydium-sdk-V2-demo/src/clmm/createPool.ts` и `createPosition.ts` |
| `PositionOpen` при депозите/выводе | сначала `npm run w13:close` |
