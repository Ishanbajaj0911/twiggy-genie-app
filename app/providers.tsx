"use client";
import { Theme } from "@astryxdesign/core/theme";
import { neutralTheme } from "@astryxdesign/theme-neutral/built";

/** Astryx components in our colours: globals.css sets the brand values on top of the neutral theme. */
export function Providers({ children }: { children: React.ReactNode }) {
  return <Theme theme={neutralTheme} mode="light">{children}</Theme>;
}
