#!/usr/bin/env bash
# Ссылки для таблицы students-commits: коммит каждой недели и её отчёт.
REPO=$(git remote get-url origin | sed -E 's#(git@github.com:|https://github.com/)##; s#\.git$##')
for n in 8 9 10 11 12 13 14 15; do
  sha=$(git log --format=%h --grep="^Неделя $n:" -n 1)
  dir=$(ls -d weeks/$(printf '%02d' $n)-* 2>/dev/null | head -1)
  echo "Неделя $n: коммит https://github.com/$REPO/commit/$sha"
  echo "          отчёт  https://github.com/$REPO/blob/main/$dir/REPORT.md"
done
