# Hides the Cloudflare account's email and ids in Wrangler's output, since
# anyone can read the logs of a public repository. Use with `sed -E -f`.
s/[[:alnum:]._%+-]+@[[:alnum:].-]+\.[[:alpha:]]{2,}/[email]/g
s/[0-9a-f]{32}/[id]/g
