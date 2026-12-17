import { createContext, useContext, type ReactNode } from "react";

/**
 * How the current screen was reached, which decides the app bar's leading
 * control: a pushed screen gets Back, a teacher's top-level tab gets the account
 * button, other top-level tabs get nothing.
 */
export type NavEntry = "tab" | "account" | "detail";
export const NavEntryContext = createContext<NavEntry | null>(null);
export const useNavEntry = () => useContext(NavEntryContext);

/** Lets a container such as the Inbox replace a screen's title and add a row. */
export const HeaderOverrideContext = createContext<{
  title: string;
  below: ReactNode;
} | null>(null);
export const useHeaderOverride = () => useContext(HeaderOverrideContext);
