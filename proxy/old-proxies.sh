#!/bin/sh
# Sets up the old proxies' kill switch (old-proxies.yaml) and starts them again after it has stopped them:
# proxy/old-proxies.sh. Who hears of a stop is given once, as PROXY_EMAIL=... proxy/old-proxies.sh, and AWS keeps it.
# Run by someone signed in to AWS as the profile below (aws sso login --sso-session cold-wallet): there are no keys here.
set -eu
unset AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY AWS_SESSION_TOKEN
export AWS_PROFILE=cold-wallet AWS_REGION=eu-central-1 AWS_PAGER=
cd "$(dirname "$0")/.."

aws cloudformation deploy --stack-name old-proxies --template-file proxy/old-proxies.yaml --capabilities CAPABILITY_IAM \
  --no-fail-on-empty-changeset ${PROXY_EMAIL:+--parameter-overrides "Email=$PROXY_EMAIL"}
# Not more than 2 of each at once (their gateway lets through 1 a second, and each takes at most 3 seconds); and
# after a stop, running again
for function in binance-proxy monobank-proxy cold-wallet-proxy; do
  aws lambda put-function-concurrency --function-name "$function" --reserved-concurrent-executions 2 --query ReservedConcurrentExecutions --output text
done
# from the start, so that if there still are as many requests, they are stopped again
for alarm in old-proxies-5-minutes old-proxies-day; do
  aws cloudwatch set-alarm-state --alarm-name "$alarm" --state-value OK --state-reason "old-proxies.sh started them"
done
