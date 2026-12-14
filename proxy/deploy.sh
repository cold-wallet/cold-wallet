#!/bin/sh
# Sets up or updates the proxy in AWS: proxy/deploy.sh dev | prod
# Run by someone signed in to AWS as the profile below (aws sso login --sso-session cold-wallet): there are no keys here.
set -eu
# always this account, whatever the terminal is set to
unset AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY AWS_SESSION_TOKEN
export AWS_PROFILE=cold-wallet AWS_REGION=eu-central-1 AWS_PAGER=
cd "$(dirname "$0")/.."
case "${1:-}" in
  dev) origins=https://dev.cold-wallet.app ;;
  prod) origins=https://cold-wallet.app,https://www.cold-wallet.app ;;
  *) echo "dev or prod?" >&2; exit 1 ;;
esac
name="exchange-proxy-$1"

npm run --silent build:proxy
rm -f build-proxy/proxy.zip
(cd build-proxy && zip -q proxy.zip index.mjs)
aws cloudformation deploy --stack-name "$name" --template-file proxy/template.yaml --capabilities CAPABILITY_IAM \
  --no-fail-on-empty-changeset --parameter-overrides "Origins=$origins"
aws lambda update-function-code --function-name "$name" --zip-file fileb://build-proxy/proxy.zip --query LastUpdateStatus --output text
aws lambda wait function-updated-v2 --function-name "$name"
aws cloudformation describe-stacks --stack-name "$name" --query 'Stacks[0].Outputs[0].OutputValue' --output text
