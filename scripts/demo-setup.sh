#!/usr/bin/env bash
# One-command LOCAL demo setup for the college document workflow.
#
#   1. Start Anvil in another terminal:   anvil
#   2. Run:                                 ./scripts/demo-setup.sh
#
# Deploys a fresh CertificateRegistry, grants the issuer role to Anvil dev accounts 1–5,
# assigns each a department on-chain, writes the deployment manifest and the frontend
# contract address. Uses only Anvil's unlocked development accounts on chain 31337.
set -euo pipefail
cd "$(dirname "$0")/.."

bin="${FOUNDRY_BIN_DIR:-$HOME/.foundry/bin}"
rpc="http://127.0.0.1:${ANVIL_PORT:-8545}"

if [[ "$("$bin/cast" chain-id --rpc-url "$rpc" 2>/dev/null)" != 31337 ]]; then
  echo "Anvil is not running on $rpc (chain 31337). Start it with: anvil" >&2
  exit 1
fi

accounts=($("$bin/cast" rpc eth_accounts --rpc-url "$rpc" | tr -d '[]"' | tr ',' ' '))
admin="${accounts[0]}"
departments=(EXAM_CELL ACCOUNTS ACADEMIC LIBRARY HOSTEL)

echo "== Building and deploying the contract (admin: $admin)"
(cd contracts && "$bin/forge" build --quiet)
INITIAL_ADMIN_ADDRESS="$admin" DEPLOYER_ADDRESS="$admin" bash ./contracts/scripts/deploy-local.sh >/dev/null
latest="contracts/broadcast/DeployLocal.s.sol/31337/run-latest.json"
address=$(node -e "const r=require('./$latest');const t=r.transactions.find(t=>t.transactionType==='CREATE');console.log(t.contractAddress)")
txhash=$(node -e "const r=require('./$latest');const t=r.transactions.find(t=>t.transactionType==='CREATE');console.log(t.hash)")
echo "   CertificateRegistry at $address"

role=$("$bin/cast" keccak "ISSUER_ROLE")
send() { "$bin/cast" send --rpc-url "$rpc" --unlocked --from "$admin" "$address" "$@" >/dev/null; }
for i in "${!departments[@]}"; do
  wallet="${accounts[$((i + 1))]}"
  dept="${departments[$i]}"
  send "grantRole(bytes32,address)" "$role" "$wallet"
  send "setIssuerDepartment(address,bytes32)" "$wallet" "$("$bin/cast" format-bytes32-string "$dept")"
  printf '   %-10s → account %d  %s\n' "$dept" "$((i + 1))" "$wallet"
done

echo "== Writing deployment manifest"
node scripts/export-abi.mjs
(cd backend && DEPLOYMENT_TRANSACTION_HASH="$txhash" npm run -s manifest:local)

echo "== Pointing the frontend at the new contract"
if [[ -f frontend/.env ]]; then
  if grep -q '^VITE_CONTRACT_ADDRESS=' frontend/.env; then
    sed -i.bak "s/^VITE_CONTRACT_ADDRESS=.*/VITE_CONTRACT_ADDRESS=$address/" frontend/.env && rm -f frontend/.env.bak
  else
    echo "VITE_CONTRACT_ADDRESS=$address" >> frontend/.env
  fi
else
  printf 'VITE_API_URL=/api/v1\nVITE_NETWORK_CHAIN_ID=31337\nVITE_CONTRACT_ADDRESS=%s\n' "$address" > frontend/.env
fi

cat <<EOF

Done. Next:
  • Restart the backend (npm run dev in backend/) and the indexer (npm run indexer:dev) if running.
  • Restart the frontend dev server so it picks up the new contract address.
  • In MetaMask, import the Anvil dev accounts you need (anvil prints their private keys at startup):
      account 0 = Admin (assigns departments)
      account 1 = Examination Cell   account 2 = Accounts   account 3 = Academic Section
      account 4 = Central Library    account 5 = Hostel Office
  • Students sign in at /student with any @iiitl.ac.in email; the code is shown on screen.
  These are local development accounts only. Never use their keys anywhere else.
EOF
