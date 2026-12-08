# Desktop icons

The shared editable source and export notes are in
[`packages/ui-tokens/assets`](../../../packages/ui-tokens/assets/README.md).

The XoomHQ mascot artwork in `packages/ui-tokens/assets/app-icons` supplies the
installed icon, the alternate icons, and the settings thumbnails. macOS uses
`icon-macos.png` with Dock margins. Windows uses the multi-size `icon.ico` at
install time and the rounded PNGs in `app-icons` for the selected window icon.

Refresh the desktop and web exports with
`pnpm --filter @rakazo/ui-tokens export:app-icons --desktop-only`.
