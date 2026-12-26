#!/usr/bin/env node

import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import sharp from "sharp";

import { BRAND_ASSET_PATHS, DEVELOPMENT_PUBLIC_ICON_OVERRIDES } from "./lib/brand-assets.ts";
import { encodePngIco, WINDOWS_ICON_SIZES } from "./lib/icon-export.ts";

const LOGO_VIEW_BOX = 64;
const SVG_BASE_DENSITY = 72;

const WEB_ICON_VARIANTS = [
  {
    source: "assets/dev/logo.svg",
    faviconIco: BRAND_ASSET_PATHS.developmentWebFaviconIco,
    pngs: [
      [BRAND_ASSET_PATHS.developmentWebFavicon16Png, 16],
      [BRAND_ASSET_PATHS.developmentWebFavicon32Png, 32],
      [BRAND_ASSET_PATHS.developmentWebAppleTouchIconPng, 180],
      [BRAND_ASSET_PATHS.developmentWebIcon192Png, 192],
      [BRAND_ASSET_PATHS.developmentWebIcon512Png, 512],
    ],
  },
  {
    source: "assets/nightly/logo.svg",
    faviconIco: BRAND_ASSET_PATHS.nightlyWebFaviconIco,
    pngs: [
      [BRAND_ASSET_PATHS.nightlyWebFavicon16Png, 16],
      [BRAND_ASSET_PATHS.nightlyWebFavicon32Png, 32],
      [BRAND_ASSET_PATHS.nightlyWebAppleTouchIconPng, 180],
      [BRAND_ASSET_PATHS.nightlyWebIcon192Png, 192],
      [BRAND_ASSET_PATHS.nightlyWebIcon512Png, 512],
    ],
  },
  {
    source: "assets/prod/logo.svg",
    faviconIco: BRAND_ASSET_PATHS.productionWebFaviconIco,
    pngs: [
      [BRAND_ASSET_PATHS.productionWebFavicon16Png, 16],
      [BRAND_ASSET_PATHS.productionWebFavicon32Png, 32],
      [BRAND_ASSET_PATHS.productionWebAppleTouchIconPng, 180],
      [BRAND_ASSET_PATHS.productionWebIcon192Png, 192],
      [BRAND_ASSET_PATHS.productionWebIcon512Png, 512],
    ],
  },
] as const;

export class WebIconRenderError extends Schema.TaggedError<WebIconRenderError>()(
  "WebIconRenderError",
  { source: Schema.String, size: Schema.Int, cause: Schema.Defect() },
) {}

const rasterize = (source: string, svg: Uint8Array, size: number) =>
  Effect.tryPromise({
    try: () =>
      sharp(svg, { density: (SVG_BASE_DENSITY * size) / LOGO_VIEW_BOX })
        .resize(size, size)
        .png()
        .toBuffer(),
    catch: (cause) => new WebIconRenderError({ source, size, cause }),
  });

const exportWebIcons = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const repositoryRoot = path.resolve(import.meta.dirname, "..");
  const write = Effect.fn("webIcons.write")(function* (relativePath: string, contents: Uint8Array) {
    yield* fs.writeFile(path.join(repositoryRoot, relativePath), contents);
    yield* Console.log(`wrote ${relativePath}`);
  });

  for (const variant of WEB_ICON_VARIANTS) {
    const svg = yield* fs.readFile(path.join(repositoryRoot, variant.source));
    for (const [output, size] of variant.pngs) {
      yield* write(output, yield* rasterize(variant.source, svg, size));
    }
    const renditions = yield* Effect.forEach(WINDOWS_ICON_SIZES, (size) =>
      rasterize(variant.source, svg, size).pipe(Effect.map((contents) => ({ size, contents }))),
    );
    yield* write(variant.faviconIco, encodePngIco(renditions));
  }

  for (const override of DEVELOPMENT_PUBLIC_ICON_OVERRIDES) {
    yield* write(
      override.targetRelativePath,
      yield* fs.readFile(path.join(repositoryRoot, override.sourceRelativePath)),
    );
  }
});

if (import.meta.main) {
  exportWebIcons.pipe(Effect.provide(NodeServices.layer), NodeRuntime.runMain);
}
