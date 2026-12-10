import desktop from "./package.json" with { type: "json" };

const productName = "XoomHQ";

export default {
  ...desktop.build,
  productName,
  appId: "au.com.xoomai.xoomhq.desktop",
  extraMetadata: { ...desktop.build.extraMetadata, productName },
  protocols: desktop.build.protocols.map((protocol) => ({ ...protocol, name: productName })),
  extraResources: [
    ...desktop.build.extraResources,
    { from: "../../LICENSE", to: "LICENSE" },
    { from: "../../NOTICE", to: "NOTICE" },
  ],
  mac: {
    ...desktop.build.mac,
    extendInfo: Object.fromEntries(
      Object.entries(desktop.build.mac.extendInfo).map(([key, value]) => [
        key,
        value.replaceAll("Rakazo", productName),
      ]),
    ),
  },
};
