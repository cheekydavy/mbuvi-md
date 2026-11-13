#!/usr/bin/env bash
# Deploys this bot to Heroku using the values in .env
#   npm run deploy            (or: bash scripts/deploy.sh)
# First run creates the app in your Heroku team; later runs just update config and push.
set -euo pipefail
cd "$(dirname "$0")/.."

red()   { printf '\033[31m%s\033[0m\n' "$*" >&2; }
green() { printf '\033[32m%s\033[0m\n' "$*"; }
step()  { printf '\n\033[36m==> %s\033[0m\n' "$*"; }

[ -f .env ] || { red ".env not found. Run: cp .env.example .env  and fill it in."; exit 1; }
command -v heroku >/dev/null || { red "Heroku CLI not installed."; exit 1; }
heroku auth:whoami >/dev/null 2>&1 || { red "Not logged in. Run: heroku login"; exit 1; }
git rev-parse --git-dir >/dev/null 2>&1 || { red "Not a git repo."; exit 1; }
git check-ignore -q .env || { red ".env is not git-ignored. Add it to .gitignore first."; exit 1; }

# ---- read .env (KEY=value lines, # comments, optional quotes) ----
declare -A ENVV
CONFIG_ARGS=()
while IFS= read -r line || [ -n "$line" ]; do
  line="${line%$'\r'}"
  case "$line" in ''|'#'*) continue ;; esac
  key="${line%%=*}"
  value="${line#*=}"
  key="$(echo "$key" | xargs)"
  # strip one pair of surrounding quotes
  if [[ "$value" =~ ^\"(.*)\"$ ]] || [[ "$value" =~ ^\'(.*)\'$ ]]; then value="${BASH_REMATCH[1]}"; fi
  ENVV["$key"]="$value"
  [ -z "$value" ] && continue
  case "$key" in DEPLOY_*) continue ;; esac
  CONFIG_ARGS+=("$key=$value")
done < .env

APP="${ENVV[DEPLOY_APP]:-my-mbuvi-md}"
TEAM="${ENVV[DEPLOY_TEAM]:-}"
REGION="${ENVV[DEPLOY_REGION]:-eu}"
DYNO="${ENVV[DEPLOY_DYNO]:-basic}"

[ -n "${ENVV[SESSION_ID]:-}" ]   || { red "SESSION_ID is empty in .env"; exit 1; }
[ -n "${ENVV[DATABASE_URL]:-}" ] || { red "DATABASE_URL is empty in .env"; exit 1; }
case "${ENVV[DATABASE_URL]}" in
  postgres://*|postgresql://*) ;;
  *) red "DATABASE_URL must start with postgresql://"; exit 1 ;;
esac
case "${ENVV[DATABASE_URL]}" in
  *'[YOUR-PASSWORD]'*) red "DATABASE_URL still contains [YOUR-PASSWORD]. Put your real database password in."; exit 1 ;;
esac
case "${ENVV[DATABASE_URL]}" in
  *db.*.supabase.co*) red "That is the Supabase DIRECT connection (IPv6 only). Heroku needs the SESSION POOLER string (aws-...pooler.supabase.com:5432)."; exit 1 ;;
esac

step "App: $APP  team: ${TEAM:-personal account}  region: $REGION  dyno: $DYNO"

if heroku apps:info -a "$APP" >/dev/null 2>&1; then
  green "App $APP already exists, updating it."
else
  step "Creating $APP${TEAM:+ in team $TEAM}"
  if [ -n "$TEAM" ]; then
    heroku apps:create "$APP" --team "$TEAM" --region "$REGION"
  else
    heroku apps:create "$APP" --region "$REGION"
  fi
fi

step "Buildpacks"
heroku buildpacks:clear -a "$APP" >/dev/null
heroku buildpacks:add heroku/nodejs -a "$APP" >/dev/null
heroku buildpacks:add heroku/python -a "$APP" >/dev/null
heroku buildpacks:add https://github.com/jonathanong/heroku-buildpack-ffmpeg-latest.git -a "$APP" >/dev/null
heroku buildpacks -a "$APP"

step "Config vars (${#CONFIG_ARGS[@]} values from .env)"
heroku config:set "${CONFIG_ARGS[@]}" -a "$APP" >/dev/null
heroku config -a "$APP" | sed -E 's/(SESSION_ID|DATABASE_URL|GEMINI_API_KEY):.*/\1: ********/'

step "Git remote + push"
if git remote get-url heroku >/dev/null 2>&1; then
  heroku git:remote -a "$APP" >/dev/null
else
  heroku git:remote -a "$APP"
fi
if [ -n "$(git status --porcelain)" ]; then
  git add -A
  git commit -m "deploy: $(date -u +%Y-%m-%dT%H:%M:%SZ)"
fi
git push heroku HEAD:main

step "Dyno"
heroku ps:type "$DYNO" -a "$APP"
heroku ps:scale web=1 -a "$APP"

green "Deployed. Tailing logs (Ctrl+C stops the tail, not the bot)..."
heroku logs --tail -a "$APP"
