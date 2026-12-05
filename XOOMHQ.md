# XoomHQ web workspace

XoomHQ builds on Rakazo. The `xoomhq` branch carries the web identity, PWA metadata and palette. Rakazo’s upstream repository is `https://github.com/elie222/rakazo.git`. Retain `LICENSE` and `NOTICE` when distributing the fork.

## Bring in upstream updates

Use a review branch for each update. Start from a clean XoomHQ checkout and choose a Rakazo release tag that you intend to test. Replace `vX.Y.Z` with that tag.

```sh
# One-time setup after cloning XoomCloud/XoomHQ
git remote add upstream https://github.com/elie222/rakazo.git

git fetch upstream --tags
git switch xoomhq
git pull --ff-only origin xoomhq
git switch -c sync/rakazo-vX.Y.Z
git merge --no-edit vX.Y.Z
```

For a specific merged fix, merge `upstream/main` into the review branch or cherry-pick the verified commit. Resolve overlaps in the review branch, keeping the XoomHQ web identity and the upstream behaviour where both apply. Build the web app and repeat the relevant signup, chat, tool approval, and persistence checks. Push the review branch and open a PR into `xoomhq`.

## Build the web layer

Run these from the repository root with the version of Node and pnpm pinned by the repository.

```sh
pnpm install --frozen-lockfile
pnpm --filter @rakazo/web build
docker build -f apps/web/xoomhq.Dockerfile \
  --build-arg RAKAZO_BASE_IMAGE=ghcr.io/elie222/rakazo/app:vX.Y.Z \
  -t xoomhq/web:local apps/web/dist
```

In the installed Rakazo stack, use a Compose overlay to set only `services.web.image` to `xoomhq/web:local`. Match the base image tag to the tested API and worker release. When introducing changes that also affect the server, build and test API, worker and web from the same fork revision before deployment. Publish fork images under your own registry namespace and review migration notes before upgrades.
