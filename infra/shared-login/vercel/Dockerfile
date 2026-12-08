FROM ghcr.io/dexidp/dex:v2.46.1@sha256:65b72ca0f4b0bf6d4ada84ec21da8851782563404ac7b8f926923d27ceced9ab

ENV DEX_CONFIG_DISALLOW_UNKNOWN_FIELDS=true \
    DEX_CONTINUE_ON_CONNECTOR_FAILURE=false

COPY --chmod=555 start.sh /opt/xoomhq/dex-start
EXPOSE 5556
ENTRYPOINT ["/opt/xoomhq/dex-start"]
CMD []
