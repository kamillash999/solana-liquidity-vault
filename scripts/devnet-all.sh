#!/usr/bin/env bash
# Весь сценарий недель 8–13 в devnet одной командой (WSL / Linux / macOS):
#   bash scripts/devnet-all.sh
# Нужно ~8–10 SOL в devnet (деплой программы ≈ 4–6 SOL): https://faucet.solana.com
set -euo pipefail
cd "$(dirname "$0")/.."
step() { echo; echo "════════ $* ════════"; }

step "Кошелёк и сеть"
solana config set --url devnet >/dev/null
solana address && solana balance

step "Сборка и деплой (неделя 8)"
yarn install --silent
anchor keys sync
anchor build
anchor deploy --provider.cluster devnet

step "Неделя 8"
npm run -s w8:mint && npm run -s w8:init && npm run -s w8:card
step "Неделя 9"
AMOUNT=1000 npm run -s w9:deposit
AMOUNT=0 npm run -s w9:deposit || echo "✔ депозит 0 отклонён (ZeroAmount)"
step "Неделя 10"
SHARES=200 npm run -s w10:withdraw
step "Неделя 11"
npm run -s w11:tokens && PRICE=1 npm run -s w11:pool && RANGE=10 AMOUNT_A=10000 npm run -s w11:position && npm run -s w11:info
step "Неделя 12"
AMOUNT=5000 npm run -s w12:setup
AMOUNT=2500 npm run -s w12:swap
npm run -s w12:swap-fail || true
step "Неделя 13: позиция → обмены трейдера → комиссии → закрытие"
RANGE=5 npm run -s w13:open
ROUNDS=8 AMOUNT=300 npm run -s w13:trade
npm run -s w13:collect
npm run -s w13:close
step "Неделя 13: ребалансировка"
RANGE=5 npm run -s w13:open
PUSH=B AMOUNT=20000 npm run -s w13:trade
npm run -s w11:info
npm run -s w13:close
RANGE=5 npm run -s w13:open
npm run -s w11:info
npm run -s w13:close
npm run -s status

step "Подставляю ссылки в отчёты"
npm run -s fill
echo "Готово. Проверьте weeks/*/REPORT.md и сделайте git commit + push."
