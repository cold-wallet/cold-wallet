#!/bin/sh
# Sets up or updates the proxy in AWS: proxy/deploy.sh dev | prod
# It also starts it again after its kill switch (template.yaml) has stopped it. Who hears of that is given once, as
# PROXY_EMAIL=... proxy/deploy.sh dev, and AWS keeps it.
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
  --no-fail-on-empty-changeset --parameter-overrides "Origins=$origins" ${PROXY_EMAIL:+"Email=$PROXY_EMAIL"}
# what the template says, in case the kill switch has made it 0; and its alarms from the start, so that if there
# still are as many requests, it stops the proxy again
at_once=$(sed -n 's/^ *ReservedConcurrentExecutions: *\([0-9]*\).*/\1/p' proxy/template.yaml)
aws lambda put-function-concurrency --function-name "$name" --reserved-concurrent-executions "$at_once" --query ReservedConcurrentExecutions --output text
for alarm in "$name-5-minutes" "$name-day"; do
  aws cloudwatch set-alarm-state --alarm-name "$alarm" --state-value OK --state-reason "deploy.sh started the proxy"
done
aws lambda update-function-code --function-name "$name" --zip-file fileb://build-proxy/proxy.zip --query LastUpdateStatus --output text
aws lambda wait function-updated-v2 --function-name "$name"
aws cloudformation describe-stacks --stack-name "$name" --query 'Stacks[0].Outputs[0].OutputValue' --output text
