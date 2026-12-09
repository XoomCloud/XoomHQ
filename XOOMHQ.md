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

## XoomHQ artwork

The web app and desktop setup use the XoomHQ wordmark in `apps/web/public/xoomhq/wordmark.png`.
The supplied square XoomHQ artwork is used for installed web and desktop app icons.

## Shared sign-in

Use the [shared sign-in deployment guide](docs/xoomhq-shared-login.md) to connect customer servers to Google Workspace and Microsoft Entra through one login service.

## Desktop releases

On first launch, choose **Existing instance** and enter your own server address,
or choose **This computer** to run the local stack. The installer starts with an
empty server address.

Use tags in the form `vX.Y.Z` on tested commits from `xoomhq`. The desktop release workflow verifies
the tag, builds and signs the installers, then publishes them to GitHub Releases. The installed
desktop app checks `XoomCloud/XoomHQ` for updates. The release tag also publishes
the matching local-stack images to GitHub Container Registry. Those images need
to be accessible to customers who choose **This computer** and use Docker. Existing Rakazo desktop installations need an
initial install from the XoomHQ release channel.

Configure the repository's desktop signing credentials before publishing. Linux uses the
Ed25519 public key in the `DESKTOP_LINUX_UPDATE_PUBLIC_KEY` repository variable and its matching
private key in the `DESKTOP_LINUX_UPDATE_SIGNING_KEY` secret. Keep the signing identity consistent
across releases so installed copies can verify updates.
