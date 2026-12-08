FROM ghcr.io/dexidp/dex:v2.46.1@sha256:65b72ca0f4b0bf6d4ada84ec21da8851782563404ac7b8f926923d27ceced9ab AS dex

FROM dex

ENV DEX_CONFIG_DISALLOW_UNKNOWN_FIELDS=true \
    DEX_CONTINUE_ON_CONNECTOR_FAILURE=false \
    DEX_FRONTEND_DIR=/srv/dex/web

COPY --chmod=555 start.sh /opt/xoomhq/dex-start
COPY --from=dex /srv/dex/web/themes/light/styles.css /srv/dex/web/static/dex-light.css
COPY branding/login.html /srv/dex/web/templates/login.html
COPY branding/styles.css branding/logo.png branding/favicon.png /srv/dex/web/themes/light/
EXPOSE 5556
ENTRYPOINT ["/opt/xoomhq/dex-start"]
CMD []
