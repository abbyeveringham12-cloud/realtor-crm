import type { Metadata, Viewport } from "next";
import { brand } from "@brand";

/** iPhone launch screens: [CSS width, CSS height, pixel ratio]. The image is the same size in device pixels. */
const SPLASH: [number, number, number][] = [
  [440, 956, 3], [420, 912, 3], [402, 874, 3], [430, 932, 3], [393, 852, 3], [428, 926, 3],
  [390, 844, 3], [414, 896, 3], [375, 812, 3], [414, 896, 2], [414, 736, 3], [375, 667, 2], [320, 568, 2],
];

/** Home-screen app settings for iPhone (Android reads the manifest). */
export const appleWebApp: Metadata["appleWebApp"] = {
  capable: true,
  title: brand.name,
  // The top bar runs up behind the clock and battery; the layout pads it with the safe-area inset.
  statusBarStyle: "black-translucent",
  startupImage: SPLASH.map(([w, h, r]) => ({
    url: `/icons/splash/${w * r}x${h * r}.png`,
    media: `(device-width: ${w}px) and (device-height: ${h}px) and (-webkit-device-pixel-ratio: ${r}) and (orientation: portrait)`,
  })),
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  // Stops iPhone zooming in when you tap a text box (pinch-to-zoom still works on iPhone).
  maximumScale: 1,
  // Fill the whole screen, including around the notch and home bar.
  viewportFit: "cover",
  themeColor: brand.colors.nav,
};
