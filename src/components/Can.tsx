"use client";
/** What the signed-in person may do, for the parts of a page drawn in the browser. The server checks again. */
import { createContext, useContext, type ReactNode } from "react";

const Perms = createContext<string[]>([]);
export const CanProvider = ({ can, children }: { can: string[]; children: ReactNode }) => <Perms value={can}>{children}</Perms>;
export const useCan = () => {
  const perms = useContext(Perms);
  return (perm: string) => perms.includes(perm);
};
