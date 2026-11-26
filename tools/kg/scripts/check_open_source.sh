#!/usr/bin/env bash
# 开源门禁（spec §4.3）：git grep -in 只搜跟踪文件；白名单 + 其余零命中。
# 用法: bash tools/kg/scripts/check_open_source.sh   （在仓库任意位置）
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
SELF=':!tools/kg/scripts/check_open_source.sh'   # 排除自身——禁串字面量写在脚本里，不排除会自证其罪
fail=0

for pat in '/Users/' 'temp_processed_data' 'backend' 'porsche' 'dangyifan' '党逸帆' '8.141.84.52' '主仓' 'superpowers' 'handoff' 'platform_uuid' 'aceconsulting'; do
  if git grep -in -e "$pat" -- . "$SELF" ; then
    echo "FAIL: 禁串命中 [$pat]"; fail=1
  fi
done

# 内部代号清单只放本机、绝不入仓：.git/info/open-source-denylist（每行一条，# 开头为注释）。
# 具体名称不得写进本脚本或任何被跟踪文件——否则检查脚本自身就成了泄露源。
# 命中即视为开源事故：清除工作树、提交信息与可访问历史，不得因「已有先例」保留。
DENYLIST="$(git rev-parse --git-dir)/info/open-source-denylist"
extra=()
if [ -f "$DENYLIST" ]; then
  while IFS= read -r line || [ -n "$line" ]; do
    case "$line" in ''|'#'*) continue ;; esac
    extra+=("$line")
  done < "$DENYLIST"
fi

if [ "${#extra[@]}" -gt 0 ]; then
  for pat in "${extra[@]}"; do
    if git grep -in -e "$pat" -- . "$SELF"; then
      echo "FAIL: 禁串命中 [$pat]"; fail=1
    fi
    msg=$(git log --format='%H %B' | grep -in -e "$pat" || true)
    if [ -n "$msg" ]; then
      echo "$msg" | head -20
      echo "FAIL: 提交信息命中 [$pat]"; fail=1
    fi
    hist=$(git grep -Iin -e "$pat" $(git rev-list --all) -- 2>/dev/null || true)
    if [ -n "$hist" ]; then
      echo "$hist" | head -20
      echo "FAIL: 历史文件命中 [$pat]"; fail=1
    fi
  done
fi

# LTAI：阿里云 AccessKey 形态（LTAI + ≥12 位字母数字）。
# 不用裸子串——deltaId 等字段名大小写不敏感地含 "ltaid"，会误报。
if git grep -inE 'LTAI[0-9A-Za-z]{12,}' -- . "$SELF" ; then
  echo "FAIL: 阿里云 AccessKey 形态命中 [LTAI...]"; fail=1
fi

# faststudy：白名单 = 包名/品牌名（新增合法形态必须人工过目后显式加进 ALLOW，禁止放宽）
ALLOW='faststudy-knowledge|@faststudy/kg|FastStudy 知识|faststudy-knowledge@'
viol=$(git grep -in -e 'faststudy' -- . "$SELF" | grep -Ev "$ALLOW" || true)
if [ -n "$viol" ]; then echo "FAIL: faststudy 非白名单命中:"; echo "$viol"; fail=1; fi

[ "$fail" -eq 0 ] && echo "OPEN-SOURCE GATE PASS"
exit "$fail"
