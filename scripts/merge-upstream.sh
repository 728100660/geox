#!/usr/bin/env bash
# Merge new features from the original upstream repository (elmohq/elmo)
# into the GOEX branch without losing the GOEX 极搜 brand overlay.
#
# Usage:
#   bash scripts/merge-upstream.sh [target-branch]   # default: ai/goex-rebrand
set -euo pipefail

TARGET="${1:-ai/goex-rebrand}"
SYNC="sync/upstream-$(date +%Y%m%d-%H%M)"

if [[ -n "$(git status --porcelain)" ]]; then
  echo "工作区不干净，请先提交或暂存改动。" >&2
  exit 1
fi

git fetch upstream --prune

if git merge-base --is-ancestor upstream/main "$TARGET"; then
  echo "upstream/main 已合并进 $TARGET，无需操作。"
  exit 0
fi

echo "=== upstream/main 上待合并的新提交 ==="
git log --oneline "$TARGET..upstream/main" | head -40

echo "=== 创建合并分支 $SYNC ==="
git checkout -b "$SYNC" "$TARGET"

if ! git merge --no-edit upstream/main; then
  cat >&2 <<'EOF'

合并冲突处理原则（GOEX 品牌覆盖层优先）：
  - 品牌与视觉：packages/config/src/constants.ts、apps/web/src/components/logo.tsx、
    apps/www/src/components/logo.tsx、apps/www/src/components/footer.tsx、
    apps/web/messages/*.json、apps/web/src/routes/__root.tsx、
    apps/web/src/lib/route-head.ts、packages/og/src/render.tsx、
    brand/、apps/*/public/icons/*、apps/*/public/favicon.ico、
    apps/www/public/brand/logos/*、apps/www/public/site.webmanifest
  - 业务逻辑与 bug 修复：采用 upstream 的实现
  - 资源路径与包名（@workspace/*、/icons/elmo-icon.svg、@elmo/*）保持不变，避免冲突
解决冲突后 git add + git commit，验证通过再合回 ai/goex-rebrand。
EOF
  exit 1
fi

echo "=== 合并完成：$SYNC ==="
echo "请运行验证（corepack pnpm lint / check-types / test）后合回 $TARGET。"
