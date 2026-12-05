ARG RAKAZO_BASE_IMAGE
FROM ${RAKAZO_BASE_IMAGE}

COPY --chown=node:node . /app/apps/web/dist/
