#!/bin/sh
set -eu

: "${XOOMHQ_DEX_CONFIG:?Set the generated Dex configuration}"
: "${PGHOST_UNPOOLED:?Attach the dedicated PostgreSQL database}"
: "${PGDATABASE:?Set the PostgreSQL database name}"
: "${PGUSER:?Set the PostgreSQL user}"
: "${PGPASSWORD:?Set the PostgreSQL password}"

umask 077
config="$(mktemp /tmp/xoomhq-dex.XXXXXX)"
printf '%s\n' "$XOOMHQ_DEX_CONFIG" > "$config"
unset XOOMHQ_DEX_CONFIG
exec dex serve "$config"
