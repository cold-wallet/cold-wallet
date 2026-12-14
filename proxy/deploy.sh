#!/bin/sh
# Sets up or updates the proxy in AWS: proxy/deploy.sh dev | prod (with the AWS profile and region in the environment).
set -eu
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
